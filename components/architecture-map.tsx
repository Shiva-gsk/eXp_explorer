'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { ArrowRight, ExternalLink, Network, X } from 'lucide-react'

type ArchNodeId =
  | 'client'
  | 'xps_connection'
  | 'xps_session'
  | 'xps_http'
  | 'xps_file'
  | 'xps_upstream'
  | 'xps_listener'
  | 'xps_core'
  | 'xps_loop'
  | 'xps_config'
  | 'config_file'
  | 'hard_disk'
  | 'upstream_server'

type ArchNodeKind = 'module' | 'loop' | 'external'
type ArchEdgeKind = 'wire' | 'pipe'

interface ArchStageRef {
  id: number
  label: string
}

interface ArchNode {
  id: ArchNodeId
  label: string
  shape: 'rect' | 'circle'
  /** Rect: top-left corner. Circle: center. */
  x: number
  y: number
  w?: number
  h?: number
  r?: number
  /** Label lines for circle nodes. */
  lines?: string[]
  sublabel?: string
  kind: ArchNodeKind
  tag: string
  tagline: string
  description: string
  facts: string[]
  stages: ArchStageRef[]
}

interface ArchEdge {
  id: string
  from: ArchNodeId
  to: ArchNodeId
  kind: ArchEdgeKind
  paths: string[]
  /** Per path: forward arrow at the path end, reverse arrow at the path start. */
  arrows?: Array<'forward' | 'reverse' | undefined>
  relation: string
  label?: { x: number; y: number; rotate: number }
}

