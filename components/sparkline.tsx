'use client'

interface SparklineProps {
  label: string
  value: string
  data: number[]
  tone: 'blue' | 'green' | 'amber' | 'red'
  max?: number
}

const colorMap = {
  blue: '#3b82f6',
  green: '#10b981',
  amber: '#f59e0b',
  red: '#ef4444',
}

export function Sparkline({ label, value, data, tone, max }: SparklineProps) {
  const width = 180
  const height = 40
  const pad = 4
  const peak = max ?? Math.max(...data, 1)
  const points = data.map((v, i) => {
    const x = pad + (i / Math.max(1, data.length - 1)) * (width - pad * 2)
    const y = height - pad - (Math.min(v, peak) / Math.max(peak, 0.001)) * (height - pad * 2)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  })
  const area = `${pad},${height - pad} ${points.join(' ')} ${width - pad},${height - pad}`
  const stroke = colorMap[tone]

  return (
    <div className="sparkline-card">
      <div className="sparkline-head">
        <span className="sparkline-label">{label}</span>
        <span className="sparkline-value" style={{ color: stroke }}>
          {value}
        </span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="sparkline-svg" aria-hidden="true">
        <polygon points={area} fill={stroke} opacity={0.14} />
        <polyline
          points={points.join(' ')}
          fill="none"
          stroke={stroke}
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
    </div>
  )
}
