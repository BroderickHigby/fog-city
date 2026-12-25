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
import { maskReader } from './mask.mjs';
import { bakeRocks as hillRocks } from '../wild-hill/bake.mjs';
import { BANK_M, inside } from '../wild-hill/rules.mjs';
import { BOUNDS, OUTLINE, PEAKS, openGround, trailEdge } from './plan.mjs';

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

export const bakeRocks = (height, maskAt) => hillRocks({ bounds: BOUNDS, peaks: PEAKS, openGround, trailEdge }, height, maskAt);

if (import.meta.url === `file://${process.argv[1]}`) {
  const world = buildWorld(decodeColliderPack(new Uint8Array(readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url)))).tiles);
  const image = decodePng(readFileSync(new URL('../golden-gate-set/sutro-ground.png', import.meta.url)));
  const height = (x, z) => meshGroundHeight(world, x, z), lines = (list) => list.map((r) => JSON.stringify(r)).join(',\n');
  const rocks = bakeRocks(height, maskReader(image.data, image.width, image.data.length / image.width / image.height));
  const banks = bakeBanks(JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url))).edges, height);
  writeFileSync(new URL('./hill.json', import.meta.url), `{"about":"Twin Peaks. rocks: chert outcrops [x, ground y, z, radius, height, turn, shape]. banks: uphill curb lines [x, z, ux, uz]. Baked by make-twin-peaks.mjs.","rocks":[\n${lines(rocks)}\n],"banks":[\n${lines(banks)}\n]}\n`);
  console.log(rocks.length, 'rocks,', banks.length, 'banks,', banks.reduce((s, b) => s + b.length * 2, 0), 'm');
}
