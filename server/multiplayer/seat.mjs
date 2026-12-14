// A new connection's first moments: it says hello, the host learns who it is (the directory checks
// the session token), and it is given a place in the room. After that every message is the room's.
// A connection without a valid session sits in as a visitor under a friendly name: a name a player
// chose shows only with an account behind it, which reports and bans can reach.
// Shared by the local Node server and the Cloudflare room.
import { friendlyName } from '../leaderboard/names.mjs';
import { MP, decode } from '../../waterfront/multiplayer/protocol.mjs';

/**
 * conn: { send(text), close(code, reason) }. verify(token) -> { account, name, signedIn, pid } | { banned: true } | null (async).
 * Returns { message(text), closed() } for the host's socket events.
 */
export function seatConnection({ room, conn, verify, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let player = null, state = 'new', gone = false;
  const late = setTimer(() => { if (state !== 'seated') close(4002, 'no hello'); }, MP.helloMs);
  function close(code, reason) {
    if (gone) return;
    gone = true;
    clearTimer(late);
    try { conn.close(code, reason); } catch { /* gone already */ }
  }
  async function hello(m) {
    state = 'checking';
    if (m.v !== MP.version) { try { conn.send(JSON.stringify({ t: 'err', code: 'version', message: 'Reload the page to get the current game.' })); } catch { /* closing */ } close(4004, 'version'); return; }
    let who = null;
    try { who = typeof m.session === 'string' ? await verify(m.session) : null; } catch (error) { console.error('multiplayer: sign-in check failed: ' + String(error?.message ?? error)); }
    if (gone) return;
    // (an account the owner closed for abuse is told so, and not seated)
    if (who?.banned) { try { conn.send(JSON.stringify({ t: 'err', code: 'banned', message: 'This account can no longer play online.' })); } catch { /* closing */ } close(4005, 'banned'); return; }
    // (no session: a visitor, always under a friendly name, whatever name the hello asks for)
    const name = who?.name ?? friendlyName();
    player = room.join(conn, { name, account: who?.account ?? null, pid: who?.pid ?? null, signedIn: who?.signedIn ?? false, car: m.car, tab: typeof m.tab === 'string' ? m.tab.slice(0, 24) : null });
    clearTimer(late);
    if (!player) { gone = true; return; }
    state = 'seated';
  }
  return {
    message(text) {
      if (gone) return;
      if (state === 'seated') { room.message(player, text); return; }
      if (state === 'checking') return; // (nothing is expected before the welcome)
      const m = decode(text);
      if (!m || m.t !== 'hello') { close(4007, 'hello first'); return; }
      void hello(m);
    },
    closed() {
      gone = true;
      clearTimer(late);
      if (player) room.leave(player);
    },
    get player() { return player; },
  };
}
