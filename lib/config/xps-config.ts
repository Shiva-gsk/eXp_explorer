import type { EventTone } from '../stage-types'
import {
  DEFAULT_GZIP_MIME_TYPES,
  canonicalDirPath,
  estimateGzipBytes,
  formatBytes,
  generateDirectoryListing,
  getVirtualEntry,
  isVirtualDirectory,
  mimeForFile,
  resolveVirtualPath,
  type VirtualEntry,
} from './xps-fs'

/* -------------------------------------------------------------------------- */
/*  Configuration schema                                                      */
/* -------------------------------------------------------------------------- */

export const XPS_ROUTE_TYPES = ['file_serve', 'redirect', 'reverse_proxy'] as const
export type XpsRouteType = (typeof XPS_ROUTE_TYPES)[number]

export const LOAD_BALANCING_MODES = ['round_robin', 'ip_hash'] as const
export type LoadBalancingMode = (typeof LOAD_BALANCING_MODES)[number]

export interface XpsListenerConfig {
  host: string
  port: number
}

export interface XpsRouteConfig {
  req_path: string
  type: XpsRouteType
  /** file_serve */
  dir_path?: string
  index?: string[]
  /** redirect */
  http_status_code?: number
  redirect_url?: string
  /** reverse_proxy */
  upstreams?: string[]
  load_balancing?: LoadBalancingMode
  /** Stage 18 access rules */
  ip_whitelist?: string[]
  ip_blacklist?: string[]
  /** Stage 19 compression */
  gzip_enable?: boolean
  gzip_level?: number
  gzip_mime_types?: string[]
}

export interface XpsServerConfig {
  listeners: XpsListenerConfig[]
  hostnames?: string[]
  routes: XpsRouteConfig[]
}

export interface XpsConfig {
  server_name?: string
  servers: XpsServerConfig[]
}

export interface XpsParseIssue {
  path: string
  message: string
  line?: number
  column?: number
}

export interface XpsParseResult {
  ok: boolean
  config: XpsConfig | null
  errors: XpsParseIssue[]
  warnings: XpsParseIssue[]
}

/* -------------------------------------------------------------------------- */
/*  Runtime built from the config                                             */
/* -------------------------------------------------------------------------- */

export interface XpsUpstream {
  host: string
  port: number
  /** host:port as written in the config. */
  target: string
}

export interface XpsRuntimeRoute {
  id: string
  serverIndex: number
  routeIndex: number
  req_path: string
  type: XpsRouteType
  dir_path?: string
  dir_canonical: string
  index: string[]
  http_status_code: number
  redirect_url?: string
  upstreams: XpsUpstream[]
  load_balancing: LoadBalancingMode
  hostnames: string[]
  ip_whitelist: string[]
  ip_blacklist: string[]
  gzip_enable: boolean
  gzip_level: number
  gzip_mime_types: string[]
  /** Mutable per-runtime round-robin counter (route->_round_robin_counter). */
  rrCounter: number
}

export interface XpsRuntimeServer {
  id: string
  serverIndex: number
  name: string
  listeners: XpsListenerConfig[]
  hostnames: string[]
  routes: XpsRuntimeRoute[]
}

export interface XpsRuntimeListener {
  host: string
  port: number
  serverIndex: number
}

export interface XpsRuntime {
  serverName: string
  servers: XpsRuntimeServer[]
  listeners: XpsRuntimeListener[]
  routeCount: number
  /** Total upstream slots across all reverse_proxy routes. */
  upstreamSlots: number
  /** Unique host:port targets in config order. */
  upstreams: string[]
}

/* -------------------------------------------------------------------------- */
/*  Parsing + validation                                                      */
/* -------------------------------------------------------------------------- */

type Dict = Record<string, unknown>

function isDict(value: unknown): value is Dict {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function offsetToPosition(text: string, offset: number): { line: number; column: number } {
  const clamped = Math.min(text.length, Math.max(0, offset))
  const before = text.slice(0, clamped)
  const lines = before.split(/\r?\n/)
  return { line: lines.length, column: lines[lines.length - 1].length + 1 }
}

/**
 * Minimal JSON syntax scanner used only to recover an error offset when the host's
 * JSON.parse message does not include a position (some V8 builds omit it for
 * "Unexpected token" errors).
 */
function locateJsonError(text: string): { offset: number; message: string } | null {
  const len = text.length
  let i = 0
  class JsonScanFailure {
    offset: number
    message: string
    constructor(offset: number, message: string) {
      this.offset = offset
      this.message = message
    }
  }
  const skipWs = () => {
    while (i < len && (text[i] === ' ' || text[i] === '\n' || text[i] === '\r' || text[i] === '\t')) i++
  }
  const describe = (ch: string | undefined) => (ch === undefined ? 'end of input' : `'${ch}'`)
  const fail = (message: string): never => {
    throw new JsonScanFailure(i, message)
  }
  const parseString = () => {
    i++
    while (i < len) {
      const ch = text[i]
      if (ch === '"') {
        i++
        return
      }
      if (ch === '\\') {
        i++
        const esc = text[i]
        if (esc === undefined) fail('Unterminated string in JSON')
        if ('"\\/bfnrt'.includes(esc)) {
          i++
        } else if (esc === 'u') {
          i++
          for (let k = 0; k < 4; k++) {
            if (!/[0-9a-fA-F]/.test(text[i] ?? '')) fail('Invalid Unicode escape in JSON')
            i++
          }
        } else {
          fail(`Invalid escape sequence ${describe(esc)} in JSON`)
        }
      } else if (ch < ' ') {
        fail('Unescaped control character in JSON string')
      } else {
        i++
      }
    }
    fail('Unterminated string in JSON')
  }
  const parseNumber = () => {
    const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(i))
    if (!match) fail(`Unexpected token ${describe(text[i])}`)
    i += (match as RegExpExecArray)[0].length
  }
  const parseValue = (): void => {
    skipWs()
    const ch = text[i]
    if (ch === undefined) fail('Unexpected end of JSON input')
    if (ch === '{') {
      i++
      skipWs()
      if (text[i] === '}') {
        i++
        return
      }
      for (;;) {
        skipWs()
        if (text[i] !== '"') fail(`Expected double-quoted property name in JSON, got ${describe(text[i])}`)
        parseString()
        skipWs()
        if (text[i] !== ':') fail(`Expected ':' after property name in JSON, got ${describe(text[i])}`)
        i++
        parseValue()
        skipWs()
        const next = text[i]
        if (next === ',') {
          i++
          skipWs()
          if (text[i] === '}') fail('Trailing comma in JSON object')
          continue
        }
        if (next === '}') {
          i++
          return
        }
        if (next === undefined) fail('Unexpected end of JSON input')
        fail(`Expected ',' or '}' after property value in JSON, got ${describe(next)}`)
      }
    }
    if (ch === '[') {
      i++
      skipWs()
      if (text[i] === ']') {
        i++
        return
      }
      for (;;) {
        parseValue()
        skipWs()
        const next = text[i]
        if (next === ',') {
          i++
          skipWs()
          if (text[i] === ']') fail('Trailing comma in JSON array')
          continue
        }
        if (next === ']') {
          i++
          return
        }
        if (next === undefined) fail('Unexpected end of JSON input')
        fail(`Expected ',' or ']' after array element in JSON, got ${describe(next)}`)
      }
    }
    if (ch === '"') {
      parseString()
      return
    }
    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      parseNumber()
      return
    }
    for (const literal of ['true', 'false', 'null']) {
      if (text.startsWith(literal, i)) {
        i += literal.length
        return
      }
    }
    fail(`Unexpected token ${describe(ch)} in JSON`)
  }
  try {
    parseValue()
    skipWs()
    if (i < len) fail(`Unexpected token ${describe(text[i])} after JSON value`)
    return null
  } catch (error) {
    if (error instanceof JsonScanFailure) return { offset: error.offset, message: error.message }
    return null
  }
}

