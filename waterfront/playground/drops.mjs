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

/** Every order of `list` (a delivery has five doors: 120 orders). */
function orders(list) {
  if (list.length <= 1) return [list.slice()];
  const out = [];
  list.forEach((p, i) => { for (const rest of orders([...list.slice(0, i), ...list.slice(i + 1)])) out.push([p, ...rest]); });
  return out;
}

/**
 * The drops of a delivery: `count` doors at least `apart` m from each other, each on a street of its own, in the order that
 * makes the shortest drive from the start. `ok(x, z)` (optional) rejects a door (water, a building). `dist(a, b)` (optional):
 * the metres to drive from a to b ({ x, z }); left out, the straight line.
 *
 * (owner, 2026-12-29: "the farmer's market run doesn't really make sense". Nearest-next sent the Ferry Building's run up The
 * Embarcadero, back past the start, then downtown; three of its five doors were "The Embarcadero".)
 */
export function pickDrops(roads, id, start, { count = DROPS.count, apart = DROPS.apart, ok = null, dist = null } = {}) {
  const pts = streetPoints(roads, start).map((p) => ({ ...p, h: hash(id + '|' + p.key) })).sort((a, b) => a.h - b.h);
  const chosen = [];
  for (const p of pts) {
    if (chosen.length >= count) break;
    if (chosen.some((q) => q.street === p.street)) continue;
    if (ok && !ok(p.x, p.z)) continue;
    if (chosen.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < apart)) continue;
    chosen.push(p);
  }
  return shortestOrder(start, chosen.map((p) => ({ x: p.x, z: p.z, street: p.street })), dist);
}

/** `drops` in the order that makes the shortest drive from `start` through all of them. */
export function shortestOrder(start, drops, dist = null) {
  const far = dist ?? ((a, b) => Math.hypot(a.x - b.x, a.z - b.z));
  const all = [start, ...drops], memo = new Map();
  const leg = (i, j) => { const k = i * 64 + j; if (!memo.has(k)) memo.set(k, far(all[i], all[j])); return memo.get(k); };
  let best = null, bestLen = Infinity;
  for (const order of orders(drops.map((_, i) => i + 1))) {
    let len = 0, at = 0;
    for (const j of order) { len += leg(at, j); at = j; if (len >= bestLen) break; }
    if (len < bestLen) { bestLen = len; best = order; }
  }
  return (best ?? []).map((j) => all[j]);
}
