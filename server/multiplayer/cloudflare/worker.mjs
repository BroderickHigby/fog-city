// Fog City multiplayer on Cloudflare: one Worker, two kinds of Durable Object.
//   - Room: one per room code. It holds the room's sockets and runs room.mjs in memory (a room
//     lives as long as someone is in it).
//   - Directory: one for the whole server. Accounts, sessions, results and the open-room list
//     (directory.mjs), kept in the object's own storage.
// The Worker itself only routes: /mp/room/<CODE> to that room, the rest of /mp/ to the directory,
// and anything else to the static game files when this Worker carries them (the dev site does).
//
// Bindings and variables (wrangler.jsonc): ROOMS, DIRECTORY (Durable Objects), ASSETS (optional static
// files), ALLOWED_ORIGINS (comma-separated game page origins; this Worker's own origin always may),
// GOOGLE_CLIENT_ID (optional: turns "Sign in with Google" on), ADMIN_TOKEN (optional secret, set with
// `wrangler secret put ADMIN_TOKEN`: turns on the owner's review routes /mp/admin/, app.mjs).
import { DurableObject } from 'cloudflare:workers';
import { createApp, originAllowed } from '../app.mjs';
import { createDirectory } from '../directory.mjs';
import { onlineMessage } from '../online.mjs';
import { createRoom } from '../room.mjs';
import { seatConnection } from '../seat.mjs';
import { CODE_RULE } from '../../../waterfront/multiplayer/protocol.mjs';

const TICK_MS = 250;
const origins = (env) => String(env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const directoryOf = (env) => env.DIRECTORY.get(env.DIRECTORY.idFromName('main'));

export class Directory extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const kv = { get: (k) => ctx.storage.get(k), put: (k, v) => ctx.storage.put(k, v), delete: (k) => ctx.storage.delete(k) };
    this.directory = createDirectory({ kv, googleClientId: String(env.GOOGLE_CLIENT_ID ?? '') });
    this.app = createApp({ directory: this.directory, origins: origins(env), clientIp: (request) => request.headers.get('cf-connecting-ip') ?? 'unknown', adminToken: String(env.ADMIN_TOKEN ?? '') });
  }
  // (called by the rooms, object to object)
  verify(token) { return this.directory.verify(token); }
  report(code, count) { this.directory.report(code, count); }
  record(result) { return this.directory.record(result); }
  flag(report) { return this.directory.flag(report); }
  async fetch(request) {
    return await this.app.handle(request) ?? new Response('Not found', { status: 404 });
  }
}

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;
    this.timer = null;
    this.ticks = 0;
    // (connections open to this room, seated or still saying hello: the room is kept while there are any)
    this.sockets = 0;
  }
  start(code) {
    if (this.room) return;
    const directory = directoryOf(this.env);
    this.room = createRoom({ code,
      onChange: (count) => { this.ctx.waitUntil(directory.report(code, count).catch(() => {})); },
      onResult: (result) => { this.ctx.waitUntil(directory.record(result).catch((error) => console.error('multiplayer: result not kept: ' + String(error?.message ?? error)))); },
      onReport: (report) => { const kept = directory.flag(report); this.ctx.waitUntil(kept.catch(() => {})); return kept; } });
    this.timer = setInterval(() => {
      this.room.tick();
      // (an open room says it is still here, so the directory keeps sending drivers to it)
      if (++this.ticks % 80 === 0 && this.room.count) this.ctx.waitUntil(directory.report(code, this.room.count).catch(() => {}));
      if (!this.room.count && !this.sockets) { clearInterval(this.timer); this.timer = null; this.room = null; }
    }, TICK_MS);
  }
  async fetch(request) {
    const code = /^\/mp\/room\/([A-Z0-9]+)$/.exec(new URL(request.url).pathname)?.[1];
    if (!code || request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    this.start(code);
    const pair = new WebSocketPair(), server = pair[1];
    server.accept();
    const directory = directoryOf(this.env);
    this.sockets++;
    let open = true;
    const gone = () => { if (open) { open = false; this.sockets--; } seat.closed(); };
    const seat = seatConnection({ room: this.room, conn: { send: (text) => server.send(text), close: (c, reason) => server.close(c, reason) }, verify: (token) => directory.verify(token) });
    server.addEventListener('message', (event) => { if (typeof event.data === 'string') seat.message(event.data); else server.close(4007, 'text only'); });
    server.addEventListener('close', gone);
    server.addEventListener('error', gone);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
}

// Who is online (../online.mjs): one object for every open game. The sockets hibernate between messages
// (the WebSocket Hibernation API), so the object is billed only while it answers; each socket's entry
// lives in its attachment, which survives hibernation.
export class Online extends DurableObject {
  async fetch(request) {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  async webSocketMessage(ws, text) {
    if (typeof text !== 'string') { ws.close(4007, 'text only'); return; }
    try {
      const reply = await onlineMessage({ text, me: ws.deserializeAttachment() ?? null, save: (e) => ws.serializeAttachment(e),
        entries: () => this.ctx.getWebSockets().map((s) => s.deserializeAttachment()).filter(Boolean),
        verify: (token) => directoryOf(this.env).verify(token),
        newId: () => crypto.getRandomValues(new Uint32Array(1))[0], now: Date.now });
      if (reply) ws.send(reply);
    } catch (error) { ws.close(error.code ?? 4007, error.reason ?? 'bad message'); }
  }
  webSocketClose(ws, code) { try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch { /* closed */ } }
  webSocketError() { /* the socket is gone; its entry goes with it */ }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/mp/online') {
      const origin = request.headers.get('origin');
      if (origin && origin !== url.origin && !originAllowed(origin, origins(env))) return new Response('Forbidden', { status: 403 });
      return env.ONLINE.get(env.ONLINE.idFromName('everyone')).fetch(request);
    }
    if (url.pathname.startsWith('/mp/room/')) {
      const code = url.pathname.slice('/mp/room/'.length);
      const origin = request.headers.get('origin');
      // (a page on another site cannot open a room socket; a program with no Origin, such as the smoke test, can)
      if (!CODE_RULE.test(code) || (origin && origin !== url.origin && !originAllowed(origin, origins(env)))) return new Response('Forbidden', { status: 403 });
      return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
    }
    if (url.pathname.startsWith('/mp/')) return directoryOf(env).fetch(request);
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
  },
};