function jsonErrorPosition(message: string, text: string): { line?: number; column?: number; clean: string } {
  const lineCol = /line (\d+) column (\d+)/i.exec(message)
  if (lineCol) {
    return {
      line: Number(lineCol[1]),
      column: Number(lineCol[2]),
      clean: message.replace(/\s+in JSON at position \d+.*$/i, ''),
    }
  }
  const pos = /position (\d+)/i.exec(message)
  if (pos) {
    const position = offsetToPosition(text, Number(pos[1]))
    return {
      ...position,
      clean: message.replace(/\s+in JSON at position \d+.*$/i, ''),
    }
  }
  const located = locateJsonError(text)
  if (located) {
    return { ...offsetToPosition(text, located.offset), clean: located.message }
  }
  return { clean: message }
}

function readStringArray(
  value: unknown,
  path: string,
  errors: XpsParseIssue[],
  warnings: XpsParseIssue[],
): string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) {
    errors.push({ path, message: 'must be an array of strings' })
    return undefined
  }
  const out: string[] = []
  value.forEach((item, i) => {
    if (typeof item === 'string') out.push(item)
    else errors.push({ path: `${path}[${i}]`, message: 'must be a string' })
  })
  return out
}

function readStatus(value: unknown, path: string, errors: XpsParseIssue[], warnings: XpsParseIssue[]): number {
  if (value === undefined) {
    warnings.push({ path, message: 'missing http_status_code — defaulting to 302' })
    return 302
  }
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    errors.push({ path, message: 'must be an integer HTTP status code' })
    return 302
  }
  if (value < 300 || value > 399) {
    warnings.push({ path, message: `${value} is unusual for a redirect — redirect_status codes are 3xx` })
  }
  return value
}

export function parseUpstreamTarget(target: string): XpsUpstream | null {
  const trimmed = target.trim()
  if (!trimmed) return null
  let host = ''
  let portText = ''
  if (trimmed.startsWith('[')) {
    const close = trimmed.indexOf(']')
    if (close < 0) return null
    host = trimmed.slice(1, close)
    const rest = trimmed.slice(close + 1)
    if (!rest.startsWith(':')) return null
    portText = rest.slice(1)
  } else {
    const colon = trimmed.lastIndexOf(':')
    if (colon <= 0) return null
    host = trimmed.slice(0, colon)
    portText = trimmed.slice(colon + 1)
  }
  const port = Number(portText)
  if (!host || !/^\d+$/.test(portText) || !Number.isInteger(port) || port < 1 || port > 65535) return null
  return { host, port, target: trimmed }
}

