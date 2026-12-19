import {
  type EventRow,
  type GuidedStep,
  type SimulationOutput,
  type StageMeta,
} from './stage-types'
import {
  DEFAULT_XPS_CONFIG,
  buildRuntime,
  decideGzip,
  estimateGzipBytes,
  formatBytes,
  generateDirectoryListing,
  getVirtualEntry,
  ipPolicyReason,
  isIpAllowed,
  listVirtualDirectory,
  parseXpsConfig,
  presetForStage,
  reasonPhrase,
  resolveXpsRequest,
  type XpsRequestInput,
  type XpsResolvedResponse,
} from './config'

/** Append an authored event and return its index for guided steps. */
function addEvent(events: EventRow[], event: Omit<EventRow, 'index'>): number {
  events.push({ index: events.length, ...event })
  return events.length - 1
}

export function getDefaultSettings(stage: StageMeta): Record<string, string> {
  const out: Record<string, string> = {}
  for (const c of stage.controls ?? []) {
    out[c.id] = c.defaultValue
  }
  return out
}

export function runSimulation(stage: StageMeta, settings: Record<string, string>): SimulationOutput {
  const s = { ...getDefaultSettings(stage), ...settings }

  switch (stage.id) {
    case 1:
      return simStage1(s)
    case 6:
      return simStage6()
    case 7:
      return simStage7()
    case 8:
      return simStage8(s)
    case 9:
      return simStage9(s)
    case 10:
      return simStage10(s)
    case 11:
      return simStage11()
    case 12:
      return simStage12(s)
    case 13:
      return simStage13(s)
    case 15:
      return simStage15(s)
    case 16:
      return simStage16(s)
    case 17:
      return simStage17(s)
    case 18:
      return simStage18(s)
    case 19:
      return simStage19(s)
    case 20:
      return simStage20(s)
    default:
      return simStage6()
  }
}

function simStage6(): SimulationOutput {
  return {
    impactTitle: 'Modular multi-port TCP server',
    impactSummary:
      'Three independent xps_listener instances watch ports 8001–8003 inside a single epoll loop. Lookup is still O(n) over global lists — Stage 7 fixes that.',
    impactTone: 'blue',
    metrics: [
      { id: 'listeners', label: 'LISTENERS', value: '3', unit: 'ports', tone: 'blue', provenance: 'model', provenanceNote: 'Ports 8001, 8002, and 8003 defined in Stage 6 main.c.' },
      { id: 'lookup', label: 'FD LOOKUP', value: 'O(n)', sub: 'vector scan', tone: 'amber', provenance: 'model', provenanceNote: 'Stage 6 searches global listeners and connections arrays on every event.' },
      { id: 'payload', label: 'ROUND TRIP', value: '5', unit: 'bytes', sub: '"hello" → "olleh"', tone: 'green', provenance: 'simulated', provenanceNote: 'Illustrative netcat echo trace.' },
      { id: 'mode', label: 'SOCKET I/O', value: 'Blocking', tone: 'neutral', provenance: 'model', provenanceNote: 'Sockets are still blocking in Stage 6.' },
    ],
    events: [
      { index: 0, time: '0.000s', source: 'client:53142', destination: 'listener :8001', kind: 'CONNECT', detail: 'TCP handshake opens to port 8001', size: '66 B', tone: 'blue', activeNodes: ['client', 'l8001'], activeEdges: ['c-l1'], seqFrom: 'client', seqTo: 'l8001', seqLabel: 'SYN → :8001' },
      { index: 1, time: '0.004s', source: 'listener :8001', destination: 'main.c loop', kind: 'EPOLLIN', detail: 'epoll_wait() returns ready listener FD', size: '—', tone: 'blue', activeNodes: ['l8001', 'epoll'], activeEdges: ['l1-ep'], seqFrom: 'l8001', seqTo: 'epoll', seqLabel: 'EPOLLIN (fd=4)' },
      { index: 2, time: '0.007s', source: 'main.c loop', destination: 'xps_connection', kind: 'ACCEPT', detail: 'Vector scan matches :8001 → accept() creates conn FD 7', size: '—', tone: 'green', activeNodes: ['epoll', 'conn'], activeEdges: ['ep-conn'], seqFrom: 'epoll', seqTo: 'conn', seqLabel: 'accept() → fd=7' },
      { index: 3, time: '0.014s', source: 'client:53142', destination: 'xps_connection', kind: 'RECV', detail: 'Server calls recv() → reads "hello"', size: '5 B', tone: 'amber', activeNodes: ['client', 'conn'], activeEdges: ['conn-c'], seqFrom: 'client', seqTo: 'conn', seqLabel: 'recv("hello")' },
      { index: 4, time: '0.019s', source: 'xps_connection', destination: 'client:53142', kind: 'SEND', detail: 'String reversed in place → send("olleh")', size: '5 B', tone: 'violet', activeNodes: ['conn', 'client'], activeEdges: ['conn-c'], seqFrom: 'conn', seqTo: 'client', seqLabel: 'send("olleh")' },
    ],
    steps: [
      { id: 's6-1', shortLabel: 'Connect', badge: 'TCP', badgeTone: 'blue', title: 'Client connects to port 8001', body: 'Three xps_listener instances sit bound to 8001, 8002, and 8003. A netcat client opens a TCP connection to :8001 while :8002 and :8003 wait in parallel.', eventIndex: 0 },
      { id: 's6-2', shortLabel: 'Notify', badge: 'EPOLL', badgeTone: 'blue', title: 'epoll wakes main.c', body: 'The kernel flags listener FD 4 as readable (EPOLLIN). Because Stage 6 only stores raw FDs, main.c must scan global vectors to identify which listener fired.', eventIndex: 1 },
      { id: 's6-3', shortLabel: 'Accept', badge: 'CREATE', badgeTone: 'green', title: 'accept() spawns xps_connection', body: 'xps_listener_connection_handler() calls accept() and wraps the new socket in an xps_connection_t struct, attaching it back to epoll.', callout: 'Tip: Listener keeps running on :8001 so other clients can connect concurrently.', eventIndex: 2 },
      { id: 's6-4', shortLabel: 'Recv', badge: 'DATA', badgeTone: 'amber', title: 'Read incoming bytes', body: 'When the client sends "hello", xps_connection_read_handler() calls recv() and copies the payload into a user-space buffer.', eventIndex: 3 },
      { id: 's6-5', shortLabel: 'Reply', badge: 'ECHO', badgeTone: 'violet', title: 'Reverse & send back', body: 'The buffer is reversed to "olleh" and written back over the same connection socket with send().', eventIndex: 4 },
    ],
    nodeStates: {
      client: { status: 'active' },
      l8001: { status: 'healthy', badge: 'listening' },
      l8002: { status: 'idle', badge: 'idle' },
      l8003: { status: 'idle', badge: 'idle' },
      epoll: { status: 'busy', badge: 'O(n) scan' },
      conn: { status: 'healthy', badge: 'fd=7' },
    },
    edgeStates: {
      'c-l1': { status: 'flowing', tone: 'blue' },
      'l1-ep': { status: 'flowing', tone: 'blue' },
      'l2-ep': { status: 'idle' },
      'l3-ep': { status: 'idle' },
      'ep-conn': { status: 'flowing', tone: 'green' },
      'conn-c': { status: 'flowing', tone: 'amber' },
    },
  }
}

function simStage7(): SimulationOutput {
  return {
    impactTitle: 'O(1) callback dispatch via e.data.ptr',
    impactSummary:
      'xps_core_t owns the event loop, listeners, and connections in one hub. Every epoll_event carries a loop_event_t pointer so dispatch jumps straight to read_cb(ptr) with zero scanning.',
    impactTone: 'green',
    metrics: [
      { id: 'lookup', label: 'FD DISPATCH', value: 'O(1)', sub: 'e.data.ptr', tone: 'green', provenance: 'model', provenanceNote: 'Direct pointer cast replaces the Stage 6 linear vector search.' },
      { id: 'ownership', label: 'CORE HUB', value: '1 : 1', sub: 'core ↔ loop', tone: 'blue', provenance: 'model', provenanceNote: 'Every xps_core_t owns exactly one xps_loop_t.' },
      { id: 'globals', label: 'GLOBAL VARS', value: '0', sub: 'moved to core', tone: 'green', provenance: 'model', provenanceNote: 'Listeners and connections live inside xps_core_t.' },
      { id: 'trap', label: 'SEND MODE', value: 'Blocking', sub: 'stalls in Exp #1', tone: 'amber', provenance: 'model', provenanceNote: 'Stage 7 Experiment #1 shows blocking send() freezes the loop.' },
    ],
    events: [
      { index: 0, time: '0.000s', source: 'xps_core_t', destination: 'xps_loop_t', kind: 'ATTACH', detail: 'Core creates loop and attaches listener with loop_event_t', size: '24 B', tone: 'amber', activeNodes: ['core', 'loop', 'listener'], activeEdges: ['core-loop', 'l-loop'], seqFrom: 'core', seqTo: 'loop', seqLabel: 'xps_loop_attach()' },
      { index: 1, time: '0.005s', source: 'client A', destination: 'listener :8001', kind: 'CONNECT', detail: 'Incoming TCP connection hits listener socket', size: '66 B', tone: 'blue', activeNodes: ['client', 'listener'], activeEdges: ['c-l'], seqFrom: 'client', seqTo: 'listener', seqLabel: 'connect :8001' },
      { index: 2, time: '0.008s', source: 'xps_loop_t', destination: 'loop_event_t', kind: 'CAST', detail: 'epoll_wait() yields e.data.ptr → cast to loop_event_t*', size: '8 B', tone: 'green', activeNodes: ['loop', 'event'], activeEdges: ['loop-ev'], seqFrom: 'loop', seqTo: 'event', seqLabel: 'data.ptr → read_cb' },
      { index: 3, time: '0.011s', source: 'loop_event_t', destination: 'xps_connection', kind: 'CALLBACK', detail: 'Invokes connection_read_handler(event->ptr) directly', size: '—', tone: 'violet', activeNodes: ['event', 'conn'], activeEdges: ['ev-conn'], seqFrom: 'event', seqTo: 'conn', seqLabel: 'read_cb(ptr)' },
    ],
    steps: [
      { id: 's7-1', shortLabel: 'Core owns', badge: 'ARCH', badgeTone: 'amber', title: 'One core owns every module', body: 'xps_core_t eliminates global variables by holding the loop, listeners list, and connections list. Destroying core gracefully tears down the entire server.', eventIndex: 0 },
      { id: 's7-2', shortLabel: 'Connect', badge: 'TCP', badgeTone: 'blue', title: 'Client hits listener :8001', body: 'Listener registers a loop_event_t containing its FD, callback pointer, and instance pointer during xps_listener_create().', eventIndex: 1 },
      { id: 's7-3', shortLabel: 'O(1) Cast', badge: 'FAST', badgeTone: 'green', title: 'Direct pointer cast replaces search', body: 'When epoll_wait() returns, xps_loop_run() reads event = e.data.ptr directly. No matter how many thousands of clients connect, dispatch stays constant time.', eventIndex: 2 },
      { id: 's7-4', shortLabel: 'Callback', badge: 'DISPATCH', badgeTone: 'violet', title: 'Handler fires immediately', body: 'event->read_cb(event->ptr) runs connection_read_handler(). Next problem: if send() blocks on a huge file, this single thread freezes completely.', callout: 'Open Stage 8 next to watch blocking send() stall Client B!', eventIndex: 3 },
    ],
    nodeStates: {
      client: { status: 'active' },
      listener: { status: 'healthy', badge: 'attached' },
      core: { status: 'active', badge: 'owner' },
      loop: { status: 'healthy', badge: 'O(1)' },
      event: { status: 'healthy', badge: 'data.ptr' },
      conn: { status: 'healthy', badge: 'callback' },
    },
    edgeStates: {
      'c-l': { status: 'flowing', tone: 'blue' },
      'l-loop': { status: 'flowing', tone: 'blue' },
      'core-loop': { status: 'flowing', tone: 'amber' },
      'core-conn': { status: 'idle' },
      'loop-ev': { status: 'flowing', tone: 'green' },
      'ev-conn': { status: 'flowing', tone: 'violet' },
    },
  }
}

function simStage8(s: Record<string, string>): SimulationOutput {
  const blocking = s.mode === 'blocking'
  const neverReads = s.reads === 'never reads'
  const capped = s.cap === 'capped'

  const frozen = blocking && neverReads
  const memLeak = !blocking && neverReads && !capped
  const bandAid = !blocking && neverReads && capped

  const cpu = frozen ? 2 : memLeak ? 96 : bandAid ? 91 : 45
  const memMB = frozen ? 4 : memLeak ? 840 : bandAid ? 1.0 : 0.2
  const memSeries = frozen
    ? [4, 4, 4, 4, 4, 4, 4, 4]
    : memLeak
      ? [2, 34, 98, 190, 320, 490, 665, 840]
      : bandAid
        ? [0.2, 0.5, 0.8, 1.0, 1.0, 1.0, 1.0, 1.0]
        : [0.2, 0.3, 0.2, 0.3, 0.2, 0.2, 0.2, 0.2]
  const cpuSeries = frozen
    ? [18, 12, 0, 0, 0, 0, 0, 2]
    : memLeak
      ? [32, 65, 88, 94, 96, 95, 97, 96]
      : bandAid
        ? [30, 60, 82, 89, 91, 90, 92, 91]
        : [22, 48, 40, 44, 46, 45, 43, 45]

  const fillRatio = frozen ? 1 : memLeak ? 1 : bandAid ? 1 : 0.14

  return {
    impactTitle: frozen
      ? 'Loop frozen! Client B is starved'
      : memLeak
        ? 'Unbounded write_buff_list climbs toward OOM'
        : bandAid
          ? 'Band-aid cap holds RAM flat at 1 MB'
          : 'Smooth non-blocking delivery',
    impactSummary: frozen
      ? 'Client A stopped calling recv(), so SO_SNDBUF filled up. A blocking send() halts the single thread — Client B cannot even connect.'
      : memLeak
        ? 'O_NONBLOCK returns EAGAIN instead of freezing, so Client B works! But reversed replies keep piling into write_buff_list without any limit.'
        : bandAid
          ? 'Stopping reads when write_buff_list hits 1 MB flattens memory growth — though CPU still spins on level-triggered EPOLLOUT until Stage 9.'
          : 'Both clients read replies promptly. The kernel send buffer drains cleanly and queued memory stays tiny.',
    impactTone: frozen ? 'red' : memLeak ? 'amber' : bandAid ? 'blue' : 'green',
    cpuSeries,
    memSeries,
    bufferFill: { used: memMB, limit: capped ? 1 : 1024, unit: 'MB', blocked: frozen || bandAid },
    metrics: [
      { id: 'cpu', label: 'CPU USAGE', value: `${cpu}%`, sub: frozen ? 'blocked in kernel' : 'single core', tone: cpu > 85 ? 'red' : cpu > 40 ? 'amber' : 'green', provenance: 'simulated', provenanceNote: 'Illustrative tick model mirroring eXpServer Stage 8 htop experiments.', barPercent: cpu },
      { id: 'mem', label: 'WRITE QUEUE', value: memLeak ? '840' : bandAid ? '1.0' : memMB.toFixed(1), unit: 'MB', sub: memLeak ? 'climbing fast!' : capped ? 'capped at 1 MB' : 'steady', tone: memLeak ? 'red' : bandAid ? 'amber' : 'green', provenance: 'simulated', provenanceNote: 'Modeled user-space write_buff_list growth while Client A never calls recv().', barPercent: memLeak ? 92 : bandAid ? 100 : 12 },
      { id: 'clientB', label: 'CLIENT B', value: frozen ? 'STALLED' : 'SERVED', sub: frozen ? 'timeout' : '2 ms latency', tone: frozen ? 'red' : 'green', provenance: 'model', provenanceNote: 'Single-threaded blocking send() prevents accept/recv on other sockets.' },
      { id: 'errno', label: 'SEND() RESULT', value: frozen ? 'BLOCKS' : neverReads ? 'EAGAIN' : 'OK', tone: frozen ? 'red' : neverReads ? 'amber' : 'green', provenance: 'model', provenanceNote: 'Expected POSIX socket behavior for blocking vs O_NONBLOCK.' },
    ],
    events: [
      { index: 0, time: '0.000s', source: 'client A', destination: 'event loop', kind: 'UPLOAD', detail: neverReads ? 'Client A sends huge stream without reading replies' : 'Client A sends data and reads responses', size: '64 KB', tone: 'blue', activeNodes: ['clientA', 'loop'], activeEdges: ['a-loop'], seqFrom: 'clientA', seqTo: 'loop', seqLabel: 'send() 64 KB' },
      { index: 1, time: '0.012s', source: 'event loop', destination: 'kernel buf', kind: neverReads ? (blocking ? 'BLOCKED' : 'EAGAIN') : 'FLUSH', detail: frozen ? 'SO_SNDBUF full — send() blocks entire thread!' : neverReads ? 'SO_SNDBUF full — non-blocking send() returns EAGAIN' : 'Kernel accepts bytes cleanly', size: '—', tone: frozen ? 'red' : neverReads ? 'amber' : 'green', activeNodes: ['loop', 'kbuf'], activeEdges: ['q-kbuf'], seqFrom: 'loop', seqTo: 'kbuf', seqLabel: frozen ? 'send() HANGS' : neverReads ? 'EAGAIN' : 'send() OK' },
      { index: 2, time: '0.025s', source: 'write_buff_list', destination: 'RAM', kind: memLeak ? 'GROW' : bandAid ? 'CAP HIT' : 'DRAIN', detail: frozen ? 'Loop never reaches next epoll_wait()' : memLeak ? 'Unbounded queue climbs to 840 MB!' : bandAid ? 'Queue hits 1 MB cap; reads paused (RAM flat)' : 'Queue drains back to 0.2 MB', size: memLeak ? '+120 MB' : bandAid ? '1.0 MB' : '0 KB', tone: memLeak ? 'red' : bandAid ? 'amber' : 'green', activeNodes: ['queue'], activeEdges: ['loop-q'], seqFrom: 'loop', seqTo: 'queue', seqLabel: memLeak ? 'append (840 MB!)' : bandAid ? 'CAP → stop read' : 'clear()' },
      { index: 3, time: '0.038s', source: 'client B', destination: 'event loop', kind: frozen ? 'STARVED' : 'SERVED', detail: frozen ? 'Client B waits indefinitely behind blocked send()' : 'Non-blocking loop answers Client B immediately', size: frozen ? '0 B' : '18 B', tone: frozen ? 'red' : 'green', activeNodes: ['clientB', 'loop'], activeEdges: ['b-loop'], seqFrom: 'clientB', seqTo: 'loop', seqLabel: frozen ? 'waiting...' : '200 OK / echo' },
    ],
    steps: [
      { id: 's8-1', shortLabel: 'Flood', badge: 'TRAFFIC', badgeTone: 'blue', title: 'Client A stops reading replies', body: neverReads ? 'Like sender.c in Stage 7–8, Client A keeps uploading without calling recv(). Its TCP receive window shrinks to zero.' : 'Client A reads every reply promptly, so backpressure never builds up.', eventIndex: 0 },
      { id: 's8-2', shortLabel: 'Kernel full', badge: frozen ? 'BUG' : neverReads ? 'EAGAIN' : 'OK', badgeTone: frozen ? 'red' : neverReads ? 'amber' : 'green', title: frozen ? 'Blocking send() freezes everything' : neverReads ? 'O_NONBLOCK returns EAGAIN immediately' : 'Kernel buffer flushes normally', body: frozen ? 'When SO_SNDBUF fills up, blocking send() puts the entire eXpServer process to sleep.' : neverReads ? 'With O_NONBLOCK enabled, send() refuses to wait and returns -1 with errno = EAGAIN.' : 'Kernel copies reply bytes to the wire immediately with no queuing.', eventIndex: 1 },
      { id: 's8-3', shortLabel: 'Queue', badge: memLeak ? 'OOM RISK' : bandAid ? 'CAPPED' : 'FLAT', badgeTone: memLeak ? 'red' : bandAid ? 'amber' : 'green', title: memLeak ? 'Memory climbs without bound' : bandAid ? 'Manual cap stops growth at 1 MB' : 'write_buff_list stays empty', body: memLeak ? 'Without a limit on write_buff_list, every incoming chunk appends more reversed bytes to RAM until the OS kills the process.' : bandAid ? 'Checking write_buff_list->len keeps memory flat — a temporary band-aid until Stage 10 introduces xps_pipe.' : 'Bytes leave the server as fast as they arrive.', eventIndex: 2 },
      { id: 's8-4', shortLabel: 'Client B', badge: frozen ? 'STALLED' : 'ALIVE', badgeTone: frozen ? 'red' : 'green', title: frozen ? 'Other clients are collateral damage' : 'Client B stays fast and responsive', body: frozen ? 'Because eXpServer is single-threaded, one slow client blocks every other user on the server.' : 'Flip Socket mode to "Blocking" above to watch Client B freeze instantly!', callout: 'Next: even when non-blocking works, idle EPOLLOUT still burns ~96% CPU. Fix it in Stage 9!', eventIndex: 3 },
    ],
    nodeStates: {
      clientA: { status: neverReads ? 'busy' : 'active', badge: neverReads ? 'no recv()' : 'reading' },
      clientB: { status: frozen ? 'error' : 'healthy', badge: frozen ? 'STARVED' : '2 ms OK' },
      loop: { status: frozen ? 'error' : 'active', badge: frozen ? 'BLOCKED' : 'non-block' },
      queue: { status: memLeak ? 'error' : bandAid ? 'blocked' : 'healthy', badge: memLeak ? 'NO CAP!' : bandAid ? 'CAP 1 MB' : 'clean', fillRatio, fillLabel: memLeak ? '840 MB ↑' : bandAid ? '1.0 / 1.0 MB' : '0.2 MB' },
      kbuf: { status: neverReads ? 'blocked' : 'healthy', badge: neverReads ? 'FULL' : 'flowing', fillRatio: neverReads ? 1 : 0.25 },
    },
    edgeStates: {
      'a-loop': { status: neverReads ? 'flooding' : 'flowing', tone: 'blue' },
      'b-loop': { status: frozen ? 'error' : 'flowing', tone: frozen ? 'red' : 'green' },
      'loop-q': { status: frozen ? 'stalled' : memLeak ? 'flooding' : bandAid ? 'blocked' : 'flowing', tone: memLeak ? 'red' : 'amber' },
      'q-kbuf': { status: frozen ? 'error' : neverReads ? 'stalled' : 'flowing', tone: frozen ? 'red' : neverReads ? 'amber' : 'green' },
      'kbuf-a': { status: neverReads ? 'blocked' : 'flowing', tone: 'blue' },
    },
  }
}

