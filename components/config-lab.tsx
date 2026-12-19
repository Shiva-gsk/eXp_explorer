'use client'

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent as ReactChangeEvent,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import {
  AlertTriangle,
  Braces,
  CheckCircle2,
  ChevronRight,
  Network,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Send,
  Terminal,
  Upload,
  Zap,
} from 'lucide-react'
import {
  XPS_CONFIG_PRESETS,
  buildRuntime,
  describeRequest,
  formatBytes,
  formatHttpResponse,
  getVirtualEntry,
  listVirtualDirectory,
  parseXpsConfig,
  resolveXpsRequest,
  routeSummary,
  type XpsResolvedResponse,
  type XpsRuntime,
  type XpsRuntimeRoute,
  type XpsRuntimeServer,
} from '@/lib/config'
import { ConfigDiagram, type ConfigDiagramActivity } from './config-diagram'

const AUTO_INTERVAL_MS = 900
const AUTO_IPS = ['127.0.0.1', '127.0.0.2', '127.0.0.3'] as const
const CURATED_PATHS = ['/index.html', '/docs/', '/empty/', '/large.txt', '/headers.h', '/photo.png', '/missing']
const UPLOAD_STORAGE_KEY = 'xps-explorer-config-uploads'
const MAX_UPLOAD_BYTES = 256 * 1024

interface ConfigLabProps {
  stageId: number
  configText: string
  onConfigTextChange: (next: string) => void
}

interface RequestTarget {
  port: number
  host: string
  path: string
  clientIp: string
  acceptGzip: boolean
}

interface LabEntry {
  id: number
  target: RequestTarget
  response: XpsResolvedResponse
  auto: boolean
}

interface UploadedConfig {
  name: string
  size: number
  text: string
  at: number
}

interface AutoTarget {
  port: number
  host: string
  path: string
}

function readUploadRecord(stageId: number): UploadedConfig | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(UPLOAD_STORAGE_KEY)
    if (!raw) return null
    const map: unknown = JSON.parse(raw)
    if (!map || typeof map !== 'object' || Array.isArray(map)) return null
    const record = (map as Record<string, unknown>)[String(stageId)]
    if (!record || typeof record !== 'object' || Array.isArray(record)) return null
    const candidate = record as Record<string, unknown>
    if (
      typeof candidate.name !== 'string' ||
      typeof candidate.size !== 'number' ||
      typeof candidate.text !== 'string'
    ) {
      return null
    }
    return {
      name: candidate.name,
      size: candidate.size,
      text: candidate.text,
      at: typeof candidate.at === 'number' ? candidate.at : 0,
    }
  } catch {
    return null
  }
}

function writeUploadRecord(stageId: number, record: UploadedConfig | null): void {
  if (typeof window === 'undefined') return
  try {
    const raw = window.localStorage.getItem(UPLOAD_STORAGE_KEY)
    const map: Record<string, UploadedConfig> = {}
    if (raw) {
      const parsed: unknown = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
          if (!value || typeof value !== 'object' || Array.isArray(value)) continue
          const entry = value as Record<string, unknown>
          if (
            typeof entry.name === 'string' &&
            typeof entry.size === 'number' &&
            typeof entry.text === 'string'
          ) {
            map[key] = {
              name: entry.name,
              size: entry.size,
              text: entry.text,
              at: typeof entry.at === 'number' ? entry.at : 0,
            }
          }
        }
      }
    }
    if (record) map[String(stageId)] = record
    else delete map[String(stageId)]
    window.localStorage.setItem(UPLOAD_STORAGE_KEY, JSON.stringify(map))
  } catch {
    // ignore quota / privacy-mode errors
  }
}

function dragHasFiles(dataTransfer: DataTransfer): boolean {
  return Array.from(dataTransfer.types ?? []).includes('Files')
}

function sampleHost(hostnames: string[]): string {
  if (hostnames.length === 0) return ''
  const first = hostnames[0].trim()
  if (!first) return ''
  return first.startsWith('*.') ? `app${first.slice(1)}` : first
}

function joinRoutePath(prefix: string, suffix: string): string {
  const base = prefix.replace(/\/+$/, '')
  const clean = suffix.replace(/^\/+/, '')
  return `${base}/${clean}`
}

