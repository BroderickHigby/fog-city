// The multiplayer room server on this machine: `node server/multiplayer/main.mjs` (or `pnpm rooms`).
// 127.0.0.1:8790, everything in memory. The hosted one is cloudflare/worker.mjs; both run the same
// rooms (room.mjs), directory (directory.mjs) and HTTP routes (app.mjs).
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { createApp, originAllowed } from './app.mjs';
import { createDirectory, memoryKv } from './directory.mjs';
import { createRoom } from './room.mjs';
import { onlineMessage } from './online.mjs';
import { seatConnection } from './seat.mjs';
import { CODE_RULE, MP } from '../../waterfront/multiplayer/protocol.mjs';

export const TICK_MS = 250;

export function startServer({ port = Number(process.env.MP_PORT ?? 8790), host = '127.0.0.1', origins = (process.env.MP_ORIGINS ?? '').split(',').filter(Boolean),
  googleClientId = process.env.GOOGLE_CLIENT_ID ?? '', googleKeys = undefined, now = Date.now, adminToken = process.env.MP_ADMIN_TOKEN ?? '' } = {}) {
  const directory = createDirectory({ kv: memoryKv(), now, googleClientId, ...(googleKeys ? { googleKeys } : {}) });
  const app = createApp({ directory, origins, clientIp: (request) => request.headers.get('x-test-ip') ?? 'local', adminToken });
  const rooms = new Map();
  function roomOf(code) {
    let room = rooms.get(code);
    if (!room) {
      room = createRoom({ code, now, onChange: (count) => { directory.report(code, count); if (process.env.MP_LOG) console.log(new Date().toISOString().slice(11, 19), code, count + ' in the room'); }, onResult: (result) => { directory.record(result).catch(console.error); },
        onReport: (report) => directory.flag(report) });
      // (sockets: connections open to this room, seated or still saying hello; the room is kept while there are any)
      room.sockets = 0;
      rooms.set(code, room);
    }
    return room;
  }
  let ticks = 0;
  const timer = setInterval(() => {
    ticks++;
    for (const [code, room] of rooms) {
      room.tick();
      if (!room.count && !room.sockets) rooms.delete(code);
      else if (ticks % 80 === 0) directory.report(code, room.count);
    }
  }, TICK_MS);
  timer.unref();

  const server = http.createServer(async (req, res) => {
    const url = 'http://' + (req.headers.host ?? 'localhost') + req.url;
    const chunks = [];
    let size = 0;
    for await (const chunk of req) { size += chunk.length; if (size > 16 * 1024) { res.writeHead(413).end(); return; } chunks.push(chunk); }
    const request = new Request(url, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
    const response = await app.handle(request) ?? new Response('Not found', { status: 404 });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(response.body ? Buffer.from(await response.arrayBuffer()) : undefined);
  });
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MP.maxBytes });
  // who is online (online.mjs): every open game, one socket each
  const online = new Map();
  let onlineIds = 0;
  function onlineSocket(ws) {
    const key = {};
    ws.on('message', async (data, binary) => {
      if (binary) { ws.close(4007, 'text only'); return; }
      try {
        const reply = await onlineMessage({ text: data.toString(), me: online.get(key) ?? null, save: (e) => online.set(key, e), entries: () => [...online.values()],
          verify: (token) => directory.verify(token), newId: () => ++onlineIds, now });
        if (reply) ws.send(reply);
      } catch (error) { ws.close(error.code ?? 4007, error.reason ?? 'bad message'); }
    });
    const gone = () => online.delete(key);
    ws.on('close', gone);
    ws.on('error', gone);
  }
  server.on('upgrade', (req, socket, head) => {
    if (new URL(req.url, 'http://x').pathname === '/mp/online') {
      const origin = req.headers.origin;
      if (origin && !originAllowed(origin, origins)) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return; }
      sockets.handleUpgrade(req, socket, head, onlineSocket);
      return;
    }
    const code = /^\/mp\/room\/([A-Z0-9]+)$/.exec(new URL(req.url, 'http://x').pathname)?.[1];
    const origin = req.headers.origin;
    // (a page on another site cannot open a room socket; a program with no Origin, such as a test, can)
    if (!code || !CODE_RULE.test(code) || (origin && !originAllowed(origin, origins))) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return; }
    sockets.handleUpgrade(req, socket, head, (ws) => {
      const room = roomOf(code);
      room.sockets++;
      let open = true;
      const gone = () => { if (open) { open = false; room.sockets--; } seat.closed(); };
      const seat = seatConnection({ room, conn: { send: (text) => ws.send(text), close: (c, reason) => ws.close(c, reason) }, verify: (token) => directory.verify(token) });
      ws.on('message', (data, binary) => { if (binary) ws.close(4007, 'text only'); else seat.message(data.toString()); });
      ws.on('close', gone);
      ws.on('error', gone);
    });
  });
  return new Promise((resolve) => server.listen(port, host, () => resolve({
    server, directory, rooms, online, url: `http://${host}:${server.address().port}`, ws: `ws://${host}:${server.address().port}`,
    async close() { clearInterval(timer); for (const ws of sockets.clients) ws.terminate(); server.closeAllConnections?.(); await new Promise((r) => server.close(r)); },
  })));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const running = await startServer();
  console.log(`Fog City multiplayer rooms on ${running.url}`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => running.close().then(() => process.exit(0)));
}