function simStage9(s: Record<string, string>): SimulationOutput {
  const edge = s.trigger.startsWith('edge')
  const drainOn = s.drain === 'on'

  const spinBug = !edge
  const missedClients = edge && !drainOn
  const accepted = missedClients ? 1 : 5
  const missed = 5 - accepted
  const cpu = spinBug ? 98 : 1
  const timeout = spinBug ? '0 ms' : '-1 (sleep)'
  const firesPerSec = spinBug ? '142,000/s' : '1 (once)'

  return {
    impactTitle: spinBug
      ? 'Level-triggered EPOLLOUT pins CPU at ~98%'
      : missedClients
        ? `Edge mode without drain loop drops ${missed}/5 clients!`
        : 'EPOLLET + drain loop: ~1% CPU and 5/5 accepted',
    impactSummary: spinBug
      ? 'An idle TCP socket always has an empty send buffer, so level-triggered epoll keeps firing EPOLLOUT nonstop — burning a full CPU core doing nothing.'
      : missedClients
        ? 'EPOLLET notifies only ONCE when 5 clients arrive together. Calling accept() only once strands the other 4 clients in the kernel accept queue forever.'
        : 'epoll_wait(-1) sleeps peacefully at ~1% CPU when idle, and the while(1) accept loop drains all 5 burst connections until EAGAIN.',
    impactTone: spinBug ? 'red' : missedClients ? 'amber' : 'green',
    cpuSeries: spinBug ? [94, 97, 98, 99, 98, 99, 98, 98] : [18, 6, 1, 1, 0, 1, 1, 1],
    metrics: [
      { id: 'cpu', label: 'IDLE CPU', value: `${cpu}%`, sub: spinBug ? 'busy loop!' : 'sleeping', tone: spinBug ? 'red' : 'green', provenance: 'simulated', provenanceNote: 'Matches htop observation in eXpServer Stage 8 Exp #1 vs Stage 9 Exp #1.', barPercent: cpu },
      { id: 'timeout', label: 'EPOLL_WAIT', value: timeout, sub: spinBug ? 'never blocks' : 'blocks until I/O', tone: spinBug ? 'amber' : 'green', provenance: 'model', provenanceNote: 'handle_connections() passes 0 if ready flags exist, else -1.' },
      { id: 'fires', label: 'EPOLLOUT FIRES', value: firesPerSec, tone: spinBug ? 'red' : 'green', provenance: 'simulated', provenanceNote: 'Illustrative wake-up rate for a single idle socket.' },
      { id: 'accept', label: 'BURST ACCEPTED', value: `${accepted} / 5`, sub: missed > 0 ? `${missed} stranded!` : 'all drained', tone: missed > 0 ? 'red' : 'green', provenance: 'model', provenanceNote: '5 simultaneous SYNs with EPOLLET and single accept() vs while(1) until EAGAIN.' },
    ],
    events: [
      { index: 0, time: '0.000s', source: '5 clients', destination: 'epoll', kind: 'BURST', detail: '5 clients connect simultaneously to :8001', size: '5× SYN', tone: 'blue', activeNodes: ['burst', 'epoll'], activeEdges: ['b-ep'], seqFrom: 'burst', seqTo: 'epoll', seqLabel: '5× SYN arrive' },
      { index: 1, time: '0.002s', source: 'epoll', destination: 'listener', kind: edge ? 'EPOLLET' : 'LEVEL', detail: edge ? 'Single edge notification dispatched for listener FD' : 'Level mode reports FD readable continuously', size: '1 evt', tone: edge ? 'green' : 'amber', activeNodes: ['epoll', 'listener'], activeEdges: ['b-ls'], seqFrom: 'epoll', seqTo: 'listener', seqLabel: edge ? '1× edge event' : 'repeated EPOLLIN' },
      { index: 2, time: '0.005s', source: 'listener', destination: 'handle_connections', kind: missed > 0 ? 'MISSED 4' : 'DRAINED', detail: drainOn ? 'while(1) accept() drains all 5 FDs until EAGAIN' : 'Single accept() pops 1 client — 4 stuck in queue!', size: `${accepted} FDs`, tone: missed > 0 ? 'red' : 'green', activeNodes: ['listener', 'flags'], activeEdges: ['ls-fl'], seqFrom: 'listener', seqTo: 'flags', seqLabel: drainOn ? '5× accept() + EAGAIN' : '1× accept() ONLY' },
      { index: 3, time: '0.015s', source: 'handle_connections', destination: 'CPU core', kind: spinBug ? 'SPIN 98%' : 'SLEEP', detail: spinBug ? 'Idle socket keeps firing EPOLLOUT → 98% CPU spin' : 'No flags ready → epoll_wait(-1) sleeps at ~1% CPU', size: spinBug ? '142k/s' : '0/s', tone: spinBug ? 'red' : 'green', activeNodes: ['flags', 'cpu'], activeEdges: ['ep-fl', 'fl-cpu'], seqFrom: 'flags', seqTo: 'cpu', seqLabel: spinBug ? 'EPOLLOUT loop!' : 'epoll_wait(timeout=-1)' },
    ],
    steps: [
      { id: 's9-1', shortLabel: 'Burst', badge: 'SYN', badgeTone: 'blue', title: '5 clients arrive at once', body: 'When multiple clients hit port 8001 in the same millisecond, they queue up inside the kernel accept backlog.', eventIndex: 0 },
      { id: 's9-2', shortLabel: 'Trigger', badge: edge ? 'EPOLLET' : 'LEVEL', badgeTone: edge ? 'green' : 'amber', title: edge ? 'Edge fires once per transition' : 'Level keeps shouting "ready!"', body: edge ? 'EPOLLET notifies eXpServer only when the FD transitions from empty to readable — silence afterwards.' : 'Level-triggered epoll repeats the alert on every single loop iteration as long as the buffer is ready.', eventIndex: 1 },
      { id: 's9-3', shortLabel: 'Drain', badge: missed > 0 ? 'DROPPED' : 'EAGAIN', badgeTone: missed > 0 ? 'red' : 'green', title: missed > 0 ? '4 clients vanish in the backlog!' : 'Drain loop accepts every client', body: missed > 0 ? 'With drain loop OFF under EPOLLET, the remaining 4 clients never trigger a second edge event. They hang forever!' : 'Calling accept() inside while(1) until errno == EAGAIN empties the backlog completely.', callout: 'Try toggling "Accept drain loop" OFF while in Edge mode to see the bug firsthand.', eventIndex: 2 },
      { id: 's9-4', shortLabel: 'CPU', badge: spinBug ? '98% CPU' : '1% CPU', badgeTone: spinBug ? 'red' : 'green', title: spinBug ? 'Idle connection pins a CPU core' : 'epoll_wait(-1) drops CPU to ~1%', body: spinBug ? 'Even with zero traffic, an empty send buffer is "writable", causing EPOLLOUT to spin 142,000 times a second.' : 'When read_ready & write_ready are false, handle_connections() returns false and epoll_wait() sleeps cleanly.', eventIndex: 3 },
    ],
    nodeStates: {
      burst: { status: missed > 0 ? 'error' : 'active', badge: missed > 0 ? `${missed} stuck` : '5/5 ok' },
      epoll: { status: spinBug ? 'error' : 'healthy', badge: edge ? 'EPOLLET' : 'LEVEL' },
      listener: { status: missed > 0 ? 'error' : 'healthy', badge: drainOn ? 'while(1)' : '1× only' },
      flags: { status: spinBug ? 'busy' : 'healthy', badge: spinBug ? 't = 0' : 't = -1' },
      cpu: { status: spinBug ? 'error' : 'healthy', badge: `${cpu}% CPU`, fillRatio: cpu / 100, fillLabel: `${cpu}%` },
    },
    edgeStates: {
      'b-ep': { status: 'flowing', tone: 'blue' },
      'b-ls': { status: missed > 0 ? 'error' : 'flowing', tone: missed > 0 ? 'red' : 'green' },
      'ep-fl': { status: spinBug ? 'flooding' : 'flowing', tone: spinBug ? 'red' : 'green' },
      'ls-fl': { status: missed > 0 ? 'stalled' : 'flowing', tone: missed > 0 ? 'red' : 'green' },
      'fl-cpu': { status: spinBug ? 'flooding' : 'idle', tone: spinBug ? 'red' : 'green' },
    },
  }
}

function simStage10(s: Record<string, string>): SimulationOutput {
  const threshMap: Record<string, number> = { '100 KB': 0.1, '1 MB': 1, '10 MB': 10 }
  const threshMB = threshMap[s.threshold] ?? 1
  const fast = s.speed === 'fast'
  const slow = s.speed === 'slow'
  const stopped = s.speed === 'stopped'

  const pct = fast ? 18 : slow ? 84 : 100
  const usedMB = Number(((threshMB * pct) / 100).toFixed(2))
  const writable = pct < 100
  const readable = pct > 0

  return {
    impactTitle: stopped
      ? `Backpressure engaged — source paused at ${s.threshold}`
      : slow
        ? `Pipe filling (${pct}% of ${s.threshold}); sink lags behind`
        : `Pipe healthy (${pct}% of ${s.threshold}); steady flow`,
    impactSummary: stopped
      ? `The sink stopped reading, so buff_list reached buff_thresh (${s.threshold}). xps_pipe_is_writable() returns false and pauses the source — RAM stays flat!`
      : slow
        ? `Incoming bytes arrive faster than the slow sink drains them. Once buffered bytes cross ${s.threshold}, backpressure automatically pauses reads.`
        : 'The fast sink drains every chunk immediately. Memory stays minimal and handle_pipes() yields cleanly to epoll_wait(-1).',
    impactTone: stopped ? 'red' : slow ? 'amber' : 'green',
    bufferFill: { used: usedMB, limit: threshMB, unit: 'MB', blocked: !writable },
    memSeries: fast
      ? [0.1, 0.2, 0.18, 0.19, 0.17, 0.18, 0.18, 0.18]
      : slow
        ? [0.1, 0.28, 0.45, 0.58, 0.69, 0.77, 0.82, 0.84].map((x) => Number((x * threshMB).toFixed(2)))
        : [0.2, 0.45, 0.75, 1, 1, 1, 1, 1].map((x) => Number((x * threshMB).toFixed(2))),
    metrics: [
      { id: 'fill', label: 'PIPE FILL', value: `${pct}%`, sub: `${usedMB} / ${threshMB} MB`, tone: stopped ? 'red' : slow ? 'amber' : 'green', provenance: 'simulated', provenanceNote: 'buff_list->len relative to selected buff_thresh.', barPercent: pct },
      { id: 'writable', label: 'IS_WRITABLE', value: writable ? 'TRUE' : 'FALSE', sub: writable ? 'source active' : 'source paused', tone: writable ? 'green' : 'red', provenance: 'model', provenanceNote: 'xps_pipe_is_writable() checks buff_list->len < buff_thresh.' },
      { id: 'readable', label: 'IS_READABLE', value: readable ? 'TRUE' : 'FALSE', sub: 'len > 0', tone: 'blue', provenance: 'model', provenanceNote: 'xps_pipe_is_readable() checks buff_list->len > 0.' },
      { id: 'ram', label: 'MAX MEMORY', value: s.threshold, sub: 'flat ceiling', tone: 'green', provenance: 'model', provenanceNote: 'Unlike unbounded write_buff_list in Stage 8, RAM cannot exceed buff_thresh.' },
    ],
    events: [
      { index: 0, time: '0.000s', source: 'source', destination: 'xps_pipe', kind: 'WRITE', detail: 'connection_source_handler() calls xps_pipe_source_write()', size: '64 KB', tone: 'blue', activeNodes: ['source', 'pipe'], activeEdges: ['src-pipe'], seqFrom: 'source', seqTo: 'pipe', seqLabel: 'pipe_source_write()' },
      { index: 1, time: '0.015s', source: 'xps_pipe', destination: 'sink', kind: stopped ? 'STALLED' : 'READ', detail: stopped ? 'Sink stopped — zero bytes drained from buff_list' : `${s.speed} sink drains chunks via xps_pipe_sink_read()`, size: stopped ? '0 KB' : fast ? '64 KB' : '16 KB', tone: stopped ? 'red' : 'green', activeNodes: ['pipe', 'sink'], activeEdges: ['pipe-sink'], seqFrom: 'pipe', seqTo: 'sink', seqLabel: stopped ? 'sink not ready' : 'sink_read()' },
      { index: 2, time: '0.029s', source: 'xps_pipe', destination: 'buff_thresh', kind: `${pct}%`, detail: `Buffer reaches ${usedMB} MB of ${s.threshold} threshold`, size: `${usedMB} MB`, tone: stopped ? 'red' : slow ? 'amber' : 'green', activeNodes: ['pipe'], activeEdges: [], seqFrom: 'pipe', seqTo: 'pipe', seqLabel: `len=${usedMB}MB (${pct}%)` },
      { index: 3, time: '0.042s', source: 'xps_pipe', destination: 'source', kind: writable ? 'FLOW' : 'PAUSE', detail: writable ? 'len < buff_thresh → source continues reading' : 'Backpressure! Source pauses until sink clears space', size: '—', tone: writable ? 'green' : 'red', activeNodes: ['pipe', 'source'], activeEdges: ['bp-sig'], seqFrom: 'pipe', seqTo: 'source', seqLabel: writable ? 'is_writable = true' : 'BACKPRESSURE STOP' },
    ],
    steps: [
      { id: 's10-1', shortLabel: 'Write', badge: 'SOURCE', badgeTone: 'blue', title: 'Source pushes bytes into pipe', body: 'xps_pipe decouples the reader from the writer. connection_source_handler() recv()s data and appends it to pipe->buff_list.', eventIndex: 0 },
      { id: 's10-2', shortLabel: 'Drain', badge: stopped ? 'STOPPED' : 'SINK', badgeTone: stopped ? 'red' : 'green', title: stopped ? 'Sink stops consuming bytes' : `Sink drains at ${s.speed} speed`, body: stopped ? 'Just like a slow or stalled client, nothing leaves buff_list.' : 'connection_sink_handler() calls xps_pipe_sink_read(), send()s downstream, and clears sent bytes.', eventIndex: 1 },
      { id: 's10-3', shortLabel: 'Threshold', badge: `${pct}% FULL`, badgeTone: stopped ? 'red' : slow ? 'amber' : 'green', title: `Fill bar hits ${usedMB} / ${threshMB} MB`, body: `The pipe enforces a hard ceiling of ${s.threshold}. Watch how picking 100 KB vs 10 MB trades memory footprint against burst absorption.`, eventIndex: 2 },
      { id: 's10-4', shortLabel: 'Backpressure', badge: writable ? 'OPEN' : 'PAUSED', badgeTone: writable ? 'green' : 'red', title: writable ? 'Flow continues smoothly' : 'Source pauses — memory stays flat!', body: writable ? 'Because len < buff_thresh, xps_pipe_is_writable() stays true.' : 'The instant len hits buff_thresh, the loop stops firing source_handler(). Zero unbounded growth!', eventIndex: 3 },
    ],
    nodeStates: {
      source: { status: writable ? 'active' : 'blocked', badge: writable ? 'reading' : 'PAUSED' },
      pipe: { status: stopped ? 'error' : slow ? 'busy' : 'healthy', badge: `${pct}%`, fillRatio: pct / 100, fillLabel: `${usedMB} / ${threshMB} MB` },
      sink: { status: stopped ? 'error' : slow ? 'busy' : 'healthy', badge: s.speed },
    },
    edgeStates: {
      'src-pipe': { status: writable ? 'flowing' : 'blocked', tone: 'blue' },
      'pipe-sink': { status: stopped ? 'error' : 'flowing', tone: stopped ? 'red' : 'green' },
      'bp-sig': { status: writable ? 'idle' : 'flooding', tone: 'red' },
    },
  }
}

function simStage11(): SimulationOutput {
  return {
    impactTitle: 'Full-duplex reverse proxy with two pipes',
    impactSummary:
      'Port 8001 opens a non-blocking socket to 127.0.0.1:3000 via xps_upstream_create(). Two opposing xps_pipe instances move request and response bytes with independent backpressure.',
    impactTone: 'green',
    metrics: [
      { id: 'route', label: 'PROXY ROUTE', value: '8001 → 3000', tone: 'blue', provenance: 'model', provenanceNote: 'Hardcoded upstream mapping in Stage 11 listener_connection_handler().' },
      { id: 'pipes', label: 'ACTIVE PIPES', value: '2', sub: 'full duplex', tone: 'green', provenance: 'model', provenanceNote: 'One request pipe + one response pipe per proxied client.' },
      { id: 'connect', label: 'CONNECT()', value: 'EINPROGRESS', sub: 'non-blocking', tone: 'amber', provenance: 'model', provenanceNote: 'Non-blocking upstream connect() completes asynchronously.' },
      { id: 'backend', label: 'UPSTREAM', value: 'Python HTTP', sub: ':3000', tone: 'violet', provenance: 'model', provenanceNote: 'python -m http.server 3000 used in Stage 11 Milestone #1.' },
    ],
    events: [
      { index: 0, time: '0.000s', source: 'client', destination: 'proxy :8001', kind: 'CONNECT', detail: 'Client connects to eXpServer listener on port 8001', size: '66 B', tone: 'blue', activeNodes: ['client', 'proxy'], activeEdges: ['c-p'], seqFrom: 'client', seqTo: 'proxy', seqLabel: 'GET / :8001' },
      { index: 1, time: '0.005s', source: 'proxy :8001', destination: 'upstream :3000', kind: 'EINPROGRESS', detail: 'xps_upstream_create() opens non-blocking socket to 127.0.0.1:3000', size: '—', tone: 'blue', activeNodes: ['proxy', 'upstream'], activeEdges: ['p-pr', 'pr-u'], seqFrom: 'proxy', seqTo: 'upstream', seqLabel: 'connect(127.0.0.1:3000)' },
      { index: 2, time: '0.011s', source: 'proxy :8001', destination: 'request pipe', kind: 'PIPE →', detail: 'Request pipe wires client->source to upstream->sink', size: '84 B', tone: 'amber', activeNodes: ['proxy', 'pipeReq', 'upstream'], activeEdges: ['p-pr', 'pr-u'], seqFrom: 'pipeReq', seqTo: 'upstream', seqLabel: 'client.src → up.sink' },
      { index: 3, time: '0.024s', source: 'upstream :3000', destination: 'response pipe', kind: '← PIPE', detail: 'Response pipe streams HTTP 200 back from upstream->source to client->sink', size: '1.4 KB', tone: 'violet', activeNodes: ['upstream', 'pipeRes', 'proxy', 'client'], activeEdges: ['u-ps', 'ps-p', 'c-p'], seqFrom: 'upstream', seqTo: 'client', seqLabel: 'up.src → client.sink' },
    ],
    steps: [
      { id: 's11-1', shortLabel: 'Accept', badge: 'PROXY', badgeTone: 'blue', title: 'Client connects to :8001', body: 'listener_connection_handler() sees port == 8001 and decides to proxy the request instead of reversing strings.', eventIndex: 0 },
      { id: 's11-2', shortLabel: 'Upstream', badge: 'ASYNC', badgeTone: 'blue', title: 'Open non-blocking upstream socket', body: 'xps_upstream_create() connects to 127.0.0.1:3000. Returning errno == EINPROGRESS is normal and means the handshake finishes in the background.', eventIndex: 1 },
      { id: 's11-3', shortLabel: 'Req pipe', badge: 'DUPLEX', badgeTone: 'amber', title: 'Pipe 1: Client → Upstream', body: 'Request bytes travel from client->source through Request Pipe into upstream->sink.', eventIndex: 2 },
      { id: 's11-4', shortLabel: 'Res pipe', badge: 'STREAM', badgeTone: 'violet', title: 'Pipe 2: Upstream → Client', body: 'Response bytes flow independently in reverse. A slow client pauses only the response pipe without leaking memory.', eventIndex: 3 },
    ],
    nodeStates: {
      client: { status: 'active' },
      proxy: { status: 'healthy', badge: ':8001' },
      pipeReq: { status: 'active', badge: '→ req', fillRatio: 0.35 },
      pipeRes: { status: 'healthy', badge: '← res', fillRatio: 0.58 },
      upstream: { status: 'healthy', badge: ':3000' },
    },
    edgeStates: {
      'c-p': { status: 'flowing', tone: 'blue' },
      'p-pr': { status: 'flowing', tone: 'amber' },
      'pr-u': { status: 'flowing', tone: 'amber' },
      'u-ps': { status: 'flowing', tone: 'violet' },
      'ps-p': { status: 'flowing', tone: 'violet' },
    },
  }
}