export function parseXpsConfig(text: string): XpsParseResult {
  const errors: XpsParseIssue[] = []
  const warnings: XpsParseIssue[] = []

  if (!text.trim()) {
    return {
      ok: false,
      config: null,
      errors: [{ path: 'json', message: 'xps_config.json is empty — paste a config or pick a preset.' }],
      warnings,
    }
  }

  let root: unknown
  try {
    root = JSON.parse(text)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const info = jsonErrorPosition(message, text)
    return {
      ok: false,
      config: null,
      errors: [{ path: 'json', message: `invalid JSON: ${info.clean}`, line: info.line, column: info.column }],
      warnings,
    }
  }

  if (!isDict(root)) {
    return {
      ok: false,
      config: null,
      errors: [{ path: 'xps_config.json', message: 'the root of xps_config.json must be a JSON object' }],
      warnings,
    }
  }

  let serverName: string | undefined
  if (root.server_name !== undefined) {
    if (typeof root.server_name === 'string') serverName = root.server_name
    else errors.push({ path: 'server_name', message: 'must be a string (optional)' })
  }

  if (!Array.isArray(root.servers)) {
    return {
      ok: false,
      config: null,
      errors: [...errors, { path: 'servers', message: 'is required and must be an array of server objects' }],
      warnings,
    }
  }
  if (root.servers.length === 0) {
    errors.push({ path: 'servers', message: 'must contain at least one server' })
  }

  const servers: XpsServerConfig[] = []
  root.servers.forEach((rawServer, si) => {
    const sp = `servers[${si}]`
    if (!isDict(rawServer)) {
      errors.push({ path: sp, message: 'must be an object with listeners and routes' })
      return
    }

    const hostnames = readStringArray(rawServer.hostnames, `${sp}.hostnames`, errors, warnings)

    const listeners: XpsListenerConfig[] = []
    if (!Array.isArray(rawServer.listeners) || rawServer.listeners.length === 0) {
      errors.push({ path: `${sp}.listeners`, message: 'is required and must contain at least one { host, port }' })
    } else {
      rawServer.listeners.forEach((rawListener, li) => {
        const lp = `${sp}.listeners[${li}]`
        if (!isDict(rawListener)) {
          errors.push({ path: lp, message: 'must be an object { host, port }' })
          return
        }
        let host = '0.0.0.0'
        if (typeof rawListener.host === 'string' && rawListener.host.trim()) {
          host = rawListener.host.trim()
        } else {
          warnings.push({ path: `${lp}.host`, message: 'missing host — defaulting to 0.0.0.0' })
        }
        const port = rawListener.port
        if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) {
          errors.push({ path: `${lp}.port`, message: 'must be an integer between 1 and 65535' })
          return
        }
        listeners.push({ host, port })
      })
    }

    const routes: XpsRouteConfig[] = []
    if (!Array.isArray(rawServer.routes)) {
      errors.push({ path: `${sp}.routes`, message: 'is required and must be an array of route objects' })
    } else {
      if (rawServer.routes.length === 0) {
        warnings.push({ path: `${sp}.routes`, message: 'server has no routes — every request will be 404' })
      }
      rawServer.routes.forEach((rawRoute, ri) => {
        const rp = `${sp}.routes[${ri}]`
        if (!isDict(rawRoute)) {
          errors.push({ path: rp, message: 'must be a route object' })
          return
        }
        const reqPath = rawRoute.req_path
        if (typeof reqPath !== 'string' || !reqPath.startsWith('/')) {
          errors.push({ path: `${rp}.req_path`, message: 'is required and must be a string starting with "/"' })
          return
        }
        const type = rawRoute.type
        if (typeof type !== 'string' || !(XPS_ROUTE_TYPES as readonly string[]).includes(type)) {
          errors.push({
            path: `${rp}.type`,
            message: `unsupported route type ${JSON.stringify(type)} — use file_serve, redirect, or reverse_proxy`,
          })
          return
        }

        const ipWhitelist = readStringArray(rawRoute.ip_whitelist, `${rp}.ip_whitelist`, errors, warnings)
        const ipBlacklist = readStringArray(rawRoute.ip_blacklist, `${rp}.ip_blacklist`, errors, warnings)

        if (type === 'file_serve') {
          const dirPath = rawRoute.dir_path
          if (typeof dirPath !== 'string' || !dirPath.trim()) {
            errors.push({ path: `${rp}.dir_path`, message: 'is required for file_serve routes' })
            return
          }
          const index = readStringArray(rawRoute.index, `${rp}.index`, errors, warnings)
          const gzipEnableRaw = rawRoute.gzip_enable
          let gzipEnable: boolean | undefined
          if (gzipEnableRaw !== undefined) {
            if (typeof gzipEnableRaw === 'boolean') gzipEnable = gzipEnableRaw
            else errors.push({ path: `${rp}.gzip_enable`, message: 'must be true or false' })
          }
          const gzipLevelRaw = rawRoute.gzip_level
          let gzipLevel: number | undefined
          if (gzipLevelRaw !== undefined) {
            if (
              typeof gzipLevelRaw === 'number' &&
              Number.isInteger(gzipLevelRaw) &&
              gzipLevelRaw >= -1 &&
              gzipLevelRaw <= 9
            ) {
              gzipLevel = gzipLevelRaw
            } else {
              errors.push({ path: `${rp}.gzip_level`, message: 'must be an integer between -1 and 9 (zlib levels)' })
            }
          }
          const gzipMimes = readStringArray(rawRoute.gzip_mime_types, `${rp}.gzip_mime_types`, errors, warnings)
          routes.push({
            req_path: reqPath,
            type: 'file_serve',
            dir_path: dirPath,
            index: index && index.length > 0 ? index : ['index.html'],
            ip_whitelist: ipWhitelist ?? [],
            ip_blacklist: ipBlacklist ?? [],
            gzip_enable: gzipEnable ?? false,
            gzip_level: gzipLevel ?? 6,
            gzip_mime_types: gzipMimes ?? [],
          })
          return
        }

        if (type === 'redirect') {
          const redirectUrl = rawRoute.redirect_url
          if (typeof redirectUrl !== 'string' || !redirectUrl.trim()) {
            errors.push({ path: `${rp}.redirect_url`, message: 'is required for redirect routes' })
            return
          }
          const code = readStatus(rawRoute.http_status_code, `${rp}.http_status_code`, errors, warnings)
          routes.push({
            req_path: reqPath,
            type: 'redirect',
            http_status_code: code,
            redirect_url: redirectUrl,
            ip_whitelist: ipWhitelist ?? [],
            ip_blacklist: ipBlacklist ?? [],
          })
          return
        }

        // reverse_proxy
        const upstreamTargets = readStringArray(rawRoute.upstreams, `${rp}.upstreams`, errors, warnings)
        if (!upstreamTargets || upstreamTargets.length === 0) {
          if (!Array.isArray(rawRoute.upstreams)) {
            errors.push({ path: `${rp}.upstreams`, message: 'is required for reverse_proxy routes' })
          } else if (rawRoute.upstreams.length === 0) {
            errors.push({ path: `${rp}.upstreams`, message: 'needs at least one upstream in host:port form' })
          }
          return
        }
        const validUpstreams: string[] = []
        upstreamTargets.forEach((target, ui) => {
          if (parseUpstreamTarget(target)) validUpstreams.push(target)
          else errors.push({ path: `${rp}.upstreams[${ui}]`, message: `invalid upstream "${target}" — expected host:port` })
        })
        let mode: LoadBalancingMode = 'round_robin'
        if (rawRoute.load_balancing !== undefined) {
          if (
            typeof rawRoute.load_balancing === 'string' &&
            (LOAD_BALANCING_MODES as readonly string[]).includes(rawRoute.load_balancing)
          ) {
            mode = rawRoute.load_balancing as LoadBalancingMode
          } else {
            errors.push({
              path: `${rp}.load_balancing`,
              message: 'must be "round_robin" or "ip_hash"',
            })
          }
        }
        routes.push({
          req_path: reqPath,
          type: 'reverse_proxy',
          upstreams: validUpstreams,
          load_balancing: mode,
          ip_whitelist: ipWhitelist ?? [],
          ip_blacklist: ipBlacklist ?? [],
        })
      })
    }

    servers.push({ listeners, hostnames, routes })
  })

  if (errors.length > 0) {
    return { ok: false, config: null, errors, warnings }
  }

  return {
    ok: true,
    config: { server_name: serverName, servers },
    errors,
    warnings,
  }
}

