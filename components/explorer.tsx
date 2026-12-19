'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Box,
  Check,
  ChevronRight,
  Code2,
  Cpu,
  ExternalLink,
  GitBranch,
  Keyboard,
  Layers3,
  Link2,
  Moon,
  Network,
  Pause,
  Play,
  RotateCcw,
  Search,
  Settings2,
  Sliders,
  Sparkles,
  Sun,
  Waypoints,
  X,
} from 'lucide-react'
import {
  stages,
  phase0Stages,
  phase1Stages,
  phase2Stages,
  phase3Stages,
} from '@/lib/stages-data'
import { presetForStage } from '@/lib/config'
import { getDefaultSettings, runSimulation } from '@/lib/simulations'
import { isLiveStage, type LiveState } from '@/lib/live'
import { useLiveSimulation } from '@/lib/use-live-simulation'
import { type EventRow, type StageMeta } from '@/lib/stage-types'
import { IsometricDiagram } from './isometric-diagram'
import { SequenceDiagram } from './sequence-diagram'
import { MetricStrip } from './metric-strip'
import { StepRail } from './step-rail'
import { Sparkline } from './sparkline'
import { LivePanel } from './live-panel'
import { ConfigLab } from './config-lab'
import { ArchitectureMap } from './architecture-map'

const Scene3D = dynamic(() => import('./scene-3d').then((m) => m.Scene3D), {
  ssr: false,
  loading: () => <div className="webgl-fallback">Loading 3D scene…</div>,
})

type ViewMode = 'diagram' | 'sequence' | '3d'
type RightTab = 'guide' | 'code'

function liveToEvents(live: LiveState): EventRow[] {
  return live.log.map((line, i) => ({
    index: i,
    time: line.t,
    source: line.source,
    destination: line.destination,
    kind: line.kind,
    detail: line.detail,
    size: '—',
    tone: line.tone,
    activeNodes: [],
    activeEdges: [],
  }))
}

function StageNavRow({
  stage,
  active,
  visitedCount,
  onClick,
}: {
  stage: StageMeta
  active: boolean
  visitedCount: number
  onClick: () => void
}) {
  const showPill = stage.configLab || (stage.controls?.length ?? 0) > 0
  return (
    <button
      type="button"
      className={`stage-row ${active ? 'selected' : ''}`}
      onClick={onClick}
      aria-current={active ? 'step' : undefined}
    >
      <span className={`stage-number phase-${stage.phase}`}>{stage.id}</span>
      <span className="stage-label">
        <span className="stage-title-line">
          <strong>{stage.shortTitle}</strong>
          {showPill ? (
            <span className={`stage-mini-pill ${stage.configLab ? 'lab' : 'live'}`}>
              {stage.configLab ? 'LAB' : 'LIVE'}
            </span>
          ) : null}
        </span>
        <small>{stage.subtitle}</small>
      </span>
      {visitedCount > 0 && !active ? (
        <span className="stage-done-dot" title="Explored" />
      ) : (
        <ChevronRight size={14} className="stage-chevron" aria-hidden="true" />
      )}
    </button>
  )
}

