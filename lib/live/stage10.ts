import type { EdgeLiveState, MetricTile, NodeLiveState } from '../stage-types'
import { approach, clamp, emit, sample } from './shared'
import type {
  BaseState,
  LiveContext,
  LiveEngine,
  LiveGauge,
  LiveLog,
  LiveSeries,
  LiveStatus,
  Settings,
  SnapshotBase,
} from './types'

/**
 * Stage 10 — xps_pipe backpressure.
 *
 * At the default 60% load the source writes 0.27 MB/s. With a 1 MB
 * buff_thresh and a slow sink (0.12 MB/s) the pipe fills in ~7 s, the source
 * pauses for at least 1.2 s, resumes once the pipe drains to 90%, and repeats
 * — a sawtooth slow enough to narrate out loud.
 */
/** Source write rate in MB/s per point of traffic load (0.27 MB/s at 60%). */
const SOURCE_MB_PER_SEC_PER_LOAD = 0.0045
/** Sink drain speeds in MB/s. "fast" outruns the source at every load. */
const FAST_SINK_MB_PER_SEC = 0.6
const SLOW_SINK_MB_PER_SEC = 0.12
const STOPPED_SINK_MB_PER_SEC = 0
/** A paused source resumes once the pipe drains to this fraction of its threshold. */
const RESUME_AT_FRACTION = 0.9
/** Minimum pause so the PAUSED state is always visible, even with a 100 KB pipe. */
const MIN_PAUSE_SEC = 1.2
/** Seconds between recurring flow log lines. */
const FLOW_LOG_EVERY_SEC = 2
const CPU_FLOWING = 28
const CPU_PAUSED = 6

const THRESHOLDS_MB: Record<string, number> = { '100 KB': 0.1, '1 MB': 1, '10 MB': 10 }

function thresholdMB(label: string): number {
  return THRESHOLDS_MB[label] ?? 1
}

function sinkRateMB(speed: string): number {
  if (speed === 'fast') return FAST_SINK_MB_PER_SEC
  if (speed === 'stopped') return STOPPED_SINK_MB_PER_SEC
  return SLOW_SINK_MB_PER_SEC
}

export interface Stage10View {
  fillMB: number
  threshMB: number
  pct: number
  inRate: number
  outRate: number
  paused: boolean
  stopped: boolean
  /** Hypothetical buffered MB if nothing ever pushed back. */
  wouldBeMB: number
}

interface Stage10State extends BaseState {
  fillMB: number
  wouldBeMB: number
  paused: boolean
  /** Seconds spent in the current pause. */
  pausedClock: number
  cpu: number
  logClock: number
  history: { fill: number[]; would: number[] }
}

function create(settings: Settings): Stage10State {
  return {
    t: 0,
    log: [],
    fillMB: 0,
    wouldBeMB: 0,
    paused: false,
    pausedClock: 0,
    cpu: CPU_FLOWING,
    logClock: FLOW_LOG_EVERY_SEC,
    history: { fill: [], would: [] },
  }
}

function step(state: Stage10State, { dt, load, settings }: LiveContext): Stage10State {
  const threshMB = thresholdMB(settings.threshold)
  const outRate = sinkRateMB(settings.speed)
  const inRaw = SOURCE_MB_PER_SEC_PER_LOAD * load
  const inRate = state.paused ? 0 : inRaw
  const t = state.t + dt
  let log = state.log

  // Raw (unclamped) fill decides whether the threshold was crossed this tick.
  const rawFill = state.fillMB + (inRate - outRate) * dt
  const fillMB = clamp(rawFill, 0, threshMB)
  const wouldBeMB = Math.max(0, state.wouldBeMB + (inRaw - outRate) * dt)

  let paused = state.paused
  let pausedClock = state.pausedClock

  if (paused) {
    pausedClock += dt
    if (outRate > 0 && pausedClock >= MIN_PAUSE_SEC && fillMB <= threshMB * RESUME_AT_FRACTION) {
      paused = false
      pausedClock = 0
      log = emit(log, t, {
        source: 'xps_pipe',
        destination: 'source',
        kind: 'RESUME',
        detail: `sink drained below ${Math.round(RESUME_AT_FRACTION * 100)}% → xps_pipe_is_writable() true, source resumes`,
        tone: 'green',
      })
    }
  } else if (rawFill >= threshMB && inRaw > outRate) {
    paused = true
    pausedClock = 0
    log = emit(log, t, {
      source: 'xps_pipe',
      destination: 'source',
      kind: 'BACKPRESSURE',
      detail: `len hit ${threshMB} MB threshold → xps_pipe_is_writable() false, source paused`,
      tone: 'amber',
    })
  }

  state.cpu = approach(state.cpu, paused ? CPU_PAUSED : CPU_FLOWING, 3, dt)

  // Recurring fill/rate narration.
  state.logClock -= dt
  if (state.logClock <= 0) {
    state.logClock = FLOW_LOG_EVERY_SEC
    const pct = (fillMB / threshMB) * 100
    log = emit(log, t, {
      source: 'xps_pipe',
      destination: paused ? 'source' : 'sink',
      kind: paused ? 'PAUSED' : 'FLOW',
      detail: `fill ${pct.toFixed(0)}% (${fillMB.toFixed(2)} / ${threshMB} MB) · in ${inRate.toFixed(2)} · out ${outRate.toFixed(2)} MB/s`,
      tone: paused ? 'amber' : 'green',
    })
  }

  state.t = t
  state.log = log
  state.fillMB = fillMB
  state.wouldBeMB = wouldBeMB
  state.paused = paused
  state.pausedClock = pausedClock
  state.history.fill = sample(state.history.fill, fillMB)
  state.history.would = sample(state.history.would, wouldBeMB)
  return state
}

