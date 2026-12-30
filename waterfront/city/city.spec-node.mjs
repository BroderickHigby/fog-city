// Focused regressions for the waterfront city adapter: node --test waterfront/city/city.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createCityMaterials, ROAD_PAINT, weatherLook } from './surface.js';
import { conformField, conformGeometry, CONFORM_ZERO_M, TerrainCache } from './terrain.js';
import { heightOnField } from '../../src/sim/world.ts';
import { housesMade, housesPacked, openColliderPack, tileAgain } from '../../src/sim/pack.ts';

const compile = (material) => {
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader, null);
  return shader;
};

test('city roads lose the shared shader dashes and kerb strips but keep asphalt detail; fog stays scene-owned', () => {
  const fog = THREE.ShaderChunk.fog_fragment;
  const city = createCityMaterials();
  assert.equal(THREE.ShaderChunk.fog_fragment, fog, 'the game height fog must not leak into the atmosphere owner');
  for (const material of [city.shared.roadUv, city.shared.freewayUv]) {
    const { fragmentShader } = compile(material);
    for (const term of ROAD_PAINT) assert(!fragmentShader.includes(term), `paint term removed: ${term}`);
    assert(fragmentShader.includes('fcAsphalt') && fragmentShader.includes('fcWetAmt'), 'grain, cracks and wet sheen stay');
  }
  assert.equal(city.roadPaintRemoved(), true);
  city.dispose();
});

test('the route owner weather ids map to wet dusk, marine fog and a dry clear day', () => {
  assert.ok(weatherLook('dusk').wet > 0.6 && weatherLook('dusk').night > 0.8);
  assert.ok(weatherLook('fog').wet > weatherLook('clear').wet);
  assert.ok(weatherLook('clear').night < 0.1, 'no lit offices on a clear day');
});

test('route conform moves ground and road together, and leaves big mismatches alone', () => {
  const field = { x0: 0, z0: 0, nx: 3, nz: 3, cellSizeM: 10, heights: [2, 2, 2, 2, 2, 2, 2, 2, 2] };
  const near = conformField(field, (x) => (x < 15 ? 2.5 : 2 + CONFORM_ZERO_M + 3));
  assert(near);
  const deltaAt = (x, z) => heightOnField(near, x, z);
  assert.ok(Math.abs(deltaAt(0, 0) - 0.5) < 1e-6);
  assert.equal(deltaAt(20, 0), 0);
  // Tile glbs ship quantised positions (normalised int16 under a scaled node).
  const scale = new THREE.Matrix4().makeScale(32, 32, 32);
  const q = (v) => Math.round((v / 32) * 32767);
  const ground = new THREE.BufferGeometry();
  ground.setAttribute('position', new THREE.BufferAttribute(new Int16Array([0, 2, 0, 10, 2, 0, 20, 2, 0].map(q)), 3, true));
  conformGeometry(ground, scale, deltaAt);
  const groundY = (i) => new THREE.Vector3().fromBufferAttribute(ground.getAttribute('position'), i).applyMatrix4(scale).y;
  assert.ok(Math.abs(groundY(0) - 2.5) < 1e-3 && Math.abs(groundY(2) - 2) < 1e-3);
  // A road vertex between lattice points rides the same interpolated delta as the ground under it.
  const road = new THREE.BufferGeometry();
  road.setAttribute('position', new THREE.Float32BufferAttribute([13, 2.04, 2], 3));
  conformGeometry(road, new THREE.Matrix4(), deltaAt);
  const groundUnder = 2 + heightOnField(near, 13, 2);
  assert.ok(Math.abs(road.getAttribute('position').getY(0) - (groundUnder + 0.04)) < 1e-6, 'road keeps its lift above the moved ground');
  assert.equal(conformField(field, () => 2 + CONFORM_ZERO_M + 1), null);
  assert.equal(conformField(field, () => NaN), null);
});

