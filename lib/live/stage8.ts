import type { EdgeLiveState, EventTone, MetricTile, NodeLiveState } from '../stage-types'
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
 * Stage 8 — blocking vs non-blocking sockets.
 *
 * Pacing at the default 60% traffic load, slow enough to narrate:
 *   - the 0.25 MB kernel send buffer fills in about a second;
 *   - once full, replies pile into write_buff_list at 0.24 MB/s, so the
 *     optional 1 MB cap takes roughly 4 more seconds to reach;
 *   - a blocking send() freezes the loop, and Client B joins the backlog
 *     at 0.6 connections per second.
 */
const KERNEL_BUFFER_MB = 0.25
const WRITE_QUEUE_CAP_MB = 1
/** MB/s pushed toward the socket per point of traffic load. */
const SOURCE_MB_PER_SEC_PER_LOAD = 0.004
/** MB/s drained while the client is actually reading replies. */
const DRAIN_MB_PER_SEC = 0.8
/** Client B arrivals per second while the loop is frozen inside send(). */
const CLIENT_B_ARRIVALS_PER_SEC = 0.6
/** Seconds between recurring "what is the buffer doing" log lines. */
const STATUS_LOG_EVERY_SEC = 1.8
/** Uncapped queue bars are scaled so this many MB fills the bar. */
const UNBOUNDED_BAR_SCALE_MB = 10
/** Real EPOLLOUT wake rate while a level-triggered idle socket spins. */
const SPIN_WAKES_PER_SEC = 142_000

const CPU_IDLE = 24
const CPU_READING = 46
const CPU_SPINNING = 94
const CPU_ASLEEP = 2

export interface Stage8View {
  blocked: boolean
  /** Client B connections queued behind the frozen loop. */
  clientBWaiting: number
  queuedMB: number
  /** EPOLLOUT wake rate in thousands per second (0 when idle). */
  spinKPerSec: number
}

interface Stage8State extends BaseState {
  kernelMB: number
  queueMB: number
  cpu: number
  blocked: boolean
  paused: boolean
  /** Fractional so arrivals accrue smoothly between ticks. */
  clientBWaiting: number
  eagainLogged: boolean
  logClock: number
  history: { queue: number[]; cpu: number[] }
}

function create(): Stage8State {
  return {
    t: 0,
    log: [],
    kernelMB: 0,
    queueMB: 0,
    cpu: CPU_IDLE,
    blocked: false,
    paused: false,
    clientBWaiting: 0,
    eagainLogged: false,
    logClock: STATUS_LOG_EVERY_SEC,
    history: { queue: [], cpu: [] },
  }
}

