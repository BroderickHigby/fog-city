// The ground of the city's streets, level from curb to curb.
//
// The surveyed ground is a 10 m lattice: on a hillside its triangles carry the hill over the lanes, so
// that streets tilt, fold and bump. bake.mjs gives each street that does so a line of stations, one every
// 5 m, each with the height of its middle and a small fall across; this file lays the ground of a tile on
// them, on a 2.5 m lattice. Every station is a small plane; a point takes the planes near it, weighed by
// distance, so bends and corners come out smooth. Behind the sidewalk a bank meets the old ground.
// The driven ground (world.mjs) and the drawn ground (city.js) both use this, on the same shipped survey.
import { numberGridSteps, squareOf } from '../../src/sim/number-grid.ts';
import { heightOnField } from '../../src/sim/world.ts';
import { runSteps } from '../air-perf/steps.mjs';
import { SCALE } from './pack.mjs';

export const LEVEL_M = 2.5;
const TILE = 500, NODES = TILE / LEVEL_M + 1;
const ALONG = 3, CUT = 7.5; // how far a station's plane counts along the street (m: spread, end)
const CREST_ALONG = .9, CREST_WINS = 12; // ... on a crest that throws a car, with stations twice as close (keeps.mjs); the street it crosses gives way
export const WALK = 3.4;   // level past the curb: the sidewalk
const BANK = .9;           // steepest cut or fill behind it
const REACH = [9, 16];     // metres past the sidewalk where the bank has met the old ground
const KEEP = 5;            // a street that is not changed keeps its own ground this far past its curb

const [FADE, CREST_FADE] = [ALONG, CREST_ALONG].map(a => Float64Array.from({ length: CUT * 20 + 1 }, (_, i) => Math.exp(-((i / 20) ** 2) / (2 * a * a))));

const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** For each street 1 when its first station is a dead end, plus 2 when its last one is: past it is past its curb. */
function deadEnds({ starts, half, columns: [X, Z] }) {
  const ends = new Map(), dead = new Uint8Array(half.length), at = (x, z) => Math.round(x / 2) * 65536 + Math.round(z / 2); // (squares of 2 m)
  const each = f => { for (let e = 0; e < half.length; e++) for (const [i, bit] of [[starts[e], 1], [starts[e + 1] - 1, 2]]) f(X[i] / SCALE[0], Z[i] / SCALE[1], e, bit); };
  const alone = (x, z) => { let n = 0; for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) n += ends.get(at(x + 2 * i, z + 2 * k)) ?? 0; return n < 2; };
  each((x, z) => ends.set(at(x, z), (ends.get(at(x, z)) ?? 0) + 1));
  each((x, z, e, bit) => { if (alone(x, z)) dead[e] |= bit; });
  return dead;
}

/**
 * The stations of the city by tile. `stations`: pack.mjs unpackStations, whole numbers; what a tile's ground needs is worked out from them
 * when the tile asks (`of`): 108,000 stations with all of it, kept, were 19 MB. A street that is not `own` only guards its ground.
 * fall (tilt): meters of rise per meter to the left of the direction of travel (dz, -dx).
 */
