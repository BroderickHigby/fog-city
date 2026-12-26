import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { ShaderLib } from 'three';
import { fcUniforms } from '../../src/render/materials.ts';
import { disposeObject } from '../../src/render/tile-streamer.ts';
import { LIVE_SKY } from './wall-light.mjs';
import { GRID, ONE_MARKET_RECORDS, TOWERS, buildOneMarket, towerMesh } from './one-market.mjs';

const side = (ring, i) => Math.hypot(ring[(i + 1) % 4][0] - ring[i][0], ring[(i + 1) % 4][1] - ring[i][1]);

test('both towers use bays of one width, as in the photos', () => {
  for (const { ring, bays } of TOWERS) for (let i = 0; i < 4; i++) {
    const bay = (side(ring, i) - 2 * GRID.corner) / bays[i];
    assert.ok(bay > 7.9 && bay < 8.5, `bay ${bay}`);
  }
});

test('the towers are 43 and 27 floors high, not the survey heights', () => {
  const [spear, steuart] = TOWERS.map(({ base, roof }) => (roof - base - GRID.cap - GRID.louver) / GRID.floor);
  assert.ok(Math.abs(spear - 42) < 1);
  assert.ok(Math.abs(steuart - 27) < 1);
});

test('the lower tower stands on the corner of its base building, just proud of both walls', () => {
  // The base building's street side (survey record 201006.0000212), which stays in the city.
  const a = [-43.64, 178.79], b = [18.15, 240.11], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const out = ([x, z]) => ((x - a[0]) * (b[1] - a[1]) - (z - a[1]) * (b[0] - a[0])) / l;
  const [near, , , far] = TOWERS[1].ring;
  for (const corner of [near, far]) assert.ok(out(corner) > 0.15 && out(corner) < 0.7, `out ${out(corner)}`);
});

test('every wall and roof faces outward and the winding agrees with the normal', () => {
  const { position: p, normal: n, wall } = towerMesh();
  assert.equal(p.length / 3, wall.length / 4);
  assert.equal(p.length / 9, 2 * 2 * 10);
  for (let i = 0; i < p.length; i += 9) {
    const u = [0, 1, 2].map((k) => p[i + 3 + k] - p[i + k]), v = [0, 1, 2].map((k) => p[i + 6 + k] - p[i + k]);
    const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const d = (c[0] * n[i] + c[1] * n[i + 1] + c[2] * n[i + 2]) / Math.hypot(...c);
    assert.ok(d > 0.999, `triangle ${i / 9}: ${d}`);
  }
});

test('it is one draw with no texture, and names the survey records it replaces', () => {
  const mesh = buildOneMarket();
  assert.equal(mesh.children.length, 0);
  assert.equal(mesh.material.map, null);
  assert.deepEqual(ONE_MARKET_RECORDS.map((r) => r.id), ['201006.0001309', '201006.0000212-tower']);
});

test('the tower material shares weather, fog and live sky with the city', () => {
  const mesh = buildOneMarket();
  const shader = { ...ShaderLib.standard, uniforms: {} };
  mesh.material.onBeforeCompile(shader);
  for (const [key, u] of Object.entries({ ...fcUniforms, ...LIVE_SKY.uniforms })) assert.equal(shader.uniforms[key], u, key);
  assert.match(shader.fragmentShader, /#include <fog_fragment>/);
  disposeObject(mesh);
});

test('the city frees both resources in its One Market draw', () => {
  const mesh = buildOneMarket(), freed = [];
  for (const key of ['geometry', 'material']) mesh[key].addEventListener('dispose', () => freed.push(key));
  disposeObject(mesh);
  assert.deepEqual(freed, ['geometry', 'material']);
  const city = readFileSync(new URL('../city.js', import.meta.url), 'utf8');
  assert.ok(city.includes('disposeObject(oneMarket)'), 'the city owns the mesh until teardown');
});