const NODES: ArchNode[] = [
  {
    id: 'client',
    label: 'client',
    lines: ['client'],
    shape: 'circle',
    x: 64,
    y: 414,
    r: 46,
    kind: 'external',
    tag: 'EXTERNAL · CLIENT',
    tagline: 'A browser, curl, or any TCP client.',
    description:
      'The client opens a TCP connection to one of the configured listener ports and sends an HTTP request. It never talks to a session directly — bytes arrive and leave through an xps_connection.',
    facts: [
      'Connects to a listener bound from xps_config.json.',
      'Sends raw HTTP request bytes over a TCP socket.',
      'Reads the serialized response streamed back by the server.',
    ],
    stages: [
      { id: 1, label: 'TCP Server' },
      { id: 6, label: 'Listener & Connection' },
    ],
  },
  {
    id: 'xps_core',
    label: 'xps_core',
    sublabel: 'instance container',
    shape: 'rect',
    x: 430,
    y: 58,
    w: 166,
    h: 68,
    kind: 'module',
    tag: 'CORE MODULE',
    tagline: 'The eXpServer instance that owns every other module.',
    description:
      'xps_core is the container to which instances of all other modules are attached. Each accepted client gets an xps_session on the same core, while the listener, event loop, config, and pipe list live for the lifetime of the process.',
    facts: [
      'Holds the listener, event loop, parsed config, and active sessions.',
      'Keeps the list of xps_pipe instances driven on every loop iteration.',
      'One core represents one single-threaded eXpServer process.',
    ],
    stages: [{ id: 7, label: 'Core & Loop' }],
  },
  {
    id: 'xps_loop',
    label: 'xps_loop',
    sublabel: 'epoll event loop',
    shape: 'rect',
    x: 428,
    y: 184,
    w: 170,
    h: 74,
    kind: 'loop',
    tag: 'EVENT LOOP',
    tagline: 'Single-threaded epoll loop that drives sockets and pipes.',
    description:
      'xps_loop watches listening sockets, client connections, and upstream connections with Linux epoll. Each iteration dispatches callbacks for ready file descriptors, then calls handle_pipes() so buffered bytes move between sources and sinks.',
    facts: [
      'A read event on a listening socket triggers listener_connection_handler().',
      'Non-blocking sockets plus epoll keep one slow client from stalling others.',
      'handle_pipes() enforces buffer thresholds, backpressure, and pipe teardown.',
    ],
    stages: [
      { id: 7, label: 'Core & Loop' },
      { id: 9, label: 'epoll Edge-Triggered' },
    ],
  },
  {
    id: 'xps_config',
    label: 'xps_config',
    sublabel: 'Parson JSON config',
    shape: 'rect',
    x: 676,
    y: 104,
    w: 166,
    h: 68,
    kind: 'module',
    tag: 'CONFIG MODULE',
    tagline: 'Reads and parses xps_config.json with Parson.',
    description:
      'At startup xps_config parses the JSON file passed on the command line into server, listener, hostname, and route structs stored on the core. At request time the session looks up which listener, Host header, and longest req_path prefix match.',
    facts: [
      'Every unique { host, port } listener is bound once and attached to a core.',
      'Routes dispatch file_serve, redirect, or reverse_proxy actions.',
      'Also carries IP lists, redirects, upstream lists, and gzip settings.',
    ],
    stages: [
      { id: 16, label: 'Config Module' },
      { id: 18, label: 'IP Access' },
    ],
  },
  {
    id: 'xps_listener',
    label: 'xps_listener',
    sublabel: 'accepts TCP clients',
    shape: 'rect',
    x: 246,
    y: 204,
    w: 166,
    h: 68,
    kind: 'module',
    tag: 'CORE MODULE',
    tagline: 'Owns the TCP listening socket for a configured port.',
    description:
      'xps_listener creates a TCP listening socket and attaches it to the event loop for read events. When a client connects, listener_connection_handler() accepts the socket and creates an xps_connection plus an xps_session for that client.',
    facts: [
      'One listener per bound { host, port } pair from the config.',
      'Connection events create both the connection and its session.',
      'The listener stays ready for the next incoming client.',
    ],
    stages: [{ id: 6, label: 'Listener & Connection' }],
  },
  {
    id: 'xps_connection',
    label: 'xps_connection',
    sublabel: 'socket source + sink',
    shape: 'rect',
    x: 170,
    y: 380,
    w: 158,
    h: 68,
    kind: 'module',
    tag: 'CORE MODULE',
    tagline: 'TCP socket endpoint for clients and upstream servers.',
    description:
      'xps_connection wraps a connected socket and its send() / recv() handling. A client connection exposes a source and sink that are piped to xps_session. xps_upstream creates another connection instance for its backend socket.',
    facts: [
      'Source: bytes read from the socket and written into a pipe.',
      'Sink: bytes read from a pipe and sent to the socket.',
      'Uses non-blocking I/O so the event loop never waits on a read or write.',
    ],
    stages: [
      { id: 6, label: 'Listener & Connection' },
      { id: 8, label: 'Non-blocking Sockets' },
    ],
  },
  {
    id: 'xps_session',
    label: 'xps_session',
    sublabel: 'request orchestrator',
    shape: 'rect',
    x: 430,
    y: 380,
    w: 166,
    h: 68,
    kind: 'module',
    tag: 'CORE MODULE',
    tagline: 'Per-client orchestrator that turns bytes into responses.',
    description:
      'An xps_session is created with each accepted client connection. It parses the request with xps_http, asks xps_config which route wins, applies IP and gzip policies, then attaches an xps_file or xps_upstream instance through xps_pipe so the response streams back to the client.',
    facts: [
      'One session per client, plus connected file or upstream sources.',
      'Coordinates request parsing, config lookup, policy checks, and headers.',
      'Closes cleanly when its pipes drain or a peer fails.',
    ],
    stages: [{ id: 13, label: 'Session' }],
  },
  {
    id: 'xps_http',
    label: 'xps_http',
    sublabel: 'parse + serialize',
    shape: 'rect',
    x: 430,
    y: 526,
    w: 166,
    h: 68,
    kind: 'module',
    tag: 'CORE MODULE',
    tagline: 'Request parsing and response serialization.',
    description:
      'xps_http defines xps_http_req and xps_http_res. xps_http_req turns client bytes into method, path, headers, and body. xps_http_res starts from a status code, adds default headers, and serializes the response into one buffer for the connection sink.',
    facts: [
      'Request parser turns raw client bytes into a structured HTTP request.',
      'Response builder adds default headers and Content-Length rules.',
      'Gzip responses omit Content-Length and add Content-Encoding: gzip.',
    ],
    stages: [{ id: 15, label: 'HTTP Response' }],
  },
  {
    id: 'xps_file',
    label: 'xps_file',
    sublabel: 'open + MIME + source',
    shape: 'rect',
    x: 676,
    y: 292,
    w: 166,
    h: 68,
    kind: 'module',
    tag: 'CORE MODULE',
    tagline: 'Opens a file on disk and exposes a pipe source.',
    description:
      'xps_file resolves a requested path, opens the file, computes its size and MIME type, and attaches a source that writes bytes into a pipe leading back to xps_session. When a directory has no index file, the directory module can generate an HTML listing instead.',
    facts: [
      'Path and permission checks happen before the file is opened.',
      'Serves index files, static assets, and generated directory listings.',
      'Backpressure pauses file reads when the pipe buffer is full.',
    ],
    stages: [
      { id: 12, label: 'File' },
      { id: 17, label: 'Directory Browsing' },
      { id: 19, label: 'Gzip' },
    ],
  },
  {
    id: 'xps_upstream',
    label: 'xps_upstream',
    sublabel: 'backend connection',
    shape: 'rect',
    x: 676,
    y: 444,
    w: 166,
    h: 68,
    kind: 'module',
    tag: 'CORE MODULE',
    tagline: 'Reverse proxy to an upstream server.',
    description:
      'xps_upstream takes a hostname and port, opens a TCP connection to the backend, and returns an xps_connection. Pipes attach that connection to the session so request bytes flow out and response bytes flow back. Round-robin or IP-hash chooses the upstream.',
    facts: [
      'Round-robin or ip_hash selects the backend from config.',
      'Uses paired pipes for request and response directions.',
      'An unreachable upstream produces 502 Bad Gateway.',
    ],
    stages: [
      { id: 11, label: 'Upstream Port' },
      { id: 20, label: 'Load Balancing' },
    ],
  },
  {
    id: 'config_file',
    label: 'config_file',
    lines: ['config', 'file'],
    shape: 'circle',
    x: 1028,
    y: 138,
    r: 54,
    kind: 'external',
    tag: 'EXTERNAL · CONFIG FILE',
    tagline: 'xps_config.json on disk.',
    description:
      'The JSON configuration file path is passed to eXpServer as a command-line argument. xps_config reads it once at startup and Parson parses it into the runtime structures that describe every listener and route.',
    facts: [
      'Declares server blocks, listeners, hostnames, and routes.',
      'Routes can set IP lists, redirects, upstreams, and gzip options.',
      'Edit it live in the Config Lab on Stages 16–20.',
    ],
    stages: [{ id: 16, label: 'Config Module' }],
  },
  {
    id: 'hard_disk',
    label: 'hard_disk',
    lines: ['hard', 'disk'],
    shape: 'circle',
    x: 1028,
    y: 326,
    r: 54,
    kind: 'external',
    tag: 'EXTERNAL · HARD DISK',
    tagline: 'The files served by xps_file.',
    description:
      'Static files live on disk under the route dir_path. xps_file opens them, stats their size, and MIME types are derived from the extension. Directory entries are walked with opendir() / readdir() / stat() when browsing is enabled.',
    facts: [
      'Static files, index files, and directory listings come from here.',
      'MIME type drives Content-Type and gzip eligibility.',
      'Files stream through xps_file into an xps_pipe toward the session.',
    ],
    stages: [
      { id: 12, label: 'File' },
      { id: 17, label: 'Directory Browsing' },
    ],
  },
  {
    id: 'upstream_server',
    label: 'upstream_server',
    lines: ['upstream', 'server'],
    shape: 'circle',
    x: 1028,
    y: 478,
    r: 54,
    kind: 'external',
    tag: 'EXTERNAL · UPSTREAM SERVER',
    tagline: 'Backend HTTP servers reached by reverse proxy.',
    description:
      'An upstream server is any TCP service listed in a reverse_proxy route, such as localhost:3000–3002 in Stage 20. xps_upstream connects to it, sends the request through a pipe, and streams the backend response back through the session.',
    facts: [
      'Configured as host:port entries on a reverse_proxy route.',
      'Can be balanced with round_robin or pinned with ip_hash.',
      'A down or unreachable backend results in 502 Bad Gateway.',
    ],
    stages: [
      { id: 11, label: 'Upstream Port' },
      { id: 20, label: 'Load Balancing' },
    ],
  },
]