function simStage12(s: Record<string, string>): SimulationOutput {
  const path = s.path
  const traversal = path === '../secret'
  const noPerm = path === 'no others-read'
  const denied = traversal || noPerm

  return {
    impactTitle: denied
      ? traversal
        ? 'Blocked: ../secret escapes public/ directory'
        : 'Blocked: file missing S_IROTH read bit'
      : 'Allowed: public/sample.txt streams over xps_pipe',
    impactSummary: traversal
      ? 'realpath() resolves the canonical path outside public/. xps_file_create() sets E_PERMISSION and returns NULL — fopen() is never called.'
      : noPerm
        ? 'stat() inspects st_mode & S_IROTH and finds world-read disabled. E_PERMISSION stops access before fopen() runs.'
        : 'Both security checks pass. xps_file_create() opens public/sample.txt in binary mode and feeds disk chunks through the same xps_pipe used by sockets.',
    impactTone: denied ? 'red' : 'green',
    metrics: [
      { id: 'realpath', label: 'REALPATH CHECK', value: traversal ? 'FAIL' : 'PASS', sub: traversal ? 'outside public/' : 'inside public/', tone: traversal ? 'red' : 'green', provenance: 'model', provenanceNote: 'strncmp(resolved_path, resolved_public, public_len) == 0.' },
      { id: 'siroth', label: 'S_IROTH BIT', value: noPerm ? 'FAIL' : traversal ? 'SKIP' : 'PASS', sub: noPerm ? 'chmod 600' : 'world-read ok', tone: noPerm ? 'red' : traversal ? 'neutral' : 'green', provenance: 'model', provenanceNote: 'stat() checks st_mode & S_IROTH before fopen().' },
      { id: 'fopen', label: 'FOPEN() CALLED', value: denied ? 'NO' : 'YES', sub: denied ? 'never touched' : 'mode "rb"', tone: denied ? 'amber' : 'green', provenance: 'model', provenanceNote: 'No file descriptor is opened when validation fails.' },
      { id: 'result', label: 'RETURN CODE', value: denied ? 'E_PERMISSION' : 'OK', tone: denied ? 'red' : 'green', provenance: 'model', provenanceNote: 'Error code written to *error pointer by xps_file_create().' },
    ],
    events: [
      { index: 0, time: '0.000s', source: 'client :8002', destination: 'xps_file_create', kind: 'REQUEST', detail: `Requested path: "${path}"`, size: '—', tone: 'blue', activeNodes: ['client', 'guard'], activeEdges: ['c-g'], seqFrom: 'client', seqTo: 'guard', seqLabel: `create("${path}")` },
      { index: 1, time: '0.003s', source: 'realpath()', destination: 'stat()', kind: denied ? 'DENY' : 'ALLOW', detail: traversal ? 'Canonical path escapes public/ → abort' : noPerm ? 'S_IROTH permission bit is 0 → abort' : 'Contained in public/ and S_IROTH is set', size: '—', tone: denied ? 'red' : 'green', activeNodes: ['guard'], activeEdges: [], seqFrom: 'guard', seqTo: 'guard', seqLabel: denied ? 'E_PERMISSION' : 'checks OK' },
      { index: 2, time: '0.006s', source: 'xps_file_create', destination: denied ? 'client :8002' : 'disk file', kind: denied ? 'ABORT' : 'OPEN', detail: denied ? 'Returned NULL; fopen() was NEVER called' : 'fopen("rb") succeeded; file_source_handler attached', size: denied ? '0 B' : '2.4 KB', tone: denied ? 'red' : 'green', activeNodes: denied ? ['guard', 'client'] : ['guard', 'file'], activeEdges: denied ? ['c-g'] : ['g-f'], seqFrom: 'guard', seqTo: denied ? 'client' : 'file', seqLabel: denied ? 'NULL (E_PERMISSION)' : 'fopen("rb")' },
      { index: 3, time: '0.014s', source: denied ? 'guard' : 'xps_pipe', destination: 'client sink', kind: denied ? 'SAFE' : 'STREAM', detail: denied ? 'No sensitive bytes left the server' : 'fread() chunks stream through xps_pipe to client :8002', size: denied ? '0 B' : '2.4 KB', tone: denied ? 'violet' : 'amber', activeNodes: denied ? ['guard'] : ['file', 'pipe', 'sink'], activeEdges: denied ? [] : ['f-p', 'p-s'], seqFrom: denied ? 'guard' : 'pipe', seqTo: 'sink', seqLabel: denied ? 'no leak' : 'send(file chunks)' },
    ],
    steps: [
      { id: 's12-1', shortLabel: 'Request', badge: 'PORT 8002', badgeTone: 'blue', title: `Client asks for "${path}"`, body: 'listener_connection_handler() calls xps_file_create() for connections on port 8002.', eventIndex: 0 },
      { id: 's12-2', shortLabel: 'Validate', badge: denied ? 'BLOCKED' : 'SAFE', badgeTone: denied ? 'red' : 'green', title: 'realpath() + S_IROTH gatekeeper', body: traversal ? 'realpath() expands "../secret" and sees it does not start with public/. Attack neutralized!' : noPerm ? 'Even inside public/, files without others-read (S_IROTH) are rejected.' : 'Both the directory prefix check and POSIX world-read check pass.', eventIndex: 1 },
      { id: 's12-3', shortLabel: 'Open', badge: denied ? 'SKIPPED' : 'FOPEN', badgeTone: denied ? 'red' : 'green', title: denied ? 'fopen() is never executed' : 'Open file as a pipe source', body: denied ? 'xps_file_create() immediately sets *error = E_PERMISSION and returns NULL.' : 'file->source is attached directly to an xps_pipe—reusing the exact same backpressure engine as sockets.', eventIndex: 2 },
      { id: 's12-4', shortLabel: 'Stream', badge: denied ? '0 BYTES' : 'STREAM', badgeTone: denied ? 'violet' : 'amber', title: denied ? 'Zero bytes leaked' : 'Bytes flow from disk to client', body: denied ? 'Try switching to "public/sample.txt" to watch the disk-to-pipe stream.' : 'file_source_handler() calls fread() and writes chunks until feof().', eventIndex: 3 },
    ],
    nodeStates: {
      client: { status: 'active' },
      guard: { status: denied ? 'error' : 'healthy', badge: denied ? 'DENIED' : 'PASS' },
      file: { status: denied ? 'idle' : 'healthy', badge: denied ? 'unopened' : 'rb open' },
      pipe: { status: denied ? 'idle' : 'active', badge: denied ? 'empty' : 'streaming', fillRatio: denied ? 0 : 0.42 },
      sink: { status: denied ? 'idle' : 'healthy', badge: denied ? '0 B' : '2.4 KB' },
    },
    edgeStates: {
      'c-g': { status: denied ? 'error' : 'flowing', tone: denied ? 'red' : 'blue' },
      'g-f': { status: denied ? 'blocked' : 'flowing', tone: 'green' },
      'f-p': { status: denied ? 'idle' : 'flowing', tone: 'amber' },
      'p-s': { status: denied ? 'idle' : 'flowing', tone: 'amber' },
    },
  }
}

function simStage13(s: Record<string, string>): SimulationOutput {
  const down = s.upstream === 'down'

  return {
    impactTitle: down
      ? 'Upstream down — error flag set, session closes cleanly'
      : 'Session hub routing 5 endpoints in full duplex',
    impactSummary: down
      ? 'upstream_connected stays false. The close handler sets upstream_error_res_set = true, and session_check_destroy() sees no remaining active flow and frees the session cleanly.'
      : 'xps_session_t coordinates client_source, client_sink, upstream_source, upstream_sink, and file_sink using to_client_buff and from_client_buff ready flags.',
    impactTone: down ? 'red' : 'green',
    metrics: [
      { id: 'conn', label: 'UPSTREAM_CONNECTED', value: down ? 'false' : 'true', tone: down ? 'red' : 'green', provenance: 'model', provenanceNote: 'Set to true once upstream exchanges bytes or connects.' },
      { id: 'err', label: 'ERROR_RES_SET', value: down ? 'true' : 'false', tone: down ? 'red' : 'green', provenance: 'model', provenanceNote: 'upstream_error_res() flips this flag on premature close.' },
      { id: 'endpoints', label: 'ACTIVE ENDPOINTS', value: down ? '0 / 5' : '4 / 5', sub: 'file idle on :8001', tone: down ? 'amber' : 'blue', provenance: 'model', provenanceNote: '5 endpoints: client src/sink, upstream src/sink, file sink.' },
      { id: 'state', label: 'SESSION STATE', value: down ? 'CLOSED' : 'FLOWING', tone: down ? 'red' : 'green', provenance: 'model', provenanceNote: 'Evaluated by session_check_destroy().' },
    ],
    events: [
      { index: 0, time: '0.000s', source: 'listener', destination: 'xps_session_t', kind: 'CREATE', detail: 'Session allocates 5 endpoints and sets buffers to NULL', size: '—', tone: 'blue', activeNodes: ['csrc', 'session'], activeEdges: ['cs-s'], seqFrom: 'csrc', seqTo: 'session', seqLabel: 'xps_session_create()' },
      { index: 1, time: '0.006s', source: 'xps_session_t', destination: 'upstream :3000', kind: down ? 'ERROR' : 'CONNECT', detail: down ? 'Upstream :3000 refused/down — upstream_connected remains false' : 'Upstream connected; upstream_connected = true', size: '—', tone: down ? 'red' : 'green', activeNodes: ['session', 'usink'], activeEdges: ['s-uk'], seqFrom: 'session', seqTo: 'usink', seqLabel: down ? 'ECONNREFUSED' : 'connected=true' },
      { index: 2, time: '0.014s', source: down ? 'close_handler' : 'upstream src', destination: 'xps_session_t', kind: down ? 'FLAG ERR' : 'FLOW', detail: down ? 'upstream_error_res_set = true; buffers flushed' : 'Response flows through to_client_buff → client_source', size: down ? '0 B' : '1.2 KB', tone: down ? 'red' : 'amber', activeNodes: down ? ['session'] : ['usrc', 'session', 'csink'], activeEdges: down ? [] : ['us-s', 's-ck'], seqFrom: 'usrc', seqTo: 'session', seqLabel: down ? 'error_res_set=true' : 'to_client_buff' },
      { index: 3, time: '0.022s', source: 'session_check_destroy', destination: 'core->sessions', kind: down ? 'DESTROY' : 'ALIVE', detail: down ? 'Zero active flows remain → xps_session_destroy()' : 'client↔upstream flows active; session stays alive', size: '—', tone: down ? 'red' : 'green', activeNodes: ['session'], activeEdges: [], seqFrom: 'session', seqTo: 'csink', seqLabel: down ? 'destroy()' : 'keep alive' },
    ],
    steps: [
      { id: 's13-1', shortLabel: 'Create', badge: 'HUB', badgeTone: 'blue', title: 'Session wraps every connection', body: 'Starting in Stage 13, listeners no longer call xps_upstream_create() directly. Every connection creates an xps_session_t that owns the routing.', eventIndex: 0 },
      { id: 's13-2', shortLabel: 'Upstream', badge: down ? 'DOWN' : 'UP', badgeTone: down ? 'red' : 'green', title: down ? 'Upstream server is unreachable' : 'Upstream attaches cleanly', body: down ? 'The upstream socket closes immediately without connecting, leaving upstream_connected = false.' : 'Ports 8001 wire session->upstream_source and session->upstream_sink into the duplex pipes.', eventIndex: 1 },
      { id: 's13-3', shortLabel: 'Flags', badge: down ? 'ERR FLAG' : 'BUFFERS', badgeTone: down ? 'red' : 'amber', title: down ? 'upstream_error_res_set flips true' : 'Buffers coordinate ready flags', body: down ? 'The close handler marks the error flag so the session can distinguish a dead backend from a normal EOF.' : 'When to_client_buff is NULL, upstream_sink becomes ready; once filled, client_source writes it out.', eventIndex: 2 },
      { id: 's13-4', shortLabel: 'Lifecycle', badge: down ? 'DESTROYED' : 'ACTIVE', badgeTone: down ? 'red' : 'green', title: down ? 'Clean teardown with zero leaks' : 'Ready for Phase 2 HTTP parsing', body: down ? 'session_check_destroy() verifies none of the 3 flows remain active and calls xps_session_destroy().' : 'Next in Phase 2, xps_http will parse requests right inside this session hub!', eventIndex: 3 },
    ],
    nodeStates: {
      csrc: { status: down ? 'idle' : 'active' },
      csink: { status: down ? 'idle' : 'healthy' },
      session: { status: down ? 'error' : 'healthy', badge: down ? 'ERR FLAG' : 'FLOWING' },
      usrc: { status: down ? 'error' : 'healthy', badge: down ? 'DOWN' : ':3000' },
      usink: { status: down ? 'error' : 'healthy', badge: down ? 'closed' : 'open' },
      file: { status: 'idle', badge: ':8002 idle' },
    },
    edgeStates: {
      'cs-s': { status: down ? 'idle' : 'flowing', tone: 'blue' },
      's-ck': { status: down ? 'idle' : 'flowing', tone: 'violet' },
      's-uk': { status: down ? 'error' : 'flowing', tone: down ? 'red' : 'green' },
      'us-s': { status: down ? 'error' : 'flowing', tone: down ? 'red' : 'amber' },
      'f-s': { status: 'idle' },
    },
  }
}

function simStage20(s: Record<string, string>): SimulationOutput {
  const ipHash = s.strategy === 'ip_hash'
  const cDown = s.serverC === 'down'

  // Simulate 6 requests from 3 distinct client IPs
  const reqs = [
    { client: '127.0.0.1', ipNum: 1 },
    { client: '127.0.0.1', ipNum: 1 },
    { client: '127.0.0.2', ipNum: 2 },
    { client: '127.0.0.1', ipNum: 1 },
    { client: '127.0.0.3', ipNum: 3 },
    { client: '127.0.0.2', ipNum: 2 },
  ]

  const targets = reqs.map((r, i) => (ipHash ? r.ipNum % 3 : i % 3))
  const counts = [0, 0, 0]
  for (const t of targets) counts[t]++
  const failed = cDown ? counts[2] : 0
  const errPct = Math.round((failed / reqs.length) * 100)
  const healthy = cDown ? 2 : 3

  const nodeNames = ['s0', 's1', 's2']
  const portNames = [':3000', ':3001', ':3002']

  const events = reqs.map((r, i) => {
    const idx = targets[i]
    const hitDead = cDown && idx === 2
    return {
      index: i,
      time: `0.0${i * 4}s`,
      source: r.client,
      destination: `upstream ${portNames[idx]}`,
      kind: hitDead ? '502 ERR' : ipHash ? 'IP_HASH' : 'RR',
      detail: hitDead
        ? `Routed to dead :3002 — no health check removes it!`
        : ipHash
          ? `inet_pton(${r.client}) % 3 = ${idx} (sticky)`
          : `counter(${i}) % 3 = ${idx}`,
      size: hitDead ? '0 B' : '240 B',
      tone: hitDead ? ('red' as const) : ipHash ? ('amber' as const) : ('green' as const),
      activeNodes: ['clients', 'lb', nodeNames[idx]],
      activeEdges: ['c-lb', `lb-${nodeNames[idx]}`],
      seqFrom: 'clients',
      seqTo: nodeNames[idx],
      seqLabel: hitDead ? `${r.client} → DEAD :3002` : `${r.client} → ${portNames[idx]}`,
    }
  })

  return {
    impactTitle: cDown
      ? `${errPct}% of requests fail on dead Upstream C (:3002)`
      : ipHash
        ? `ip_hash skews traffic ${counts[0]} / ${counts[1]} / ${counts[2]} (sticky)`
        : 'round_robin splits evenly: 2 / 2 / 2 across upstreams',
    impactSummary: cDown
      ? 'Without active health checks, Stage 20 keeps sending requests to index 2 (:3002) whenever the counter or IP hash picks it. Notice how 127.0.0.1 is safe on :3001 while 127.0.0.2 loses every request if hashed to :3002!'
      : ipHash
        ? 'Repeated requests from 127.0.0.1 always land on :3001 — great for session affinity, though uneven client distributions create load skew.'
        : 'Every incoming request increments route->_round_robin_counter and wraps modulo 3, giving perfect sequential balance.',
    impactTone: cDown ? 'red' : ipHash ? 'amber' : 'green',
    metrics: [
      { id: 'healthy', label: 'HEALTHY SERVERS', value: `${healthy} / 3`, tone: cDown ? 'amber' : 'green', provenance: 'model', provenanceNote: 'Simulated pool health for localhost:3000, :3001, :3002.' },
      { id: 'err', label: 'ERROR RATE', value: `${errPct}%`, sub: `${failed} of 6 failed`, tone: errPct > 0 ? 'red' : 'green', provenance: 'derived', provenanceNote: 'Derived from failed / total simulated requests hitting :3002.' },
      { id: 'split', label: 'LOAD SPLIT', value: `${counts[0]}·${counts[1]}·${counts[2]}`, sub: ':3000 :3001 :3002', tone: ipHash ? 'amber' : 'blue', provenance: 'derived', provenanceNote: 'Count of requests assigned to each upstream index.' },
      { id: 'algo', label: 'STRATEGY', value: ipHash ? 'ip_hash' : 'round_robin', tone: 'violet', provenance: 'model', provenanceNote: 'Configured in route.load_balancing inside xps_config.c.' },
    ],
    events,
    steps: [
      { id: 's20-1', shortLabel: 'Req 1', badge: 'ROUTE', badgeTone: 'blue', title: `127.0.0.1 hits ${portNames[targets[0]]}`, body: ipHash ? 'inet_pton("127.0.0.1") % 3 pins this client to the same upstream index every time.' : 'counter starts at 0 → 0 % 3 = 0 sends Request 1 to localhost:3000.', eventIndex: 0 },
      { id: 's20-2', shortLabel: 'Req 2', badge: ipHash ? 'STICKY' : 'ROTATE', badgeTone: ipHash ? 'amber' : 'green', title: ipHash ? 'Same IP stays pinned!' : 'Next request rotates to :3001', body: ipHash ? 'A second request from 127.0.0.1 hashes to the exact same backend — ideal for local caches or stateful sessions.' : 'Round-robin ignores client IP and advances counter to 1 → :3001.', eventIndex: 1 },
      { id: 's20-3', shortLabel: 'Req 3', badge: cDown && targets[2] === 2 ? '502 FAIL' : 'POOL', badgeTone: cDown && targets[2] === 2 ? 'red' : 'green', title: `127.0.0.2 lands on ${portNames[targets[2]]}`, body: cDown && targets[2] === 2 ? 'Because Stage 20 has no health check yet, requests routed to :3002 fail immediately.' : 'All three backends share the incoming traffic pool.', eventIndex: 2 },
      { id: 's20-4', shortLabel: 'Skew', badge: ipHash ? 'SKEW' : 'EVEN', badgeTone: ipHash ? 'amber' : 'green', title: `Split across pool: ${counts[0]} / ${counts[1]} / ${counts[2]}`, body: ipHash ? 'Notice how one hot IP (127.0.0.1 sent 3 requests) puts half the load on a single server!' : 'Round-robin keeps every upstream balanced at 2 requests each. Toggle Upstream C "Down" to see failure impact!', eventIndex: 5 },
    ],
    nodeStates: {
      clients: { status: 'active', badge: '6 reqs' },
      lb: { status: 'healthy', badge: ipHash ? 'ip_hash' : 'round_robin' },
      s0: { status: 'healthy', badge: `${counts[0]} req`, fillRatio: counts[0] / 4, fillLabel: `${Math.round((counts[0] / 6) * 100)}%` },
      s1: { status: 'healthy', badge: `${counts[1]} req`, fillRatio: counts[1] / 4, fillLabel: `${Math.round((counts[1] / 6) * 100)}%` },
      s2: { status: cDown ? 'error' : 'healthy', badge: cDown ? 'OUT / DOWN' : `${counts[2]} req`, fillRatio: cDown ? 0 : counts[2] / 4, fillLabel: cDown ? 'DOWN' : `${Math.round((counts[2] / 6) * 100)}%` },
    },
    edgeStates: {
      'c-lb': { status: 'flowing', tone: 'blue' },
      'lb-s0': { status: counts[0] > 0 ? 'flowing' : 'idle', tone: ipHash ? 'amber' : 'green' },
      'lb-s1': { status: counts[1] > 0 ? 'flowing' : 'idle', tone: ipHash ? 'amber' : 'green' },
      'lb-s2': { status: cDown ? 'error' : counts[2] > 0 ? 'flowing' : 'idle', tone: cDown ? 'red' : ipHash ? 'amber' : 'green' },
    },
  }
}

/* -------------------------------------------------------------------------- */
/*  Stage 1 — TCP Server (Phase 0)                                            */
/* -------------------------------------------------------------------------- */