/* -------------------------------------------------------------------------- */
/*  Runtime construction + request matching                                   */
/* -------------------------------------------------------------------------- */

export function buildRuntime(config: XpsConfig): XpsRuntime {
  const serverName = config.server_name?.trim() || 'eXpServer'
  const upstreamSet: string[] = []
  let routeCount = 0
  let upstreamSlots = 0

  const servers: XpsRuntimeServer[] = config.servers.map((server, si) => {
    const hostnames = server.hostnames ?? []
    const routes: XpsRuntimeRoute[] = server.routes.map((route, ri) => {
      routeCount += 1
      const upstreams: XpsUpstream[] = []
      if (route.type === 'reverse_proxy') {
        for (const target of route.upstreams ?? []) {
          const parsed = parseUpstreamTarget(target)
          if (!parsed) continue
          upstreams.push(parsed)
          upstreamSlots += 1
          if (!upstreamSet.includes(parsed.target)) upstreamSet.push(parsed.target)
        }
      }
      return {
        id: `s${si}:r${ri}`,
        serverIndex: si,
        routeIndex: ri,
        req_path: route.req_path,
        type: route.type,
        dir_path: route.dir_path,
        dir_canonical: route.dir_path ? canonicalDirPath(route.dir_path) : '',
        index: route.index && route.index.length > 0 ? route.index : ['index.html'],
        http_status_code: route.http_status_code ?? 302,
        redirect_url: route.redirect_url,
        upstreams,
        load_balancing: route.load_balancing ?? 'round_robin',
        hostnames,
        ip_whitelist: route.ip_whitelist ?? [],
        ip_blacklist: route.ip_blacklist ?? [],
        gzip_enable: route.gzip_enable ?? false,
        gzip_level: route.gzip_level ?? 6,
        gzip_mime_types: route.gzip_mime_types ?? [],
        rrCounter: 0,
      }
    })
    return {
      id: `server-${si}`,
      serverIndex: si,
      name: serverName,
      listeners: server.listeners.map((listener) => ({ ...listener })),
      hostnames: [...hostnames],
      routes,
    }
  })

  const listeners: XpsRuntimeListener[] = []
  servers.forEach((server) => {
    server.listeners.forEach((listener) => {
      listeners.push({ host: listener.host, port: listener.port, serverIndex: server.serverIndex })
    })
  })

  return {
    serverName,
    servers,
    listeners,
    routeCount,
    upstreamSlots,
    upstreams: upstreamSet,
  }
}

/* -------------------------------------------------------------------------- */
/*  Policy, gzip and load-balancing helpers                                   */
/* -------------------------------------------------------------------------- */

/**
 * Stage 18 access rule. When both lists exist the whitelist wins: blacklisted
 * IPs are removed from the whitelist, then only remaining whitelist entries
 * are allowed. With a whitelist alone, only listed IPs pass; with a blacklist
 * alone, everything except listed IPs passes.
 */
export function isIpAllowed(whitelist: string[], blacklist: string[], clientIp: string): boolean {
  const blocked = blacklist.includes(clientIp)
  if (whitelist.length > 0) return whitelist.includes(clientIp) && !blocked
  return !blocked
}

export function ipPolicyReason(whitelist: string[], blacklist: string[], clientIp: string): string {
  const inWhite = whitelist.includes(clientIp)
  const inBlack = blacklist.includes(clientIp)
  if (whitelist.length > 0 && blacklist.length > 0) {
    if (inWhite && inBlack) return 'blacklisted — removed from the whitelist'
    if (inBlack) return 'ip_blacklist match'
    if (!inWhite) return 'not in ip_whitelist'
    return 'in ip_whitelist and not blacklisted'
  }
  if (whitelist.length > 0) return inWhite ? 'in ip_whitelist' : 'not in ip_whitelist'
  if (blacklist.length > 0) return inBlack ? 'ip_blacklist match' : 'not in ip_blacklist'
  return 'no IP lists configured'
}

/** Does the client advertise gzip (or *) in Accept-Encoding? */
export function acceptsGzip(acceptEncoding: string | undefined): boolean {
  if (!acceptEncoding) return false
  return acceptEncoding
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .some((part) => {
      const [coding, ...params] = part.split(';').map((piece) => piece.trim())
      if (coding !== 'gzip' && coding !== '*') return false
      const q = params.find((p) => p.startsWith('q='))
      if (q && Number(q.slice(2)) === 0) return false
      return true
    })
}

export function isGzipMimeEligible(mime: string, customMimes: string[]): boolean {
  const base = mime.split(';')[0].trim().toLowerCase()
  const defaults = DEFAULT_GZIP_MIME_TYPES as readonly string[]
  return defaults.includes(base) || customMimes.some((item) => item.trim().toLowerCase() === base)
}

export interface GzipDecision {
  enabled: boolean
  accepted: boolean
  eligible: boolean
  compress: boolean
  mime: string
  reason: string
}

export function decideGzip(
  route: Pick<XpsRuntimeRoute, 'gzip_enable' | 'gzip_mime_types'>,
  mime: string,
  acceptEncoding: string | undefined,
): GzipDecision {
  const enabled = route.gzip_enable
  const accepted = acceptsGzip(acceptEncoding)
  const eligible = isGzipMimeEligible(mime, route.gzip_mime_types)
  const compress = enabled && accepted && eligible
  let reason: string
  if (compress) reason = 'gzip enabled + client accepts gzip + eligible MIME'
  else if (!enabled) reason = 'gzip_enable is false'
  else if (!accepted) reason = 'client did not send Accept-Encoding: gzip'
  else if (!eligible) reason = `MIME ${mime} is not in the gzip MIME list`
  else reason = 'not compressed'
  return { enabled, accepted, eligible, compress, mime, reason }
}

/**
 * Inet_pton-style bucket for ip_hash. The lab keeps the network-order fold
 * simple: for IPv4 the final octet drives the bucket (matching the Stage 20
 * engine's 127.0.0.x cycle), while other hosts use a deterministic char sum.
 */
export function ipHashIndex(clientIp: string, buckets: number): number {
  if (buckets <= 0) return 0
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(clientIp.trim())
  if (v4) {
    const last = Number(v4[4])
    if (Number.isFinite(last)) return last % buckets
  }
  let sum = 0
  for (let i = 0; i < clientIp.length; i += 1) sum = (sum * 31 + clientIp.charCodeAt(i)) % 9973
  return sum % buckets
}

