// Live multiplayer: the connection to one room. It says hello, keeps the room's clock (for the
// race's green light), pings so the room knows the page is alive, and comes back by itself after a
// dropped connection. No DOM: the WebSocket, the clock and the timers are handed in, so node tests run it.
import { MP, decode, encode } from './protocol.mjs';

/** Close codes after which coming back is pointless: full, old game version, account closed (banned), sent too much, sent nonsense. */
const FINAL = new Set([4003, 4004, 4005, 4007, 4008]);
const RETRY_MS = [500, 1000, 2000, 4000, 8000];
/**
 * So many messages may go out while nothing comes back. On a line that is dead for some seconds they pile up and reach the room at
 * once, and the room throws out who sends more than MP.burst at once, for good. (It answers a ping every 4 s: 60 places of a car.)
 */
const MOST_UNANSWERED = MP.burst - 10;

/**
 * url: wss://host/mp/room/CODE. hello(): the hello message's fields ({ session, name, car, tab }).
 * on: { welcome(m), message(m), status(status, detail) } with status 'connecting' | 'open' | 'closed' (detail:
 * { code, final, error }). Returns { send(message), close(), serverNow(), status, rtt }.
 */
export function createLink({ url, hello, on, WebSocketImpl = globalThis.WebSocket, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout, setRepeat = setInterval, clearRepeat = clearInterval }) {
  let ws = null, status = 'closed', closed = false, tries = 0, retry = null, pinger = null;
  // The room's clock: its `now` when a ping came back, less half the round trip; the quickest of the last few round trips is kept.
  let clock = null; // { offset, rtt }
  const samples = [];
  let lastError = null, unanswered = 0;

  function setStatus(next, detail = null) { status = next; on.status?.(next, detail); }
  function open() {
    if (closed) return;
    setStatus('connecting');
    let socket;
    try { socket = new WebSocketImpl(url); } catch (error) { again(1006, String(error?.message ?? error)); return; }
    ws = socket;
    socket.onopen = () => { if (ws === socket) socket.send(encode({ t: 'hello', v: MP.version, ...hello() })); };
    socket.onmessage = (event) => {
      if (ws !== socket) return;
      unanswered = 0;
      const m = decode(typeof event.data === 'string' ? event.data : '', MP.receiveBytes);
      if (!m) return;
      if (m.t === 'pong') {
        const t = now(), rtt = t - m.c;
        if (rtt >= 0 && rtt < 5000 && Number.isFinite(m.now)) {
          samples.push({ rtt, offset: m.now - (m.c + rtt / 2) });
          if (samples.length > 8) samples.shift();
          clock = samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
        }
        return;
      }
      if (m.t === 'err') { lastError = m; on.message?.(m); return; }
      if (m.t === 'welcome') {
        tries = 0;
        // (until the first ping is back, the welcome's own clock: right to within the trip here)
        if (!clock && Number.isFinite(m.now)) clock = { rtt: Infinity, offset: m.now - now() };
        setStatus('open');
        ping();
        clearRepeat(pinger);
        pinger = setRepeat(ping, MP.pingMs);
        on.welcome?.(m);
        return;
      }
      on.message?.(m);
    };
    socket.onclose = (event) => { if (ws === socket) again(event?.code ?? 1006, event?.reason ?? ''); };
    socket.onerror = () => { /* a close follows */ };
  }
  function ping() { if (ws && status === 'open') { try { ws.send(encode({ t: 'ping', c: now() })); } catch { /* closing */ } } }
  function again(code, reason) {
    ws = null;
    clearRepeat(pinger); pinger = null;
    const final = closed || FINAL.has(code);
    setStatus('closed', { code, reason, final, error: lastError });
    lastError = null;
    if (final) { closed = true; return; }
    retry = setTimer(open, RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]);
  }

  open();
  return {
    get status() { return status; },
    get rtt() { return clock && Number.isFinite(clock.rtt) ? clock.rtt : null; },
    /** The room's clock now (ms), or this browser's until the room has been heard from. */
    serverNow: () => now() + (clock?.offset ?? 0),
    /** True when sent. (The car's place waits while the line is dead: the next one says where it is then.) */
    send(message) {
      if (!ws || status !== 'open' || (message.t === 'p' && unanswered >= MOST_UNANSWERED)) return false;
      try { ws.send(encode(message)); unanswered++; return true; } catch { return false; }
    },
    close() {
      closed = true;
      clearTimer(retry); clearRepeat(pinger);
      const socket = ws;
      ws = null;
      try { socket?.close(1000, 'bye'); } catch { /* gone already */ }
      if (status !== 'closed') setStatus('closed', { code: 1000, reason: 'bye', final: true, error: null });
    },
  };
}