function simStage1(s: Record<string, string>): SimulationOutput {
  const two = s.clients === 'two'
  const events: EventRow[] = []
  const add = (event: Omit<EventRow, 'index'>) => addEvent(events, event)

  const iSocket = add({
    time: '0.000s',
    source: 'tcp_server.c',
    destination: 'kernel',
    kind: 'SOCKET',
    detail: 'socket(AF_INET, SOCK_STREAM, 0) → listen_sock_fd = 3',
    size: '—',
    tone: 'blue',
    activeNodes: ['loop', 'sock'],
    activeEdges: ['loop-sock'],
    seqFrom: 'loop',
    seqTo: 'sock',
    seqLabel: 'socket() → fd 3',
  })
  const iBind = add({
    time: '0.001s',
    source: 'tcp_server.c',
    destination: 'listen_sock_fd',
    kind: 'BIND',
    detail: 'setsockopt(SO_REUSEADDR) then bind(0.0.0.0:8080)',
    size: '—',
    tone: 'blue',
    activeNodes: ['loop', 'sock'],
    activeEdges: ['loop-sock'],
    seqFrom: 'loop',
    seqTo: 'sock',
    seqLabel: 'bind(:8080)',
  })
  add({
    time: '0.002s',
    source: 'tcp_server.c',
    destination: 'listen_sock_fd',
    kind: 'LISTEN',
    detail: 'listen(fd, MAX_ACCEPT_BACKLOG = 5) → port 8080 accepts connections',
    size: '—',
    tone: 'green',
    activeNodes: ['loop', 'sock', 'backlog'],
    activeEdges: ['loop-sock', 'sock-backlog'],
    seqFrom: 'loop',
    seqTo: 'sock',
    seqLabel: 'listen(fd, 5)',
  })
  add({
    time: '0.003s',
    source: 'main()',
    destination: 'accept()',
    kind: 'WAIT',
    detail: 'No client yet → thread parks inside blocking accept(listen_sock_fd, ...)',
    size: '—',
    tone: 'amber',
    activeNodes: ['loop'],
    activeEdges: [],
    seqFrom: 'loop',
    seqTo: 'loop',
    seqLabel: 'accept() blocks',
  })
  add({
    time: '0.120s',
    source: 'netcat #1',
    destination: 'listen_sock_fd',
    kind: 'CONNECT',
    detail: 'nc localhost 8080 → SYN / SYN-ACK / ACK handshake completes',
    size: '66 B',
    tone: 'blue',
    activeNodes: ['client', 'sock', 'backlog'],
    activeEdges: ['c-sock', 'sock-backlog'],
    seqFrom: 'client',
    seqTo: 'sock',
    seqLabel: 'TCP handshake :8080',
  })
  const iAccept1 = add({
    time: '0.121s',
    source: 'accept()',
    destination: 'conn_sock_fd',
    kind: 'ACCEPT',
    detail: 'accept() returns conn_sock_fd = 4 · client_addr = 127.0.0.1:53142',
    size: '—',
    tone: 'green',
    activeNodes: ['backlog', 'loop', 'conn'],
    activeEdges: ['backlog-loop', 'loop-conn'],
    seqFrom: 'loop',
    seqTo: 'conn',
    seqLabel: 'accept() → fd 4',
  })
  const iRecv1 = add({
    time: '0.140s',
    source: 'netcat #1',
    destination: 'conn_sock_fd',
    kind: 'RECV',
    detail: 'recv(4, buff, 10000, 0) reads "hello" · read_n = 5',
    size: '5 B',
    tone: 'amber',
    activeNodes: ['client', 'conn', 'buf'],
    activeEdges: ['conn-buf'],
    seqFrom: 'client',
    seqTo: 'conn',
    seqLabel: 'recv() → "hello"',
  })

  let iStep4 = iRecv1
  let iStep5 = iRecv1
  let iStep6: number | undefined
  let iRev1 = iRecv1

  if (two) {
    iStep4 = add({
      time: '0.165s',
      source: 'netcat #2',
      destination: 'accept queue',
      kind: 'QUEUED',
      detail: 'Client 2 connects while main() is still serving Client 1 → handshake queued, thread busy',
      size: '66 B',
      tone: 'amber',
      activeNodes: ['client', 'sock', 'backlog'],
      activeEdges: ['c-sock', 'c-backlog', 'sock-backlog'],
      seqFrom: 'client',
      seqTo: 'backlog',
      seqLabel: 'SYN waits in backlog',
    })
    iRev1 = add({
      time: '0.180s',
      source: 'buff',
      destination: 'conn_sock_fd',
      kind: 'STRREV',
      detail: 'strrev(buff) reverses in place → "olleh" (Client 2 still queued)',
      size: '5 B',
      tone: 'violet',
      activeNodes: ['conn', 'buf'],
      activeEdges: ['conn-buf'],
      seqFrom: 'conn',
      seqTo: 'buf',
      seqLabel: 'strrev("hello")',
    })
    iStep5 = add({
      time: '0.195s',
      source: 'conn_sock_fd',
      destination: 'netcat #1',
      kind: 'SEND',
      detail: 'send(4, "olleh", 5, 0) → reply delivered to Client 1',
      size: '5 B',
      tone: 'violet',
      activeNodes: ['conn', 'client', 'buf'],
      activeEdges: ['conn-client'],
      seqFrom: 'conn',
      seqTo: 'client',
      seqLabel: 'send("olleh")',
    })
    add({
      time: '0.210s',
      source: 'conn_sock_fd',
      destination: 'accept()',
      kind: 'CLOSE',
      detail: 'Client 1 disconnects → recv() returns 0 → close(4), loop calls accept() again',
      size: '—',
      tone: 'blue',
      activeNodes: ['loop', 'conn', 'backlog'],
      activeEdges: ['loop-conn', 'backlog-loop'],
      seqFrom: 'conn',
      seqTo: 'loop',
      seqLabel: 'close(fd 4)',
    })
    iStep6 = add({
      time: '0.212s',
      source: 'accept()',
      destination: 'conn_sock_fd',
      kind: 'ACCEPT',
      detail: 'accept() immediately returns conn_sock_fd = 5 for the queued Client 2',
      size: '—',
      tone: 'green',
      activeNodes: ['backlog', 'loop', 'conn'],
      activeEdges: ['backlog-loop', 'loop-conn'],
      seqFrom: 'loop',
      seqTo: 'conn',
      seqLabel: 'accept() → fd 5',
    })
    add({
      time: '0.230s',
      source: 'netcat #2',
      destination: 'conn_sock_fd',
      kind: 'RECV',
      detail: 'recv(5, buff, 10000, 0) reads "world" · read_n = 5',
      size: '5 B',
      tone: 'amber',
      activeNodes: ['client', 'conn', 'buf'],
      activeEdges: ['conn-buf'],
      seqFrom: 'client',
      seqTo: 'conn',
      seqLabel: 'recv() → "world"',
    })
    add({
      time: '0.245s',
      source: 'buff',
      destination: 'conn_sock_fd',
      kind: 'STRREV',
      detail: 'strrev(buff) reverses in place → "dlrow"',
      size: '5 B',
      tone: 'violet',
      activeNodes: ['conn', 'buf'],
      activeEdges: ['conn-buf'],
      seqFrom: 'conn',
      seqTo: 'buf',
      seqLabel: 'strrev("world")',
    })
    iStep6 = add({
      time: '0.260s',
      source: 'conn_sock_fd',
      destination: 'netcat #2',
      kind: 'SEND',
      detail: 'send(5, "dlrow", 5, 0) → Client 2 finally gets its reply; close(5)',
      size: '5 B',
      tone: 'green',
      activeNodes: ['conn', 'client', 'buf'],
      activeEdges: ['conn-client'],
      seqFrom: 'conn',
      seqTo: 'client',
      seqLabel: 'send("dlrow")',
    })
  } else {
    iRev1 = add({
      time: '0.160s',
      source: 'buff',
      destination: 'conn_sock_fd',
      kind: 'STRREV',
      detail: 'strrev(buff) swaps characters in place → "olleh"',
      size: '5 B',
      tone: 'violet',
      activeNodes: ['conn', 'buf'],
      activeEdges: ['conn-buf'],
      seqFrom: 'conn',
      seqTo: 'buf',
      seqLabel: 'strrev("hello")',
    })
    iStep5 = add({
      time: '0.175s',
      source: 'conn_sock_fd',
      destination: 'netcat #1',
      kind: 'SEND',
      detail: 'send(4, "olleh", 5, 0) → client receives the reversed string',
      size: '5 B',
      tone: 'violet',
      activeNodes: ['conn', 'client', 'buf'],
      activeEdges: ['conn-client'],
      seqFrom: 'conn',
      seqTo: 'client',
      seqLabel: 'send("olleh")',
    })
    add({
      time: '0.190s',
      source: 'conn_sock_fd',
      destination: 'accept()',
      kind: 'CLOSE',
      detail: 'Client disconnects → recv() returns 0 → close(4) and loop back to accept()',
      size: '—',
      tone: 'blue',
      activeNodes: ['loop', 'conn'],
      activeEdges: ['loop-conn'],
      seqFrom: 'conn',
      seqTo: 'loop',
      seqLabel: 'close(fd 4)',
    })
  }

  const steps: GuidedStep[] = two
    ? [
        {
          id: 's1-1',
          shortLabel: 'Socket',
          badge: 'SETUP',
          badgeTone: 'blue',
          title: 'socket → bind → listen on :8080',
          body: 'socket() creates an IPv4 TCP endpoint, SO_REUSEADDR avoids TIME_WAIT bind errors, bind() attaches 0.0.0.0:8080, and listen(fd, 5) opens the kernel accept queue.',
          eventIndex: iSocket,
        },
        {
          id: 's1-2',
          shortLabel: 'Block',
          badge: 'BLOCK',
          badgeTone: 'amber',
          title: 'accept() sleeps until a client connects',
          body: 'accept() is a blocking syscall: the only thread stops at this line until netcat #1 finishes the TCP handshake and lands in the accept queue.',
          eventIndex: 3,
        },
        {
          id: 's1-3',
          shortLabel: 'Accept',
          badge: 'FD 4',
          badgeTone: 'green',
          title: 'Client 1 gets its own socket',
          body: 'accept() returns a brand new descriptor (conn_sock_fd = 4). The listening socket stays open on :8080, while fd 4 is dedicated to Client 1.',
          eventIndex: iAccept1,
        },
        {
          id: 's1-4',
          shortLabel: 'Queue',
          badge: 'BACKLOG',
          badgeTone: 'amber',
          title: 'Client 2 completes its handshake — then waits',
          body: 'The kernel accepts netcat #2 into the backlog queue, but main() is single-threaded and still working on Client 1. No accept() runs until Client 1 is finished.',
          eventIndex: iStep4,
        },
        {
          id: 's1-5',
          shortLabel: 'Reply 1',
          badge: 'SEND',
          badgeTone: 'violet',
          title: 'Reverse Client 1 and send it back',
          body: 'recv() copies "hello" into buff, strrev() swaps it to "olleh", and send() writes it back on fd 4. Only after close(4) does the loop call accept() again.',
          eventIndex: iStep5,
        },
        {
          id: 's1-6',
          shortLabel: 'Sequential',
          badge: 'FD 5',
          badgeTone: 'green',
          title: 'Client 2 is finally accepted',
          body: 'accept() returns immediately with fd 5 because Client 2 was already waiting. "world" becomes "dlrow" and gets sent back — one blocking request at a time.',
          eventIndex: iStep6 ?? iStep5,
          callout: 'Stage 8 replaces this blocking loop with non-blocking sockets and epoll.',
        },
      ]
    : [
        {
          id: 's1-1',
          shortLabel: 'Socket',
          badge: 'SETUP',
          badgeTone: 'blue',
          title: 'socket → bind → listen on :8080',
          body: 'socket() creates an IPv4 TCP endpoint, SO_REUSEADDR avoids TIME_WAIT bind errors, bind() attaches 0.0.0.0:8080, and listen(fd, 5) opens the kernel accept queue.',
          eventIndex: iSocket,
        },
        {
          id: 's1-2',
          shortLabel: 'Block',
          badge: 'BLOCK',
          badgeTone: 'amber',
          title: 'accept() sleeps until a client connects',
          body: 'accept() is a blocking syscall: the single thread stops at this line until a client completes the TCP handshake. Nothing else can run while it waits.',
          eventIndex: 3,
        },
        {
          id: 's1-3',
          shortLabel: 'Accept',
          badge: 'FD 4',
          badgeTone: 'green',
          title: 'Client gets its own socket',
          body: 'netcat connects to localhost:8080. accept() wakes and returns conn_sock_fd = 4, a new descriptor dedicated to this client while the listening socket stays open.',
          eventIndex: iAccept1,
        },
        {
          id: 's1-4',
          shortLabel: 'Reverse',
          badge: 'RECV',
          badgeTone: 'violet',
          title: 'recv() into buff, then strrev()',
          body: 'recv(4, buff, 10000, 0) reads "hello" and returns read_n = 5. strrev(buff) swaps the characters in place, turning it into "olleh".',
          eventIndex: iRev1,
        },
        {
          id: 's1-5',
          shortLabel: 'Send',
          badge: 'SEND',
          badgeTone: 'violet',
          title: 'send() writes the reversed bytes back',
          body: 'send(4, buff, 5, 0) delivers "olleh" to the client. When netcat disconnects, recv() returns 0, the server closes fd 4, and loops back to accept().',
          eventIndex: iStep5,
          callout: 'Switch the control to "Second client waits" and watch the backlog in action.',
        },
      ]

  return {
    impactTitle: two
      ? 'Client 2 waits in the accept queue'
      : 'One blocking thread, one client at a time',
    impactSummary: two
      ? 'While main() is inside recv() / strrev() / send() for Client 1, Client 2 has already completed its handshake but sits unaccepted in the backlog. Only after close(4) does accept() return fd 5.'
      : 'socket(), bind(), and listen() open port 8080. accept() blocks until netcat connects, then recv() reads "hello", strrev() reverses it to "olleh", and send() returns it.',
    impactTone: two ? 'amber' : 'blue',
    metrics: [
      {
        id: 'port',
        label: 'LISTEN PORT',
        value: '8080',
        sub: 'INADDR_ANY (0.0.0.0)',
        tone: 'blue',
        provenance: 'model',
        provenanceNote: 'PORT 8080 and MAX_ACCEPT_BACKLOG 5 are defined in phase_0/tcp_server.c.',
      },
      {
        id: 'mode',
        label: 'ACCEPT MODE',
        value: 'Blocking',
        sub: 'one thread, one request',
        tone: 'amber',
        provenance: 'model',
        provenanceNote: 'accept(), recv(), and send() all block until they make progress.',
      },
      {
        id: 'backlog',
        label: 'ACCEPT BACKLOG',
        value: two ? '1 queued' : '0 queued',
        sub: 'MAX_ACCEPT_BACKLOG = 5',
        tone: two ? 'amber' : 'green',
        provenance: 'derived',
        provenanceNote: 'listen(fd, 5) lets the kernel hold pending connections while accept() is busy.',
      },
      {
        id: 'served',
        label: 'CLIENTS SERVED',
        value: two ? '2' : '1',
        sub: two ? 'sequentially, never parallel' : 'netcat round trip',
        tone: 'green',
        provenance: 'simulated',
        provenanceNote: 'Illustrative trace of the Stage 1 reverse-string server.',
      },
    ],
    events,
    steps,
    nodeStates: {
      client: { status: 'active', badge: two ? '2 netcat clients' : 'netcat :53142' },
      sock: { status: 'healthy', badge: 'listening :8080' },
      backlog: { status: two ? 'busy' : 'idle', badge: two ? 'Client 2 queued' : 'empty' },
      loop: { status: 'busy', badge: two ? 'sequential' : 'in accept()' },
      conn: { status: 'healthy', badge: two ? 'fd 4 → fd 5' : 'conn_sock_fd = 4' },
      buf: { status: 'active', badge: 'strrev() in place' },
    },
    edgeStates: {
      'c-sock': { status: 'flowing', tone: 'blue' },
      'c-backlog': { status: two ? 'stalled' : 'idle', tone: 'amber' },
      'sock-backlog': { status: two ? 'flowing' : 'idle', tone: 'blue' },
      'backlog-loop': { status: 'flowing', tone: 'green' },
      'loop-sock': { status: 'flowing', tone: 'blue' },
      'loop-conn': { status: 'flowing', tone: 'green' },
      'conn-buf': { status: 'flowing', tone: 'amber' },
      'conn-client': { status: 'flowing', tone: 'violet' },
    },
  }
}

/* -------------------------------------------------------------------------- */
/*  Stage 15 — HTTP Response (Phase 2)                                        */
/* -------------------------------------------------------------------------- */

