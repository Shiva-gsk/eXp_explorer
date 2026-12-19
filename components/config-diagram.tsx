'use client'

import { useId, useMemo, useState } from 'react'
import { ArrowRight, Network, Send, X } from 'lucide-react'
import {
  buildConfigDiagramLayout,
  reasonPhrase,
  routeSummary,
  type ConfigDiagramLayout,
  type ConfigDiagramNode,
  type XpsResolvedResponse,
  type XpsRouteType,
  type XpsRuntime,
  type XpsRuntimeRoute,
  type XpsRuntimeServer,
} from '@/lib/config'

export interface ConfigDiagramActivity {
  target: {
    port: number
    host: string
    path: string
    clientIp: string
    acceptGzip: boolean
  }
  response: XpsResolvedResponse
  auto: boolean
}

interface ConfigDiagramProps {
  runtime: XpsRuntime
  activity: ConfigDiagramActivity | null
  onLoadRoute: (server: XpsRuntimeServer, route: XpsRuntimeRoute) => void
  onSendRoute: (server: XpsRuntimeServer, route: XpsRuntimeRoute) => void
  onUseEndpoint: (port: number, host: string) => void
}

type DiagramState = 'active' | 'good' | 'warn' | 'bad' | 'blocked'
type EdgeTone = 'idle' | 'active' | 'good' | 'warn' | 'bad'
type Accent = 'blue' | 'file' | 'redirect' | 'proxy'

const EDGE_TONES: readonly EdgeTone[] = ['idle', 'active', 'good', 'warn', 'bad']

function sampleHost(hostnames: string[]): string {
  if (hostnames.length === 0) return ''
  const first = hostnames[0].trim()
  if (!first) return ''
  return first.startsWith('*.') ? `app${first.slice(1)}` : first
}

function statusTone(status: number): 'good' | 'warn' | 'bad' {
  if (status >= 200 && status < 300) return 'good'
  if (status >= 300 && status < 400) return 'warn'
  return 'bad'
}

function routeClass(type: XpsRouteType): 'file' | 'redirect' | 'proxy' {
  if (type === 'file_serve') return 'file'
  if (type === 'redirect') return 'redirect'
  return 'proxy'
}

function routeShortLabel(type: XpsRouteType): string {
  if (type === 'file_serve') return 'FILE'
  if (type === 'redirect') return 'REDIR'
  return 'PROXY'
}

function nodeAccent(node: ConfigDiagramNode): Accent {
  if (node.kind === 'listener' || node.kind === 'server') return 'blue'
  return routeClass(node.route?.type ?? 'file_serve')
}

function routeDetail(route: XpsRuntimeRoute): string {
  const flags: string[] = []
  if (route.ip_whitelist.length > 0) flags.push(`allow ${route.ip_whitelist.length}`)
  if (route.ip_blacklist.length > 0) flags.push(`deny ${route.ip_blacklist.length}`)
  if (route.type === 'file_serve') {
    const parts = [route.dir_path ?? route.dir_canonical ?? '.']
    if (route.gzip_enable) parts.push(`gzip ${route.gzip_level}`)
    return [...parts, ...flags].join(' · ')
  }
  if (route.type === 'redirect') {
    return [`${route.http_status_code}`, route.redirect_url ?? '/', ...flags].join(' · ')
  }
  const mode = route.load_balancing === 'ip_hash' ? 'ip_hash' : 'round_robin'
  return [
    `${route.upstreams.length} upstream${route.upstreams.length === 1 ? '' : 's'}`,
    mode,
    ...flags,
  ].join(' · ')
}

