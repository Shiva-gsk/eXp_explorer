import type { EdgeLiveState, EventTone, MetricTile, NodeLiveState } from '../stage-types'

/** Experiment controls for the active stage, keyed by control id. */
export type Settings = Record<string, string>

/** A single line in the live event stream. */
export interface LiveLog {
  id: number
  t: string
  source: string
  /** Where the effect of this line lands (shown in the event table). */
  destination: string
  kind: string
  detail: string
  tone: EventTone
}

/** A horizontal fill bar rendered in the live console. */
export interface LiveGauge {
  id: string
  label: string
  value: string
  /** Fill percentage, 0..100. */
  pct: number
  tone: EventTone
  note?: string
  /** Optional threshold marker position, 0..100. */
  markerPct?: number
}

/** A time-series history rendered as a sparkline. */
export interface LiveSeries {
  id: string
  label: string
  tone: EventTone
  unit?: string
  data: number[]
  max?: number
}

export interface LiveServer {
  id: string
  label: string
  port: string
  ok: number
  err: number
  up: boolean
}

export interface LiveStatus {
  text: string
  tone: EventTone
}

/** State every stage keeps: simulated clock and newest-first log. */
export interface BaseState {
  /** Simulated seconds since the experiment started. */
  t: number
  log: LiveLog[]
}

/** What a stage engine receives on every tick. */
export interface LiveContext {
  dt: number
  load: number
  settings: Settings
}

/** Fields shared by every snapshot handed to the UI. */
export interface SnapshotBase<Id extends number, View> {
  stageId: Id
  t: number
  log: LiveLog[]
  metrics: MetricTile[]
  gauges: LiveGauge[]
  series: LiveSeries[]
  status: LiveStatus
  nodes: Record<string, NodeLiveState>
  edges: Record<string, EdgeLiveState>
  /** Stage-specific values rendered by the live console. */
  view: View
}

/**
 * A stage simulation is three plain functions over its own state type:
 * create → step (mutates and returns the state) → present (fresh UI snapshot).
 */
export interface LiveEngine<S extends BaseState, Snapshot extends SnapshotBase<number, unknown>> {
  create(settings: Settings): S
  step(state: S, ctx: LiveContext): S
  present(state: S, settings: Settings, load: number): Snapshot
}
