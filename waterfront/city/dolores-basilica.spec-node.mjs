import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { splitLandmarks } from './landmarks.js';
import { ADOBE_MISSION_RECORD, NORTH_TOWER_TOP, basilicaMesh, crossingHeight } from './dolores-basilica.mjs';

test('the basilica front: sound triangles, the north tower at its measured height, and nothing far out over the sidewalk', () => {
  const { position: p, normal: n, color } = basilicaMesh();
  assert.equal(n.length, p.length); assert.equal(color.length, p.length);
  assert.ok(p.every(Number.isFinite) && n.every(Number.isFinite) && color.every(Number.isFinite));
  assert.ok(p.length / 9 < 8500, 'triangles ' + p.length / 9);
  const top = { south: -Infinity, north: -Infinity };
  for (let i = 0; i < p.length; i += 9) {
    const e = [0, 1, 2].map((k) => p[i + 3 + k] - p[i + k]), f = [0, 1, 2].map((k) => p[i + 6 + k] - p[i + k]);
    const c = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], area = Math.hypot(...c);
    assert.ok(area > 1e-7, 'triangle ' + i / 9 + ' has no area');
    assert.ok((c[0] * n[i] + c[1] * n[i + 1] + c[2] * n[i + 2]) / area > 0.99, 'winding matches the normal');
    if (p[i] > 13) continue; // the adobe mission
    const side = p[i] > 0 ? 'south' : 'north';
    top[side] = Math.max(top[side], p[i + 1], p[i + 4], p[i + 7]);
  }
  assert.ok(Math.abs(top.north - NORTH_TOWER_TOP) < 1e-6 && top.south < 30, JSON.stringify(top));
  assert.ok(crossingHeight(0, NORTH_TOWER_TOP, 0) < 28 && crossingHeight(0, 5, 0) === 5 && crossingHeight(8, 20, 0) === 20);
  for (let i = 0; i < p.length; i += 3) assert.ok(p[i + 2] > -33.3 - 2.4 && p[i] > -16 && p[i] < 32, 'inside the site');
});

test('the adobe mission replaces the block the tiles drew on its record', () => {
  const { spawn, rest } = splitLandmarks(JSON.parse(readFileSync(new URL('../../content/landmarks.json', import.meta.url))), { x: 0, z: 0 });
  const { entry } = [...spawn, ...rest].find((l) => l.entry.id === 'mission-dolores');
  assert.ok(entry.replacesBuildingIds.includes(ADOBE_MISSION_RECORD));
  const { position: p } = basilicaMesh();
  let ridge = 0;
  for (let i = 0; i < p.length; i += 3) if (p[i] > 13 && p[i + 2] < -30) ridge = Math.max(ridge, p[i + 1]);
  assert.ok(Math.abs(ridge - 10.8) < 0.01, 'the roof stays under the surveyed 10.9 m: ' + ridge);
});