/* -------------------------------------------------------------------------- */
/*  Stage 15 style status phrases                                             */
/* -------------------------------------------------------------------------- */

export const STATUS_REASONS: Record<number, string> = {
  200: 'OK',
  201: 'Created',
  204: 'No Content',
  301: 'Moved Permanently',
  302: 'Found',
  303: 'See Other',
  307: 'Temporary Redirect',
  308: 'Permanent Redirect',
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  500: 'Internal Server Error',
  501: 'Not Implemented',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
}

export function reasonPhrase(status: number): string {
  return STATUS_REASONS[status] ?? 'Unknown'
}

/* -------------------------------------------------------------------------- */
/*  Request resolution — the heart of the processor                           */
/* -------------------------------------------------------------------------- */

export interface XpsRequestInput {
  port: number
  host?: string
  path: string
  clientIp: string
  acceptEncoding?: string
  method?: string
}

export interface XpsTraceStep {
  id: string
  label: string
  detail: string
  tone: EventTone
}

export interface XpsResolvedMatch {
  server: XpsRuntimeServer
  route: XpsRuntimeRoute
  matchedPrefix: string
}

export interface XpsResolvedResponse {
  status: number
  reason: string
  headers: Array<[string, string]>
  /** Decoded / textual body preview. Binary payloads get a placeholder. */
  body: string
  /** Original resource length in bytes (before any gzip). */
  bodyBytes: number
  /** Bytes that actually go on the wire. */
  wireBytes: number
  contentType?: string
  encoding?: string
  gzip: boolean
  gzipNote?: string
  listed: boolean
  filePath?: string
  matched?: XpsResolvedMatch
  /**
   * Server + route chosen by lookup before a later failure (403/404/502).
   * Trace aid for the runtime diagram; `matched` remains unset on errors.
   */
  attempted?: XpsResolvedMatch
  upstream?: XpsUpstream & { index: number }
  trace: XpsTraceStep[]
  error?: 'no_listener' | 'no_hostname' | 'no_route' | 'forbidden' | 'not_found' | 'unknown_type'
}

export interface XpsResolveOptions {
  /** Stage 17 fallback; turn off to see the Stage 16 behaviour (404). */
  directoryBrowsing?: boolean
  /** Fixed Date header for deterministic traces. */
  date?: string
}

const FIXED_DATE = 'Sat, 19 Dec 2026 00:00:00 GMT'

