'use client'

import { Pause, Play, Radio } from 'lucide-react'
import type {
  LiveGauge,
  LiveState,
  LiveStatus,
  Stage8View,
  Stage9View,
  Stage10View,
  Stage20View,
} from '@/lib/live'

interface LivePanelProps {
  live: LiveState
  running: boolean
  onToggleRunning: () => void
}

function share(value: number, total: number): number {
  if (!Number.isFinite(value) || total <= 0) return 0
  return Math.min(100, Math.max(0, (value / total) * 100))
}

/** Real-time tick console: status, fill gauges, and stage-specific visuals. */
export function LivePanel({ live, running, onToggleRunning }: LivePanelProps) {
  return (
    <div className={`live-panel ${running ? 'is-running' : 'is-paused'}`}>
      <div className="live-head">
        <span className="live-pill">
          <span className={`live-dot ${running ? 'on' : ''}`} />
          <Radio size={12} />
          {running ? 'LIVE TICK' : 'PAUSED'}
        </span>
        <StatusChip status={live.status} />
        <span className="live-clock mono">t+{live.t.toFixed(2)}s</span>
        <button
          type="button"
          className="icon-button mini live-toggle"
          onClick={onToggleRunning}
          aria-label={running ? 'Pause live simulation' : 'Resume live simulation'}
          title={running ? 'Pause the tick engine' : 'Resume the tick engine'}
        >
          {running ? <Pause size={13} /> : <Play size={13} fill="currentColor" />}
        </button>
      </div>

      <div className="gauge-grid">
        {live.gauges.map((gauge) => (
          <Gauge key={gauge.id} gauge={gauge} />
        ))}
      </div>

      {live.stageId === 8 && <Stage8Extras view={live.view} />}
      {live.stageId === 9 && <Stage9Extras view={live.view} />}
      {live.stageId === 10 && <Stage10Extras view={live.view} />}
      {live.stageId === 20 && <Stage20Extras view={live.view} />}
    </div>
  )
}

function StatusChip({ status }: { status: LiveStatus }) {
  return <span className={`live-status tone-${status.tone}`}>{status.text}</span>
}

function Gauge({ gauge }: { gauge: LiveGauge }) {
  return (
    <div className="gauge">
      <div className="gauge-top">
        <span className="gauge-label">{gauge.label}</span>
        <span className={`gauge-value tone-${gauge.tone}`}>{gauge.value}</span>
      </div>
      <div className="gauge-track">
        <div
          className={`gauge-fill tone-${gauge.tone}`}
          style={{ width: `${Math.min(100, Math.max(0, gauge.pct))}%` }}
        />
        {gauge.markerPct !== undefined && (
          <span className="gauge-marker" style={{ left: `${gauge.markerPct}%` }} />
        )}
      </div>
      {gauge.note && <span className="gauge-note">{gauge.note}</span>}
    </div>
  )
}

/* ---------------- Stage 8: Client B collateral damage ---------------- */

function Stage8Extras({ view }: { view: Stage8View }) {
  const { blocked: stalled, clientBWaiting: waiting, queuedMB, spinKPerSec } = view
  return (
    <div className="live-extras">
      <div className={`client-b-card ${stalled ? 'stalled' : 'ok'}`}>
        <div className="client-b-top">
          <strong>CLIENT B</strong>
          <span className={`mini-status ${stalled ? 'bad' : 'good'}`}>
            {stalled ? 'STARVED' : 'SERVED'}
          </span>
        </div>
        <div className="client-b-queue">
          {Array.from({ length: Math.min(14, waiting) }).map((_, i) => (
            <span key={i} className="client-b-dot" />
          ))}
          {waiting === 0 && <span className="client-b-empty">no backlog</span>}
        </div>
        <span className="client-b-note">
          {stalled
            ? `${waiting} connection${waiting === 1 ? '' : 's'} queued behind send()`
            : 'answered in ~2 ms by the non-blocking loop'}
        </span>
      </div>

      <div className="live-mini-stats">
        <div>
          <span>EPOLLOUT SPIN</span>
          <b className={spinKPerSec > 0 ? 'bad' : 'good'}>
            {spinKPerSec > 0 ? `${spinKPerSec}k/s` : '0'}
          </b>
        </div>
        <div>
          <span>QUEUED BYTES</span>
          <b className={queuedMB > 0.7 ? 'bad' : queuedMB > 0.05 ? 'warn' : 'good'}>
            {queuedMB.toFixed(2)} MB
          </b>
        </div>
      </div>
    </div>
  )
}

