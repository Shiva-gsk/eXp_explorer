export type EventTone = 'blue' | 'green' | 'amber' | 'violet' | 'red'

export type ProvenanceKind = 'model' | 'simulated' | 'derived'

export type NodeKind =
  | 'client'
  | 'clients'
  | 'listener'
  | 'core'
  | 'loop'
  | 'epoll'
  | 'buffer'
  | 'pipe'
  | 'upstream'
  | 'file'
  | 'session'
  | 'lb'
  | 'shield'
  | 'server'
  | 'redirect'
  | 'directory'
  | 'gzip'

export type NodeStatus = 'idle' | 'active' | 'healthy' | 'busy' | 'blocked' | 'error'

export type EdgeStatus = 'idle' | 'flowing' | 'stalled' | 'flooding' | 'blocked' | 'error'

export interface StageNodeDef {
  id: string
  label: string
  sublabel?: string
  kind: NodeKind
  /** Normalized canvas coordinates in 0..1000 x 0..420 viewBox */
  x: number
  y: number
  /** 3D position for the optional React Three Fiber view */
  pos3d: [number, number, number]
  structName?: string
  role: string
}

export interface StageEdgeDef {
  id: string
  from: string
  to: string
  label?: string
  dashed?: boolean
  bidirectional?: boolean
}

export interface ControlDef {
  id: string
  label: string
  description: string
  options: Array<{
    value: string
    label: string
    short?: string
  }>
  defaultValue: string
}

export interface ScenarioPreset {
  id: string
  label: string
  tone: 'default' | 'good' | 'warn' | 'danger'
  outcome: string
  values: Record<string, string>
}

export interface MetricTile {
  id: string
  label: string
  value: string
  unit?: string
  sub?: string
  tone: 'neutral' | 'blue' | 'green' | 'amber' | 'red' | 'violet'
  provenance: ProvenanceKind
  provenanceNote: string
  /** Optional 0..100 progress bar rendered inside or below tile */
  barPercent?: number
}

export interface EventRow {
  index: number
  time: string
  source: string
  destination: string
  kind: string
  detail: string
  size?: string
  tone: EventTone
  activeNodes: string[]
  activeEdges: string[]
  /** Optional sequence lifeline IDs */
  seqFrom?: string
  seqTo?: string
  seqLabel?: string
}

export interface GuidedStep {
  id: string
  shortLabel: string
  badge: string
  badgeTone: 'blue' | 'green' | 'amber' | 'red' | 'violet'
  title: string
  body: string
  callout?: string
  eventIndex: number
}

export interface NodeLiveState {
  status: NodeStatus
  badge?: string
  badgeTone?: 'blue' | 'green' | 'amber' | 'red' | 'violet'
  /** Optional 0..1 fill ratio rendered inside pipe/buffer/server nodes */
  fillRatio?: number
  fillLabel?: string
}

export interface EdgeLiveState {
  status: EdgeStatus
  tone?: EventTone
  rate?: number
  label?: string
}

export interface CodeSnippet {
  filename: string
  caption: string
  code: string
}

export interface StageMeta {
  id: number
  /** Roadmap phase: 0 TCP foundations, 1 core architecture, 2 HTTP & config, 3 security & scaling. */
  phase: 0 | 1 | 2 | 3
  phaseLabel: string
  title: string
  shortTitle: string
  subtitle: string
  description: string
  bigIdea: string
  port: string
  docUrl: string
  badge?: 'LIVE CONTROLS' | 'CONFIG LAB' | 'PREVIEW'
  concepts: string[]
  learnItems: string[]
  keyFiles: string[]
  nodes: StageNodeDef[]
  edges: StageEdgeDef[]
  controls?: ControlDef[]
  presets?: ScenarioPreset[]
  /** Stage 16–20 render the real-time xps_config.json Config Lab. */
  configLab?: boolean
  snippet: CodeSnippet
  legend: Array<{ label: string; tone: EventTone }>
}

export interface SimulationOutput {
  metrics: MetricTile[]
  events: EventRow[]
  steps: GuidedStep[]
  nodeStates: Record<string, NodeLiveState>
  edgeStates: Record<string, EdgeLiveState>
  impactTitle: string
  impactSummary: string
  impactTone: 'blue' | 'green' | 'amber' | 'red'
  cpuSeries?: number[]
  memSeries?: number[]
  bufferFill?: { used: number; limit: number; unit: string; blocked: boolean }
}

/** Lightweight runtime validator ensuring every stage stays self-consistent. */
export function validateStages(list: StageMeta[]): StageMeta[] {
  const seenIds = new Set<number>()
  for (const stage of list) {
    if (seenIds.has(stage.id)) {
      throw new Error(`Duplicate stage id: ${stage.id}`)
    }
    seenIds.add(stage.id)
    const nodeIds = new Set(stage.nodes.map((n) => n.id))
    for (const edge of stage.edges) {
      if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) {
        throw new Error(`Stage ${stage.id} edge ${edge.id} references unknown node`)
      }
    }
    if (stage.controls) {
      for (const control of stage.controls) {
        if (!control.options.some((o) => o.value === control.defaultValue)) {
          throw new Error(`Stage ${stage.id} control ${control.id} defaultValue not in options`)
        }
      }
    }
  }
  return list
}
