// Where the grass blades stand on the park lawns: Golden Gate Park, the Panhandle and Alamo Square.
//
// blades.js draws one shared field of tufts round the viewer. The coastal meadows place theirs from a
// photograph's raster (turf.mjs). A park already knows its lawn exactly (its ground shader draws the
// paths, the litter under the trees and the worn earth from the same data), so here each park is a
// lawn(box): for one 8 m square it gathers the lines that pass near and returns grassAt(x, z) (or null for
// an empty square). grassAt gives null where nothing grows, else the share of tufts, the blade heights and
// the lawn's colour. The blades then stand on the drawn lawn and end where the drawn path begins.
//
// Pure functions on plain arrays (the specs run them in Node). park-blades.js loads the images.
import { CHUNK_M, TUFT_SPACING, TUFT_STRIDE, CHUNK_CELLS, GROUND_LIFT, linear } from './turf.mjs';
import { bounds as panhandleBounds, DATA, PATH_WIDTH, plantTrees, COURTS, PLAYGROUND, MONUMENT, TOILETS } from '../panhandle/site.mjs';
import { parkRing, parkBounds } from '../alamo-square/site.mjs';
import { onFeature, classAt } from '../alamo-square/park-plan.mjs';
import { MASK, KEEP_BELOW, SHADE_BASE, SHADE_SPAN, decodeDistance } from '../ggp-ground/mask-codec.mjs';
import { insidePolygon } from '../ggp-ground/site.mjs';
import { groundNoise, groundFbm } from './park-noise.mjs';
import { mownTone } from './mown-lawn.mjs';
export { groundNoise, groundFbm };

/** A park's lawn data loads when the viewer is this near its bounds. */
export const LAWN_REACH_M = 250;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

function tuftHash(ix, iz, salt) {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iz | 0, 0x165667b1) ^ Math.imul(salt, 0x9e3779b9);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const segmentDistance = (x, z, s) => {
  const dx = s[2] - s[0], dz = s[3] - s[1], l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? clamp01(((x - s[0]) * dx + (z - s[1]) * dz) / l2) : 0;
  return Math.hypot(x - s[0] - dx * t, z - s[1] - dz * t);
};
/** Lines as segments [ax, az, bx, bz, half width], and the ones that can matter inside a box. */
const segments = (lines) => lines.flatMap(({ points, half }) => points.slice(1).map((b, i) => [points[i][0], points[i][1], b[0], b[1], half]));
const within = (list, [x0, z0, x1, z1], reach) => list.filter((s) => Math.min(s[0], s[2]) - s[4] - reach < x1 && Math.max(s[0], s[2]) + s[4] + reach > x0 && Math.min(s[1], s[3]) - s[4] - reach < z1 && Math.max(s[1], s[3]) + s[4] + reach > z0);
/** Distance to the nearest line's edge, no more than `far`. */
const edgeDistance = (list, x, z, far) => { let d = far; for (const s of list) d = Math.min(d, segmentDistance(x, z, s) - s[4]); return d; };
/** An inside test for one box: a single answer when the outline does not pass through it. */
const outlineOf = (ring) => ({ ring, sides: segments([{ points: [...ring, ring[0]], half: 0 }]) });
function insideBox({ ring, sides }, box) {
  const [x0, z0, x1, z1] = box;
  if (within(sides, box, 0).length) {
    // Only the sides beside the box can be crossed by a ray to the east from inside it.
    const beside = sides.filter((s) => Math.min(s[1], s[3]) <= z1 && Math.max(s[1], s[3]) >= z0);
    return (x, z) => {
      let inside = false;
      for (const [ax, az, bx, bz] of beside) if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
      return inside;
    };
  }
  const answer = insidePolygon((x0 + x1) / 2, (z0 + z1) / 2, ring);
  return () => answer;
}