function simStage15(s: Record<string, string>): SimulationOutput {
  const parsedStatus = Number(s.status ?? '200')
  const status = [200, 400, 403, 404].includes(parsedStatus) ? parsedStatus : 200
  const reason = reasonPhrase(status)
  const responseLine = `HTTP/1.1 ${status} ${reason}`
  const contentType = 'text/html'

  const indexBody = getVirtualEntry('public/index.html')?.body ?? ''
  let body: string
  if (status === 200) {
    body = indexBody
  } else if (status === 400) {
    body =
      '<!doctype html><html><body><h1>400 Bad Request</h1><p>xps_http_req_parse() returned NULL — malformed request line, headers, or URL.</p></body></html>'
  } else if (status === 403) {
    body =
      '<!doctype html><html><body><h1>403 Forbidden</h1><p>xps_file_create() returned E_PERMISSION — path outside public/ or S_IROTH missing.</p></body></html>'
  } else {
    body =
      '<!doctype html><html><body><h1>404 Not Found</h1><p>E_NOTFOUND — resource or index file is missing from public/.</p></body></html>'
  }

  const headers: Array<[string, string]> = [
    ['Date', 'Sat, 19 Dec 2026 00:00:00 GMT'],
    ['Server', 'eXpServer'],
    ['Access-Control-Allow-Origin', '*'],
    ['Content-Type', contentType],
    ['Content-Length', String(body.length)],
  ]
  const headersText = headers.map(([k, v]) => `${k}: ${v}`).join('\r\n')
  const serializedLen = responseLine.length + 2 + headersText.length + 2 + body.length
  const errorPath = status !== 200
  const statusTone: 'green' | 'amber' | 'red' = status === 200 ? 'green' : status === 403 ? 'red' : 'amber'
  const createTone: 'green' | 'amber' = status === 200 ? 'green' : 'amber'

  const requestDetail =
    status === 200
      ? 'GET /index.html HTTP/1.1 · Host: localhost:8001'
      : status === 400
        ? 'Malformed HTTP request → xps_http_req_parse() returned NULL'
        : status === 403
          ? 'GET /../etc/passwd HTTP/1.1 · path escapes public/'
          : 'GET /missing.html HTTP/1.1 · no such file in public/'
  const requestSize = status === 400 ? '—' : status === 200 ? '82 B' : '84 B'

  const bodyDetail =
    status === 200
      ? `xps_http_set_body(http_res, xps_file("public/index.html")) → Content-Type: ${contentType} · Content-Length: ${body.length}`
      : status === 400
        ? `xps_http_req_parse() == NULL → error page set as body · Content-Type: ${contentType} · Content-Length: ${body.length}`
        : status === 403
          ? `E_PERMISSION from xps_file_create() → error page set as body · Content-Type: ${contentType} · Content-Length: ${body.length}`
          : `E_NOTFOUND / index missing → error page set as body · Content-Type: ${contentType} · Content-Length: ${body.length}`

  const events: EventRow[] = []
  const add = (event: Omit<EventRow, 'index'>) => addEvent(events, event)

  const iReq = add({
    time: '0.000s',
    source: 'HTTP Client',
    destination: 'session_process_request()',
    kind: 'REQUEST',
    detail: requestDetail,
    size: requestSize,
    tone: 'blue',
    activeNodes: ['client', 'session'],
    activeEdges: ['c-session'],
    seqFrom: 'client',
    seqTo: 'session',
    seqLabel: status === 200 ? 'GET /index.html' : status === 400 ? 'malformed request' : status === 403 ? 'GET /../etc/passwd' : 'GET /missing.html',
  })
  const iCreate = add({
    time: '0.004s',
    source: 'session_process_request()',
    destination: 'xps_http_res_create()',
    kind: 'CREATE',
    detail: `xps_http_res_create(core, ${status}) → response_line = "${responseLine}"`,
    size: '—',
    tone: createTone,
    activeNodes: ['session', 'res'],
    activeEdges: ['session-res'],
    seqFrom: 'session',
    seqTo: 'res',
    seqLabel: `create(${status})`,
  })
  const iHeaders = add({
    time: '0.005s',
    source: 'xps_http_res_create()',
    destination: 'headers vec_void_t',
    kind: 'HEADER',
    detail: 'xps_http_set_header(): Date: <now> · Server: eXpServer · Access-Control-Allow-Origin: *',
    size: '—',
    tone: 'blue',
    activeNodes: ['res', 'headers'],
    activeEdges: ['res-headers'],
    seqFrom: 'res',
    seqTo: 'headers',
    seqLabel: 'Date · Server · CORS',
  })
  const iBody = add({
    time: '0.007s',
    source: 'session_process_request()',
    destination: 'xps_http_res_t',
    kind: 'BODY',
    detail: bodyDetail,
    size: formatBytes(body.length),
    tone: errorPath ? 'amber' : 'blue',
    activeNodes: ['session', 'res', 'headers'],
    activeEdges: ['session-res', 'res-headers'],
    seqFrom: 'session',
    seqTo: 'res',
    seqLabel: `body + Content-Length`,
  })
  const iSerialize = add({
    time: '0.009s',
    source: 'xps_http_res_serialize()',
    destination: 'xps_buffer_t',
    kind: 'SERIALIZE',
    detail: `final_len = response_line (${responseLine.length}) + CRLF + ${headers.length} headers (${headersText.length}) + CRLF + body (${body.length}) = ${serializedLen} B`,
    size: formatBytes(serializedLen),
    tone: 'violet',
    activeNodes: ['res', 'headers', 'serialize'],
    activeEdges: ['res-ser', 'headers-ser'],
    seqFrom: 'res',
    seqTo: 'serialize',
    seqLabel: 'serialize()',
  })
  const iQueue = add({
    time: '0.011s',
    source: 'xps_http_res_serialize()',
    destination: 'session->to_client_buff',
    kind: 'BUFFER',
    detail: `one buffer with ${headers.length} headers and a ${formatBytes(body.length)} body queued; xps_http_res_destroy() frees the response object`,
    size: formatBytes(serializedLen),
    tone: 'amber',
    activeNodes: ['serialize', 'out'],
    activeEdges: ['ser-out'],
    seqFrom: 'serialize',
    seqTo: 'out',
    seqLabel: 'to_client_buff',
  })
  const iSend = add({
    time: '0.013s',
    source: 'client_sink',
    destination: 'HTTP Client',
    kind: 'SEND',
    detail: `send() writes "${responseLine}" + headers + body · ${formatBytes(serializedLen)} in one stream`,
    size: formatBytes(serializedLen),
    tone: 'green',
    activeNodes: ['out', 'client'],
    activeEdges: ['out-client'],
    seqFrom: 'out',
    seqTo: 'client',
    seqLabel: `${status} ${reason}`,
  })

  const requestStepBody =
    status === 200
      ? 'GET /index.html arrives on port 8001. The request parsed cleanly, so session_process_request() resolves public/index.html and prepares a 200 OK response.'
      : status === 400
        ? 'The request failed to parse (bad request line, invalid URL, or malformed header), so http_req is NULL. session_process_request() still has to answer with a valid HTTP message: 400 Bad Request.'
        : status === 403
          ? 'The request parsed, but xps_file_create() returned E_PERMISSION — the resolved path escaped public/ or the file lacks S_IROTH. The session answers with 403 Forbidden.'
          : 'The request parsed, but the file (or an index file in the requested directory) was not found: E_NOTFOUND. The session answers with 404 Not Found.'

  const steps: GuidedStep[] = [
    {
      id: 's15-1',
      shortLabel: 'Request',
      badge: 'REQUEST',
      badgeTone: 'blue',
      title: 'Request reaches session_process_request()',
      body: requestStepBody,
      eventIndex: iReq,
    },
    {
      id: 's15-2',
      shortLabel: 'Create',
      badge: 'CREATE',
      badgeTone: status === 200 ? 'green' : 'amber',
      title: `xps_http_res_create(core, ${status})`,
      body: `The constructor allocates xps_http_res_t and writes "${responseLine}" into response_line[70]. The protocol version is always HTTP/1.1, followed by the numeric status and its standard reason phrase.`,
      eventIndex: iCreate,
    },
    {
      id: 's15-3',
      shortLabel: 'Headers',
      badge: 'HEADERS',
      badgeTone: 'blue',
      title: 'Three default headers are added',
      body: 'xps_http_set_header() appends Date (the current time formatted for HTTP), Server ("eXpServer"), and Access-Control-Allow-Origin ("*") to the headers vector. Each one is a heap-allocated key/value pair.',
      eventIndex: iHeaders,
    },
    {
      id: 's15-4',
      shortLabel: 'Body',
      badge: 'BODY',
      badgeTone: 'blue',
      title: errorPath ? 'An HTML error body and its entity headers are attached' : 'Body and entity headers are attached',
      body: errorPath
        ? `No file is streamed. session_process_request() sets a short ${contentType} error page (${body.length} B) as the body, then adds Content-Type and Content-Length: ${body.length} so the client knows exactly how many bytes follow.`
        : `xps_http_set_body() stores public/index.html (${body.length} B, ${contentType}). session_process_request() then adds Content-Type and Content-Length: ${body.length} so the client knows exactly how many bytes follow.`,
      eventIndex: iBody,
    },
    {
      id: 's15-5',
      shortLabel: 'Serialize',
      badge: 'SERIALIZE',
      badgeTone: 'violet',
      title: 'xps_http_res_serialize() flattens the response',
      body: `xps_http_serialize_headers() renders each header as "Key: Value\\r\\n". The serializer allocates exactly ${formatBytes(serializedLen)} and copies the response line, CRLF, headers, CRLF, and body in order — no sprintf guesswork on the wire.`,
      eventIndex: iSerialize,
    },
    {
      id: 's15-6',
      shortLabel: 'Send',
      badge: 'to_client_buff',
      badgeTone: 'green',
      title: 'One buffer moves to to_client_buff and is sent',
      body: `The serialized buffer is queued in session->to_client_buff; client_sink writes it with send() and the session destroys the response object. The client reads ${formatBytes(serializedLen)} and renders ${status} ${reason}.`,
      eventIndex: iSend,
    },
  ]

  const bodySub =
    status === 200
      ? 'public/index.html · text/html'
      : status === 400
        ? 'error page · bad request'
        : status === 403
          ? 'error page · E_PERMISSION'
          : 'error page · E_NOTFOUND'

  return {
    impactTitle:
      status === 200
        ? 'Structured response: line + 5 headers + body → one buffer'
        : `${status} ${reason} serialized just like a 200 — errors are HTTP messages too`,
    impactSummary:
      status === 200
        ? `xps_http_res_create(core, 200) writes "HTTP/1.1 200 OK" and the three default headers. The session sets the public/index.html body plus Content-Type and Content-Length, and xps_http_res_serialize() packs all ${formatBytes(serializedLen)} into to_client_buff.`
        : `Even on ${status} ${reason}, session_process_request() builds a real xps_http_res_t: "${responseLine}" with the default Date, Server, and CORS headers, a ${contentType} error page (${body.length} B), Content-Length, and a single serialized buffer of ${formatBytes(serializedLen)}.`,
    impactTone: status === 200 ? 'green' : status === 403 ? 'red' : 'amber',
    metrics: [
      {
        id: 'status',
        label: 'RESPONSE LINE',
        value: `${status} ${reason}`,
        sub: 'HTTP/1.1',
        tone: statusTone,
        provenance: 'simulated',
        provenanceNote: 'Response line produced by xps_http_res_create(core, code).',
      },
      {
        id: 'headers',
        label: 'HEADERS',
        value: String(headers.length),
        unit: 'headers',
        sub: '3 default + Content-Type + Content-Length',
        tone: 'blue',
        provenance: 'model',
        provenanceNote: 'Default headers set in xps_http_res_create(); entity headers added in session_process_request().',
      },
      {
        id: 'body',
        label: 'BODY',
        value: formatBytes(body.length),
        sub: bodySub,
        tone: errorPath ? 'amber' : 'blue',
        provenance: 'simulated',
        provenanceNote: status === 200 ? 'Body length of the public/index.html fixture.' : 'Length of the illustrative error page set as the response body.',
      },
      {
        id: 'serialized',
        label: 'SERIALIZED BUFFER',
        value: formatBytes(serializedLen),
        sub: 'queued in to_client_buff',
        tone: 'violet',
        provenance: 'derived',
        provenanceNote: 'Response line + CRLF + serialized headers + CRLF + body.',
      },
    ],
    events,
    steps,
    nodeStates: {
      client: { status: 'active', badge: status === 200 ? 'browser / curl' : 'request rejected' },
      session: { status: 'active', badge: `picked ${status}` },
      res: { status: 'healthy', badge: responseLine },
      headers: { status: 'active', badge: `${headers.length} headers` },
      serialize: { status: 'busy', badge: `${formatBytes(body.length)} → ${formatBytes(serializedLen)}` },
      out: { status: 'active', badge: formatBytes(serializedLen) },
    },
    edgeStates: {
      'c-session': { status: 'flowing', tone: 'blue' },
      'session-res': { status: 'flowing', tone: createTone },
      'res-headers': { status: 'flowing', tone: 'blue' },
      'res-ser': { status: 'flowing', tone: 'violet' },
      'headers-ser': { status: 'flowing', tone: 'blue' },
      'ser-out': { status: 'flowing', tone: 'amber' },
      'out-client': { status: 'flowing', tone: 'green' },
    },
  }
}

/* -------------------------------------------------------------------------- */
/*  Stage 16 — Config Module (Phase 2)                                        */
/* -------------------------------------------------------------------------- */

function hostForSample(hostnames: string[]): string | undefined {
  if (hostnames.length === 0) return undefined
  const first = hostnames[0].trim()
  if (first.startsWith('*.')) return `app${first.slice(1)}`
  return first
}

function simStage16(s: Record<string, string>): SimulationOutput {
  const text = s.configText ?? DEFAULT_XPS_CONFIG
  const parsed = parseXpsConfig(text)

  if (!parsed.ok || !parsed.config) {
    const first = parsed.errors[0] ?? { path: 'xps_config.json', message: 'invalid configuration' }
    const where = first.line ? ` (line ${first.line}, column ${first.column ?? 1})` : ''
    const events: EventRow[] = []
    addEvent(events, {
      time: '0.000s',
      source: 'xps_config_create()',
      destination: 'Parson',
      kind: 'PARSE',
      detail: `json_parse_file() failed at ${first.path}${where} — ${first.message}`,
      size: '—',
      tone: 'red',
      activeNodes: ['config'],
      activeEdges: [],
      seqFrom: 'config',
      seqTo: 'config',
      seqLabel: 'parse error',
    })
    addEvent(events, {
      time: '0.001s',
      source: 'main()',
      destination: 'xps_core_create()',
      kind: 'ABORT',
      detail: 'xps_config_create() returned NULL → no listeners are bound and no cores start. Fix the JSON in the Config Lab.',
      size: '—',
      tone: 'red',
      activeNodes: ['servers', 'config'],
      activeEdges: ['servers-config'],
      seqFrom: 'config',
      seqTo: 'servers',
      seqLabel: 'startup aborted',
    })
    return {
      impactTitle: 'xps_config.json failed to parse — nothing started',
      impactSummary: `${first.path}${where}: ${first.message}. xps_config_create() returns NULL, so no listeners are bound and no cores run. Open the Config Lab below, fix the JSON, and the runtime rebuilds live.`,
      impactTone: 'red',
      metrics: [
        { id: 'config', label: 'xps_config.json', value: 'INVALID', sub: `${first.path}${where}`, tone: 'red', provenance: 'derived', provenanceNote: 'JSON parse / schema validation error reported by the Config Lab parser.' },
        { id: 'servers', label: 'SERVERS', value: '0', unit: 'servers', sub: 'xps_config_create() returned NULL', tone: 'neutral', provenance: 'derived', provenanceNote: 'No server blocks exist when parsing fails.' },
        { id: 'routes', label: 'ROUTES', value: '0', unit: 'routes', sub: 'nothing to dispatch', tone: 'neutral', provenance: 'derived', provenanceNote: 'No routes are built when parsing fails.' },
        { id: 'upstreams', label: 'UPSTREAMS', value: '0', sub: 'no reverse_proxy routes', tone: 'neutral', provenance: 'derived', provenanceNote: 'No upstreams are built when parsing fails.' },
      ],
      events,
      steps: [
        {
          id: 's16-err-1',
          shortLabel: 'Parse error',
          badge: 'PARSE',
          badgeTone: 'red',
          title: 'Parson rejects xps_config.json',
          body: `${first.path}${where}: ${first.message}. xps_config_create() logs the error and returns NULL before any listener or core is created.`,
          eventIndex: 0,
        },
        {
          id: 's16-err-2',
          shortLabel: 'Fix JSON',
          badge: 'LAB',
          badgeTone: 'amber',
          title: 'Nothing starts until the JSON is valid',
          body: 'No port is bound and no request can be served. Edit the JSON in the Config Lab below — the parser reports the exact field path, and valid JSON immediately rebuilds listeners, routes, and this trace.',
          eventIndex: 1,
          callout: 'Try deleting a trailing comma or a closing brace in the Config Lab editor.',
        },
      ],
      nodeStates: {
        client: { status: 'idle', badge: 'not connected' },
        servers: { status: 'error', badge: '0 listeners bound' },
        config: { status: 'error', badge: 'parse failed' },
        file: { status: 'idle', badge: 'not configured' },
        redirect: { status: 'idle', badge: 'not configured' },
        upstream: { status: 'idle', badge: 'not configured' },
      },
      edgeStates: {
        'c-servers': { status: 'idle' },
        'servers-config': { status: 'error', tone: 'red' },
        'config-file': { status: 'idle' },
        'config-redirect': { status: 'idle' },
        'config-upstream': { status: 'idle' },
      },
    }
  }

  const runtime = buildRuntime(parsed.config)
  let fileRoutes = 0
  let redirectRoutes = 0
  let proxyRoutes = 0
  for (const server of runtime.servers) {
    for (const route of server.routes) {
      if (route.type === 'file_serve') fileRoutes += 1
      else if (route.type === 'redirect') redirectRoutes += 1
      else proxyRoutes += 1
    }
  }

  interface SampleSpec {
    port: number
    host?: string
    path: string
    clientIp: string
  }
  const samples: SampleSpec[] = []
  let routesAdded = 0
  outer: for (const server of runtime.servers) {
    const port = server.listeners[0]?.port
    if (port === undefined) continue
    const host = hostForSample(server.hostnames)
    for (const route of server.routes) {
      if (routesAdded >= 5) break outer
      samples.push({ port, host, path: route.req_path, clientIp: '127.0.0.1' })
      routesAdded += 1
    }
  }
  const probingServer = runtime.servers.find((server) => server.listeners.length > 0)
  if (probingServer) {
    samples.push({
      port: probingServer.listeners[0].port,
      host: hostForSample(probingServer.hostnames),
      path: '/does-not-exist',
      clientIp: '127.0.0.1',
    })
  }

  const events: EventRow[] = []
  let clock = 0
  const nextTime = () => {
    const value = clock
    clock += 0.012
    return `${value.toFixed(3)}s`
  }

  let fileHits = 0
  let redirectHits = 0
  let proxyHits = 0

  samples.forEach((sample) => {
    addEvent(events, {
      time: nextTime(),
      source: 'HTTP Client',
      destination: `listener :${sample.port}`,
      kind: 'REQUEST',
      detail: `GET ${sample.path} HTTP/1.1${sample.host ? ` · Host: ${sample.host}` : ''} → port ${sample.port} from ${sample.clientIp}`,
      size: '—',
      tone: 'blue',
      activeNodes: ['client', 'servers'],
      activeEdges: ['c-servers'],
      seqFrom: 'client',
      seqTo: 'servers',
      seqLabel: `GET ${sample.path}`,
    })

    const res: XpsResolvedResponse = resolveXpsRequest(
      runtime,
      {
        port: sample.port,
        host: sample.host,
        path: sample.path,
        clientIp: sample.clientIp,
        acceptEncoding: 'gzip',
      },
      { directoryBrowsing: false },
    )

    const routeType = res.matched?.route.type
    if (routeType === 'file_serve') fileHits += 1
    else if (routeType === 'redirect') redirectHits += 1
    else if (routeType === 'reverse_proxy') proxyHits += 1

    res.trace.forEach((step) => {
      let source = 'xps_config_lookup()'
      let destination = 'xps_config_lookup()'
      let activeNodes: string[] = ['config']
      let activeEdges: string[] = []
      let seqFrom: string | undefined
      let seqTo: string | undefined
      let seqLabel: string | undefined

      if (step.id === 'listener') {
        activeNodes = ['servers', 'config']
        activeEdges = ['c-servers', 'servers-config']
        seqFrom = 'client'
        seqTo = 'servers'
        seqLabel = `port ${sample.port}`
      } else if (step.id === 'hostname') {
        activeNodes = ['servers', 'config']
        activeEdges = ['servers-config']
        seqFrom = 'servers'
        seqTo = 'config'
        seqLabel = `Host: ${sample.host ?? 'localhost'}`
      } else if (step.id === 'route') {
        activeNodes = ['config']
        activeEdges = ['servers-config']
        seqFrom = 'servers'
        seqTo = 'config'
        seqLabel = 'longest prefix'
      } else if (step.id === 'policy') {
        activeNodes = ['config']
        activeEdges = ['servers-config']
        destination = 'IP policy'
      } else if (step.id === 'action') {
        source = 'session_process_request()'
        if (routeType === 'redirect') {
          activeNodes = ['config', 'redirect']
          activeEdges = ['config-redirect']
          destination = 'redirect'
          seqFrom = 'config'
          seqTo = 'redirect'
          const location = res.headers.find(([key]) => key === 'Location')?.[1] ?? ''
          seqLabel = `Location: ${location}`
        } else {
          activeNodes = ['config', 'upstream']
          activeEdges = ['config-upstream']
          destination = `upstream ${res.upstream?.target ?? '?'}`
          seqFrom = 'config'
          seqTo = 'upstream'
          seqLabel = res.upstream ? `→ ${res.upstream.target}` : 'reverse_proxy'
        }
      } else if (step.id === 'file' || step.id === 'directory' || step.id === 'gzip') {
        source = 'session_process_request()'
        activeNodes = ['config', 'file']
        activeEdges = ['config-file']
        destination = step.id === 'file' ? 'file_serve' : step.id === 'directory' ? 'xps_directory_browsing()' : 'xps_gzip_t'
        if (step.id === 'file') {
          seqFrom = 'config'
          seqTo = 'file'
          seqLabel = 'file_path'
        } else if (step.id === 'directory') {
          seqFrom = 'config'
          seqTo = 'file'
          seqLabel = 'dir_path fallback'
        }
      } else if (step.id === 'response') {
        const branch =
          res.error || !res.matched
            ? 'config'
            : res.matched.route.type === 'redirect'
              ? 'redirect'
              : res.matched.route.type === 'reverse_proxy'
                ? 'upstream'
                : 'file'
        source = res.error ? 'xps_session' : 'client_sink'
        destination = 'HTTP Client'
        activeNodes = res.error ? ['config', 'client'] : [branch, 'client']
        activeEdges = []
        seqFrom = branch
        seqTo = 'client'
        seqLabel = `${res.status} ${res.reason}`
      }

      const event: Omit<EventRow, 'index'> = {
        time: nextTime(),
        source,
        destination,
        kind: step.label,
        detail: step.detail,
        size: step.id === 'response' ? formatBytes(res.wireBytes) : '—',
        tone: step.tone,
        activeNodes,
        activeEdges,
      }
      if (seqFrom && seqTo) {
        event.seqFrom = seqFrom
        event.seqTo = seqTo
        event.seqLabel = seqLabel
      }
      addEvent(events, event)
    })
  })

  const steps: GuidedStep[] = []
  const listenerIdx = events.findIndex((event) => event.kind === 'LISTENER')
  if (listenerIdx >= 0) {
    const ports = Array.from(new Set(runtime.listeners.map((listener) => `:${listener.port}`))).join(' ')
    steps.push({
      id: 's16-1',
      shortLabel: 'Listener',
      badge: 'LOOKUP',
      badgeTone: 'blue',
      title: 'Listeners come straight from xps_config.json',
      body: `Parson parsed ${runtime.servers.length} server block${runtime.servers.length === 1 ? '' : 's'} and ${runtime.listeners.length} listener${runtime.listeners.length === 1 ? '' : 's'} (${ports}). xps_config_lookup() first narrows to servers that listen on the client's port — before any route is considered.`,
      callout: 'This Config Lab is live: edit xps_config.json below and the runtime cards, request tester, and this trace rebuild on every keystroke.',
      eventIndex: listenerIdx,
    })
  }
  const routeIdx = events.findIndex((event) => event.kind === 'ROUTE')
  if (routeIdx >= 0) {
    steps.push({
      id: 's16-2',
      shortLabel: 'Prefix',
      badge: 'ROUTE',
      badgeTone: 'violet',
      title: 'The longest req_path prefix wins',
      body: 'After matching the listener port and Host header, every route is tested with str_starts_with(pathname, req_path). The longest matching prefix is selected, so "/api" beats "/" for /api/users while /index.html falls back to "/".',
      eventIndex: routeIdx,
    })
  }
  const fileIdx = events.findIndex((event) => event.kind === 'FILE' || event.kind === 'DIRECTORY')
  if (fileIdx >= 0) {
    const isDir = events[fileIdx].kind === 'DIRECTORY'
    steps.push({
      id: 's16-3',
      shortLabel: isDir ? 'No index' : 'file_serve',
      badge: isDir ? '404' : 'FILE',
      badgeTone: isDir ? 'red' : 'green',
      title: isDir
        ? 'A directory without an index file falls through to 404'
        : 'REQ_FILE_SERVE streams the resolved file',
      body: isDir
        ? 'xps_config_lookup() sees is_dir(resource_path) but none of the route index files exist, so it only sets dir_path. Stage 16 has no directory browsing yet — session returns 404 Not Found. Stage 17 adds xps_directory_browsing() to turn this into an HTML listing.'
        : 'lookup->file_path points at the requested file (or an index file found inside the directory). session_process_request() opens it with xps_file_create(), adds a Content-Type from xps_mime.c, and pipes its bytes to the client with 200 OK.',
      eventIndex: fileIdx,
    })
  }
  const redirectIdx = events.findIndex((event) => event.kind === 'REDIRECT')
  if (redirectIdx >= 0) {
    steps.push({
      id: 's16-4',
      shortLabel: 'Redirect',
      badge: '3xx',
      badgeTone: 'amber',
      title: 'REQ_REDIRECT answers with a status code + Location',
      body: 'The session creates an xps_http_res with the configured http_status_code (for example 302 Found), adds Location: redirect_url, serializes it, and queues it in to_client_buff. No file or upstream is touched.',
      eventIndex: redirectIdx,
    })
  }
  const proxyIdx = events.findIndex((event) => event.kind === 'ROUND_ROBIN' || event.kind === 'IP_HASH')
  if (proxyIdx >= 0) {
    const isHash = events[proxyIdx].kind === 'IP_HASH'
    steps.push({
      id: 's16-5',
      shortLabel: 'Proxy',
      badge: 'PROXY',
      badgeTone: 'violet',
      title: isHash ? 'REQ_REVERSE_PROXY with ip_hash' : 'REQ_REVERSE_PROXY picks an upstream',
      body: isHash
        ? 'ip_hash folds the client IP with inet_pton() and selects upstreams[hash % N], so the same client keeps landing on the same backend. The session opens an xps_upstream to that host:port and pipes bytes both ways.'
        : 'Each reverse_proxy request uses route->_round_robin_counter++ % upstreams.length to pick the next host:port. The session connects a fresh xps_upstream to it, forwards the request, and streams the upstream response back through to_client_buff.',
      eventIndex: proxyIdx,
    })
  }
  const errorRespIdx = events.findIndex((event) => event.kind === 'RESPONSE' && event.tone === 'red')
  if (errorRespIdx >= 0) {
    const detail = events[errorRespIdx].detail
    const isForbidden = detail.includes('403')
    steps.push({
      id: 's16-6',
      shortLabel: isForbidden ? '403' : '404',
      badge: isForbidden ? '403' : '404',
      badgeTone: 'red',
      title: isForbidden ? 'The route rejected the client → 403 Forbidden' : 'No matching route → 404 Not Found',
      body: isForbidden
        ? 'The path matched a route, but its IP whitelist / blacklist rejected the client. session_process_request() short-circuits with 403 Forbidden before opening any file or upstream.'
        : 'xps_config_lookup() found no route whose req_path is a prefix of the pathname (or the resolved directory had no index), so it returns E_NOTFOUND. session_process_request() turns that lookup failure into a 404 Not Found response.',
      eventIndex: errorRespIdx,
    })
  }
  if (steps.length === 0) {
    steps.push({
      id: 's16-1',
      shortLabel: 'Request',
      badge: 'LOOKUP',
      badgeTone: 'blue',
      title: 'xps_config_lookup() processed the first request',
      body: 'The runtime was built from xps_config.json and the first request was resolved through listener, hostname, and route matching.',
      eventIndex: 0,
    })
  }

  const listenerPorts = Array.from(new Set(runtime.listeners.map((listener) => `:${listener.port}`))).join(' ')
  const warnings = parsed.warnings
  const warningNote =
    warnings.length > 0
      ? `Warnings: ${warnings.slice(0, 2).map((warning) => `${warning.path} ${warning.message}`).join('; ')}`
      : 'Parsed cleanly with Parson; no warnings.'

  return {
    impactTitle:
      runtime.routeCount === 0
        ? 'No routes configured — every request answers 404'
        : `${runtime.servers.length} server${runtime.servers.length === 1 ? '' : 's'} · ${runtime.listeners.length} listener${runtime.listeners.length === 1 ? '' : 's'} · ${runtime.routeCount} route${runtime.routeCount === 1 ? '' : 's'} built from xps_config.json`,
    impactSummary: `xps_config_lookup() resolved ${samples.length} sample request${samples.length === 1 ? '' : 's'} by listener → Host → longest req_path prefix. Each matched route executes file_serve, redirect, or reverse_proxy; unmatched paths (and directories without an index file) return 404. Edit the JSON in the Config Lab below to rebuild everything live.`,
    impactTone: runtime.routeCount > 0 ? 'green' : 'amber',
    metrics: [
      {
        id: 'servers',
        label: 'SERVERS',
        value: String(runtime.servers.length),
        unit: 'servers',
        sub: `${runtime.listeners.length} listener${runtime.listeners.length === 1 ? '' : 's'} attached`,
        tone: 'blue',
        provenance: 'derived',
        provenanceNote: `Parsed from servers[] in xps_config.json (server_name "${runtime.serverName}").`,
      },
      {
        id: 'routes',
        label: 'ROUTES',
        value: String(runtime.routeCount),
        unit: 'routes',
        sub: `${fileRoutes} file_serve · ${redirectRoutes} redirect · ${proxyRoutes} reverse_proxy`,
        tone: 'green',
        provenance: 'derived',
        provenanceNote: 'Counted from every server block routes[] array in the live config.',
      },
      {
        id: 'upstreams',
        label: 'UPSTREAMS',
        value: String(runtime.upstreamSlots),
        sub: runtime.upstreams.length > 0 ? runtime.upstreams.join(' · ') : 'no reverse_proxy upstreams',
        tone: runtime.upstreamSlots > 0 ? 'violet' : 'neutral',
        provenance: 'derived',
        provenanceNote: 'Total host:port upstream entries across reverse_proxy routes.',
      },
      {
        id: 'config',
        label: 'xps_config.json',
        value: 'VALID',
        sub: `server_name: "${runtime.serverName}"`,
        tone: 'green',
        provenance: 'derived',
        provenanceNote: warningNote,
      },
    ],
    events,
    steps,
    nodeStates: {
      client: { status: 'active', badge: `${samples.length} sample request${samples.length === 1 ? '' : 's'}` },
      servers: {
        status: runtime.listeners.length > 0 ? 'healthy' : 'idle',
        badge: `${runtime.listeners.length} bound · ${listenerPorts || 'none'}`,
      },
      config: { status: 'busy', badge: `${runtime.routeCount} routes checked` },
      file: {
        status: fileHits > 0 ? 'active' : fileRoutes > 0 ? 'healthy' : 'idle',
        badge: fileRoutes > 0 ? `${fileRoutes} file_serve route${fileRoutes === 1 ? '' : 's'}` : 'not configured',
      },
      redirect: {
        status: redirectHits > 0 ? 'active' : redirectRoutes > 0 ? 'healthy' : 'idle',
        badge: redirectRoutes > 0 ? `${redirectRoutes} redirect route${redirectRoutes === 1 ? '' : 's'}` : 'not configured',
      },
      upstream: {
        status: proxyHits > 0 ? 'active' : proxyRoutes > 0 ? 'healthy' : 'idle',
        badge: proxyRoutes > 0 ? `${runtime.upstreams.length} upstream target${runtime.upstreams.length === 1 ? '' : 's'}` : 'not configured',
      },
    },
    edgeStates: {
      'c-servers': { status: 'flowing', tone: 'blue' },
      'servers-config': { status: 'flowing', tone: 'blue' },
      'config-file': fileHits > 0 ? { status: 'flowing', tone: 'green' } : { status: 'idle' },
      'config-redirect': redirectHits > 0 ? { status: 'flowing', tone: 'amber' } : { status: 'idle' },
      'config-upstream': proxyHits > 0 ? { status: 'flowing', tone: 'violet' } : { status: 'idle' },
    },
  }
}

