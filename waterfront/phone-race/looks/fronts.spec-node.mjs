import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cityWalls, createWalls, ferryBuilding, replaced } from './fronts-kit.mjs';

const walls = createWalls(); ferryBuilding(walls);
const route = JSON.parse(readFileSync(new URL('../data/route.json', import.meta.url))).points;

test('the Ferry Building stays small and whole', () => {
  assert.ok(walls.triangles > 300 && walls.triangles < 700, `${walls.triangles} triangles`);
  const corners = walls.position.length / 3;
  assert.equal(walls.normal.length, corners * 3); assert.equal(walls.wall.length, corners * 4); assert.equal(walls.kind.length, corners * 4);
  assert.ok([...walls.position, ...walls.normal, ...walls.wall, ...walls.kind].every(Number.isFinite));
});

test('every triangle faces the way its normal says', () => {
  const p = walls.position, n = walls.normal;
  for (let i = 0; i < p.length; i += 9) {
    const e = [p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]], f = [p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]];
    const c = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    if (Math.hypot(...c) > 1e-6) assert.ok(c[0] * n[i] + c[1] * n[i + 1] + c[2] * n[i + 2] > 0, `triangle ${i / 9}`);
  }
});

test('it stands clear of the road, and so does the area it replaces', () => {
  for (const [x, , z] of route.map((r) => [r[0], 0, r[1]])) for (const side of [-12, 0, 12]) assert.ok(!replaced(x + side, 5, z), `route at ${x}, ${z}`);
  for (let i = 0; i < walls.position.length; i += 3) assert.ok(replaced(walls.position[i], Math.max(0, walls.position[i + 1]), walls.position[i + 2]), 'the new building lies in the area it replaces');
});

test('the facades over blank walls are finite, face outward and stay few', () => {
  const list = JSON.parse(readFileSync(new URL('./blank-walls.json', import.meta.url))), city = createWalls();
  cityWalls(city, list, () => 3);
  assert.equal(city.triangles, list.length * 2); assert.ok(list.length > 50 && list.length < 4000, `${list.length} walls`);
  assert.ok([...city.position, ...city.normal, ...city.wall, ...city.kind].every(Number.isFinite));
  for (let i = 0; i < city.wall.length; i += 4) assert.ok(city.wall[i] >= -.01 && city.wall[i] <= city.wall[i + 2] + .01 && city.wall[i + 3] > 0);
});
