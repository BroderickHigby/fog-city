// The graded ground of Marine Drive: one shipped 10 m tile heightfield in, the same tile on a
// 2.5 m lattice out, with the road bench cut and filled to the baked profile (profile.json).
// Pure and deterministic: the sim (world.mjs) and the renderer (city.js) run the same function
// on the same shipped field and get the same numbers.
//
// The 2.5 m lattice samples the shipped 10 m surface exactly: it uses the same anti-diagonal
// split (heightOnField), and every 10 m triangle is a union of 2.5 m ones. So the tile is
// unchanged wherever the correction does not reach, to floating-point precision.
//
// Cross-section, Marine Dr (left of travel is south, the bluff; travel is east to west). The
// 3DEP DEM shows the bluff rising about 6 m left of the centre line and the sea wall dropping
// about 10 m right of it; the section keeps that bench with a small setback on the bluff side:
//   |d| <= 5.5 m                 the 11 m carriageway, flat across at the profile height
//   left:  5.5 .. 7.5 m          a 2 m shoulder at the same height
//          7.5 .. 14.5 m         the bluff toe: the ground eases up into the shipped bluff
//   right: 5.5 .. 8.5 m          a 3 m sea-wall walk at the same height
//          8.5 .. 14.5 m         the bank eases back to the shipped ground (water stays water)
// Long Ave, junction to Lincoln Blvd: 1.5 m shoulders, a 7 m toe, handing back to the shipped
// ground over its last 25 m below Lincoln Blvd.
// Both ends of Marine Dr fade over 15 m past the line. The ground under the kept building
// footprints never moves; around them a 3.6 to 6.5 m apron eases into the grade (2.5 m where a
// carriageway runs against the wall), so no surveyed base moves.
import { heightOnField } from '../../src/sim/world.ts';
import { MARINE_LINE, LONG_LINE, arcLengths, project, smoothstep, profileAt } from './corridor.mjs';
import baked from './profile.json' with { type: 'json' };
import { runSteps } from '../air-perf/steps.mjs';

export const FINE_M = 2.5;
const SUB = 4; // 10 m / 2.5 m
/** The shipped tiles the correction can reach (checked by the spec against the full grade). */
export const TILES = Object.freeze(['t-14_-3', 't-14_-4', 't-15_-3', 't-15_-4']);

export const SECTION = Object.freeze({
  marine: Object.freeze({ half: 5.5, left: Object.freeze({ flat: 2, ease: 7 }), right: Object.freeze({ flat: 3, ease: 6 }), endFade: 15 }),
  long: Object.freeze({ half: 5.5, left: Object.freeze({ flat: 1.5, ease: 7 }), right: Object.freeze({ flat: 1.5, ease: 7 }), topFade: 25, startFade: 10 }),
  /** Ground at or below this is open water (src/render/tile-streamer.ts dropWaterTriangles). */
  waterY: 0.02,
  /** Kept footprints hold their ground out to the first metre value, easing to the grade by the second (a 2.5 m cell's diagonal is 3.54 m). */
  buildingApron: Object.freeze([3.6, 6.5]),
});

/**
 * Footprints whose shipped ground is kept off the carriageway (DataSF Building Footprints
 * ynuv-fyni, as the colliders carry them, to cm): the Coast Guard station buildings at the Long
 * Ave junction, the small building in the Fort Point lot, and the Fort Point footprint.
 */
