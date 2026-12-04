// Live multiplayer: whether this page has it, and where its room server is. main.js calls
// startMultiplayer(); the rest of the multiplayer code is loaded only when the page has it, so a
// page without it (fogcity.fun today) downloads and runs none of it.
import { cleanRoomCode } from './protocol.mjs';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
export const DEFAULT_ROOMS_URL = 'http://127.0.0.1:8790';

/**
 * - A hosted page: on when the page names its room server in <meta name="fog-city-multiplayer"
 *   content="https://..."> (or content="same-origin" when the page's own host serves /mp/).
 * - A page on this machine (development, tests): only with ?mp=1, and only a local server
 *   (?mpUrl=http://127.0.0.1:<port>, loopback only), so a test never joins a hosted room.
 * - ?mp=0 turns it off anywhere. ?room=CODE joins that room once the player is driving.
 * Returns { on, base (https://host, no slash at the end), room (a code or null), local (a page on this machine) }.
 */
export function multiplayerSetup(search = '', meta = null, location = { hostname: '', origin: '' }) {
  const params = new URLSearchParams(search);
  const want = params.get('mp');
  const room = cleanRoomCode(params.get('room'));
  const off = { on: false, base: null, room: null };
  if (want === '0') return off;
  const clean = (raw, local) => {
    try {
      const u = new URL(raw);
      const loop = LOOPBACK.has(u.hostname);
      if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loop)) return null;
      return local && !loop ? null : u.origin;
    } catch { return null; }
  };
  if (LOOPBACK.has(location.hostname) || !location.hostname) {
    if (want !== '1') return off;
    return { on: true, base: clean(params.get('mpUrl') ?? '', true) ?? DEFAULT_ROOMS_URL, room, local: true };
  }
  const named = String(meta ?? '').trim();
  const base = named === 'same-origin' ? clean(location.origin, false) : clean(named, false);
  return base ? { on: true, base, room, local: false } : off;
}

/** main.js: starts multiplayer when the page has it. Resolves to its hooks, or null. */
export async function startMultiplayer(options) {
  const doc = globalThis.document, loc = globalThis.location;
  const setup = multiplayerSetup(loc?.search ?? '', doc?.querySelector('meta[name="fog-city-multiplayer"]')?.getAttribute('content') ?? null, loc ?? undefined);
  if (!setup.on) return null;
  const { attachMultiplayer } = await import('./index.js');
  return attachMultiplayer({ ...options, setup });
}
