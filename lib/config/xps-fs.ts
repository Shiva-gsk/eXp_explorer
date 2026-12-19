/**
 * A tiny in-memory filesystem that stands in for the `public/` directory
 * when the explorer runs xps_config.json lookups in the browser.
 *
 * Keys are canonical POSIX-style paths without a leading slash, e.g.
 * "public/docs/guide.md". Directories are listed explicitly so an empty
 * directory can exist too.
 */

export interface VirtualEntry {
  path: string
  kind: 'file' | 'dir'
  /** Byte size of the file (0 for directories). */
  size: number
  /** MIME type for files (derived from the extension when omitted). */
  mime?: string
  /** Short text preview for text files; binary files omit it. */
  body?: string
  /** Fixed illustrative timestamp, formatted for directory listings. */
  modified: string
}

export interface DirectoryEntry {
  name: string
  path: string
  kind: 'file' | 'dir'
  size: number
  modified: string
}

const MIME_BY_EXTENSION: Record<string, string> = {
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  js: 'application/javascript',
  mjs: 'application/javascript',
  json: 'application/json',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  xml: 'text/xml',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  ico: 'image/x-icon',
  pdf: 'application/pdf',
  wasm: 'application/wasm',
  h: 'text/x-c',
  c: 'text/x-c',
}

/** Common text MIME types eligible for gzip without custom configuration. */
export const DEFAULT_GZIP_MIME_TYPES: readonly string[] = [
  'text/plain',
  'text/html',
  'text/css',
  'text/csv',
  'text/xml',
  'text/markdown',
  'application/json',
  'application/javascript',
  'application/xml',
  'image/svg+xml',
]

export function mimeForFile(path: string): string {
  const clean = path.split('?')[0].split('#')[0]
  const base = clean.slice(clean.lastIndexOf('/') + 1)
  const dot = base.lastIndexOf('.')
  if (dot < 0) return 'application/octet-stream'
  return MIME_BY_EXTENSION[base.slice(dot + 1).toLowerCase()] ?? 'application/octet-stream'
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes)) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024
    return `${kb >= 100 ? kb.toFixed(0) : kb.toFixed(1)} KB`
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

/** Normalize `dir_path` from xps_config.json (e.g. "../public/") to a virtual root. */
export function canonicalDirPath(dirPath: string): string {
  const raw = dirPath.replace(/\\/g, '/').trim()
  const parts: string[] = []
  for (const segment of raw.split('/')) {
    if (!segment || segment === '.') continue
    if (segment === '..') {
      // dir_path is relative to the server binary; going above the virtual
      // root keeps us at the root instead of escaping the fixture tree.
      if (parts.length > 0) parts.pop()
      continue
    }
    parts.push(segment)
  }
  return parts.join('/')
}

/**
 * Resolve a request sub-path against a canonical directory. Returns null if
 * the path tries to climb above the virtual root with `..` segments.
 */
export function resolveVirtualPath(baseDir: string, subPath: string): string | null {
  let decoded = subPath
  try {
    decoded = decodeURIComponent(subPath)
  } catch {
    decoded = subPath
  }
  const baseParts = baseDir ? baseDir.split('/').filter(Boolean) : []
  const parts = [...baseParts]
  const subParts = decoded.replace(/\\/g, '/').split('/')
  for (const segment of subParts) {
    if (!segment || segment === '.') continue
    if (segment === '..') {
      if (parts.length === 0) return null
      parts.pop()
      continue
    }
    parts.push(segment)
  }
  return parts.join('/')
}

const KB = 1024
const MB = 1024 * 1024

export const VIRTUAL_ENTRIES: readonly VirtualEntry[] = [
  { path: 'public', kind: 'dir', size: 0, modified: '2026-12-01 09:00:00' },
  {
    path: 'public/index.html',
    kind: 'file',
    size: 412,
    mime: 'text/html',
    modified: '2026-12-01 09:12:00',
    body: `<!doctype html>
<html>
  <head><title>eXpServer</title></head>
  <body>
    <h1>Hello from eXpServer</h1>
    <p>Served by xps_file through the response pipe.</p>
  </body>
</html>`,
  },
  {
    path: 'public/sample.txt',
    kind: 'file',
    size: 23,
    mime: 'text/plain',
    modified: '2026-12-01 09:15:00',
    body: 'hello from eXpServer\n',
  },
  {
    path: 'public/large.txt',
    kind: 'file',
    size: 1 * MB,
    mime: 'text/plain',
    modified: '2026-12-02 11:30:00',
    body: 'This is a long line of text for testing. This is a long line of text for testing. This is a long line of text for testing. (preview — the virtual file is 1 MB of repeated text)',
  },
  {
    path: 'public/headers.h',
    kind: 'file',
    size: 18 * KB,
    mime: 'text/x-c',
    modified: '2026-12-02 12:05:00',
    body: `#ifndef XPS_HTTP_RES_H
#define XPS_HTTP_RES_H
/* C header fixture: .h resolves to text/x-c via xps_mime.c. */
#endif`,
  },
  {
    path: 'public/photo.png',
    kind: 'file',
    size: 64 * KB,
    mime: 'image/png',
    modified: '2026-12-02 12:20:00',
  },
  { path: 'public/docs', kind: 'dir', size: 0, modified: '2026-12-03 10:00:00' },
  {
    path: 'public/docs/guide.md',
    kind: 'file',
    size: 1024,
    mime: 'text/markdown',
    modified: '2026-12-03 10:05:00',
    body: '# eXpServer guide\n\nThis directory has no index.html, so Stage 17 generates a listing for it.',
  },
  {
    path: 'public/docs/notes.txt',
    kind: 'file',
    size: 256,
    mime: 'text/plain',
    modified: '2026-12-03 10:07:00',
    body: 'notes.txt fixture inside public/docs.\n',
  },
  { path: 'public/docs/sub', kind: 'dir', size: 0, modified: '2026-12-03 10:10:00' },
  {
    path: 'public/docs/sub/deep.txt',
    kind: 'file',
    size: 48,
    mime: 'text/plain',
    modified: '2026-12-03 10:11:00',
    body: 'nested file under public/docs/sub\n',
  },
  { path: 'public/empty', kind: 'dir', size: 0, modified: '2026-12-03 10:20:00' },
]