export const KEPT_FOOTPRINTS = Object.freeze({
  '201006.0000856': [[-7312.13,-1705.98],[-7321.01,-1699.98],[-7332.63,-1705.76],[-7336.8,-1705.62],[-7372.61,-1681.47],[-7381.33,-1686.52],[-7385.33,-1685.28],[-7388.67,-1678.07],[-7387.53,-1674.17],[-7378.11,-1669.61],[-7375.36,-1630.42],[-7370.02,-1627.88],[-7311.4,-1666.96],[-7313.13,-1688.43],[-7304.25,-1694.45],[-7303.43,-1698.42],[-7308.18,-1705.34]],
  '201006.0157121': [[-7283.46,-1581.25],[-7287.1,-1590.73],[-7293.02,-1588.46],[-7289.39,-1578.98]],
  '201006.0015162': [[-6772.6,-1432.27],[-6796.24,-1422.59],[-6792.28,-1412.94],[-6768.64,-1422.61]],
  '201006.0021607': [[-6830.73,-1450.92],[-6827.89,-1455.6],[-6846.92,-1467.16],[-6851.58,-1459.49],[-6829.59,-1446.11],[-6827.76,-1449.1]],
  '201006.0112737': [[-6814.26,-1445.67],[-6818.23,-1439.19],[-6805.8,-1431.59],[-6801.83,-1438.08]],
  '201006.0112740': [[-6808.97,-1454.56],[-6812.94,-1448.07],[-6800.51,-1440.48],[-6796.54,-1446.96]],
  '201006.0158319': [[-6817.5,-1420.13],[-6821.92,-1416.35],[-6815.35,-1408.68],[-6810.94,-1412.46]],
  '201006.0161347': [[-6816.44,-1451.9],[-6822.4,-1442.07],[-6819.05,-1440.05],[-6813.1,-1449.87]],
});

/** On a carriageway, the grade eases into a kept footprint's ground over this many metres. */
const PAVED_APRON = 2.5;
/** The weight a corridor keeps on another street's carriageway (relative to 1 on its own). */
const PAVED_SHARE = 0.04;

const marine = { points: MARINE_LINE, cum: arcLengths(MARINE_LINE), profile: { step: baked.stepM, heights: baked.marine }, ...SECTION.marine };
const long = { points: LONG_LINE, cum: arcLengths(LONG_LINE), profile: { step: baked.stepM, heights: baked.long }, ...SECTION.long };

// Most samples in these four tiles are nowhere near either road. Bound each
// road segment in horizontal strips, padding enough for both the bank and
// the end fade. Inside these conservative bounds use the original projection.
const STRIP_HEIGHT = 16;
function influenceStrips(corridor) {
  const { half, left, right, points } = corridor;
  const pad = half + Math.max(left.flat + left.ease, right.flat + right.ease) +
    Math.max(corridor.endFade ?? 0, corridor.startFade ?? 0, 2);
  const strips = new Map();
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i];
    const low = Math.min(ax, bx) - pad, high = Math.max(ax, bx) + pad;
    for (let row = Math.floor((Math.min(az, bz) - pad) / STRIP_HEIGHT);
         row <= Math.floor((Math.max(az, bz) + pad) / STRIP_HEIGHT); row++) {
      const span = strips.get(row);
      strips.set(row, span ? [Math.min(low, span[0]), Math.max(high, span[1])] : [low, high]);
    }
  }
  return strips;
}
const corridors = [marine, long].map(corridor => ({corridor, strips: influenceStrips(corridor)}));

/** Distance from (x, z) to a polygon: 0 inside. */
export function polygonDistance(ring, x, z) {
  let inside = false, best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j], [bx, bz] = ring[i];
    if ((bz > z) !== (az > z) && x < ((ax - bx) * (z - bz)) / (az - bz) + bx) inside = !inside;
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(ax + t * dx - x, az + t * dz - z));
  }
  return inside ? 0 : best;
}
const footprints = Object.values(KEPT_FOOTPRINTS).map((ring) => {
  const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
  return { ring, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] };
});

/** How much of the graded height applies at |d| on one side: 1 on the flat, easing to 0. */
const across = (side, half, d) => 1 - smoothstep(half + side.flat, half + side.flat + side.ease, d);

/**
 * The corridors' graded height and weight at (x, z): {y, w, flat} (w 0: no change). `ground` is
 * the shipped height there. Exported for the spec and the probes.
 */
