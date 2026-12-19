export type EventRow = { time: string; source: string; destination: string; kind: string; detail: string; tone: 'blue' | 'green' | 'amber' | 'violet' }
export type Control = { id: string; label: string; options: string[]; defaultValue: string; hint: string }
export type Stage = { id: number; title: string; subtitle: string; description: string; port: string; concepts: string[]; events: EventRow[]; controls?: Control[] }

export const stages: Stage[] = [
  { id: 6, title: 'Listener & Connection', subtitle: 'From listening socket to live connection', description: 'A server listens on ports 8001–8003. The client connects, the server accepts, and bytes travel in both directions through the new connection.', port: '8001–8003', concepts: ['listen()', 'accept()', 'recv()', 'send()'], events: [
    { time: '0.000s', source: '127.0.0.1:53142', destination: '127.0.0.1:8001', kind: 'CONNECT', detail: 'Client begins connection request', tone: 'blue' },
    { time: '0.004s', source: 'listener :8001', destination: 'connection', kind: 'ACCEPT', detail: 'New connection accepted', tone: 'green' },
    { time: '0.012s', source: 'client', destination: 'server', kind: 'SEND', detail: 'Hello from the client', tone: 'amber' },
    { time: '0.021s', source: 'server', destination: 'client', kind: 'RECV', detail: 'Server reads 18 bytes', tone: 'violet' },
    { time: '0.028s', source: 'server', destination: 'client', kind: 'SEND', detail: 'Acknowledgement sent', tone: 'amber' },
    { time: '0.037s', source: 'client', destination: 'server', kind: 'RECV', detail: 'Client receives response', tone: 'violet' },
  ]},
  { id: 7, title: 'Core & Loop', subtitle: 'One event loop, many connections', description: 'The core owns the main loop, listeners and active connections. Callback dispatch replaces a repeated file-descriptor search.', port: '8001', concepts: ['event loop', 'callbacks', 'dispatch'], events: [
    { time: '0.000s', source: 'core loop', destination: 'listener :8001', kind: 'POLL', detail: 'Waiting for readiness events', tone: 'blue' },
    { time: '0.008s', source: 'listener :8001', destination: 'core loop', kind: 'READY', detail: 'Readable event dispatched to callback', tone: 'green' },
    { time: '0.013s', source: 'core loop', destination: 'client A', kind: 'ACCEPT', detail: 'Connection callback invoked', tone: 'amber' },
  ]},
  { id: 8, title: 'Non-blocking sockets', subtitle: 'Keep serving while clients wait', description: 'Compare blocking and non-blocking socket behavior. A client that never reads eventually fills the kernel buffer and pushes back on the sender.', port: '8001', concepts: ['O_NONBLOCK', 'EAGAIN', 'write buffer'], events: [], controls: [
    { id: 'mode', label: 'Socket mode', options: ['blocking', 'non-blocking'], defaultValue: 'non-blocking', hint: 'Blocking send stalls the loop; non-blocking keeps serving.' },
    { id: 'reads', label: 'Client reads replies', options: ['reading', 'never reads'], defaultValue: 'reading', hint: 'A client that never reads fills its receive buffer.' },
    { id: 'cap', label: 'write_buff_list cap', options: ['none', 'capped'], defaultValue: 'capped', hint: 'A cap keeps queued memory from growing without bound.' },
  ]},
  { id: 9, title: 'epoll edge-triggered', subtitle: 'Readiness, without the busy loop', description: 'Level-triggered mode keeps reporting a readable connection. Edge-triggered mode reports the transition once, so the handler must drain available data.', port: '8001', concepts: ['epoll', 'EPOLLET', 'drain loop'], events: [], controls: [
    { id: 'trigger', label: 'epoll trigger mode', options: ['level', 'edge (EPOLLET)'], defaultValue: 'edge (EPOLLET)', hint: 'Level mode can repeatedly fire while unread bytes remain.' },
    { id: 'drain', label: 'Accept drain loop', options: ['on', 'off'], defaultValue: 'on', hint: 'With edge mode, drain until EAGAIN to avoid missed clients.' },
  ]},
  { id: 10, title: 'Pipe', subtitle: 'Backpressure moves upstream', description: 'A bounded pipe links a source to a sink. When the sink slows down, the buffer fills until the source must wait.', port: '—', concepts: ['pipe()', 'threshold', 'backpressure'], events: [], controls: [
    { id: 'threshold', label: 'Pipe threshold', options: ['100 KB', '1 MB', '10 MB'], defaultValue: '1 MB', hint: 'The source pauses when buffered bytes pass this threshold.' },
    { id: 'speed', label: 'Sink speed', options: ['fast', 'slow', 'stopped'], defaultValue: 'slow', hint: 'A slower sink makes the pipe fill and applies backpressure.' },
  ]},
  { id: 11, title: 'Upstream', subtitle: 'Two pipes, one proxy', description: 'A local upstream server is reached through a proxy on port 8001. Two opposing pipes relay bytes in each direction.', port: '8001 → 3000', concepts: ['proxy', 'upstream', 'duplex pipe'], events: [
    { time: '0.000s', source: 'client', destination: 'proxy :8001', kind: 'CONNECT', detail: 'Client connects to the proxy', tone: 'blue' },
    { time: '0.006s', source: 'proxy', destination: '127.0.0.1:3000', kind: 'UPSTREAM', detail: 'Proxy opens upstream connection', tone: 'green' },
    { time: '0.014s', source: 'client', destination: 'upstream', kind: 'PIPE', detail: 'Request bytes flow forward', tone: 'amber' },
  ]},
  { id: 12, title: 'File', subtitle: 'A path is a permission boundary', description: 'A file server on port 8002 checks the requested path before opening it. Allowed files flow to the client; denied paths never open.', port: '8002', concepts: ['open()', 'path check', 'E_PERMISSION'], events: [], controls: [
    { id: 'path', label: 'Path given to xps_file_create()', options: ['public/sample.txt', '../secret', 'no others-read'], defaultValue: 'public/sample.txt', hint: 'The path check must pass before the file is opened.' },
  ]},
  { id: 13, title: 'Session', subtitle: 'A small network of sources and sinks', description: 'A session hub routes bytes between five sources and sinks. An upstream failure sets the error flag and closes the session.', port: '8003', concepts: ['session hub', 'sources & sinks', 'flow flags'], events: [], controls: [
    { id: 'upstream', label: 'Upstream server', options: ['running', 'down'], defaultValue: 'running', hint: 'When upstream is down, the session closes with an error flag.' },
  ]},
]

