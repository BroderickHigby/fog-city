// Who is online: one socket per player with the game open (waterfront/multiplayer/online.mjs), saying
// where they are every few seconds; the answer to each is everyone else's place. Shared by the local
// Node server and the Cloudflare Online object. The messages and the rules are in protocol.mjs (ONLINE).
import { friendlyName } from '../leaderboard/names.mjs';
import { MP, cleanAt, decode, onlineList } from '../../waterfront/multiplayer/protocol.mjs';

/**
 * One connection. me: the stored entry ({ id, name, x, z, h, at } or null before hello); save(entry) keeps it
 * with the socket; entries() -> every connection's entry; verify(token) -> { name, pid } | { banned } | null (async).
 * Returns the text to send back, or null; throws { code, reason } when the socket should close.
 */
export async function onlineMessage({ text, me, save, entries, verify, newId, now }) {
  const m = decode(text);
  if (!m) throw { code: 4007, reason: 'bad message' };
  if (!me) {
    if (m.t !== 'hello') throw { code: 4007, reason: 'hello first' };
    if (m.v !== MP.version) throw { code: 4004, reason: 'version' };
    let who = null;
    try { who = typeof m.session === 'string' ? await verify(m.session) : null; } catch { /* a guest without a name of its own */ }
    if (who?.banned) throw { code: 4005, reason: 'banned' };
    save({ id: newId(), name: who?.name ?? friendlyName(), ...(who?.pid ? { pid: who.pid } : {}), x: null, z: null, h: 0, at: now() });
    return null;
  }
  if (m.t !== 'at') return null;
  // (faster than once a second is ignored: the game sends every few seconds)
  if (me.x !== null && now() - me.at < 1000) return null;
  const at = cleanAt(m);
  if (!at) return null;
  const entry = { ...me, ...at, at: now() };
  save(entry);
  return JSON.stringify(onlineList(entry.id, entries().map((e) => (e.id === entry.id ? entry : e)), now()));
}