export function gradeAt(x, z, ground) {
  let wSum = 0, ySum = 0, wMax = 0, flat = false, paved = false, marineOwn = 0;
  const row = Math.floor(z / STRIP_HEIGHT);
  for (const {corridor: c, strips} of corridors) {
    const span = strips.get(row);
    if (!span || x < span[0] || x > span[1]) continue;
    const p = project(c.points, c.cum, x, z);
    const side = p.d >= 0 ? c.left : c.right, ad = Math.abs(p.d);
    // How much this point is the street's own carriageway and shoulder (1) rather than its toe (0).
    let own = (1 - smoothstep(c.half, c.half + side.flat, ad)) * (1 - smoothstep(0, 2, p.beyond));
    if (c === marine) marineOwn = own;
    // Marine Dr is the through street: on its carriageway and shoulder Long Ave takes its height.
    else own *= 1 - 0.96 * marineOwn;
    let w = across(side, c.half, ad);
    if (w <= 0) continue;
    if (c === marine) w *= 1 - smoothstep(0, c.endFade, p.beyond);
    else {
      // Long Ave starts inside Marine Dr's corridor; it hands over there and fades up the bluff.
      if (p.beyond > 0 && p.s === 0) w *= 1 - smoothstep(0, c.startFade, p.beyond);
      // Up the bluff it hands back to the shipped ground over the last topFade metres to Lincoln Blvd.
      w *= 1 - smoothstep(c.cum.at(-1) - c.topFade, c.cum.at(-1), p.s);
    }
    if (w <= 0) continue;
    const y = profileAt(c.profile, Math.min(p.s, c.cum.at(-1)));
    // Open water past the shoulder stays water: the sea wall is the shore line's job.
    if (ground <= SECTION.waterY && ad > c.half + side.flat) continue;
    if (ad <= c.half + side.flat && p.beyond === 0) flat = true;
    if (ad <= c.half && p.beyond === 0) paved = true;
    // Where corridors overlap, a street's own carriageway and shoulder set the height; another
    // street's toe or bank only shares it at PAVED_SHARE.
    const share = own + PAVED_SHARE;
    wSum += w * share; ySum += w * share * y; wMax = Math.max(wMax, w);
  }
  if (wMax <= 0) return { y: ground, w: 0, flat: false };
  // A kept footprint holds its ground and an apron. Where the DataSF line puts a carriageway
  // against the wall (Long Ave at the Coast Guard sheds), the road keeps its grade to within
  // PAVED_APRON of the footprint; the ground under the building is never moved.
  let keep = 1;
  const [a0, a1] = paved ? [0, PAVED_APRON] : SECTION.buildingApron;
  for (const f of footprints) {
    if (x < f.box[0] - a1 || z < f.box[1] - a1 || x > f.box[2] + a1 || z > f.box[3] + a1) continue;
    const d = polygonDistance(f.ring, x, z);
    keep = Math.min(keep, d <= 0 ? 0 : smoothstep(a0, a1, d));
  }
  const w = wMax * keep;
  return { y: ground + w * (ySum / wSum - ground), w, flat: flat && keep === 1 };
}

/**
 * The graded 2.5 m field for one shipped tile field, or null when the tile is not one the
 * correction reaches (the input is never changed). Also returns the 10 m cells it changed.
 */
export function gradeField(tileId, field) { return runSteps(gradeFieldSteps(tileId, field)); }
export function* gradeFieldSteps(tileId, field) {
  if (!TILES.includes(tileId) || !field || field.cellSizeM !== FINE_M * SUB) return null;
  return yield* refineStreetFieldSteps(field, gradeAt);
}

/**
 * Rebuild only the changed ground cells using the same lattice as drawn pavement. `grade(x, z, surveyed height, column, row)`
 * gives { y }, the height a node of the finer lattice gets.
 */