export const indexStations = stations => runSteps(indexStationsSteps(stations));
/** The same in steps (air-perf/steps.mjs), a few milliseconds each. */
export function* indexStationsSteps({ starts, half, kind, columns: [X, Z, Y, T] }) {
  const dead = deadEnds({ starts, half, columns: [X, Z] }), street = half.length > 65536 ? new Uint32Array(X.length) : new Uint16Array(X.length);
  for (let e = 0; e < half.length; e++) street.fill(e, starts[e], starts[e + 1]);
  yield;
  const wide = e => kind[e] ? half[e] + WALK + REACH[1] : half[e] + KEEP;
  const grid = yield* numberGridSteps(street.length, TILE, (i, box) => {
    const x = X[i] / SCALE[0], z = Z[i] / SCALE[1], r = Math.hypot(wide(street[i]), CUT);
    box[0] = x - r; box[1] = z - r; box[2] = x + r; box[3] = z + r;
  });
  const station = i => {
    const e = street[i], a = Math.max(starts[e], i - 1), b = Math.min(starts[e + 1] - 1, i + 1), own = kind[e] > 0;
    const x = X[i] / SCALE[0], z = Z[i] / SCALE[1], tilt = T[i] / SCALE[3], ax = X[a] / SCALE[0], az = Z[a] / SCALE[1], bx = X[b] / SCALE[0], bz = Z[b] / SCALE[1];
    const l = Math.hypot(bx - ax, bz - az) || 1, dx = (bx - ax) / l, dz = (bz - az) / l, grade = own ? (Y[b] / SCALE[2] - Y[a] / SCALE[2]) / l : 0;
    return { x, z, y: Y[i] / SCALE[2], dx, dz, gx: grade * dx + tilt * dz, gz: grade * dz - tilt * dx, half: half[e], own, sharp: kind[e] === 2, wide: wide(e),
      stop: i === starts[e] && dead[e] & 1 ? -1 : i === starts[e + 1] - 1 && dead[e] & 2 ? 1 : 0 };
  };
  yield;
  // (a tile where every street keeps its ground is not changed)
  const squares = new Map();
  for (let i = grid.i0; i < grid.i0 + grid.ni; i++) for (let j = grid.j0; j < grid.j0 + grid.nj; j++) {
    const s = squareOf(grid, i, j);
    if (grid.items.subarray(grid.starts[s], grid.starts[s + 1]).some(n => kind[street[n]])) squares.set('t' + i + '_' + j, s);
  }
  return {
    ids: () => squares.keys(),
    has: id => squares.has(id),
    /** The stations that reach a tile, or null when no level street does. */
    of: id => { const s = squares.get(id); return s === undefined ? null : Array.from(grid.items.subarray(grid.starts[s], grid.starts[s + 1]), station); },
  };
}

/**
 * The ground as surveyed on the 2.5 m lattice of a tile: heightOnField (src/sim/world.ts) at each of its nodes, to the last bit. It is asked for
 * 40,000 nodes in a row, so what a row and a column share is worked out once (a tile took 3 to 4 ms on a fast computer, and a start lays 100).
 */
export function latticeOf(ground, x0 = ground.x0, z0 = ground.z0) {
  const { heights, nx, nz, cellSizeM } = ground, out = new Float64Array(NODES * NODES), cells = new Int32Array(NODES), parts = new Float64Array(NODES);
  for (let i = 0; i < NODES; i++) {
    const fx = (x0 + i * LEVEL_M - ground.x0) / cellSizeM, ix = Math.min(Math.floor(fx), nx - 2);
    cells[i] = ix; parts[i] = fx - ix;
  }
  // (two rows of the survey at a time: it comes as a plain list, with holes where nothing was measured)
  const above = new Float64Array(nx), below = new Float64Array(nx);
  let read = NaN;
  for (let k = 0, j = 0; k < NODES; k++) {
    const fz = (z0 + k * LEVEL_M - ground.z0) / cellSizeM, iz = Math.min(Math.floor(fz), nz - 2), tz = fz - iz;
    if (iz !== read) { read = iz; for (let i = 0; i < nx; i++) { above[i] = heights[iz * nx + i] ?? 0; below[i] = heights[(iz + 1) * nx + i] ?? 0; } }
    for (let i = 0; i < NODES; i++, j++) {
      const ix = cells[i], tx = parts[i], h00 = above[ix], h10 = above[ix + 1], h01 = below[ix], h11 = below[ix + 1];
      out[j] = tx === 1 ? (tz === 1 ? h11 : h10 + (h11 - h10) * tz) : tz === 1 ? h01 + (h11 - h01) * tx
        : tx + tz <= 1 ? h00 + (h10 - h00) * tx + (h01 - h00) * tz : h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
    }
  }
  return out;
}

/** The heights of a ground at every node of another one's lattice, row by row. */
export function onLattice(ground, { x0, z0, nx, nz, cellSizeM }) {
  if (cellSizeM === LEVEL_M && nx === NODES && nz === NODES) return latticeOf(ground, x0, z0);
  const out = new Float64Array(nx * nz);
  for (let k = 0, j = 0; k < nz; k++) for (let i = 0; i < nx; i++) out[j++] = heightOnField(ground, x0 + i * cellSizeM, z0 + k * cellSizeM);
  return out;
}