function step(state: Stage8State, { dt, load, settings }: LiveContext): Stage8State {
  const blocking = settings.mode === 'blocking'
  const neverReads = settings.reads === 'never reads'
  const capped = settings.cap === 'capped'
  const sourceRate = SOURCE_MB_PER_SEC_PER_LOAD * load

  const t = state.t + dt
  let log = state.log
  let kernelMB = state.kernelMB
  let queueMB = state.queueMB
  let cpu = state.cpu
  let blocked = state.blocked
  let paused = state.paused
  let clientBWaiting = state.clientBWaiting
  let eagainLogged = state.eagainLogged
  let logClock = state.logClock - dt

  if (blocked) {
    // The single thread sleeps inside send(): nothing accepts, reads, or drains.
    clientBWaiting += CLIENT_B_ARRIVALS_PER_SEC * dt
    cpu = approach(cpu, CPU_ASLEEP, 3, dt)
    const waiting = Math.floor(clientBWaiting)
    // Hold the first status line until a client has actually joined the backlog.
    if (logClock <= 0 && waiting > 0) {
      logClock = STATUS_LOG_EVERY_SEC
      log = emit(log, t, {
        source: 'client B',
        destination: 'event loop',
        kind: 'QUEUED',
        detail: `blocked behind send() · ${waiting} client${waiting === 1 ? '' : 's'} waiting`,
        tone: 'red',
      })
    }
  } else {
    // 1. The source pushes reply bytes toward the kernel send buffer.
    if (!paused) {
      const incoming = sourceRate * dt
      const moved = Math.min(KERNEL_BUFFER_MB - kernelMB, incoming)
      kernelMB += moved
      const overflow = incoming - moved

      if (overflow > 1e-6) {
        if (blocking) {
          // A blocking send() never returns while the send buffer is full.
          blocked = true
          log = emit(log, t, {
            source: 'send()',
            destination: 'event loop',
            kind: 'BLOCKED',
            detail: 'SO_SNDBUF is full — the thread sleeps inside the kernel',
            tone: 'red',
          })
        } else {
          if (!eagainLogged) {
            eagainLogged = true
            log = emit(log, t, {
              source: 'send()',
              destination: 'write_buff_list',
              kind: 'EAGAIN',
              detail: 'non-blocking send() returns at once; bytes stay queued',
              tone: 'amber',
            })
          }
          if (capped && queueMB + overflow >= WRITE_QUEUE_CAP_MB) {
            queueMB = WRITE_QUEUE_CAP_MB
            paused = true
            log = emit(log, t, {
              source: 'send()',
              destination: 'source',
              kind: 'CAP 1 MB',
              detail: 'limit reached → source stops reading (band-aid)',
              tone: 'amber',
            })
          } else {
            queueMB += overflow
          }
        }
      }
    }

    // 2. While the client keeps reading, kernel buffer and user queue drain together.
    if (!neverReads) {
      const drainable = DRAIN_MB_PER_SEC * dt
      const fromKernel = Math.min(kernelMB, drainable)
      kernelMB -= fromKernel
      queueMB = Math.max(0, queueMB - (drainable - fromKernel))
      if (paused && queueMB <= WRITE_QUEUE_CAP_MB * 0.9) {
        paused = false
        log = emit(log, t, {
          source: 'source',
          destination: 'event loop',
          kind: 'RESUMED',
          detail: 'client is reading again → queue drained, reads resume',
          tone: 'green',
        })
      }
    }

    cpu = approach(cpu, neverReads ? CPU_SPINNING : CPU_READING, 3.2, dt)

    // 3. A recurring status line narrates what the buffers are doing.
    if (logClock <= 0) {
      logClock = STATUS_LOG_EVERY_SEC
      if (neverReads) {
        if (paused) {
          log = emit(log, t, {
            source: 'write_buff_list',
            destination: 'source',
            kind: 'CAP 1 MB',
            detail: `${queueMB.toFixed(2)} MB held · source paused, RAM flat`,
            tone: 'amber',
          })
        } else if (queueMB > 0.02) {
          log = emit(log, t, {
            source: 'write_buff_list',
            destination: 'RAM',
            kind: 'GROW',
            detail: `${queueMB.toFixed(2)} MB queued · nobody is draining it`,
            tone: queueMB > 0.7 ? 'red' : 'amber',
          })
        }
      } else {
        log = emit(log, t, {
          source: 'socket',
          destination: 'client A',
          kind: 'DRAIN',
          detail: `kernel ${(kernelMB * 1000).toFixed(0)} KB · queue ${queueMB.toFixed(2)} MB`,
          tone: 'green',
        })
      }
    }
  }

  state.t = t
  state.log = log
  state.kernelMB = kernelMB
  state.queueMB = queueMB
  state.cpu = cpu
  state.blocked = blocked
  state.paused = paused
  state.clientBWaiting = clientBWaiting
  state.eagainLogged = eagainLogged
  state.logClock = logClock
  state.history.queue = sample(state.history.queue, queueMB)
  state.history.cpu = sample(state.history.cpu, cpu)
  return state
}

/** Uncapped bars use a 10 MB scale; the capped queue fills its bar at 1 MB. */
function queueBarPct(queueMB: number, capped: boolean): number {
  return capped
    ? clamp(queueMB * 100, 0, 100)
    : clamp((queueMB / UNBOUNDED_BAR_SCALE_MB) * 100, 0, 100)
}

