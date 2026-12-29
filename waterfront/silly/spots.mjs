// Where the silly things of the city stand. Pure: no three.js, no clock, no Math.random.
//
// Every street has room for one about every `EVERY` metres. Which stretch gets one, and what it is, comes from the page's
// own seed: a new drive has other things on the same streets. A place that the player has left is dealt again, so the way
// back is new too. The city is not built at once: `near()` cuts the streets of the cells around the player the first time.

/** Metres of street for one silly thing; how near one is made and how far away it is taken down (m). */
export const EVERY = 200, MAKE = 280, DROP = 340;
const CELL = 300;
/** Streets with room: no freeways and ramps, no bridges, no alleys and park paths. */
const KINDS = new Set(['arterial', 'collector', 'residential']);

/** What can stand there, how often, and the street it asks for: straight for `run` metres, and `wide` at least. */
export const KIND = Object.freeze({
  march: { share: 5, run: 12, wide: 7.8 },
  tower: { share: 4, run: 4, wide: 7.8 },
  ring: { share: 4, run: 4, wide: 7.8 },
  crossing: { share: 3, run: 6, wide: 7.8 },
  bunch: { share: 5, run: 3, wide: 7.8 },
  arch: { share: 3, run: 6, wide: 9 },
  rope: { share: 4, run: 6, wide: 9 },
});
export const KINDS_OF = Object.freeze(Object.keys(KIND));

/** A number in [0, 1) for a text and a seed. */
export function hash(text, seed = 0) {
  let h = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The point `s` metres along a street's points, and its direction there. */
export function along(points, s) {
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], l = Math.hypot(bx - ax, bz - az);
    if (l < 0.01) continue;
    if (s <= l || i === points.length - 1) return { x: ax + ((bx - ax) / l) * Math.min(s, l), z: az + ((bz - az) / l) * Math.min(s, l), dx: (bx - ax) / l, dz: (bz - az) / l, left: l - s, gone: s };
    s -= l;
  }
  return null;
}

/** roads: the city's street graph. seed: the page's own number. */
export function createSpots(roads, seed = 1) {
  const cells = new Map(), key = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
  let edges = 0, deals = 0, counted = 0, census = 0;
  const all = []; // every stretch of street, in the order built
  const lengths = new Map(), again = new Map(); // id -> how many times this place was dealt
  /** Sorts the next `n` streets into cells; true when all are in. */
  function build(n = Infinity) {
    const end = Math.min(roads.edges.length, edges + n);
    for (; edges < end; edges++) {
      const e = roads.edges[edges];
      if (!KINDS.has(e.kind) || e.bridge || e.tunnel || e.gradeSeparated || e.pedestrian || e.points.length < 2) continue;
      let l = 0;
      for (let i = 1; i < e.points.length; i++) l += Math.hypot(e.points[i][0] - e.points[i - 1][0], e.points[i][1] - e.points[i - 1][1]);
      if (l < 45) continue;
      lengths.set(e.id, l);
      // (a long street gets one for each stretch, a short one gets one now and then)
      const parts = Math.max(1, Math.round(l / EVERY));
      for (let k = 0; k < parts; k++) {
        const m = along(e.points, (l * (k + 0.5)) / parts), at = key(m.x, m.z);
        if (!cells.has(at)) cells.set(at, []);
        const part = { id: e.id + ':' + k, e, k, parts, l };
        cells.get(at).push(part); all.push(part);
      }
    }
    return edges >= roads.edges.length;
  }
  /** What stands on this stretch in this deal: { id, kind, x, z, dx, dz, side, width, h } or null. */
  function deal(part, n = again.get(part.id) ?? 0) {
    const s = Math.imul(seed ^ (n * 7919), 2654435761) >>> 0, { e, l, parts, k } = part;
    if (hash(part.id, s) > (l / parts) / EVERY) return null;
    // (clear of the corners: 18 m from each end)
    const from = Math.max(18, (l * k) / parts), to = Math.min(l - 18, (l * (k + 1)) / parts);
    if (to < from) return null;
    const p = along(e.points, from + (to - from) * hash(part.id, s + 1)), pick = hash(part.id, s + 2);
    const can = KINDS_OF.filter((id) => KIND[id].wide <= e.widthM && p.left > KIND[id].run / 2 && p.gone > KIND[id].run / 2);
    if (!can.length) return null;
    let sum = can.reduce((a, id) => a + KIND[id].share, 0) * pick, kind = can[can.length - 1];
    for (const id of can) { sum -= KIND[id].share; if (sum <= 0) { kind = id; break; } }
    return { id: part.id, serial: n, kind, x: p.x, z: p.z, dx: p.dx, dz: p.dz, side: hash(part.id, s + 3) < 0.5 ? -1 : 1, width: e.widthM, h: hash(part.id, s + 4), name: e.name };
  }
  return {
    build, ready: () => edges >= roads.edges.length,
    /** Every place within `r` metres. */
    near(x, z, r = MAKE) {
      const out = [], n = Math.ceil(r / CELL) + 1, cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
      for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (const part of cells.get(cx + i + ',' + (cz + j)) ?? []) {
        const n2 = again.get(part.id) ?? 0;
        if (part.at !== n2) { part.at = n2; part.it = deal(part); if (part.it) deals++; }
        if (part.it && Math.hypot(part.it.x - x, part.it.z - z) < r) out.push(part.it);
      }
      return out;
    },
    /** The player has left this place: something else, or nothing, stands there the next time. */
    left(id) { again.set(id, (again.get(id) ?? 0) + 1); },
    /**
     * The city's census: weigh(kind) summed over every place of the first deal of every stretch, `n` stretches a call,
     * once all streets are in. The sum when it is done, else null.
     */
    census(weigh, n = 400) {
      if (edges < roads.edges.length) return null;
      const end = Math.min(all.length, counted + n);
      for (; counted < end; counted++) { const it = deal(all[counted], 0); if (it) census += weigh(it.kind); }
      return counted >= all.length ? census : null;
    },
    info: () => ({ streets: lengths.size, deals }),
  };
}

/** How far the silly things stay from every group of people of the parks and sidewalks (40 feet, m). */
export const FROM_PEOPLE = 12.2;
/** True when none of `points` is nearer than that to a group; groups: `window.__parkLife.groups`, or null while they load. */
export const clearOfPeople = (groups, points, r = FROM_PEOPLE) => !groups?.some((g) => points.some((p) => Math.abs(g.x - p.x) < r && Math.abs(g.z - p.z) < r && Math.hypot(g.x - p.x, g.z - p.z) < r));

/** The hot air balloons of the sky: one for each square of `SKY` metres, off its middle, that drifts with the wind. */
export const SKY = 950;
export function skyBalloons(x, z, t, seed = 1, r = 2600) {
  const wx = 2.2 * t, wz = 0.8 * t, out = [], n = Math.ceil(r / SKY), cx = Math.floor((x - wx) / SKY), cz = Math.floor((z - wz) / SKY);
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const id = cx + i + ',' + (cz + j), a = hash(id, seed), b = hash(id, seed + 1), c = hash(id, seed + 2);
    const px = (cx + i + 0.2 + 0.6 * a) * SKY + wx, pz = (cz + j + 0.2 + 0.6 * b) * SKY + wz, d = Math.hypot(px - x, pz - z);
    if (d < r) out.push({ id, x: px, z: pz, up: 95 + 110 * c + 6 * Math.sin(t * 0.13 + a * 40), look: Math.floor(hash(id, seed + 3) * 1e6), d });
  }
  return out.sort((p, q) => p.d - q.d);
}
