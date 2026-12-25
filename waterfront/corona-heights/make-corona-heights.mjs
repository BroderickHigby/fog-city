// Bakes Corona Heights: ground.png (where its open ground is: inside the outline, off the streets and the houses),
// hill.json (chert outcrops and scrub) and trees.json (rows of the city's tree table, world.mjs).
//
//   node waterfront/corona-heights/make-corona-heights.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { buildWorld, meshGroundHeight } from '../../src/sim/world.ts';
import { encodePng } from '../../scripts/qa/waterfront/postcards/png.mjs';
import { groundNoise } from '../landscape/park-noise.mjs';
import { bakeRocks } from '../wild-hill/bake.mjs';
import { hash, inside, smooth } from '../wild-hill/rules.mjs';
import { BOUNDS, CRAGS, MASK_M, OUTLINE, PEAKS, maskReader, openGround, trailEdge } from './plan.mjs';

const WALK_M = 3.7, HOUSE_M = 0.8;
const round = (v) => Math.round(v * 100) / 100;

function segment(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}
const ringOf = (flat) => (Array.isArray(flat[0]) ? flat : Array.from({ length: flat.length / 2 }, (_, i) => [flat[i * 2], flat[i * 2 + 1]]));
const edgeOf = (ring, x, z) => { let d = Infinity; ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length]; d = Math.min(d, segment(x, z, a[0], a[1], b[0], b[1])); }); return inside(ring, x, z) ? d : -d; };

/** The ground picture: red 255 on open ground, 0 on streets, walks, houses and outside, soft over one meter. */
export function bakeMask(tiles, roads) {
  const near = (p) => p[0] > BOUNDS[0] - 40 && p[0] < BOUNDS[2] + 40 && p[1] > BOUNDS[1] - 40 && p[1] < BOUNDS[3] + 40;
  const houses = tiles.flatMap((t) => t.buildings).map((b) => ringOf(b.footprint)).filter((r) => r.some(near));
  const lines = roads.flatMap((e) => e.points.slice(1).map((b, i) => [...e.points[i], ...b, e.widthM / 2 + WALK_M])).filter(([ax, az, bx, bz]) => near([ax, az]) || near([bx, bz]));
  const width = Math.round((BOUNDS[2] - BOUNDS[0]) / MASK_M), height = Math.round((BOUNDS[3] - BOUNDS[1]) / MASK_M), data = new Uint8Array(width * height * 4);
  for (let k = 0; k < height; k++) for (let i = 0; i < width; i++) {
    const x = BOUNDS[0] + (i + 0.5) * MASK_M, z = BOUNDS[1] + (k + 0.5) * MASK_M;
    let d = edgeOf(OUTLINE, x, z);
    if (d > -1) for (const [ax, az, bx, bz, half] of lines) d = Math.min(d, segment(x, z, ax, az, bx, bz) - half);
    if (d > -1) for (const r of houses) if (Math.abs(r[0][0] - x) < 90 && Math.abs(r[0][1] - z) < 90) d = Math.min(d, -edgeOf(r, x, z) - HOUSE_M);
    data.set([Math.round(255 * Math.max(0, Math.min(1, d + 0.5))), 0, 255, 255], (k * width + i) * 4);
  }
  return { width, height, data };
}

/** Coyote brush and toyon [x, ground y, z, height, seed]: thick on the north side and by the houses, none on the crest. */
export function bakeScrub(height, maskAt, rocks) {
  const out = [], STEP = 3.4;
  for (let k = Math.floor(BOUNDS[1] / STEP); k * STEP < BOUNDS[3]; k++) for (let i = Math.floor(BOUNDS[0] / STEP); i * STEP < BOUNDS[2]; i++) {
    const x = (i + hash(i, k, 21)) * STEP, z = (k + hash(i, k, 22)) * STEP;
    if (!openGround(maskAt, x, z, 2.2) || [[2, 0], [-2, 0], [0, 2], [0, -2]].some(([a, b]) => (maskAt(x + a, z + b)?.[0] ?? 0) < 200)) continue;
    const north = smooth(-0.05, 0.3, (height(x, z + 4) - height(x, z - 4)) / 8), crest = 1 - smooth(22, 55, Math.hypot(x - PEAKS[0][0], z - PEAKS[0][1]));
    const rim = [0, 1, 2, 3, 4, 5, 6, 7].some((a) => (maskAt(x + Math.cos(a * Math.PI / 4) * 9, z + Math.sin(a * Math.PI / 4) * 9)?.[0] ?? 0) < 120) ? 0.35 : 0;
    const drift = smooth(0.48, 0.72, groundNoise(x * 0.05 + 17, z * 0.05 + 4));
    if (hash(i, k, 23) > (0.62 * drift * (0.35 + 0.65 * north) + rim * drift) * (1 - crest)) continue;
    if (rocks.some((r) => Math.hypot(r[0] - x, r[2] - z) < r[3] * 1.3 + 0.8)) continue;
    out.push([round(x), round(height(x, z)), round(z), round(0.8 + 1.3 * hash(i, k, 24) ** 1.4), out.length % 97]);
  }
  return out;
}