/* -------------------------------------------------------------------------- */
/*  Stage 17 — Directory Browsing (Phase 2)                                   */
/* -------------------------------------------------------------------------- */

function simStage17(s: Record<string, string>): SimulationOutput {
  const rawFolder = s.folder ?? 'browse'
  const folder = rawFolder === 'index' || rawFolder === 'empty' ? rawFolder : 'browse'
  const events: EventRow[] = []
  const add = (event: Omit<EventRow, 'index'>) => addEvent(events, event)

  if (folder === 'index') {
    const indexEntry = getVirtualEntry('public/index.html')
    const body = indexEntry?.body ?? ''
    const bodyBytes = body.length
    const headersText = [
      ['Date', 'Sat, 19 Dec 2026 00:00:00 GMT'],
      ['Server', 'eXpServer'],
      ['Access-Control-Allow-Origin', '*'],
      ['Content-Type', 'text/html'],
      ['Content-Length', String(bodyBytes)],
    ]
      .map(([key, value]) => `${key}: ${value}`)
      .join('\r\n')
    const responseLen = 'HTTP/1.1 200 OK'.length + 2 + headersText.length + 2 + bodyBytes

    const iReq = add({
      time: '0.000s',
      source: 'HTTP Client',
      destination: 'xps_session',
      kind: 'REQUEST',
      detail: 'GET / HTTP/1.1 · Host: localhost:8001',
      size: '—',
      tone: 'blue',
      activeNodes: ['client', 'session'],
      activeEdges: ['c-session'],
      seqFrom: 'client',
      seqTo: 'session',
      seqLabel: 'GET /',
    })
    const iLookup = add({
      time: '0.004s',
      source: 'xps_session',
      destination: 'xps_config_lookup()',
      kind: 'LOOKUP',
      detail: 'route "/" is file_serve → resource_path = ../public/ (directory "/")',
      size: '—',
      tone: 'blue',
      activeNodes: ['session', 'config'],
      activeEdges: ['session-config'],
      seqFrom: 'session',
      seqTo: 'config',
      seqLabel: 'xps_config_lookup()',
    })
    const iIsDir = add({
      time: '0.005s',
      source: 'xps_config_lookup()',
      destination: 'public/',
      kind: 'IS_DIR',
      detail: 'is_dir("public") → true · probing route index [index.html]',
      size: '—',
      tone: 'amber',
      activeNodes: ['config', 'fs'],
      activeEdges: ['config-fs'],
      seqFrom: 'config',
      seqTo: 'fs',
      seqLabel: 'index probe',
    })
    const iIndex = add({
      time: '0.006s',
      source: 'xps_config_lookup()',
      destination: 'lookup->file_path',
      kind: 'INDEX',
      detail: 'is_file("public/index.html") → true → lookup->file_path = resource_path; lookup->dir_path stays NULL',
      size: '—',
      tone: 'green',
      activeNodes: ['config', 'fs'],
      activeEdges: ['config-fs'],
      seqFrom: 'config',
      seqTo: 'fs',
      seqLabel: 'index.html found',
    })
    const iFile = add({
      time: '0.008s',
      source: 'session_process_request()',
      destination: 'xps_file',
      kind: 'FILE',
      detail: `lookup->dir_path == NULL → skip xps_directory_browsing(); xps_file_create("public/index.html") streams ${formatBytes(bodyBytes)}`,
      size: formatBytes(bodyBytes),
      tone: 'green',
      activeNodes: ['session', 'fs', 'html'],
      activeEdges: ['fs-html'],
      seqFrom: 'fs',
      seqTo: 'html',
      seqLabel: 'index.html → body',
    })
    const iResponse = add({
      time: '0.010s',
      source: 'xps_session',
      destination: 'xps_http_res_t',
      kind: 'RESPONSE',
      detail: `xps_http_res_create(core, 200) · Content-Type: text/html · Content-Length: ${bodyBytes}; body = public/index.html`,
      size: formatBytes(bodyBytes),
      tone: 'green',
      activeNodes: ['session', 'config', 'html'],
      activeEdges: ['html-session'],
      seqFrom: 'html',
      seqTo: 'session',
      seqLabel: '200 OK · set_body()',
    })
    const iSend = add({
      time: '0.012s',
      source: 'client_sink',
      destination: 'HTTP Client',
      kind: 'SEND',
      detail: `send() writes the ${formatBytes(responseLen)} serialized response (headers + index.html) — xps_directory_browsing() was never called`,
      size: formatBytes(responseLen),
      tone: 'green',
      activeNodes: ['session', 'html', 'client'],
      activeEdges: ['session-client'],
      seqFrom: 'session',
      seqTo: 'client',
      seqLabel: '200 OK · index.html',
    })

    const steps: GuidedStep[] = [
      {
        id: 's17-1',
        shortLabel: 'Request',
        badge: 'REQUEST',
        badgeTone: 'blue',
        title: 'Browser requests the directory root /',
        body: 'GET / arrives on port 8001. session_process_request() calls xps_config_lookup() with pathname "/" before it decides how to produce a body.',
        eventIndex: iReq,
      },
      {
        id: 's17-2',
        shortLabel: 'Lookup',
        badge: 'LOOKUP',
        badgeTone: 'blue',
        title: 'Route "/" maps / into ../public/',
        body: 'path_join(route->dir_path, "/") produces public/. It is not a regular file, so the lookup checks is_dir() and then probes the route index list — index.html.',
        eventIndex: iLookup,
      },
      {
        id: 's17-3',
        shortLabel: 'Index hit',
        badge: 'INDEX',
        badgeTone: 'green',
        title: 'index.html exists → file_path is set',
        body: 'is_file("public/index.html") succeeds. lookup->file_path points at index.html and lookup->dir_path stays NULL, so the directory-browsing fallback is never triggered.',
        eventIndex: iIndex,
      },
      {
        id: 's17-4',
        shortLabel: 'Stream file',
        badge: 'FILE',
        badgeTone: 'green',
        title: 'xps_file streams index.html directly',
        body: `Because dir_path is NULL, session_process_request() opens public/index.html with xps_file_create() and pipes its ${formatBytes(bodyBytes)} straight to session->file_sink.`,
        eventIndex: iFile,
      },
      {
        id: 's17-5',
        shortLabel: 'Headers',
        badge: '200 OK',
        badgeTone: 'green',
        title: '200 OK with Content-Type + Content-Length',
        body: `The response carries text/html and Content-Length: ${bodyBytes}. Response line, headers, and body serialize into ${formatBytes(responseLen)} and are queued in to_client_buff.`,
        eventIndex: iResponse,
      },
      {
        id: 's17-6',
        shortLabel: 'Send',
        badge: 'SEND',
        badgeTone: 'green',
        title: 'Response sent — no directory listing',
        body: 'client_sink writes the serialized response and the browser renders public/index.html. Switch the control to public/docs/ or public/empty/ to see xps_directory_browsing() take over when the index probe fails.',
        eventIndex: iSend,
        callout: 'The index file always wins: directory browsing only runs when every configured index file is missing.',
      },
    ]

    return {
      impactTitle: 'index.html wins — xps_directory_browsing() is never called',
      impactSummary:
        'xps_config_lookup() finds public/index.html while probing the route index list, so it sets file_path and leaves dir_path NULL. session_process_request() streams the file directly: 200 OK, text/html, Content-Length set, no listing generated.',
      impactTone: 'green',
      metrics: [
        {
          id: 'mode',
          label: 'RESOLUTION',
          value: 'index.html',
          sub: 'lookup->file_path = public/index.html',
          tone: 'green',
          provenance: 'model',
          provenanceNote: 'xps_config_lookup() sets file_path when a route index file exists.',
        },
        {
          id: 'entries',
          label: 'INDEX PROBED',
          value: '1',
          unit: 'file',
          sub: 'public/index.html served directly',
          tone: 'blue',
          provenance: 'derived',
          provenanceNote: 'Route "/" index list is ["index.html"] in the Stage 16/17 configuration.',
        },
        {
          id: 'index',
          label: 'dir_path',
          value: 'NULL',
          sub: 'browsing fallback stays idle',
          tone: 'green',
          provenance: 'simulated',
          provenanceNote: 'xps_config_lookup() only sets dir_path when no index file is found.',
        },
        {
          id: 'response',
          label: 'RESPONSE',
          value: '200 OK',
          sub: `${formatBytes(bodyBytes)} · text/html`,
          tone: 'green',
          provenance: 'simulated',
          provenanceNote: 'Body length of the public/index.html fixture.',
        },
      ],
      events,
      steps,
      nodeStates: {
        client: { status: 'active', badge: 'GET /' },
        session: { status: 'active', badge: 'REQ_FILE_SERVE' },
        config: { status: 'healthy', badge: 'file_path = public/index.html' },
        fs: { status: 'healthy', badge: 'public/ · index.html found' },
        dir: { status: 'idle', badge: 'not called' },
        html: { status: 'active', badge: `index.html · ${formatBytes(bodyBytes)}` },
      },
      edgeStates: {
        'c-session': { status: 'flowing', tone: 'blue' },
        'session-config': { status: 'flowing', tone: 'blue' },
        'config-fs': { status: 'flowing', tone: 'blue' },
        'fs-dir': { status: 'idle' },
        'dir-html': { status: 'idle' },
        'fs-html': { status: 'flowing', tone: 'green' },
        'html-session': { status: 'flowing', tone: 'green' },
        'session-client': { status: 'flowing', tone: 'green' },
      },
    }
  }

  // Directory listing fallback: /docs/ (3 entries) or /empty/ (0 entries)
  const isEmpty = folder === 'empty'
  const url = isEmpty ? '/empty/' : '/docs/'
  const virtualDir = isEmpty ? 'public/empty' : 'public/docs'
  const dirLabel = isEmpty ? 'empty/' : 'docs/'
  const entries = listVirtualDirectory(virtualDir)
  const listing = generateDirectoryListing(virtualDir, url)
  const listingBytes = listing.length
  const dirCount = entries.filter((entry) => entry.kind === 'dir').length
  const fileCount = entries.length - dirCount
  const names = entries.map((entry) => (entry.kind === 'dir' ? `${entry.name}/` : entry.name)).join(', ')
  const statBits = entries
    .slice(0, 4)
    .map((entry) =>
      entry.kind === 'dir'
        ? `S_ISDIR("${entry.name}") → "${entry.name}/"`
        : `S_ISREG("${entry.name}") ${formatBytes(entry.size)}`,
    )
    .join(' · ')

  const iReq = add({
    time: '0.000s',
    source: 'HTTP Client',
    destination: 'xps_session',
    kind: 'REQUEST',
    detail: `GET ${url} HTTP/1.1 · Host: localhost:8001`,
    size: '—',
    tone: 'blue',
    activeNodes: ['client', 'session'],
    activeEdges: ['c-session'],
    seqFrom: 'client',
    seqTo: 'session',
    seqLabel: `GET ${url}`,
  })
  const iLookup = add({
    time: '0.004s',
    source: 'xps_session',
    destination: 'xps_config_lookup()',
    kind: 'LOOKUP',
    detail: `route "/" is file_serve → resource_path = ../${virtualDir}/`,
    size: '—',
    tone: 'blue',
    activeNodes: ['session', 'config'],
    activeEdges: ['session-config'],
    seqFrom: 'session',
    seqTo: 'config',
    seqLabel: 'xps_config_lookup()',
  })
  const iIsDir = add({
    time: '0.005s',
    source: 'xps_config_lookup()',
    destination: 'is_dir()',
    kind: 'IS_DIR',
    detail: `is_dir("${virtualDir}") → true · probing route index [index.html]`,
    size: '—',
    tone: 'amber',
    activeNodes: ['config', 'fs'],
    activeEdges: ['config-fs'],
    seqFrom: 'config',
    seqTo: 'fs',
    seqLabel: 'index probe',
  })
  const iFallback = add({
    time: '0.006s',
    source: 'xps_config_lookup()',
    destination: 'lookup->dir_path',
    kind: 'FALLBACK',
    detail: `is_file("${virtualDir}/index.html") → false → lookup->dir_path = resource_path ("${virtualDir}"); lookup->file_path stays NULL`,
    size: '—',
    tone: 'amber',
    activeNodes: ['config', 'fs'],
    activeEdges: ['fs-dir'],
    seqFrom: 'config',
    seqTo: 'fs',
    seqLabel: 'no index → dir_path',
  })
  const iDirectory = add({
    time: '0.008s',
    source: 'session_process_request()',
    destination: 'xps_directory_browsing()',
    kind: 'DIRECTORY',
    detail: `lookup->dir_path != NULL → xps_directory_browsing("${virtualDir}", "${url}")`,
    size: '—',
    tone: 'violet',
    activeNodes: ['session', 'config', 'dir'],
    activeEdges: ['fs-dir'],
    seqFrom: 'session',
    seqTo: 'dir',
    seqLabel: 'xps_directory_browsing()',
  })
  const iOpen = add({
    time: '0.010s',
    source: 'xps_directory_browsing()',
    destination: 'DIR* stream',
    kind: 'OPENDIR',
    detail: `opendir("${virtualDir}") → readdir() yields ".", ".."${names ? `, ${names}` : ' and nothing else'}`,
    size: '—',
    tone: 'blue',
    activeNodes: ['dir', 'fs'],
    activeEdges: ['dir-html'],
    seqFrom: 'dir',
    seqTo: 'fs',
    seqLabel: 'opendir / readdir',
  })
  const iStat = add({
    time: '0.012s',
    source: 'xps_directory_browsing()',
    destination: 'stat()',
    kind: 'STAT',
    detail:
      entries.length > 0
        ? `${statBits} · format last-modified "%Y-%m-%d %H:%M:%S" · file size in KB`
        : 'no entries after "." and ".." → the table body gets a single "(empty directory)" row',
    size: '—',
    tone: 'amber',
    activeNodes: ['dir', 'fs'],
    activeEdges: ['dir-html'],
    seqFrom: 'dir',
    seqTo: 'fs',
    seqLabel: 'stat + mtime',
  })
  const iHtml = add({
    time: '0.014s',
    source: 'xps_directory_browsing()',
    destination: 'xps_buffer_t',
    kind: 'HTML',
    detail: `appends "<!doctype html>…<h1>Index of ${url}</h1>" + ${entries.length} table row${entries.length === 1 ? '' : 's'}${entries.length === 0 ? ' ("(empty directory)")' : ''} → ${formatBytes(listingBytes)}`,
    size: formatBytes(listingBytes),
    tone: 'violet',
    activeNodes: ['dir', 'html'],
    activeEdges: ['dir-html'],
    seqFrom: 'dir',
    seqTo: 'html',
    seqLabel: 'HTML buffer',
  })
  const iResponse = add({
    time: '0.016s',
    source: 'xps_session',
    destination: 'xps_http_res_t',
    kind: 'RESPONSE',
    detail: `xps_http_res_create(core, 200) + xps_http_res_set_body(dir_html) → Content-Type: text/html · Content-Length: ${listingBytes}`,
    size: formatBytes(listingBytes),
    tone: 'green',
    activeNodes: ['html', 'session'],
    activeEdges: ['html-session'],
    seqFrom: 'html',
    seqTo: 'session',
    seqLabel: '200 OK · set_body()',
  })
  const iSend = add({
    time: '0.018s',
    source: 'client_sink',
    destination: 'HTTP Client',
    kind: 'SEND',
    detail: `send() writes "HTTP/1.1 200 OK", headers, and the ${formatBytes(listingBytes)} HTML listing → browser renders "Index of ${url}"`,
    size: formatBytes(listingBytes),
    tone: 'green',
    activeNodes: ['session', 'client'],
    activeEdges: ['session-client'],
    seqFrom: 'session',
    seqTo: 'client',
    seqLabel: isEmpty ? '200 OK · empty listing' : '200 OK · listing',
  })

  const steps: GuidedStep[] = [
    {
      id: 's17-1',
      shortLabel: 'Request',
      badge: 'REQUEST',
      badgeTone: 'blue',
      title: isEmpty ? 'Browser requests an empty directory' : 'Browser requests /docs/, a directory without an index',
      body: isEmpty
        ? 'GET /empty/ is a valid request. The trap is that public/empty/ contains no index.html, so the lookup cannot hand back a file path.'
        : 'GET /docs/ arrives on port 8001. public/docs/ exists and holds guide.md, notes.txt, and sub/, but it has no index.html — so there is no obvious file to serve.',
      eventIndex: iReq,
    },
    {
      id: 's17-2',
      shortLabel: 'Lookup',
      badge: 'LOOKUP',
      badgeTone: 'blue',
      title: `Route "/" maps the URL to ../${virtualDir}/`,
      body: 'session_process_request() calls xps_config_lookup() with pathname ' + url + '. path_join(route->dir_path, relative) points at ' + virtualDir + ', which is not a regular file.',
      eventIndex: iLookup,
    },
    {
      id: 's17-3',
      shortLabel: 'Probe',
      badge: 'INDEX',
      badgeTone: 'amber',
      title: 'is_dir() succeeds, but every index file misses',
      body: 'The lookup checks is_dir(resource_path) → true, then loops over route->index (["index.html"]). is_file("' + virtualDir + '/index.html") is false, so index_file_found stays false.',
      eventIndex: iIsDir,
    },
    {
      id: 's17-4',
      shortLabel: 'Fallback',
      badge: 'DIR_PATH',
      badgeTone: 'amber',
      title: 'No index file → lookup->dir_path = resource_path',
      body: 'Instead of freeing resource_path and returning 404 like Stage 16, xps_config_lookup() stores the directory in lookup->dir_path and leaves file_path NULL. That single field is the signal for directory browsing.',
      eventIndex: iFallback,
      callout: 'Stage 16 returned 404 here; Stage 17 turns the same lookup result into a 200 OK listing.',
    },
    {
      id: 's17-5',
      shortLabel: 'Browse',
      badge: 'directory',
      badgeTone: 'violet',
      title: 'session calls xps_directory_browsing(dir_path, pathname)',
      body: 'session_process_request() sees lookup->dir_path is set and invokes xps_directory_browsing(). The function opens ' + virtualDir + ' with opendir(), walks entries with readdir(), and classifies each with stat() and S_ISDIR / S_ISREG.' + (isEmpty ? ' Only "." and ".." come back, so no entries are added.' : ' It sorts directories first and emits name, size in KB, and last-modified time for each entry.'),
      eventIndex: iDirectory,
    },
    {
      id: 's17-6',
      shortLabel: 'HTML body',
      badge: 'HTML',
      badgeTone: 'violet',
      title: 'The generated HTML page becomes the response body',
      body: `xps_directory_browsing() returns an xps_buffer_t holding the complete page — "<h1>Index of ${url}</h1>" plus ${entries.length} row${entries.length === 1 ? '' : 's'}${entries.length === 0 ? ' with "(empty directory)"' : ''} (${formatBytes(listingBytes)}). session_process_request() wraps it in xps_http_res_create(core, 200), sets text/html and Content-Length, and serializes it for to_client_buff.`,
      eventIndex: iHtml,
    },
    {
      id: 's17-7',
      shortLabel: 'Send',
      badge: '200 OK',
      badgeTone: 'green',
      title: 'Browser renders the directory index',
      body: `client_sink sends "HTTP/1.1 200 OK" with the ${formatBytes(listingBytes)} HTML listing. Every entry is a clickable link${isEmpty ? ' — the table simply says "(empty directory)"' : ''}. closedir() releases the DIR* stream after the buffer is built.`,
      eventIndex: iResponse,
    },
  ]

  const entriesSub = entries.length === 0 ? 'empty directory' : `${dirCount} dir · ${fileCount} file${fileCount === 1 ? '' : 's'}`

  return {
    impactTitle: isEmpty
      ? 'Empty directory still returns a valid HTML page'
      : 'No index file → generated HTML listing for /docs/',
    impactSummary: isEmpty
      ? 'xps_config_lookup() sets dir_path when the index probe misses. xps_directory_browsing() then runs opendir() / readdir() over public/empty/, finds only "." and "..", and still returns a 200 OK page whose table contains an "(empty directory)" row.'
      : `xps_config_lookup() sets dir_path when index.html is missing. session_process_request() calls xps_directory_browsing(), which walks public/docs/ with opendir(), readdir(), and stat() and returns a ${formatBytes(listingBytes)} text/html table listing sub/, guide.md, and notes.txt with size in KB and last-modified time.`,
    impactTone: isEmpty ? 'amber' : 'green',
    metrics: [
      {
        id: 'mode',
        label: 'RESOLUTION',
        value: 'Directory listing',
        sub: `xps_directory_browsing("${virtualDir}")`,
        tone: 'violet',
        provenance: 'model',
        provenanceNote: 'xps_config_lookup() sets dir_path when no index file exists in the directory.',
      },
      {
        id: 'entries',
        label: 'ENTRIES',
        value: String(entries.length),
        unit: entries.length === 1 ? 'entry' : 'entries',
        sub: entriesSub,
        tone: entries.length > 0 ? 'blue' : 'amber',
        provenance: 'derived',
        provenanceNote: `Counted from the ${virtualDir} virtual directory fixture.`,
      },
      {
        id: 'index',
        label: 'INDEX PROBE',
        value: 'Not found',
        sub: 'index.html missing → dir_path set',
        tone: 'amber',
        provenance: 'model',
        provenanceNote: 'The route index list is ["index.html"]; the probe fails.',
      },
      {
        id: 'response',
        label: 'RESPONSE',
        value: '200 OK',
        sub: `${formatBytes(listingBytes)} · text/html`,
        tone: 'green',
        provenance: 'derived',
        provenanceNote: 'Byte length of the HTML listing generated for the fixture directory.',
      },
    ],
    events,
    steps,
    nodeStates: {
      client: { status: 'active', badge: `GET ${url}` },
      session: { status: 'active', badge: 'REQ_FILE_SERVE' },
      config: { status: 'healthy', badge: `dir_path = ${virtualDir}` },
      fs: { status: 'healthy', badge: `${dirLabel} no index.html` },
      dir: { status: 'busy', badge: `${entries.length} entr${entries.length === 1 ? 'y' : 'ies'} walked` },
      html: { status: 'active', badge: `generated HTML · ${formatBytes(listingBytes)}` },
    },
    edgeStates: {
      'c-session': { status: 'flowing', tone: 'blue' },
      'session-config': { status: 'flowing', tone: 'blue' },
      'config-fs': { status: 'flowing', tone: 'amber' },
      'fs-dir': { status: 'flowing', tone: 'amber' },
      'dir-html': { status: 'flowing', tone: 'violet' },
      'fs-html': { status: 'idle' },
      'html-session': { status: 'flowing', tone: 'green' },
      'session-client': { status: 'flowing', tone: 'green' },
    },
  }
}