export function simulateEvents(stage: Stage, settings: Record<string, string>): EventRow[] {
  if (!stage.controls?.length) return stage.events
  if (stage.id === 8) {
    const stalled = settings.reads === 'never reads'
    return [
      { time: '0.000s', source: 'client A', destination: 'server', kind: 'CONNECT', detail: 'Socket accepted; event loop continues', tone: 'blue' },
      { time: '0.011s', source: 'server', destination: 'client A', kind: 'SEND', detail: stalled ? 'Reply queued; client is not reading' : 'Reply delivered to client', tone: 'amber' },
      { time: '0.024s', source: 'write_buff_list', destination: 'kernel buffer', kind: stalled ? 'EAGAIN' : 'FLUSH', detail: stalled ? (settings.cap === 'capped' ? 'Queue reaches cap; memory stays flat' : 'Kernel buffer fills; queued memory climbs') : 'Pending bytes flushed; memory stays flat', tone: stalled ? 'violet' : 'green' },
      { time: '0.031s', source: 'server', destination: 'client B', kind: 'ACCEPT', detail: settings.mode === 'blocking' ? 'Loop resumes after blocked send' : 'Non-blocking loop serves another client', tone: 'green' },
    ]
  }
  if (stage.id === 9) {
    const edge = settings.trigger?.startsWith('edge')
    return [
      { time: '0.000s', source: 'socket', destination: 'epoll', kind: 'READABLE', detail: edge ? 'Readiness edge dispatched once' : 'Level readiness remains active', tone: 'blue' },
      { time: '0.008s', source: 'epoll', destination: 'callback', kind: edge ? 'EPOLLET' : 'LEVEL', detail: edge ? 'Callback drains until EAGAIN' : 'Callback will be scheduled again', tone: 'green' },
      { time: '0.017s', source: 'event loop', destination: 'CPU meter', kind: 'IDLE', detail: edge && settings.drain === 'off' ? 'Unread bytes remain; next edge may be missed' : edge ? 'No busy loop; CPU near 0%' : 'Repeated readiness checks; CPU rises', tone: edge && settings.drain === 'on' ? 'green' : 'amber' },
    ]
  }
  if (stage.id === 10) {
    const stopped = settings.speed === 'stopped'
    const ratio = stopped ? '100%' : settings.speed === 'slow' ? '72%' : '18%'
    return [
      { time: '0.000s', source: 'source', destination: 'pipe buffer', kind: 'WRITE', detail: 'Source produces a stream of bytes', tone: 'blue' },
      { time: '0.019s', source: 'pipe buffer', destination: 'sink', kind: 'READ', detail: `${settings.speed} sink consumes buffered data`, tone: 'green' },
      { time: '0.042s', source: 'pipe buffer', destination: 'threshold', kind: ratio, detail: `${ratio} of ${settings.threshold} threshold reached`, tone: stopped ? 'violet' : 'amber' },
      { time: '0.051s', source: 'source', destination: 'event loop', kind: stopped || settings.speed === 'slow' ? 'PAUSE' : 'FLOW', detail: stopped || settings.speed === 'slow' ? 'Backpressure pauses upstream writes' : 'Sink keeps up; source continues', tone: 'amber' },
    ]
  }
  if (stage.id === 12) {
    const denied = settings.path !== 'public/sample.txt'
    return [{ time: '0.000s', source: 'client', destination: 'file :8002', kind: 'REQUEST', detail: `Open requested path: ${settings.path}`, tone: 'blue' }, { time: '0.006s', source: 'path check', destination: 'file server', kind: denied ? 'DENY' : 'ALLOW', detail: denied ? 'Permission check failed; file was not opened' : 'Path is readable; file handle created', tone: denied ? 'violet' : 'green' }, { time: '0.014s', source: 'file server', destination: 'client', kind: denied ? 'E_PERMISSION' : 'STREAM', detail: denied ? 'Request rejected safely' : 'File bytes flow to client', tone: denied ? 'violet' : 'amber' }]
  }
  if (stage.id === 13) {
    const down = settings.upstream === 'down'
    return [{ time: '0.000s', source: 'session hub', destination: 'sources × 5', kind: 'OPEN', detail: 'Session routes connected sources and sinks', tone: 'blue' }, { time: '0.012s', source: 'session hub', destination: 'upstream', kind: down ? 'ERROR' : 'CONNECTED', detail: down ? 'Upstream is unavailable' : 'Upstream connection established', tone: down ? 'violet' : 'green' }, { time: '0.021s', source: 'session hub', destination: 'flow flags', kind: down ? 'CLOSE' : 'FLOW', detail: down ? 'Error flag set; session closes' : 'Bytes continue through the hub', tone: down ? 'amber' : 'blue' }]
  }
  return stage.events
}