function nodeTitle(node: ConfigDiagramNode): string {
  if (node.kind === 'listener' && node.listener) {
    return `Listener ${node.listener.host}:${node.listener.port} · server[${node.serverIndex}]`
  }
  if (node.kind === 'server') {
    const hosts = node.server.hostnames.length
      ? node.server.hostnames.join(', ')
      : 'any Host header'
    return `server[${node.serverIndex}] · ${hosts} · ${node.server.routes.length} route${node.server.routes.length === 1 ? '' : 's'}`
  }
  const route = node.route
  if (!route) return 'Runtime node'
  if (node.kind === 'route') {
    return `${route.type} ${route.req_path} · ${routeDetail(route)}`
  }
  if (route.type === 'file_serve') {
    return `file_serve ${route.req_path} → ${route.dir_path ?? '.'} · index [${route.index.join(', ')}]`
  }
  if (route.type === 'redirect') {
    return `redirect ${route.req_path} → ${route.http_status_code} ${route.redirect_url ?? '/'}`
  }
  if (node.upstream) {
    return `upstream ${(node.upstreamIndex ?? 0) + 1}/${route.upstreams.length} → ${node.upstream.target} · ${route.load_balancing} via ${route.req_path}`
  }
  return `reverse_proxy ${route.req_path} has no usable upstreams → 502`
}

function nodeAriaLabel(node: ConfigDiagramNode): string {
  if (node.kind === 'listener' && node.listener) {
    return `Inspect listener port ${node.listener.port} on server ${node.serverIndex}`
  }
  if (node.kind === 'server') return `Inspect server ${node.serverIndex}`
  const route = node.route
  if (!route) return 'Inspect runtime node'
  if (node.kind === 'route') {
    return `Inspect route ${route.req_path} (${route.type})`
  }
  if (route.type === 'reverse_proxy') {
    return node.upstream
      ? `Inspect upstream ${node.upstream.target} for route ${route.req_path}`
      : `Inspect missing upstream for route ${route.req_path}`
  }
  return `Inspect ${route.type} destination for route ${route.req_path}`
}

function renderNodeBody(node: ConfigDiagramNode) {
  if (node.kind === 'listener' && node.listener) {
    return (
      <>
        <span className="cfgd-node-top">
          <span className="cfgd-tag">PORT</span>
          <strong className="cfgd-node-main">:{node.listener.port}</strong>
        </span>
        <span className="cfgd-node-sub">{node.listener.host}</span>
      </>
    )
  }
  if (node.kind === 'server') {
    return (
      <>
        <span className="cfgd-node-top">
          <span className="cfgd-tag">SERVER</span>
          <strong className="cfgd-node-main">server[{node.serverIndex}]</strong>
        </span>
        <span className="cfgd-node-sub">
          {node.server.hostnames.length > 0
            ? node.server.hostnames.join(', ')
            : 'any Host header'}
        </span>
      </>
    )
  }
  const route = node.route
  if (!route) return null
  if (node.kind === 'route') {
    return (
      <>
        <span className="cfgd-node-top">
          <span className={`cfgd-badge kind-${routeClass(route.type)}`}>
            {routeShortLabel(route.type)}
          </span>
          <strong className="cfgd-node-main">{route.req_path}</strong>
        </span>
        <span className="cfgd-node-sub">{routeDetail(route)}</span>
      </>
    )
  }
  if (route.type === 'file_serve') {
    return (
      <>
        <span className="cfgd-node-top">
          <span className="cfgd-badge kind-file">DIR</span>
          <strong className="cfgd-node-main">{route.dir_path ?? '.'}</strong>
        </span>
        <span className="cfgd-node-sub">
          index: {route.index.join(', ')}
          {route.gzip_enable ? ` · gzip ${route.gzip_level}` : ''}
        </span>
      </>
    )
  }
  if (route.type === 'redirect') {
    return (
      <>
        <span className="cfgd-node-top">
          <span className="cfgd-badge kind-redirect">HTTP {route.http_status_code}</span>
          <strong className="cfgd-node-main">{route.redirect_url ?? '/'}</strong>
        </span>
        <span className="cfgd-node-sub">Location header · via {route.req_path}</span>
      </>
    )
  }
  if (node.upstream) {
    return (
      <>
        <span className="cfgd-node-top">
          <span className="cfgd-badge kind-proxy">
            UPSTREAM {(node.upstreamIndex ?? 0) + 1}
          </span>
          <strong className="cfgd-node-main">{node.upstream.target}</strong>
        </span>
        <span className="cfgd-node-sub">
          {route.load_balancing === 'ip_hash' ? 'ip_hash' : 'round_robin'} · slot{' '}
          {(node.upstreamIndex ?? 0) + 1}/{route.upstreams.length}
        </span>
      </>
    )
  }
  return (
    <>
      <span className="cfgd-node-top">
        <span className="cfgd-badge kind-proxy">NO UPSTREAM</span>
      </span>
      <span className="cfgd-node-sub">reverse_proxy returns 502</span>
    </>
  )
}

