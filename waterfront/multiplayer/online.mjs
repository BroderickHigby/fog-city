// Who is online: one socket to the server's /mp/online (server/multiplayer/online.mjs). Every few seconds
// this page says where the player is; the answer, everyone else's places, goes to online-store.mjs for the
// maps. A hidden tab says nothing (and drops off the others' maps); a lost connection tries again, slower each time,
// but not after the server closed a banned account or an old game version.
import { ONLINE, MP } from './protocol.mjs';
import { clearOnline, setOnline } from './online-store.mjs';

/**
 * base: the server (https://host). session(): the account token or null. where(): { x, z, heading } or null.
 * WebSocket, clock, timers and the document can be handed in for tests.
 */
export function startOnline({ base, session, where, WebSocketImpl = globalThis.WebSocket, now = () => globalThis.performance?.now() ?? Date.now(),
  setTimer = setTimeout, clearTimer = clearTimeout, doc = globalThis.document ?? null }) {
  let ws = null, timer = null, retry = null, tries = 0, stopped = false, open = false;
  const url = base.replace(/^http/, 'ws') + '/mp/online';
  function send() {
    timer = setTimer(send, ONLINE.everyMs);
    if (!open || ws.readyState > 1 || doc?.hidden) return; // (closing, after renew(): the browser would log an error)
    const p = where();
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return;
    try { ws.send(JSON.stringify({ t: 'at', x: p.x, z: p.z, h: p.heading ?? 0 })); } catch { /* closing */ }
  }
  function connect() {
    retry = null;
    if (stopped) return;
    try { ws = new WebSocketImpl(url); } catch { again(); return; }
    ws.addEventListener('open', () => {
      open = true; tries = 0;
      ws.send(JSON.stringify({ t: 'hello', v: MP.version, session: session() ?? undefined }));
      clearTimer(timer); timer = setTimer(send, 400);
    });
    ws.addEventListener('message', (event) => {
      let m = null;
      try { m = JSON.parse(event.data); } catch { return; }
      if (m?.t === 'online') setOnline(m, now());
    });
    // (4005: the account was closed for abuse; 4004: this game is too old. Coming back is pointless, as in link.mjs)
    ws.addEventListener('close', (event) => { open = false; clearTimer(timer); timer = null; clearOnline(); if (event?.code === 4004 || event?.code === 4005) stopped = true; else again(); });
    ws.addEventListener('error', () => { /* close follows */ });
  }
  function again() {
    if (stopped || retry) return;
    tries++;
    retry = setTimer(connect, Math.min(120_000, 2_000 * 2 ** Math.min(tries, 6)));
  }
  connect();
  return {
    stop() { stopped = true; clearTimer(timer); clearTimer(retry); try { ws?.close(1000, 'bye'); } catch { /* closed */ } clearOnline(); },
    /** A new account (sign-in, rename): say hello again under it. */
    renew() { if (!stopped) { try { ws?.close(1000, 'renew'); } catch { /* closed */ } } },
    get open() { return open; },
  };
}
