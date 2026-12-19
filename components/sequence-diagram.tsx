'use client'

import { type EventRow, type StageMeta } from '@/lib/stage-types'

const toneColors: Record<EventRow['tone'], string> = {
  blue: '#3b82f6',
  green: '#10b981',
  amber: '#f59e0b',
  violet: '#8b5cf6',
  red: '#ef4444',
}

interface SequenceDiagramProps {
  stage: StageMeta
  events: EventRow[]
  eventIndex: number
  onSelectEvent: (index: number) => void
}

export function SequenceDiagram({
  stage,
  events,
  eventIndex,
  onSelectEvent,
}: SequenceDiagramProps) {
  // Pick unique lifelines referenced in events (or fallback to first 5 nodes)
  const referenced = new Set<string>()
  for (const e of events) {
    if (e.seqFrom) referenced.add(e.seqFrom)
    if (e.seqTo) referenced.add(e.seqTo)
  }
  const lifelines = stage.nodes.filter((n) => referenced.has(n.id))
  const cols = lifelines.length > 0 ? lifelines : stage.nodes.slice(0, 5)

  const width = 960
  const rowHeight = 56
  const topPad = 68
  const bottomPad = 34
  const height = Math.max(300, topPad + events.length * rowHeight + bottomPad)
  const leftMargin = 88
  const rightMargin = 54
  const usableW = width - leftMargin - rightMargin
  const colX = (idx: number) =>
    cols.length === 1 ? width / 2 : leftMargin + (idx / (cols.length - 1)) * usableW
  const colIndex = (id?: string) => Math.max(0, cols.findIndex((n) => n.id === id))

  return (
    <div className="sequence-wrap" aria-label="Message sequence diagram">
      <svg viewBox={`0 0 ${width} ${height}`} className="sequence-svg">
        <defs>
          {Object.entries(toneColors).map(([tone, color]) => (
            <marker
              key={tone}
              id={`seq-arrow-${tone}`}
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M0 1.5 L8.5 5 L0 8.5 z" fill={color} />
            </marker>
          ))}
        </defs>

        {/* Lifeline headers + vertical dashed guides */}
        {cols.map((node, i) => {
          const x = colX(i)
          const active = events[eventIndex]?.activeNodes.includes(node.id)
          return (
            <g key={node.id}>
              <line
                x1={x}
                y1={52}
                x2={x}
                y2={height - 18}
                className="seq-lifeline"
                strokeDasharray="4 5"
              />
              <rect
                x={x - 62}
                y={14}
                width={124}
                height={34}
                rx={6}
                className={`seq-head-box ${active ? 'active' : ''}`}
              />
              <text x={x} y={30} textAnchor="middle" className="seq-head-title">
                {node.label}
              </text>
              {node.sublabel && (
                <text x={x} y={42} textAnchor="middle" className="seq-head-sub">
                  {node.sublabel}
                </text>
              )}
            </g>
          )
        })}

        {/* Sequence rows */}
        {events.map((ev, i) => {
          const y = topPad + i * rowHeight + 24
          const isCurrent = i === eventIndex
          const fromIdx = colIndex(ev.seqFrom)
          const toIdx = colIndex(ev.seqTo)
          const x1 = colX(fromIdx)
          const x2 = colX(toIdx)
          const selfCall = fromIdx === toIdx
          const color = toneColors[ev.tone]

          return (
            <g
              key={`${ev.time}-${ev.kind}-${i}`}
              className="seq-row"
              onClick={() => onSelectEvent(i)}
              style={{ cursor: 'pointer' }}
            >
              <rect
                x={8}
                y={y - 26}
                width={width - 16}
                height={rowHeight - 4}
                rx={6}
                className={`seq-row-bg ${isCurrent ? 'current' : ''}`}
                fill={isCurrent ? undefined : 'transparent'}
              />
              <text x={24} y={y + 4} className="seq-time" fill={isCurrent ? color : undefined}>
                {ev.time}
              </text>

              {selfCall ? (
                <g>
                  <path
                    d={`M ${x1} ${y - 8} H ${x1 + 52} V ${y + 10} H ${x1 + 6}`}
                    fill="none"
                    stroke={color}
                    strokeWidth={isCurrent ? 2.6 : 1.7}
                    markerEnd={`url(#seq-arrow-${ev.tone})`}
                  />
                  <text
                    x={x1 + 60}
                    y={y + 5}
                    className="seq-msg"
                    fill={isCurrent ? color : undefined}
                    fontWeight={isCurrent ? 700 : 500}
                  >
                    {ev.seqLabel ?? ev.kind}
                  </text>
                </g>
              ) : (
                <g>
                  <line
                    x1={x1}
                    y1={y + 2}
                    x2={x2}
                    y2={y + 2}
                    stroke={color}
                    strokeWidth={isCurrent ? 2.8 : 1.8}
                    markerEnd={`url(#seq-arrow-${ev.tone})`}
                    opacity={isCurrent ? 1 : 0.72}
                  />
                  <rect
                    x={(x1 + x2) / 2 - Math.max(46, (ev.seqLabel ?? ev.kind).length * 3.8)}
                    y={y - 16}
                    width={Math.max(92, (ev.seqLabel ?? ev.kind).length * 7.6)}
                    height={16}
                    rx={4}
                    className="seq-label-pill"
                  />
                  <text
                    x={(x1 + x2) / 2}
                    y={y - 5}
                    textAnchor="middle"
                    className="seq-msg"
                    fill={isCurrent ? color : undefined}
                    fontWeight={isCurrent ? 700 : 500}
                  >
                    {ev.seqLabel ?? ev.kind}
                  </text>
                </g>
              )}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
