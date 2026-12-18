// Keep-out zones for kerb-parked cars (street-life/index.js keepOut): circles [{ x, z, r }] no parked car is
// drawn or met inside. A trailer shot hands a few; a race course hands several hundred (race-traffic.mjs
// courseKeepOut), and every kerb car of every cell is asked, so past a few zones they are looked up by cell
// instead of scanned. Pure: no three.js, no DOM.

/** Is point c ({ x, z }) strictly inside circle k ({ x, z, r })? */
export const inZone = (c, k) => Math.abs(c.x - k.x) < k.r && Math.abs(c.z - k.z) < k.r && Math.hypot(c.x - k.x, c.z - k.z) < k.r;

export const KEEP_OUT = Object.freeze({ cell: 32, scanUpTo: 24 });

/**
 * A lookup over the zones: `(point) => boolean`, true inside any zone. The zones are copied; `size` is their
 * count. With more than `scanUpTo` zones each is filed under every `cell` m square its bounding box touches,
 * and a point asks only its own square: the same answer as the scan, for any zones and any point.
 */
export function keepOutLookup(zones = [], { cell = KEEP_OUT.cell, scanUpTo = KEEP_OUT.scanUpTo } = {}) {
  const list = zones.filter((k) => Number.isFinite(k?.x) && Number.isFinite(k?.z) && k.r > 0).map(({ x, z, r }) => ({ x, z, r }));
  let inside;
  if (list.length === 0) inside = () => false;
  else if (list.length <= scanUpTo) inside = (c) => list.some((k) => inZone(c, k));
  else {
    const cells = new Map();
    for (const k of list) {
      for (let i = Math.floor((k.x - k.r) / cell); i <= Math.floor((k.x + k.r) / cell); i++) {
        for (let j = Math.floor((k.z - k.r) / cell); j <= Math.floor((k.z + k.r) / cell); j++) {
          const key = i + ',' + j, at = cells.get(key);
          if (at) at.push(k); else cells.set(key, [k]);
        }
      }
    }
    inside = (c) => cells.get(Math.floor(c.x / cell) + ',' + Math.floor(c.z / cell))?.some((k) => inZone(c, k)) ?? false;
  }
  return Object.assign(inside, { size: list.length });
}
