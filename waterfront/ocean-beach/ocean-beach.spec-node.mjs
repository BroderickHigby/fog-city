import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { buildWorld, meshGroundHeight } from '../../src/sim/world.ts';
import { BAKER_BOUNDS, BAKER_FOOT, BANK_EAST, BOUNDS, DUNES, EDGE, ROAD_M, cover, duneClumps, lineAt, plants } from './plan.mjs';
import { OCEAN_BEACH_GLSL, lineGLSL } from './ground.mjs';

const read = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const world = buildWorld(decodeColliderPack(new Uint8Array(read('world.colliders.bin'))).tiles), height = (x, z) => meshGroundHeight(world, x, z);
const roads = JSON.parse(read('roads.json')).edges;

test('the shore is sand from the Cliff House to the city limit, with no lawn left on it', () => {
  for (let z = 2200; z <= 9800; z += 50) for (const y of [0.3, 1.5, 3]) {
    for (let x = lineAt(EDGE, z) - 200; x < lineAt(EDGE, z) - 5; x += 2) if (Math.abs(height(x, z) - y) < 0.2) assert.ok(cover(x, z, height(x, z)).beach > 0.99, `${x.toFixed(0)}, ${z}`);
  }
});

test('the beach takes no road, and no ground east of the Lower Great Highway', () => {
  for (const e of roads) for (const [x, z] of e.points) {
    if (z < 2140 || z > 7600 || x > -9880 || x < BOUNDS[0]) continue;
    const c = cover(x, z, height(x, z));
    assert.ok(c.beach < 0.01, `${e.name} at ${x.toFixed(0)}, ${z.toFixed(0)}: ${c.beach.toFixed(2)}`);
  }
  for (const [z, x] of BANK_EAST) assert.equal(cover(x + 4, z, 9).beach, 0);
  for (let z = 3540; z < 6600; z += 100) assert.ok(lineAt(BANK_EAST, z) - lineAt(EDGE, z) > ROAD_M + 6, `no bank at ${z}`);
});

test('Baker Beach is sand down to the water, and takes no road of the Presidio', () => {
  let sand = 0, all = 0;
  for (let z = -850; z <= 600; z += 25) for (let x = lineAt(BAKER_FOOT, z) - 90; x < lineAt(BAKER_FOOT, z) - 4; x += 3) { const y = height(x, z); if (y > 0.2 && y < 3) { all++; if (cover(x, z, y).beach > 0.95) sand++; } }
  assert.ok(sand / all > 0.95, `${sand} of ${all}`);
  for (const e of roads) for (const [x, z] of e.points) if (x > BAKER_BOUNDS[0] && x < BAKER_BOUNDS[2] && z > BAKER_BOUNDS[1] && z < BAKER_BOUNDS[3]) assert.ok(cover(x, z, height(x, z)).beach < 0.01, `${e.name} at ${x.toFixed(0)}, ${z.toFixed(0)}`);
});

test('plants hold the dunes, not the open beach', () => {
  let dune = 0, bare = 0, low = 0, n = 0;
  for (let z = DUNES[0] + 100; z < 6500; z += 7) for (let d = 4; d < 120; d += 5) {
    const x = lineAt(EDGE, z) - d, y = height(x, z), p = plants(x, z, y, 0);
    if (y > 8) { n++; if (p > 0.5) dune++; else bare++; } else if (y < 2.5) low = Math.max(low, p);
  }
  assert.equal(low, 0, 'grass on the beach');
  assert.ok(dune / n > 0.5 && bare / n > 0.08, `${dune} grown, ${bare} bare of ${n}`);
});

test('the clumps are the same every time, few enough, and off the roads', () => {
  const a = duneClumps(-171, 71, height, 1.6);
  assert.ok(a.length > 60 && a.length < 1500, `${a.length} clumps`);
  assert.deepEqual(a, duneClumps(-171, 71, height, 1.6));
  for (const [x, z] of a) assert.ok(cover(x, z, height(x, z)).beach > 0.9);
  assert.equal(duneClumps(0, 0, height, 1.6).length, 0);
});

test('the shader draws the same lines as the rules', () => {
  for (const nodes of [EDGE, BANK_EAST, BAKER_FOOT]) {
    const at = new Function('z', `const clamp = (v, a, b) => Math.min(b, Math.max(a, v)); return ${lineGLSL(nodes)};`);
    for (let z = -2000; z < 10000; z += 37) assert.ok(Math.abs(at(z) - lineAt(nodes, z)) < 0.05, `${z}`);
  }
  assert.ok(!/undefined|NaN/.test(OCEAN_BEACH_GLSL));
});
