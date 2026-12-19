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
 * Stage 9 — level-triggered vs edge-triggered (EPOLLET) epoll.
 *
 * Timeline the viewer can follow at any load:
 *   0.25 s – 1.45 s  five burst clients connect (one every 0.3 s), filling the accept queue
 *   ~1.75 s          the pending edge wake is delivered
 *                      · drain ON  → while(1) accept() empties all five, then epoll_wait sleeps
 *                      · drain OFF → one accept() pops a client, four stay stranded forever
 *   level mode       epoll_wait never sleeps: it keeps firing at 8 wakes/s (scaled for the
 *                    timeline; a real idle socket spins ~100k/s) and pins the CPU near 97%.
 */
const BURST_CLIENTS = 5
/** First burst SYN lands this many seconds after reset. */
const FIRST_ARRIVAL_AT = 0.25
/** Gap between the five burst SYNs — slow enough to watch the queue fill. */
const ARRIVAL_EVERY_SEC = 0.3
/** Delay before epoll delivers the pending edge, so the whole burst lands first. */
const EDGE_WAKE_DELAY_SEC = 1.5
/** Scaled level-triggered wake rate (8/s reads clearly; real epoll does ~100k/s). */
const LEVEL_WAKES_PER_SEC = 8
const MAX_LEVEL_WAKES_PER_TICK = 4
/** Wake timeline: 24 cells, each fading out over this many seconds. */
const WAKE_CELLS = 24
const WAKE_CELL_LIFETIME_SEC = 0.75
const EPOLL_LOG_EVERY_SEC = 1.4
const STRANDED_LOG_EVERY_SEC = 2.4
const SLEEP_LOG_EVERY_SEC = 2.4
const CPU_SLEEPING = 1
const CPU_SPINNING = 97

export interface Stage9View {
  level: boolean
  drainOn: boolean
  /** Clients that have connected so far (out of the burst of five). */
  arrived: number
  accepted: number
  waiting: number
  /** Total epoll wakes since reset. */
  wakes: number
  /** Scaled wakes per second (level mode only). */
  wakeRate: number
  /** 24-cell wake timeline intensities, 0..1, advancing one cell per wake. */
  cells: number[]
}

interface Stage9State extends BaseState {
  arrived: number
  arrivalClock: number
  accepted: number
  waiting: number
  /** Edge mode: a connection transition was seen; its wake is on the way. */
  edgePending: boolean
  edgeClock: number
  /** Level mode: fractional wakes accrued. */
  wakeAcc: number
  wakes: number
  cells: number[]
  cpu: number
  logClock: number
  history: { cpu: number[]; backlog: number[] }
}

function create(): Stage9State {
  return {
    t: 0,
    log: [],
    arrived: 0,
    arrivalClock: FIRST_ARRIVAL_AT,
    accepted: 0,
    waiting: 0,
    edgePending: false,
    edgeClock: 0,
    wakeAcc: 0,
    wakes: 0,
    cells: new Array<number>(WAKE_CELLS).fill(0),
    cpu: CPU_SLEEPING,
    logClock: 0.15,
    history: { cpu: [], backlog: [] },
  }
}

