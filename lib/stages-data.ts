import { type StageMeta, validateStages } from './stage-types'

const rawStages: StageMeta[] = [
  {
    id: 1,
    phase: 0,
    phaseLabel: 'Phase 0 · TCP Foundations',
    title: 'TCP Server',
    shortTitle: 'TCP Server',
    subtitle: 'socket → bind → listen → accept → recv → strrev → send on port 8080.',
    description:
      'Stage 1 builds eXpServer\'s first server from raw POSIX sockets in phase_0/tcp_server.c. A listening socket is bound to port 8080 and parked in accept(); when netcat connects, recv() reads "hello", strrev() reverses it in place to "olleh", and send() returns it. Everything is blocking and single-threaded.',
    bigIdea: 'One listening socket, one client at a time: the kernel queues pending handshakes until accept() asks for them.',
    port: '8080',
    docUrl: 'https://expserver.github.io/roadmap/phase-0/stage-1.html',
    badge: 'LIVE CONTROLS',
    concepts: ['socket()', 'bind()', 'listen()', 'accept()', 'recv() / send()', 'strrev()'],
    learnItems: [
      'How socket(), bind(), and listen() turn a file descriptor into a passive TCP listener on port 8080',
      'Why accept() blocks the only thread until a client completes the handshake',
      'How recv(), in-place strrev(), and send() reverse "hello" into "olleh"',
      'What happens to a second client while the server is still busy with the first',
    ],
    keyFiles: ['phase_0/tcp_server.c'],
    nodes: [
      {
        id: 'client',
        label: 'netcat Client',
        sublabel: '127.0.0.1:53142',
        kind: 'client',
        x: 115,
        y: 205,
        pos3d: [-3.9, 0, 0.1],
        role: 'Runs `nc localhost 8080`, sends "hello", and prints the reversed reply.',
      },
      {
        id: 'sock',
        label: 'listen_sock_fd',
        sublabel: 'socket :8080',
        kind: 'listener',
        x: 320,
        y: 95,
        pos3d: [-1.8, 1.4, -0.4],
        role: 'socket() + bind(0.0.0.0:8080) + listen(fd, 5); stays open for the whole run.',
      },
      {
        id: 'backlog',
        label: 'Accept Queue',
        sublabel: 'MAX_ACCEPT_BACKLOG 5',
        kind: 'buffer',
        x: 330,
        y: 310,
        pos3d: [-1.7, -1.35, 0.5],
        role: 'Kernel queue of completed handshakes waiting for accept() to ask for them.',
      },
      {
        id: 'loop',
        label: 'main()',
        sublabel: 'single blocking thread',
        kind: 'loop',
        x: 545,
        y: 195,
        pos3d: [0.2, 0.05, 0],
        structName: 'tcp_server.c main()',
        role: 'Calls accept(), recv(), strrev(), send(), then closes conn_sock_fd — one client at a time.',
      },
      {
        id: 'conn',
        label: 'conn_sock_fd',
        sublabel: 'accept() → fd 4',
        kind: 'server',
        x: 770,
        y: 100,
        pos3d: [2.6, 1.3, -0.4],
        role: 'Per-client socket returned by accept(); fd 4 for Client 1, fd 5 for Client 2.',
      },
      {
        id: 'buf',
        label: 'char buff[10000]',
        sublabel: 'strrev() in place',
        kind: 'buffer',
        x: 770,
        y: 310,
        pos3d: [2.6, -1.2, 0.5],
        structName: 'char buff[BUFF_SIZE]',
        role: 'recv() writes "hello" into buff; strrev() swaps ends in place to "olleh".',
      },
    ],
    edges: [
      { id: 'c-sock', from: 'client', to: 'sock', label: 'TCP connect :8080' },
      { id: 'c-backlog', from: 'client', to: 'backlog', label: 'handshake queued', dashed: true },
      { id: 'sock-backlog', from: 'sock', to: 'backlog', label: 'accept queue' },
      { id: 'backlog-loop', from: 'backlog', to: 'loop', label: 'accept() wakes' },
      { id: 'loop-sock', from: 'loop', to: 'sock', label: 'socket/bind/listen', dashed: true },
      { id: 'loop-conn', from: 'loop', to: 'conn', label: 'returns conn_sock_fd' },
      { id: 'conn-buf', from: 'conn', to: 'buf', label: 'recv() / strrev()', bidirectional: true },
      { id: 'conn-client', from: 'conn', to: 'client', label: 'send("olleh")' },
    ],
    controls: [
      {
        id: 'clients',
        label: 'Client arrivals',
        description:
          'Keep one netcat client, or let a second connect while main() is still busy with the first.',
        options: [
          { value: 'one', label: 'One client' },
          { value: 'two', label: 'Second client waits' },
        ],
        defaultValue: 'one',
      },
    ],
    presets: [
      {
        id: 'single',
        label: 'Single netcat client',
        tone: 'good',
        outcome: '"hello" → "olleh" in one blocking pass',
        values: { clients: 'one' },
      },
      {
        id: 'two',
        label: 'Second client waits',
        tone: 'warn',
        outcome: 'Client 2 sits in the accept queue until close(4)',
        values: { clients: 'two' },
      },
    ],
    legend: [
      { label: 'socket / connect', tone: 'blue' },
      { label: 'accept / wake', tone: 'green' },
      { label: 'buffered bytes', tone: 'amber' },
      { label: 'strrev / send', tone: 'violet' },
    ],
    snippet: {
      filename: 'phase_0/tcp_server.c',
      caption: 'A blocking string-reversing server on port 8080 — the starting point of eXpServer.',
      code: `#define PORT 8080
#define BUFF_SIZE 10000
#define MAX_ACCEPT_BACKLOG 5

int listen_sock_fd = socket(AF_INET, SOCK_STREAM, 0);
setsockopt(listen_sock_fd, SOL_SOCKET, SO_REUSEADDR, &enable, sizeof(int));
bind(listen_sock_fd, (struct sockaddr *)&server_addr, sizeof(server_addr));
listen(listen_sock_fd, MAX_ACCEPT_BACKLOG);

int conn_sock_fd = accept(listen_sock_fd,
    (struct sockaddr *)&client_addr, &client_addr_len);
ssize_t read_n = recv(conn_sock_fd, buff, sizeof(buff), 0);
strrev(buff);
send(conn_sock_fd, buff, read_n, 0);`,
    },
  },
  {
    id: 6,
    phase: 1,
    phaseLabel: 'Phase 1 · Core Architecture',
    title: 'Listener & Connection',
    shortTitle: 'Listener & Connection',
    subtitle: 'Ports 8001–8003 accept clients, reverse bytes, and reply.',
    description:
      'eXpServer modularizes TCP servers into xps_listener instances bound to ports 8001–8003. When epoll signals a listener, accept() spawns an xps_connection that reads bytes, reverses the string, and sends it back.',
    bigIdea: 'One listener owns a port; each accepted socket becomes its own connection object.',
    port: '8001–8003',
    docUrl: 'https://expserver.github.io/roadmap/phase-1/stage-6.html',
    concepts: ['xps_listener_t', 'xps_connection_t', 'accept()', 'recv() / send()'],
    learnItems: [
      'Why one server can bind ports 8001, 8002, and 8003 simultaneously',
      'How accept() turns a listening socket into a dedicated connection FD',
      'Why Stage 6 still searches global listeners & connections lists',
    ],
    keyFiles: ['src/network/xps_listener.c', 'src/network/xps_connection.c', 'src/main.c'],
    nodes: [
      {
        id: 'client',
        label: 'Netcat Client',
        sublabel: '127.0.0.1:53142',
        kind: 'client',
        x: 145,
        y: 230,
        pos3d: [-3.6, 0, 0.2],
        role: 'Connects to port 8001, sends "hello", and waits for the reversed string.',
      },
      {
        id: 'l8001',
        label: 'Listener :8001',
        sublabel: 'xps_listener_t',
        kind: 'listener',
        x: 415,
        y: 120,
        pos3d: [-0.4, 1.35, -0.5],
        structName: 'struct xps_listener_s',
        role: 'Bound to 0.0.0.0:8001. Triggers xps_listener_connection_handler() on connect.',
      },
      {
        id: 'l8002',
        label: 'Listener :8002',
        sublabel: 'standby port',
        kind: 'listener',
        x: 415,
        y: 245,
        pos3d: [-0.4, 0, 0.7],
        structName: 'struct xps_listener_s',
        role: 'Second independent listening socket bound to port 8002.',
      },
      {
        id: 'l8003',
        label: 'Listener :8003',
        sublabel: 'standby port',
        kind: 'listener',
        x: 415,
        y: 350,
        pos3d: [-0.4, -1.2, 1.5],
        structName: 'struct xps_listener_s',
        role: 'Third independent listening socket bound to port 8003.',
      },
      {
        id: 'epoll',
        label: 'main.c Loop',
        sublabel: 'O(n) FD lookup',
        kind: 'epoll',
        x: 660,
        y: 195,
        pos3d: [2.1, 0.5, 0],
        role: 'Calls epoll_wait(), then scans global listeners and connections arrays to match FD.',
      },
      {
        id: 'conn',
        label: 'Connection',
        sublabel: 'xps_connection_t',
        kind: 'server',
        x: 865,
        y: 230,
        pos3d: [4.2, -0.2, 0.2],
        structName: 'struct xps_connection_s',
        role: 'Handles recv(), reverses the buffer in-place, and calls send() back to client.',
      },
    ],
    edges: [
      { id: 'c-l1', from: 'client', to: 'l8001', label: 'TCP connect' },
      { id: 'l1-ep', from: 'l8001', to: 'epoll', label: 'EPOLLIN' },
      { id: 'l2-ep', from: 'l8002', to: 'epoll', dashed: true },
      { id: 'l3-ep', from: 'l8003', to: 'epoll', dashed: true },
      { id: 'ep-conn', from: 'epoll', to: 'conn', label: 'accept() → FD' },
      { id: 'conn-c', from: 'conn', to: 'client', label: '"olleh" reply', bidirectional: true },
    ],
    legend: [
      { label: 'connect / epoll', tone: 'blue' },
      { label: 'accept / ready', tone: 'green' },
      { label: 'payload bytes', tone: 'amber' },
      { label: 'reply / state', tone: 'violet' },
    ],
    snippet: {
      filename: 'src/network/xps_listener.c',
      caption: 'Accepting a client creates an xps_connection_t attached to epoll.',
      code: `int conn_fd = accept(listener->sock_fd, &addr, &len);
xps_connection_t *conn = xps_connection_create(epoll_fd, conn_fd);
conn->listener = listener;`,
    },
  },
  {
    id: 7,
    phase: 1,
    phaseLabel: 'Phase 1 · Core Architecture',
    title: 'Core & Loop',
    shortTitle: 'Core & Loop',
    subtitle: 'xps_core owns everything; callbacks replace O(n) FD scans.',
    description:
      'Instead of globals in main.c and scanning vectors on every event, Stage 7 creates xps_core_t and xps_loop_t. Each FD stores a loop_event_t pointer in epoll_event.data.ptr for direct O(1) callback dispatch.',
    bigIdea: 'Attach the handler to the event via e.data.ptr — stop searching for who owns the FD.',
    port: '8001–8004',
    docUrl: 'https://expserver.github.io/roadmap/phase-1/stage-7.html',
    concepts: ['xps_core_t', 'xps_loop_t', 'loop_event_t', 'e.data.ptr'],
    learnItems: [
      'How xps_core_t centralizes listeners, connections, and the event loop',
      'Why e.data.ptr removes the O(n) vector search inside xps_loop_run()',
      'The blocking send() trap discovered in Stage 7 Experiment #1',
    ],
    keyFiles: ['src/core/xps_core.c', 'src/core/xps_loop.c', 'src/main.c'],
    nodes: [
      {
        id: 'client',
        label: 'Client A',
        sublabel: 'port 8001',
        kind: 'client',
        x: 135,
        y: 195,
        pos3d: [-3.8, 0.2, 0],
        role: 'Sends traffic into listener :8001. Connects straight into the core-owned loop.',
      },
      {
        id: 'listener',
        label: 'Listener :8001',
        sublabel: 'core->listeners',
        kind: 'listener',
        x: 345,
        y: 120,
        pos3d: [-1.4, 1.2, -0.4],
        structName: 'xps_listener_t',
        role: 'Registered with loop_event_t pointing to listener_connection_handler().',
      },
      {
        id: 'core',
        label: 'xps_core_t',
        sublabel: 'owns all modules',
        kind: 'core',
        x: 545,
        y: 265,
        pos3d: [0.5, -1.0, 0.4],
        structName: 'struct xps_core_s',
        role: 'Holds loop, listeners, connections, and null counters for graceful shutdown.',
      },
      {
        id: 'loop',
        label: 'xps_loop_t',
        sublabel: 'epoll + events[]',
        kind: 'loop',
        x: 555,
        y: 120,
        pos3d: [0.8, 1.2, -0.3],
        structName: 'struct xps_loop_s',
        role: 'Casts e.data.ptr directly to loop_event_t* and invokes read_cb(ptr) in O(1).',
      },
      {
        id: 'event',
        label: 'loop_event_t',
        sublabel: 'read_cb + ptr',
        kind: 'epoll',
        x: 765,
        y: 120,
        pos3d: [3.1, 1.1, -0.2],
        structName: 'struct loop_event_s',
        role: 'Pairs fd, read_cb, and void* instance pointer so dispatch never loops over FDs.',
      },
      {
        id: 'conn',
        label: 'xps_connection',
        sublabel: 'core->connections',
        kind: 'server',
        x: 840,
        y: 270,
        pos3d: [3.6, -0.9, 0.4],
        structName: 'xps_connection_t',
        role: 'Executes connection_read_handler() directly via callback when readable.',
      },
    ],
    edges: [
      { id: 'c-l', from: 'client', to: 'listener', label: 'connect' },
      { id: 'l-loop', from: 'listener', to: 'loop', label: 'e.data.ptr' },
      { id: 'core-loop', from: 'core', to: 'loop', label: '1:1 owner', dashed: true },
      { id: 'core-conn', from: 'core', to: 'conn', label: 'tracks', dashed: true },
      { id: 'loop-ev', from: 'loop', to: 'event', label: 'O(1) cast' },
      { id: 'ev-conn', from: 'event', to: 'conn', label: 'read_cb(ptr)' },
    ],
    legend: [
      { label: 'event / attach', tone: 'blue' },
      { label: 'O(1) callback', tone: 'green' },
      { label: 'ownership', tone: 'amber' },
      { label: 'handler exec', tone: 'violet' },
    ],
    snippet: {
      filename: 'src/core/xps_loop.c',
      caption: 'Direct callback dispatch replaces the Stage 6 vector scan.',
      code: `loop_event_t *event = loop->epoll_events[i].data.ptr;
if (curr_events & EPOLLIN) {
  event->read_cb(event->ptr);
}`,
    },
  },
  {
    id: 8,
    phase: 1,
    phaseLabel: 'Phase 1 · Core Architecture',
    title: 'Non-blocking sockets',
    shortTitle: 'Non-blocking sockets',
    subtitle: 'Prevent one stalled client from freezing the entire server.',
    description:
      'A blocking send() freezes the single-threaded event loop when a client stops reading and its kernel send buffer fills. Switching to O_NONBLOCK + write_buff_list keeps serving other clients—but reveals two new bugs: CPU spin and memory growth.',
    bigIdea: 'Non-blocking I/O saves responsiveness, yet exposes backpressure & EPOLLOUT busy-loops.',
    port: '8001',
    docUrl: 'https://expserver.github.io/roadmap/phase-1/stage-8.html',
    badge: 'LIVE CONTROLS',
    concepts: ['O_NONBLOCK', 'EAGAIN', 'EPOLLOUT', 'write_buff_list'],
    learnItems: [
      'Why blocking send() stalls Client B when Client A stops reading',
      'How EAGAIN queues unsent replies into write_buff_list in user space',
      'Why capping write_buff_list is a band-aid before xps_pipe arrives',
    ],
    keyFiles: ['src/network/xps_connection.c', 'src/utils/xps_buffer.c', 'src/core/xps_loop.c'],
    nodes: [
      {
        id: 'clientA',
        label: 'Client A',
        sublabel: 'slow / sender',
        kind: 'client',
        x: 135,
        y: 130,
        pos3d: [-3.8, 1.1, -0.3],
        role: 'Sends a large payload. When set to "never reads", its kernel receive window fills up.',
      },
      {
        id: 'clientB',
        label: 'Client B',
        sublabel: 'normal reader',
        kind: 'client',
        x: 135,
        y: 300,
        pos3d: [-3.8, -1.0, 0.5],
        role: 'Probes whether the single-threaded event loop is still responsive or frozen.',
      },
      {
        id: 'loop',
        label: 'Event Loop',
        sublabel: 'single thread',
        kind: 'loop',
        x: 455,
        y: 215,
        pos3d: [-0.4, 0.1, 0],
        structName: 'xps_loop_t',
        role: 'Processes EPOLLIN, EPOLLOUT, and close callbacks for all sockets on one thread.',
      },
      {
        id: 'queue',
        label: 'write_buff_list',
        sublabel: 'user-space queue',
        kind: 'buffer',
        x: 705,
        y: 135,
        pos3d: [2.2, 1.0, -0.2],
        structName: 'xps_buffer_list_t',
        role: 'Holds reversed reply chunks waiting for send() when the kernel buffer is full.',
      },
      {
        id: 'kbuf',
        label: 'Kernel Send Buf',
        sublabel: 'SO_SNDBUF',
        kind: 'server',
        x: 870,
        y: 270,
        pos3d: [3.8, -0.7, 0.4],
        role: 'OS socket buffer. Fills up when Client A never calls recv(), returning EAGAIN.',
      },
    ],
    edges: [
      { id: 'a-loop', from: 'clientA', to: 'loop', label: 'large upload' },
      { id: 'b-loop', from: 'clientB', to: 'loop', label: 'ping / hello' },
      { id: 'loop-q', from: 'loop', to: 'queue', label: 'append reply' },
      { id: 'q-kbuf', from: 'queue', to: 'kbuf', label: 'send()' },
      { id: 'kbuf-a', from: 'kbuf', to: 'clientA', label: 'TCP stream', dashed: true },
    ],
    controls: [
      {
        id: 'mode',
        label: 'Socket mode',
        description: 'Blocking vs O_NONBLOCK sockets on the connection FD.',
        options: [
          { value: 'blocking', label: 'Blocking' },
          { value: 'non-blocking', label: 'Non-blocking' },
        ],
        defaultValue: 'non-blocking',
      },
      {
        id: 'reads',
        label: 'Client reads replies',
        description: 'Simulate Stage 7/8 sender.c that writes without calling recv().',
        options: [
          { value: 'reading', label: 'Reading' },
          { value: 'never reads', label: 'Never reads' },
        ],
        defaultValue: 'never reads',
      },
      {
        id: 'cap',
        label: 'write_buff_list cap',
        description: 'Apply a manual max limit to user-space buffer growth.',
        options: [
          { value: 'none', label: 'None (unbounded)' },
          { value: 'capped', label: 'Capped (1 MB)' },
        ],
        defaultValue: 'none',
      },
    ],
    presets: [
      {
        id: 'freeze',
        label: 'Freeze loop',
        tone: 'danger',
        outcome: 'Blocking send() stalls Client B',
        values: { mode: 'blocking', reads: 'never reads', cap: 'none' },
      },
      {
        id: 'oom',
        label: 'Leak memory',
        tone: 'warn',
        outcome: 'write_buff_list grows without bound',
        values: { mode: 'non-blocking', reads: 'never reads', cap: 'none' },
      },
      {
        id: 'bandaid',
        label: 'Band-aid cap',
        tone: 'good',
        outcome: 'Memory stays flat, reads pause',
        values: { mode: 'non-blocking', reads: 'never reads', cap: 'capped' },
      },
      {
        id: 'healthy',
        label: 'Healthy reader',
        tone: 'default',
        outcome: 'Buffers drain cleanly',
        values: { mode: 'non-blocking', reads: 'reading', cap: 'capped' },
      },
    ],
    legend: [
      { label: 'client request', tone: 'blue' },
      { label: 'served / drained', tone: 'green' },
      { label: 'queued bytes', tone: 'amber' },
      { label: 'stalled / EAGAIN', tone: 'red' },
    ],
    snippet: {
      filename: 'src/network/xps_connection.c',
      caption: 'Handling EAGAIN after moving send() to write callback.',
      code: `long write_n = send(conn->sock_fd, buff->data, buff->len, 0);
if (write_n == -1 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
  return; // wait for next EPOLLOUT; data stays in write_buff_list
}`,
    },
  },
  {
    id: 9,
    phase: 1,
    phaseLabel: 'Phase 1 · Core Architecture',
    title: 'epoll edge-triggered',
    shortTitle: 'epoll edge-triggered',
    subtitle: 'Kill the 100% CPU idle spin with EPOLLET and drain loops.',
    description:
      'In level-triggered mode, an idle socket always has space in its send buffer, so EPOLLOUT fires endlessly and pins a CPU core at 100%. EPOLLET fires only on state transitions—meaning accept() must drain in a while(1) loop until EAGAIN.',
    bigIdea: 'Level asks "is it ready right now?" · Edge announces "its state just changed!"',
    port: '8001',
    docUrl: 'https://expserver.github.io/roadmap/phase-1/stage-9.html',
    badge: 'LIVE CONTROLS',
    concepts: ['EPOLLET', 'EPOLLOUT spin', 'epoll_wait(timeout)', 'accept() drain'],
    learnItems: [
      'Why level-triggered EPOLLOUT pegs CPU near 100% on an idle connection',
      'How read_ready / write_ready flags pick epoll_wait timeout 0 vs -1',
      'Why forgetting the while(1) accept loop drops concurrent clients under EPOLLET',
    ],
    keyFiles: ['src/core/xps_loop.c', 'src/network/xps_listener.c', 'src/network/xps_connection.c'],
    nodes: [
      {
        id: 'burst',
        label: '5 Clients Burst',
        sublabel: 'simultaneous SYN',
        kind: 'clients',
        x: 145,
        y: 215,
        pos3d: [-3.7, 0.1, 0],
        role: 'Five TCP clients connect at the exact same instant to test the accept() drain loop.',
      },
      {
        id: 'epoll',
        label: 'Kernel epoll',
        sublabel: 'interest list',
        kind: 'epoll',
        x: 415,
        y: 130,
        pos3d: [-0.9, 1.1, -0.3],
        structName: 'epoll_wait()',
        role: 'Reports state transitions (EPOLLET) or persistent readiness (Level).',
      },
      {
        id: 'listener',
        label: 'accept() queue',
        sublabel: 'drain handler',
        kind: 'listener',
        x: 415,
        y: 300,
        pos3d: [-0.9, -1.0, 0.4],
        structName: 'listener_connection_handler()',
        role: 'When drain loop is ON, calls accept() until errno == EAGAIN so zero clients are missed.',
      },
      {
        id: 'flags',
        label: 'handle_connections',
        sublabel: 'read/write flags',
        kind: 'loop',
        x: 685,
        y: 165,
        pos3d: [1.9, 0.6, 0],
        role: 'Tracks read_ready / write_ready flags. Sets epoll_wait timeout to 0 (ready) or -1 (sleep).',
      },
      {
        id: 'cpu',
        label: 'CPU Core',
        sublabel: 'htop utilization',
        kind: 'core',
        x: 860,
        y: 265,
        pos3d: [3.9, -0.6, 0.3],
        role: 'Shows the real CPU impact: idle level-triggered sockets spin at ~98% CPU.',
      },
    ],
    edges: [
      { id: 'b-ep', from: 'burst', to: 'epoll', label: '5× SYN edge' },
      { id: 'b-ls', from: 'burst', to: 'listener', label: 'accept queue' },
      { id: 'ep-fl', from: 'epoll', to: 'flags', label: 'EPOLLOUT' },
      { id: 'ls-fl', from: 'listener', to: 'flags', label: 'accepted FDs' },
      { id: 'fl-cpu', from: 'flags', to: 'cpu', label: 'loop ticks' },
    ],
    controls: [
      {
        id: 'trigger',
        label: 'epoll trigger mode',
        description: 'Compare persistent level notifications vs edge-only transitions.',
        options: [
          { value: 'level', label: 'Level-triggered' },
          { value: 'edge (EPOLLET)', label: 'Edge (EPOLLET)' },
        ],
        defaultValue: 'edge (EPOLLET)',
      },
      {
        id: 'drain',
        label: 'Accept drain loop (5 clients)',
        description: 'Call accept() in a while(1) loop until EAGAIN.',
        options: [
          { value: 'on', label: 'Drain ON' },
          { value: 'off', label: 'Drain OFF' },
        ],
        defaultValue: 'on',
      },
    ],
    presets: [
      {
        id: 'spin',
        label: 'Level CPU spin',
        tone: 'danger',
        outcome: 'EPOLLOUT fires nonstop · CPU ~98%',
        values: { trigger: 'level', drain: 'on' },
      },
      {
        id: 'dropped',
        label: 'Edge without drain',
        tone: 'warn',
        outcome: '4 of 5 burst clients stranded',
        values: { trigger: 'edge (EPOLLET)', drain: 'off' },
      },
      {
        id: 'optimal',
        label: 'EPOLLET + drain',
        tone: 'good',
        outcome: 'CPU ~0% · 5/5 clients accepted',
        values: { trigger: 'edge (EPOLLET)', drain: 'on' },
      },
    ],
    legend: [
      { label: 'state edge', tone: 'blue' },
      { label: 'slept / optimal', tone: 'green' },
      { label: 'busy spin', tone: 'amber' },
      { label: 'missed client', tone: 'red' },
    ],
    snippet: {
      filename: 'src/network/xps_listener.c',
      caption: 'With EPOLLET, drain the entire accept queue until EAGAIN.',
      code: `while (1) {
  int conn_fd = accept(listener->sock_fd, &addr, &len);
  if (conn_fd < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) break;
  make_socket_non_blocking(conn_fd);
  xps_connection_create(listener->core, conn_fd);
}`,
    },
  },
  {
    id: 10,
    phase: 1,
    phaseLabel: 'Phase 1 · Core Architecture',
    title: 'Pipe',
    shortTitle: 'Pipe',
    subtitle: 'Bounded source-to-sink pipes turn memory spikes into backpressure.',
    description:
      'xps_pipe replaces unbounded write_buff_list queues with a bounded intermediary buffer. When buffered bytes cross buff_thresh, xps_pipe_is_writable() returns false—pausing the source automatically until the sink drains space.',
    bigIdea: 'Backpressure keeps memory flat: when the sink slows, the source simply waits.',
    port: 'internal',
    docUrl: 'https://expserver.github.io/roadmap/phase-1/stage-10.html',
    badge: 'LIVE CONTROLS',
    concepts: ['xps_pipe_t', 'buff_thresh', 'backpressure', 'handle_pipes()'],
    learnItems: [
      'How readable (len > 0) and writable (len < buff_thresh) gate callbacks',
      'Why memory stays bounded even when the sink completely stops reading',
      'How handle_pipes() sets epoll_wait timeout to 0 while pipes stay ready',
    ],
    keyFiles: ['src/core/xps_pipe.c', 'src/core/xps_pipe.h', 'src/core/xps_loop.c'],
    nodes: [
      {
        id: 'source',
        label: 'Pipe Source',
        sublabel: 'connection_source',
        kind: 'client',
        x: 170,
        y: 220,
        pos3d: [-3.5, 0.1, 0],
        structName: 'xps_pipe_source_t',
        role: 'Calls recv() and writes chunks into the pipe only when xps_pipe_is_writable() is true.',
      },
      {
        id: 'pipe',
        label: 'xps_pipe Buffer',
        sublabel: 'bounded buff_list',
        kind: 'pipe',
        x: 500,
        y: 215,
        pos3d: [0, 0.1, 0],
        structName: 'struct xps_pipe_s',
        role: 'Stores pending bytes between source and sink up to buff_thresh (default 1 MB).',
      },
      {
        id: 'sink',
        label: 'Pipe Sink',
        sublabel: 'connection_sink',
        kind: 'server',
        x: 830,
        y: 220,
        pos3d: [3.5, 0.1, 0],
        structName: 'xps_pipe_sink_t',
        role: 'Reads from the pipe when len > 0 and sends downstream, freeing room for the source.',
      },
    ],
    edges: [
      { id: 'src-pipe', from: 'source', to: 'pipe', label: 'source_write()' },
      { id: 'pipe-sink', from: 'pipe', to: 'sink', label: 'sink_read()' },
      { id: 'bp-sig', from: 'pipe', to: 'source', label: 'backpressure', dashed: true },
    ],
    controls: [
      {
        id: 'threshold',
        label: 'Pipe threshold (buff_thresh)',
        description: 'Max bytes allowed before source writes pause.',
        options: [
          { value: '100 KB', label: '100 KB' },
          { value: '1 MB', label: '1 MB (default)' },
          { value: '10 MB', label: '10 MB' },
        ],
        defaultValue: '1 MB',
      },
      {
        id: 'speed',
        label: 'Sink speed',
        description: 'How quickly the downstream reader drains the pipe.',
        options: [
          { value: 'fast', label: 'Fast' },
          { value: 'slow', label: 'Slow' },
          { value: 'stopped', label: 'Stopped' },
        ],
        defaultValue: 'slow',
      },
    ],
    presets: [
      {
        id: 'smooth',
        label: 'Fast drain',
        tone: 'good',
        outcome: 'Pipe stays ~18% full, zero pauses',
        values: { threshold: '1 MB', speed: 'fast' },
      },
      {
        id: 'tight',
        label: 'Tight 100 KB cap',
        tone: 'warn',
        outcome: 'Hits cap fast, lowest RAM footprint',
        values: { threshold: '100 KB', speed: 'slow' },
      },
      {
        id: 'stalled',
        label: 'Stopped sink',
        tone: 'danger',
        outcome: '100% full · source paused, RAM flat',
        values: { threshold: '1 MB', speed: 'stopped' },
      },
    ],
    legend: [
      { label: 'write into pipe', tone: 'blue' },
      { label: 'sink draining', tone: 'green' },
      { label: 'nearing cap', tone: 'amber' },
      { label: 'source paused', tone: 'red' },
    ],
    snippet: {
      filename: 'src/core/xps_pipe.c',
      caption: 'Two one-line predicates govern the entire backpressure loop.',
      code: `bool xps_pipe_is_readable(xps_pipe_t *pipe) {
  return pipe->buff_list->len > 0;
}
bool xps_pipe_is_writable(xps_pipe_t *pipe) {
  return pipe->buff_list->len < pipe->buff_thresh;
}`,
    },
  },
  {
    id: 11,
    phase: 1,
    phaseLabel: 'Phase 1 · Core Architecture',
    title: 'Upstream',
    shortTitle: 'Upstream',
    subtitle: 'Port 8001 proxies to 127.0.0.1:3000 via two opposing pipes.',
    description:
      'xps_upstream opens a non-blocking socket to an upstream server (python -m http.server 3000). Two independent xps_pipe instances bridge the client and upstream sockets in full duplex—with isolated backpressure in each direction.',
    bigIdea: 'A reverse proxy is just two connections wired by two opposing pipes.',
    port: '8001 → 3000',
    docUrl: 'https://expserver.github.io/roadmap/phase-1/stage-11.html',
    concepts: ['xps_upstream_create()', 'EINPROGRESS', 'duplex pipes', 'reverse proxy'],
    learnItems: [
      'Why non-blocking connect() commonly returns EINPROGRESS instead of 0',
      'How client→upstream and upstream→client each get their own pipe',
      'Why port 8001 transparently serves the Python HTTP server on :3000',
    ],
    keyFiles: ['src/network/xps_upstream.c', 'src/network/xps_listener.c'],
    nodes: [
      {
        id: 'client',
        label: 'Client',
        sublabel: 'localhost:8001',
        kind: 'client',
        x: 135,
        y: 220,
        pos3d: [-3.9, 0.1, 0],
        role: 'Sends request bytes to eXpServer port 8001 and receives proxied HTTP responses.',
      },
      {
        id: 'proxy',
        label: 'Proxy :8001',
        sublabel: 'client connection',
        kind: 'listener',
        x: 350,
        y: 220,
        pos3d: [-1.5, 0.1, 0],
        structName: 'xps_connection_t',
        role: 'Listens on 8001 and calls xps_upstream_create(core, "127.0.0.1", 3000).',
      },
      {
        id: 'pipeReq',
        label: 'Request Pipe',
        sublabel: 'client.src → up.sink',
        kind: 'pipe',
        x: 590,
        y: 125,
        pos3d: [1.0, 1.15, -0.3],
        structName: 'xps_pipe_t',
        role: 'Carries client request bytes toward the upstream socket with backpressure.',
      },
      {
        id: 'pipeRes',
        label: 'Response Pipe',
        sublabel: 'up.src → client.sink',
        kind: 'pipe',
        x: 590,
        y: 315,
        pos3d: [1.0, -1.0, 0.4],
        structName: 'xps_pipe_t',
        role: 'Streams upstream response bytes back to the client independently.',
      },
      {
        id: 'upstream',
        label: 'Upstream :3000',
        sublabel: '127.0.0.1:3000',
        kind: 'upstream',
        x: 860,
        y: 220,
        pos3d: [3.8, 0.1, 0],
        structName: 'xps_upstream_create()',
        role: 'Backend HTTP server (e.g., python -m http.server 3000).',
      },
    ],
    edges: [
      { id: 'c-p', from: 'client', to: 'proxy', label: 'connect :8001', bidirectional: true },
      { id: 'p-pr', from: 'proxy', to: 'pipeReq', label: 'write req' },
      { id: 'pr-u', from: 'pipeReq', to: 'upstream', label: 'send()' },
      { id: 'u-ps', from: 'upstream', to: 'pipeRes', label: 'recv() res' },
      { id: 'ps-p', from: 'pipeRes', to: 'proxy', label: 'send reply' },
    ],
    legend: [
      { label: 'connect / EINPROGRESS', tone: 'blue' },
      { label: 'upstream ready', tone: 'green' },
      { label: 'request pipe', tone: 'amber' },
      { label: 'response pipe', tone: 'violet' },
    ],
    snippet: {
      filename: 'src/network/xps_listener.c',
      caption: 'Wiring two opposing pipes turns a listener into a full-duplex proxy.',
      code: `xps_connection_t *upstream = xps_upstream_create(core, "127.0.0.1", 3000);
xps_pipe_create(core, DEFAULT_PIPE_BUFF_THRESH, client->source, upstream->sink);
xps_pipe_create(core, DEFAULT_PIPE_BUFF_THRESH, upstream->source, client->sink);`,
    },
  },
  {
    id: 12,
    phase: 1,
    phaseLabel: 'Phase 1 · Core Architecture',
    title: 'File',
    shortTitle: 'File',
    subtitle: 'Port 8002 serves static files only after path & permission checks.',
    description:
      'xps_file turns a local disk file into a pipe source. Before calling fopen(), xps_file_create() canonicalizes the path with realpath(), enforces containment inside public/, and checks the S_IROTH world-read bit with stat().',
    bigIdea: 'Never open a path first and ask questions later—validate before fopen().',
    port: '8002',
    docUrl: 'https://expserver.github.io/roadmap/phase-1/stage-12.html',
    badge: 'LIVE CONTROLS',
    concepts: ['xps_file_create()', 'realpath()', 'S_IROTH', 'E_PERMISSION'],
    learnItems: [
      'How realpath() blocks directory traversal attacks like ../secret',
      'Why stat() checks st_mode & S_IROTH before opening the file',
      'How file_source_handler() streams disk bytes through the same xps_pipe',
    ],
    keyFiles: ['src/disk/xps_file.c', 'src/disk/xps_mime.c', 'src/network/xps_listener.c'],
    nodes: [
      {
        id: 'client',
        label: 'Client',
        sublabel: 'port 8002',
        kind: 'client',
        x: 135,
        y: 220,
        pos3d: [-3.9, 0.1, 0],
        role: 'Connects to port 8002 to receive the static file stream.',
      },
      {
        id: 'guard',
        label: 'Path & Perm Check',
        sublabel: 'realpath() + S_IROTH',
        kind: 'shield',
        x: 385,
        y: 220,
        pos3d: [-1.2, 0.2, 0],
        structName: 'xps_file_create()',
        role: 'Blocks paths escaping public/ or missing others-read permission with E_PERMISSION.',
      },
      {
        id: 'file',
        label: 'Disk File Source',
        sublabel: 'fread() → pipe',
        kind: 'file',
        x: 635,
        y: 145,
        pos3d: [1.5, 0.9, -0.3],
        structName: 'xps_file_t',
        role: 'Only opened after checks pass. Attaches file->source directly to an xps_pipe.',
      },
      {
        id: 'pipe',
        label: 'xps_pipe',
        sublabel: 'file.src → client.sink',
        kind: 'pipe',
        x: 635,
        y: 300,
        pos3d: [1.5, -0.8, 0.4],
        structName: 'xps_pipe_t',
        role: 'Same pipe abstraction used by sockets—now fed by disk I/O with backpressure.',
      },
      {
        id: 'sink',
        label: 'Client Sink',
        sublabel: 'send() stream',
        kind: 'server',
        x: 865,
        y: 220,
        pos3d: [3.9, 0.1, 0],
        role: 'Receives file bytes chunk by chunk from the pipe and flushes to the socket.',
      },
    ],
    edges: [
      { id: 'c-g', from: 'client', to: 'guard', label: 'xps_file_create()' },
      { id: 'g-f', from: 'guard', to: 'file', label: 'fopen("rb")' },
      { id: 'f-p', from: 'file', to: 'pipe', label: 'fread() chunk' },
      { id: 'p-s', from: 'pipe', to: 'sink', label: 'stream out' },
    ],
    controls: [
      {
        id: 'path',
        label: 'Path given to xps_file_create()',
        description: 'Test directory traversal and missing world-read permission bits.',
        options: [
          { value: 'public/sample.txt', label: 'public/sample.txt' },
          { value: '../secret', label: '../secret' },
          { value: 'no others-read', label: 'no others-read (chmod 600)' },
        ],
        defaultValue: 'public/sample.txt',
      },
    ],
    presets: [
      {
        id: 'valid',
        label: 'Valid file',
        tone: 'good',
        outcome: 'Checks pass · file streams over pipe',
        values: { path: 'public/sample.txt' },
      },
      {
        id: 'traversal',
        label: 'Path traversal',
        tone: 'danger',
        outcome: 'Blocked by realpath() · E_PERMISSION',
        values: { path: '../secret' },
      },
      {
        id: 'noperm',
        label: 'No S_IROTH',
        tone: 'warn',
        outcome: 'Blocked by stat() · fopen() skipped',
        values: { path: 'no others-read' },
      },
    ],
    legend: [
      { label: 'path request', tone: 'blue' },
      { label: 'check passed', tone: 'green' },
      { label: 'file bytes', tone: 'amber' },
      { label: 'E_PERMISSION', tone: 'red' },
    ],
    snippet: {
      filename: 'src/disk/xps_file.c',
      caption: 'Both containment and S_IROTH permission checks run before fopen().',
      code: `if (strncmp(resolved_path, resolved_public, public_len) != 0 ||
    !(file_stat.st_mode & S_IROTH)) {
  *error = E_PERMISSION;
  return NULL; // fopen() is never called
}`,
    },
  },
  {
    id: 13,
    phase: 1,
    phaseLabel: 'Phase 1 · Core Architecture',
    title: 'Session',
    shortTitle: 'Session',
    subtitle: 'A central hub coordinates 5 sources/sinks and closes cleanly on failure.',
    description:
      'xps_session sits between client connections and backend modules (upstream or file). It owns 5 pipe endpoints—client_source, client_sink, upstream_source, upstream_sink, and file_sink—plus flow flags that track health and trigger session_check_destroy().',
    bigIdea: 'Centralizing routing in xps_session prepares eXpServer for HTTP parsing in Phase 2.',
    port: '8001 / 8002',
    docUrl: 'https://expserver.github.io/roadmap/phase-1/stage-13.html',
    badge: 'LIVE CONTROLS',
    concepts: ['xps_session_t', '5 endpoints', 'upstream_connected', 'session_check_destroy()'],
    learnItems: [
      'How a single session mediates client, upstream, and file pipes',
      'What to_client_buff and from_client_buff coordinate between ready flags',
      'How upstream_error_res_set closes the session when upstream is down',
    ],
    keyFiles: ['src/core/xps_session.c', 'src/core/xps_session.h', 'src/core/xps_core.c'],
    nodes: [
      {
        id: 'csrc',
        label: 'Client Src',
        sublabel: 'client → session',
        kind: 'client',
        x: 140,
        y: 135,
        pos3d: [-3.6, 1.2, -0.3],
        role: 'Sends bytes from client socket into session->client_sink.',
      },
      {
        id: 'csink',
        label: 'Client Sink',
        sublabel: 'session → client',
        kind: 'client',
        x: 140,
        y: 300,
        pos3d: [-3.6, -1.0, 0.4],
        role: 'Receives bytes written by session->client_source back to client socket.',
      },
      {
        id: 'session',
        label: 'xps_session_t',
        sublabel: '5-endpoint hub',
        kind: 'session',
        x: 500,
        y: 215,
        pos3d: [0, 0.1, 0],
        structName: 'struct xps_session_s',
        role: 'Holds to_client_buff, from_client_buff, upstream_connected, and upstream_error_res_set.',
      },
      {
        id: 'usrc',
        label: 'Upstream Src',
        sublabel: 'upstream → session',
        kind: 'upstream',
        x: 855,
        y: 110,
        pos3d: [3.6, 1.35, -0.4],
        role: 'Reads responses from 127.0.0.1:3000 into session->upstream_sink.',
      },
      {
        id: 'usink',
        label: 'Upstream Sink',
        sublabel: 'session → upstream',
        kind: 'upstream',
        x: 855,
        y: 230,
        pos3d: [3.6, 0, 0.2],
        role: 'Receives forwarded client bytes from session->upstream_source.',
      },
      {
        id: 'file',
        label: 'File Source',
        sublabel: 'port 8002 → file_sink',
        kind: 'file',
        x: 855,
        y: 345,
        pos3d: [3.6, -1.25, 0.6],
        role: 'Alternative backend source on port 8002 feeding session->file_sink.',
      },
    ],
    edges: [
      { id: 'cs-s', from: 'csrc', to: 'session', label: 'from_client_buff' },
      { id: 's-ck', from: 'session', to: 'csink', label: 'to_client_buff' },
      { id: 's-uk', from: 'session', to: 'usink', label: 'forward' },
      { id: 'us-s', from: 'usrc', to: 'session', label: 'response' },
      { id: 'f-s', from: 'file', to: 'session', label: 'file_sink', dashed: true },
    ],
    controls: [
      {
        id: 'upstream',
        label: 'Upstream server (:3000)',
        description: 'Toggle whether the upstream backend accepts the session.',
        options: [
          { value: 'running', label: 'Running' },
          { value: 'down', label: 'Down' },
        ],
        defaultValue: 'running',
      },
    ],
    presets: [
      {
        id: 'up',
        label: 'Upstream healthy',
        tone: 'good',
        outcome: 'upstream_connected=true · duplex flow',
        values: { upstream: 'running' },
      },
      {
        id: 'down',
        label: 'Upstream down',
        tone: 'danger',
        outcome: 'error_res_set=true · session destroyed',
        values: { upstream: 'down' },
      },
    ],
    legend: [
      { label: 'session open', tone: 'blue' },
      { label: 'connected flow', tone: 'green' },
      { label: 'buffering', tone: 'amber' },
      { label: 'error / destroy', tone: 'red' },
    ],
    snippet: {
      filename: 'src/core/xps_session.c',
      caption: 'Session destroys itself only when no active data flow remains.',
      code: `bool client_to_up = s->upstream_source->active &&
  (s->client_sink->active || s->from_client_buff != NULL);
bool up_to_client = s->client_source->active &&
  (s->upstream_sink->active || s->to_client_buff != NULL);
if (!client_to_up && !up_to_client && !file_to_client) xps_session_destroy(s);`,
    },
  },
  {
    id: 15,
    phase: 2,
    phaseLabel: 'Phase 2 · HTTP & Config',
    title: 'HTTP Response',
    shortTitle: 'HTTP Response',
    subtitle: 'xps_http_res_create → default headers → serialize into one buffer.',
    description:
      'Stage 15 adds the xps_http_res module. xps_http_res_create(core, code) writes the HTTP/1.1 response line for the status code and sets default headers (Date, Server, Access-Control-Allow-Origin). session_process_request() attaches the body, Content-Type, and Content-Length, then xps_http_res_serialize() flattens the response line, headers, and body into a single xps_buffer_t for to_client_buff.',
    bigIdea:
      'Every reply becomes one structured xps_http_res_t — status line, key-value headers, body — that serializes into a single byte stream.',
    port: '8001',
    docUrl: 'https://expserver.github.io/roadmap/phase-2/stage-15.html',
    concepts: [
      'xps_http_res_t',
      'response_line[70]',
      'xps_http_set_header()',
      'xps_http_res_serialize()',
      'Content-Length',
    ],
    learnItems: [
      'How xps_http_res_create() fills response_line[70] from the status code and HTTP version',
      'Why Date, Server, and Access-Control-Allow-Origin are set as default headers',
      'How xps_http_set_header() appends key-value pairs to the headers vector',
      'How session_process_request() picks 400, 403, 404, or 200 and adds Content-Type / Content-Length',
      'How xps_http_res_serialize() copies response line, headers, CRLF separator, and body into to_client_buff',
    ],
    keyFiles: [
      'src/http/xps_http_res.h',
      'src/http/xps_http_res.c',
      'src/http/xps_http.c',
      'src/core/xps_session.c',
    ],
    nodes: [
      {
        id: 'client',
        label: 'HTTP Client',
        sublabel: 'browser / curl',
        kind: 'client',
        x: 100,
        y: 212,
        pos3d: [-3.7, 0.1, 0],
        role: 'Sends an HTTP request and reads the raw HTTP/1.1 response bytes from the socket.',
      },
      {
        id: 'session',
        label: 'session_process_request()',
        sublabel: 'picks status + body',
        kind: 'session',
        x: 292,
        y: 212,
        pos3d: [-1.9, 0.05, 0],
        structName: 'xps_session_t',
        role: 'Chooses 200, 400, 403, or 404 from the request parse result and file lookup error, then builds the response.',
      },
      {
        id: 'res',
        label: 'xps_http_res_t',
        sublabel: 'response_line[70]',
        kind: 'server',
        x: 505,
        y: 100,
        pos3d: [0.1, 1.35, -0.3],
        structName: 'struct xps_http_res_s',
        role: 'Carries the response line ("HTTP/1.1 200 OK"), the headers vector, and the body buffer.',
      },
      {
        id: 'headers',
        label: 'headers vec_void_t',
        sublabel: 'Date · Server · CORS',
        kind: 'buffer',
        x: 505,
        y: 322,
        pos3d: [0.1, -1.3, 0.4],
        structName: 'vec_void_t headers',
        role: 'Key-value list grown by xps_http_set_header(): Date, Server, Access-Control-Allow-Origin, Content-Type, Content-Length.',
      },
      {
        id: 'serialize',
        label: 'xps_http_res_serialize()',
        sublabel: 'one xps_buffer_t',
        kind: 'core',
        x: 715,
        y: 212,
        pos3d: [2.1, 0.05, 0],
        role: 'Measures response_line + serialized headers + CRLF + body, allocates one buffer, and copies each part in order.',
      },
      {
        id: 'out',
        label: 'to_client_buff',
        sublabel: 'queued for client_sink',
        kind: 'buffer',
        x: 895,
        y: 212,
        pos3d: [3.8, 0.05, 0.1],
        role: 'Holds the serialized byte stream until the client sink writes it to the socket with send().',
      },
    ],
    edges: [
      { id: 'c-session', from: 'client', to: 'session', label: 'HTTP request' },
      { id: 'session-res', from: 'session', to: 'res', label: 'xps_http_res_create(core, code)' },
      { id: 'res-headers', from: 'res', to: 'headers', label: 'xps_http_set_header()' },
      { id: 'res-ser', from: 'res', to: 'serialize', label: 'serialize' },
      { id: 'headers-ser', from: 'headers', to: 'serialize', label: 'header text', dashed: true },
      { id: 'ser-out', from: 'serialize', to: 'out', label: 'to_client_buff' },
      { id: 'out-client', from: 'out', to: 'client', label: 'send()' },
    ],
    controls: [
      {
        id: 'status',
        label: 'Response status',
        description:
          'Status code passed to xps_http_res_create(). It selects the response line and the body set by session_process_request().',
        options: [
          { value: '200', label: '200 OK' },
          { value: '400', label: '400 Bad Request' },
          { value: '403', label: '403 Forbidden' },
          { value: '404', label: '404 Not Found' },
        ],
        defaultValue: '200',
      },
    ],
    presets: [
      {
        id: 'ok',
        label: '200 OK',
        tone: 'good',
        outcome: 'index.html served: response line + 5 headers + body in one buffer',
        values: { status: '200' },
      },
      {
        id: 'bad-request',
        label: '400 Bad Request',
        tone: 'warn',
        outcome: 'http_req == NULL → malformed request refused with 400',
        values: { status: '400' },
      },
      {
        id: 'forbidden',
        label: '403 Forbidden',
        tone: 'danger',
        outcome: 'E_PERMISSION from xps_file_create() → 403 response',
        values: { status: '403' },
      },
      {
        id: 'not-found',
        label: '404 Not Found',
        tone: 'warn',
        outcome: 'E_NOTFOUND or missing index file → 404 response',
        values: { status: '404' },
      },
    ],
    legend: [
      { label: 'request / headers', tone: 'blue' },
      { label: '2xx created', tone: 'green' },
      { label: 'buffered bytes', tone: 'amber' },
      { label: 'serialize', tone: 'violet' },
      { label: '4xx client error', tone: 'red' },
    ],
    snippet: {
      filename: 'src/http/xps_http_res.c',
      caption:
        'xps_http_res_create() builds the response line and default headers; xps_http_res_serialize() flattens everything into one buffer.',
      code: `xps_http_res_t *xps_http_res_create(xps_core_t *core, u_int code) {
  xps_http_res_t *http_res = malloc(sizeof(xps_http_res_t));
  snprintf(http_res->response_line, sizeof(http_res->response_line),
           "HTTP/1.1 %u %s", code, status_text(code));
  vec_init(&(http_res->headers));
  xps_http_set_header(&(http_res->headers), "Date", time_buf);
  xps_http_set_header(&(http_res->headers), "Server", SERVER_NAME);
  xps_http_set_header(&(http_res->headers), "Access-Control-Allow-Origin", "*");
  return http_res;
}

xps_buffer_t *xps_http_res_serialize(xps_http_res_t *http_res) {
  xps_buffer_t *headers_str = xps_http_serialize_headers(&http_res->headers);
  size_t final_len = strlen(http_res->response_line) + 2 +
                     headers_str->len + 2 + http_res->body->len;
  xps_buffer_t *buff = xps_buffer_create(final_len, 0, NULL);
  /* copy response_line, "\\r\\n", headers_str, "\\r\\n", body */
  return buff;
}`,
    },
  },
  {
    id: 16,
    phase: 2,
    phaseLabel: 'Phase 2 · HTTP & Config',
    title: 'Config Module',
    shortTitle: 'Config',
    subtitle: 'xps_config.json builds every listener and route; longest-prefix lookup picks one.',
    description:
      'Stage 16 adds the xps_config module. At startup Parson parses xps_config.json into servers, listeners, hostnames, and routes, and every unique listener is attached to a core. For each HTTP request xps_config_lookup() matches the client listener and Host header, then picks the route with the longest req_path prefix and executes file_serve, redirect, or reverse_proxy — including a round-robin upstream list. The Config Lab below lets you edit xps_config.json live and send test requests through every route type.',
    bigIdea:
      'The server stops being hard-coded: xps_config.json declares every port and route, and one longest-prefix lookup drives them all.',
    port: '8001–8003',
    docUrl: 'https://expserver.github.io/roadmap/phase-2/stage-16.html',
    badge: 'CONFIG LAB',
    concepts: [
      'xps_config.json',
      'Parson JSON parser',
      'xps_config_lookup()',
      'longest req_path prefix',
      'REQ_FILE_SERVE / REQ_REDIRECT / REQ_REVERSE_PROXY',
      '_all_listeners',
    ],
    learnItems: [
      'How xps_config_create() parses xps_config.json into server, listener, and route structs with Parson',
      'How duplicate listeners are merged into _all_listeners and attached to cores',
      'How xps_config_lookup() matches the listener port, Host header, and longest req_path prefix',
      'How file_serve, redirect, and reverse_proxy each execute once a route is selected',
      'Why a directory without an index file returns 404 at this stage (Stage 17 adds directory browsing)',
    ],
    keyFiles: [
      'src/config/xps_config.h',
      'src/config/xps_config.c',
      'src/lib/parson/parson.c',
      'src/xps_config.json',
      'src/core/xps_session.c',
    ],
    nodes: [
      {
        id: 'client',
        label: 'HTTP Client',
        sublabel: 'curl / browser',
        kind: 'client',
        x: 92,
        y: 210,
        pos3d: [-3.8, 0.05, 0],
        role: 'Opens a TCP connection to one of the configured ports and sends an HTTP request.',
      },
      {
        id: 'servers',
        label: 'Listeners',
        sublabel: 'core[0..N] · :8001–8003',
        kind: 'server',
        x: 272,
        y: 210,
        pos3d: [-2.0, 0.05, 0],
        role: 'Each unique { host, port } listener in xps_config.json is bound once and attached to a core event loop.',
      },
      {
        id: 'config',
        label: 'xps_config_lookup()',
        sublabel: 'listener → Host → req_path',
        kind: 'core',
        x: 462,
        y: 210,
        pos3d: [0, 0.05, 0],
        structName: 'xps_config_lookup_t',
        role: 'Finds the server whose listeners include the client port and whose hostnames match Host, then keeps the route with the longest matching req_path prefix.',
      },
      {
        id: 'file',
        label: 'file_serve',
        sublabel: 'dir_path + index[]',
        kind: 'file',
        x: 700,
        y: 92,
        pos3d: [2.5, 1.5, -0.4],
        role: 'Resolves the request under dir_path, tries each index file for directories, and streams the file with a 200 OK.',
      },
      {
        id: 'redirect',
        label: 'redirect',
        sublabel: 'http_status_code + Location',
        kind: 'redirect',
        x: 700,
        y: 210,
        pos3d: [2.5, 0.05, 0],
        role: 'Answers with the configured 3xx status and a Location header pointing at redirect_url.',
      },
      {
        id: 'upstream',
        label: 'reverse_proxy',
        sublabel: 'upstreams host:port',
        kind: 'upstream',
        x: 700,
        y: 328,
        pos3d: [2.5, -1.4, 0.5],
        role: 'Picks upstreams[round_robin_counter % N] and connects a new xps_upstream to it, piping bytes both ways.',
      },
    ],
    edges: [
      { id: 'c-servers', from: 'client', to: 'servers', label: 'TCP connect' },
      { id: 'servers-config', from: 'servers', to: 'config', label: 'lookup(request)' },
      { id: 'config-file', from: 'config', to: 'file', label: 'REQ_FILE_SERVE' },
      { id: 'config-redirect', from: 'config', to: 'redirect', label: 'REQ_REDIRECT' },
      { id: 'config-upstream', from: 'config', to: 'upstream', label: 'REQ_REVERSE_PROXY' },
    ],
    configLab: true,
    legend: [
      { label: 'request / lookup', tone: 'blue' },
      { label: 'file_serve', tone: 'green' },
      { label: 'redirect', tone: 'amber' },
      { label: 'reverse_proxy', tone: 'violet' },
      { label: '404 / parse error', tone: 'red' },
    ],
    snippet: {
      filename: 'src/config/xps_config.c',
      caption:
        'xps_config_lookup() narrows by listener port and Host, then keeps the longest matching req_path prefix before dispatching the route type.',
      code: `// 1. server block: listener port + Host header must match
// 2. route block: longest req_path prefix wins
if (str_starts_with(pathname, route->req_path) &&
    route_len > best_match_len) {
  best_match_len = route_len;
  best_route = route;
}

switch (lookup->type) {
  case REQ_FILE_SERVE:    /* dir_path + index -> xps_file */ break;
  case REQ_REDIRECT:      /* http_status_code + redirect_url */ break;
  case REQ_REVERSE_PROXY: /* upstreams[counter++ % N] */ break;
}`,
    },
  },
  {
    id: 17,
    phase: 2,
    phaseLabel: 'Phase 2 · HTTP & Config',
    title: 'Directory Browsing',
    shortTitle: 'Directory Browse',
    subtitle: 'No index file in a directory → xps_directory_browsing() generates an HTML listing.',
    description:
      'Stage 17 adds the xps_directory module. When xps_config_lookup() lands on a directory and none of the route index files exist, it sets lookup->dir_path = resource_path instead of failing. session_process_request() then calls xps_directory_browsing(dir_path, pathname), which walks the directory with opendir(), readdir(), and stat() and builds an HTML table (name, size in KB, last-modified time) that becomes a 200 OK text/html response. Requests that do find an index file, such as public/, still stream that file directly. Use the Config Lab below to request /docs/ or /empty/ and compare directory listings with index-file responses.',
    bigIdea: 'A missing index file no longer means 404 — the directory itself becomes a generated HTML page.',
    port: '8001',
    docUrl: 'https://expserver.github.io/roadmap/phase-2/stage-17.html',
    badge: 'CONFIG LAB',
    concepts: [
      'xps_directory_browsing()',
      'opendir() / readdir() / closedir()',
      'S_ISDIR / S_ISREG',
      'lookup->dir_path',
      'index.html probe',
    ],
    learnItems: [
      'How xps_config_lookup() distinguishes a file, a directory with an index, and a directory without one',
      'Why lookup->dir_path = resource_path is the hand-off that enables directory browsing',
      'How opendir(), readdir(), and stat() enumerate entries and classify them with S_ISDIR / S_ISREG',
      'How the generated HTML table lists name, file size in KB, and last-modified time',
      'Why a directory with index.html (like public/) skips listing generation and streams the index file',
    ],
    keyFiles: [
      'src/disk/xps_directory.h',
      'src/disk/xps_directory.c',
      'src/config/xps_config.c',
      'src/core/xps_session.c',
    ],
    nodes: [
      {
        id: 'client',
        label: 'HTTP Client',
        sublabel: 'browser / curl',
        kind: 'client',
        x: 90,
        y: 210,
        pos3d: [-3.8, 0.05, 0],
        role: 'Requests a directory URL such as /docs/ and renders the returned HTML page.',
      },
      {
        id: 'session',
        label: 'xps_session',
        sublabel: 'session_process_request()',
        kind: 'session',
        x: 258,
        y: 210,
        pos3d: [-2.2, 0.05, 0],
        structName: 'xps_session_t',
        role: 'Sees dir_path set in the lookup, calls xps_directory_browsing(), and puts the HTML buffer into a 200 OK response.',
      },
      {
        id: 'config',
        label: 'xps_config_lookup()',
        sublabel: 'dir_path = resource_path',
        kind: 'core',
        x: 428,
        y: 105,
        pos3d: [-0.5, 1.3, -0.3],
        structName: 'xps_config_lookup_t',
        role: 'Tries each route index file in a directory; when none is found it stores the directory in lookup->dir_path.',
      },
      {
        id: 'fs',
        label: 'public/docs/',
        sublabel: 'is_dir() → true',
        kind: 'directory',
        x: 612,
        y: 105,
        pos3d: [1.5, 1.3, -0.3],
        role: 'The requested directory on disk. It exists, so is_dir() succeeds; the index probe for index.html is what fails.',
      },
      {
        id: 'dir',
        label: 'xps_directory_browsing()',
        sublabel: 'opendir / readdir / stat',
        kind: 'loop',
        x: 612,
        y: 320,
        pos3d: [1.5, -1.3, 0.4],
        role: 'Opens the directory, walks each entry with readdir(), stats it to tell files from directories, and appends a table row to an HTML buffer.',
      },
      {
        id: 'html',
        label: 'HTML listing',
        sublabel: 'xps_buffer_t → body',
        kind: 'file',
        x: 840,
        y: 210,
        pos3d: [3.9, 0.05, 0],
        role: 'The generated HTML page (or the index.html bytes when an index exists) that becomes the response body.',
      },
    ],
    edges: [
      { id: 'c-session', from: 'client', to: 'session', label: 'GET /docs/' },
      { id: 'session-config', from: 'session', to: 'config', label: 'xps_config_lookup()' },
      { id: 'config-fs', from: 'config', to: 'fs', label: 'resource_path' },
      { id: 'fs-dir', from: 'fs', to: 'dir', label: 'no index → dir_path set' },
      { id: 'dir-html', from: 'dir', to: 'html', label: 'rows: name · size · mtime' },
      { id: 'fs-html', from: 'fs', to: 'html', label: 'index.html → file_path', dashed: true },
      { id: 'html-session', from: 'html', to: 'session', label: 'xps_http_res_set_body()', dashed: true },
      { id: 'session-client', from: 'session', to: 'client', label: '200 OK · text/html' },
    ],
    controls: [
      {
        id: 'folder',
        label: 'Requested folder',
        description:
          'Directories without an index file fall back to xps_directory_browsing(); a folder with index.html is streamed directly.',
        options: [
          { value: 'browse', label: 'public/docs/ (no index)' },
          { value: 'index', label: 'public/ (has index.html)' },
          { value: 'empty', label: 'public/empty/ (empty)' },
        ],
        defaultValue: 'browse',
      },
    ],
    presets: [
      {
        id: 'browse-docs',
        label: 'Browse /docs/',
        tone: 'good',
        outcome: 'No index.html → generated HTML listing with 3 entries',
        values: { folder: 'browse' },
      },
      {
        id: 'index',
        label: 'Serve index.html',
        tone: 'default',
        outcome: '/ → public/index.html streamed directly; no listing generated',
        values: { folder: 'index' },
      },
      {
        id: 'empty',
        label: 'Empty directory',
        tone: 'warn',
        outcome: '/empty/ → HTML page with an "(empty directory)" row',
        values: { folder: 'empty' },
      },
    ],
    configLab: true,
    legend: [
      { label: 'request / lookup', tone: 'blue' },
      { label: 'file or listing ok', tone: 'green' },
      { label: 'index probe', tone: 'amber' },
      { label: 'directory listing', tone: 'violet' },
      { label: 'file not found', tone: 'red' },
    ],
    snippet: {
      filename: 'src/disk/xps_directory.c',
      caption:
        'The lookup exposes dir_path when no index file is found; xps_directory_browsing() turns that directory into an HTML buffer with opendir(), readdir(), and stat().',
      code: `// xps_config.c — xps_config_lookup()
if (is_file(resource_path)) {
  lookup->file_path = resource_path;
} else if (is_dir(resource_path)) {
  for (size_t i = 0; i < route->index.length; i++) {
    /* probe path_join(resource_path, route->index.data[i]) */
  }
  if (!index_file_found) {
    lookup->dir_path = resource_path;   // Stage 17 fallback
  }
}

// xps_session.c — session_process_request()
if (lookup->dir_path != NULL) {
  xps_buffer_t *dir_html =
      xps_directory_browsing(lookup->dir_path, http_req->pathname);
  xps_http_res_t *http_res = xps_http_res_create(session->core, HTTP_OK);
  xps_http_res_set_body(http_res, dir_html);
  xps_http_set_header(&http_res->headers, "Content-Type", "text/html");
}`,
    },
  },
  {
    id: 18,
    phase: 2,
    phaseLabel: 'Phase 2 · HTTP & Config',
    title: 'IP Whitelist / Blacklist',
    shortTitle: 'IP Access',
    subtitle: 'ip_whitelist and ip_blacklist gate each route before any file or upstream is touched.',
    description:
      'Stage 18 adds ip_whitelist and ip_blacklist vectors to every route. parse_route() fills them from xps_config.json, and session_process_request() checks the client IP after xps_config_lookup() matches a route but before executing file_serve, redirect, or reverse_proxy. When both lists are present the whitelist wins: blacklisted addresses are removed from it, and only the remaining entries pass. A failed check short-circuits with 403 Forbidden and a short HTML error body — no file is opened and no upstream is contacted. Use the Config Lab below to edit the IP lists or change the client IP and watch the 403 decision.',
    bigIdea:
      'Access control is a per-route gate that runs before any work: the blacklist subtracts from the whitelist, and a denied client gets 403 before the server touches disk or network.',
    port: '8001',
    docUrl: 'https://expserver.github.io/roadmap/phase-2/stage-18.html',
    badge: 'CONFIG LAB',
    concepts: [
      'ip_whitelist',
      'ip_blacklist',
      'route-level access policy',
      'whitelist precedence',
      'HTTP 403 Forbidden',
      'curl --interface',
    ],
    learnItems: [
      'How parse_route() initializes ip_whitelist and ip_blacklist vectors from xps_config.json',
      'How session_process_request() checks the client IP after lookup and before any route action',
      'Why whitelist wins when both lists are configured: blacklist entries are removed from the whitelist',
      'What changes with whitelist-only, blacklist-only, and no lists at all',
      'Why a denied client gets 403 Forbidden with no file or upstream access',
    ],
    keyFiles: [
      'src/config/xps_config.h',
      'src/config/xps_config.c',
      'src/core/xps_session.c',
      'src/xps_config.json',
    ],
    nodes: [
      {
        id: 'client',
        label: 'HTTP Client',
        sublabel: 'curl --interface 127.0.0.x',
        kind: 'client',
        x: 82,
        y: 212,
        pos3d: [-3.8, 0.05, 0],
        role: 'Connects to port 8001 from a chosen source address (for example curl --interface 127.0.0.2) and reads the HTTP response.',
      },
      {
        id: 'lookup',
        label: 'xps_config_lookup()',
        sublabel: 'listener → Host → req_path',
        kind: 'core',
        x: 252,
        y: 100,
        pos3d: [-1.9, 1.35, -0.3],
        structName: 'xps_config_lookup_t',
        role: 'Matches the listener port, Host header, and longest req_path prefix, returning the route with its two IP vectors.',
      },
      {
        id: 'rule',
        label: 'ip_whitelist / ip_blacklist',
        sublabel: 'route fields · vec of IPs',
        kind: 'shield',
        x: 252,
        y: 326,
        pos3d: [-1.9, -1.35, 0.4],
        role: 'Two vectors of IP strings on the route. When both exist, blacklist entries are removed from the whitelist and only the remaining whitelist passes.',
      },
      {
        id: 'session',
        label: 'session_process_request()',
        sublabel: 'checks policy first',
        kind: 'session',
        x: 462,
        y: 100,
        pos3d: [0.1, 1.35, -0.3],
        structName: 'xps_session_t',
        role: 'Runs the IP check after lookup succeeds. Allowed clients continue to file_serve, redirect, or reverse_proxy.',
      },
      {
        id: 'file',
        label: 'file_serve',
        sublabel: 'public/index.html',
        kind: 'file',
        x: 652,
        y: 100,
        pos3d: [2.1, 1.35, -0.3],
        role: 'Only reached when the client passes the policy: resolves and streams the configured file with 200 OK.',
      },
      {
        id: 'deny',
        label: 'HTTP 403 Forbidden',
        sublabel: 'error body · short-circuit',
        kind: 'server',
        x: 652,
        y: 326,
        pos3d: [2.1, -1.35, 0.4],
        role: 'Built by session_process_request() when the IP check fails. No file descriptor and no upstream socket are opened.',
      },
      {
        id: 'out',
        label: 'to_client_buff',
        sublabel: 'serialized response',
        kind: 'buffer',
        x: 840,
        y: 212,
        pos3d: [3.9, 0.05, 0],
        role: 'Queues either the 200 OK index.html response or the short 403 error page for client_sink to send().',
      },
    ],
    edges: [
      { id: 'c-lookup', from: 'client', to: 'lookup', label: 'GET / from client IP' },
      { id: 'lookup-rule', from: 'lookup', to: 'rule', label: 'route matched → policy fields' },
      { id: 'rule-session', from: 'rule', to: 'session', label: 'allowed' },
      { id: 'rule-deny', from: 'rule', to: 'deny', label: 'denied → 403' },
      { id: 'session-file', from: 'session', to: 'file', label: 'REQ_FILE_SERVE' },
      { id: 'deny-out', from: 'deny', to: 'out', label: '403 error page' },
      { id: 'file-out', from: 'file', to: 'out', label: '200 OK · index.html' },
      { id: 'out-client', from: 'out', to: 'client', label: 'send()' },
    ],
    controls: [
      {
        id: 'rule',
        label: 'Route IP lists',
        description:
          'Which vectors parse_route() populated. With both lists the blacklist subtracts from the whitelist.',
        options: [
          { value: 'both', label: 'Whitelist [.1, .2] + blacklist [.2]' },
          { value: 'whitelist', label: 'Whitelist only [.1, .2]' },
          { value: 'blacklist', label: 'Blacklist only [.2]' },
          { value: 'none', label: 'No lists' },
        ],
        defaultValue: 'both',
      },
      {
        id: 'clientIp',
        label: 'Client source IP',
        description:
          'The address session_process_request() checks against the route lists. With curl, pick it using --interface.',
        options: [
          { value: '127.0.0.1', label: '127.0.0.1' },
          { value: '127.0.0.2', label: '127.0.0.2' },
          { value: '127.0.0.3', label: '127.0.0.3' },
        ],
        defaultValue: '127.0.0.1',
      },
    ],
    presets: [
      {
        id: 'allow-both',
        label: '127.0.0.1 allowed',
        tone: 'good',
        outcome: 'In whitelist, not blacklisted → 200 OK serves public/index.html',
        values: { rule: 'both', clientIp: '127.0.0.1' },
      },
      {
        id: 'deny-both',
        label: '127.0.0.2 blacklisted',
        tone: 'danger',
        outcome: 'In both lists → blacklist removes it from whitelist → 403 Forbidden',
        values: { rule: 'both', clientIp: '127.0.0.2' },
      },
      {
        id: 'deny-outsider',
        label: '127.0.0.3 outside whitelist',
        tone: 'warn',
        outcome: 'Whitelist only → 127.0.0.3 is not listed → 403 Forbidden',
        values: { rule: 'whitelist', clientIp: '127.0.0.3' },
      },
      {
        id: 'blacklist-only',
        label: 'Blacklist only rejects .2',
        tone: 'danger',
        outcome: 'No whitelist → blacklist alone rejects 127.0.0.2 → 403 Forbidden',
        values: { rule: 'blacklist', clientIp: '127.0.0.2' },
      },
      {
        id: 'no-lists',
        label: 'No lists at all',
        tone: 'default',
        outcome: 'Policy check skipped → every IP allowed → 200 OK',
        values: { rule: 'none', clientIp: '127.0.0.3' },
      },
    ],
    configLab: true,
    legend: [
      { label: 'request / lookup', tone: 'blue' },
      { label: 'allowed', tone: 'green' },
      { label: 'policy check', tone: 'amber' },
      { label: '403 Forbidden', tone: 'red' },
      { label: 'serialized response', tone: 'violet' },
    ],
    snippet: {
      filename: 'src/config/xps_config.c · src/core/xps_session.c',
      caption:
        'parse_route() fills the two IP vectors; session_process_request() checks them after lookup and before dispatching the route action.',
      code: `// xps_config.c — parse_route()
vec_init(&(route->ip_whitelist));
vec_init(&(route->ip_blacklist));
// "ip_whitelist": ["127.0.0.1", "127.0.0.2"]
// "ip_blacklist": ["127.0.0.2"]

// xps_session.c — session_process_request()
if (lookup->ip_whitelist->length > 0 || lookup->ip_blacklist->length > 0) {
  if (!xps_ip_allowed(lookup, session->client_ip)) {
    xps_http_res_t *res = xps_http_res_create(core, HTTP_FORBIDDEN);
    xps_http_res_set_body(res, error_page(403));
    queue_response(session, res);   // 403 before any file or upstream
    return;
  }
}
// whitelist wins: blacklist entries are removed from the whitelist first
switch (lookup->type) {
  case REQ_FILE_SERVE:    /* public/index.html */ break;
  case REQ_REDIRECT:      /* 3xx + Location */ break;
  case REQ_REVERSE_PROXY: /* upstream connect */ break;
}`,
    },
  },
  {
    id: 19,
    phase: 2,
    phaseLabel: 'Phase 2 · HTTP & Config',
    title: 'Gzip Compression',
    shortTitle: 'Gzip',
    subtitle: 'xps_gzip_t sits between xps_file and session->file_sink when all three gzip checks pass.',
    description:
      'Stage 19 adds the xps_gzip module. A route can enable gzip, choose a zlib level from 1 to 9, and extend the built-in gzip MIME list with its own gzip_mime_types. For each file_serve request session_process_request() ANDs three conditions — gzip_enable is true, the client sent Accept-Encoding: gzip, and the file MIME type is eligible — before it creates xps_gzip_t with xps_gzip_create(level). When created, the gzip object is spliced into the pipe chain: file->source → gzip->sink and gzip->source → session->file_sink. deflateInit2() uses 16 + MAX_WBITS for the gzip wrapper, deflate() streams chunks with Z_NO_FLUSH until Z_FINISH, and the response gains Content-Encoding: gzip while Content-Length is omitted. Any failing condition bypasses the gzip stage and streams the file raw. Use the Config Lab below to toggle gzip, Accept-Encoding, MIME type, and compression level against /large.txt.',
    bigIdea:
      'Compression is an optional stage in the pipe chain, not a special case in the file code: three conditions decide whether xps_gzip_t exists, and when it does deflate() shrinks the stream while headers change shape.',
    port: '8001',
    docUrl: 'https://expserver.github.io/roadmap/phase-2/stage-19.html',
    badge: 'CONFIG LAB',
    concepts: [
      'xps_gzip_t',
      'xps_gzip_create(level)',
      'deflateInit2 / deflate / deflateEnd',
      '16 + MAX_WBITS',
      'gzip_enable · gzip_level · gzip_mime_types',
      'Content-Encoding: gzip',
      'transfer_buff',
    ],
    learnItems: [
      'What xps_gzip_create(level) allocates: source pipe, sink pipe, z_stream, transfer buffer, and level',
      'Why deflateInit2() passes 16 + MAX_WBITS — it wraps raw deflate in the gzip header and trailer',
      'How the gzip pipe stage is chained between file->source and session->file_sink',
      'The three ANDed conditions: gzip_enable, Accept-Encoding: gzip, and an eligible MIME type from defaults or gzip_mime_types',
      'Why deflate() uses Z_NO_FLUSH while streaming and Z_FINISH on the final chunk',
      'Why Content-Encoding: gzip is added while Content-Length is dropped',
      'How levels 1, 6, and 9 trade CPU time for compressed size',
    ],
    keyFiles: [
      'src/compression/xps_gzip.h',
      'src/compression/xps_gzip.c',
      'src/mime/xps_mime.c',
      'src/core/xps_session.c',
      'src/xps_config.json',
    ],
    nodes: [
      {
        id: 'client',
        label: 'HTTP Client',
        sublabel: 'curl --compressed / browser',
        kind: 'client',
        x: 82,
        y: 212,
        pos3d: [-3.8, 0.05, 0],
        role: 'Sends Accept-Encoding to advertise gzip support and inflates a Content-Encoding: gzip body before rendering it.',
      },
      {
        id: 'file',
        label: 'xps_file',
        sublabel: 'file->source pipe',
        kind: 'file',
        x: 258,
        y: 100,
        pos3d: [-1.9, 1.35, -0.3],
        structName: 'xps_file_t',
        role: 'Streams the requested file in chunks from its source pipe. Its MIME type feeds the gzip eligibility check.',
      },
      {
        id: 'gzip',
        label: 'xps_gzip_t',
        sublabel: 'deflateInit2(level, 16+MAX_WBITS)',
        kind: 'gzip',
        x: 258,
        y: 326,
        pos3d: [-1.9, -1.35, 0.4],
        structName: 'struct xps_gzip_s',
        role: 'Created only when gzip_enable, Accept-Encoding: gzip, and MIME eligibility all hold. Receives file chunks on gzip->sink and emits compressed bytes from gzip->source.',
      },
      {
        id: 'sink',
        label: 'session->file_sink',
        sublabel: 'pipe → to_client_buff',
        kind: 'session',
        x: 466,
        y: 212,
        pos3d: [0.2, 0.05, 0],
        structName: 'xps_pipe_sink_t',
        role: 'The session response sink. When gzip is active it receives gzip->source; when bypassed it receives file->source directly.',
      },
      {
        id: 'headers',
        label: 'xps_http_res_t',
        sublabel: 'Content-Encoding / Content-Length',
        kind: 'server',
        x: 670,
        y: 100,
        pos3d: [2.4, 1.35, -0.3],
        role: 'Response headers: compressed responses add Content-Encoding: gzip and omit Content-Length; plain responses keep Content-Length and add no Content-Encoding.',
      },
      {
        id: 'out',
        label: 'to_client_buff',
        sublabel: 'wire bytes → send()',
        kind: 'buffer',
        x: 860,
        y: 212,
        pos3d: [3.8, 0.05, 0.1],
        role: 'Queues the serialized response: either the compressed stream or the original file bytes.',
      },
    ],
    edges: [
      { id: 'c-file', from: 'client', to: 'file', label: 'GET /large.txt · Accept-Encoding' },
      { id: 'file-gzip', from: 'file', to: 'gzip', label: 'file->source → gzip->sink' },
      { id: 'gzip-sink', from: 'gzip', to: 'sink', label: 'deflate() → gzip->source' },
      { id: 'file-sink', from: 'file', to: 'sink', label: 'bypass: file->source → file_sink', dashed: true },
      { id: 'sink-headers', from: 'sink', to: 'headers', label: 'headers + body' },
      { id: 'headers-out', from: 'headers', to: 'out', label: 'serialize' },
      { id: 'out-client', from: 'out', to: 'client', label: 'send()' },
    ],
    controls: [
      {
        id: 'gzip',
        label: 'gzip_enable',
        description: 'Route flag that arms the gzip stage. With it false, xps_gzip_t is never created.',
        options: [
          { value: 'enabled', label: 'true — enabled' },
          { value: 'disabled', label: 'false — disabled' },
        ],
        defaultValue: 'enabled',
      },
      {
        id: 'encoding',
        label: 'Client Accept-Encoding',
        description: 'What the client advertises. gzip or * triggers compression; identity or a missing header skips it.',
        options: [
          { value: 'gzip', label: 'gzip, deflate' },
          { value: 'identity', label: 'identity' },
          { value: 'absent', label: '(header omitted)' },
        ],
        defaultValue: 'gzip',
      },
      {
        id: 'file',
        label: 'Requested file',
        description:
          'The fixture file to request. text/plain and text/html are built-in eligible MIME types; text/x-c is eligible only via the route gzip_mime_types; image/png is never eligible.',
        options: [
          { value: 'large.txt', label: '/large.txt · 1.00 MB · text/plain' },
          { value: 'headers.h', label: '/headers.h · 18.0 KB · text/x-c (custom MIME)' },
          { value: 'photo.png', label: '/photo.png · 64.0 KB · image/png' },
          { value: 'index.html', label: '/index.html · 412 B · text/html' },
        ],
        defaultValue: 'large.txt',
      },
      {
        id: 'level',
        label: 'gzip_level',
        description: 'zlib compression level passed to xps_gzip_create(). Higher levels search harder for matches.',
        options: [
          { value: '1', label: '1 — fastest, largest' },
          { value: '6', label: '6 — zlib default' },
          { value: '9', label: '9 — slowest, smallest' },
        ],
        defaultValue: '6',
      },
    ],
    presets: [
      {
        id: 'compress-large',
        label: 'Compress 1 MB text',
        tone: 'good',
        outcome: 'Level 6: 1.00 MB → about 21.5 KB, Content-Encoding: gzip, no Content-Length',
        values: { gzip: 'enabled', encoding: 'gzip', file: 'large.txt', level: '6' },
      },
      {
        id: 'custom-mime',
        label: 'Custom MIME .h',
        tone: 'good',
        outcome: 'text/x-c passes only through gzip_mime_types → 18.0 KB → about 5.6 KB',
        values: { gzip: 'enabled', encoding: 'gzip', file: 'headers.h', level: '6' },
      },
      {
        id: 'png-not-eligible',
        label: 'PNG not compressible',
        tone: 'warn',
        outcome: 'image/png is not in the gzip MIME list → xps_gzip_t never created, 64.0 KB raw',
        values: { gzip: 'enabled', encoding: 'gzip', file: 'photo.png', level: '6' },
      },
      {
        id: 'no-accept',
        label: 'Client does not accept gzip',
        tone: 'warn',
        outcome: 'Accept-Encoding: identity → file streams raw with full Content-Length',
        values: { gzip: 'enabled', encoding: 'identity', file: 'large.txt', level: '6' },
      },
      {
        id: 'disabled',
        label: 'gzip_enable false',
        tone: 'danger',
        outcome: 'Route disables gzip → level 6 never applies, 1.00 MB goes out uncompressed',
        values: { gzip: 'disabled', encoding: 'gzip', file: 'large.txt', level: '6' },
      },
      {
        id: 'level-1',
        label: 'Level 1 — fastest',
        tone: 'default',
        outcome: 'Level 1: 1.00 MB → about 87 KB; compare with level 9 at about 14 KB',
        values: { gzip: 'enabled', encoding: 'gzip', file: 'large.txt', level: '1' },
      },
      {
        id: 'level-9',
        label: 'Level 9 — smallest',
        tone: 'default',
        outcome: 'Level 9: 1.00 MB → about 14 KB, slowest deflate() search',
        values: { gzip: 'enabled', encoding: 'gzip', file: 'large.txt', level: '9' },
      },
    ],
    configLab: true,
    legend: [
      { label: 'request / file source', tone: 'blue' },
      { label: 'gzip stage active', tone: 'green' },
      { label: 'bypass / not created', tone: 'amber' },
      { label: 'deflate stream', tone: 'violet' },
      { label: 'response headers', tone: 'blue' },
    ],
    snippet: {
      filename: 'src/compression/xps_gzip.c · src/core/xps_session.c',
      caption:
        'xps_gzip_create() wires a source/sink pipe around a z_stream; session_process_request() splices the stage in only when the three checks pass.',
      code: `// xps_gzip.c — xps_gzip_create(int level)
xps_gzip_t *gzip = calloc(1, sizeof(xps_gzip_t));
gzip->source = xps_pipe_source_create();
gzip->sink   = xps_pipe_sink_create();
gzip->level  = level;
deflateInit2(&gzip->stream, level, Z_DEFLATED,
             16 + MAX_WBITS,          // gzip header + trailer wrapper
             8, Z_DEFAULT_STRATEGY);

// xps_gzip.c — xps_gzip_process(): stream chunks, never buffer the whole file
do {
  strm.next_out  = transfer_buff;
  strm.avail_out = sizeof(transfer_buff);
  deflate(&strm, last_chunk ? Z_FINISH : Z_NO_FLUSH);
  xps_pipe_sink_write(gzip->sink_out, transfer_buff,
                      sizeof(transfer_buff) - strm.avail_out);
} while (strm.avail_in > 0);

// xps_session.c — session_process_request()
int compress = route->gzip_enable &&
               client_accepts_gzip(accept_encoding) &&
               xps_mime_gzip_ok(route, mime);   // defaults + gzip_mime_types
if (compress) {
  xps_gzip_t *gzip = xps_gzip_create(route->gzip_level);
  xps_pipe_connect(file->source, gzip->sink);        // file -> gzip
  xps_pipe_connect(gzip->source, session->file_sink); // gzip -> client
  xps_http_set_header(&res->headers, "Content-Encoding", "gzip");
  /* omit Content-Length: compressed size unknown until Z_FINISH */
} else {
  xps_pipe_connect(file->source, session->file_sink); // raw passthrough
  xps_http_set_header(&res->headers, "Content-Length", size_buf);
}`,
    },
  },
  {
    id: 20,
    phase: 3,
    phaseLabel: 'Phase 3 · Security & Scaling',
    title: 'Load Balancing',
    shortTitle: 'Load Balancing',
    subtitle: 'Distribute reverse-proxy requests with round_robin or ip_hash.',
    description:
      'Stage 20 spreads reverse-proxy traffic across three upstream servers (localhost:3000–3002) with load balancing in xps_config_lookup(). /api uses round_robin so each request advances _round_robin_counter % 3; /sticky uses ip_hash so each client IP stays pinned to one backend; everything else redirects 302 to https://expserver.github.io. Compare the two strategies, take Server C down to see 502 Bad Gateway, and test the same routes yourself in the Config Lab below.',
    bigIdea: 'One front door for many upstreams — round_robin balances evenly, ip_hash keeps clients sticky.',
    port: '8002 → 3000–3002',
    docUrl: 'https://expserver.github.io/roadmap/phase-3/stage-20.html',
    badge: 'LIVE CONTROLS',
    concepts: ['round_robin', 'ip_hash', 'inet_pton()', 'xps_config_lookup()'],
    learnItems: [
      'How counter++ % N rotates requests sequentially across :3000, :3001, :3002',
      'Why ip_hash keeps the same client IP pinned to the same upstream',
      'The failure impact when one backend goes offline without health checks',
    ],
    keyFiles: ['src/config/xps_config.h', 'src/config/xps_config.c'],
    nodes: [
      {
        id: 'clients',
        label: '6 Client Requests',
        sublabel: '127.0.0.1 / .2 / .3',
        kind: 'clients',
        x: 150,
        y: 220,
        pos3d: [-3.9, 0.1, 0],
        role: 'Burst of 6 requests arriving from 3 distinct client IPs.',
      },
      {
        id: 'lb',
        label: 'eXpServer Proxy',
        sublabel: 'xps_config_lookup()',
        kind: 'lb',
        x: 455,
        y: 220,
        pos3d: [-0.8, 0.1, 0],
        structName: 'xps_config_route_s',
        role: 'Selects upstream index via round_robin counter or inet_pton(client_ip) % N.',
      },
      {
        id: 's0',
        label: 'Upstream A',
        sublabel: 'localhost:3000',
        kind: 'server',
        x: 825,
        y: 100,
        pos3d: [3.4, 1.45, -0.5],
        role: 'Index 0 in config upstreams array.',
      },
      {
        id: 's1',
        label: 'Upstream B',
        sublabel: 'localhost:3001',
        kind: 'server',
        x: 825,
        y: 220,
        pos3d: [3.4, 0, 0.1],
        role: 'Index 1 in config upstreams array.',
      },
      {
        id: 's2',
        label: 'Upstream C',
        sublabel: 'localhost:3002',
        kind: 'server',
        x: 825,
        y: 340,
        pos3d: [3.4, -1.4, 0.6],
        role: 'Index 2 in config upstreams array. Toggle health to inspect failure impact.',
      },
    ],
    edges: [
      { id: 'c-lb', from: 'clients', to: 'lb', label: 'HTTP GET /' },
      { id: 'lb-s0', from: 'lb', to: 's0', label: 'idx 0' },
      { id: 'lb-s1', from: 'lb', to: 's1', label: 'idx 1' },
      { id: 'lb-s2', from: 'lb', to: 's2', label: 'idx 2' },
    ],
    controls: [
      {
        id: 'strategy',
        label: 'Load balancing strategy',
        description: 'Selection algorithm inside xps_config_lookup().',
        options: [
          { value: 'round_robin', label: 'round_robin' },
          { value: 'ip_hash', label: 'ip_hash' },
        ],
        defaultValue: 'round_robin',
      },
      {
        id: 'serverC',
        label: 'Upstream C (:3002)',
        description: 'Simulate backend crash and inspect failed requests.',
        options: [
          { value: 'healthy', label: 'Healthy' },
          { value: 'down', label: 'Down (crash)' },
        ],
        defaultValue: 'healthy',
      },
    ],
    configLab: true,
    presets: [
      {
        id: 'rr-ok',
        label: 'Round robin',
        tone: 'good',
        outcome: 'Even 2 / 2 / 2 split · 0% errors',
        values: { strategy: 'round_robin', serverC: 'healthy' },
      },
      {
        id: 'rr-down',
        label: 'Upstream C down',
        tone: 'danger',
        outcome: '33% requests hit dead :3002',
        values: { strategy: 'round_robin', serverC: 'down' },
      },
      {
        id: 'hash-sticky',
        label: 'IP Hash sticky',
        tone: 'default',
        outcome: 'Same IP always pins same server',
        values: { strategy: 'ip_hash', serverC: 'healthy' },
      },
    ],
    legend: [
      { label: 'incoming req', tone: 'blue' },
      { label: 'routed ok', tone: 'green' },
      { label: 'sticky / skew', tone: 'amber' },
      { label: 'upstream down', tone: 'red' },
    ],
    snippet: {
      filename: 'src/config/xps_config.c',
      caption: 'Exact selection logic from eXpServer Stage 20.',
      code: `if (strcmp(route->load_balancing, "ip_hash") == 0)
  idx = inet_pton_val(client_ip) % upstreams.length;
else // default: round_robin
  idx = route->_round_robin_counter++ % upstreams.length;`,
    },
  },
]

export const stages: StageMeta[] = validateStages(rawStages)

export const phase0Stages = stages.filter((s) => s.phase === 0)
export const phase1Stages = stages.filter((s) => s.phase === 1)
export const phase2Stages = stages.filter((s) => s.phase === 2)
export const phase3Stages = stages.filter((s) => s.phase === 3)