const EDGES: ArchEdge[] = [
  {
    id: 'client-connection',
    from: 'client',
    to: 'xps_connection',
    kind: 'wire',
    paths: ['M 110 414 L 170 414'],
    relation: 'TCP socket connection',
  },
  {
    id: 'connection-session',
    from: 'xps_connection',
    to: 'xps_session',
    kind: 'pipe',
    paths: ['M 328 398 L 430 398', 'M 328 414 L 430 414', 'M 328 430 L 430 430'],
    arrows: ['forward', 'reverse', 'forward'],
    relation: 'linked by xps_pipe for bytes in both directions',
    label: { x: 379, y: 443, rotate: 0 },
  },
  {
    id: 'session-http',
    from: 'xps_session',
    to: 'xps_http',
    kind: 'wire',
    paths: ['M 513 448 L 513 526'],
    relation: 'parses requests and serializes responses',
  },
  {
    id: 'session-file',
    from: 'xps_session',
    to: 'xps_file',
    kind: 'pipe',
    paths: ['M 596 388 L 676 312', 'M 596 400 L 676 324'],
    arrows: ['reverse', 'reverse'],
    relation: 'linked by xps_pipe for file bytes',
    label: { x: 624, y: 343, rotate: -43.5 },
  },
  {
    id: 'session-upstream',
    from: 'xps_session',
    to: 'xps_upstream',
    kind: 'pipe',
    paths: ['M 596 426 L 676 462', 'M 596 438 L 676 474'],
    arrows: ['forward', 'reverse'],
    relation: 'linked by xps_pipe for request and response bytes',
    label: { x: 629, y: 466, rotate: 24.2 },
  },
  {
    id: 'file-disk',
    from: 'xps_file',
    to: 'hard_disk',
    kind: 'wire',
    paths: ['M 842 326 L 974 326'],
    relation: 'opens files on disk',
  },
  {
    id: 'upstream-server',
    from: 'xps_upstream',
    to: 'upstream_server',
    kind: 'wire',
    paths: ['M 842 478 L 974 478'],
    relation: 'TCP connect to backend',
  },
  {
    id: 'core-listener',
    from: 'xps_core',
    to: 'xps_listener',
    kind: 'wire',
    paths: ['M 360 204 L 430 110'],
    relation: 'owns instance',
  },
  {
    id: 'core-loop',
    from: 'xps_core',
    to: 'xps_loop',
    kind: 'wire',
    paths: ['M 513 126 L 513 184'],
    relation: 'owns instance',
  },
  {
    id: 'core-config',
    from: 'xps_core',
    to: 'xps_config',
    kind: 'wire',
    paths: ['M 596 92 L 676 138'],
    relation: 'owns instance',
  },
  {
    id: 'config-file',
    from: 'xps_config',
    to: 'config_file',
    kind: 'wire',
    paths: ['M 842 138 L 974 138'],
    relation: 'loaded by Parson at startup',
  },
]

