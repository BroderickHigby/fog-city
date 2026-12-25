// Corona Heights: dry grass, red-brown rock and worn trails on the real ground data, seen from the streets round it,
// and nothing on a street, a sidewalk or a house.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import data from './hill.json' with { type: 'json' };
import trees from './trees.json' with { type: 'json' };
import { decodePng } from '../../scripts/qa/waterfront/postcards/png.mjs';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { buildWorld, circleBlocked, meshGroundHeight } from '../../src/sim/world.ts';
import { addColliders } from '../city-surfaces/bridge-gates.mjs';
import { roadHalfWidth } from '../../src/render/roads.ts';
import { BOUNDS, CLUMP_CELL, CRAGS, PEAKS, TRAILS, clumpsOf, dryness, maskReader, openGround, smoothLine, trailEdge } from './plan.mjs';
import { bakeAll, bakeMask } from './make-corona-heights.mjs';
import { rockColliders } from './site.mjs';
import { trailGeometry, trailSteps } from '../wild-hill/index.js';

const read = (path) => readFileSync(new URL('../../public/tiles/sf/' + path, import.meta.url));
const { tiles } = decodeColliderPack(new Uint8Array(read('world.colliders.bin')));
const roads = JSON.parse(read('roads.json')).edges;
const plain = buildWorld(tiles), world = buildWorld(addColliders(tiles, rockColliders()));
const height = (x, z) => meshGroundHeight(plain, x, z);
const image = decodePng(readFileSync(new URL('./ground.png', import.meta.url)));
const maskAt = maskReader(image.data, image.width, image.data.length / image.width / image.height);
const segments = roads.flatMap((e) => e.points.slice(1).map((b, i) => [e.points[i], b, roadHalfWidth(e)])).filter(([a]) => a[0] > BOUNDS[0] - 200 && a[0] < BOUNDS[2] + 200 && a[1] > BOUNDS[1] - 200 && a[1] < BOUNDS[3] + 200);
const roadGap = (x, z) => Math.min(...segments.map(([a, b, half]) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) - half;
}));
const clumps = [];
for (let cx = Math.floor(BOUNDS[0] / CLUMP_CELL); cx * CLUMP_CELL < BOUNDS[2]; cx++) for (let cz = Math.floor(BOUNDS[1] / CLUMP_CELL); cz * CLUMP_CELL < BOUNDS[3]; cz++) clumps.push(...clumpsOf(cx, cz, maskAt));

test('the picture and the lists are baked from these rules', () => {
  const mask = bakeMask(tiles, roads);
  assert.equal(Buffer.compare(Buffer.from(image.data), Buffer.from(mask.data)), 0);
  assert.deepEqual(bakeAll(height, maskReader(mask.data, mask.width)), { rocks: data.rocks, scrub: data.scrub, trees: trees.rows });
});

test('the open hill is large, mostly dry and covered in standing grass', () => {
  let open = 0, dry = 0, bare = 0;
  for (let x = BOUNDS[0]; x < BOUNDS[2]; x += 6) for (let z = BOUNDS[1]; z < BOUNDS[3]; z += 6) if (openGround(maskAt, x, z)) {
    open++; if (dryness(x, z) > 0.6) dry++;
    if (!clumps.some((c) => Math.hypot(c[0] - x, c[1] - z) < 5)) bare++;
  }
  assert.ok(open * 36 > 40000, `${open * 36} square meters`);
  assert.ok(dry / open > 0.7, `${(dry / open).toFixed(2)} dry`);
  assert.ok(bare / open < 0.06, `${(bare / open).toFixed(2)} without a clump`);
});

test('red-brown rock crowns the hill and crops out on its sides', () => {
  assert.ok(data.rocks.length > 25 && data.rocks.length < 200, `${data.rocks.length} rocks`);
  const [px, pz] = PEAKS[0];
  assert.ok(data.rocks.filter((r) => Math.hypot(r[0] - px, r[2] - pz) < 25).length >= CRAGS.length);
  // The largest crag stands over the true top of the ground.
  let top = [0]; for (let x = px - 60; x <= px + 60; x += 3) for (let z = pz - 60; z <= pz + 60; z += 3) if (height(x, z) > top[0]) top = [height(x, z), x, z];
  assert.ok(Math.hypot(top[1] - px, top[2] - pz) < 15, `the top is at ${top}`);
  for (const [x, , z] of data.rocks) assert.ok(circleBlocked(world, x, z, 0.5), `solid ${x} ${z}`);
});

test('a trail climbs from each of the four sides to the crest, clear of rocks and houses', () => {
  const ends = [['Museum Way', -4095, 3422], ['15th Street', -3922, 3262], ['Flint Street', -3817, 3423], ['States Street', -3895, 3566]];
  for (const [name, x, z] of ends) assert.ok(TRAILS.some((t) => t.kind === 'earth' && [t.line[0], t.line.at(-1)].some((p) => Math.hypot(p[0] - x, p[1] - z) < 8)), name);
  assert.ok(trailEdge(...PEAKS[0], 30) < 18, 'one passes the crest');
  // All trails join: from any point of one the others can be reached on trails.
  const lines = TRAILS.filter((t) => t.kind === 'earth').map((t) => smoothLine(t.line, 1)), seen = new Set([0]);
  for (let more = true; more;) { more = false; lines.forEach((l, i) => { if (!seen.has(i) && [...seen].some((s) => l.some((p) => lines[s].some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 3)))) { seen.add(i); more = true; } }); }
  assert.equal(seen.size, lines.length);
  for (const t of TRAILS) {
    for (const [x, z] of smoothLine(t.line, 2)) assert.ok(!circleBlocked(world, x, z, 0.5), `${t.kind} ${x} ${z}`);
    const n = trailGeometry(t, height).attributes.normal;
    for (let i = 0; i < n.count; i++) assert.ok(n.getY(i) > 0.4, 'faces up');
  }
  assert.ok(trailSteps(TRAILS, height).length > 15);
});

test('no grass, scrub, rock or tree on a street, a sidewalk or a house', () => {
  const clear = (x, z, r, what) => { assert.ok(roadGap(x, z) > r + 2, `${what} at ${x} ${z}: ${roadGap(x, z).toFixed(1)} m from a street`); assert.ok(!circleBlocked(plain, x, z, r), `${what} in a house at ${x} ${z}`); };
  for (const [x, z] of clumps) clear(x, z, 0.1, 'grass');
  for (const [x, , z] of data.scrub) clear(x, z, 0.5, 'bush');
  for (const [x, , z, r] of data.rocks) clear(x, z, r, 'rock');
  for (const [, x, z] of trees.rows) { clear(x, z, 0.6, 'tree'); assert.ok(trailEdge(x, z) > 1.5); }
});