/** One 8 m chunk of tufts of a lawn: the layout and rank order of turf.mjs chunkTufts. */
export function parkTufts(lawn, cx, cz, ground) {
  const out = [], ox = cx * CHUNK_CELLS, oz = cz * CHUNK_CELLS, grassAt = lawn([cx * CHUNK_M, cz * CHUNK_M, (cx + 1) * CHUNK_M, (cz + 1) * CHUNK_M]);
  if (!grassAt) return new Float32Array(0);
  for (let j = 0; j < CHUNK_CELLS; j++) for (let i = 0; i < CHUNK_CELLS; i++) {
    const gx = ox + i, gz = oz + j;
    const x = (gx + tuftHash(gx, gz, 1)) * TUFT_SPACING, z = (gz + tuftHash(gx, gz, 2)) * TUFT_SPACING;
    const g = grassAt(x, z);
    if (!g || tuftHash(gx, gz, 3) >= g.share) continue;
    out.push([
      x, ground(x, z) + GROUND_LIFT + (g.lift ?? 0), z, tuftHash(gx, gz, 5) * Math.PI * 2,
      mix(g.low, g.high, Math.pow(tuftHash(gx, gz, 4), 0.8)) * (0.75 + 0.25 * g.share),
      0.014 + 0.011 * tuftHash(gx, gz, 6), tuftHash(gx, gz, 7), (tuftHash(gx, gz, 8) - 0.5) * 0.7,
      // A negative red tells the blade shader that this is the drawn lawn's own colour (blades.js).
      -g.color[0], g.color[1], g.color[2],
    ]);
  }
  out.sort((a, b) => a[6] - b[6]);
  const data = new Float32Array(out.length * TUFT_STRIDE);
  out.forEach((t, k) => data.set(t, k * TUFT_STRIDE));
  return data;
}

/** A site for blades.js addSite: { site: { id }, bounds, tufts(cx, cz, ground) }. */
export const parkRaster = (id, bounds, lawn) => ({ site: { id }, bounds, tufts: (cx, cz, ground) => parkTufts(lawn, cx, cz, ground) });

// ---------------------------------------------------------------------------------- Golden Gate Park

/** Blades keep this far from a drive's asphalt: the drawn kerb and the walk behind it. */
export const DRIVE_CLEAR = 3.4;
export const GGP_BOUNDS = Object.freeze([MASK.x0, MASK.z0, MASK.x1, MASK.z1]);

/**
 * maskAt(x, z) gives the park ground mask's [r, g, b] bytes there (mask-codec.mjs), or null while it
 * loads. The colours and the patches repeat the drawn lawn (ground-material.js LAWN_GLSL).
 */
export function goldenGateGrass({ maskAt, outline, drives: lines }) {
  const all = segments(lines), edge = outlineOf(outline);
  return (box) => {
    const inside = insideBox(edge, box), drives = within(all, box, DRIVE_CLEAR);
    return (x, z) => {
      const m = maskAt(x, z);
      if (!m || m[2] < KEEP_BELOW + 9) return null;
      const path = Math.min(decodeDistance(m[0]), decodeDistance(m[1])), shade = clamp01((m[2] - SHADE_BASE) / SHADE_SPAN);
      if (path < 0.12 || shade > 0.6) return null;
      if (!inside(x, z) || edgeDistance(drives, x, z, DRIVE_CLEAR) < DRIVE_CLEAR) return null;
      const n1 = groundFbm(x * 0.045, z * 0.045), n2 = groundFbm(x * 0.21 + 3.1, z * 0.21 + 3.1);
      const rough = smooth(0.55, 0.78, n1 + 0.35 * shade) * smooth(3, 5, path);
      const t = smooth(0.3, 0.75, n1), k = 0.42 * smooth(0.5, 0.78, groundFbm(x * 0.075 + 9, z * 0.075 + 9)), s = smooth(0.35, 0.8, n2);
      const lawn = [mix(0.046, 0.086, t), mix(0.143, 0.194, t), mix(0.03, 0.035, t)], tall = [mix(0.11, 0.17, s), mix(0.17, 0.19, s), mix(0.04, 0.06, s)], straw = [0.2, 0.19, 0.068];
      return {
        share: (1 - smooth(0.15, 0.6, shade)) * mix(0.35, 1, smooth(0.12, 0.7, path)) * (1 - 0.35 * k),
        low: mix(0.05, 0.09, rough), high: mix(0.13, 0.28, rough), lift: 0.05,
        color: lawn.map((c, i) => mix(mix(c, tall[i], rough), straw[i], k)),
      };
    };
  };
}

// ---------------------------------------------------------------------------------------- Panhandle

