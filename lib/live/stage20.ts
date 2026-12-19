import type { EdgeLiveState, MetricTile, NodeLiveState } from '../stage-types'
import { approach, clamp, emit } from './shared'
import type {
  BaseState,
  LiveContext,
  LiveEngine,
  LiveGauge,
  LiveLog,
  LiveServer,
  LiveStatus,
  Settings,
  SnapshotBase,
} from './types'

/**
 * Stage 20 — load balancing across three upstreams.
 *
 * Requests are emitted slowly on purpose: one every 0.5 s at the default 60%
 * load (every 0.3 s at 100%), so each routing decision, 502, and counter
 * increment can be read as it lands in the event stream.
 */
const REQUESTS_PER_SEC_PER_LOAD = 1 / 30
/** Safety bound on requests emitted within one tick. */
const MAX_REQUESTS_PER_TICK = 4
const INITIAL_LATENCY_MS = 12
const FAILED_LATENCY_MS = 24

const UPSTREAMS = [
  { id: 's0', label: 'Upstream A', port: ':3000' },
  { id: 's1', label: 'Upstream B', port: ':3001' },
  { id: 's2', label: 'Upstream C', port: ':3002' },
] as const

/** Round-robin ignores the client IP; it just cycles through these. */
const RR_CLIENTS = ['127.0.0.1', '127.0.0.2', '127.0.0.3'] as const

/**
 * Client IPs seen by ip_hash, chosen so inet_pton(ip) % 3 spreads unevenly:
 * one hot IP (127.0.0.1) sends three of every six requests to the same upstream.
 */
const HASH_CYCLE = [
  { client: '127.0.0.1', target: 1 },
  { client: '127.0.0.1', target: 1 },
  { client: '127.0.0.2', target: 2 },
  { client: '127.0.0.1', target: 1 },
  { client: '127.0.0.3', target: 0 },
  { client: '127.0.0.2', target: 2 },
] as const

export interface Stage20View {
  strategy: 'round_robin' | 'ip_hash'
  serverC: 'healthy' | 'down'
  servers: LiveServer[]
  rps: number
  errRate: number
  total: number
  failed: number
}

interface Stage20State extends BaseState {
  /** Requests issued so far: the round-robin counter and IP cycle index. */
  sent: number
  /** Fractional requests accrued toward the next emission. */
  reqAcc: number
  ok: [number, number, number]
  err: [number, number, number]
  latencyMs: number
}

function create(): Stage20State {
  return {
    t: 0,
    log: [],
    sent: 0,
    reqAcc: 0,
    ok: [0, 0, 0],
    err: [0, 0, 0],
    latencyMs: INITIAL_LATENCY_MS,
  }
}

function step(state: Stage20State, { dt, load, settings }: LiveContext): Stage20State {
  const ipHash = settings.strategy === 'ip_hash'
  const cDown = settings.serverC === 'down'
  const rate = REQUESTS_PER_SEC_PER_LOAD * load
  const t = state.t + dt
  let log = state.log

  state.reqAcc += rate * dt
  let guard = 0
  while (state.reqAcc >= 1 && guard < MAX_REQUESTS_PER_TICK) {
    state.reqAcc -= 1
    guard += 1

    const n = state.sent
    state.sent += 1
    const cycle = n % 6
    const client = ipHash ? HASH_CYCLE[cycle].client : RR_CLIENTS[n % 3]
    const target = ipHash ? HASH_CYCLE[cycle].target : n % 3
    const { port } = UPSTREAMS[target]
    const pick = ipHash ? `inet_pton(${client}) % 3 = ${target}` : `counter ${n} % 3 = ${target}`

    if (cDown && target === 2) {
      state.err[target] += 1
      log = emit(log, t, {
        source: client,
        destination: `upstream C ${port}`,
        kind: '502',
        detail: `${pick} → dead ${port}, no health check to remove it`,
        tone: 'red',
      })
    } else {
      state.ok[target] += 1
      log = emit(log, t, {
        source: client,
        destination: `upstream ${'ABC'[target]} ${port}`,
        kind: ipHash ? 'IP_HASH' : 'ROUND_ROBIN',
        detail: ipHash ? `${pick} → ${port} (sticky)` : `${pick} → ${port}`,
        tone: ipHash ? 'amber' : 'green',
      })
    }
  }

  state.latencyMs = approach(state.latencyMs, cDown ? FAILED_LATENCY_MS : INITIAL_LATENCY_MS, 2, dt)
  state.t = t
  state.log = log
  return state
}