function buildEdgePath(from: ConfigDiagramNode, to: ConfigDiagramNode): string {
  const x1 = from.x + from.w
  const y1 = from.y + from.h / 2
  const x2 = to.x
  const y2 = to.y + to.h / 2
  const curve = Math.max(14, (x2 - x1) * 0.52)
  return `M ${x1} ${y1} C ${x1 + curve} ${y1}, ${x2 - curve} ${y2}, ${x2} ${y2}`
}

interface ActivityView {
  statusTone: 'good' | 'warn' | 'bad'
  nodeStates: Map<string, DiagramState>
  edgeStates: Map<string, DiagramState>
  errorNote: string | null
}

function buildActivityView(
  layout: ConfigDiagramLayout,
  runtime: XpsRuntime,
  activity: ConfigDiagramActivity,
): ActivityView {
  const { target, response } = activity
  const tone = statusTone(response.status)
  const nodeStates = new Map<string, DiagramState>()
  const edgeStates = new Map<string, DiagramState>()
  const match = response.matched ?? response.attempted

  const errorNote =
    response.error === 'no_listener'
      ? `no listener on :${target.port}`
      : response.error === 'no_hostname'
        ? 'Host matched no server'
        : response.error === 'no_route'
          ? 'no route prefix matched'
          : response.error === 'forbidden'
            ? 'request rejected'
            : response.error === 'not_found'
              ? 'resource not found'
              : response.error === 'unknown_type'
                ? 'no usable upstream'
                : null

  if (match) {
    const si = match.server.serverIndex
    const routeId = match.route.id
    const routeTone: DiagramState = response.error ? 'bad' : tone

    for (const node of layout.nodes) {
      if (
        node.kind === 'listener' &&
        node.serverIndex === si &&
        node.listener?.port === target.port
      ) {
        nodeStates.set(node.id, 'active')
      } else if (node.kind === 'server' && node.serverIndex === si) {
        nodeStates.set(node.id, 'active')
      } else if (node.kind === 'route' && node.id === routeId) {
        nodeStates.set(node.id, routeTone)
      }
    }

    for (const edge of layout.edges) {
      if (
        edge.kind === 'listener-server' &&
        edge.serverIndex === si &&
        edge.listenerPort === target.port
      ) {
        edgeStates.set(edge.id, 'active')
      } else if (edge.kind === 'server-route' && edge.routeId === routeId) {
        edgeStates.set(edge.id, routeTone)
      }
    }

    // A target is reached only when the route actually returned a response.
    if (response.matched) {
      let targetNodeId: string | null = null
      if (match.route.type === 'reverse_proxy') {
        if (response.upstream) {
          const chosen = response.upstream.index
          const found = layout.nodes.find(
            (node) =>
              node.kind === 'target' &&
              node.route?.id === routeId &&
              node.upstreamIndex === chosen,
          )
          if (found) targetNodeId = found.id
        }
      } else {
        const found = layout.nodes.find(
          (node) =>
            node.kind === 'target' &&
            node.route?.id === routeId &&
            node.upstreamIndex === undefined,
        )
        if (found) targetNodeId = found.id
      }
      if (targetNodeId) {
        nodeStates.set(targetNodeId, tone)
        for (const edge of layout.edges) {
          if (edge.kind === 'route-target' && edge.from === routeId && edge.to === targetNodeId) {
            edgeStates.set(edge.id, tone)
          }
        }
      }
    }
  } else if (response.error === 'no_hostname' || response.error === 'no_route') {
    const candidates = runtime.servers.filter((server) =>
      server.listeners.some((listener) => listener.port === target.port),
    )
    for (const node of layout.nodes) {
      if (node.kind === 'listener' && node.listener?.port === target.port) {
        nodeStates.set(node.id, 'warn')
      }
    }
    for (const server of candidates) {
      nodeStates.set(`server:${server.serverIndex}`, 'blocked')
      for (const edge of layout.edges) {
        if (
          edge.kind === 'listener-server' &&
          edge.serverIndex === server.serverIndex &&
          edge.listenerPort === target.port
        ) {
          edgeStates.set(edge.id, 'warn')
        }
      }
    }
  }

  return { statusTone: tone, nodeStates, edgeStates, errorNote }
}