function step(state: Stage9State, { dt, settings }: LiveContext): Stage9State {
  const level = !settings.trigger.startsWith('edge')
  const drainOn = settings.drain === 'on'
  const t = state.t + dt
  let log = state.log
  let { arrived, accepted, waiting, wakes, wakeAcc, arrivalClock, logClock } = state
  let edgePending = state.edgePending
  let edgeClock = state.edgeClock

  // 1. Burst arrivals: five clients connect back-to-back.
  if (arrived < BURST_CLIENTS) {
    arrivalClock -= dt
    if (arrivalClock <= 0) {
      arrivalClock = ARRIVAL_EVERY_SEC
      arrived += 1
      waiting += 1
      log = emit(log, t, {
        source: `client ${arrived}`,
        destination: 'accept queue',
        kind: 'NEW CONN',
        detail: `SYN completes in the kernel · queue ${waiting} / ${BURST_CLIENTS}`,
        tone: 'blue',
      })
      if (arrived === 1) {
        // The queue going from empty to readable is the transition EPOLLET reports once.
        edgePending = true
        edgeClock = EDGE_WAKE_DELAY_SEC
      }
    }
  }

  // 2. One epoll wake: run the ready handler.
  const deliverWake = () => {
    wakes += 1
    state.cells[wakes % WAKE_CELLS] = 1
    if (waiting === 0) return

    if (drainOn) {
      log = emit(log, t, {
        source: 'accept()',
        destination: 'accept queue',
        kind: 'DRAIN',
        detail: `while(1) until EAGAIN → all ${waiting} waiting client${waiting === 1 ? '' : 's'} accepted`,
        tone: 'green',
      })
      accepted += waiting
      waiting = 0
      return
    }

    accepted += 1
    waiting -= 1
    if (level) {
      log = emit(log, t, {
        source: 'accept()',
        destination: 'accept queue',
        kind: 'ACCEPT',
        detail:
          waiting > 0
            ? `single accept() → 1 accepted, ${waiting} still queued for the next wake`
            : 'single accept() → 1 accepted, queue empty',
        tone: waiting > 0 ? 'amber' : 'green',
      })
    } else {
      log = emit(log, t, {
        source: 'accept()',
        destination: 'accept queue',
        kind: waiting > 0 ? 'STRANDED' : 'DRAIN',
        detail:
          waiting > 0
            ? `single accept() → 1 accepted, ${waiting} stranded: the queue never empties, so no new edge fires`
            : 'single accept() → 1 accepted, queue empty',
        tone: waiting > 0 ? 'red' : 'green',
      })
    }
  }

  // 3. Deliver wakes according to the epoll trigger mode.
  if (level) {
    wakeAcc += LEVEL_WAKES_PER_SEC * dt
    let guard = 0
    while (wakeAcc >= 1 && guard < MAX_LEVEL_WAKES_PER_TICK) {
      wakeAcc -= 1
      guard += 1
      deliverWake()
    }
  } else if (edgePending) {
    edgeClock -= dt
    if (edgeClock <= 0) {
      edgePending = false
      deliverWake()
    }
  }

  // 4. Fade the wake timeline cells.
  for (let i = 0; i < WAKE_CELLS; i += 1) {
    state.cells[i] = Math.max(0, state.cells[i] - dt / WAKE_CELL_LIFETIME_SEC)
  }

  // 5. CPU follows the trigger mode with a little jitter.
  const jitter = Math.sin(t * 5.1) * 1.6
  state.cpu = approach(state.cpu, level ? CPU_SPINNING + jitter : CPU_SLEEPING, 4, dt)

  // 6. A recurring log line narrates the steady state.
  logClock -= dt
  if (logClock <= 0) {
    if (level) {
      logClock = EPOLL_LOG_EVERY_SEC
      log = emit(log, t, {
        source: 'epoll_wait',
        destination: 'CPU core',
        kind: 'EPOLLOUT',
        detail: 'idle socket is still writable → returns at once, loop spins',
        tone: 'red',
      })
    } else if (edgePending) {
      logClock = 0.2
    } else if (waiting > 0) {
      logClock = STRANDED_LOG_EVERY_SEC
      log = emit(log, t, {
        source: 'accept queue',
        destination: 'accept queue',
        kind: 'STRANDED',
        detail: `${waiting} client${waiting === 1 ? '' : 's'} waiting · no new edge will ever fire for them`,
        tone: 'red',
      })
    } else {
      logClock = SLEEP_LOG_EVERY_SEC
      log = emit(log, t, {
        source: 'epoll_wait',
        destination: 'CPU core',
        kind: 'SLEEP',
        detail: 'no ready flags → timeout -1, thread asleep',
        tone: 'green',
      })
    }
  }

  state.t = t
  state.log = log
  state.arrived = arrived
  state.accepted = accepted
  state.waiting = waiting
  state.wakes = wakes
  state.wakeAcc = wakeAcc
  state.arrivalClock = arrivalClock
  state.edgePending = edgePending
  state.edgeClock = edgeClock
  state.logClock = logClock
  state.history.cpu = sample(state.history.cpu, state.cpu)
  state.history.backlog = sample(state.history.backlog, waiting)
  return state
}