const ENTRY_BY_PATH = new Map(VIRTUAL_ENTRIES.map((entry) => [entry.path, entry]))

/** O(1) exact lookup of a canonical virtual path. */
export function getVirtualEntry(path: string): VirtualEntry | undefined {
  return ENTRY_BY_PATH.get(path)
}

export function isVirtualDirectory(path: string): boolean {
  const entry = ENTRY_BY_PATH.get(path)
  if (entry) return entry.kind === 'dir'
  const prefix = path ? `${path}/` : ''
  return VIRTUAL_ENTRIES.some((item) => item.kind === 'file' && item.path.startsWith(prefix))
}

/** Immediate children of a directory, sorted directories-first then by name. */
export function listVirtualDirectory(path: string): DirectoryEntry[] {
  const prefix = path ? `${path}/` : ''
  const out: DirectoryEntry[] = []
  for (const entry of VIRTUAL_ENTRIES) {
    if (entry.kind === 'dir') {
      if (!entry.path.startsWith(prefix)) continue
      const rest = entry.path.slice(prefix.length)
      if (rest.length === 0 || rest.includes('/')) continue
      out.push({ name: rest, path: entry.path, kind: 'dir', size: 0, modified: entry.modified })
    } else {
      if (!entry.path.startsWith(prefix)) continue
      const rest = entry.path.slice(prefix.length)
      if (rest.length === 0 || rest.includes('/')) continue
      out.push({ name: rest, path: entry.path, kind: 'file', size: entry.size, modified: entry.modified })
    }
  }
  return out.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1
    return a.name.localeCompare(b.name)
  })
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/**
 * Stage 17: build the HTML page xps_directory_browsing() would generate for
 * a directory that has no index file. Includes size (KB) and last-modified
 * time (Experiment #1).
 */
export function generateDirectoryListing(virtualDir: string, urlPath: string): string {
  const entries = listVirtualDirectory(virtualDir)
  const cleanUrl = urlPath.startsWith('/') ? urlPath : `/${urlPath}`
  const display = cleanUrl.endsWith('/') ? cleanUrl : `${cleanUrl}/`
  const rows = entries
    .map((entry) => {
      const suffix = entry.kind === 'dir' ? '/' : ''
      const kb = entry.kind === 'dir' ? '—' : `${(entry.size / 1024).toFixed(1)} KB`
      const href = `${display}${encodeURIComponent(entry.name)}${suffix}`
      return `      <tr><td><a href="${href}">${escapeHtml(entry.name)}${suffix}</a></td><td>${kb}</td><td>${entry.modified}</td></tr>`
    })
    .join('\n')
  const empty = entries.length === 0 ? '      <tr><td colspan="3">(empty directory)</td></tr>\n' : ''
  return `<!doctype html>
<html>
  <head><meta charset="utf-8"><title>Index of ${escapeHtml(display)}</title></head>
  <body>
    <h1>Index of ${escapeHtml(display)}</h1>
    <table>
      <thead><tr><th>Name</th><th>Size</th><th>Last modified</th></tr></thead>
      <tbody>
${rows}
${empty}      </tbody>
    </table>
  </body>
</html>`
}

/**
 * Illustrative gzip wire-size model for the file fixtures. It mirrors the
 * compression level trade-off (1 = fast, 6 = default, 9 = smallest) and the
 * fact that gzip adds an 18-byte header/trailer, so tiny files can grow.
 */
const GZIP_PROFILES: Record<string, { low: number; mid: number; high: number }> = {
  'text/plain': { low: 0.085, mid: 0.021, high: 0.014 },
  'text/html': { low: 0.3, mid: 0.18, high: 0.15 },
  'text/css': { low: 0.32, mid: 0.2, high: 0.17 },
  'text/markdown': { low: 0.4, mid: 0.28, high: 0.25 },
  'text/csv': { low: 0.3, mid: 0.18, high: 0.15 },
  'text/xml': { low: 0.22, mid: 0.13, high: 0.11 },
  'application/json': { low: 0.24, mid: 0.14, high: 0.12 },
  'application/javascript': { low: 0.35, mid: 0.22, high: 0.19 },
  'application/xml': { low: 0.22, mid: 0.13, high: 0.11 },
  'image/svg+xml': { low: 0.28, mid: 0.17, high: 0.14 },
  'text/x-c': { low: 0.42, mid: 0.31, high: 0.28 },
}

export function estimateGzipBytes(size: number, mime: string, level: number): number {
  const baseMime = mime.split(';')[0].trim().toLowerCase()
  const profile = GZIP_PROFILES[baseMime]
  if (!profile) return size
  if (size <= 0) return 18
  const effectiveLevel = level <= 0 ? 6 : level
  const ratio = effectiveLevel <= 3 ? profile.low : effectiveLevel <= 6 ? profile.mid : profile.high
  return Math.max(18, Math.round(size * ratio) + 18)
}