function present(state: Stage10State, settings: Settings, load: number): SnapshotBase<10, Stage10View> {
  const threshMB = thresholdMB(settings.threshold)
  const stopped = settings.speed === 'stopped'
  const outRate = sinkRateMB(settings.speed)
  const { fillMB, paused, cpu, wouldBeMB } = state
  const inRate = paused ? 0 : SOURCE_MB_PER_SEC_PER_LOAD * load
  const pct = clamp((fillMB / threshMB) * 100, 0, 100)

  const metrics: MetricTile[] = [
    {
      id: 'fill',
      label: 'PIPE FILL',
      value: `${pct.toFixed(0)}%`,
      sub: `${fillMB.toFixed(2)} / ${threshMB} MB`,
      tone: paused ? 'red' : pct > 70 ? 'amber' : 'green',
      provenance: 'simulated',
      provenanceNote: 'buff_list->len against the configured buff_thresh.',
      barPercent: pct,
    },
    {
      id: 'in',
      label: 'SOURCE RATE',
      value: inRate.toFixed(2),
      unit: 'MB/s',
      sub: paused ? 'paused' : 'reading socket',
      tone: paused ? 'amber' : 'blue',
      provenance: 'simulated',
      provenanceNote: 'connection_source_handler() writes only while the pipe is writable.',
    },
    {
      id: 'out',
      label: 'SINK RATE',
      value: outRate.toFixed(2),
      unit: 'MB/s',
      sub: stopped ? 'stopped' : 'draining',
      tone: stopped ? 'red' : 'green',
      provenance: 'model',
      provenanceNote: 'Chosen sink speed for this run.',
    },
    {
      id: 'mem',
      label: 'MEMORY',
      value: fillMB.toFixed(2),
      unit: 'MB',
      sub: wouldBeMB > threshMB + 0.05 ? `would be ${wouldBeMB.toFixed(1)} MB` : 'bounded',
      tone: wouldBeMB > threshMB * 1.5 ? 'amber' : 'green',
      provenance: 'derived',
      provenanceNote: 'Bounded pipe vs a hypothetical unbounded queue at the same rates.',
      barPercent: pct,
    },
  ]

  const gauges: LiveGauge[] = [
    {
      id: 'fill',
      label: 'PIPE BUFFER',
      value: `${fillMB.toFixed(2)} / ${threshMB} MB`,
      pct,
      tone: paused ? 'red' : pct > 70 ? 'amber' : 'green',
      markerPct: 100,
      note: 'threshold',
    },
    {
      id: 'would',
      label: 'WITHOUT BACKPRESSURE',
      value: `${wouldBeMB.toFixed(1)} MB`,
      pct: clamp((wouldBeMB / threshMB) * 100, 0, 100),
      tone: wouldBeMB > threshMB ? 'red' : 'green',
    },
    {
      id: 'cpu',
      label: 'CPU CORE',
      value: `${cpu.toFixed(0)}%`,
      pct: cpu,
      tone: 'green',
    },
  ]

  const series: LiveSeries[] = [
    { id: 'fill', label: 'PIPE FILL', tone: 'blue', unit: 'MB', data: state.history.fill, max: threshMB },
    { id: 'would', label: 'WITHOUT CAP', tone: 'red', unit: 'MB', data: state.history.would },
  ]

  let status: LiveStatus
  if (stopped && paused) status = { text: 'SINK STOPPED — source paused at threshold, RAM flat', tone: 'red' }
  else if (stopped) status = { text: 'SINK STOPPED — pipe filling toward threshold', tone: 'amber' }
  else if (paused) status = { text: 'BACKPRESSURE — source paused at threshold', tone: 'amber' }
  else if (pct > 55) status = { text: 'FILLING — sink slower than source', tone: 'amber' }
  else status = { text: 'FLOWING — sink keeps up', tone: 'green' }

  const nodes: Record<string, NodeLiveState> = {
    source: { status: paused ? 'blocked' : 'active', badge: paused ? 'PAUSED' : 'reading' },
    pipe: {
      status: paused ? 'blocked' : pct > 70 ? 'busy' : 'healthy',
      badge: `${pct.toFixed(0)}%`,
      fillRatio: pct / 100,
      fillLabel: `${fillMB.toFixed(2)} / ${threshMB} MB`,
    },
    sink: {
      status: stopped ? 'error' : 'healthy',
      badge: stopped ? 'stopped' : `${outRate.toFixed(2)} MB/s`,
    },
  }

  const edges: Record<string, EdgeLiveState> = {
    'src-pipe': { status: paused ? 'blocked' : 'flowing', tone: paused ? 'amber' : 'blue' },
    'pipe-sink': { status: stopped ? 'error' : 'flowing', tone: stopped ? 'red' : 'green' },
    'bp-sig': { status: paused ? 'flooding' : 'idle', tone: paused ? 'red' : 'green' },
  }

  return {
    stageId: 10,
    t: state.t,
    log: state.log,
    metrics,
    gauges,
    series,
    status,
    nodes,
    edges,
    view: { fillMB, threshMB, pct, inRate, outRate, paused, stopped, wouldBeMB },
  }
}

export const stage10Engine: LiveEngine<Stage10State, SnapshotBase<10, Stage10View>> = {
  create,
  step,
  present,
}
