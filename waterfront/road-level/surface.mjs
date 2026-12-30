// The ground of the city's streets, level from curb to curb.
//
// The surveyed ground is a 10 m lattice: on a hillside its triangles carry the hill over the lanes, so
// that streets tilt, fold and bump. bake.mjs gives each street that does so a line of stations, one every
// 5 m, each with the height of its middle and a small fall across; this file lays the ground of a tile on
// them, on a 2.5 m lattice. Every station is a small plane; a point takes the planes near it, weighed by
// distance, so bends and corners come out smooth. Behind the sidewalk a bank meets the old ground.
// The driven ground (world.mjs) and the drawn ground (city.js) both use this, on the same shipped survey.

export const LEVEL_M = 2.5;
const TILE = 500, NODES = TILE / LEVEL_M + 1;
const ALONG = 3, CUT = 7.5; // how far a station's plane counts along the street (m: spread, end)
const CREST_ALONG = .9, CREST_WINS = 12; // ... on a crest that throws a car, with stations twice as close (keeps.mjs); the street it crosses gives way
export const WALK = 5;     // level past the curb: the sidewalk (2.35 m) and one square of the lattice, or the bank begins inside it
const ROAD = 3.4;          // ... of which this much is laid with the road; what lies past it never changes how the road is cut into triangles
// Here the widened sidewalk would cut a step into stairs or a jump that crosses it: the Vallejo Street jump at Montgomery Street, and the stairs of Pemberton Place. (x, z, radius)
const NARROW = [[-918, -407, 16], [-4657, 4090, 32], [-4686, 4127, 28], [-4710, 4159, 28]];
const BANK = .9;           // steepest cut or fill behind it
const REACH = [9, 14.4];   // metres past the sidewalk where the bank has met the old ground (WALK + this is also how far a street counts: a change moves the roads beside it)
const KEEP = 5;            // a street that is not changed keeps its own ground this far past its curb

const [FADE, CREST_FADE] = [ALONG, CREST_ALONG].map(a => Float64Array.from({ length: CUT * 20 + 1 }, (_, i) => Math.exp(-((i / 20) ** 2) / (2 * a * a))));

const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** The stations of one tile. They are kept as numbers and made when they are asked for, one object for all of them: 350,000 objects were 100 MB. */
class TileStations {
  constructor(streets) { this.streets = streets; this.at = []; this.own = false; }
  /** Station i of street k. */
  add(k, i) { this.at.push(k * MOST + i); }
  *[Symbol.iterator]() {
    const s = { x: 0, z: 0, y: 0, dx: 0, dz: 0, gx: 0, gz: 0, half: 0, own: false, sharp: false, wide: 0, stop: 0 };
    for (const at of this.at) yield station(this.streets[Math.floor(at / MOST)], at % MOST, s);
  }
}
const MOST = 65536; // stations in a street

function station({ half, own, sharp, points: p, first, last }, i, s) {
  const n = p.length / 4, a = Math.max(0, i - 1) * 4, b = Math.min(n - 1, i + 1) * 4, tilt = p[i * 4 + 3];
  const l = Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1]) || 1, dx = (p[b] - p[a]) / l, dz = (p[b + 1] - p[a + 1]) / l, grade = own ? (p[b + 2] - p[a + 2]) / l : 0;
  s.x = p[i * 4]; s.z = p[i * 4 + 1]; s.y = p[i * 4 + 2]; s.dx = dx; s.dz = dz;
  s.gx = grade * dx + tilt * dz; s.gz = grade * dz - tilt * dx;
  s.half = half; s.own = own; s.sharp = sharp; s.wide = own ? half + WALK + REACH[1] : half + KEEP;
  s.stop = i === 0 && first ? -1 : i === n - 1 && last ? 1 : 0; // (a dead end: past it is past its curb)
  return s;
}

/**
 * Stations by tile. `list`: {half, own, sharp, points} of each street (pack.mjs eachStreet: x, z, y, tilt of each point in one table, or
 * [[x, z, y, tilt], ...]), `own` false for a street that only guards its ground. tilt: metres of rise per metre to the left of the
 * direction of travel (dz, -dx). The station that a tile's list gives is good until it gives the next one.
 */