const NODE_BY_ID = Object.fromEntries(NODES.map((node) => [node.id, node])) as Record<ArchNodeId, ArchNode>

function connectionsFor(id: ArchNodeId): { edge: ArchEdge; other: ArchNode }[] {
  return EDGES.filter((edge) => edge.from === id || edge.to === id).map((edge) => ({
    edge,
    other: NODE_BY_ID[edge.from === id ? edge.to : edge.from],
  }))
}

function hasSublabel(node: ArchNode): boolean {
  return Boolean(node.sublabel)
}

interface ArchitectureMapProps {
  onClose: () => void
  onSelectStage: (stageId: number) => void
}

export function ArchitectureMap({ onClose, onSelectStage }: ArchitectureMapProps) {
  const [selectedId, setSelectedId] = useState<ArchNodeId | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)

  const handleClose = useCallback(() => onClose(), [onClose])

  useEffect(() => {
    const dialog = dialogRef.current
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog?.querySelector<HTMLElement>('.arch-close')?.focus()

    const focusable = () =>
      dialog
        ? Array.from(
            dialog.querySelectorAll<HTMLElement>(
              'a[href], button:not([disabled]), [tabindex="0"]',
            ),
          ).filter((element) => element.getClientRects().length > 0)
        : []

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        handleClose()
        return
      }
      if (event.key !== 'Tab' || !dialog) return
      const items = focusable()
      if (items.length === 0) {
        event.preventDefault()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (!dialog.contains(active)) {
        event.preventDefault()
        first.focus()
      } else if (event.shiftKey && (active === first || active === dialog)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
      if (previousFocus && document.contains(previousFocus)) previousFocus.focus()
    }
  }, [handleClose])

  const selectedNode = selectedId ? NODE_BY_ID[selectedId] : null

  const { adjacentIds, selectedConnections } = useMemo(() => {
    if (!selectedId) return { adjacentIds: new Set<ArchNodeId>(), selectedConnections: [] }
    const connections = connectionsFor(selectedId)
    const adjacent = new Set<ArchNodeId>([selectedId, ...connections.map((item) => item.other.id)])
    return { adjacentIds: adjacent, selectedConnections: connections }
  }, [selectedId])

  const toggleNode = useCallback((id: ArchNodeId) => {
    setSelectedId((current) => (current === id ? null : id))
  }, [])

  const handleNodeKeyDown = useCallback(
    (event: ReactKeyboardEvent<SVGGElement>, id: ArchNodeId) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        toggleNode(id)
      }
    },
    [toggleNode],
  )

  const nodeClassName = (node: ArchNode): string => {
    const classes = ['arch-node', `kind-${node.kind}`]
    if (selectedId) {
      if (node.id === selectedId) classes.push('is-selected')
      else if (adjacentIds.has(node.id)) classes.push('is-neighbor')
      else classes.push('is-dim')
    }
    return classes.join(' ')
  }

  const edgeClassName = (edge: ArchEdge): string => {
    if (!selectedId) return ''
    return edge.from === selectedId || edge.to === selectedId ? 'is-active' : 'is-dim'
  }

  return (
    <div
      className="arch-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleClose()
      }}
    >
      <div
        className="arch-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="architecture-title"
        ref={dialogRef}
        tabIndex={-1}
      >
        <header className="arch-head">
          <div className="arch-title-wrap">
            <span className="arch-mark" aria-hidden="true">
              <Network size={19} />
            </span>
            <div>
              <span className="eyebrow">SYSTEM MAP · GUIDES / RESOURCES / ARCHITECTURE</span>
              <h2 id="architecture-title">eXpServer architecture</h2>
              <p>
                One single-threaded process, a handful of focused modules, and flow-controlled pipes between
                them. Click any node to inspect its role and jump to the matching stage.
              </p>
            </div>
          </div>
          <div className="arch-head-actions">
            <a
              className="arch-doc-link"
              href="https://expserver.github.io/guides/resources/architecture.html"
              target="_blank"
              rel="noreferrer"
            >
              Architecture guide <ExternalLink size={12} />
            </a>
            <button
              type="button"
              className="icon-button arch-close"
              onClick={handleClose}
              aria-label="Close architecture map"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        <div className="arch-body">
          <div className="arch-layout">
            <section className="arch-diagram-card" aria-label="eXpServer module architecture diagram">
              <div className="arch-card-topline">
                <span>
                  <i className="arch-live-dot" aria-hidden="true" /> MODULE MAP
                </span>
                <span className="arch-card-tip">Click a module or resource to inspect it</span>
              </div>

              <div className="arch-svg-scroll">
                <svg
                  className="arch-svg"
                  viewBox="0 0 1120 640"
                  role="img"
                  aria-label="eXpServer architecture: client connects to xps_connection, which links through xps_pipe to xps_session; xps_session links to xps_http, xps_file, and xps_upstream; xps_core owns xps_listener, xps_loop, and xps_config; external files config file, hard disk, and upstream server sit outside the eXpServer boundary."
                >
                  <defs>
                    <marker
                      id="arch-pipe-arrow"
                      viewBox="0 0 10 10"
                      markerUnits="userSpaceOnUse"
                      markerWidth="9"
                      markerHeight="9"
                      refX="8.2"
                      refY="5"
                      orient="auto-start-reverse"
                    >
                      <path className="arch-pipe-arrow" d="M 1.4 1.7 L 8.4 5 L 1.4 8.3 Z" />
                    </marker>
                  </defs>

                  {/* eXpServer process boundary */}
                  <rect className="arch-boundary" x="140" y="32" width="770" height="576" rx="18" />
                  <rect className="arch-boundary-tab" x="140" y="32" width="116" height="28" rx="8" />
                  <text className="arch-boundary-text" x="198" y="47" textAnchor="middle" dominantBaseline="central">
                    expserver
                  </text>

                  <text className="arch-external-heading" x="1028" y="47" textAnchor="middle">
                    EXTERNAL RESOURCES
                  </text>

                  {/* Module links (neutral) and xps_pipe links (green) */}
                  {EDGES.map((edge) => (
                    <g key={edge.id} className={`arch-edge-group ${edgeClassName(edge)}`}>
                      {edge.paths.map((d, index) => {
                        const arrow = edge.arrows?.[index]
                        return (
                          <path
                            key={`${edge.id}-${index}`}
                            d={d}
                            className={`arch-edge-${edge.kind}`}
                            markerStart={arrow === 'reverse' ? 'url(#arch-pipe-arrow)' : undefined}
                            markerEnd={arrow === 'forward' ? 'url(#arch-pipe-arrow)' : undefined}
                          />
                        )
                      })}
                    </g>
                  ))}

                  {/* Pipe labels sit in the gaps between modules so they never cover a box */}
                  {EDGES.filter((edge) => edge.label).map((edge) => {
                    const label = edge.label!
                    return (
                      <g
                        key={`${edge.id}-label`}
                        className={`arch-pipe-label ${edgeClassName(edge)}`}
                        transform={`translate(${label.x} ${label.y}) rotate(${label.rotate})`}
                      >
                        <rect x="-28" y="-9" width="56" height="18" rx="9" />
                        <text x="0" y="0.5" textAnchor="middle" dominantBaseline="central">
                          xps_pipe
                        </text>
                      </g>
                    )
                  })}

                  {/* Module and resource nodes */}
                  {NODES.map((node) => (
                    <g
                      key={node.id}
                      className={nodeClassName(node)}
                      role="button"
                      tabIndex={0}
                      aria-label={`Inspect ${node.label}`}
                      aria-pressed={selectedId === node.id}
                      onClick={() => toggleNode(node.id)}
                      onKeyDown={(event) => handleNodeKeyDown(event, node.id)}
                    >
                      {node.shape === 'rect' ? (
                        <>
                          <rect
                            className="arch-node-box"
                            x={node.x}
                            y={node.y}
                            width={node.w}
                            height={node.h}
                            rx={node.kind === 'loop' ? (node.h ?? 0) / 2 : 11}
                          />
                          <text
                            className="arch-node-label"
                            x={node.x + (node.w ?? 0) / 2}
                            y={node.y + (node.h ?? 0) / 2 - (hasSublabel(node) ? 8 : 0)}
                            textAnchor="middle"
                            dominantBaseline="central"
                          >
                            {node.label}
                          </text>
                          {node.sublabel && (
                            <text
                              className="arch-node-sub"
                              x={node.x + (node.w ?? 0) / 2}
                              y={node.y + (node.h ?? 0) / 2 + 11}
                              textAnchor="middle"
                              dominantBaseline="central"
                            >
                              {node.sublabel}
                            </text>
                          )}
                        </>
                      ) : (
                        <>
                          <circle className="arch-node-circle" cx={node.x} cy={node.y} r={node.r} />
                          {(node.lines ?? [node.label]).map((line, index, lines) => (
                            <text
                              key={`${node.id}-${line}-${index}`}
                              className="arch-node-label arch-node-label-circle"
                              x={node.x}
                              y={node.y + (lines.length > 1 ? (index === 0 ? -8 : 8) : 0)}
                              textAnchor="middle"
                              dominantBaseline="central"
                            >
                              {line}
                            </text>
                          ))}
                        </>
                      )}
                    </g>
                  ))}
                </svg>
              </div>

              <p className="arch-scroll-hint">Swipe sideways to pan the full map.</p>

              <div className="arch-legend" aria-label="Diagram legend">
                <span>
                  <i className="arch-swatch module" aria-hidden="true" /> module
                </span>
                <span>
                  <i className="arch-swatch loop" aria-hidden="true" /> event loop
                </span>
                <span>
                  <i className="arch-swatch external" aria-hidden="true" /> external resource
                </span>
                <span>
                  <i className="arch-swatch wire" aria-hidden="true" /> module / resource link
                </span>
                <span>
                  <i className="arch-swatch pipe" aria-hidden="true" /> xps_pipe · flow-controlled bytes, arrow
                  shows flow direction
                </span>
              </div>
            </section>

            <aside className="arch-side" aria-live="polite">
              {selectedNode ? (
                <div className="arch-side-card">
                  <div className="arch-side-top">
                    <span className={`arch-kind-pill kind-${selectedNode.kind}`}>{selectedNode.tag}</span>
                    <button
                      type="button"
                      className="arch-clear-button"
                      onClick={() => setSelectedId(null)}
                    >
                      Show overview
                    </button>
                  </div>
                  <h3 className="arch-side-title">{selectedNode.label}</h3>
                  <p className="arch-side-tagline">{selectedNode.tagline}</p>
                  <p className="arch-side-desc">{selectedNode.description}</p>

                  <div className="arch-side-section">
                    <span className="arch-side-label">HOW IT WORKS</span>
                    <ul className="arch-fact-list">
                      {selectedNode.facts.map((fact) => (
                        <li key={fact}>{fact}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="arch-side-section">
                    <span className="arch-side-label">CONNECTED TO</span>
                    <div className="arch-connection-list">
                      {selectedConnections.map(({ edge, other }) => (
                        <button
                          key={edge.id}
                          type="button"
                          className="arch-connection-row"
                          onClick={() => setSelectedId(other.id)}
                          title={`Inspect ${other.label}`}
                        >
                          <code>{other.label}</code>
                          <span>{edge.relation}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="arch-side-section">
                    <span className="arch-side-label">EXPLORE IN STAGES</span>
                    <div className="arch-stage-links">
                      {selectedNode.stages.map((stageRef) => (
                        <button
                          key={stageRef.id}
                          type="button"
                          className="arch-stage-link"
                          onClick={() => onSelectStage(stageRef.id)}
                        >
                          Stage {stageRef.id} · {stageRef.label}
                          <ArrowRight size={12} />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="arch-side-card">
                  <span className="arch-side-label">AT A GLANCE</span>
                  <h3 className="arch-side-title">Single thread. Event-driven. Pipe-connected.</h3>
                  <p className="arch-side-desc">
                    eXpServer follows the same shape as Nginx: one OS thread watches many sockets with Linux
                    epoll, so a slow client never freezes the server. <code>xps_core</code> holds every module
                    instance, and data moves between them through <code>xps_pipe</code> links.
                  </p>

                  <ol className="arch-flow-list">
                    <li>
                      <span className="arch-flow-number">1</span>
                      <div>
                        <strong>Accept</strong>
                        <p>
                          <code>xps_listener</code> gets a read event from <code>xps_loop</code>, accepts the
                          client, and creates <code>xps_connection</code> + <code>xps_session</code>.
                        </p>
                      </div>
                    </li>
                    <li>
                      <span className="arch-flow-number">2</span>
                      <div>
                        <strong>Parse &amp; route</strong>
                        <p>
                          The session reads request bytes through <code>xps_pipe</code>, parses them with{' '}
                          <code>xps_http</code>, and looks up the route from <code>xps_config</code>.
                        </p>
                      </div>
                    </li>
                    <li>
                      <span className="arch-flow-number">3</span>
                      <div>
                        <strong>Attach a source</strong>
                        <p>
                          <code>file_serve</code> attaches <code>xps_file</code>;{' '}
                          <code>reverse_proxy</code> attaches <code>xps_upstream</code> and its backend connection.
                        </p>
                      </div>
                    </li>
                    <li>
                      <span className="arch-flow-number">4</span>
                      <div>
                        <strong>Stream with flow control</strong>
                        <p>
                          <code>xps_loop</code> calls <code>handle_pipes()</code> each iteration. If a pipe
                          buffer crosses its threshold, the source pauses — backpressure instead of a memory
                          spike.
                        </p>
                      </div>
                    </li>
                  </ol>

                  <div className="arch-pipe-note">
                    <span className="arch-pipe-note-mark" aria-hidden="true" />
                    <div>
                      <strong>xps_pipe is unidirectional</strong>
                      <p>
                        Every pipe has one source and one sink. Paired pipes carry requests and responses in
                        opposite directions; the green links and arrows in the map show those byte paths.
                      </p>
                      <button
                        type="button"
                        className="arch-pipe-stage-link"
                        onClick={() => onSelectStage(10)}
                      >
                        Stage 10 · Pipe module <ArrowRight size={12} />
                      </button>
                    </div>
                  </div>

                  <p className="arch-side-hint">
                    Select a module or external resource in the map to inspect its role, see what it connects
                    to, and open the stage that builds it.
                  </p>
                </div>
              )}
            </aside>
          </div>
        </div>
      </div>
    </div>
  )
}