/** Heights of the 2.5 m lattice of tile (tx, tz), or null when no station reaches it. `old`: the ground as surveyed, a field or (x, z) => height.
 * `share`: 0 to 255, how much of each height a level street decides (the rest is the old ground's). */
export function levelHeights(stations, tx, tz, old) {
  if (!stations) return null;
  const n = NODES * NODES, x0 = tx * TILE, z0 = tz * TILE;
  const surveyed = typeof old === 'function' ? Float64Array.from({ length: n }, (_, j) => old(x0 + j % NODES * LEVEL_M, z0 + Math.floor(j / NODES) * LEVEL_M)) : latticeOf(old, x0, z0);
  const sum = new Float64Array(n), weight = new Float64Array(n), kept = new Float64Array(n), edge = new Float32Array(n).fill(1e9);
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
      weight[j] += w;
      if (s.own) { sum[j] += w * (s.y + s.gx * px + s.gz * pz); if (off < edge[j]) edge[j] = off; }
      else kept[j] += w;
    }
  }
  const heights = new Float32Array(n), base = new Float32Array(n), share = new Uint8Array(n);
  for (let j = 0; j < n; j++) {
    const ground = base[j] = heights[j] = surveyed[j];
    if (edge[j] > 1e8) continue;
    const road = (sum[j] + kept[j] * ground) / weight[j], past = Math.max(0, edge[j] - WALK), limit = BANK * past;
    const y = road + Math.max(-limit, Math.min(limit, ground - road));
    const near = 1 - smooth(REACH[0], REACH[1], past);
    heights[j] = ground + near * (y - ground);
    share[j] = Math.round(255 * near * (1 - kept[j] / weight[j]));
  }
  return { heights, sizes: flatten(heights, base), share };
}

/**
 * Most of a street is flat enough for larger triangles. Cells that lie within FLAT of two 10 m triangles (or
 * else two of 5 m) are put exactly on them, and those that hardly moved go back to the old ground, so
 * that the drawn mesh and the driven ground stay the same with a third of the triangles. Returns the
 * side of each 5 m cell's triangles in lattice steps: 4, 2 or 1. The rim of a tile stays as it is: the next
 * tile has the same heights there.
 */
const FLAT = .02;
export const HALVES = (NODES - 1) / 2;
export function flatten(h, base) {
  const sizes = new Uint8Array(HALVES * HALVES).fill(1), FROM = 4, TO = NODES - 5;
  /** The s by s cells from node (i, k) on two triangles, if they lie within FLAT of them. */
  const lay = (i, k, s) => {
    const j = k * NODES + i, a = h[j], b = h[j + s], c = h[j + s * NODES], d = h[j + s * NODES + s];
    for (let write = 0; write < 2; write++) for (let q = 0; q <= s; q++) for (let p = 0, at = j + q * NODES; p <= s; p++, at++) {
      const x = p / s, z = q / s, y = x + z <= 1 ? a + (b - a) * x + (c - a) * z : d + (c - d) * (1 - x) + (b - d) * (1 - z);
      if (write) h[at] = y; else if (!(Math.abs(y - h[at]) < FLAT)) return false;
    }
    return true;
  };
  for (let k = FROM; k < TO; k += 4) next: for (let i = FROM; i < TO; i += 4) {
    const j = k * NODES + i;
    for (let q = 0; q <= 4; q++) for (let at = j + q * NODES, end = at + 4; at <= end; at++) if (!(Math.abs(h[at] - base[at]) < FLAT)) continue next;
    for (let q = 0; q <= 4; q++) for (let at = j + q * NODES, end = at + 4; at <= end; at++) h[at] = base[at];
  }
  for (let k = FROM; k < TO; k += 4) for (let i = FROM; i < TO; i += 4) {
    if (!lay(i, k, 4)) continue;
    const c = k / 2 * HALVES + i / 2;
    sizes[c] = sizes[c + 1] = sizes[c + HALVES] = sizes[c + HALVES + 1] = 4;
  }
  for (let k = FROM; k < TO; k += 4) for (let i = FROM; i < TO; i += 4) for (let part = 0; part < 4; part++) {
    const p = part % 2 * 2, q = part >> 1 << 1, c = (k + q) / 2 * HALVES + (i + p) / 2;
    if (sizes[c] === 1 && lay(i + p, k + q, 2)) sizes[c] = 2;
  }
  return sizes;
}