function present(state: Stage9State, settings: Settings): SnapshotBase<9, Stage9View> {
  const level = !settings.trigger.startsWith('edge')
  const drainOn = settings.drain === 'on'
  const { arrived, accepted, waiting, wakes, cpu, edgePending } = state
  const wakeRate = level ? LEVEL_WAKES_PER_SEC : 0
  const backlogPct = clamp((waiting / BURST_CLIENTS) * 100, 0, 100)
  /** Waiting clients in edge mode are only truly stranded once no wake is coming. */
  const stranded = !level && !edgePending && waiting > 0
  const cpuTone: EventTone = cpu > 80 ? 'red' : cpu > 20 ? 'amber' : 'green'

  const metrics: MetricTile[] = [
    {
      id: 'cpu',
      label: 'IDLE CPU',
      value: `${cpu.toFixed(0)}%`,
      sub: level ? 'busy loop' : 'sleeping',
      tone: cpuTone,
      provenance: 'simulated',
      provenanceNote: 'Mirrors the Stage 8 vs Stage 9 htop experiment.',
      barPercent: cpu,
    },
    {
      id: 'fires',
      label: 'EPOLLOUT FIRES',
      value: level ? '142k/s' : '0',
      sub: level ? 'never blocks' : 'only on change',
      tone: level ? 'red' : 'green',
      provenance: 'simulated',
      provenanceNote: 'Level mode re-reports readiness forever; edge mode reports the transition once.',
      barPercent: level ? 100 : 0,
    },
    {
      id: 'accepted',
      label: 'ACCEPTED',
      value: `${accepted} / ${BURST_CLIENTS}`,
      sub: drainOn ? 'drain loop on' : 'single accept()',
      tone: waiting > 0 ? (level ? 'amber' : 'red') : accepted === BURST_CLIENTS ? 'green' : 'blue',
      provenance: 'model',
      provenanceNote: 'accept() until EAGAIN empties the backlog in one wake.',
      barPercent: (accepted / BURST_CLIENTS) * 100,
    },
    {
      id: 'queue',
      label: 'ACCEPT QUEUE',
      value: `${waiting}`,
      sub:
        waiting > 0
          ? level
            ? 'drains on the next wake'
            : edgePending
              ? 'wake on the way'
              : 'clients stranded'
          : 'empty',
      tone: waiting > 0 ? (level ? 'amber' : 'red') : 'green',
      provenance: 'model',
      provenanceNote: 'Edge mode fires once per transition, so a backlog that never empties gets no second chance.',
    },
  ]

  const gauges: LiveGauge[] = [
    {
      id: 'cpu',
      label: 'CPU CORE',
      value: `${cpu.toFixed(0)}%`,
      pct: cpu,
      tone: cpu > 80 ? 'red' : 'green',
    },
    {
      id: 'backlog',
      label: 'ACCEPT BACKLOG',
      value: `${waiting} waiting`,
      pct: backlogPct,
      tone: waiting > 0 ? (level ? 'amber' : 'red') : 'green',
    },
    {
      id: 'wakes',
      label: 'WAKE RATE (SCALED)',
      value: level ? `${LEVEL_WAKES_PER_SEC} / s` : `${wakes} total`,
      pct: level ? 100 : Math.min(100, wakes * 20),
      tone: level ? 'red' : 'green',
      note: level ? 'real epoll: ~100k wakes/s' : 'one wake per queue transition',
    },
  ]

  const series: LiveSeries[] = [
    { id: 'cpu', label: 'CPU', tone: cpuTone === 'red' ? 'red' : 'green', unit: '%', data: state.history.cpu, max: 100 },
    { id: 'backlog', label: 'ACCEPT QUEUE', tone: 'amber', unit: 'clients', data: state.history.backlog, max: BURST_CLIENTS },
  ]

  let status: LiveStatus
  if (level) {
    status = { text: 'LEVEL — epoll_wait never sleeps', tone: 'red' }
  } else if (edgePending) {
    status = { text: 'EDGE — burst arriving, wake pending', tone: 'blue' }
  } else if (waiting > 0) {
    status = {
      text: `EDGE — ${waiting} client${waiting === 1 ? '' : 's'} stranded in the queue`,
      tone: 'red',
    }
  } else if (accepted < BURST_CLIENTS) {
    status = { text: 'EDGE — waiting for clients to connect', tone: 'green' }
  } else {
    status = { text: 'EDGE — drained, then asleep at ~1% CPU', tone: 'green' }
  }

  const nodes: Record<string, NodeLiveState> = {
    burst: {
      status: arrived >= BURST_CLIENTS ? 'active' : 'busy',
      badge: `${arrived} / ${BURST_CLIENTS} sent`,
    },
    epoll: { status: level ? 'error' : 'healthy', badge: level ? 'LEVEL' : 'EPOLLET' },
    listener: {
      status: stranded ? 'error' : waiting > 0 ? 'busy' : 'healthy',
      badge: `${accepted} accepted`,
    },
    flags: {
      status: level ? 'busy' : 'healthy',
      badge: level ? 'spin' : edgePending ? 'waking' : 'sleep',
    },
    cpu: {
      status: cpu > 80 ? 'error' : 'healthy',
      badge: `${cpu.toFixed(0)}%`,
      fillRatio: cpu / 100,
      fillLabel: `${cpu.toFixed(0)}%`,
    },
  }

  const edges: Record<string, EdgeLiveState> = {
    'b-ep': { status: 'flowing', tone: 'blue' },
    'b-ls': { status: stranded ? 'error' : 'flowing', tone: stranded ? 'red' : 'green' },
    'ep-fl': { status: level ? 'flooding' : 'flowing', tone: level ? 'red' : 'green' },
    'ls-fl': { status: stranded ? 'stalled' : 'flowing', tone: stranded ? 'red' : 'green' },
    'fl-cpu': { status: level ? 'flooding' : 'idle', tone: level ? 'red' : 'green' },
  }

  return {
    stageId: 9,
    t: state.t,
    log: state.log,
    metrics,
    gauges,
    series,
    status,
    nodes,
    edges,
    view: {
      level,
      drainOn,
      arrived,
      accepted,
      waiting,
      wakes,
      wakeRate,
      cells: [...state.cells],
    },
  }
}

export const stage9Engine: LiveEngine<Stage9State, SnapshotBase<9, Stage9View>> = {
  create,
  step,
  present,
}
