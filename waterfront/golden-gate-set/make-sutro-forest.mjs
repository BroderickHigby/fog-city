// Bakes the planting and the ground of Sutro Tower's hill, Mount Sutro and Twin Peaks:
//
//   sutro-forest.json   gum, conifer, garden, scrub: each [x, y, z, height m, seed] in game metres
//                       (y = the sim's ground under the trunk)
//   sutro-ground.png    the ground mask of the same region (REGION, MASK_M metres a pixel):
//                       R  0 road, 0.25 sidewalk and house drive, 1 planted ground
//                       G  forest floor (under gum and conifer crowns)
//                       B  open grassland (Twin Peaks and the bare hillsides)
//
//   LC_ALL=C node waterfront/golden-gate-set/make-sutro-forest.mjs [--debug <file.png>]
//
// Where things grow (UCSF Mount Sutro Open Space Reserve map; the Wikimedia Commons photographs in
// SOURCES.md, above all the sunrise view from Twin Peaks and the 2020 drone views):
// - gum:     blue gum eucalyptus, 20 to 50 m, in groves of mixed height, over the reserve and the
//            slopes west and north of the tower (FOREST_OUTLINE), and scattered on the tower's hill;
// - conifer: Monterey cypress and pine, 10 to 24 m, on the tower's own slopes, the west flank of
//            Twin Peaks under the road, and in back yards;
// - garden:  small broadleaf yard trees, 4 to 14 m: one behind most houses, some in front;
// - scrub:   coyote brush in drifts on Twin Peaks and on open hillside (no trees on the peaks).
// A point is dropped on a road (half width + sidewalk + 2.5 m), within 4.5 m of a building
// footprint (2.5 m for a yard tree), within 36 m of the tower's centre, or under water.
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { buildWorld, meshGroundHeight } from '../../src/sim/world.ts';
import { replaceLandmarkWorld } from '../../src/io/landmark-world.ts';
import { roadHalfWidth, sidewalkWidth } from '../../src/render/roads.ts';
import { REGION, MASK_M } from './region.mjs';
import { OUTLINE, DRIFT_AT, drift, trailEdge } from '../twin-peaks/plan.mjs';

export { REGION, MASK_M };

export const FOREST_OUTLINE = Object.freeze([
  [-6100, 3720], [-5450, 3690], [-5330, 3850], [-5300, 4100], [-5160, 4330], [-5150, 4500],
  [-5250, 4570], [-5500, 4560], [-5850, 4540], [-6080, 4380], [-6170, 4050],
]);
export const TOWER = Object.freeze([-5210.21, 4468.51]);
/** Twin Peaks open space: dry grass with drifts of coastal scrub (coyote brush), no trees. */
export const TWIN_PEAKS_OUTLINE = OUTLINE;
/** The steep open slopes round Twin Peaks and the tower hill (Corona Heights, Clarendon Heights). */
export const HILLSIDE_OUTLINE = Object.freeze([[-5300, 3950], [-4350, 3950], [-4350, 5200], [-5300, 5200]]);
/** The west flank of the north peak, under Twin Peaks Boulevard: cypress and pine (the dark crowns
 * at the foot of the sunrise photograph). Inside TWIN_PEAKS_OUTLINE; trees win here. */
export const FLANK_GROVE = Object.freeze([[-4985, 4370], [-4850, 4350], [-4812, 4440], [-4815, 4560], [-4870, 4660], [-4990, 4640], [-5010, 4520]]);
/** Garden and hillside trees are planted this close to the middle of the hill (metres). */
export const PLANT_CENTRE = Object.freeze([-5000, 4500]);
export const PLANT_RADIUS = 850;

export function inside(ring, x, z) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function segDist(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz;
  const t = l > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l)) : 0;
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}
function ringDist(ring, x, z) {
  if (inside(ring, x, z)) return 0;
  let d = Infinity;
  for (let i = 0; i < ring.length; i++) d = Math.min(d, segDist(x, z, ring[i], ring[(i + 1) % ring.length]));
  return d;
}
const rand = (i, k) => { const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); };
const hash2 = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
/** Smooth value noise, 0..1. */
export function noise2(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Where scrub drifts stand on open ground: the same pattern the ground shader darkens. */
export const scrubDrift = drift;
const r1 = (v) => Math.round(v * 10) / 10;

/** A 50 m bucket index over segments or rings, for nearest-distance queries. */
function bucketIndex(items, boundsOf) {
  const cells = new Map(), key = (cx, cz) => cx * 100003 + cz;
  for (const it of items) {
    const [x0, z0, x1, z1] = boundsOf(it);
    for (let cx = Math.floor(x0 / 50); cx <= Math.floor(x1 / 50); cx++) for (let cz = Math.floor(z0 / 50); cz <= Math.floor(z1 / 50); cz++) {
      const k = key(cx, cz);
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(it);
    }
  }
  return (x, z, reach = 50) => {
    const out = new Set(), n = Math.ceil(reach / 50);
    const cx = Math.floor(x / 50), cz = Math.floor(z / 50);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (const it of cells.get(key(cx + i, cz + j)) ?? []) out.add(it);
    return out;
  };
}

function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, sum]);
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