function present(state: Stage8State, settings: Settings): SnapshotBase<8, Stage8View> {
  const capped = settings.cap === 'capped'
  const neverReads = settings.reads === 'never reads'
  const { blocked, paused, queueMB, kernelMB, cpu } = state
  const waiting = Math.floor(state.clientBWaiting)
  const spinPerSec = neverReads && !blocked ? SPIN_WAKES_PER_SEC : 0
  const kernelFull = kernelMB > KERNEL_BUFFER_MB * 0.95
  const queuePct = queueBarPct(queueMB, capped)
  const queueTone: EventTone = queueMB > 0.7 ? 'red' : queueMB > 0.05 ? 'amber' : 'green'
  const cpuTone: EventTone = cpu > 85 ? 'red' : cpu > 55 ? 'amber' : 'green'

  const metrics: MetricTile[] = [
    {
      id: 'cpu',
      label: 'CPU USAGE',
      value: `${cpu.toFixed(0)}%`,
      sub: blocked ? 'blocked in kernel' : 'single thread',
      tone: cpuTone,
      provenance: 'simulated',
      provenanceNote: 'Live tick model of the eXpServer Stage 8 htop experiment.',
      barPercent: cpu,
    },
    {
      id: 'spin',
      label: 'EPOLLOUT WAKES',
      value: spinPerSec > 0 ? `${spinPerSec / 1000}k/s` : '0',
      sub: blocked ? 'thread asleep' : neverReads ? 'level-triggered' : 'idle',
      tone: spinPerSec > 0 ? 'red' : 'green',
      provenance: 'simulated',
      provenanceNote: 'An idle socket is always write-ready, so level-triggered epoll fires nonstop.',
      barPercent: spinPerSec > 0 ? 100 : 0,
    },
    {
      id: 'queue',
      label: 'WRITE QUEUE',
      value: queueMB.toFixed(2),
      unit: 'MB',
      sub: capped ? 'cap 1 MB' : 'unbounded',
      tone: queueTone,
      provenance: 'simulated',
      provenanceNote: 'User-space bytes retained after send() returned EAGAIN.',
      barPercent: queuePct,
    },
    {
      id: 'clientB',
      label: 'CLIENT B',
      value: blocked ? `${waiting} QUEUED` : 'SERVED',
      sub: blocked ? 'no reply at all' : '~2 ms round trip',
      tone: blocked ? 'red' : 'green',
      provenance: 'model',
      provenanceNote: 'A single-threaded loop cannot accept or read while blocked in send().',
    },
  ]

  const gauges: LiveGauge[] = [
    {
      id: 'kbuf',
      label: 'KERNEL SEND BUFFER',
      value: `${(kernelMB * 1000).toFixed(0)} / ${(KERNEL_BUFFER_MB * 1000).toFixed(0)} KB`,
      pct: clamp((kernelMB / KERNEL_BUFFER_MB) * 100, 0, 100),
      tone: kernelFull ? 'red' : 'green',
    },
    {
      id: 'ubuf',
      label: 'WRITE_BUFF_LIST',
      value: `${queueMB.toFixed(2)} MB`,
      pct: queuePct,
      tone: queueTone,
      markerPct: capped ? 100 : undefined,
      note: capped ? 'hard cap' : 'no limit',
    },
    {
      id: 'cpu',
      label: 'CPU CORE',
      value: `${cpu.toFixed(0)}%`,
      pct: cpu,
      tone: cpu > 85 ? 'red' : 'green',
    },
  ]

  const series: LiveSeries[] = [
    { id: 'queue', label: 'WRITE QUEUE', tone: 'amber', unit: 'MB', data: state.history.queue },
    { id: 'cpu', label: 'CPU', tone: cpuTone === 'red' ? 'red' : 'green', unit: '%', data: state.history.cpu, max: 100 },
  ]

  let status: LiveStatus
  if (blocked) status = { text: 'LOOP FROZEN — blocking send()', tone: 'red' }
  else if (paused) status = { text: 'BACKPRESSURE — reads paused at 1 MB', tone: 'amber' }
  else if (neverReads && queueMB > 0.6) status = { text: 'QUEUE CLIMBING — no backpressure', tone: 'red' }
  else if (neverReads) status = { text: 'EAGAIN — replies piling up in user space', tone: 'amber' }
  else status = { text: 'FLOWING — kernel and queue draining', tone: 'green' }

  const nodes: Record<string, NodeLiveState> = {
    clientA: { status: 'active', badge: 'streaming' },
    clientB: {
      status: blocked ? 'error' : 'healthy',
      badge: blocked ? `${waiting} queued` : '2 ms',
    },
    loop: { status: blocked ? 'error' : 'active', badge: blocked ? 'BLOCKED' : 'non-blocking' },
    queue: {
      status: queueMB > 0.7 ? 'error' : queueMB > 0.05 ? 'busy' : 'healthy',
      badge: `${queueMB.toFixed(2)} MB`,
      fillRatio: clamp(queuePct / 100, 0, 1),
      fillLabel: `${queueMB.toFixed(2)} MB`,
    },
    kbuf: {
      status: kernelFull ? 'blocked' : 'healthy',
      badge: kernelFull ? 'FULL' : 'flowing',
      fillRatio: clamp(kernelMB / KERNEL_BUFFER_MB, 0, 1),
      fillLabel: `${(kernelMB * 1000).toFixed(0)} KB`,
    },
  }

  const edges: Record<string, EdgeLiveState> = {
    'a-loop': { status: 'flowing', tone: 'blue' },
    'b-loop': { status: blocked ? 'error' : 'flowing', tone: blocked ? 'red' : 'green' },
    'loop-q': {
      status: blocked ? 'stalled' : queueMB > 0.05 ? 'flooding' : 'flowing',
      tone: queueMB > 0.05 ? 'amber' : 'green',
    },
    'q-kbuf': {
      status: kernelFull ? 'stalled' : 'flowing',
      tone: kernelFull ? 'red' : 'green',
    },
    'kbuf-a': { status: kernelFull ? 'blocked' : 'flowing', tone: 'blue' },
  }

  return {
    stageId: 8,
    t: state.t,
    log: state.log,
    metrics,
    gauges,
    series,
    status,
    nodes,
    edges,
    view: {
      blocked,
      clientBWaiting: waiting,
      queuedMB: queueMB,
      spinKPerSec: spinPerSec / 1000,
    },
  }
}

export const stage8Engine: LiveEngine<Stage8State, SnapshotBase<8, Stage8View>> = {
  create,
  step,
  present,
}
