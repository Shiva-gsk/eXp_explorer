'use client'

import { useState } from 'react'
import { X } from 'lucide-react'
import {
  type EdgeLiveState,
  type EventRow,
  type EventTone,
  type NodeKind,
  type NodeLiveState,
  type StageEdgeDef,
  type StageMeta,
  type StageNodeDef,
} from '@/lib/stage-types'

const TONE_COLOR: Record<EventTone, string> = {
  blue: '#3b82f6',
  green: '#10b981',
  amber: '#f59e0b',
  violet: '#8b5cf6',
  red: '#ef4444',
}

interface IsometricDiagramProps {
  stage: StageMeta
  nodeStates: Record<string, NodeLiveState>
  edgeStates: Record<string, EdgeLiveState>
  activeEvent?: EventRow
  playing: boolean
  speed: number
  reducedMotion: boolean
}

/** Smooth curved path between two nodes with a gentle arc offset for parallel edges. */
function buildEdgePath(from: StageNodeDef, to: StageNodeDef, curveOffset = 0): string {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const len = Math.hypot(dx, dy) || 1
  const nx = -dy / len
  const ny = dx / len
  const mx = (from.x + to.x) / 2 + nx * curveOffset
  const my = (from.y + to.y) / 2 + ny * curveOffset
  return `M ${from.x} ${from.y} Q ${mx} ${my} ${to.x} ${to.y}`
}

function getEdgeMidpoint(from: StageNodeDef, to: StageNodeDef, curveOffset = 0) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const len = Math.hypot(dx, dy) || 1
  const nx = -dy / len
  const ny = dx / len
  return {
    x: (from.x + to.x) / 2 + nx * curveOffset * 0.52,
    y: (from.y + to.y) / 2 + ny * curveOffset * 0.52,
  }
}

