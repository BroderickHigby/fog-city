// Who else is online, for the maps (the L map and the minimap) to draw and for the Multiplayer panel's
// "Drivers online" list (Hide and Report for drivers outside the player's room). Filled by online.mjs when
// the page has multiplayer; empty otherwise, so the maps can always ask. No DOM, no network. A driver the
// player hid (online-safety/hidden.mjs) is drawn without a name.
import { ONLINE } from './protocol.mjs';
import { isHidden } from '../online-safety/hidden.mjs';

const drivers = new Map();
let total = 0;
const listeners = new Set();
let heard = ''; // (who was online at the last change: places alone change nothing for the panel)

function told() {
  const now = [...drivers.values()].map((d) => d.id + '\u0000' + d.pid + '\u0000' + d.name).join('\u0001');
  if (now === heard) return;
  heard = now;
  for (const fn of listeners) { try { fn(); } catch (error) { console.warn('online drivers:', error); } }
}

/** online.mjs: an answer from the server ({ list: [[id, name, x, z, h, pid?]], count }) arrived at `t` (ms, the page's clock). */
export function setOnline(answer, t) {
  const seen = new Set();
  for (const [id, name, x, z, h, pid = null] of answer.list ?? []) {
    seen.add(id);
    const d = drivers.get(id);
    if (d) {
      // (from where it is drawn now towards the new place, over one interval)
      const p = placeOf(d, t);
      Object.assign(d, { name, pid, fx: p.x, fz: p.z, fh: p.h, x, z, h, t });
    } else drivers.set(id, { id, name, pid, fx: x, fz: z, fh: h, x, z, h, t });
  }
  for (const id of drivers.keys()) if (!seen.has(id)) drivers.delete(id);
  total = Number.isFinite(answer.count) ? answer.count : drivers.size + 1;
  told();
}

/** Nobody is shown (the connection closed). */
export function clearOnline() { drivers.clear(); total = 0; told(); }

function placeOf(d, t) {
  const k = Math.min(1, Math.max(0, (t - d.t) / ONLINE.everyMs));
  let dh = d.h - d.fh;
  dh -= Math.round(dh / (Math.PI * 2)) * Math.PI * 2;
  return { x: d.fx + (d.x - d.fx) * k, z: d.fz + (d.z - d.fz) * k, h: d.fh + dh * k };
}

/** The other drivers online, where to draw them at `t` (ms, the page's clock): [{ id, name ('' for a hidden driver), x, z, heading }]. */
export function onlineDrivers(t = globalThis.performance?.now() ?? 0) {
  return [...drivers.values()].map((d) => { const p = placeOf(d, t); return { id: d.id, name: isHidden(d) ? '' : d.name, x: p.x, z: p.z, heading: p.h }; });
}

/**
 * The other drivers online for the Multiplayer panel, with their own names (the panel shows a hidden one as
 * HIDDEN_NAME and offers Show): [{ id, name, pid (null for a visitor with no account) }].
 */
export const driversOnline = () => [...drivers.values()].map(({ id, name, pid }) => ({ id, name, pid }));
/** Call `fn` when someone comes online, goes, or takes a new name (not when they only move). Returns the function that stops it. */
export function onOnlineChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/** How many people have the game open, this player included (0 when not connected). */
export const onlineCount = () => total;

/** Does a race with the other drivers of the room have this player's car, from its grid to its line? (index.js; false on a page without a room.) */
export const onlineRace = () => Boolean(globalThis.__fogMultiplayer?.racing?.());

/** The colour a driver is drawn in on the maps. */
export const ONLINE_INK = '#58c7ff';

/**
 * Where the small map draws a driver dx, dz metres away (east, south) when it reaches `lim` metres: inside, where they
 * are; beyond, held at the edge on the line to them. { x, z, d (m), held, bearing (compass radians, the way to them) }.
 */
export function edgeHold(dx, dz, lim) {
  const d = Math.hypot(dx, dz), held = d > lim, k = held ? lim / d : 1;
  return { x: dx * k, z: dz * k, d, held, bearing: Math.atan2(dx, -dz) };
}
/** "80 m", "1.4 km": how far a driver held at the small map's edge is. */
export const farLabel = (m) => (m < 950 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(m < 9500 ? 1 : 0) + ' km');
