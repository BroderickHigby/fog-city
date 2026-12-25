// Bakes two lists of Twin Peaks (hill.json). Rocks: chert outcrops in the uphill cuts beside the road, on the two
// summits and on the steepest slopes; the game draws them (index.js) and stops cars at them (site.mjs). Banks: the
// uphill edges of the road, where the real hill comes down to the curb and the street data's sidewalk does not exist.
//
//   node waterfront/twin-peaks/make-twin-peaks.mjs     (after golden-gate-set/make-sutro-forest.mjs)
import { readFileSync, writeFileSync } from 'node:fs';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { buildWorld, meshGroundHeight } from '../../src/sim/world.ts';
import { roadHalfWidth } from '../../src/render/roads.ts';
import { decodePng } from '../../scripts/qa/waterfront/postcards/png.mjs';
import { groundNoise } from '../landscape/park-noise.mjs';
import { maskReader } from './mask.mjs';
import { BANK_M, BOUNDS, OUTLINE, PEAKS, hash, inside, openGround, smooth, trailEdge } from './plan.mjs';

const GRID = 6.5, ROAD_REACH = 15;

const HILL_ROADS = /^(Twin Peaks Blvd|Christmas Tree Point Rd)$/;
/** Runs of curb line with the hill above them: [x, z, ux, uz] every 2 m, u pointing up the hill. */
export function bakeBanks(all, height) {
  const edges = all.filter((e) => e.points.some(([x, z]) => x > BOUNDS[0] - 150 && x < BOUNDS[2] + 150 && z > BOUNDS[1] - 150 && z < BOUNDS[3] + 150));
  const banks = [], round = (v) => Math.round(v * 1000) / 1000;
  for (const e of edges) if (HILL_ROADS.test(e.name ?? '')) {
    const half = roadHalfWidth(e), line = [];
    for (let i = 1; i < e.points.length; i++) {
      const [a, b] = [e.points[i - 1], e.points[i]], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
      for (let k = i > 1 ? 1 : 0; k <= n; k++) line.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    }
    for (const side of [1, -1]) {
      let run = [];
      const end = () => { if (run.length > 8) banks.push(run); run = []; };
      line.forEach(([x, z], i) => {
        const p = line[Math.max(0, i - 2)], q = line[Math.min(line.length - 1, i + 2)], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const ux = -(q[1] - p[1]) / l * side, uz = (q[0] - p[0]) / l * side, at = (d) => [x + ux * (half + d), z + uz * (half + d)];
        // Clear of every other road, junction and crossing: the whole width of the bank stands behind this curb only.
        const free = [0.5, BANK_M / 2, BANK_M + 1].every((d) => edges.every((o) => o === e || o.kind === 'freeway' || o.points.every((b, k) => !k || segment(at(d), o.points[k - 1], b) > roadHalfWidth(o) + 1.5)));
        const up = height(...at(BANK_M)) - height(...at(0));
        // The inside of a hairpin has no room for a bank: its outer edge would fold back.
        const last = run.at(-1), out = at(BANK_M), turns = last && (out[0] - last[0] - last[2] * BANK_M) * uz * side - (out[1] - last[1] - last[3] * BANK_M) * ux * side < 0.4;
        if (turns) end();
        if (up > 0.9 && free && !turns && inside(OUTLINE, ...at(BANK_M))) run.push([...at(0), ux, uz].map(round)); else end();
      });
      end();
    }
  }
  return banks;
}
function segment([x, z], a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}

export function bakeRocks(height, maskAt) {
  const rocks = [];
  for (let k = Math.floor(BOUNDS[1] / GRID); k * GRID < BOUNDS[3]; k++) for (let i = Math.floor(BOUNDS[0] / GRID); i * GRID < BOUNDS[2]; i++) {
    const x = (i + hash(i, k, 11)) * GRID, z = (k + hash(i, k, 12)) * GRID;
    if (!openGround(maskAt, x, z, 2.6)) continue;
    const gx = (height(x + 4, z) - height(x - 4, z)) / 8, gz = (height(x, z + 4) - height(x, z - 4)) / 8, slope = Math.hypot(gx, gz);
    // The nearest pavement, and how far the ground here stands over it.
    let near = ROAD_REACH, rise = 0;
    for (let a = 0; a < 16; a++) for (let d = 1.5; d < near; d += 1.5) {
      const px = x + Math.cos(a * Math.PI / 8) * d, pz = z + Math.sin(a * Math.PI / 8) * d, m = maskAt(px, pz);
      if (m && m[0] < 120) { near = d; rise = height(x, z) - height(px, pz); break; }
    }
    const cut = near < ROAD_REACH && rise > 0.8 && rise / near > 0.2;
    const summit = PEAKS.some(([px, pz]) => Math.hypot(x - px, z - pz) < 30);
    const drift = groundNoise(x * 0.045 + 8, z * 0.045 + 3), chance = cut ? 0.03 + 0.6 * smooth(0.45, 0.8, drift) : summit ? 0.2 : slope > 0.45 ? 0.16 * smooth(0.55, 0.8, drift) : 0;
    if (hash(i, k, 13) >= chance) continue;
    const r = (cut ? 1.3 : 0.8) + (cut ? 1.5 : 1.1) * hash(i, k, 14) ** 1.5, tall = r * (0.75 + 0.5 * hash(i, k, 15));
    if (near < r + 2 || trailEdge(x, z) < r + 0.8) continue;
    // Its long side lies across the slope, as the beds crop out.
    const turn = Math.atan2(-gz, gx) + Math.PI / 2 + (hash(i, k, 16) - 0.5) * 0.7;
    rocks.push([x, height(x, z), z, r, tall, turn].map((v) => Math.round(v * 100) / 100).concat(Math.floor(hash(i, k, 17) * 4)));
  }
  return rocks;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const world = buildWorld(decodeColliderPack(new Uint8Array(readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url)))).tiles);
  const image = decodePng(readFileSync(new URL('../golden-gate-set/sutro-ground.png', import.meta.url)));
  const height = (x, z) => meshGroundHeight(world, x, z), lines = (list) => list.map((r) => JSON.stringify(r)).join(',\n');
  const rocks = bakeRocks(height, maskReader(image.data, image.width, image.data.length / image.width / image.height));
  const banks = bakeBanks(JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url))).edges, height);
  writeFileSync(new URL('./hill.json', import.meta.url), `{"about":"Twin Peaks. rocks: chert outcrops [x, ground y, z, radius, height, turn, shape]. banks: uphill curb lines [x, z, ux, uz]. Baked by make-twin-peaks.mjs.","rocks":[\n${lines(rocks)}\n],"banks":[\n${lines(banks)}\n]}\n`);
  console.log(rocks.length, 'rocks,', banks.length, 'banks,', banks.reduce((s, b) => s + b.length * 2, 0), 'm');
}