/* -------------------------------------------------------------------------- */
/*  Stage 18 — IP Whitelist / Blacklist (Phase 2)                             */
/* -------------------------------------------------------------------------- */

type IpRuleKind = 'both' | 'whitelist' | 'blacklist' | 'none'

function ipListsForRule(rule: IpRuleKind): { whitelist: string[]; blacklist: string[] } {
  if (rule === 'whitelist') return { whitelist: ['127.0.0.1', '127.0.0.2'], blacklist: [] }
  if (rule === 'blacklist') return { whitelist: [], blacklist: ['127.0.0.2'] }
  if (rule === 'none') return { whitelist: [], blacklist: [] }
  return { whitelist: ['127.0.0.1', '127.0.0.2'], blacklist: ['127.0.0.2'] }
}

function simStage18(s: Record<string, string>): SimulationOutput {
  const rawRule = s.rule ?? 'both'
  const rule: IpRuleKind =
    rawRule === 'whitelist' || rawRule === 'blacklist' || rawRule === 'none' ? rawRule : 'both'
  const rawIp = s.clientIp ?? '127.0.0.1'
  const clientIp = ['127.0.0.1', '127.0.0.2', '127.0.0.3'].includes(rawIp) ? rawIp : '127.0.0.1'

  const { whitelist, blacklist } = ipListsForRule(rule)
  const preset = parseXpsConfig(presetForStage(18).text)
  const config = preset.config!
  const route = config.servers[0].routes[0]
  route.ip_whitelist = whitelist
  route.ip_blacklist = blacklist
  const runtime = buildRuntime(config)

  const res = resolveXpsRequest(
    runtime,
    { port: 8001, host: 'localhost', path: '/', clientIp, acceptEncoding: 'identity' },
    { directoryBrowsing: true },
  )
  const allowed = isIpAllowed(whitelist, blacklist, clientIp)
  const policyReason = ipPolicyReason(whitelist, blacklist, clientIp)
  const indexBody = getVirtualEntry('public/index.html')?.body ?? ''
  const bodyBytes = res.bodyBytes
  const wireBytes = res.wireBytes
  const headerCount = res.headers.length

  const effectiveList = whitelist.filter((ip) => !blacklist.includes(ip))
  const precedenceNote =
    rule === 'both'
      ? `whitelist wins — [${whitelist.join(', ')}] minus blacklist [${blacklist.join(', ')}] leaves [${effectiveList.join(', ')}]`
      : rule === 'whitelist'
        ? 'whitelist only — an IP must appear in ip_whitelist to pass'
        : rule === 'blacklist'
          ? 'blacklist only — every IP passes except the listed ones'
          : 'no lists configured — no policy check is attached to the route'

  const listsSummary =
    rule === 'both'
      ? 'ip_whitelist + ip_blacklist'
      : rule === 'whitelist'
        ? 'ip_whitelist only'
        : rule === 'blacklist'
          ? 'ip_blacklist only'
          : 'no IP lists'

  const policyDetail = `${clientIp} → ${allowed ? 'allowed' : 'denied'} (${policyReason}) · ${precedenceNote}`
  const responseDetail = `xps_http_res_serialize() → HTTP/1.1 ${res.status} ${res.reason} · Content-Type: text/html · Content-Length: ${bodyBytes} · ${headerCount} headers · ${formatBytes(wireBytes)}`

  const events: EventRow[] = []
  const add = (event: Omit<EventRow, 'index'>) => addEvent(events, event)

  const iReq = add({
    time: '0.000s',
    source: 'HTTP Client',
    destination: 'xps_config_lookup()',
    kind: 'REQUEST',
    detail: `GET / HTTP/1.1 · Host: localhost:8001 · source ${clientIp}${clientIp === '127.0.0.2' ? ' (curl --interface 127.0.0.2)' : ''}`,
    size: '—',
    tone: 'blue',
    activeNodes: ['client', 'lookup'],
    activeEdges: ['c-lookup'],
    seqFrom: 'client',
    seqTo: 'lookup',
    seqLabel: `GET / from ${clientIp}`,
  })
  const iLookup = add({
    time: '0.004s',
    source: 'xps_config_lookup()',
    destination: 'route policy fields',
    kind: 'LOOKUP',
    detail: `longest prefix "/" → file_serve · ip_whitelist [${whitelist.join(', ') || '—'}] · ip_blacklist [${blacklist.join(', ') || '—'}]`,
    size: '—',
    tone: 'blue',
    activeNodes: ['lookup', 'rule'],
    activeEdges: ['lookup-rule'],
    seqFrom: 'lookup',
    seqTo: 'rule',
    seqLabel: 'route matched → policy',
  })
  const iPolicy = add({
    time: '0.006s',
    source: 'route policy fields',
    destination: allowed ? 'session_process_request()' : 'HTTP 403 Forbidden',
    kind: 'POLICY',
    detail: policyDetail,
    size: '—',
    tone: allowed ? 'green' : 'red',
    activeNodes: allowed ? ['rule', 'session'] : ['rule', 'deny'],
    activeEdges: allowed ? ['rule-session'] : ['rule-deny'],
    seqFrom: 'rule',
    seqTo: allowed ? 'session' : 'deny',
    seqLabel: allowed ? 'allowed' : 'denied → 403',
  })
  const iAction = allowed
    ? add({
        time: '0.008s',
        source: 'session_process_request()',
        destination: 'xps_file',
        kind: 'ACTION',
        detail: `REQ_FILE_SERVE → xps_file_create("public/index.html") · dir_path ../public/ · index [index.html]`,
        size: formatBytes(bodyBytes),
        tone: 'green',
        activeNodes: ['session', 'file'],
        activeEdges: ['session-file'],
        seqFrom: 'session',
        seqTo: 'file',
        seqLabel: 'file_serve',
      })
    : add({
        time: '0.008s',
        source: 'session_process_request()',
        destination: 'HTTP 403 Forbidden',
        kind: 'DENY',
        detail: `returns HTTP_FORBIDDEN before any action — ${clientIp} rejected by policy · no xps_file_create(), no index.html, no upstream`,
        size: '—',
        tone: 'red',
        activeNodes: ['rule', 'deny'],
        activeEdges: ['rule-deny'],
        seqFrom: 'rule',
        seqTo: 'deny',
        seqLabel: '403 Forbidden',
      })
  const iResponse = add({
    time: '0.010s',
    source: allowed ? 'session_process_request()' : 'xps_http_res_create(core, 403)',
    destination: 'to_client_buff',
    kind: 'RESPONSE',
    detail: responseDetail,
    size: formatBytes(wireBytes),
    tone: allowed ? 'green' : 'red',
    activeNodes: allowed ? ['session', 'file', 'out'] : ['deny', 'out'],
    activeEdges: allowed ? ['file-out'] : ['deny-out'],
    seqFrom: allowed ? 'file' : 'deny',
    seqTo: 'out',
    seqLabel: `${res.status} ${res.reason}`,
  })
  const iSend = add({
    time: '0.012s',
    source: 'client_sink',
    destination: 'HTTP Client',
    kind: 'SEND',
    detail: allowed
      ? `send() writes ${formatBytes(wireBytes)} — the browser renders public/index.html (${indexBody.length} B, 200 OK)`
      : `send() writes ${formatBytes(wireBytes)} — curl prints "HTTP/1.1 403 Forbidden"; public/index.html is never opened`,
    size: formatBytes(wireBytes),
    tone: allowed ? 'green' : 'red',
    activeNodes: ['out', 'client'],
    activeEdges: ['out-client'],
    seqFrom: 'out',
    seqTo: 'client',
    seqLabel: `${res.status} ${res.reason}`,
  })

  const steps: GuidedStep[] = [
    {
      id: 's18-1',
      shortLabel: 'Request',
      badge: 'REQUEST',
      badgeTone: 'blue',
      title: `Request arrives from ${clientIp}`,
      body: allowed
        ? `GET / reaches port 8001. The route sees the client's source address ${clientIp} — with curl you choose it using --interface ${clientIp}.`
        : `GET / reaches port 8001 from source address ${clientIp}. Before the route opens any file, it will consult its two IP vectors.`,
      eventIndex: iReq,
    },
    {
      id: 's18-2',
      shortLabel: 'Route match',
      badge: 'LOOKUP',
      badgeTone: 'blue',
      title: 'xps_config_lookup() matches "/" → file_serve',
      body: rule === 'none'
        ? 'The longest req_path prefix is "/" → file_serve. This route has empty ip_whitelist and ip_blacklist vectors, so no policy check is attached to it.'
        : `The longest req_path prefix is "/" → file_serve. parse_route() initialized ip_whitelist [${whitelist.join(', ') || '—'}] and ip_blacklist [${blacklist.join(', ') || '—'}] on this route, so the session runs the IP policy before any file or upstream.`,
      eventIndex: iLookup,
    },
    {
      id: 's18-3',
      shortLabel: 'Policy',
      badge: 'POLICY',
      badgeTone: allowed ? 'green' : 'red',
      title: allowed ? `${clientIp} passes the IP policy` : `${clientIp} is rejected by the IP policy`,
      body:
        rule === 'both'
          ? `Whitelist wins: elements of ip_blacklist are removed from ip_whitelist first — [${whitelist.join(', ')}] − [${blacklist.join(', ')}] = [${effectiveList.join(', ') || '—'}]. ${clientIp} is ${allowed ? `still on that effective list → allowed (${policyReason}).` : `not on the effective list → denied (${policyReason}).`}`
          : rule === 'whitelist'
            ? `With ip_whitelist present, only listed clients pass. ${clientIp} is ${allowed ? 'in the whitelist → allowed.' : 'missing from the whitelist → denied.'}`
            : rule === 'blacklist'
              ? `Without a whitelist, ip_blacklist alone decides. ${clientIp} is ${allowed ? 'not blacklisted → allowed.' : 'blacklisted → denied.'}`
              : 'No whitelist and no blacklist: the check is skipped and the client is allowed through.',
      eventIndex: iPolicy,
    },
    {
      id: 's18-4',
      shortLabel: allowed ? 'File action' : 'Short-circuit',
      badge: allowed ? 'ALLOWED' : '403',
      badgeTone: allowed ? 'green' : 'red',
      title: allowed
        ? 'Allowed → REQ_FILE_SERVE streams public/index.html'
        : 'Denied → HTTP_FORBIDDEN, no file or upstream touched',
      body: allowed
        ? 'session_process_request() only sees lookup results from a permitted client, so it proceeds normally: xps_file_create("public/index.html"), Content-Type text/html, Content-Length set, and the file is piped to the response.'
        : 'session_process_request() converts the failed policy check into 403 Forbidden immediately. xps_file_create() is never called and no reverse_proxy upstream is contacted, so a denied client cannot even probe which files exist.',
      eventIndex: iAction,
    },
    {
      id: 's18-5',
      shortLabel: 'Response',
      badge: 'SERIALIZE',
      badgeTone: allowed ? 'green' : 'red',
      title: `HTTP/1.1 ${res.status} ${res.reason} serialized into to_client_buff`,
      body: `xps_http_res_create(core, ${res.status}) + default headers + Content-Type: text/html + Content-Length: ${bodyBytes} serialize into ${formatBytes(wireBytes)}. ${allowed ? 'The body is the 412-byte public/index.html page.' : 'The body is a short error page explaining the policy rejection.'}`,
      eventIndex: iResponse,
    },
    {
      id: 's18-6',
      shortLabel: 'Send',
      badge: 'SEND',
      badgeTone: 'green',
      title: 'Response reaches the client',
      body: allowed
        ? 'client_sink writes the 200 OK response and the browser renders index.html. Try another client IP — 127.0.0.2 sits in both lists, so the blacklist removes it from the whitelist and it gets 403.'
        : 'client_sink sends the 403 response. To let this client through, either add its IP to ip_whitelist, remove it from ip_blacklist, or drop the lists in the config — the trace rebuilds immediately.',
      eventIndex: iSend,
      callout: rule === 'both' ? 'Precedence: when both lists exist, the blacklist removes entries from the whitelist.' : undefined,
    },
  ]

  const ruleLabel =
    rule === 'both'
      ? 'Whitelist + blacklist'
      : rule === 'whitelist'
        ? 'Whitelist only'
        : rule === 'blacklist'
          ? 'Blacklist only'
          : 'No lists configured'

  return {
    impactTitle: allowed
      ? `${clientIp} allowed → 200 OK serves public/index.html`
      : `${clientIp} denied → 403 Forbidden before any file is opened`,
    impactSummary: allowed
      ? `${ruleLabel}: ${precedenceNote}. ${clientIp} passes, so session_process_request() proceeds with REQ_FILE_SERVE and returns public/index.html (${bodyBytes} B, text/html) as a 200 OK.`
      : `${ruleLabel}: ${precedenceNote}. is_ip_allowed() returns false for ${clientIp} (${policyReason}), so session_process_request() short-circuits with HTTP 403 Forbidden and a ${bodyBytes} B error page — xps_file_create() and any reverse_proxy upstream are never reached.`,
    impactTone: allowed ? 'green' : 'red',
    metrics: [
      {
        id: 'client',
        label: 'CLIENT IP',
        value: clientIp,
        sub: ruleLabel,
        tone: 'blue',
        provenance: 'simulated',
        provenanceNote: 'Source address seen by session_process_request() when checking the route policy.',
      },
      {
        id: 'verdict',
        label: 'VERDICT',
        value: allowed ? 'ALLOWED' : 'DENIED',
        sub: policyReason,
        tone: allowed ? 'green' : 'red',
        provenance: 'derived',
        provenanceNote: 'isIpAllowed(ip_whitelist, ip_blacklist, clientIp) + ipPolicyReason().',
      },
      {
        id: 'lists',
        label: 'LISTS',
        value:
          rule === 'both'
            ? 'Blacklist wins'
            : rule === 'whitelist'
              ? 'Whitelist alone'
              : rule === 'blacklist'
                ? 'Blacklist alone'
                : 'None',
        sub: whitelist.length || blacklist.length
          ? `allow [${whitelist.join(', ') || '—'}] · deny [${blacklist.join(', ') || '—'}]`
          : 'policy check skipped',
        tone: rule === 'both' ? 'amber' : whitelist.length > 0 ? 'blue' : blacklist.length > 0 ? 'amber' : 'neutral',
        provenance: 'model',
        provenanceNote: 'Rule vectors from the route block in xps_config.json (Stage 18 experiment).',
      },
      {
        id: 'response',
        label: 'RESPONSE',
        value: `${res.status} ${res.reason}`,
        sub: `${formatBytes(wireBytes)} · text/html`,
        tone: allowed ? 'green' : 'red',
        provenance: 'simulated',
        provenanceNote: allowed
          ? 'Body length of the public/index.html fixture served by REQ_FILE_SERVE.'
          : 'Length of the generated 403 error page returned before any route action.',
      },
    ],
    events,
    steps,
    nodeStates: {
      client: { status: 'active', badge: `GET / from ${clientIp}` },
      lookup: { status: 'healthy', badge: 'prefix "/" → file_serve' },
      rule: { status: allowed ? 'healthy' : 'error', badge: `${clientIp} ${allowed ? 'allowed' : 'denied'}` },
      session: { status: allowed ? 'active' : 'busy', badge: allowed ? 'REQ_FILE_SERVE' : 'short-circuits to 403' },
      file: { status: allowed ? 'active' : 'idle', badge: allowed ? `index.html · ${formatBytes(bodyBytes)}` : 'never opened' },
      deny: { status: allowed ? 'idle' : 'error', badge: allowed ? 'not triggered' : `403 Forbidden · ${formatBytes(bodyBytes)}` },
      out: { status: 'active', badge: `${res.status} ${res.reason} · ${formatBytes(wireBytes)}` },
    },
    edgeStates: {
      'c-lookup': { status: 'flowing', tone: 'blue' },
      'lookup-rule': { status: 'flowing', tone: 'blue' },
      'rule-session': allowed ? { status: 'flowing', tone: 'green' } : { status: 'idle' },
      'rule-deny': allowed ? { status: 'idle' } : { status: 'flowing', tone: 'red' },
      'session-file': allowed ? { status: 'flowing', tone: 'green' } : { status: 'idle' },
      'file-out': allowed ? { status: 'flowing', tone: 'green' } : { status: 'idle' },
      'deny-out': allowed ? { status: 'idle' } : { status: 'flowing', tone: 'red' },
      'out-client': allowed ? { status: 'flowing', tone: 'green' } : { status: 'flowing', tone: 'red' },
    },
  }
}

