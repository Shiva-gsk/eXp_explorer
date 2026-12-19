import type {
  XpsListenerConfig,
  XpsRuntime,
  XpsRuntimeRoute,
  XpsRuntimeServer,
  XpsUpstream,
} from './xps-config'

/**
 * Pure geometric layout for the Config Lab runtime topology diagram.
 *
 * Every server gets its own vertical band. Inside a band the columns are
 * fixed (listeners -> server -> routes -> targets) and each route block is as
 * tall as the stack of its destination nodes, so arbitrary configs can grow
 * vertically or horizontally without nodes or labels overlapping.
 */

export const CFGD_WIDTH = 660

export const CFGD_PAD_X = 10
export const CFGD_PAD_Y = 12
export const CFGD_BAND_X = CFGD_PAD_X
export const CFGD_BAND_W = CFGD_WIDTH - CFGD_PAD_X * 2
export const CFGD_BAND_PAD_X = 8
export const CFGD_BAND_PAD_Y = 12
export const CFGD_BAND_GAP = 12

export const CFGD_LISTENER_W = 88
export const CFGD_LISTENER_H = 44
export const CFGD_LISTENER_GAP = 8

export const CFGD_SERVER_W = 130
export const CFGD_SERVER_H = 44

export const CFGD_ROUTE_W = 152
export const CFGD_ROUTE_H = 44

export const CFGD_TARGET_W = 176
export const CFGD_TARGET_H = 44
export const CFGD_DEST_GAP = 8

export const CFGD_COL_GAP = 26
export const CFGD_ROW_GAP = 10

const CFGD_X_LISTENER = CFGD_BAND_X + CFGD_BAND_PAD_X
const CFGD_X_SERVER = CFGD_X_LISTENER + CFGD_LISTENER_W + CFGD_COL_GAP
const CFGD_X_ROUTE = CFGD_X_SERVER + CFGD_SERVER_W + CFGD_COL_GAP
const CFGD_X_TARGET = CFGD_X_ROUTE + CFGD_ROUTE_W + CFGD_COL_GAP

export type ConfigDiagramNodeKind = 'listener' | 'server' | 'route' | 'target'

export interface ConfigDiagramNode {
  id: string
  kind: ConfigDiagramNodeKind
  serverIndex: number
  x: number
  y: number
  w: number
  h: number
  /** Listener nodes only. */
  listenerIndex?: number
  listener?: XpsListenerConfig
  /** Owning server (always present). */
  server: XpsRuntimeServer
  /** Route and target nodes only. */
  route?: XpsRuntimeRoute
  /** Target nodes: upstream slot when the route is reverse_proxy. */
  upstreamIndex?: number
  upstream?: XpsUpstream
  /** Defensive fallback target for a reverse_proxy route with no upstreams. */
  targetMissing?: boolean
}

export type ConfigDiagramEdgeKind = 'listener-server' | 'server-route' | 'route-target'

export interface ConfigDiagramEdge {
  id: string
  kind: ConfigDiagramEdgeKind
  from: string
  to: string
  serverIndex: number
  listenerPort?: number
  routeId?: string
  upstreamIndex?: number
}

export interface ConfigDiagramBand {
  serverIndex: number
  x: number
  y: number
  w: number
  h: number
}

export interface ConfigDiagramEmptyNote {
  id: string
  serverIndex: number
  x: number
  y: number
  w: number
  h: number
  label: string
}

export interface ConfigDiagramLayout {
  width: number
  height: number
  bands: ConfigDiagramBand[]
  nodes: ConfigDiagramNode[]
  edges: ConfigDiagramEdge[]
  emptyNotes: ConfigDiagramEmptyNote[]
}

function targetCountFor(route: XpsRuntimeRoute): number {
  if (route.type === 'reverse_proxy') return Math.max(1, route.upstreams.length)
  return 1
}

