// Delivery drops: five doors on the streets round a delivery's start, the same every time for the same
// challenge (a hash of its id orders the candidates). Pure: reads the road graph only.
// (the counts live here, not in the delivery kind: this file is a leaf, so the kind can import it)
export const DROPS = Object.freeze({ count: 5, ring: Object.freeze([110, 520]), apart: 110 });

const SKIP = new Set(['stairs', 'path', 'freeway', 'ramp']);

export function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Candidate doors: the middle of each named street segment of 30 m or more, with its street name. */
export function streetPoints(roads, near, ring = DROPS.ring) {
  const out = [];
  for (const e of roads.edges) {
    if (!e.name || SKIP.has(e.kind) || !e.points) continue;
    for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], L = Math.hypot(bx - ax, bz - az);
      if (L < 30) continue;
      const x = (ax + bx) / 2, z = (az + bz) / 2, d = Math.hypot(x - near.x, z - near.z);
      if (d >= ring[0] && d <= ring[1]) out.push({ x, z, street: e.name, key: e.id + ':' + i });
    }
  }
  return out;
}

/**
 * The drops of a delivery: `count` doors at least `apart` m from each other, in the order a driver takes
 * them (nearest next from the start). `ok(x, z)` (optional) rejects a door (water, a building).
 */
export function pickDrops(roads, id, start, { count = DROPS.count, apart = DROPS.apart, ok = null } = {}) {
  const pts = streetPoints(roads, start).map((p) => ({ ...p, h: hash(id + '|' + p.key) })).sort((a, b) => a.h - b.h);
  const chosen = [];
  for (const p of pts) {
    if (chosen.length >= count) break;
    if (ok && !ok(p.x, p.z)) continue;
    if (chosen.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < apart)) continue;
    chosen.push(p);
  }
  const ordered = [];
  let at = start;
  while (chosen.length) {
    let k = 0;
    for (let i = 1; i < chosen.length; i++) if (Math.hypot(chosen[i].x - at.x, chosen[i].z - at.z) < Math.hypot(chosen[k].x - at.x, chosen[k].z - at.z)) k = i;
    at = chosen.splice(k, 1)[0];
    ordered.push({ x: at.x, z: at.z, street: at.street });
  }
  return ordered;
}