export function indexStations(list) {
  const tiles = new Map(), ends = new Map(), at = (x, z) => Math.round(x / 2) + ',' + Math.round(z / 2);
  const streets = Array.from(list, ({ half, own, sharp, points: p }) => ({ half, own, sharp, points: p instanceof Float64Array ? p : Float64Array.from(p.flat()), first: false, last: false }));
  for (const { points: p } of streets) for (const i of [0, p.length - 4]) { const key = at(p[i], p[i + 1]); ends.set(key, (ends.get(key) ?? 0) + 1); }
  const alone = (x, z) => { let n = 0; for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) n += ends.get(at(x + 2 * i, z + 2 * k)) ?? 0; return n < 2; };
  streets.forEach((street, k) => {
    const { half, own, points: p } = street, n = p.length / 4, r = Math.hypot(own ? half + WALK + REACH[1] : half + KEEP, CUT);
    if (n > MOST) throw new Error('A street of ' + n + ' stations');
    street.first = alone(p[0], p[1]); street.last = alone(p[n * 4 - 4], p[n * 4 - 3]);
    for (let i = 0; i < n; i++) {
      const x = p[i * 4], z = p[i * 4 + 1];
      for (let tx = Math.floor((x - r) / TILE); tx <= Math.floor((x + r) / TILE); tx++) for (let tz = Math.floor((z - r) / TILE); tz <= Math.floor((z + r) / TILE); tz++) {
        const id = 't' + tx + '_' + tz;
        let list = tiles.get(id); if (!list) tiles.set(id, list = new TileStations(streets));
        list.add(k, i); list.own ||= own;
      }
    }
  });
  // (a tile where every street keeps its ground is not changed)
  for (const [id, list] of tiles) if (list.own) list.at = Uint32Array.from(list.at); else tiles.delete(id);
  return tiles;
}

// The working tables of one tile (1.5 MB), used again for the next: a game lays some two hundred tiles at its start, and
// Safari's engine is slow to give back tables that are thrown away.
let spare = null;
const tables = n => ({ sum: new Float64Array(n), weight: new Float64Array(n), kept: new Float64Array(n), edge: new Float32Array(n), curb: new Float32Array(n), base: new Float32Array(n), ended: new Uint8Array(n), wider: new Uint8Array(n) });

/** Heights of the 2.5 m lattice of tile (tx, tz), or null when no station reaches it. `old(x, z)`: the ground as surveyed.
 * `share`: 0 to 255, how much of each height a level street decides (the rest is the old ground's). */
export function levelHeights(stations, tx, tz, old) {
  if (!stations) return null;
  const n = NODES * NODES, x0 = tx * TILE, z0 = tz * TILE;
  const work = spare ?? tables(n), { sum, weight, kept, edge, curb, base, ended, wider } = work;
  spare = null; // (taken: `old` may lay another tile)
  sum.fill(0); weight.fill(0); kept.fill(0); edge.fill(1e9); curb.fill(1e9); ended.fill(0); wider.fill(0);
  for (const s of stations) {
    const ex = Math.abs(s.dx) * CUT + Math.abs(s.dz) * s.wide, ez = Math.abs(s.dz) * CUT + Math.abs(s.dx) * s.wide;
    const i0 = Math.max(0, Math.ceil((s.x - ex - x0) / LEVEL_M)), i1 = Math.min(NODES - 1, Math.floor((s.x + ex - x0) / LEVEL_M));
    const k0 = Math.max(0, Math.ceil((s.z - ez - z0) / LEVEL_M)), k1 = Math.min(NODES - 1, Math.floor((s.z + ez - z0) / LEVEL_M));
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
      const px = x0 + i * LEVEL_M - s.x, pz = z0 + k * LEVEL_M - s.z;
      const ahead = px * s.dx + pz * s.dz, along = Math.abs(ahead), side = Math.abs(px * s.dz - pz * s.dx);
      if (along > CUT || side > s.wide) continue;
      const over = Math.max(0, along - LEVEL_M), off = Math.max(Math.sqrt(over * over + side * side) - s.half, s.stop ? ahead * s.stop - 1 : -1e9), j = k * NODES + i;
      const far = .4 + Math.max(0, off + .5), w = (s.sharp ? CREST_WINS * CREST_FADE[Math.round(along * 20)] : FADE[Math.round(along * 20)]) / (far * far * far);
      weight[j] += w; if (off < curb[j]) curb[j] = off; // (of any street, level or not)
      if (s.own) { sum[j] += w * (s.y + s.gx * px + s.gz * pz); if (off < edge[j]) { edge[j] = off; ended[j] = s.stop && ahead * s.stop > 1 ? 1 : 0; } }
      else kept[j] += w;
    }
  }
  const heights = new Float32Array(n), share = new Uint8Array(n);
  for (let j = 0; j < n; j++) {
    const ground = base[j] = heights[j] = old(x0 + j % NODES * LEVEL_M, z0 + Math.floor(j / NODES) * LEVEL_M);
    if (edge[j] > 1e8) continue;
    const road = (sum[j] + kept[j] * ground) / weight[j], near = 1 - smooth(REACH[0], REACH[1], Math.max(0, edge[j] - WALK));
    const lay = (level, near) => { const limit = BANK * Math.max(0, edge[j] - level); return ground + near * (road + Math.max(-limit, Math.min(limit, ground - road)) - ground); };
    heights[j] = lay(WALK, near);
    const x = x0 + j % NODES * LEVEL_M, z = z0 + Math.floor(j / NODES) * LEVEL_M;
    const beside = curb[j] < LEVEL_M * Math.SQRT2; // (one square of the lattice, corner to corner)
    if (beside) wider[j] = BESIDE_ROAD;
    if (edge[j] > ROAD) { // (past a dead end there is no sidewalk to widen: the hill or the stairs begin there)
      const narrow = lay(ROAD, 1 - smooth(REACH[0], REACH[1] + WALK - ROAD, edge[j] - ROAD));
      if (beside || ended[j] || NARROW.some(([a, b, r]) => (x - a) ** 2 + (z - b) ** 2 < r * r) || Math.abs(narrow - heights[j]) < FLAT) heights[j] = narrow; else wider[j] = WIDENED;
    }
    share[j] = Math.round(255 * near * (1 - kept[j] / weight[j]));
  }
  const sizes = flatten(heights, base, wider);
  spare = work;
  return { heights, sizes, share };
}