/** Renders a crisp vector isometric glyph tailored to each eXpServer module kind. */
function IsoGlyph({
  kind,
  status,
  fillRatio,
  fillLabel,
}: {
  kind: NodeKind
  status: NodeLiveState['status']
  fillRatio?: number
  fillLabel?: string
}) {
  const stroke =
    status === 'error'
      ? '#ef4444'
      : status === 'blocked'
        ? '#f59e0b'
        : status === 'healthy'
          ? '#10b981'
          : status === 'busy'
            ? '#f59e0b'
            : status === 'active'
              ? '#3b82f6'
              : 'var(--iso-stroke)'

  const topFill =
    status === 'error'
      ? 'var(--iso-err-top)'
      : status === 'blocked' || status === 'busy'
        ? 'var(--iso-warn-top)'
        : status === 'healthy'
          ? 'var(--iso-ok-top)'
          : status === 'active'
            ? 'var(--iso-active-top)'
            : 'var(--iso-top)'

  const leftFill = 'var(--iso-left)'
  const rightFill = 'var(--iso-right)'

  if (kind === 'pipe' || kind === 'buffer') {
    const ratio = Math.max(0, Math.min(1, fillRatio ?? 0.3))
    const barW = 92
    const filledW = barW * ratio
    const fillColor =
      status === 'error' ? '#ef4444' : status === 'blocked' || status === 'busy' ? '#f59e0b' : '#10b981'
    return (
      <g transform="translate(0, -6)">
        {/* Isometric platform */}
        <polygon points="0,-24 62,0 0,24 -62,0" fill={topFill} stroke={stroke} strokeWidth="1.8" />
        <polygon points="-62,0 0,24 0,40 -62,16" fill={leftFill} stroke={stroke} strokeWidth="1.4" />
        <polygon points="62,0 0,24 0,40 62,16" fill={rightFill} stroke={stroke} strokeWidth="1.4" />
        {/* Buffer tank bar */}
        <rect
          x={-barW / 2}
          y={-18}
          width={barW}
          height={20}
          rx={5}
          fill="var(--iso-bar-bg)"
          stroke={stroke}
          strokeWidth="1.5"
        />
        <rect
          x={-barW / 2 + 2}
          y={-16}
          width={Math.max(0, filledW - 4)}
          height={16}
          rx={3.5}
          fill={fillColor}
          className="pipe-fill-rect"
        />
        {/* Threshold tick marker */}
        <line x1={barW / 2 - 2} y1={-22} x2={barW / 2 - 2} y2={6} stroke="#ef4444" strokeWidth="1.6" strokeDasharray="2 2" />
        {fillLabel && (
          <text x="0" y="-4" textAnchor="middle" className="iso-bar-text">
            {fillLabel}
          </text>
        )}
      </g>
    )
  }

  if (kind === 'client' || kind === 'clients') {
    return (
      <g transform="translate(0, -6)">
        {/* Base desk pad */}
        <polygon points="0,-22 50,0 0,22 -50,0" fill={topFill} stroke={stroke} strokeWidth="1.6" />
        {/* Isometric laptop body */}
        <polygon points="-24,0 2,-12 24,-2 -2,10" fill={leftFill} stroke={stroke} strokeWidth="1.4" />
        {/* Screen */}
        <polygon points="-20,-2 2,-12 2,-36 -20,-26" fill="var(--iso-screen)" stroke={stroke} strokeWidth="1.5" />
        <line x1="-15" y1="-21" x2="-3" y2="-26" stroke={stroke} strokeWidth="1.6" opacity="0.7" />
        <line x1="-15" y1="-15" x2="-6" y2="-19" stroke={stroke} strokeWidth="1.6" opacity="0.45" />
        {kind === 'clients' && (
          <>
            <circle cx="18" cy="-18" r="5" fill={stroke} opacity="0.85" />
            <circle cx="28" cy="-12" r="4.5" fill={stroke} opacity="0.6" />
            <circle cx="14" cy="-8" r="4" fill={stroke} opacity="0.45" />
          </>
        )}
      </g>
    )
  }

  if (kind === 'shield') {
    return (
      <g transform="translate(0, -6)">
        <polygon points="0,-24 48,0 0,24 -48,0" fill={topFill} stroke={stroke} strokeWidth="1.6" />
        <polygon points="-48,0 0,24 0,36 -48,12" fill={leftFill} stroke={stroke} strokeWidth="1.2" />
        <polygon points="48,0 0,24 0,36 48,12" fill={rightFill} stroke={stroke} strokeWidth="1.2" />
        {/* Shield emblem */}
        <path
          d="M0 -36 L19 -28 V-10 C19 4 9 13 0 18 C-9 13 -19 4 -19 -10 V-28 Z"
          fill="var(--iso-screen)"
          stroke={stroke}
          strokeWidth="2"
        />
        {status === 'error' ? (
          <path d="M-7 -18 L7 -4 M7 -18 L-7 -4" stroke="#ef4444" strokeWidth="2.8" strokeLinecap="round" />
        ) : (
          <path d="M-8 -11 L-2 -5 L9 -18" fill="none" stroke="#10b981" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        )}
      </g>
    )
  }

  if (kind === 'lb' || kind === 'session' || kind === 'core') {
    return (
      <g transform="translate(0, -6)">
        {/* Elevated diamond hub */}
        <polygon points="0,-32 54,-6 0,20 -54,-6" fill={topFill} stroke={stroke} strokeWidth="1.9" />
        <polygon points="-54,-6 0,20 0,38 -54,12" fill={leftFill} stroke={stroke} strokeWidth="1.4" />
        <polygon points="54,-6 0,20 0,38 54,12" fill={rightFill} stroke={stroke} strokeWidth="1.4" />
        {/* Inner glowing diamond */}
        <polygon points="0,-18 22,-6 0,6 -22,-6" fill="none" stroke={stroke} strokeWidth="1.7" />
        <circle cx="0" cy="-6" r="4.5" fill={stroke} />
        <circle cx="-18" cy="-6" r="2.6" fill={stroke} opacity="0.7" />
        <circle cx="18" cy="-6" r="2.6" fill={stroke} opacity="0.7" />
        <circle cx="0" cy="-18" r="2.6" fill={stroke} opacity="0.7" />
        <circle cx="0" cy="6" r="2.6" fill={stroke} opacity="0.7" />
      </g>
    )
  }

  if (kind === 'file') {
    return (
      <g transform="translate(0, -6)">
        <polygon points="0,-22 46,0 0,22 -46,0" fill={topFill} stroke={stroke} strokeWidth="1.5" />
        <polygon points="-46,0 0,22 0,33 -46,11" fill={leftFill} stroke={stroke} strokeWidth="1.2" />
        <polygon points="46,0 0,22 0,33 46,11" fill={rightFill} stroke={stroke} strokeWidth="1.2" />
        {/* Document card */}
        <path
          d="M-15 -36 H6 L16 -26 V6 H-15 Z"
          fill="var(--iso-screen)"
          stroke={stroke}
          strokeWidth="1.8"
        />
        <path d="M6 -36 V-26 H16" fill="none" stroke={stroke} strokeWidth="1.4" />
        <line x1="-9" y1="-19" x2="9" y2="-19" stroke={stroke} strokeWidth="1.6" opacity="0.75" />
        <line x1="-9" y1="-11" x2="9" y2="-11" stroke={stroke} strokeWidth="1.6" opacity="0.55" />
        <line x1="-9" y1="-3" x2="3" y2="-3" stroke={stroke} strokeWidth="1.6" opacity="0.4" />
      </g>
    )
  }

  if (kind === 'loop' || kind === 'epoll') {
    return (
      <g transform="translate(0, -6)">
        <polygon points="0,-24 48,0 0,24 -48,0" fill={topFill} stroke={stroke} strokeWidth="1.7" />
        <polygon points="-48,0 0,24 0,35 -48,11" fill={leftFill} stroke={stroke} strokeWidth="1.3" />
        <polygon points="48,0 0,24 0,35 48,11" fill={rightFill} stroke={stroke} strokeWidth="1.3" />
        {/* Circular event-loop ring */}
        <ellipse cx="0" cy="-14" rx="22" ry="11" fill="none" stroke={stroke} strokeWidth="2.4" strokeDasharray="16 6" />
        <circle cx="20" cy="-14" r="4" fill={stroke} />
      </g>
    )
  }

  // Default: isometric server rack / listener / upstream
  return (
    <g transform="translate(0, -4)">
      {/* Rack base */}
      <polygon points="0,-16 42,2 0,20 -42,2" fill={topFill} stroke={stroke} strokeWidth="1.6" />
      {/* Extruded tower */}
      <polygon points="-24,-4 0,-16 24,-4 24,-34 0,-46 -24,-34" fill="var(--iso-screen)" stroke={stroke} strokeWidth="1.6" />
      <polygon points="-24,-34 0,-22 0,8 -24,-4" fill={leftFill} stroke={stroke} strokeWidth="1.4" />
      <polygon points="24,-34 0,-22 0,8 24,-4" fill={rightFill} stroke={stroke} strokeWidth="1.4" />
      <polygon points="0,-46 24,-34 0,-22 -24,-34" fill={topFill} stroke={stroke} strokeWidth="1.6" />
      {/* Rack blade LEDs */}
      <line x1="-17" y1="-22" x2="-5" y2="-16" stroke={stroke} strokeWidth="2" opacity="0.85" />
      <line x1="-17" y1="-13" x2="-5" y2="-7" stroke={stroke} strokeWidth="2" opacity="0.55" />
      <circle cx="11" cy="-16" r="2.2" fill={status === 'error' ? '#ef4444' : '#10b981'} />
      <circle cx="11" cy="-7" r="2.2" fill={stroke} />
      {/* Crash X overlay when offline */}
      {status === 'error' && (
        <g transform="translate(0, -20)">
          <circle cx="0" cy="0" r="14" fill="rgba(239,68,68,0.16)" stroke="#ef4444" strokeWidth="1.5" />
          <path d="M-6 -6 L6 6 M6 -6 L-6 6" stroke="#ef4444" strokeWidth="2.6" strokeLinecap="round" />
        </g>
      )}
      {/* Optional load/CPU mini bar below server */}
      {fillRatio !== undefined && status !== 'error' && (
        <g transform="translate(-26, 26)">
          <rect width="52" height="6" rx="3" fill="var(--iso-bar-bg)" stroke={stroke} strokeWidth="0.9" />
          <rect
            width={Math.max(4, Math.min(50, fillRatio * 50))}
            height="4"
            x="1"
            y="1"
            rx="2"
            fill={fillRatio > 0.78 ? '#ef4444' : fillRatio > 0.45 ? '#f59e0b' : '#10b981'}
          />
        </g>
      )}
    </g>
  )
}

