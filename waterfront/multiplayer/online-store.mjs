// Who else is online, for the maps (the L map and the minimap) to draw. Filled by online.mjs when the
// page has multiplayer; empty otherwise, so the maps can always ask. No DOM, no network. A driver the
// player hid (online-safety/hidden.mjs) is drawn without a name.
import { ONLINE } from './protocol.mjs';
import { isHidden } from '../online-safety/hidden.mjs';

const drivers = new Map();
let total = 0;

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
}

/** Nobody is shown (the connection closed). */
export function clearOnline() { drivers.clear(); total = 0; }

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

/** How many people have the game open, this player included (0 when not connected). */
export const onlineCount = () => total;

/** The colour a driver is drawn in on the maps. */
export const ONLINE_INK = '#58c7ff';