export const PANHANDLE_BOUNDS = Object.freeze(panhandleBounds());
/** The lawn round the old trees, thinning to the bare earth that panhandle/index.js paints at each trunk. */
export function panhandleGrass() {
  const base = [0x5a, 0x8a, 0x39].map((v) => linear(v / 255));
  const trees = plantTrees().map(([x, z, , height]) => [x, z, height > 18 ? 3.2 + height * 0.045 : 1.6 + height * 0.05]);
  const paved = [...COURTS.map((c) => c.ring), PLAYGROUND.ring].map(outlineOf), edge = outlineOf(DATA.outline);
  const paths = segments(DATA.paths.map((p) => ({ points: p.points, half: PATH_WIDTH[p.kind] / 2 }))), roads = segments(DATA.roads.map((r) => ({ points: r.points, half: r.half + r.walk })));
  return (box) => {
    const inside = insideBox(edge, box), courts = paved.map((court) => insideBox(court, box)), nearPaths = within(paths, box, 0.9), nearRoads = within(roads, box, 0.4);
    const nearTrees = trees.filter(([x, z, bare]) => x > box[0] - bare * 1.5 && x < box[2] + bare * 1.5 && z > box[1] - bare * 1.5 && z < box[3] + bare * 1.5);
    return (x, z) => {
      // The bare earth round the trunks takes most of the ground, and it is the quickest to test.
      let share = 1;
      for (const [tx, tz, bare] of nearTrees) share *= smooth(bare * 0.55, bare * 1.5, Math.hypot(x - tx, z - tz));
      if (share < 0.03) return null;
      if (!inside(x, z) || courts.some((on) => on(x, z)) || edgeDistance(nearRoads, x, z, 0.4) < 0.4) return null;
      if (Math.hypot(x - MONUMENT.x, z - MONUMENT.z) < MONUMENT.plaza + 0.4 || Math.hypot(x - TOILETS.x, z - TOILETS.z) < 6) return null;
      const path = edgeDistance(nearPaths, x, z, 0.9);
      if (path < 0.15) return null;
      share *= mix(0.3, 1, smooth(0.15, 0.9, path));
      const dry = smooth(0.45, 0.72, groundFbm(x * 0.09 + 4, z * 0.09 + 4)), tone = 0.86 + 0.28 * groundNoise(x * 0.6, z * 0.6);
      return { share, low: 0.05, high: mix(0.13, 0.18, dry), lift: 0.05, color: [mix(base[0], 0.24, 0.5 * dry) * tone, base[1] * tone, base[2] * tone] };
    };
  };
}

// ------------------------------------------------------------------------------------- Alamo Square

export const ALAMO_BOUNDS = Object.freeze(parkBounds().map((v, i) => (i < 2 ? Math.floor(v) : Math.ceil(v))));
/**
 * classes: the survey's ground classes (park-classes.png: 1 turf, 2 path, 4 bare, 5 grove floor).
 * trunks: [x, z, radius] of each tree's lower wood; the survey sees the crown, not the trunk.
 */
export function alamoGrass({ survey, classes, trunks = [] }) {
  const edge = outlineOf(parkRing()), cell = survey.grid.cell;
  return (box) => {
    const inside = insideBox(edge, box);
    const nearTrunks = trunks.filter(([x, z, r]) => x > box[0] - r && x < box[2] + r && z > box[1] - r && z < box[3] + r);
    return (x, z) => {
      if (!inside(x, z) || classAt(survey, classes, x, z) !== 1 || onFeature(x, z, 0.5)) return null;
      if (nearTrunks.some(([tx, tz, r]) => Math.hypot(x - tx, z - tz) < r)) return null;
      let open = 0;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (classAt(survey, classes, x + dx * cell, z + dz * cell) === 1) open++;
      const dry = smooth(0.4, 0.7, groundFbm(x * 0.12, z * 0.12)), tone = 0.86 + 0.28 * groundNoise(x * 0.6 + 7, z * 0.6);
      return { share: open === 4 ? 1 : 0.3 + 0.12 * open, low: 0.05, high: mix(0.13, 0.18, dry), lift: 0.03, color: [mix(0.066, 0.13, dry) * tone, mix(0.165, 0.18, dry) * tone, mix(0.045, 0.05, dry) * tone] };
    };
  };
}

// ------------------------------------------------------------------------- every other lawn of the city

/** Drawn elsewhere, with their own blades: the parks above and the photographed coast. */
const keptOut = (boxes, x, z) => boxes.some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1);
/**
 * lawnTest(box): the city's own inside test for that box (GrassLayer.lawnTest in src/render/grass.ts), or
 * null where it has no lawn. The turf there takes its color from mownTone, so the blades do too.
 */
export function cityGrass({ lawnTest, except = [] }) {
  const color = [0, 0, 0];
  return (box) => {
    if (except.some(([x0, z0, x1, z1]) => box[0] >= x0 && box[2] <= x1 && box[1] >= z0 && box[3] <= z1)) return null;
    const on = lawnTest(box);
    if (!on) return null;
    return (x, z) => {
      if (keptOut(except, x, z) || !on(x, z)) return null;
      const patchy = groundNoise(x * 0.17 + 5, z * 0.17 + 5), k = 0.84 + 0.32 * patchy;
      mownTone(x, z, color);
      return { share: 0.82 + 0.18 * patchy, low: 0.035, high: 0.075 + 0.05 * patchy, lift: 0, color: [color[0] * k, color[1] * k, color[2] * k] };
    };
  };
}