export function Explorer() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark')
  const [stageId, setStageId] = useState<number>(9)
  const [settingsByStage, setSettingsByStage] = useState<Record<number, Record<string, string>>>({})
  const [viewMode, setViewMode] = useState<ViewMode>('diagram')
  const [rightTab, setRightTab] = useState<RightTab>('guide')
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [eventIndex, setEventIndex] = useState(0)
  const [load, setLoad] = useState(60)
  const [liveRunning, setLiveRunning] = useState(true)
  const [filter, setFilter] = useState('')
  const [mobilePanel, setMobilePanel] = useState<'stages' | 'details' | null>(null)
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [showArchitecture, setShowArchitecture] = useState(false)
  const [copiedLink, setCopiedLink] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(false)
  const [visitedByStage, setVisitedByStage] = useState<Record<number, number[]>>({})
  const [configByStage, setConfigByStage] = useState<Record<number, string>>({})
  const searchInputRef = useRef<HTMLInputElement>(null)
  const activeRowRef = useRef<HTMLTableRowElement>(null)
  const eventTableWrapRef = useRef<HTMLDivElement>(null)

  const stage = useMemo(
    () => stages.find((item) => item.id === stageId) ?? stages[0],
    [stageId],
  )

  // Config Lab text is stored per stage and falls back to that stage's preset.
  const configText = useMemo(
    () => (stage.configLab ? (configByStage[stage.id] ?? presetForStage(stage.id).text) : ''),
    [stage, configByStage],
  )

  const updateConfigText = useCallback(
    (next: string) => {
      setConfigByStage((prev) => {
        const updated = { ...prev, [stage.id]: next }
        try {
          window.localStorage.setItem('xps-explorer-configs', JSON.stringify(updated))
        } catch {
          // ignore quota / privacy-mode errors
        }
        return updated
      })
    },
    [stage.id],
  )

  const baseStageSettings = useMemo(
    () => ({ ...getDefaultSettings(stage), ...(settingsByStage[stage.id] ?? {}) }),
    [stage, settingsByStage],
  )

  // Only static config-driven stages (16–19) feed configText into runSimulation.
  // Stage 20 is live: keeping configText out of its settings avoids restarting the tick engine on every keystroke.
  const stageSettings = useMemo(
    () =>
      stage.configLab && !isLiveStage(stage.id)
        ? { ...baseStageSettings, configText }
        : baseStageSettings,
    [baseStageSettings, stage.configLab, stage.id, configText],
  )

  const sim = useMemo(() => runSimulation(stage, stageSettings), [stage, stageSettings])
  const liveStage = isLiveStage(stage.id)
  const live = useLiveSimulation(stage, stageSettings, load, liveRunning)

  // Live stages prefer the real-time tick engine; static stages keep the authored trace.
  const useLive = liveStage && live !== null
  const displayMetrics = useLive && live.metrics.length > 0 ? live.metrics : sim.metrics
  const displayNodeStates = useLive ? live.nodes : sim.nodeStates
  const displayEdgeStates = useLive ? live.edges : sim.edgeStates
  const displayEvents = useLive ? liveToEvents(live) : sim.events

  // Determine which guided step aligns with the current eventIndex
  const activeStepIndex = useMemo(() => {
    let best = 0
    for (let i = 0; i < sim.steps.length; i++) {
      if (sim.steps[i].eventIndex <= eventIndex) best = i
    }
    return best
  }, [sim.steps, eventIndex])

  const activeStep = sim.steps[activeStepIndex] ?? sim.steps[0]
  const activeEvent = displayEvents[Math.min(eventIndex, Math.max(0, displayEvents.length - 1))] ?? displayEvents[0]

  const visitedSteps = useMemo(
    () => new Set(visitedByStage[stage.id] ?? []),
    [visitedByStage, stage.id],
  )

  // Hydrate theme, progress, and URL state on mount
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    setReducedMotion(mq.matches)
    const onMq = (e: MediaQueryListEvent) => setReducedMotion(e.matches)
    mq.addEventListener('change', onMq)

    const savedTheme = window.localStorage.getItem('xps-explorer-theme')
    if (savedTheme === 'light' || savedTheme === 'dark') {
      setTheme(savedTheme)
    }

    try {
      const savedProgress = window.localStorage.getItem('xps-explorer-progress')
      if (savedProgress) setVisitedByStage(JSON.parse(savedProgress))
    } catch {
      // ignore corrupted storage
    }

    try {
      const savedConfigs = window.localStorage.getItem('xps-explorer-configs')
      if (savedConfigs) {
        const parsedConfigs: unknown = JSON.parse(savedConfigs)
        if (parsedConfigs && typeof parsedConfigs === 'object' && !Array.isArray(parsedConfigs)) {
          const clean: Record<number, string> = {}
          for (const [key, value] of Object.entries(parsedConfigs as Record<string, unknown>)) {
            const id = Number(key)
            if (Number.isFinite(id) && typeof value === 'string') clean[id] = value
          }
          setConfigByStage(clean)
        }
      }
    } catch {
      // ignore corrupted storage
    }

    const params = new URLSearchParams(window.location.search)
    const urlStage = Number(params.get('stage'))
    if (urlStage && stages.some((s) => s.id === urlStage)) {
      setStageId(urlStage)
      const target = stages.find((s) => s.id === urlStage)!
      const nextSettings: Record<string, string> = {}
      for (const control of target.controls ?? []) {
        const val = params.get(control.id)
        if (val && control.options.some((o) => o.value === val)) {
          nextSettings[control.id] = val
        }
      }
      if (Object.keys(nextSettings).length > 0) {
        setSettingsByStage((prev) => ({ ...prev, [urlStage]: nextSettings }))
      }
    }

    return () => mq.removeEventListener('change', onMq)
  }, [])

  // Persist theme & apply attribute on <html>
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    window.localStorage.setItem('xps-explorer-theme', theme)
  }, [theme])

  // Record visited steps in localStorage
  useEffect(() => {
    setVisitedByStage((prev) => {
      const current = new Set(prev[stage.id] ?? [])
      if (current.has(activeStepIndex)) return prev
      current.add(activeStepIndex)
      const next = { ...prev, [stage.id]: Array.from(current) }
      try {
        window.localStorage.setItem('xps-explorer-progress', JSON.stringify(next))
      } catch {
        // ignore quota errors
      }
      return next
    })
  }, [stage.id, activeStepIndex])

  // Playback timer
  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => {
      setEventIndex((idx) => (idx + 1) % Math.max(1, sim.events.length))
    }, 1500 / speed)
    return () => window.clearInterval(timer)
  }, [playing, speed, sim.events.length])

  // Scroll active event row into view inside bottom panel (never the page itself)
  useEffect(() => {
    const wrap = eventTableWrapRef.current
    const row = activeRowRef.current
    if (!wrap || !row) return
    const wr = wrap.getBoundingClientRect()
    const rr = row.getBoundingClientRect()
    if (rr.top < wr.top) wrap.scrollTop += rr.top - wr.top - 4
    else if (rr.bottom > wr.bottom) wrap.scrollTop += rr.bottom - wr.bottom + 4
  }, [eventIndex, reducedMotion])

  // Live stages prepend a new row each tick — pin the stream to its newest line
  // by scrolling the table wrapper only (never the whole page).
  const newestLiveLogId = useLive ? (live?.log[0]?.id ?? 0) : 0
  useEffect(() => {
    if (!useLive) return
    if (eventTableWrapRef.current) eventTableWrapRef.current.scrollTop = 0
  }, [useLive, newestLiveLogId])

  const closeArchitecture = useCallback(() => setShowArchitecture(false), [])

  const chooseStage = useCallback((id: number) => {
    setStageId(id)
    setEventIndex(0)
    setPlaying(false)
    setMobilePanel(null)
    setRightTab('guide')
  }, [])

  const updateSetting = useCallback(
    (controlId: string, value: string) => {
      setSettingsByStage((prev) => ({
        ...prev,
        [stage.id]: { ...(prev[stage.id] ?? {}), [controlId]: value },
      }))
      setEventIndex(0)
      setPlaying(false)
    },
    [stage.id],
  )

  const applyPreset = useCallback(
    (values: Record<string, string>) => {
      setSettingsByStage((prev) => ({
        ...prev,
        [stage.id]: { ...(prev[stage.id] ?? {}), ...values },
      }))
      setEventIndex(0)
      setPlaying(false)
    },
    [stage.id],
  )

  const goStep = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(sim.steps.length - 1, index))
      setPlaying(false)
      setEventIndex(sim.steps[clamped].eventIndex)
    },
    [sim.steps],
  )

  const copyShareUrl = useCallback(() => {
    const params = new URLSearchParams()
    params.set('stage', String(stage.id))
    for (const control of stage.controls ?? []) {
      const val = stageSettings[control.id]
      if (val) params.set(control.id, val)
    }
    const url = `${window.location.origin}${window.location.pathname}?${params.toString()}`
    window.history.replaceState(null, '', `?${params.toString()}`)
    navigator.clipboard?.writeText(url).catch(() => {})
    setCopiedLink(true)
    window.setTimeout(() => setCopiedLink(false), 1800)
  }, [stage, stageSettings])

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const typing =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT'

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        searchInputRef.current?.focus()
        return
      }
      if (e.key === 'Escape') {
        setShowShortcuts(false)
        setShowArchitecture(false)
        setMobilePanel(null)
        return
      }
      if (showArchitecture) return
      if (typing) return

      if (e.key === '/') {
        e.preventDefault()
        searchInputRef.current?.focus()
      } else if (e.key === ' ') {
        e.preventDefault()
        setPlaying((p) => !p)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        setPlaying(false)
        setEventIndex((i) => Math.min(sim.events.length - 1, i + 1))
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        setPlaying(false)
        setEventIndex((i) => Math.max(0, i - 1))
      } else if (e.key.toLowerCase() === 'r') {
        setPlaying(false)
        setEventIndex(0)
      } else if (e.key === '1') {
        setViewMode('diagram')
      } else if (e.key === '2') {
        setViewMode('sequence')
      } else if (e.key === '3') {
        setViewMode('3d')
      } else if (e.key === '?') {
        setShowShortcuts((s) => !s)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [sim.events.length, showArchitecture])

  const matchesFilter = useCallback(
    (item: StageMeta) =>
      `${item.id} ${item.title} ${item.subtitle} ${item.concepts.join(' ')}`
        .toLowerCase()
        .includes(filter.toLowerCase()),
    [filter],
  )
  const phaseGroups = useMemo(
    () => [
      { key: 'phase-0', label: 'PHASE 0 · TCP FOUNDATIONS', items: phase0Stages.filter(matchesFilter) },
      { key: 'phase-1', label: 'PHASE 1 · CORE ARCHITECTURE', items: phase1Stages.filter(matchesFilter) },
      { key: 'phase-2', label: 'PHASE 2 · HTTP & CONFIG', items: phase2Stages.filter(matchesFilter) },
      { key: 'phase-3', label: 'PHASE 3 · SECURITY & SCALING', items: phase3Stages.filter(matchesFilter) },
    ],
    [matchesFilter],
  )
  const hasFilteredStages = phaseGroups.some((group) => group.items.length > 0)

  const stageOrder = stages.map((s) => s.id)
  const nextStageId = stageOrder[(stageOrder.indexOf(stage.id) + 1) % stageOrder.length]
  const nextStage = stages.find((s) => s.id === nextStageId)!

  const exploredStagesCount = Object.values(visitedByStage).filter((arr) => arr.length > 0).length

  return (
    <main className="explorer-app">
      {/* Slim Top Navigation Shell */}
      <header className="topbar">
        <button
          type="button"
          className="icon-button mobile-stages"
          onClick={() => setMobilePanel(mobilePanel === 'stages' ? null : 'stages')}
          aria-label="Toggle stage index"
        >
          <Layers3 size={17} />
        </button>

        <a
          className="brand"
          href="#top"
          onClick={(e) => {
            e.preventDefault()
            chooseStage(6)
          }}
        >
          <span className="brand-mark">
            <Layers3 size={19} />
          </span>
          <span>
            <strong>
              eXpServer <em>Explorer</em>
            </strong>
            <small>INTERACTIVE INTERNALS</small>
          </span>
        </a>

        <div className="top-divider" />

        {/* All-phase quick chips */}
        <div className="stage-progress" aria-label="Jump to stage">
          <span>
            PHASES 0–3 <b>·</b> {stages.length} STAGES
          </span>
          <div className="chip-row">
            {stages.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => chooseStage(item.id)}
                className={`${item.id === stageId ? 'current' : ''} ${item.configLab ? 'has-lab' : item.controls?.length ? 'has-live' : ''} phase-${item.phase}`}
                title={`Stage ${item.id}: ${item.title}`}
                aria-label={`Stage ${item.id}: ${item.title}`}
              >
                {item.id}
              </button>
            ))}
          </div>
        </div>

        <div className="top-actions">
          <label className="search-box">
            <Search size={14} />
            <input
              ref={searchInputRef}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Search stages, epoll, pipe…"
              aria-label="Search stages"
            />
            <kbd>⌘K</kbd>
          </label>

          <button
            type="button"
            className="arch-link"
            onClick={() => setShowArchitecture(true)}
            title="Open the eXpServer architecture map"
            aria-label="Open the eXpServer architecture map"
          >
            <Network size={14} />
            <span>Architecture</span>
          </button>

          <button
            type="button"
            className="icon-button"
            onClick={copyShareUrl}
            title="Copy shareable link to this setup"
            aria-label="Copy shareable link"
          >
            {copiedLink ? <Check size={15} className="ok-text" /> : <Link2 size={15} />}
          </button>

          <button
            type="button"
            className="icon-button"
            onClick={() => setShowShortcuts(true)}
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
          >
            <Keyboard size={15} />
          </button>

          <button
            type="button"
            className="icon-button theme-toggle"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} blueprint theme`}
            aria-label="Toggle light and dark theme"
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>

          <a
            href="https://expserver.github.io/roadmap/"
            target="_blank"
            rel="noreferrer"
            className="docs-link"
            title="Open official eXpServer documentation"
          >
            Docs <ExternalLink size={12} />
          </a>
        </div>
      </header>

      {/* Main 4-Region Explorer Workspace */}
      <div className="workspace" id="top">
        {/* Left Sidebar — Stage Index */}
        <aside className={`sidebar panel ${mobilePanel === 'stages' ? 'mobile-open' : ''}`}>
          <div className="sidebar-heading">
            <div>
              <span className="eyebrow">CURRICULUM INDEX</span>
              <h1>Stages</h1>
            </div>
            <span className="count-chip">{exploredStagesCount} / {stages.length}</span>
          </div>
          <p className="sidebar-intro">
            Step through eXpServer from a blocking TCP socket to a load-balanced, config-driven HTTP proxy.
          </p>

          <div className="stage-list" role="list" aria-label="Explorer stages">
            {phaseGroups.map((group) =>
              group.items.length > 0 ? (
                <div className="stage-group" key={group.key}>
                  <div className={`stage-group-label ${group.key}`}>{group.label}</div>
                  {group.items.map((item) => (
                    <StageNavRow
                      key={item.id}
                      stage={item}
                      active={item.id === stageId}
                      visitedCount={(visitedByStage[item.id] ?? []).length}
                      onClick={() => chooseStage(item.id)}
                    />
                  ))}
                </div>
              ) : null,
            )}

            {!hasFilteredStages && <p className="empty-search">No stages match “{filter}”.</p>}
          </div>

          <div className="sidebar-footer">
            <span className="status-dot" />
            <span>Progress saved locally</span>
          </div>
        </aside>

        {/* Center Column — Scene + Guided Rail + Event Stream */}
        <section className="main-column" aria-label="Interactive stage simulation">
          <section className="scene-panel panel">
            {/* Scene Header + View Mode Switch */}
            <div className="scene-heading">
              <div className="scene-title">
                <div className="scene-eyebrow-row">
                  <span className="eyebrow">{stage.phaseLabel.toUpperCase()}</span>
                  <span className="port-chip">PORT {stage.port}</span>
                </div>
                <h2>
                  Stage {stage.id}: {stage.title}
                </h2>
              </div>

              <div className="view-switch" role="tablist" aria-label="Visualization mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'diagram'}
                  className={viewMode === 'diagram' ? 'active' : ''}
                  onClick={() => setViewMode('diagram')}
                >
                  <Waypoints size={13} /> DIAGRAM
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'sequence'}
                  className={viewMode === 'sequence' ? 'active' : ''}
                  onClick={() => setViewMode('sequence')}
                >
                  <GitBranch size={13} /> SEQUENCE
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === '3d'}
                  className={viewMode === '3d' ? 'active' : ''}
                  onClick={() => setViewMode('3d')}
                >
                  <Box size={13} /> 3D
                </button>
              </div>
            </div>

            {/* Live KPI Metrics Row (Designed-to-Scale style) */}
            <MetricStrip metrics={displayMetrics} />

            {/* Real-time tick console for live stages */}
            {useLive && live && (
              <LivePanel
                live={live}
                running={liveRunning}
                onToggleRunning={() => setLiveRunning((r) => !r)}
              />
            )}

            {/* Real-time traffic load slider for live stages */}
            {liveStage && (
              <div className="load-control">
                <label htmlFor="traffic-load">
                  <span className="load-label">
                    <Activity size={12} /> TRAFFIC LOAD
                  </span>
                  <span className="load-value mono">{load}%</span>
                </label>
                <input
                  id="traffic-load"
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={load}
                  onChange={(e) => setLoad(Number(e.target.value))}
                  aria-label="Traffic load"
                />
                <span className="load-hint">
                  Push traffic up to watch buffers fill, loops spin, and backpressure engage.
                </span>
              </div>
            )}

            {/* One-click "Try to break it" scenario presets */}
            {stage.presets && stage.presets.length > 0 && (
              <div className="preset-bar" aria-label="Try a scenario preset">
                <span className="preset-label">
                  <Sparkles size={12} /> TRY SCENARIO
                </span>
                {stage.presets.map((preset) => {
                  const isActive = Object.entries(preset.values).every(
                    ([k, v]) => stageSettings[k] === v,
                  )
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`preset-chip tone-${preset.tone} ${isActive ? 'active' : ''}`}
                      onClick={() => applyPreset(preset.values)}
                      title={preset.outcome}
                    >
                      <span className="preset-dot" />
                      {preset.label}
                    </button>
                  )
                })}
              </div>
            )}

            {/* Main Visualization Canvas */}
            <div className="scene-canvas">
              {viewMode === 'diagram' && (
                <IsometricDiagram
                  stage={stage}
                  nodeStates={displayNodeStates}
                  edgeStates={displayEdgeStates}
                  activeEvent={activeEvent}
                  playing={playing}
                  speed={speed}
                  reducedMotion={reducedMotion}
                />
              )}
              {viewMode === 'sequence' && (
                <SequenceDiagram
                  stage={stage}
                  events={sim.events}
                  eventIndex={eventIndex}
                  onSelectEvent={(idx) => {
                    setPlaying(false)
                    setEventIndex(idx)
                  }}
                />
              )}
              {viewMode === '3d' && (
                <Scene3D
                  stage={stage}
                  nodeStates={displayNodeStates}
                  edgeStates={displayEdgeStates}
                  activeEvent={activeEvent}
                  playing={playing}
                  speed={speed}
                  dark={theme === 'dark'}
                  reducedMotion={reducedMotion}
                />
              )}

              <div className="scene-key">
                {stage.legend.map((item) => (
                  <span key={item.label}>
                    <i className={`key-dot key-${item.tone}`} />
                    {item.label}
                  </span>
                ))}
              </div>
              <div className="scene-hint">
                {viewMode === 'diagram'
                  ? 'Click any node to inspect struct'
                  : viewMode === '3d'
                    ? 'Drag to orbit · Scroll to zoom'
                    : 'Click any row to jump step'}
              </div>
            </div>

            {/* Designed-to-Scale style guided step rail */}
            <StepRail
              steps={sim.steps}
              activeStepIndex={activeStepIndex}
              visitedSteps={visitedSteps}
              onSelectStep={goStep}
            />
          </section>

          {/* Live config lab (Stages 16–20): edit xps_config.json and test requests */}
          {stage.configLab && (
            <ConfigLab
              key={stage.id}
              stageId={stage.id}
              configText={configText}
              onConfigTextChange={updateConfigText}
            />
          )}

          {/* Bottom Packet / Event Flow Panel */}
          <section className="event-panel panel">
            <div className="event-toolbar">
              <div className="event-title">
                <Activity size={16} />
                <h2>Event stream</h2>
                <span className="event-count">{displayEvents.length} EVENTS</span>
                <span className={`sim-note-pill ${useLive ? 'is-live' : ''}`}>
                  {useLive ? 'Real-time tick engine' : 'Browser simulation'}
                </span>
              </div>

              {useLive ? (
                <div className="playback-controls live-stream-controls">
                  <span className={`live-stream-badge ${liveRunning ? 'on' : ''}`}>
                    <span className={`live-dot ${liveRunning ? 'on' : ''}`} />
                    {liveRunning ? 'STREAMING' : 'PAUSED'}
                  </span>
                  <button
                    type="button"
                    className="control-button primary-control"
                    onClick={() => setLiveRunning((r) => !r)}
                  >
                    {liveRunning ? <Pause size={13} /> : <Play size={13} fill="currentColor" />}
                    {liveRunning ? 'PAUSE' : 'RESUME'}
                  </button>
                </div>
              ) : (
                <div className="playback-controls">
                <select
                  className="speed-pill"
                  value={speed}
                  onChange={(e) => setSpeed(Number(e.target.value))}
                  aria-label="Playback speed"
                >
                  <option value={0.5}>0.5×</option>
                  <option value={1}>1×</option>
                  <option value={2}>2×</option>
                </select>

                <button
                  type="button"
                  className="icon-button mini"
                  aria-label="Previous event"
                  onClick={() => {
                    setPlaying(false)
                    setEventIndex((i) => Math.max(0, i - 1))
                  }}
                >
                  <ArrowLeft size={14} />
                </button>

                <button
                  type="button"
                  className="control-button primary-control"
                  onClick={() => setPlaying((p) => !p)}
                >
                  {playing ? <Pause size={13} /> : <Play size={13} fill="currentColor" />}
                  {playing ? 'PAUSE' : 'PLAY'}
                </button>

                <button
                  type="button"
                  className="control-button"
                  onClick={() => {
                    setPlaying(false)
                    setEventIndex((i) => (i + 1) % Math.max(1, sim.events.length))
                  }}
                >
                  STEP <ArrowRight size={13} />
                </button>

                <button
                  type="button"
                  className="icon-button mini"
                  aria-label="Reset playback"
                  onClick={() => {
                    setPlaying(false)
                    setEventIndex(0)
                  }}
                >
                  <RotateCcw size={13} />
                </button>
                </div>
              )}
            </div>

            <div className="event-table-wrap" ref={eventTableWrapRef}>
              <table className="event-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>TIME</th>
                    <th>SOURCE</th>
                    <th />
                    <th>DESTINATION</th>
                    <th>EVENT</th>
                    <th>DETAIL</th>
                    <th>SIZE</th>
                  </tr>
                </thead>
                <tbody>
                  {displayEvents.map((row, idx) => {
                    const isCurrent = useLive ? idx === 0 : idx === eventIndex
                    return (
                      <tr
                        key={`${row.time}-${row.kind}-${idx}`}
                        ref={isCurrent ? activeRowRef : null}
                        className={isCurrent ? 'active-event' : ''}
                        onClick={() => {
                          if (useLive) return
                          setPlaying(false)
                          setEventIndex(idx)
                        }}
                      >
                        <td className="mono dim">{idx + 1}</td>
                        <td className="mono">{row.time}</td>
                        <td className="mono">{row.source}</td>
                        <td className="flow-cell">
                          <ArrowRight size={11} />
                        </td>
                        <td className="mono">{row.destination}</td>
                        <td>
                          <span className={`event-badge ${row.tone}`}>{row.kind}</span>
                        </td>
                        <td className="detail-cell">{row.detail}</td>
                        <td className="mono dim">{row.size ?? '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </section>

        {/* Right Panel — Step Narrative + Live Controls + C Internals */}
        <aside className={`details-panel panel ${mobilePanel === 'details' ? 'mobile-open' : ''}`}>
          <div className="details-heading">
            <div className="right-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'guide'}
                className={rightTab === 'guide' ? 'active' : ''}
                onClick={() => setRightTab('guide')}
              >
                <BookOpen size={13} /> Guide & Controls
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'code'}
                className={rightTab === 'code' ? 'active' : ''}
                onClick={() => setRightTab('code')}
              >
                <Code2 size={13} /> C Internals
              </button>
            </div>
            <button
              type="button"
              className="icon-button mini mobile-close"
              onClick={() => setMobilePanel(null)}
              aria-label="Close panel"
            >
              <X size={15} />
            </button>
          </div>

          <div className="details-scroll">
            {rightTab === 'guide' ? (
              <>
                {/* Guided Step Card (Designed-to-Scale style) */}
                {activeStep && (
                  <div className="step-narrative-card">
                    <div className="summary-top">
                      <span className="stage-kicker">
                        STEP {activeStepIndex + 1} / {sim.steps.length}
                      </span>
                      <span className={`event-badge ${activeStep.badgeTone}`}>
                        {activeStep.badge}
                      </span>
                    </div>
                    <h3>{activeStep.title}</h3>
                    <p>{activeStep.body}</p>
                    {activeStep.callout && (
                      <div className="step-callout">{activeStep.callout}</div>
                    )}
                    <div className="step-nav-buttons">
                      <button
                        type="button"
                        className="control-button"
                        disabled={activeStepIndex === 0}
                        onClick={() => goStep(activeStepIndex - 1)}
                      >
                        <ArrowLeft size={13} /> Back
                      </button>
                      <button
                        type="button"
                        className="control-button primary-control grow"
                        onClick={() =>
                          activeStepIndex < sim.steps.length - 1
                            ? goStep(activeStepIndex + 1)
                            : chooseStage(nextStage.id)
                        }
                      >
                        {activeStepIndex < sim.steps.length - 1
                          ? `Next: ${sim.steps[activeStepIndex + 1].shortLabel}`
                          : `Stage ${nextStage.id}: ${nextStage.shortTitle}`}
                        <ArrowRight size={13} />
                      </button>
                    </div>
                    <div className="kbd-legend">
                      <kbd>←</kbd> <kbd>→</kbd> step · <kbd>Space</kbd> play · <kbd>R</kbd> reset
                    </div>
                  </div>
                )}

                {/* Live Experiment Controls */}
                {stage.controls && stage.controls.length > 0 && (
                  <div className="controls-block">
                    <div className="section-label">
                      <Sliders size={14} />
                      <span>LIVE EXPERIMENT CONTROLS</span>
                    </div>
                    {stage.controls.map((control) => (
                      <div className="control-group" key={control.id}>
                        <div className="control-label-row">
                          <span>{control.label}</span>
                        </div>
                        <div className="segmented-options" role="radiogroup" aria-label={control.label}>
                          {control.options.map((opt) => {
                            const selected = stageSettings[control.id] === opt.value
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                className={selected ? 'selected' : ''}
                                onClick={() => updateSetting(control.id, opt.value)}
                              >
                                {opt.label}
                              </button>
                            )
                          })}
                        </div>
                        <small>{control.description}</small>
                      </div>
                    ))}

                    {/* Live Impact Banner */}
                    <div className={`impact-box tone-${useLive && live ? live.status.tone : sim.impactTone}`}>
                      <Cpu size={14} />
                      <div>
                        <strong>{useLive && live ? live.status.text : sim.impactTitle}</strong>
                        <p>{sim.impactSummary}</p>
                      </div>
                    </div>

                    {/* Optional CPU / Memory Sparklines */}
                    {useLive && live && live.series.length > 0 ? (
                      <div className="sparkline-grid">
                        {live.series
                          .filter((s) => s.data.length > 1)
                          .map((s) => {
                            const last = s.data[s.data.length - 1]
                            const suffix = s.unit === '%' ? '%' : ''
                            return (
                              <Sparkline
                                key={s.id}
                                label={`${s.label}${s.unit ? ` (${s.unit})` : ''}`}
                                value={`${s.unit === 'MB' ? last.toFixed(2) : last.toFixed(0)}${suffix}`}
                                data={s.data}
                                tone={s.tone === 'blue' ? 'blue' : s.tone === 'amber' ? 'amber' : s.tone === 'red' ? 'red' : 'green'}
                                max={s.max}
                              />
                            )
                          })}
                      </div>
                    ) : (sim.cpuSeries || sim.memSeries) && (
                      <div className="sparkline-grid">
                        {sim.cpuSeries && (
                          <Sparkline
                            label="CPU %"
                            value={`${sim.cpuSeries[sim.cpuSeries.length - 1]}%`}
                            data={sim.cpuSeries}
                            tone={sim.cpuSeries[sim.cpuSeries.length - 1] > 80 ? 'red' : 'green'}
                            max={100}
                          />
                        )}
                        {sim.memSeries && (
                          <Sparkline
                            label="BUFFER MB"
                            value={`${sim.memSeries[sim.memSeries.length - 1]} MB`}
                            data={sim.memSeries}
                            tone={
                              sim.memSeries[sim.memSeries.length - 1] > 100
                                ? 'red'
                                : sim.bufferFill?.blocked
                                  ? 'amber'
                                  : 'green'
                            }
                          />
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Big Idea + You'll Learn checklist */}
                <div className="learn-block">
                  <div className="section-label">
                    <Sparkles size={14} />
                    <span>THE BIG IDEA</span>
                  </div>
                  <p className="big-idea-text">{stage.bigIdea}</p>

                  <div className="section-label" style={{ marginTop: 14 }}>
                    <Check size={14} />
                    <span>YOU&apos;LL LEARN</span>
                  </div>
                  <ul className="learn-list">
                    {stage.learnItems.map((item, idx) => {
                      const done = visitedSteps.has(Math.min(idx, sim.steps.length - 1))
                      return (
                        <li key={item} className={done ? 'done' : ''}>
                          <span className="learn-check">{done && <Check size={10} />}</span>
                          <span>{item}</span>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              </>
            ) : (
              /* C Internals Tab */
              <div className="internals-tab">
                <p className="internals-desc">{stage.description}</p>

                <div className="code-card">
                  <div className="code-card-head">
                    <code>{stage.snippet.filename}</code>
                    <span>C</span>
                  </div>
                  <pre>
                    <code>{stage.snippet.code}</code>
                  </pre>
                  <p className="code-caption">{stage.snippet.caption}</p>
                </div>

                <div className="metadata">
                  <div>
                    <span>CORE CONCEPTS</span>
                    <div className="concept-tags">
                      {stage.concepts.map((c) => (
                        <code key={c}>{c}</code>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span>KEY FILES IN eXpServer</span>
                    <div className="file-list">
                      {stage.keyFiles.map((f) => (
                        <code key={f}>{f}</code>
                      ))}
                    </div>
                  </div>
                </div>

                <a
                  href={stage.docUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="official-doc-cta"
                >
                  Open Stage {stage.id} on expserver.github.io
                  <ExternalLink size={13} />
                </a>
              </div>
            )}
          </div>

          <div className="details-bottom">
            <span className="mono">
              STAGE {stage.id} · PHASE {stage.phase}
            </span>
            <button type="button" onClick={() => chooseStage(nextStage.id)}>
              Next: {nextStage.shortTitle} <ArrowRight size={13} />
            </button>
          </div>
        </aside>
      </div>

      {/* Keyboard Shortcuts Modal */}
      {showShortcuts && (
        <div
          className="modal-backdrop"
          onClick={() => setShowShortcuts(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard shortcuts"
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>Keyboard shortcuts</h3>
              <button
                type="button"
                className="icon-button mini"
                onClick={() => setShowShortcuts(false)}
                aria-label="Close modal"
              >
                <X size={15} />
              </button>
            </div>
            <div className="shortcut-grid">
              <div><kbd>Space</kbd><span>Play / pause event stream</span></div>
              <div><kbd>←</kbd> / <kbd>→</kbd><span>Step backward / forward</span></div>
              <div><kbd>R</kbd><span>Reset current simulation</span></div>
              <div><kbd>1</kbd> / <kbd>2</kbd> / <kbd>3</kbd><span>Diagram / Sequence / 3D view</span></div>
              <div><kbd>⌘K</kbd> or <kbd>/</kbd><span>Search stages</span></div>
              <div><kbd>?</kbd><span>Toggle this help modal</span></div>
            </div>
          </div>
        </div>
      )}

      {/* System Architecture Map Modal */}
      {showArchitecture && (
        <ArchitectureMap
          onClose={closeArchitecture}
          onSelectStage={(id) => {
            chooseStage(id)
            setShowArchitecture(false)
          }}
        />
      )}

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-bottom-nav" aria-label="Explorer panels">
        <button type="button" onClick={() => setMobilePanel(mobilePanel === 'stages' ? null : 'stages')}>
          <Layers3 size={16} /> STAGES
        </button>
        <button type="button" onClick={() => setMobilePanel(mobilePanel === 'details' ? null : 'details')}>
          <Settings2 size={16} /> GUIDE
        </button>
      </nav>
    </main>
  )
}