/** Routes and fixture files the auto-traffic loop rotates through. */
function buildAutoTargets(runtime: XpsRuntime): AutoTarget[] {
  const out: AutoTarget[] = []
  for (const server of runtime.servers) {
    const listener = server.listeners[0]
    if (!listener) continue
    const host = sampleHost(server.hostnames)
    for (const route of server.routes) {
      if (route.type !== 'file_serve') {
        out.push({ port: listener.port, host, path: route.req_path })
        continue
      }
      const prefix = route.req_path
      const candidates: string[] = [prefix]
      const dir = route.dir_canonical || 'public'
      const entries = listVirtualDirectory(dir)
      const dirs = entries.filter((entry) => entry.kind === 'dir').map((entry) => entry.name)
      if (dirs.includes('docs')) candidates.push(joinRoutePath(prefix, 'docs/'))
      if (dirs.includes('empty')) candidates.push(joinRoutePath(prefix, 'empty/'))
      if (getVirtualEntry(`${dir}/large.txt`)) candidates.push(joinRoutePath(prefix, 'large.txt'))
      if (getVirtualEntry(`${dir}/headers.h`)) candidates.push(joinRoutePath(prefix, 'headers.h'))
      if (getVirtualEntry(`${dir}/photo.png`)) candidates.push(joinRoutePath(prefix, 'photo.png'))
      if (getVirtualEntry(`${dir}/index.html`)) candidates.push(joinRoutePath(prefix, 'index.html'))
      for (const path of Array.from(new Set(candidates))) {
        out.push({ port: listener.port, host, path })
      }
    }
  }
  return out
}

function routeStepPath(stageId: number, route: XpsRuntimeRoute): string {
  if (stageId === 17 && route.type === 'file_serve') {
    return joinRoutePath(route.req_path, 'docs/')
  }
  if (stageId === 19 && route.type === 'file_serve') {
    return joinRoutePath(route.req_path, 'large.txt')
  }
  return route.req_path
}

function routeTarget(
  stageId: number,
  runtime: XpsRuntime,
  server: XpsRuntimeServer,
  route: XpsRuntimeRoute,
  clientIp: string,
  acceptGzip: boolean,
): RequestTarget {
  return {
    port: server.listeners[0]?.port ?? runtime.listeners[0]?.port ?? 8001,
    host: sampleHost(server.hostnames),
    path: routeStepPath(stageId, route),
    clientIp,
    acceptGzip,
  }
}

function defaultComposer(stageId: number, runtime: XpsRuntime | null): {
  port: string
  host: string
  path: string
} {
  const firstServer = runtime?.servers[0]
  const firstRoute = firstServer?.routes[0]
  const port = runtime?.listeners[0]?.port ?? 8001
  let path = firstRoute?.req_path ?? '/'
  if (stageId === 17) path = '/docs/'
  if (stageId === 19) path = '/large.txt'
  if (stageId === 20) path = firstRoute?.req_path ?? '/api'
  return { port: String(port), host: firstServer ? sampleHost(firstServer.hostnames) : '', path }
}

function statusTone(status: number): 'good' | 'warn' | 'bad' {
  if (status >= 200 && status < 300) return 'good'
  if (status >= 300 && status < 400) return 'warn'
  return 'bad'
}

function routeKindClass(type: string): string {
  if (type === 'file_serve') return 'kind-file'
  if (type === 'redirect') return 'kind-redirect'
  return 'kind-proxy'
}

function formatIssue(issue: { path: string; message: string; line?: number; column?: number }): string {
  const where = issue.line ? `line ${issue.line}${issue.column ? `, col ${issue.column}` : ''} · ` : ''
  return `${where}${issue.path}: ${issue.message}`
}