test('a tile that is in memory already is not fetched, and its houses stay packed', async () => {
  const pack = readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url));
  const opened = openColliderPack(pack).tiles.filter(t => ['t0_0', 't-1_0'].includes(t.tileId));
  const manifest = { tileSizeM: 500, tiles: opened.map(t => ({ id: t.tileId, collider: t.tileId + '.collider.json' })) };
  const fetched = [], changed = [];
  const cache = new TerrainCache({ manifest, tile: id => id === 't0_0' ? tileAgain(opened.find(t => t.tileId === id)) : null,
    load: async file => { fetched.push(file); const { ground, buildings } = opened.find(t => file.startsWith(t.tileId)); return { ground, buildings }; },
    transform: collider => { changed.push(collider.tileId); return collider; } });
  const [here, other] = [await cache.ensure('t0_0'), await cache.ensure('t-1_0')];
  assert.deepEqual([fetched, changed], [['t-1_0.collider.json'], ['t0_0', 't-1_0']]);
  assert.deepEqual([cache.stats.atHand, cache.stats.fetched, cache.stats.failed], [1, 1, 0]);
  assert.deepEqual([housesPacked(here), housesMade(here), housesPacked(other)], [true, 0, false]);
  assert.equal(await cache.ensure('t0_0'), here);
  const { ground } = opened.find(t => t.tileId === 't0_0');
  assert.equal(cache.height(123.4, 56.7), heightOnField(ground, 123.4, 56.7));
  // Gone and asked for again: from memory again.
  cache.drop('t0_0');
  assert.equal(await cache.ensure('t0_0') !== here && fetched.length, 1);
});

test('a record-only tile waits to conform until its height is sampled, once per residency', async () => {
  const ground = { x0: 0, z0: 0, nx: 2, nz: 2, cellSizeM: 10, heights: [2,2,2,2] };
  const manifest = { tileSizeM: 10, tiles: [{ id: 't0_0', collider: 'cell.json' }] };
  let samples = 0;
  const cache = new TerrainCache({ manifest, load: async () => ({ ground }), routeHeight: () => { samples++; return 2.5; } });
  await cache.ensure('t0_0');
  assert.equal(samples, 0);
  assert.equal(cache.height(4,5), 2.5);
  assert.equal(cache.height(1,2), 2.5);
  assert.equal(samples, 4);
  cache.drop('t0_0');
  assert.equal(cache.deltaAt(4,5), 0);
  await cache.ensure('t0_0');
  assert.equal(cache.height(4,5), 2.5);
  assert.equal(samples, 8);
});

test('the grades of the tiles that houses stand in come in short steps before the first height is asked; asked meanwhile, they come at once', async () => {
  const side = 51, field = (x0) => ({ x0, z0: 0, nx: side, nz: side, cellSizeM: 10, heights: Array.from({ length: side * side }, (_, k) => ((k + x0) * 7919 % 13) / 10) });
  const manifest = { tileSizeM: 500, tiles: [0, 1, 2].map((i) => ({ id: `t${i}_0`, collider: `${i}.json` })) }, routeHeight = (x, z) => 1 + Math.sin(x / 40) * Math.cos(z / 60) / 2;
  const cacheOf = async () => {
    const cache = new TerrainCache({ manifest, load: async (file) => ({ ground: field(500 * parseInt(file)) }), routeHeight });
    for (const { id } of manifest.tiles) await cache.ensure(id);
    return cache;
  };
  // (a row of houses in the first tile that reaches over its edge)
  const houses = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 20, 0, 0, 12, 0, 20], 3)), place = new THREE.Matrix4().makeTranslation(485, 0, 250);
  const spots = Array.from({ length: 400 }, (_, i) => [(i * 37) % 999, (i * 91) % 499]);
  const heights = (cache) => spots.map(([x, z]) => cache.height(x, z)), want = heights(await cacheOf());
  const cache = await cacheOf(), steps = [...cache.fitSteps(houses, place)].length;
  assert.ok(steps >= 20, `${steps} steps`);
  assert.deepEqual([...cache.deltas.keys()], ['t0_0', 't1_0'], 'both tiles, and not the third one');
  assert.deepEqual(heights(cache), want);
  assert.equal(cache.stats.conformedTiles, 2);
  assert.deepEqual([...cache.fitSteps(houses, place)], [], 'once is enough');
  const hasty = await cacheOf(), half = hasty.fitSteps(houses, place);
  half.next();
  assert.deepEqual(heights(hasty), want);
  for (const step of half) assert.equal(step, undefined);
  assert.deepEqual([heights(hasty), hasty.stats.conformedTiles], [want, 2]);
});
