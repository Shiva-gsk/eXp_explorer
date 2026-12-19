'use client'

import { type MetricTile } from '@/lib/stage-types'

const provenanceLabel: Record<MetricTile['provenance'], string> = {
  model: 'MODEL',
  simulated: 'SIM',
  derived: 'CALC',
}

export function MetricStrip({ metrics }: { metrics: MetricTile[] }) {
  return (
    <div className="metric-strip" role="region" aria-label="Live simulation metrics">
      {metrics.map((metric) => (
        <div
          key={metric.id}
          className={`metric-card tone-${metric.tone}`}
          title={`${provenanceLabel[metric.provenance]}: ${metric.provenanceNote}`}
        >
          <div className="metric-top">
            <span className="metric-label">{metric.label}</span>
            <span className={`prov-chip prov-${metric.provenance}`}>
              {provenanceLabel[metric.provenance]}
            </span>
          </div>
          <div className="metric-value-row">
            <span className="metric-value">{metric.value}</span>
            {metric.unit && <span className="metric-unit">{metric.unit}</span>}
          </div>
          {metric.barPercent !== undefined ? (
            <div className="metric-bar" aria-hidden="true">
              <div
                className="metric-bar-fill"
                style={{ width: `${Math.min(100, Math.max(2, metric.barPercent))}%` }}
              />
            </div>
          ) : metric.sub ? (
            <span className="metric-sub">{metric.sub}</span>
          ) : null}
          {metric.barPercent !== undefined && metric.sub && (
            <span className="metric-sub">{metric.sub}</span>
          )}
        </div>
      ))}
    </div>
  )
}