export function ConfigLab({ stageId, configText, onConfigTextChange }: ConfigLabProps) {
  const parsed = useMemo(() => parseXpsConfig(configText), [configText])
  const runtime = useMemo(() => {
    if (!parsed.ok || !parsed.config) return null
    return buildRuntime(parsed.config)
  }, [parsed])

  const initial = useMemo(() => defaultComposer(stageId, runtime), []) // eslint-disable-line react-hooks/exhaustive-deps
  const [portText, setPortText] = useState(initial.port)
  const [host, setHost] = useState(initial.host)
  const [pathInput, setPathInput] = useState(initial.path)
  const [clientIp, setClientIp] = useState('127.0.0.1')
  const [acceptGzip, setAcceptGzip] = useState(true)
  const [auto, setAuto] = useState(true)
  const [current, setCurrent] = useState<LabEntry | null>(null)
  const [recent, setRecent] = useState<LabEntry[]>([])
  const [showRaw, setShowRaw] = useState(false)
  const [uploaded, setUploaded] = useState<UploadedConfig | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)

  const nextIdRef = useRef(0)
  const autoCountRef = useRef(0)
  const autoTargetIndexRef = useRef(0)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const dragDepthRef = useRef(0)
  const uploadSeqRef = useRef(0)

  // Upload metadata lives in localStorage, so read it after mount only (SSR-safe).
  useEffect(() => {
    uploadSeqRef.current += 1
    dragDepthRef.current = 0
    setUploaded(readUploadRecord(stageId))
    setUploadError(null)
    setDragOver(false)
  }, [stageId])

  // Fresh config text = a brand new runtime: clear the response viewer and counters.
  useEffect(() => {
    autoCountRef.current = 0
    autoTargetIndexRef.current = 0
    setCurrent(null)
    setRecent([])
  }, [runtime])

  // Keep the port picker valid when the config's listeners change.
  useEffect(() => {
    if (!runtime || runtime.listeners.length === 0) return
    const ports = runtime.listeners.map((listener) => listener.port)
    if (!ports.includes(Number(portText))) setPortText(String(ports[0]))
  }, [runtime, portText])

  const execute = useCallback(
    (target: RequestTarget, isAuto: boolean) => {
      if (!runtime) return
      const response = resolveXpsRequest(
        runtime,
        {
          port: target.port,
          host: target.host || undefined,
          path: target.path,
          clientIp: target.clientIp,
          acceptEncoding: target.acceptGzip ? 'gzip, deflate' : 'identity',
        },
        { directoryBrowsing: stageId !== 16 },
      )
      const entry: LabEntry = {
        id: nextIdRef.current++,
        target,
        response,
        auto: isAuto,
      }
      setCurrent(entry)
      setRecent((prev) => [entry, ...prev].slice(0, 9))
      setShowRaw(false)
    },
    [runtime, stageId],
  )

  // Auto-traffic: every 900 ms cycle through routes, client IPs, and encodings.
  useEffect(() => {
    if (!auto || !runtime) return
    const targets = buildAutoTargets(runtime)
    const fallbackPort = runtime.listeners[0]?.port ?? 8001
    const fallbackHost = runtime.servers[0] ? sampleHost(runtime.servers[0].hostnames) : ''

    const tick = () => {
      autoCountRef.current += 1
      const n = autoCountRef.current
      const clientIp = AUTO_IPS[(n - 1) % AUTO_IPS.length]
      const acceptGzip = n % 2 === 1
      let target: RequestTarget
      if (n % 5 === 0 || targets.length === 0) {
        target = {
          port: fallbackPort,
          host: fallbackHost,
          path: `/missing-${Math.floor(n / 5)}`,
          clientIp,
          acceptGzip,
        }
      } else {
        const index = autoTargetIndexRef.current % targets.length
        autoTargetIndexRef.current += 1
        const picked = targets[index]
        target = {
          port: picked.port,
          host: picked.host,
          path: picked.path,
          clientIp,
          acceptGzip,
        }
      }
      execute(target, true)
    }

    const timer = window.setInterval(tick, AUTO_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [auto, runtime, execute])

  const loadTarget = useCallback((target: RequestTarget) => {
    setAuto(false)
    setPortText(String(target.port))
    setHost(target.host)
    setPathInput(target.path)
    setClientIp(target.clientIp)
    setAcceptGzip(target.acceptGzip)
  }, [])

  const sendManual = useCallback(() => {
    if (!runtime) return
    setAuto(false)
    const ports = runtime.listeners.map((listener) => listener.port)
    const parsedPort = Number(portText)
    const port = ports.includes(parsedPort) ? parsedPort : (runtime.listeners[0]?.port ?? 8001)
    execute(
      {
        port,
        host: host.trim(),
        path: pathInput.trim() || '/',
        clientIp: clientIp.trim() || '127.0.0.1',
        acceptGzip,
      },
      false,
    )
  }, [runtime, portText, host, pathInput, clientIp, acceptGzip, execute])

  const loadRoute = useCallback(
    (server: XpsRuntimeServer, route: XpsRuntimeRoute) => {
      setAuto(false)
      setPortText(String(server.listeners[0]?.port ?? runtime?.listeners[0]?.port ?? 8001))
      setHost(sampleHost(server.hostnames))
      setPathInput(routeStepPath(stageId, route))
    },
    [runtime, stageId],
  )

  const sendRoute = useCallback(
    (server: XpsRuntimeServer, route: XpsRuntimeRoute) => {
      if (!runtime) return
      setAuto(false)
      const target = routeTarget(
        stageId,
        runtime,
        server,
        route,
        clientIp.trim() || '127.0.0.1',
        acceptGzip,
      )
      setPortText(String(target.port))
      setHost(target.host)
      setPathInput(target.path)
      execute(target, false)
    },
    [runtime, stageId, clientIp, acceptGzip, execute],
  )

  const useEndpoint = useCallback((port: number, endpointHost: string) => {
    setAuto(false)
    setPortText(String(port))
    setHost(endpointHost)
  }, [])

  const diagramActivity = useMemo<ConfigDiagramActivity | null>(() => {
    if (!current) return null
    return {
      target: { ...current.target },
      response: current.response,
      auto: current.auto,
    }
  }, [current])

  const loadPreset = useCallback(
    (text: string) => {
      // Invalidate any in-flight file read and forget the previous upload badge.
      uploadSeqRef.current += 1
      setUploaded(null)
      setUploadError(null)
      writeUploadRecord(stageId, null)
      setAuto(false)
      onConfigTextChange(text)
      const nextParsed = parseXpsConfig(text)
      const nextRuntime = nextParsed.ok && nextParsed.config ? buildRuntime(nextParsed.config) : null
      const next = defaultComposer(stageId, nextRuntime)
      setPortText(next.port)
      setHost(next.host)
      setPathInput(next.path)
    },
    [onConfigTextChange, stageId],
  )

  const ingestUpload = useCallback(
    (file: File) => {
      const seq = uploadSeqRef.current + 1
      uploadSeqRef.current = seq
      const name = file.name || 'config.json'
      if (file.size > MAX_UPLOAD_BYTES) {
        setUploadError(
          `"${name}" is ${formatBytes(file.size)} — the limit is ${formatBytes(MAX_UPLOAD_BYTES)}. The current config was kept.`,
        )
        return
      }
      if (file.size === 0) {
        setUploadError(`"${name}" is empty. The current config was kept.`)
        return
      }
      file
        .text()
        .then((raw) => {
          // A newer upload/preset won the race while this file was being read.
          if (uploadSeqRef.current !== seq) return
          const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
          if (!text.trim()) {
            setUploadError(`"${name}" contains no JSON text. The current config was kept.`)
            return
          }
          setUploadError(null)
          setAuto(false)
          onConfigTextChange(text)
          const nextParsed = parseXpsConfig(text)
          const nextRuntime = nextParsed.ok && nextParsed.config ? buildRuntime(nextParsed.config) : null
          const next = defaultComposer(stageId, nextRuntime)
          setPortText(next.port)
          setHost(next.host)
          setPathInput(next.path)
          const record: UploadedConfig = { name, size: file.size, text, at: Date.now() }
          setUploaded(record)
          writeUploadRecord(stageId, record)
        })
        .catch(() => {
          if (uploadSeqRef.current !== seq) return
          setUploadError(`Could not read "${name}". The current config was kept.`)
        })
    },
    [onConfigTextChange, stageId],
  )

  const handleFileInputChange = (event: ReactChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0]
    // Reset so picking the same file again still fires a change event.
    event.currentTarget.value = ''
    if (file) ingestUpload(file)
  }

  const handleEditorDragEnter = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!dragHasFiles(event.dataTransfer)) return
    event.preventDefault()
    dragDepthRef.current += 1
    setDragOver(true)
  }

  const handleEditorDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!dragHasFiles(event.dataTransfer)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  const handleEditorDragLeave = () => {
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) setDragOver(false)
  }

  const handleEditorDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!dragHasFiles(event.dataTransfer)) return
    event.preventDefault()
    dragDepthRef.current = 0
    setDragOver(false)
    const file = event.dataTransfer.files?.[0]
    if (!file) {
      setUploadError('Drop a .json config file to load it. The current config was kept.')
      return
    }
    ingestUpload(file)
  }

  const handleEditorKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Tab') return
    e.preventDefault()
    const el = e.currentTarget
    const start = el.selectionStart
    const end = el.selectionEnd
    onConfigTextChange(`${configText.slice(0, start)}  ${configText.slice(end)}`)
    window.requestAnimationFrame(() => {
      el.selectionStart = start + 2
      el.selectionEnd = start + 2
    })
  }

  const ports = runtime ? Array.from(new Set(runtime.listeners.map((listener) => listener.port))) : []
  const routePaths = runtime
    ? Array.from(new Set(runtime.servers.flatMap((server) => server.routes.map((route) => route.req_path))))
    : []
  const pathSuggestions = Array.from(new Set([...routePaths, ...CURATED_PATHS]))
  const errors = parsed.errors
  const warnings = parsed.warnings
  const valid = parsed.ok && runtime !== null
  const firstError = errors[0]
  const stagePreset = XPS_CONFIG_PRESETS.find((preset) => preset.stage === stageId)
  const uploadEdited = uploaded ? configText !== uploaded.text : false

  return (
    <section className="config-lab panel" aria-label="Live xps_config.json lab">
      <div className="config-lab-head">
        <div className="lab-title">
          <span className="lab-mark" aria-hidden="true">
            <Braces size={15} />
          </span>
          <div>
            <span className="eyebrow">LIVE CONFIG LAB</span>
            <h2>xps_config.json → runtime</h2>
          </div>
        </div>
        <div className={`lab-parse-pill ${valid ? 'ok' : 'error'}`} role="status" aria-live="polite">
          {valid ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
          {valid && runtime ? (
            <span>
              PARSED · {runtime.servers.length} server{runtime.servers.length === 1 ? '' : 's'} · {runtime.listeners.length}{' '}
              listener{runtime.listeners.length === 1 ? '' : 's'} · {runtime.routeCount} route
              {runtime.routeCount === 1 ? '' : 's'}
            </span>
          ) : (
            <span>
              INVALID CONFIG · {errors.length} error{errors.length === 1 ? '' : 's'}
              {firstError?.line ? ` · line ${firstError.line}` : ''}
            </span>
          )}
        </div>
      </div>

      <p className="lab-hint">
        Upload or drop a local xps_config.json, or edit the JSON below — the runtime rebuilds on every keystroke. The
        request composer resolves against the rebuilt runtime — the same listener → Host → longest req_path lookup the
        server runs. Auto-traffic cycles the routes, client IPs, and encodings every {AUTO_INTERVAL_MS / 1000}s; every
        5th request hits a missing path.
      </p>

      <div className="config-lab-grid">
        <div
          className={`lab-card lab-editor-card ${dragOver ? 'is-dragging' : ''}`}
          onDragEnter={handleEditorDragEnter}
          onDragOver={handleEditorDragOver}
          onDragLeave={handleEditorDragLeave}
          onDrop={handleEditorDrop}
        >
          <div className="lab-card-head">
            <code>xps_config.json</code>
            <div className="lab-preset-row" aria-label="Load a config preset">
              {XPS_CONFIG_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`lab-preset-chip ${preset.text === configText ? 'active' : ''}`}
                  title={preset.note}
                  onClick={() => loadPreset(preset.text)}
                >
                  S{preset.stage}
                </button>
              ))}
              {stagePreset && (
                <button
                  type="button"
                  className="lab-preset-reset"
                  title={`Restore ${stagePreset.label} config`}
                  onClick={() => loadPreset(stagePreset.text)}
                >
                  <RotateCcw size={10} /> Restore
                </button>
              )}
            </div>
          </div>
          <div className="lab-upload-row">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="lab-upload-input"
              onChange={handleFileInputChange}
              tabIndex={-1}
              aria-hidden="true"
            />
            <button
              type="button"
              className="lab-upload-button"
              onClick={() => fileInputRef.current?.click()}
              title="Read a local xps_config.json into the editor and rebuild the runtime"
            >
              <Upload size={11} aria-hidden="true" /> Upload config
            </button>
            <span className="lab-upload-hint">or drop a .json file here · max {formatBytes(MAX_UPLOAD_BYTES)}</span>
            {uploaded && (
              <span
                className={`lab-upload-chip ${uploadEdited ? 'edited' : 'loaded'}`}
                title={`${uploaded.name} · ${formatBytes(uploaded.size)} · ${uploadEdited ? 'edited in the editor since upload' : 'loaded from file'}`}
              >
                {uploadEdited ? (
                  <AlertTriangle size={10} aria-hidden="true" />
                ) : (
                  <CheckCircle2 size={10} aria-hidden="true" />
                )}
                <span className="lab-upload-name">{uploaded.name}</span>
                <span className="lab-upload-state">
                  {formatBytes(uploaded.size)} · {uploadEdited ? 'edited in editor' : 'loaded'}
                </span>
              </span>
            )}
          </div>
          {uploadError && (
            <p className="lab-upload-error" role="alert">
              <AlertTriangle size={11} aria-hidden="true" /> {uploadError}
            </p>
          )}
          <textarea
            className="lab-editor mono"
            value={configText}
            onChange={(e) => onConfigTextChange(e.target.value)}
            onKeyDown={handleEditorKeyDown}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            aria-label="xps_config.json editor"
          />
          <div className={`lab-parse-note ${valid ? (warnings.length ? 'warn' : 'ok') : 'error'}`}>
            {valid ? (
              <>
                <CheckCircle2 size={11} />
                <span>
                  Parser parsed {runtime?.servers.length} server block{runtime?.servers.length === 1 ? '' : 's'} into{' '}
                  {runtime?.listeners.length} listener{runtime?.listeners.length === 1 ? '' : 's'} and {runtime?.routeCount}{' '}
                  route{runtime?.routeCount === 1 ? '' : 's'}.
                  {warnings.length > 0 ? ` ${warnings.length} warning${warnings.length === 1 ? '' : 's'}: ${formatIssue(warnings[0])}` : ''}
                </span>
              </>
            ) : (
              <>
                <AlertTriangle size={11} />
                <span>
                  {firstError ? formatIssue(firstError) : 'xps_config.json is not valid JSON.'}
                  {errors.length > 1 ? ` (+${errors.length - 1} more)` : ''}
                </span>
              </>
            )}
          </div>
          {!valid && errors.length > 1 && (
            <ul className="lab-issue-list">
              {errors.slice(1, 5).map((issue, i) => (
                <li key={`${issue.path}-${i}`}>{formatIssue(issue)}</li>
              ))}
            </ul>
          )}
          {dragOver && (
            <div className="lab-drop-overlay" aria-hidden="true">
              <Upload size={18} />
              <span>Drop xps_config.json to load</span>
              <small>Read locally in your browser — it only replaces the editor text.</small>
            </div>
          )}
        </div>

        <div className="lab-card lab-runtime-card">
          <div className="lab-card-head">
            <code>runtime</code>
            <span className="lab-card-meta">xps_config_create()</span>
          </div>
          {valid && runtime ? (
            <>
              <div className="lab-runtime-meta">
                <span className="lab-runtime-chip">server_name: {runtime.serverName}</span>
                <span className="lab-runtime-chip">listeners: {runtime.listeners.length}</span>
                <span className="lab-runtime-chip">routes: {runtime.routeCount}</span>
                <span className="lab-runtime-chip">upstream slots: {runtime.upstreamSlots}</span>
              </div>
              <div className="lab-servers">
                {runtime.servers.map((server) => (
                  <div className="lab-server" key={server.id}>
                    <div className="lab-server-head">
                      <strong>server[{server.serverIndex}]</strong>
                      <span className="lab-hostnames">{server.hostnames.length ? server.hostnames.join(', ') : 'all Host headers'}</span>
                      <span className="lab-listeners">
                        {server.listeners.map((listener) => `:${listener.port}`).join(' ')}
                      </span>
                    </div>
                    {server.routes.length === 0 && <span className="lab-empty-route">no routes — every request 404s</span>}
                    {server.routes.map((route) => (
                      <button
                        key={route.id}
                        type="button"
                        className="lab-route-row"
                        onClick={() => loadRoute(server, route)}
                        title="Load this route into the request composer"
                      >
                        <span className={`lab-route-kind ${routeKindClass(route.type)}`}>{route.type}</span>
                        <code className="lab-route-path">{route.req_path}</code>
                        <span className="lab-route-summary">{routeSummary(route)}</span>
                        <ChevronRight size={11} className="lab-route-go" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                ))}
                {runtime.upstreams.length > 0 && (
                  <div className="lab-upstreams">
                    <span className="lab-upstreams-label">UPSTREAMS</span>
                    <div className="lab-upstream-list">
                      {runtime.upstreams.map((target) => (
                        <code key={target}>{target}</code>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="lab-runtime-error">
              <AlertTriangle size={16} />
              <div>
                <strong>xps_config_create() returned NULL</strong>
                <p>
                  {firstError ? formatIssue(firstError) : 'Fix the JSON to build the runtime.'} No listeners, routes, or
                  upstreams exist until the config parses cleanly.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {valid && runtime ? (
        <ConfigDiagram
          runtime={runtime}
          activity={diagramActivity}
          onLoadRoute={loadRoute}
          onSendRoute={sendRoute}
          onUseEndpoint={useEndpoint}
        />
      ) : (
        <section className="lab-card cfgd-card" aria-label="Runtime topology diagram">
          <div className="lab-card-head cfgd-head">
            <div className="cfgd-head-title">
              <Network size={13} aria-hidden="true" />
              <code>runtime topology</code>
              <span className="cfgd-dynamic-tag">DYNAMIC</span>
            </div>
            <span className="lab-card-meta">waiting for a valid config</span>
          </div>
          <div className="cfgd-empty-state">
            <AlertTriangle size={16} aria-hidden="true" />
            <div>
              <strong>No runtime to draw yet</strong>
              <p>
                Fix the JSON errors in the editor above and the topology rebuilds automatically.
                {firstError ? ` ${formatIssue(firstError)}` : ''}
              </p>
            </div>
          </div>
        </section>
      )}

      <div className="lab-tester-grid">
        <div className="lab-card lab-request-card">
          <div className="lab-card-head">
            <code>Request composer</code>
            <span className="lab-card-meta">resolveXpsRequest()</span>
          </div>
          <div className="lab-form">
            <label className="lab-field lab-field-port">
              <span>PORT</span>
              <select value={portText} onChange={(e) => setPortText(e.target.value)} disabled={!valid}>
                {ports.length === 0 && <option value="">—</option>}
                {ports.map((port) => (
                  <option key={port} value={String(port)}>
                    :{port}
                  </option>
                ))}
              </select>
            </label>
            <label className="lab-field lab-field-path">
              <span>PATH</span>
              <input
                type="text"
                value={pathInput}
                onChange={(e) => setPathInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') sendManual()
                }}
                list="lab-route-paths"
                placeholder="/docs/"
                disabled={!valid}
                spellCheck={false}
              />
              <datalist id="lab-route-paths">
                {pathSuggestions.map((path) => (
                  <option key={path} value={path} />
                ))}
              </datalist>
            </label>
            <label className="lab-field lab-field-host">
              <span>HOST</span>
              <input
                type="text"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="(any)"
                disabled={!valid}
                spellCheck={false}
              />
            </label>
            <label className="lab-field lab-field-ip">
              <span>CLIENT IP</span>
              <input
                type="text"
                value={clientIp}
                onChange={(e) => setClientIp(e.target.value)}
                list="lab-client-ips"
                disabled={!valid}
                spellCheck={false}
              />
              <datalist id="lab-client-ips">
                {AUTO_IPS.map((ip) => (
                  <option key={ip} value={ip} />
                ))}
              </datalist>
            </label>
            <label className="lab-check" title="Send Accept-Encoding: gzip, deflate">
              <input
                type="checkbox"
                checked={acceptGzip}
                onChange={(e) => setAcceptGzip(e.target.checked)}
                disabled={!valid}
              />
              <span>Accept-Encoding: gzip</span>
            </label>
            <button type="button" className="lab-send-button" onClick={sendManual} disabled={!valid}>
              <Send size={12} /> SEND
            </button>
          </div>

          <div className="lab-suggest-row">
            <span className="lab-suggest-label">Try</span>
            {pathSuggestions.map((path) => (
              <button
                key={path}
                type="button"
                className={`lab-suggest-chip ${pathInput === path ? 'active' : ''}`}
                onClick={() => {
                  setAuto(false)
                  setPathInput(path)
                }}
              >
                {path}
              </button>
            ))}
          </div>

          <div className="lab-auto-row">
            <button
              type="button"
              className={`lab-auto-button ${auto && valid ? 'on' : ''}`}
              onClick={() => setAuto((value) => !value)}
              disabled={!valid}
            >
              {auto && valid ? <Pause size={12} /> : <Play size={12} />}
              {auto && valid ? 'PAUSE AUTO-TRAFFIC' : 'RUN AUTO-TRAFFIC'}
            </button>
            <span className="lab-auto-hint">
              {auto && valid ? (
                <>
                  <Radio size={11} /> Sending every {AUTO_INTERVAL_MS}ms · IP + encoding rotate · every 5th →{' '}
                  <code>/missing-n</code>
                </>
              ) : (
                <>Manual mode — press Send or resume auto-traffic.</>
              )}
            </span>
          </div>
        </div>

        <div className="lab-card lab-response-card">
          <div className="lab-card-head">
            <code>Response</code>
            {current ? (
              <span className={`lab-status-pill tone-${statusTone(current.response.status)}`}>
                {current.response.status} {current.response.reason}
              </span>
            ) : (
              <span className="lab-card-meta">waiting for a request…</span>
            )}
          </div>

          {!current && (
            <div className="lab-response-empty">
              <Terminal size={18} />
              <p>
                Send a request or start auto-traffic. The response line, headers, body, and lookup trace from
                <code> resolveXpsRequest() </code> appear here.
              </p>
            </div>
          )}

          {current && (
            <>
              <div className="lab-resp-request">
                <span className="mono">
                  {describeRequest({
                    port: current.target.port,
                    host: current.target.host || undefined,
                    path: current.target.path,
                    clientIp: current.target.clientIp,
                    acceptEncoding: current.target.acceptGzip ? 'gzip, deflate' : 'identity',
                  })}
                </span>
                {current.auto && <span className="lab-auto-tag">AUTO</span>}
              </div>
              <div className="lab-resp-meta">
                <span>
                  <strong>{formatBytes(current.response.wireBytes)}</strong> on the wire
                </span>
                <span>
                  body <strong>{formatBytes(current.response.bodyBytes)}</strong>
                </span>
                {current.response.contentType && (
                  <span>
                    <strong>{current.response.contentType}</strong>
                  </span>
                )}
                {current.response.gzip && <span className="lab-meta-gzip">gzip · no Content-Length</span>}
                {current.response.listed && <span className="lab-meta-gzip">directory listing</span>}
                {current.response.matched && (
                  <span>
                    matched <code>{current.response.matched.matchedPrefix}</code> →{' '}
                    <strong>{current.response.matched.route.type}</strong>
                  </span>
                )}
                {current.response.upstream && (
                  <span>
                    upstream <strong>{current.response.upstream.target}</strong> (idx {current.response.upstream.index})
                  </span>
                )}
              </div>
              <div className="lab-resp-headers">
                {current.response.headers.map(([key, value]) => (
                  <div className="lab-header-row" key={key}>
                    <span className="lab-header-key">{key}</span>
                    <span className="lab-header-val">{value}</span>
                  </div>
                ))}
              </div>
              {current.response.gzipNote && (
                <p className="lab-gzip-note">
                  <Zap size={11} /> {current.response.gzipNote}
                </p>
              )}
              <div className="lab-resp-body-wrap">
                <div className="lab-resp-body-head">
                  <span>BODY PREVIEW</span>
                  {current.response.gzip && <span className="lab-body-tag">decompressed on the wire view</span>}
                </div>
                <pre className="lab-resp-body">
                  {current.response.gzip
                    ? `— gzip stream on the wire —\n\n${current.response.body}`
                    : current.response.body}
                </pre>
              </div>
              <div className="lab-trace">
                <div className="lab-trace-head">
                  <span>LOOKUP TRACE</span>
                  <span className="lab-card-meta">{current.response.trace.length} steps</span>
                </div>
                <ol>
                  {current.response.trace.map((step, i) => (
                    <li key={`${step.id}-${i}`} className={`trace-${step.tone}`}>
                      <span className="lab-trace-dot" />
                      <span className="lab-trace-label">{step.label}</span>
                      <span className="lab-trace-detail">{step.detail}</span>
                    </li>
                  ))}
                </ol>
              </div>
              <div className="lab-resp-actions">
                <button type="button" className="lab-raw-toggle" onClick={() => setShowRaw((value) => !value)}>
                  <Terminal size={11} /> {showRaw ? 'Hide raw HTTP response' : 'View raw HTTP response'}
                </button>
                <button
                  type="button"
                  className="lab-raw-toggle"
                  onClick={() => loadTarget(current.target)}
                  title="Copy this request into the composer"
                >
                  <RotateCcw size={11} /> Edit this request
                </button>
              </div>
              {showRaw && <pre className="lab-raw-response mono">{formatHttpResponse(current.response)}</pre>}
            </>
          )}
        </div>
      </div>

      <div className="lab-recent">
        <div className="lab-recent-head">
          <span className="lab-recent-title">
            <Radio size={12} /> RECENT REQUEST STREAM
          </span>
          <span className="lab-card-meta">
            {recent.length === 0 ? 'no requests yet' : `${recent.length} kept · newest first · click to inspect`}
          </span>
        </div>
        {recent.length === 0 ? (
          <p className="lab-recent-empty">Requests from the composer and auto-traffic will stream here.</p>
        ) : (
          <div className="lab-recent-list">
            {recent.map((entry) => {
              const tone = statusTone(entry.response.status)
              return (
                <button
                  key={entry.id}
                  type="button"
                  className={`lab-recent-row ${current?.id === entry.id ? 'active' : ''}`}
                  onClick={() => {
                    setAuto(false)
                    setCurrent(entry)
                    setShowRaw(false)
                  }}
                >
                  <span className={`lab-recent-status tone-${tone}`}>
                    {entry.response.status} {entry.response.reason}
                  </span>
                  <code className="lab-recent-path">
                    GET {entry.target.path}
                  </code>
                  <span className="lab-recent-target">
                    :{entry.target.port} · {entry.target.clientIp} · {entry.target.acceptGzip ? 'gzip' : 'identity'}
                  </span>
                  <span className="lab-recent-outcome">
                    {entry.response.upstream
                      ? `→ ${entry.response.upstream.target}`
                      : entry.response.matched
                        ? `${entry.response.matched.route.type}${entry.response.listed ? ' · listing' : ''}${entry.response.gzip ? ' · gzip' : ''}`
                        : entry.response.error ?? 'no match'}
                  </span>
                  <span className="lab-recent-size mono">{formatBytes(entry.response.wireBytes)}</span>
                  {entry.auto && <span className="lab-recent-auto">AUTO</span>}
                </button>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}