export function refineStreetField(field, grade, spacing = FINE_M) { return runSteps(refineStreetFieldSteps(field, grade, spacing)); }
/** Nodes of the finer lattice between two pauses. */
const NODES_A_STEP = 8000;
/** The same, some rows at a time: the rest of the city comes while one drives (air-perf/steps.mjs). */
export function* refineStreetFieldSteps(field, grade, spacing = FINE_M) {
  const subdivisions = field.cellSizeM / spacing;
  if (!Number.isInteger(subdivisions) || subdivisions < 1) throw new RangeError('Pavement spacing must divide the original terrain cell.');
  const nx = (field.nx - 1) * subdivisions + 1, nz = (field.nz - 1) * subdivisions + 1;
  const heights = new Array(nx * nz), water = field.water ? new Uint8Array(nx * nz) : null;
  const changed = new Set();
  let moved = 0, maxCut = 0, maxFill = 0;
  const column = water && Array.from({ length: nx }, (_, i) => Math.min(field.nx - 1, Math.floor(i / subdivisions + 0.5)));
  // The surveyed height of every node as heightOnField gives it (src/sim/world.ts), but its column is looked up once and not for each row.
  const from = field.heights, xs = new Float64Array(nx), cx = new Int32Array(nx), tx = new Float64Array(nx);
  for (let i = 0; i < nx; i++) {
    xs[i] = field.x0 + i * spacing;
    const fx = (xs[i] - field.x0) / field.cellSizeM;
    cx[i] = Math.min(Math.floor(fx), field.nx - 2);
    tx[i] = fx - cx[i];
  }
  // (a row is a function of its own: a loop inside of a function that pauses runs only half as fast)
  const gradeRow = (k) => {
    const z = field.z0 + k * spacing, fz = (z - field.z0) / field.cellSizeM, cz = Math.min(Math.floor(fz), field.nz - 2), tz = fz - cz;
    const row = water && Math.min(field.nz - 1, Math.floor(k / subdivisions + 0.5)) * field.nx;
    for (let i = 0; i < nx; i++) {
      const at = cz * field.nx + cx[i], u = tx[i];
      const h00 = from[at] ?? 0, h10 = from[at + 1] ?? 0, h01 = from[at + field.nx] ?? 0, h11 = from[at + field.nx + 1] ?? 0;
      const base = u === 1 ? (tz === 1 ? h11 : h10 + (h11 - h10) * tz) : tz === 1 ? h01 + (h11 - h01) * u
        : u + tz <= 1 ? h00 + (h10 - h00) * u + (h01 - h00) * tz : h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - tz);
      const y = grade(xs[i], z, base, i, k).y;
      heights[k * nx + i] = y;
      if (water) water[k * nx + i] = field.water[row + column[i]];
      const delta = y - base;
      if (!(Math.abs(delta) > 1e-6)) continue;
      moved++;
      maxCut = Math.max(maxCut, -delta); maxFill = Math.max(maxFill, delta);
      // Every 10 m cell this lattice node touches (a node on a cell border touches up to 4).
      const ci1 = Math.floor(i / subdivisions), ck1 = Math.floor(k / subdivisions);
      for (let ci = Math.floor((i - 1e-9) / subdivisions); ci <= ci1; ci++) for (let ck = Math.floor((k - 1e-9) / subdivisions); ck <= ck1; ck++) {
        if (ci >= 0 && ck >= 0 && ci < field.nx - 1 && ck < field.nz - 1) changed.add(ck * (field.nx - 1) + ci);
      }
    }
  };
  for (let k = 0, nodes = 0; k < nz; k++, nodes += nx) {
    if (nodes >= NODES_A_STEP) { nodes = 0; yield; }
    gradeRow(k);
  }
  const out = { x0: field.x0, z0: field.z0, cellSizeM: spacing, nx, nz, heights };
  if (water) out.water = water;
  return { field: out, changed, stats: { moved, maxCut: +maxCut.toFixed(3), maxFill: +maxFill.toFixed(3) } };
}