interface InspectorAction {
  label: string
  primary?: boolean
  run: () => void
}

interface InspectorField {
  label: string
  value: string
}

interface InspectorModel {
  badge: string
  accent: Accent
  title: string
  subtitle: string
  fields: InspectorField[]
  actions: InspectorAction[]
}

function buildInspectorModel(
  node: ConfigDiagramNode,
  runtime: XpsRuntime,
  handlers: {
    loadRoute: ConfigDiagramProps['onLoadRoute']
    sendRoute: ConfigDiagramProps['onSendRoute']
    useEndpoint: ConfigDiagramProps['onUseEndpoint']
  },
): InspectorModel {
  const server = node.server
  const si = node.serverIndex
  const hostLabel =
    server.hostnames.length > 0 ? server.hostnames.join(', ') : 'any Host header'
  const host = sampleHost(server.hostnames)

  if (node.kind === 'listener' && node.listener) {
    const listener = node.listener
    const firstRoute = server.routes[0]
    const actions: InspectorAction[] = [
      {
        label: `Use :${listener.port} in composer`,
        primary: true,
        run: () => handlers.useEndpoint(listener.port, host),
      },
    ]
    if (firstRoute) {
      actions.push({
        label: `Load ${firstRoute.req_path}`,
        run: () => handlers.loadRoute(server, firstRoute),
      })
    }
    return {
      badge: 'LISTENER',
      accent: 'blue',
      title: `:${listener.port}`,
      subtitle: `server[${si}]${server.name ? ` · ${server.name}` : ''}`,
      fields: [
        { label: 'bind host', value: listener.host },
        { label: 'port', value: String(listener.port) },
        { label: 'hostnames', value: hostLabel },
        { label: 'routes', value: String(server.routes.length) },
      ],
      actions,
    }
  }

  if (node.kind === 'server') {
    const firstRoute = server.routes[0]
    const firstListener = server.listeners[0]
    const upstreamSlots = server.routes.reduce(
      (total, route) => total + (route.type === 'reverse_proxy' ? route.upstreams.length : 0),
      0,
    )
    const actions: InspectorAction[] = []
    if (firstRoute) {
      actions.push(
        {
          label: 'Load first route',
          primary: true,
          run: () => handlers.loadRoute(server, firstRoute),
        },
        {
          label: 'Send test request',
          run: () => handlers.sendRoute(server, firstRoute),
        },
      )
    } else if (firstListener) {
      actions.push({
        label: `Use :${firstListener.port} in composer`,
        primary: true,
        run: () => handlers.useEndpoint(firstListener.port, host),
      })
    }
    return {
      badge: 'SERVER',
      accent: 'blue',
      title: `server[${si}]`,
      subtitle: hostLabel,
      fields: [
        { label: 'server name', value: runtime.serverName },
        { label: 'hostnames', value: hostLabel },
        {
          label: 'listeners',
          value:
            server.listeners.length > 0
              ? server.listeners.map((listener) => `${listener.host}:${listener.port}`).join(', ')
              : 'none',
        },
        { label: 'routes', value: String(server.routes.length) },
        { label: 'upstream slots', value: String(upstreamSlots) },
      ],
      actions,
    }
  }

  const route = node.route
  if (!route) {
    return {
      badge: 'NODE',
      accent: 'blue',
      title: 'Runtime node',
      subtitle: `server[${si}]`,
      fields: [],
      actions: [],
    }
  }

  const fields: InspectorField[] = [
    { label: 'server', value: `server[${si}] · ${hostLabel}` },
    { label: 'req_path', value: route.req_path },
  ]
  if (node.kind === 'route') {
    fields.push({ label: 'type', value: route.type })
  }

  if (route.type === 'file_serve') {
    fields.push(
      { label: 'dir_path', value: route.dir_path ?? '.' },
      { label: 'virtual dir', value: route.dir_canonical || '.' },
      { label: 'index files', value: route.index.join(', ') },
      {
        label: 'gzip',
        value: route.gzip_enable
          ? `on · level ${route.gzip_level} · ${
              route.gzip_mime_types.length > 0
                ? `+${route.gzip_mime_types.join(', ')}`
                : 'built-in MIME list'
            }`
          : 'off',
      },
    )
  } else if (route.type === 'redirect') {
    fields.push(
      {
        label: 'http_status_code',
        value: `${route.http_status_code} ${reasonPhrase(route.http_status_code)}`,
      },
      { label: 'redirect_url', value: route.redirect_url ?? '/' },
      { label: 'location header', value: route.redirect_url ?? '/' },
    )
  } else {
    fields.push(
      { label: 'load_balancing', value: route.load_balancing },
      {
        label: 'upstreams',
        value:
          route.upstreams.length > 0
            ? route.upstreams.map((upstream, index) => `[${index}] ${upstream.target}`).join(' · ')
            : 'none',
      },
    )
    if (node.kind === 'target') {
      fields.push({
        label: 'slot',
        value: node.upstream
          ? `#${(node.upstreamIndex ?? 0) + 1} of ${route.upstreams.length}`
          : 'no usable upstream',
      })
    }
  }
  if (route.ip_whitelist.length > 0) {
    fields.push({ label: 'ip_whitelist', value: route.ip_whitelist.join(', ') })
  }
  if (route.ip_blacklist.length > 0) {
    fields.push({ label: 'ip_blacklist', value: route.ip_blacklist.join(', ') })
  }

  const accent = routeClass(route.type)
  const badge =
    node.kind === 'route'
      ? routeShortLabel(route.type)
      : route.type === 'file_serve'
        ? 'DIRECTORY TARGET'
        : route.type === 'redirect'
          ? `REDIRECT TARGET · ${route.http_status_code}`
          : node.upstream
            ? `UPSTREAM ${(node.upstreamIndex ?? 0) + 1}`
            : 'UPSTREAM · NONE'
  const title =
    node.kind === 'route'
      ? route.req_path
      : route.type === 'file_serve'
        ? (route.dir_path ?? '.')
        : route.type === 'redirect'
          ? (route.redirect_url ?? '/')
          : (node.upstream?.target ?? 'no usable upstream')
  const subtitle =
    node.kind === 'route'
      ? `server[${si}] · ${routeSummary(route)}`
      : `via ${route.type} ${route.req_path} on server[${si}]`

  return {
    badge,
    accent,
    title,
    subtitle,
    fields,
    actions: [
      {
        label: 'Load route',
        primary: true,
        run: () => handlers.loadRoute(server, route),
      },
      {
        label: 'Send test request',
        run: () => handlers.sendRoute(server, route),
      },
    ],
  }
}