/* ---------------- Stage 9: wake timeline + accept queue ---------------- */

function Stage9Extras({ view }: { view: Stage9View }) {
  const { cells, wakes, accepted, waiting } = view
  const tokenCount = Math.min(accepted + waiting, 16)
  return (
    <div className="live-extras">
      <div className="wake-block">
        <div className="wake-head">
          <span>EPOLL_WAKE TIMELINE</span>
          <b>{wakes} wakes</b>
        </div>
        <div className="wake-grid" aria-hidden="true">
          {cells.map((intensity, i) => (
            <span
              key={i}
              className="wake-cell"
              style={{ opacity: 0.08 + Math.min(1, intensity) * 0.92 }}
            />
          ))}
        </div>
      </div>

      <div className="queue-block">
        <div className="wake-head">
          <span>ACCEPT QUEUE</span>
          <b>
            {accepted} accepted · {waiting} waiting
          </b>
        </div>
        <div className="queue-tokens">
          {tokenCount === 0 && <span className="client-b-empty">queue empty</span>}
          {Array.from({ length: tokenCount }).map((_, i) => (
            <span key={i} className={`queue-token ${i < accepted ? 'ok' : 'wait'}`}>
              {i < accepted ? '✓' : '…'}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

/* ---------------- Stage 10: source → pipe → sink flow strip ---------------- */

function Stage10Extras({ view }: { view: Stage10View }) {
  const { fillMB, threshMB, inRate, outRate, paused, stopped, wouldBeMB } = view
  return (
    <div className="live-extras">
      <div className="flow-strip">
        <div className={`flow-node ${paused ? 'blocked' : 'active'}`}>
          <span>SOURCE</span>
          <b>{paused ? 'PAUSED' : `${inRate.toFixed(2)} MB/s`}</b>
        </div>
        <span className={`flow-arrow ${paused ? 'blocked' : 'active'}`}>→</span>
        <div className="flow-node pipe">
          <span>XPS_PIPE</span>
          <b>{fillMB.toFixed(2)} MB</b>
        </div>
        <span className={`flow-arrow ${stopped ? 'blocked' : 'active'}`}>→</span>
        <div className={`flow-node ${stopped ? 'blocked' : 'active'}`}>
          <span>SINK</span>
          <b>{stopped ? 'STOPPED' : `${outRate.toFixed(2)} MB/s`}</b>
        </div>
      </div>
      <div className="live-mini-stats">
        <div>
          <span>BOUNDED PIPE</span>
          <b className="good">
            {fillMB.toFixed(2)} / {threshMB} MB
          </b>
        </div>
        <div>
          <span>WITHOUT CAP</span>
          <b className={wouldBeMB > threshMB ? 'bad' : 'good'}>{wouldBeMB.toFixed(1)} MB</b>
        </div>
      </div>
    </div>
  )
}

/* ---------------- Stage 20: live upstream distribution ---------------- */

function Stage20Extras({ view }: { view: Stage20View }) {
  const okTotal = view.servers.reduce((sum, server) => sum + server.ok, 0)
  return (
    <div className="live-extras">
      <div className="server-bars">
        {view.servers.map((server) => (
          <div className={`server-bar ${server.up ? '' : 'down'}`} key={server.id}>
            <div className="server-bar-top">
              <span>
                {server.label} <code>{server.port}</code>
              </span>
              <b className={server.up ? 'good' : 'bad'}>
                {server.up ? `${server.ok} ok` : 'DOWN'}
              </b>
            </div>
            <div className="server-track">
              <div
                className={`server-fill ${server.up ? '' : 'down'}`}
                style={{ width: `${share(server.ok, Math.max(1, okTotal))}%` }}
              />
            </div>
            {server.err > 0 && <span className="server-err">{server.err} failed</span>}
          </div>
        ))}
      </div>
    </div>
  )
}