function present(state: Stage20State, settings: Settings, load: number): SnapshotBase<20, Stage20View> {
  const strategy = settings.strategy === 'ip_hash' ? 'ip_hash' : 'round_robin'
  const ipHash = strategy === 'ip_hash'
  const serverC = settings.serverC === 'down' ? 'down' : 'healthy'
  const cDown = serverC === 'down'
  const rate = REQUESTS_PER_SEC_PER_LOAD * load
  const { ok, err, sent, latencyMs } = state

  const routed = [ok[0] + err[0], ok[1] + err[1], ok[2] + err[2]]
  const total = routed[0] + routed[1] + routed[2]
  const failed = err[0] + err[1] + err[2]
  const errRate = total > 0 ? (failed / total) * 100 : 0
  const sum = Math.max(1, total)
  const maxShare = Math.max(...routed) / sum
  const minShare = Math.min(...routed) / sum
  const skewPct = (maxShare - minShare) * 100

  const servers: LiveServer[] = UPSTREAMS.map((upstream, i) => ({
    id: upstream.id,
    label: upstream.label,
    port: upstream.port,
    ok: ok[i],
    err: err[i],
    up: !(cDown && i === 2),
  }))

  const metrics: MetricTile[] = [
    {
      id: 'rps',
      label: 'THROUGHPUT',
      value: rate.toFixed(1),
      unit: 'req/s',
      sub: `${load}% traffic load`,
      tone: 'blue',
      provenance: 'simulated',
      provenanceNote: 'Watchable cadence: about 2 requests/s at 60% load so each routing decision can be read.',
    },
    {
      id: 'err',
      label: 'ERROR RATE',
      value: `${errRate.toFixed(0)}%`,
      sub: `${failed} of ${total} failed`,
      tone: errRate > 20 ? 'red' : errRate > 0 ? 'amber' : 'green',
      provenance: 'derived',
      provenanceNote: 'Failed requests divided by all requests routed in this run.',
      barPercent: errRate,
    },
    {
      id: 'healthy',
      label: 'HEALTHY POOL',
      value: `${cDown ? 2 : 3} / 3`,
      sub: cDown ? 'C down · no health checks' : 'all upstreams up',
      tone: cDown ? 'red' : 'green',
      provenance: 'model',
      provenanceNote: 'Stage 20 has no active health checks, so a dead upstream stays in rotation.',
    },
    {
      id: 'split',
      label: 'LOAD SPLIT',
      value: `${routed[0]}·${routed[1]}·${routed[2]}`,
      sub: ':3000 · :3001 · :3002',
      tone: ipHash ? 'amber' : 'blue',
      provenance: 'derived',
      provenanceNote: 'Requests routed to each upstream index.',
    },
  ]

  const gauges: LiveGauge[] = [
    {
      id: 'err',
      label: 'ERROR RATE',
      value: `${errRate.toFixed(1)}%`,
      pct: errRate,
      tone: errRate > 20 ? 'red' : errRate > 0 ? 'amber' : 'green',
    },
    {
      id: 'balance',
      label: 'BALANCE SPREAD',
      value: `${Math.round(skewPct)}% skew`,
      pct: maxShare * 100,
      tone: ipHash ? 'amber' : 'green',
      note: 'largest share of traffic',
    },
    {
      id: 'lat',
      label: 'AVG LATENCY',
      value: `${latencyMs.toFixed(0)} ms`,
      pct: clamp(latencyMs * 2, 0, 100),
      tone: 'blue',
    },
  ]

  let status: LiveStatus
  if (cDown) {
    status = { text: 'UPSTREAM C DOWN — requests still routed there', tone: 'red' }
  } else if (ipHash) {
    status = { text: 'IP_HASH — sticky, but uneven under skewed clients', tone: 'amber' }
  } else {
    status = { text: 'ROUND_ROBIN — even split across 3 upstreams', tone: 'green' }
  }

  const nodes: Record<string, NodeLiveState> = {
    clients: { status: 'active', badge: `${sent} req` },
    lb: { status: 'healthy', badge: `${rate.toFixed(1)}/s` },
  }
  servers.forEach((server, i) => {
    const down = !server.up
    nodes[server.id] = {
      status: down ? 'error' : 'healthy',
      badge: down ? 'DOWN' : `${server.ok} ok`,
      fillRatio: down ? 0 : routed[i] / sum,
      fillLabel: down ? 'DOWN' : `${Math.round((routed[i] / sum) * 100)}%`,
    }
  })

  const edges: Record<string, EdgeLiveState> = {
    'c-lb': { status: 'flowing', tone: 'blue' },
    'lb-s0': { status: 'flowing', tone: 'green' },
    'lb-s1': { status: 'flowing', tone: 'green' },
    'lb-s2': { status: cDown ? 'error' : 'flowing', tone: cDown ? 'red' : 'green' },
  }

  return {
    stageId: 20,
    t: state.t,
    log: state.log,
    metrics,
    gauges,
    series: [],
    status,
    nodes,
    edges,
    view: { strategy, serverC, servers, rps: rate, errRate, total, failed },
  }
}

export const stage20Engine: LiveEngine<Stage20State, SnapshotBase<20, Stage20View>> = {
  create,
  step,
  present,
}