export function ConfigDiagram({
  runtime,
  activity,
  onLoadRoute,
  onSendRoute,
  onUseEndpoint,
}: ConfigDiagramProps) {
  const rawId = useId()
  const uid = `cfgd-${rawId.replace(/[^a-zA-Z0-9_-]/g, '') || 'map'}`
  const layout = useMemo(() => buildConfigDiagramLayout(runtime), [runtime])
  const nodeById = useMemo(
    () => new Map(layout.nodes.map((node) => [node.id, node])),
    [layout],
  )
  const [inspectedId, setInspectedId] = useState<string | null>(null)
  const inspected = inspectedId ? (nodeById.get(inspectedId) ?? null) : null
  const activityView = useMemo(
    () => (activity ? buildActivityView(layout, runtime, activity) : null),
    [layout, runtime, activity],
  )
  const inspectorModel = inspected
    ? buildInspectorModel(inspected, runtime, {
        loadRoute: onLoadRoute,
        sendRoute: onSendRoute,
        useEndpoint: onUseEndpoint,
      })
    : null

  const activityTitle = activity
    ? `:${activity.target.port} · ${activity.target.host || 'any Host'} · ${activity.target.path} · from ${activity.target.clientIp}${activity.response.gzip ? ' · gzip' : ''}${activity.response.listed ? ' · directory listing' : ''}${activity.response.upstream ? ` · → ${activity.response.upstream.target}` : ''}`
    : ''

  return (
    <section
      className="lab-card cfgd-card"
      aria-label="Runtime topology diagram"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && inspectedId) {
          event.stopPropagation()
          setInspectedId(null)
        }
      }}
    >
      <div className="lab-card-head cfgd-head">
        <div className="cfgd-head-title">
          <Network size={13} aria-hidden="true" />
          <code>runtime topology</code>
          <span className="cfgd-dynamic-tag">DYNAMIC</span>
        </div>
        <div className="cfgd-activity" aria-live="polite">
          {activityView && activity ? (
            <>
              <span className={`cfgd-live-pill tone-${activityView.statusTone}`}>
                {activity.auto ? 'AUTO' : 'TEST'} · {activity.response.status}{' '}
                {activity.response.reason}
              </span>
              <code className="cfgd-live-req" title={activityTitle}>
                :{activity.target.port} {activity.target.path}
              </code>
              {activityView.errorNote && (
                <span className="cfgd-live-note">{activityView.errorNote}</span>
              )}
            </>
          ) : (
            <span className="lab-card-meta">idle · click any node to inspect</span>
          )}
        </div>
      </div>

      <div
        className="cfgd-scroll"
        tabIndex={0}
        role="group"
        aria-label="Runtime topology map scroll area"
      >
        <div
          className="cfgd-canvas"
          style={{ width: layout.width, height: layout.height }}
        >
          {layout.bands.map((band) => (
            <div
              key={`band:${band.serverIndex}`}
              className="cfgd-band"
              style={{
                left: band.x,
                top: band.y,
                width: band.w,
                height: band.h,
              }}
              aria-hidden="true"
            />
          ))}

          <svg
            className="cfgd-edges"
            width={layout.width}
            height={layout.height}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            aria-hidden="true"
            focusable="false"
          >
            <defs>
              {EDGE_TONES.map((tone) => (
                <marker
                  key={tone}
                  id={`${uid}-arrow-${tone}`}
                  viewBox="0 0 8 8"
                  refX="7.4"
                  refY="4"
                  markerWidth="8"
                  markerHeight="8"
                  markerUnits="userSpaceOnUse"
                  orient="auto"
                >
                  <path d="M0 0 L8 4 L0 8 Z" className={`cfgd-arrow arrow-${tone}`} />
                </marker>
              ))}
            </defs>
            {layout.edges.map((edge) => {
              const from = nodeById.get(edge.from)
              const to = nodeById.get(edge.to)
              if (!from || !to) return null
              const state = activityView?.edgeStates.get(edge.id)
              const tone: EdgeTone =
                state && state !== 'blocked' ? state : 'idle'
              const d = buildEdgePath(from, to)
              return (
                <g key={edge.id} className={`cfgd-edge edge-${tone}`}>
                  <path
                    d={d}
                    className="cfgd-edge-base"
                    markerEnd={`url(#${uid}-arrow-${tone})`}
                  />
                  {state && state !== 'blocked' && (
                    <path d={d} className="cfgd-edge-flow" />
                  )}
                </g>
              )
            })}
          </svg>

          {layout.emptyNotes.map((note) => (
            <div
              key={note.id}
              className="cfgd-empty-route"
              style={{
                left: note.x,
                top: note.y,
                width: note.w,
                height: note.h,
              }}
              aria-hidden="true"
            >
              {note.label}
            </div>
          ))}

          {layout.nodes.map((node) => {
            const state = activityView?.nodeStates.get(node.id)
            const selected = inspected?.id === node.id
            return (
              <button
                key={node.id}
                type="button"
                className={[
                  'cfgd-node',
                  `accent-${nodeAccent(node)}`,
                  state ? `state-${state}` : '',
                  selected ? 'is-selected' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={{
                  left: node.x,
                  top: node.y,
                  width: node.w,
                  height: node.h,
                }}
                onClick={() =>
                  setInspectedId((previous) =>
                    previous === node.id ? null : node.id,
                  )
                }
                aria-pressed={selected}
                aria-label={nodeAriaLabel(node)}
                title={nodeTitle(node)}
              >
                {renderNodeBody(node)}
              </button>
            )
          })}
        </div>
      </div>

      <p className="cfgd-scroll-hint">Swipe sideways to pan the runtime map.</p>

      <div className="cfgd-legend" aria-label="Runtime diagram legend">
        <span>
          <i className="cfgd-legend-dot accent-blue" aria-hidden="true" /> listener / server
        </span>
        <span>
          <i className="cfgd-legend-dot accent-file" aria-hidden="true" /> file_serve
        </span>
        <span>
          <i className="cfgd-legend-dot accent-redirect" aria-hidden="true" /> redirect
        </span>
        <span>
          <i className="cfgd-legend-dot accent-proxy" aria-hidden="true" /> reverse_proxy
        </span>
        <span className="cfgd-legend-note">
          click a node to inspect · arrows follow the active request
        </span>
      </div>

      {inspected && inspectorModel && (
        <div className="cfgd-inspector" aria-live="polite">
          <div className="cfgd-inspector-head">
            <div className="cfgd-inspector-title">
              <span className={`cfgd-badge kind-${inspectorModel.accent}`}>
                {inspectorModel.badge}
              </span>
              <strong>{inspectorModel.title}</strong>
              <span className="cfgd-inspector-sub">{inspectorModel.subtitle}</span>
            </div>
            <button
              type="button"
              className="cfgd-inspector-close"
              onClick={() => setInspectedId(null)}
              aria-label="Close node inspector"
              title="Close inspector"
            >
              <X size={13} />
            </button>
          </div>

          {inspectorModel.fields.length > 0 && (
            <dl className="cfgd-fields">
              {inspectorModel.fields.map((field) => (
                <div className="cfgd-field" key={field.label}>
                  <dt>{field.label}</dt>
                  <dd>{field.value}</dd>
                </div>
              ))}
            </dl>
          )}

          {inspectorModel.actions.length > 0 && (
            <div className="cfgd-inspector-actions">
              {inspectorModel.actions.map((action) => (
                <button
                  key={action.label}
                  type="button"
                  className={`cfgd-action ${action.primary ? 'primary' : ''}`}
                  onClick={action.run}
                >
                  {action.primary ? (
                    <ArrowRight size={11} aria-hidden="true" />
                  ) : (
                    <Send size={11} aria-hidden="true" />
                  )}
                  {action.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