export function bakeForest(root = new URL('../../', import.meta.url)) {
  const read = (f) => readFileSync(new URL('public/tiles/sf/' + f, root));
  const tiles = replaceLandmarkWorld(decodeColliderPack(read('world.colliders.bin')).tiles, 'sf').tiles;
  const world = buildWorld(tiles, null, JSON.parse(read('boundary.json')));
  const roads = JSON.parse(read('roads.json'));
  const [X0, Z0, X1, Z1] = REGION;
  const inBox = (pts, m = 60) => pts.some(([x, z]) => x > X0 - m && x < X1 + m && z > Z0 - m && z < Z1 + m);
  const segs = [];
  for (const e of roads.edges) {
    if (!Array.isArray(e.points) || !inBox(e.points) || e.kind === 'freeway' || e.kind === 'ramp') continue;
    const hw = roadHalfWidth(e), sw = sidewalkWidth(e);
    for (let i = 1; i < e.points.length; i++) segs.push({ a: e.points[i - 1], b: e.points[i], hw, sw, kind: e.kind });
  }
  const buildings = tiles.flatMap((t) => t.buildings).filter((b) => inBox(b.footprint));
  const segsNear = bucketIndex(segs, (s) => [Math.min(s.a[0], s.b[0]) - s.hw - 8, Math.min(s.a[1], s.b[1]) - s.hw - 8, Math.max(s.a[0], s.b[0]) + s.hw + 8, Math.max(s.a[1], s.b[1]) + s.hw + 8]);
  const boxOf = (ring, m) => { const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]); return [Math.min(...xs) - m, Math.min(...zs) - m, Math.max(...xs) + m, Math.max(...zs) + m]; };
  const bldNear = bucketIndex(buildings, (b) => boxOf(b.footprint, 30));
  /** Distance to the nearest kerb (negative on the road) and that road's sidewalk width. */
  const road = (x, z) => {
    let d = Infinity, sw = 3, at = null;
    for (const s of segsNear(x, z)) { const v = segDist(x, z, s.a, s.b) - s.hw; if (v < d) { d = v; sw = s.sw; at = s; } }
    return { d, sw, at };
  };
  const bldDist = (x, z, skip = null) => {
    let d = 60;
    for (const b of bldNear(x, z)) if (b !== skip) d = Math.min(d, ringDist(b.footprint, x, z));
    return d;
  };
  const towerDist = (x, z) => Math.hypot(x - TOWER[0], z - TOWER[1]);
  const planted = (x, z) => Math.hypot(x - PLANT_CENTRE[0], z - PLANT_CENTRE[1]) < PLANT_RADIUS;
  const groundAt = (x, z) => meshGroundHeight(world, x, z);
  const openPeaks = (x, z) => inside(TWIN_PEAKS_OUTLINE, x, z) && !inside(FLANK_GROVE, x, z);

  const gum = [], conifer = [], garden = [], scrub = [];
  const emit = (list, x, z, h, n) => { if (x < X0 + 25 || x > X1 - 25 || z < Z0 + 25 || z > Z1 - 25) return; const y = groundAt(x, z); if (y > 3) list.push([r1(x), r1(y), r1(z), r1(h), Math.round(rand(n, 4) * 1000)]); };
  const grid = (box, step, fn) => {
    let n = 0;
    for (let x = box[0]; x <= box[2]; x += step) for (let z = box[1]; z <= box[3]; z += step) {
      n++;
      fn(x + (rand(n, 1) - 0.5) * step * 0.85, z + (rand(n, 2) - 0.5) * step * 0.85, n);
    }
  };
  const clear = (x, z, kerb, wall) => { const r = road(x, z); return r.d > r.sw + kerb && bldDist(x, z) > wall && towerDist(x, z) > 36; };

  // 1. The blue gum forest: groves of mixed height (a slow pattern sets the grove, each tree varies).
  grid(boxOf(FOREST_OUTLINE, 0), 13, (x, z, n) => {
    if (!inside(FOREST_OUTLINE, x, z) || !clear(x, z, 2.5, 4.5)) return;
    const grove = noise2(x / 110 + 3.1, z / 110 + 7.7), h = 21 + 19 * grove + 11 * rand(n, 3);
    // one in nine is a young or broken tree, half the height: the canopy line is ragged
    emit(gum, x, z, rand(n, 5) < 0.11 ? h * 0.55 : h, n);
  });
  // 2. The tower's hill, the flank of Twin Peaks and the open lots between the house rows.
  grid([PLANT_CENTRE[0] - PLANT_RADIUS, PLANT_CENTRE[1] - PLANT_RADIUS, PLANT_CENTRE[0] + PLANT_RADIUS, PLANT_CENTRE[1] + PLANT_RADIUS], 11.5, (x, z, n) => {
    if (!planted(x, z) || inside(FOREST_OUTLINE, x, z)) return;
    const flank = inside(FLANK_GROVE, x, z);
    if (inside(TWIN_PEAKS_OUTLINE, x, z) && !flank) return;
    if (!clear(x, z, 2.5, 4.5)) return;
    const wall = bldDist(x, z), hill = towerDist(x, z) < 330;
    const grove = noise2(x / 70 + 11.3, z / 70 + 5.9);
    if (grove < (flank ? 0.2 : hill ? 0.2 : 0.36)) return; // clearings between the groves
    const pick = rand(n, 6);
    if (wall < 13) { // a yard or the edge of a lot: small trees only
      if (pick < 0.45) emit(conifer, x, z, 9 + 7 * rand(n, 3), n); else emit(garden, x, z, 6 + 7 * rand(n, 3), n);
    } else if (flank) emit(conifer, x, z, 14 + 10.5 * rand(n, 3), n); // cypress and pine only: the dark crowns under the camera
    else if (pick < 0.5) emit(conifer, x, z, 13 + 11 * rand(n, 3) * (0.6 + 0.4 * grove), n);
    else if (pick < (hill ? 0.86 : 0.72)) emit(gum, x, z, 19 + 17 * rand(n, 3) * (0.5 + 0.5 * grove), n);
    else emit(garden, x, z, 8 + 6 * rand(n, 3), n);
  });
  // 3. Yards: a tree behind most houses, a small one in front of some (the far side of the house
  // from its street is the back yard).
  let bi = 0;
  const drives = [];
  for (const b of buildings) {
    bi++;
    const ring = b.footprint, cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cz = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    if (cx < X0 || cx > X1 || cz < Z0 || cz > Z1) continue;
    const r = road(cx, cz);
    if (!r.at || r.d > 34) continue;
    const s = r.at, dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], l = dx * dx + dz * dz;
    const t = l > 0 ? Math.max(0, Math.min(1, ((cx - s.a[0]) * dx + (cz - s.a[1]) * dz) / l)) : 0;
    const px = s.a[0] + dx * t, pz = s.a[1] + dz * t, d = Math.hypot(cx - px, cz - pz) || 1;
    const ux = (cx - px) / d, uz = (cz - pz) / d; // from the street to the house
    const reach = Math.max(...ring.map((p) => (p[0] - cx) * ux + (p[1] - cz) * uz));
    const front = Math.min(...ring.map((p) => (p[0] - cx) * ux + (p[1] - cz) * uz));
    // the drive: from the kerb to the front wall, a little off the middle of the house
    const side = (rand(bi, 9) - 0.5) * 5;
    drives.push([[px + ux * s.hw - uz * side, pz + uz * s.hw + ux * side], [cx + ux * (front + 1) - uz * side, cz + uz * (front + 1) + ux * side]]);
    if (!planted(cx, cz) || inside(FOREST_OUTLINE, cx, cz)) continue;
    if (rand(bi, 7) < 0.8) {
      const k = reach + 3.5 + 4 * rand(bi, 8), x = cx + ux * k - uz * side, z = cz + uz * k + ux * side;
      const rr = road(x, z);
      if (rr.d > rr.sw + 2.5 && bldDist(x, z, b) > 2.5 && bldDist(x, z) > 1.5 && towerDist(x, z) > 36 && !openPeaks(x, z)) {
        // one yard in five has a big old tree that stands over the roofs (the photographs show them between every terrace)
        const kind = rand(bi, 6);
        if (kind < 0.12) emit(conifer, x, z, 15 + 8 * rand(bi, 3), bi + 50000);
        else if (kind < 0.2) emit(gum, x, z, 17 + 9 * rand(bi, 3), bi + 50000);
        else if (kind < 0.48) emit(conifer, x, z, 9 + 7 * rand(bi, 3), bi + 50000);
        else emit(garden, x, z, 6.5 + 7 * rand(bi, 3), bi + 50000);
      }
    }
    if (rand(bi, 11) < 0.4) {
      const k = front - 2.2, x = cx + ux * k + uz * (side + 3.5), z = cz + uz * k - ux * (side + 3.5);
      const rr = road(x, z);
      if (rr.d > rr.sw + 0.6 && bldDist(x, z) > 1.2 && !openPeaks(x, z)) emit(garden, x, z, 3.5 + 3 * rand(bi, 12), bi + 90000);
    }
  }
  // 4. Scrub in drifts: on Twin Peaks where the slow pattern says so, and on open hillside.
  const treeNear = bucketIndex([...gum, ...conifer], (t) => [t[0] - 9, t[2] - 9, t[0] + 9, t[2] + 9]);
  const underTree = (x, z) => { for (const t of treeNear(x, z, 0)) if (Math.hypot(t[0] - x, t[2] - z) < 0.2 * t[3] + 2) return true; return false; };
  grid(boxOf(TWIN_PEAKS_OUTLINE, 0), 5.2, (x, z, n) => {
    // Thick inside a drift, single bushes at its edge.
    const thick = Math.min(1, (scrubDrift(x, z) - DRIFT_AT) / 0.7);
    if (!inside(TWIN_PEAKS_OUTLINE, x, z) || thick <= 0 || rand(n, 7) > 0.45 + 0.55 * thick || trailEdge(x, z) < 2.2 || underTree(x, z) || !clear(x, z, 1.8, 14)) return;
    emit(scrub, x, z, 0.7 + 1.6 * rand(n, 5) ** 1.3, n);
  });
  grid(boxOf(HILLSIDE_OUTLINE, 0), 10, (x, z, n) => {
    if (!inside(HILLSIDE_OUTLINE, x, z) || inside(FOREST_OUTLINE, x, z) || inside(TWIN_PEAKS_OUTLINE, x, z) || scrubDrift(x * 1.4, z * 1.4) <= -0.2) return;
    if (underTree(x, z) || !clear(x, z, 1.5, 10)) return;
    emit(scrub, x, z, 1.1 + 2.1 * rand(n, 5), n);
  });

  // 5. The ground mask.
  const w = Math.round((X1 - X0) / MASK_M), h = Math.round((Z1 - Z0) / MASK_M);
  const R = new Float32Array(w * h).fill(1), G = new Float32Array(w * h), B = new Float32Array(w * h);
  const at = (i, j) => [X0 + (i + 0.5) * MASK_M, Z0 + (j + 0.5) * MASK_M];
  const stamp = (x, z, radius, fn) => {
    const i0 = Math.max(0, Math.floor((x - radius - X0) / MASK_M)), i1 = Math.min(w - 1, Math.ceil((x + radius - X0) / MASK_M));
    const j0 = Math.max(0, Math.floor((z - radius - Z0) / MASK_M)), j1 = Math.min(h - 1, Math.ceil((z + radius - Z0) / MASK_M));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const [px, pz] = at(i, j); fn(i + j * w, px, pz); }
  };
  for (const s of segs) { // roads 0, sidewalks 0.25, one soft pixel at each edge
    const reach = s.hw + s.sw + MASK_M, mx = (s.a[0] + s.b[0]) / 2, mz = (s.a[1] + s.b[1]) / 2, half = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) / 2;
    stamp(mx, mz, half + reach, (k, px, pz) => {
      const d = segDist(px, pz, s.a, s.b) - s.hw;
      const v = d <= 0 ? 0 : d < s.sw ? 0.25 : 0.25 + 0.75 * Math.min(1, (d - s.sw) / MASK_M);
      if (v < R[k]) R[k] = v;
    });
  }
  for (const [a, b] of drives) {
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, half = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
    stamp(mx, mz, half + 4, (k, px, pz) => { const d = segDist(px, pz, a, b); const v = d < 1.6 ? 0.25 : 0.25 + 0.75 * Math.min(1, (d - 1.6) / MASK_M); if (v < R[k]) R[k] = v; });
  }
  for (const t of [...gum, ...conifer]) { // forest floor under the crowns
    const radius = 0.26 * t[3] + 3;
    stamp(t[0], t[2], radius, (k, px, pz) => { const v = 1 - Math.hypot(px - t[0], pz - t[2]) / radius; if (v > 0) G[k] = Math.min(1, G[k] + v * 1.3); });
  }
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { // open grassland: the peaks, and bare slopes far from any house
    const [px, pz] = at(i, j), k = i + j * w;
    if (inside(TWIN_PEAKS_OUTLINE, px, pz)) B[k] = 1;
    else if (inside(HILLSIDE_OUTLINE, px, pz) && !inside(FOREST_OUTLINE, px, pz)) B[k] = Math.max(0, Math.min(1, (bldDist(px, pz) - 14) / 10));
    B[k] *= 1 - G[k];
  }
  const blur = (a) => { // 3 x 3 box, twice: soft zone edges
    for (let pass = 0; pass < 2; pass++) {
      const o = a.slice();
      for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
        let s = 0;
        for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) s += o[i + u + (j + v) * w];
        a[i + j * w] = s / 9;
      }
    }
  };
  blur(G); blur(B);
  const rgb = new Uint8Array(w * h * 3);
  for (let k = 0; k < w * h; k++) { rgb[k * 3] = Math.round(R[k] * 255); rgb[k * 3 + 1] = Math.round(G[k] * 255); rgb[k * 3 + 2] = Math.round(B[k] * 255); }
  return { gum, conifer, garden, scrub, mask: { width: w, height: h, rgb }, debug: { segs, buildings } };
}