/**
 * Most of a street is flat enough for larger triangles. Cells that lie within FLAT of two 10 m triangles (or
 * else two of 5 m) are put exactly on them, and those that hardly moved go back to the old ground, so
 * that the drawn mesh and the driven ground stay the same with a third of the triangles. Returns the
 * side of each 5 m cell's triangles in lattice steps: 4, 2 or 1. The rim of a tile stays as it is: the next
 * tile has the same heights there. `wider`: a cell with both the road and a widened sidewalk in it stays fine, or the road would move.
 */
const FLAT = .02, BESIDE_ROAD = 1, WIDENED = 2;
export const HALVES = (NODES - 1) / 2;
export function flatten(h, base, wider = null) {
  const sizes = new Uint8Array(HALVES * HALVES).fill(1);
  const plane = (i, k, s, p, q) => {
    const j = k * NODES + i, a = h[j], b = h[j + s], c = h[j + s * NODES], d = h[j + s * NODES + s], x = p / s, z = q / s;
    return x + z <= 1 ? a + (b - a) * x + (c - a) * z : d + (c - d) * (1 - x) + (b - d) * (1 - z);
  };
  const every = (s, f) => { for (let q = 0; q <= s; q++) for (let p = 0; p <= s; p++) if (f(p, q) === false) return false; return true; };
  const both = (i, k, s) => { let v = 0; if (wider) for (let q = 0; q <= s; q++) for (let p = 0; p <= s; p++) v |= wider[(k + q) * NODES + i + p]; return v === (BESIDE_ROAD | WIDENED); };
  const lay = (i, k, s) => {
    if (both(i, k, s)) return false;
    if (!every(s, (p, q) => Math.abs(plane(i, k, s, p, q) - h[(k + q) * NODES + i + p]) < FLAT)) return false;
    every(s, (p, q) => { h[(k + q) * NODES + i + p] = plane(i, k, s, p, q); });
    return true;
  };
  const cells = f => { for (let k = 4; k < NODES - 5; k += 4) for (let i = 4; i < NODES - 5; i += 4) f(i, k); };
  cells((i, k) => {
    const at = (p, q) => (k + q) * NODES + i + p;
    const same = (p, q) => Math.abs(h[at(p, q)] - base[at(p, q)]) < FLAT, wide = (p, q) => wider?.[at(p, q)] === WIDENED;
    if (every(4, (p, q) => wide(p, q) || same(p, q))) every(4, (p, q) => { if (!wide(p, q)) h[at(p, q)] = base[at(p, q)]; });
  });
  cells((i, k) => { if (lay(i, k, 4)) for (const [p, q] of [[0, 0], [1, 0], [0, 1], [1, 1]]) sizes[(k / 2 + q) * HALVES + i / 2 + p] = 4; });
  cells((i, k) => { for (const [p, q] of [[0, 0], [2, 0], [0, 2], [2, 2]]) { const c = (k + q) / 2 * HALVES + (i + p) / 2; if (sizes[c] === 1 && lay(i + p, k + q, 2)) sizes[c] = 2; } });
  return sizes;
}