function stripQuery(path: string): string {
  const cut = path.search(/[?#]/)
  return cut < 0 ? path : path.slice(0, cut)
}

export function normalizeRequestPath(raw: string): string {
  const trimmed = (raw || '/').trim()
  const pathOnly = stripQuery(trimmed)
  if (!pathOnly) return '/'
  return pathOnly.startsWith('/') ? pathOnly : `/${pathOnly}`
}

function hostWithoutPort(host: string | undefined): string {
  if (!host) return ''
  const trimmed = host.trim().toLowerCase()
  if (trimmed.startsWith('[')) {
    const close = trimmed.indexOf(']')
    return close > 0 ? trimmed.slice(1, close) : trimmed
  }
  return trimmed.split(':')[0]
}

function hostnameMatches(hostnames: string[], host: string): boolean {
  if (hostnames.length === 0) return true
  if (!host) return false
  return hostnames.some((pattern) => {
    const p = pattern.trim().toLowerCase()
    if (p.startsWith('*.')) {
      const suffix = p.slice(1) // ".example.com"
      return host.endsWith(suffix) && host.length > suffix.length
    }
    return p === host
  })
}

function composeHeaders(
  date: string,
  options: {
    contentType?: string
    contentLength?: number | null
    extra?: Array<[string, string]>
  },
): Array<[string, string]> {
  const headers: Array<[string, string]> = [
    ['Date', date],
    ['Server', 'eXpServer'],
    ['Access-Control-Allow-Origin', '*'],
  ]
  if (options.extra) headers.push(...options.extra)
  if (options.contentType) headers.push(['Content-Type', options.contentType])
  if (options.contentLength !== null && options.contentLength !== undefined) {
    headers.push(['Content-Length', String(options.contentLength)])
  }
  return headers
}

function truncatePreview(body: string, limit = 560): string {
  const compact = body.length > limit ? `${body.slice(0, limit)}…` : body
  return compact
}

function errorBodyHtml(status: number, detail: string): string {
  const reason = reasonPhrase(status)
  const safe = detail.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return `<!doctype html><html><body><h1>${status} ${reason}</h1><p>${safe}</p></body></html>`
}

interface RouteMatchOutcome {
  kind: 'match'
  match: XpsResolvedMatch
  trace: XpsTraceStep[]
}

interface RouteMatchError {
  kind: 'error'
  status: number
  error: NonNullable<XpsResolvedResponse['error']>
  detail: string
  trace: XpsTraceStep[]
}

function matchRequest(
  runtime: XpsRuntime,
  request: XpsRequestInput,
  pathOnly: string,
  host: string,
): RouteMatchOutcome | RouteMatchError {
  const trace: XpsTraceStep[] = []
  const candidates = runtime.servers.filter((server) =>
    server.listeners.some((listener) => listener.port === request.port),
  )
  if (candidates.length === 0) {
    trace.push({
      id: 'listener',
      label: 'LISTENER',
      detail: `no server listens on port ${request.port}`,
      tone: 'red',
    })
    return { kind: 'error', status: 404, error: 'no_listener', detail: `no listener on port ${request.port}`, trace }
  }
  trace.push({
    id: 'listener',
    label: 'LISTENER',
    detail:
      candidates.length === 1
        ? `port ${request.port} → server[${candidates[0].serverIndex}] "${candidates[0].name}"`
        : `port ${request.port} → ${candidates.length} candidate servers`,
    tone: 'blue',
  })

  const hostConfigured = candidates.some((server) => server.hostnames.length > 0)
  let hostCandidates = candidates
  if (hostConfigured) {
    hostCandidates = candidates.filter((server) => hostnameMatches(server.hostnames, host))
    if (hostCandidates.length === 0) {
      trace.push({
        id: 'hostname',
        label: 'HOSTNAME',
        detail: `Host "${host || '(missing)'}" matches no configured hostnames`,
        tone: 'red',
      })
      return { kind: 'error', status: 404, error: 'no_hostname', detail: 'no server matches Host', trace }
    }
    trace.push({
      id: 'hostname',
      label: 'HOSTNAME',
      detail: `Host "${host || '(missing)'}" matches server[${hostCandidates[0].serverIndex}]`,
      tone: 'green',
    })
  }

  let best: XpsResolvedMatch | null = null
  for (const server of hostCandidates) {
    for (const route of server.routes) {
      if (pathOnly.startsWith(route.req_path)) {
        if (!best || route.req_path.length > best.route.req_path.length) {
          best = { server, route, matchedPrefix: route.req_path }
        }
      }
    }
  }

  if (!best) {
    trace.push({
      id: 'route',
      label: 'ROUTE',
      detail: `no req_path prefix matches ${pathOnly} → E_NOTFOUND`,
      tone: 'red',
    })
    return { kind: 'error', status: 404, error: 'no_route', detail: `no route matches ${pathOnly}`, trace }
  }

  trace.push({
    id: 'route',
    label: 'ROUTE',
    detail: `longest prefix "${best.route.req_path}" (${best.route.req_path.length} chars) → ${best.route.type}`,
    tone: 'blue',
  })

  return { kind: 'match', match: best, trace }
}

export function resolveXpsRequest(
  runtime: XpsRuntime,
  request: XpsRequestInput,
  options: XpsResolveOptions = {},
): XpsResolvedResponse {
  const date = options.date ?? FIXED_DATE
  const browsing = options.directoryBrowsing !== false
  const pathOnly = normalizeRequestPath(request.path)
  const host = hostWithoutPort(request.host)

  const finishError = (
    status: number,
    error: NonNullable<XpsResolvedResponse['error']>,
    detail: string,
    trace: XpsTraceStep[],
    extraHeaders?: Array<[string, string]>,
    attempted?: XpsResolvedMatch,
  ): XpsResolvedResponse => {
    const body = errorBodyHtml(status, detail)
    const bodyBytes = body.length
    const headers = composeHeaders(date, {
      extra: extraHeaders,
      contentType: 'text/html',
      contentLength: bodyBytes,
    })
    const reason = reasonPhrase(status)
    trace.push({
      id: 'response',
      label: 'RESPONSE',
      detail: `HTTP/1.1 ${status} ${reason} · ${formatBytes(bodyBytes)} · text/html`,
      tone: 'red',
    })
    return {
      status,
      reason,
      headers,
      body,
      bodyBytes,
      wireBytes: bodyBytes,
      contentType: 'text/html',
      gzip: false,
      listed: false,
      trace,
      error,
      matched: undefined,
      attempted,
    }
  }

  const matchOutcome = matchRequest(runtime, request, pathOnly, host)
  if (matchOutcome.kind === 'error') {
    return finishError(matchOutcome.status, matchOutcome.error, matchOutcome.detail, matchOutcome.trace)
  }

  const { match, trace } = matchOutcome
  const { route, server } = match

  // Stage 18 — IP whitelist/blacklist runs before any route action.
  if (route.ip_whitelist.length > 0 || route.ip_blacklist.length > 0) {
    const allowed = isIpAllowed(route.ip_whitelist, route.ip_blacklist, request.clientIp)
    const reason = ipPolicyReason(route.ip_whitelist, route.ip_blacklist, request.clientIp)
    trace.push({
      id: 'policy',
      label: 'IP POLICY',
      detail: `${request.clientIp} → ${allowed ? 'allowed' : 'denied'} (${reason})`,
      tone: allowed ? 'green' : 'red',
    })
    if (!allowed) {
      return finishError(403, 'forbidden', 'Access denied by ip_whitelist / ip_blacklist.', trace, undefined, match)
    }
  }

  const method = (request.method || 'GET').toUpperCase()

  if (route.type === 'redirect') {
    const target = route.redirect_url ?? '/'
    const status = route.http_status_code
    const reason = reasonPhrase(status)
    const body = `<!doctype html><html><body>Redirecting to <a href="${target}">${target}</a></body></html>`
    const bodyBytes = body.length
    const headers = composeHeaders(date, {
      extra: [['Location', target]],
      contentType: 'text/html',
      contentLength: bodyBytes,
    })
    trace.push({
      id: 'action',
      label: 'REDIRECT',
      detail: `HTTP ${status} · Location: ${target}`,
      tone: 'amber',
    })
    trace.push({
      id: 'response',
      label: 'RESPONSE',
      detail: `HTTP/1.1 ${status} ${reason} · ${formatBytes(bodyBytes)} · text/html`,
      tone: 'amber',
    })
    return {
      status,
      reason,
      headers,
      body,
      bodyBytes,
      wireBytes: bodyBytes,
      contentType: 'text/html',
      gzip: false,
      listed: false,
      matched: match,
      trace,
    }
  }

  if (route.type === 'reverse_proxy') {
    const upstreams = route.upstreams
    if (upstreams.length === 0) {
      return finishError(502, 'unknown_type', 'reverse_proxy route has no usable upstreams.', trace, undefined, match)
    }
    const mode = route.load_balancing
    const usedCounter = route.rrCounter
    const index = mode === 'ip_hash' ? ipHashIndex(request.clientIp, upstreams.length) : usedCounter % upstreams.length
    route.rrCounter = usedCounter + 1
    const upstream = upstreams[index]
    const pickDetail =
      mode === 'ip_hash'
        ? `inet_pton(${request.clientIp}) % ${upstreams.length} = ${index} → ${upstream.target} (sticky)`
        : `counter ${usedCounter} % ${upstreams.length} = ${index} → ${upstream.target}`
    trace.push({
      id: 'action',
      label: mode === 'ip_hash' ? 'IP_HASH' : 'ROUND_ROBIN',
      detail: pickDetail,
      tone: mode === 'ip_hash' ? 'amber' : 'violet',
    })
    const body = `<!doctype html><html><body><h1>Upstream ${upstream.target}</h1><p>${method} ${pathOnly} proxied by eXpServer from port ${request.port}.</p></body></html>`
    const bodyBytes = body.length
    const upstreamHeaders: Array<[string, string]> = [
      ['X-Upstream', upstream.target],
      ['X-Load-Balancing', mode],
    ]
    const headers = composeHeaders(date, {
      extra: upstreamHeaders,
      contentType: 'text/html',
      contentLength: bodyBytes,
    })
    trace.push({
      id: 'response',
      label: 'RESPONSE',
      detail: `HTTP/1.1 200 OK · ${formatBytes(bodyBytes)} · upstream ${upstream.target}`,
      tone: 'green',
    })
    return {
      status: 200,
      reason: 'OK',
      headers,
      body,
      bodyBytes,
      wireBytes: bodyBytes,
      contentType: 'text/html',
      gzip: false,
      listed: false,
      matched: match,
      upstream: { ...upstream, index },
      trace,
    }
  }

  // file_serve
  const baseParts = route.dir_canonical
  const relative = pathOnly.slice(route.req_path.length)
  const target = resolveVirtualPath(baseParts, relative)
  if (target === null) {
    trace.push({
      id: 'file',
      label: 'FILE',
      detail: `"${relative}" escapes ${(route.dir_path ?? route.dir_canonical) || '.'} via .. → forbidden`,
      tone: 'red',
    })
    return finishError(403, 'forbidden', 'Requested path escapes the configured directory.', trace, undefined, match)
  }

  const serveEntry = (entry: VirtualEntry, resolvedPath: string, listed: boolean, listingBody?: string) => {
    const mime = entry.mime ?? mimeForFile(resolvedPath)
    const body = listingBody ?? (entry.body !== undefined ? truncatePreview(entry.body) : `[binary ${mime} payload — ${formatBytes(entry.size)}]`)
    const bodyBytes = listingBody !== undefined ? listingBody.length : entry.size

    trace.push({
      id: 'file',
      label: 'FILE',
      detail: listed
        ? `no index in ${target || '.'} → xps_directory_browsing("${resolvedPath}") builds HTML`
        : `resolved ${resolvedPath || '.'} (${mime}, ${formatBytes(entry.size)}) → xps_file source`,
      tone: listed ? 'violet' : 'green',
    })

    const gzipDecision = decideGzip(route, mime, request.acceptEncoding)
    const gzip = !listed && gzipDecision.compress
    if (route.gzip_enable || gzipDecision.accepted) {
      trace.push({
        id: 'gzip',
        label: 'GZIP',
        detail: gzip
          ? `level ${route.gzip_level} · deflate() → ${formatBytes(estimateGzipBytes(bodyBytes, mime, route.gzip_level))} on the wire`
          : `bypassed — ${gzipDecision.reason}`,
        tone: gzip ? 'green' : 'amber',
      })
    }

    const wireBytes = gzip ? estimateGzipBytes(bodyBytes, mime, route.gzip_level) : bodyBytes
    const headers = gzip
      ? composeHeaders(date, {
          extra: [['Content-Encoding', 'gzip']],
          contentType: mime,
          contentLength: null,
        })
      : composeHeaders(date, {
          contentType: mime,
          contentLength: bodyBytes,
        })

    trace.push({
      id: 'response',
      label: 'RESPONSE',
      detail: `HTTP/1.1 200 OK · ${formatBytes(wireBytes)}${gzip ? ' gzip (no Content-Length)' : ''} · ${mime}`,
      tone: 'green',
    })

    const gzipNote = gzip
      ? `Content-Encoding: gzip — ${formatBytes(bodyBytes)} became ${formatBytes(wireBytes)} on the wire with level ${route.gzip_level}; browsers inflate it back to the original.`
      : undefined

    return {
      status: 200,
      reason: 'OK',
      headers,
      body,
      bodyBytes,
      wireBytes,
      contentType: mime,
      encoding: gzip ? 'gzip' : undefined,
      gzip,
      gzipNote,
      listed,
      filePath: resolvedPath,
      matched: match,
      trace,
    } satisfies XpsResolvedResponse
  }

  if (target && getVirtualEntry(target)?.kind === 'file') {
    const entry = getVirtualEntry(target)!
    return serveEntry(entry, target, false)
  }

  if (isVirtualDirectory(target)) {
    for (const indexName of route.index) {
      const candidate = resolveVirtualPath(target, indexName)
      if (candidate && getVirtualEntry(candidate)?.kind === 'file') {
        const entry = getVirtualEntry(candidate)!
        return serveEntry(entry, candidate, false)
      }
    }
    if (browsing) {
      trace.push({
        id: 'directory',
        label: 'DIRECTORY',
        detail: `is_dir("${target || '.'}") → index [${route.index.join(', ')}] not found → dir_path = resource_path`,
        tone: 'amber',
      })
      const listing = generateDirectoryListing(target, pathOnly)
      const synthetic: VirtualEntry = {
        path: target || route.dir_canonical,
        kind: 'file',
        size: listing.length,
        mime: 'text/html',
        body: listing,
        modified: '',
      }
      return serveEntry(synthetic, target || route.dir_canonical, true, listing)
    }
    trace.push({
      id: 'directory',
      label: 'DIRECTORY',
      detail: `is_dir("${target || '.'}") but no index file → 404 (browsing off)`,
      tone: 'red',
    })
  } else {
    trace.push({
      id: 'file',
      label: 'FILE',
      detail: `"${target || '.'}" does not exist under ${(route.dir_path ?? route.dir_canonical) || '.'}`,
      tone: 'red',
    })
  }

  return finishError(404, 'not_found', 'The requested resource was not found.', trace, undefined, match)
}

/* -------------------------------------------------------------------------- */
/*  Formatting helpers for the UI                                             */
/* -------------------------------------------------------------------------- */

/** Serialize a resolved response in HTTP/1.1 wire format for the lab viewer. */
export function formatHttpResponse(response: XpsResolvedResponse): string {
  const head = [`HTTP/1.1 ${response.status} ${response.reason}`, ...response.headers.map(([k, v]) => `${k}: ${v}`)]
  const clipped = response.body.length > 420 ? `${response.body.slice(0, 420)}\n…` : response.body
  return `${head.join('\n')}\n\n${clipped}`
}

export function describeRequest(request: XpsRequestInput): string {
  const path = normalizeRequestPath(request.path)
  const encoding = request.acceptEncoding ? ` · Accept-Encoding: ${request.acceptEncoding}` : ''
  return `${request.method ?? 'GET'} ${path} → :${request.port} from ${request.clientIp}${encoding}`
}

export function routeSummary(route: XpsRuntimeRoute): string {
  if (route.type === 'file_serve') {
    const flags: string[] = []
    if (route.ip_whitelist.length > 0) flags.push(`whitelist ${route.ip_whitelist.length}`)
    if (route.ip_blacklist.length > 0) flags.push(`blacklist ${route.ip_blacklist.length}`)
    if (route.gzip_enable) flags.push(`gzip ${route.gzip_level}`)
    if (route.gzip_mime_types.length > 0) flags.push(`+${route.gzip_mime_types.join(', ')}`)
    return `${route.dir_path} · index [${route.index.join(', ')}]${flags.length ? ` · ${flags.join(' · ')}` : ''}`
  }
  if (route.type === 'redirect') {
    return `${route.http_status_code ?? 302} → ${route.redirect_url}`
  }
  const mode = route.load_balancing === 'ip_hash' ? 'ip_hash' : 'round_robin'
  return `${route.upstreams.length} upstream${route.upstreams.length === 1 ? '' : 's'} · ${mode}`
}

/* -------------------------------------------------------------------------- */
/*  xps_config.json presets used by Stages 16–20                              */
/* -------------------------------------------------------------------------- */

export interface XpsConfigPreset {
  id: string
  label: string
  stage: 16 | 17 | 18 | 19 | 20
  tone: 'default' | 'good' | 'warn' | 'danger'
  note: string
  text: string
}

function presetText(config: XpsConfig): string {
  return `${JSON.stringify(config, null, 2)}\n`
}

const STAGE16_CONFIG: XpsConfig = {
  server_name: 'eXpServer',
  servers: [
    {
      listeners: [{ host: '0.0.0.0', port: 8001 }],
      routes: [
        { req_path: '/', type: 'file_serve', dir_path: '../public/', index: ['index.html'] },
        {
          req_path: '/redirect',
          type: 'redirect',
          http_status_code: 302,
          redirect_url: 'http://localhost:8002/',
        },
      ],
    },
    {
      listeners: [{ host: '0.0.0.0', port: 8002 }],
      routes: [
        {
          req_path: '/',
          type: 'reverse_proxy',
          upstreams: ['localhost:3000'],
          load_balancing: 'round_robin',
        },
      ],
    },
    {
      listeners: [{ host: '0.0.0.0', port: 8003 }],
      routes: [
        {
          req_path: '/',
          type: 'redirect',
          http_status_code: 302,
          redirect_url: 'https://expserver.github.io',
        },
      ],
    },
  ],
}

const STAGE17_CONFIG: XpsConfig = {
  server_name: 'eXpServer',
  servers: [
    {
      listeners: [{ host: '0.0.0.0', port: 8001 }],
      routes: [
        {
          req_path: '/',
          type: 'file_serve',
          dir_path: '../public/',
          index: ['index.html'],
        },
      ],
    },
  ],
}

const STAGE18_CONFIG: XpsConfig = {
  server_name: 'eXpServer',
  servers: [
    {
      listeners: [{ host: '0.0.0.0', port: 8001 }],
      routes: [
        {
          req_path: '/',
          type: 'file_serve',
          dir_path: '../public/',
          index: ['index.html'],
          ip_whitelist: ['127.0.0.1', '127.0.0.2'],
          ip_blacklist: ['127.0.0.2'],
        },
      ],
    },
  ],
}

const STAGE19_CONFIG: XpsConfig = {
  server_name: 'eXpServer',
  servers: [
    {
      listeners: [{ host: '0.0.0.0', port: 8001 }],
      routes: [
        {
          req_path: '/',
          type: 'file_serve',
          dir_path: '../public/',
          index: ['index.html'],
          gzip_enable: true,
          gzip_level: 6,
          gzip_mime_types: ['text/x-c'],
        },
      ],
    },
  ],
}

const STAGE20_CONFIG: XpsConfig = {
  server_name: 'eXpServer',
  servers: [
    {
      listeners: [{ host: '0.0.0.0', port: 8001 }],
      routes: [
        {
          req_path: '/api',
          type: 'reverse_proxy',
          upstreams: ['localhost:3000', 'localhost:3001', 'localhost:3002'],
          load_balancing: 'round_robin',
        },
        {
          req_path: '/sticky',
          type: 'reverse_proxy',
          upstreams: ['localhost:3000', 'localhost:3001', 'localhost:3002'],
          load_balancing: 'ip_hash',
        },
        {
          req_path: '/',
          type: 'redirect',
          http_status_code: 302,
          redirect_url: 'https://expserver.github.io',
        },
      ],
    },
  ],
}

export const XPS_CONFIG_PRESETS: readonly XpsConfigPreset[] = [
  {
    id: 'stage-16',
    label: 'Stage 16 · Config',
    stage: 16,
    tone: 'default',
    note: 'Three servers: file_serve with index, URL redirect, and a reverse proxy.',
    text: presetText(STAGE16_CONFIG),
  },
  {
    id: 'stage-17',
    label: 'Stage 17 · Browse',
    stage: 17,
    tone: 'default',
    note: 'No index under /docs/ → xps_directory_browsing() generates an HTML listing; / still serves index.html.',
    text: presetText(STAGE17_CONFIG),
  },
  {
    id: 'stage-18',
    label: 'Stage 18 · IP lists',
    stage: 18,
    tone: 'warn',
    note: 'Whitelist [127.0.0.1, 127.0.0.2] + blacklist [127.0.0.2]: blacklisted IPs are removed from the whitelist.',
    text: presetText(STAGE18_CONFIG),
  },
  {
    id: 'stage-19',
    label: 'Stage 19 · Gzip',
    stage: 19,
    tone: 'good',
    note: 'gzip_enable + level 6 + custom text/x-c MIME for .h files. Try /large.txt, /headers.h, and /photo.png.',
    text: presetText(STAGE19_CONFIG),
  },
  {
    id: 'stage-20',
    label: 'Stage 20 · Load balancing',
    stage: 20,
    tone: 'good',
    note: '/api uses round_robin across three upstreams, /sticky uses ip_hash, and / redirects.',
    text: presetText(STAGE20_CONFIG),
  },
]

export const DEFAULT_XPS_CONFIG = XPS_CONFIG_PRESETS[0].text

export function presetForStage(stageId: number): XpsConfigPreset {
  return (
    XPS_CONFIG_PRESETS.find((preset) => preset.stage === stageId) ??
    XPS_CONFIG_PRESETS.find((preset) => preset.id === 'stage-16')!
  )
}