export function buildConfigDiagramLayout(runtime: XpsRuntime): ConfigDiagramLayout {
  const nodes: ConfigDiagramNode[] = []
  const edges: ConfigDiagramEdge[] = []
  const bands: ConfigDiagramBand[] = []
  const emptyNotes: ConfigDiagramEmptyNote[] = []
  let cursorY = CFGD_PAD_Y

  for (const server of runtime.servers) {
    const si = server.serverIndex
    const routeBlocks = server.routes.map((route) => {
      const count = targetCountFor(route)
      const height = Math.max(
        CFGD_ROUTE_H,
        count * CFGD_TARGET_H + (count - 1) * CFGD_DEST_GAP,
      )
      return { route, count, height }
    })
    const routesHeight =
      routeBlocks.length === 0
        ? CFGD_ROUTE_H
        : routeBlocks.reduce((sum, block) => sum + block.height, 0) +
          (routeBlocks.length - 1) * CFGD_ROW_GAP

    const listenerCount = server.listeners.length
    const listenersHeight =
      listenerCount === 0
        ? 0
        : listenerCount * CFGD_LISTENER_H + (listenerCount - 1) * CFGD_LISTENER_GAP

    const contentH = Math.max(listenersHeight, CFGD_SERVER_H, routesHeight)
    const bandY = cursorY
    const bandH = contentH + CFGD_BAND_PAD_Y * 2
    bands.push({ serverIndex: si, x: CFGD_BAND_X, y: bandY, w: CFGD_BAND_W, h: bandH })

    const contentTop = bandY + CFGD_BAND_PAD_Y
    const centerY = contentTop + contentH / 2

    const serverNodeId = `server:${si}`
    const listenerStartY = centerY - listenersHeight / 2
    server.listeners.forEach((listener, li) => {
      const nodeId = `listener:${si}:${li}`
      nodes.push({
        id: nodeId,
        kind: 'listener',
        serverIndex: si,
        x: CFGD_X_LISTENER,
        y: listenerStartY + li * (CFGD_LISTENER_H + CFGD_LISTENER_GAP),
        w: CFGD_LISTENER_W,
        h: CFGD_LISTENER_H,
        listenerIndex: li,
        listener,
        server,
      })
      edges.push({
        id: `edge:listen:${si}:${li}`,
        kind: 'listener-server',
        from: nodeId,
        to: serverNodeId,
        serverIndex: si,
        listenerPort: listener.port,
      })
    })

    nodes.push({
      id: serverNodeId,
      kind: 'server',
      serverIndex: si,
      x: CFGD_X_SERVER,
      y: centerY - CFGD_SERVER_H / 2,
      w: CFGD_SERVER_W,
      h: CFGD_SERVER_H,
      server,
    })

    if (routeBlocks.length === 0) {
      emptyNotes.push({
        id: `empty:${si}`,
        serverIndex: si,
        x: CFGD_X_ROUTE,
        y: centerY - CFGD_ROUTE_H / 2,
        w: CFGD_ROUTE_W,
        h: CFGD_ROUTE_H,
        label: 'no routes → 404',
      })
    } else {
      let y = contentTop + (contentH - routesHeight) / 2
      for (const block of routeBlocks) {
        const { route, count, height } = block
        const routeNodeId = route.id
        nodes.push({
          id: routeNodeId,
          kind: 'route',
          serverIndex: si,
          x: CFGD_X_ROUTE,
          y: y + (height - CFGD_ROUTE_H) / 2,
          w: CFGD_ROUTE_W,
          h: CFGD_ROUTE_H,
          server,
          route,
        })
        edges.push({
          id: `edge:route:${route.id}`,
          kind: 'server-route',
          from: serverNodeId,
          to: routeNodeId,
          serverIndex: si,
          routeId: route.id,
        })

        const stackH = count * CFGD_TARGET_H + (count - 1) * CFGD_DEST_GAP
        const targetStartY = y + (height - stackH) / 2
        for (let j = 0; j < count; j++) {
          const targetId = `${route.id}::target:${j}`
          const upstream = route.type === 'reverse_proxy' ? route.upstreams[j] : undefined
          nodes.push({
            id: targetId,
            kind: 'target',
            serverIndex: si,
            x: CFGD_X_TARGET,
            y: targetStartY + j * (CFGD_TARGET_H + CFGD_DEST_GAP),
            w: CFGD_TARGET_W,
            h: CFGD_TARGET_H,
            server,
            route,
            upstreamIndex: route.type === 'reverse_proxy' ? j : undefined,
            upstream,
            targetMissing: route.type === 'reverse_proxy' && !upstream,
          })
          edges.push({
            id: `edge:target:${route.id}:${j}`,
            kind: 'route-target',
            from: routeNodeId,
            to: targetId,
            serverIndex: si,
            routeId: route.id,
            upstreamIndex: route.type === 'reverse_proxy' ? j : undefined,
          })
        }
        y += height + CFGD_ROW_GAP
      }
    }

    cursorY += bandH + CFGD_BAND_GAP
  }

  const height =
    runtime.servers.length > 0 ? cursorY - CFGD_BAND_GAP + CFGD_PAD_Y : CFGD_PAD_Y * 2

  return { width: CFGD_WIDTH, height, bands, nodes, edges, emptyNotes }
}