/** A plan of everything baked, for checking by eye: north up, 2 m a pixel. */
function debugPlan({ gum, conifer, garden, scrub, mask }) {
  const { width: w, height: h, rgb } = mask, out = new Uint8Array(w * h * 3);
  for (let k = 0; k < w * h; k++) {
    const r = rgb[k * 3] / 255, g = rgb[k * 3 + 1] / 255, b = rgb[k * 3 + 2] / 255;
    let c = r < 0.1 ? [60, 60, 64] : r < 0.6 ? [190, 186, 176] : [120, 160, 90];
    if (r >= 0.6) c = [c[0] * (1 - g) + 60 * g + 70 * b * (1 - g), c[1] * (1 - g) + 75 * g + 20 * b * (1 - g), c[2] * (1 - g) + 45 * g - 20 * b * (1 - g)];
    out.set(c.map((v) => Math.max(0, Math.min(255, Math.round(v)))), k * 3);
  }
  const dot = (list, col, size) => {
    for (const t of list) {
      const i = Math.round((t[0] - REGION[0]) / MASK_M), j = Math.round((t[2] - REGION[1]) / MASK_M), rr = Math.max(1, Math.round(size(t) / MASK_M));
      for (let v = -rr; v <= rr; v++) for (let u = -rr; u <= rr; u++) if (u * u + v * v <= rr * rr && i + u >= 0 && i + u < w && j + v >= 0 && j + v < h) out.set(col, (i + u + (j + v) * w) * 3);
    }
  };
  dot(scrub, [150, 140, 60], () => 1.5);
  dot(gum, [20, 70, 40], (t) => t[3] * 0.14);
  dot(conifer, [10, 40, 25], (t) => t[3] * 0.2);
  dot(garden, [90, 200, 60], (t) => t[3] * 0.2);
  return png(w, h, out);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const baked = bakeForest();
  const { gum, conifer, garden, scrub, mask } = baked;
  const rows = (list) => JSON.stringify(list).replace(/\],\[/g, '],\n[');
  writeFileSync(new URL('sutro-forest.json', import.meta.url), `{"description":"Planting of Sutro Tower's hill, Mount Sutro and Twin Peaks. gum: blue gum eucalyptus; conifer: Monterey cypress and pine; garden: small broadleaf yard trees; scrub: coyote brush drifts. Each [x, y, z, height m, seed]. Baked by make-sutro-forest.mjs.",
"attribution":"Ground, roads and footprints: the game's SF world (public/tiles/sf). Outline drawn from the UCSF Mount Sutro Open Space Reserve map and photographs (SOURCES.md).",
"region":${JSON.stringify(REGION)},
"gum":${rows(gum)},
"conifer":${rows(conifer)},
"garden":${rows(garden)},
"scrub":${rows(scrub)}}
`);
  writeFileSync(new URL('sutro-ground.png', import.meta.url), png(mask.width, mask.height, Buffer.from(mask.rgb)));
  const dbg = process.argv.indexOf('--debug');
  if (dbg > 0) writeFileSync(process.argv[dbg + 1], debugPlan(baked));
  console.log(`wrote sutro-forest.json: ${gum.length} gum, ${conifer.length} conifer, ${garden.length} garden, ${scrub.length} scrub; sutro-ground.png ${mask.width} x ${mask.height}`);
}