/* -------------------------------------------------------------------------- */
/*  Stage 19 — Gzip (Phase 2)                                                 */
/* -------------------------------------------------------------------------- */

type GzipFileKey = 'large.txt' | 'headers.h' | 'photo.png' | 'index.html'
type AcceptEncodingChoice = 'gzip' | 'identity' | 'absent'

function simStage19(s: Record<string, string>): SimulationOutput {
  const gzipEnabled = (s.gzip ?? 'enabled') !== 'disabled'
  const rawEncoding = s.encoding ?? 'gzip'
  const encoding: AcceptEncodingChoice =
    rawEncoding === 'identity' || rawEncoding === 'absent' ? rawEncoding : 'gzip'
  const rawFile = s.file ?? 'large.txt'
  const fileKey: GzipFileKey =
    rawFile === 'headers.h' || rawFile === 'photo.png' || rawFile === 'index.html' ? rawFile : 'large.txt'
  const rawLevel = Number(s.level ?? '6')
  const level = [1, 6, 9].includes(rawLevel) ? rawLevel : 6

  const acceptHeader =
    encoding === 'gzip' ? 'gzip, deflate' : encoding === 'identity' ? 'identity' : undefined
  const path = `/${fileKey}`

  const preset = parseXpsConfig(presetForStage(19).text)
  const config = preset.config!
  const routeConfig = config.servers[0].routes[0]
  routeConfig.gzip_enable = gzipEnabled
  routeConfig.gzip_level = level
  const runtime = buildRuntime(config)
  const route = runtime.servers[0].routes[0]

  const entry = getVirtualEntry(`public/${fileKey}`)!
  const mime = entry.mime ?? 'application/octet-stream'
  const decision = decideGzip(route, mime, acceptHeader)
  const res = resolveXpsRequest(
    runtime,
    { port: 8001, host: 'localhost', path, clientIp: '127.0.0.1', acceptEncoding: acceptHeader },
    { directoryBrowsing: true },
  )

  const compress = res.gzip
  const bodyBytes = res.bodyBytes
  const wireBytes = res.wireBytes
  const savedBytes = bodyBytes - wireBytes
  const savedPct = bodyBytes > 0 ? Math.round((savedBytes / bodyBytes) * 100) : 0
  const customMime = route.gzip_mime_types.includes(mime)
  const acceptLabel = acceptHeader ?? '(header omitted)'

  const whyNot = !gzipEnabled
    ? 'gzip_enable is false on this route'
    : !decision.accepted
      ? encoding === 'absent'
        ? 'the client sent no Accept-Encoding header'
        : `the client sent Accept-Encoding: ${acceptHeader} (gzip not offered)`
      : !decision.eligible
        ? `MIME "${mime}" is not in the gzip MIME list (defaults${route.gzip_mime_types.length ? ` + [${route.gzip_mime_types.join(', ')}]` : ''})`
        : decision.reason

  const events: EventRow[] = []
  const add = (event: Omit<EventRow, 'index'>) => addEvent(events, event)

  const iReq = add({
    time: '0.000s',
    source: 'HTTP Client',
    destination: 'xps_session',
    kind: 'REQUEST',
    detail: `GET /${fileKey} HTTP/1.1 · Host: localhost:8001 · Accept-Encoding: ${acceptLabel}`,
    size: '—',
    tone: 'blue',
    activeNodes: ['client', 'file'],
    activeEdges: ['c-file'],
    seqFrom: 'client',
    seqTo: 'file',
    seqLabel: `GET /${fileKey}`,
  })
  const iOpen = add({
    time: '0.004s',
    source: 'xps_file_create()',
    destination: 'xps_file (file->source)',
    kind: 'FILE',
    detail: `public/${fileKey} → ${mime}, ${formatBytes(entry.size)} · route gzip_enable=${gzipEnabled} · gzip_level=${level} · gzip_mime_types [${route.gzip_mime_types.join(', ') || '—'}]`,
    size: formatBytes(bodyBytes),
    tone: 'blue',
    activeNodes: ['file'],
    activeEdges: [],
  })
  const iCheck = add({
    time: '0.006s',
    source: 'session_process_request()',
    destination: compress ? 'xps_gzip_create()' : 'session->file_sink',
    kind: 'GZIP_CHECK',
    detail: `compress = ${compress} — ${decision.reason} · gzip_enable=${gzipEnabled} · accepted=${decision.accepted} (Accept-Encoding: ${acceptLabel}) · eligible=${decision.eligible} (${mime}${customMime ? ' via gzip_mime_types' : route.gzip_mime_types.length ? '' : ' · defaults only'})`,
    size: '—',
    tone: compress ? 'green' : 'amber',
    activeNodes: compress ? ['file', 'gzip'] : ['file', 'sink'],
    activeEdges: compress ? ['file-gzip'] : ['file-sink'],
    seqFrom: 'file',
    seqTo: compress ? 'gzip' : 'sink',
    seqLabel: compress ? `xps_gzip_create(${level})` : 'bypass',
  })
  const iData = compress
    ? add({
        time: '0.008s',
        source: 'xps_gzip_t',
        destination: 'session->file_sink',
        kind: 'DEFLATE',
        detail: `deflateInit2(level=${level}, Z_DEFLATED, 16+MAX_WBITS, 8, Z_DEFAULT_STRATEGY) · streaming deflate(Z_NO_FLUSH → Z_FINISH): ${formatBytes(bodyBytes)} → ${formatBytes(wireBytes)} (${savedPct}% smaller, includes 18 B gzip header/trailer)`,
        size: formatBytes(wireBytes),
        tone: 'violet',
        activeNodes: ['gzip', 'sink'],
        activeEdges: ['gzip-sink'],
        seqFrom: 'gzip',
        seqTo: 'sink',
        seqLabel: `deflate → ${formatBytes(wireBytes)}`,
      })
    : add({
        time: '0.008s',
        source: 'xps_file (file->source)',
        destination: 'session->file_sink',
        kind: 'BYPASS',
        detail: `no xps_gzip_t is created — file->source chains straight to session->file_sink; all ${formatBytes(bodyBytes)} of ${fileKey} (${mime}) forwarded uncompressed`,
        size: formatBytes(bodyBytes),
        tone: 'amber',
        activeNodes: ['file', 'sink'],
        activeEdges: ['file-sink'],
        seqFrom: 'file',
        seqTo: 'sink',
        seqLabel: 'passthrough',
      })
  const iHeaders = add({
    time: '0.010s',
    source: 'session_process_request()',
    destination: 'xps_http_res_t',
    kind: 'HEADERS',
    detail: compress
      ? `HTTP/1.1 200 OK · Content-Type: ${mime} · Content-Encoding: gzip added · Content-Length omitted (compressed size unknown while streaming)`
      : `HTTP/1.1 200 OK · Content-Type: ${mime} · Content-Length: ${bodyBytes} · no Content-Encoding header`,
    size: '—',
    tone: compress ? 'green' : 'amber',
    activeNodes: ['sink', 'headers'],
    activeEdges: ['sink-headers'],
    seqFrom: 'sink',
    seqTo: 'headers',
    seqLabel: compress ? 'Content-Encoding: gzip' : 'Content-Length set',
  })
  const iOut = add({
    time: '0.012s',
    source: 'xps_http_res_serialize()',
    destination: 'to_client_buff',
    kind: 'RESPONSE',
    detail: `response_line + ${res.headers.length} headers + ${compress ? `${formatBytes(wireBytes)} of gzip stream` : `${formatBytes(bodyBytes)} body`} → ${formatBytes(wireBytes)} queued for client_sink`,
    size: formatBytes(wireBytes),
    tone: 'violet',
    activeNodes: ['headers', 'out'],
    activeEdges: ['headers-out'],
    seqFrom: 'headers',
    seqTo: 'out',
    seqLabel: `${res.status} ${res.reason}`,
  })
  const iSend = add({
    time: '0.014s',
    source: 'client_sink',
    destination: 'HTTP Client',
    kind: 'SEND',
    detail: compress
      ? `send() writes ${formatBytes(wireBytes)} with Content-Encoding: gzip; the client (curl --compressed / browser) inflates it back to the original ${formatBytes(bodyBytes)} of ${fileKey}`
      : `send() writes ${formatBytes(wireBytes)} uncompressed; the client renders ${fileKey} (${mime}) directly — no inflation needed`,
    size: formatBytes(wireBytes),
    tone: compress ? 'green' : 'amber',
    activeNodes: ['out', 'client'],
    activeEdges: ['out-client'],
    seqFrom: 'out',
    seqTo: 'client',
    seqLabel: compress ? 'gzip stream' : 'plain bytes',
  })

  const levelNote =
    level === 1
      ? 'Level 1 spends the least CPU: deflate() matches quickly, so the stream is the largest of the three.'
      : level === 9
        ? 'Level 9 searches hardest for matches: slowest to produce, smallest stream. zlib default is 6.'
        : 'Level 6 is the zlib default: a balanced search between speed and size.'

  const steps: GuidedStep[] = [
    {
      id: 's19-1',
      shortLabel: 'Request',
      badge: 'REQUEST',
      badgeTone: 'blue',
      title: `Client requests /${fileKey} with Accept-Encoding: ${acceptLabel}`,
      body: `GET /${fileKey} arrives on port 8001. The route "/" is file_serve over ../public/. The client advertises which encodings it can decode: ${acceptHeader ? `"${acceptHeader}"` : 'none at all'}.`,
      eventIndex: iReq,
    },
    {
      id: 's19-2',
      shortLabel: 'Open file',
      badge: 'FILE',
      badgeTone: 'blue',
      title: `xps_file opens public/${fileKey} (${mime}, ${formatBytes(entry.size)})`,
      body: `The file is ${formatBytes(bodyBytes)} on disk and resolves to MIME ${mime}${customMime ? ' — only eligible because the route lists it in gzip_mime_types; the built-in default list has no text/x-c entry' : ''}. The route block also carries gzip_enable=${gzipEnabled} and gzip_level=${level}.`,
      eventIndex: iOpen,
    },
    {
      id: 's19-3',
      shortLabel: 'Decision',
      badge: 'GZIP?',
      badgeTone: compress ? 'green' : 'amber',
      title: compress ? 'All three conditions hold → create xps_gzip_t' : `No xps_gzip_t — ${whyNot}`,
      body: compress
        ? `Compression is the AND of three checks: gzip_enable is true, Accept-Encoding offers gzip, and ${mime} is an eligible MIME type${customMime ? ' (matched through the route\'s custom gzip_mime_types)' : ' (built-in default list)'}. session_process_request() therefore allocates xps_gzip_t with xps_gzip_create(${level}).`
        : `Compression is the AND of three checks: gzip_enable, client Accept-Encoding: gzip, and an eligible MIME type. Here it fails because ${whyNot}, so session_process_request() never calls xps_gzip_create() and wires file->source straight into session->file_sink.`,
      eventIndex: iCheck,
      callout: 'Change any one of the three inputs in the controls above — the decision flips live.',
    },
    {
      id: 's19-4',
      shortLabel: compress ? 'Deflate' : 'Passthrough',
      badge: compress ? 'DEFLATE' : 'BYPASS',
      badgeTone: compress ? 'violet' : 'amber',
      title: compress
        ? `deflate() compresses ${formatBytes(bodyBytes)} → ${formatBytes(wireBytes)} at level ${level}`
        : `${formatBytes(bodyBytes)} forwarded unchanged`,
      body: compress
        ? `xps_gzip_create() calls deflateInit2(&strm, ${level}, Z_DEFLATED, 16 + MAX_WBITS, 8, Z_DEFAULT_STRATEGY) — 16 + MAX_WBITS selects the gzip wrapper. As the source pipe produces chunks, xps_gzip_t runs deflate(Z_NO_FLUSH) into transfer_buff and only sends Z_FINISH at the end. ${levelNote} The ${formatBytes(wireBytes)} wire size includes an 18-byte gzip header/trailer and is an estimate of the compressed stream.`
        : `Because the decision is false, the file pipe skips the gzip stage entirely: xps_file's source pipe feeds session->file_sink directly. All ${formatBytes(bodyBytes)} are streamed as-is — no deflateInit2(), no transfer_buff copies, no 18 B gzip overhead.`,
      eventIndex: iData,
    },
    {
      id: 's19-5',
      shortLabel: 'Headers',
      badge: 'HEADERS',
      badgeTone: compress ? 'green' : 'amber',
      title: compress
        ? 'Content-Encoding: gzip is added; Content-Length is dropped'
        : `Content-Length: ${bodyBytes}; no Content-Encoding`,
      body: compress
        ? 'A compressed stream cannot advertise the final byte count before deflate() finishes, so session_process_request() adds Content-Encoding: gzip and omits Content-Length. Content-Type still describes the original resource. The client now knows it must inflate the body.'
        : `The body length is known up front (${bodyBytes} B), so the response carries Content-Length: ${bodyBytes} and no Content-Encoding header. Content-Type stays ${mime}.`,
      eventIndex: iHeaders,
    },
    {
      id: 's19-6',
      shortLabel: 'Send',
      badge: 'SEND',
      badgeTone: 'green',
      title: compress
        ? `Client receives ${formatBytes(wireBytes)} and inflates it back to ${formatBytes(bodyBytes)}`
        : `Client receives ${formatBytes(wireBytes)} of plain ${mime}`,
      body: compress
        ? `client_sink writes ${formatBytes(wireBytes)} to the socket. curl --compressed or the browser reads Content-Encoding: gzip and inflates the stream back to ${formatBytes(bodyBytes)} before rendering; the Network tab shows transfer size ${formatBytes(wireBytes)} vs resource size ${formatBytes(bodyBytes)}.`
        : `client_sink writes ${formatBytes(wireBytes)} of plain bytes. Nothing needs inflating. Switch the file to large.txt with Accept-Encoding: gzip to see the wire size drop from 1.00 MB to about 21.5 KB at level 6.`,
      eventIndex: iSend,
    },
  ]

  const shortDecision = compress
    ? `gzip level ${level}`
    : !gzipEnabled
      ? 'gzip_enable false'
      : !decision.accepted
        ? 'Accept-Encoding lacks gzip'
        : `${mime} not eligible`

  return {
    impactTitle: compress
      ? `${fileKey}: ${formatBytes(bodyBytes)} → ${formatBytes(wireBytes)} on the wire with gzip level ${level}`
      : `${fileKey} stays ${formatBytes(bodyBytes)} — ${shortDecision}`,
    impactSummary: compress
      ? `gzip_enable=true, the client sent Accept-Encoding: ${acceptHeader}, and ${mime} is eligible${customMime ? ' via the custom gzip_mime_types list' : ''}. session_process_request() creates xps_gzip_t with level ${level} and chains file->source → gzip->sink, gzip->source → session->file_sink. deflate() shrinks ${formatBytes(bodyBytes)} to an estimated ${formatBytes(wireBytes)} (${savedPct}% saved), and the headers carry Content-Encoding: gzip with no Content-Length.`
      : `The gzip decision is false because ${whyNot}. No xps_gzip_t is created: xps_file's source pipe goes straight to session->file_sink, ${formatBytes(bodyBytes)} leaves ${mime} unchanged on the wire, and the response keeps Content-Length: ${bodyBytes} with no Content-Encoding header.`,
    impactTone: compress ? 'green' : 'amber',
    metrics: [
      {
        id: 'gzip',
        label: 'GZIP STAGE',
        value: compress ? `ACTIVE · L${level}` : 'BYPASSED',
        sub: decision.reason,
        tone: compress ? 'green' : 'amber',
        provenance: 'derived',
        provenanceNote: 'decideGzip(): gzip_enable AND client accepts gzip AND MIME eligible.',
      },
      {
        id: 'mime',
        label: 'MIME TYPE',
        value: mime,
        sub: decision.eligible
          ? customMime
            ? 'eligible via custom gzip_mime_types'
            : 'eligible via default gzip MIME list'
          : 'not in the gzip MIME list',
        tone: decision.eligible ? 'blue' : 'amber',
        provenance: 'model',
        provenanceNote: `${fileKey} maps to ${mime}; route gzip_mime_types [${route.gzip_mime_types.join(', ') || '—'}].`,
      },
      {
        id: 'wire',
        label: 'WIRE BYTES',
        value: formatBytes(wireBytes),
        sub: compress
          ? `${formatBytes(bodyBytes)} → ${formatBytes(wireBytes)} · ${savedPct}% smaller`
          : `same as body (${formatBytes(bodyBytes)})`,
        tone: compress ? 'green' : 'blue',
        provenance: 'derived',
        provenanceNote: compress
          ? 'estimateGzipBytes(bodyBytes, mime, level) with an 18 B gzip header/trailer.'
          : 'Body length of the requested virtual file.',
      },
      {
        id: 'encoding',
        label: 'CONTENT-ENCODING',
        value: compress ? 'gzip' : '—',
        sub: compress ? `level ${level} · no Content-Length` : `Content-Length: ${bodyBytes}`,
        tone: compress ? 'violet' : 'amber',
        provenance: 'simulated',
        provenanceNote: compress
          ? 'Header added by session_process_request(); Content-Length omitted while streaming.'
          : 'No Content-Encoding header; Content-Length is the exact file size.',
      },
    ],
    events,
    steps,
    nodeStates: {
      client: { status: 'active', badge: `GET /${fileKey} · AE: ${acceptLabel}` },
      file: { status: 'active', badge: `${fileKey} · ${formatBytes(bodyBytes)}` },
      gzip: { status: compress ? 'busy' : 'idle', badge: compress ? `level ${level} · ${formatBytes(wireBytes)}` : 'not created' },
      sink: {
        status: 'active',
        badge: compress ? `${formatBytes(wireBytes)} gzip stream` : `${formatBytes(bodyBytes)} passthrough`,
      },
      headers: {
        status: 'healthy',
        badge: compress ? 'Content-Encoding: gzip' : `Content-Length: ${bodyBytes}`,
      },
      out: { status: 'active', badge: formatBytes(wireBytes) },
    },
    edgeStates: {
      'c-file': { status: 'flowing', tone: 'blue' },
      'file-gzip': compress ? { status: 'flowing', tone: 'violet' } : { status: 'idle' },
      'gzip-sink': compress ? { status: 'flowing', tone: 'green' } : { status: 'idle' },
      'file-sink': compress ? { status: 'idle' } : { status: 'flowing', tone: 'amber' },
      'sink-headers': { status: 'flowing', tone: 'green' },
      'headers-out': { status: 'flowing', tone: 'violet' },
      'out-client': { status: 'flowing', tone: 'green' },
    },
  }
}