export function IsometricDiagram({
  stage,
  nodeStates,
  edgeStates,
  activeEvent,
  playing,
  speed,
  reducedMotion,
}: IsometricDiagramProps) {
  const [inspectedId, setInspectedId] = useState<string | null>(null)
  const inspected = stage.nodes.find((n) => n.id === inspectedId) ?? null
  const nodeMap = new Map(stage.nodes.map((n) => [n.id, n]))

  // Detect opposing edges to curve them cleanly so they never overlap
  const pairCounts = new Map<string, number>()
  const edgeCurveOffset = (edge: StageEdgeDef) => {
    const key = [edge.from, edge.to].sort().join('--')
    const idx = pairCounts.get(key) ?? 0
    pairCounts.set(key, idx + 1)
    if (edge.id === 'bp-sig') return -58
    if (edge.id === 'conn-c') return 118
    return idx === 0 ? 0 : idx % 2 === 1 ? -38 : 38
  }

  return (
    <div className="iso-diagram-wrap">
      <svg
        viewBox="0 0 1000 420"
        className="iso-svg"
        role="img"
        aria-label={`${stage.title} interactive network diagram`}
      >
        <defs>
          {Object.entries(TONE_COLOR).map(([tone, color]) => (
            <filter key={tone} id={`glow-${tone}`} x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="2.6" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          ))}
        </defs>

        {/* Edges */}
        {stage.edges.map((edge) => {
          const from = nodeMap.get(edge.from)
          const to = nodeMap.get(edge.to)
          if (!from || !to) return null
          const curve = edgeCurveOffset(edge)
          const d = buildEdgePath(from, to, curve)
          const mid = getEdgeMidpoint(from, to, curve)
          const live = edgeStates[edge.id]
          const isEventActive = activeEvent?.activeEdges.includes(edge.id) ?? false
          const color =
            live?.tone
              ? TONE_COLOR[live.tone]
              : live?.status === 'error'
                ? TONE_COLOR.red
                : live?.status === 'blocked'
                  ? TONE_COLOR.amber
                  : 'var(--iso-edge)'
          const animated =
            !reducedMotion &&
            (live?.status === 'flowing' || live?.status === 'flooding' || isEventActive)
          const dur =
            live?.status === 'flooding'
              ? `${(0.75 / speed).toFixed(2)}s`
              : `${(playing ? 1.5 / speed : 2.3).toFixed(2)}s`

          return (
            <g key={edge.id}>
              {/* Base soft track */}
              <path
                d={d}
                fill="none"
                stroke={color}
                strokeWidth={isEventActive ? 3.2 : live?.status === 'flooding' ? 2.6 : 1.7}
                strokeDasharray={edge.dashed || live?.status === 'stalled' ? '5 6' : undefined}
                opacity={isEventActive ? 0.92 : live?.status === 'idle' ? 0.3 : 0.62}
                strokeLinecap="round"
              />

              {/* Flowing animated packet bead */}
              {animated && (
                <>
                  <circle r={live?.status === 'flooding' ? 5.2 : 4.2} fill={color} filter={`url(#glow-${live?.tone ?? 'blue'})`}>
                    <animateMotion dur={dur} repeatCount="indefinite" path={d} />
                  </circle>
                  {(live?.status === 'flooding' || playing) && (
                    <circle r={3.4} fill={color} opacity="0.72">
                      <animateMotion
                        dur={dur}
                        begin={`-${(parseFloat(dur) / 2).toFixed(2)}s`}
                        repeatCount="indefinite"
                        path={d}
                      />
                    </circle>
                  )}
                </>
              )}

              {/* Edge label pill */}
              {edge.label && (
                <g transform={`translate(${mid.x}, ${mid.y - 6})`}>
                  <rect
                    x={-Math.max(30, edge.label.length * 3.55)}
                    y={-10}
                    width={Math.max(60, edge.label.length * 7.1)}
                    height={17}
                    rx={4}
                    className="iso-edge-pill"
                    stroke={isEventActive ? color : undefined}
                  />
                  <text
                    x="0"
                    y="1.5"
                    textAnchor="middle"
                    className="iso-edge-label"
                    fill={isEventActive ? color : undefined}
                  >
                    {edge.label}
                  </text>
                </g>
              )}
            </g>
          )
        })}

        {/* Nodes */}
        {stage.nodes.map((node) => {
          const live = nodeStates[node.id] ?? { status: 'idle' }
          const isEventActive = activeEvent?.activeNodes.includes(node.id) ?? false
          const isSelected = inspectedId === node.id
          const badgeColor =
            live.status === 'error'
              ? '#ef4444'
              : live.status === 'blocked' || live.status === 'busy'
                ? '#f59e0b'
                : live.status === 'healthy'
                  ? '#10b981'
                  : '#3b82f6'

          return (
            <g
              key={node.id}
              transform={`translate(${node.x}, ${node.y})`}
              className={`iso-node ${isEventActive ? 'event-active' : ''} ${isSelected ? 'selected' : ''}`}
              onClick={() => setInspectedId(node.id === inspectedId ? null : node.id)}
              role="button"
              tabIndex={0}
              aria-label={`Inspect ${node.label}`}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  setInspectedId(node.id === inspectedId ? null : node.id)
                }
              }}
            >
              {/* Active halo ring */}
              {(isEventActive || isSelected) && (
                <ellipse
                  cx="0"
                  cy="2"
                  rx="62"
                  ry="28"
                  fill="none"
                  stroke={badgeColor}
                  strokeWidth="1.8"
                  strokeDasharray="4 4"
                  opacity="0.72"
                />
              )}

              <IsoGlyph
                kind={node.kind}
                status={live.status}
                fillRatio={live.fillRatio}
                fillLabel={live.fillLabel}
              />

              {/* Live status pill above node */}
              {live.badge && (
                <g transform="translate(0, -56)">
                  <rect
                    x={-Math.max(26, live.badge.length * 3.7)}
                    y={-10}
                    width={Math.max(52, live.badge.length * 7.4)}
                    height={18}
                    rx={9}
                    fill={
                      live.status === 'error'
                        ? 'rgba(239,68,68,0.16)'
                        : live.status === 'blocked' || live.status === 'busy'
                          ? 'rgba(245,158,11,0.16)'
                          : live.status === 'healthy'
                            ? 'rgba(16,185,129,0.16)'
                            : 'rgba(59,130,246,0.15)'
                    }
                    stroke={badgeColor}
                    strokeWidth="1.15"
                  />
                  <text
                    x="0"
                    y="2.5"
                    textAnchor="middle"
                    fill={badgeColor}
                    className="iso-badge-text"
                  >
                    {live.badge}
                  </text>
                </g>
              )}

              {/* Nameplate */}
              <g transform="translate(0, 48)">
                <text x="0" y="0" textAnchor="middle" className="iso-node-title">
                  {node.label}
                </text>
                {node.sublabel && (
                  <text x="0" y="14" textAnchor="middle" className="iso-node-sub">
                    {node.sublabel}
                  </text>
                )}
              </g>
            </g>
          )
        })}
      </svg>

      {/* Click-to-inspect popover */}
      {inspected && (
        <div className="node-inspector" role="dialog" aria-label={`${inspected.label} inspector`}>
          <div className="node-inspector-head">
            <div>
              <strong>{inspected.label}</strong>
              {inspected.structName && <code>{inspected.structName}</code>}
            </div>
            <button
              type="button"
              className="icon-button mini"
              onClick={() => setInspectedId(null)}
              aria-label="Close inspector"
            >
              <X size={13} />
            </button>
          </div>
          <p>{inspected.role}</p>
        </div>
      )}
    </div>
  )
}