/** Pines and cypresses round the museum, oaks along States Street and behind the houses: [id, x, z, form, height, width]. */
const GROVES = [[-3968, 3452, 16, 5, 3], [-3890, 3432, 22, 9, 3], [-3880, 3478, 20, 8, 3], [-3930, 3512, 40, 16, 2], [-3966, 3526, 24, 8, 2], [-3862, 3528, 20, 7, 3], [-3852, 3372, 24, 7, 2], [-4060, 3292, 26, 8, 2], [-3990, 3278, 22, 7, 2], [-4128, 3370, 18, 4, 3], [-3816, 3450, 22, 6, 2]];
export function bakeTrees(height, maskAt, rocks) {
  const rows = [];
  GROVES.forEach(([gx, gz, reach, count, form], g) => {
    for (let n = 0, made = 0; n < 400 && made < count; n++) {
      const a = hash(n, g, 31) * Math.PI * 2, r = reach * Math.sqrt(hash(n, g, 32)), x = gx + Math.cos(a) * r, z = gz + Math.sin(a) * r;
      const clear = [0, 1, 2, 3, 4, 5].every((s) => (maskAt(x + Math.cos(s * Math.PI / 3) * 3.4, z + Math.sin(s * Math.PI / 3) * 3.4)?.[0] ?? 0) > 200);
      if (!clear || !openGround(maskAt, x, z, 1.6) || rows.some((t) => Math.hypot(t[1] - x, t[2] - z) < 5) || rocks.some((q) => Math.hypot(q[0] - x, q[2] - z) < q[3] * 1.3 + 1)) continue;
      const tall = (form === 3 ? 11 : 6.5) * (0.8 + 0.5 * hash(n, g, 33));
      rows.push([867000000 + rows.length, round(x), round(z), form, round(tall), round(form === 3 ? tall * 0.55 : tall * 1.05)]); made++;
    }
  });
  return rows;
}

export function bakeAll(height, maskAt) {
  const crags = CRAGS.map(([x, z, r, tall, turn, shape]) => [x, round(height(x, z)), z, r, tall, turn, shape]);
  const rocks = [...crags, ...bakeRocks({ bounds: BOUNDS, peaks: PEAKS, openGround, trailEdge }, height, maskAt, (x, z, r) => CRAGS.every((c) => Math.hypot(c[0] - x, c[1] - z) > (c[2] + r) * 1.1))];
  return { rocks, scrub: bakeScrub(height, maskAt, rocks), trees: bakeTrees(height, maskAt, rocks) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const read = (path) => readFileSync(new URL('../../public/tiles/sf/' + path, import.meta.url));
  const { tiles } = decodeColliderPack(new Uint8Array(read('world.colliders.bin'))), world = buildWorld(tiles);
  const mask = bakeMask(tiles, JSON.parse(read('roads.json')).edges);
  writeFileSync(new URL('./ground.png', import.meta.url), encodePng(mask));
  const { rocks, scrub, trees } = bakeAll((x, z) => meshGroundHeight(world, x, z), maskReader(mask.data, mask.width)), lines = (list) => list.map((r) => JSON.stringify(r)).join(',\n');
  writeFileSync(new URL('./hill.json', import.meta.url), `{"about":"Corona Heights. rocks: chert outcrops [x, ground y, z, radius, height, turn, shape]. scrub: [x, ground y, z, height, seed]. Baked by make-corona-heights.mjs.","rocks":[\n${lines(rocks)}\n],"scrub":[\n${lines(scrub)}\n]}\n`);
  writeFileSync(new URL('./trees.json', import.meta.url), `{"source":"waterfront/corona-heights/make-corona-heights.mjs: places by rule, not surveyed","forms":["upright-broadleaf","spreading-broadleaf","conifer"],"rows":[\n${lines(trees)}\n]}\n`);
  console.log(rocks.length, 'rocks,', scrub.length, 'bushes,', trees.length, 'trees');
}
