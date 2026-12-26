import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { meshGroundHeight } from '../../../src/sim/world.ts';
import { FILES, readPhoneRace } from '../data/read.mjs';
import { crossings, curbShape, finder, inPieces, roadShape } from './road-shape.mjs';

const read = (name) => fs.readFileSync(new URL('../data/' + name, import.meta.url)), json = (name) => JSON.parse(read(name));
const data = readPhoneRace({ pack: new Uint8Array(read(FILES[0])), boundary: json(FILES[1]), street: json(FILES[2]), race: json(FILES[3]) });
const ground = (x, z) => meshGroundHeight(data.world, x, z), cross = crossings(data.race, data.curbs.segments, data.world.props);
const road = roadShape(data.race, ground, cross);

test('crossings: in order, apart from each other, most with signals', () => {
  assert.ok(cross.length > 20 && cross.length < 40);
  cross.forEach((c, i) => { assert.ok(c.to - c.from >= 10 && c.to - c.from <= 80); if (i) assert.ok(c.from > cross[i - 1].to); });
  assert.ok(cross.filter((c) => c.signal).length > cross.length / 2);
});

test('the road lies on the ground the wheels feel, for the whole race', () => {
  const { position: p, index } = road;
  for (let i = 0; i < p.length; i += 3) assert.ok(Math.abs(p[i + 1] - ground(p[i], p[i + 2]) - .2) < 1e-6);
  for (const s of road.road.filter((_, i) => i % 4 === 1)) assert.ok(s >= 0 && s <= data.race.length);
  let down = 0;
  for (let i = 0; i < index.length; i += 3) { const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3]; if ((p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]) <= 0) down++; }
  assert.ok(down < 60, `${down} folded`); // (only the inner corners of the four sharp turns)
});

test('small: 16-bit corners, under 1 MB of road, under 25 draws', () => {
  assert.ok(road.position.length / 3 < 65536 && road.position.length / 3 * 32 < 1e6);
  assert.ok(road.chunks.length < 25);
  assert.equal(road.chunks.reduce((sum, c) => sum + c.count, 0), road.index.length);
});

test('curbs: every corner has its numbers, only beside the race street', () => {
  const near = finder(data.race), c = curbShape(data.curbs.segments, (a, b) => near(a.x, a.z) && near(b.x, b.z)), n = c.position.length / 3;
  assert.ok(n > 10000 && c.normal.length === n * 3 && c.data.length === n * 4 && c.position.every(Number.isFinite));
});

test('curb pieces: every triangle once, in the order of the race', () => {
  const tri = (x) => [x, 0, 0, x + 1, 0, 0, x, 0, 1], position = [...tri(90), ...tri(0), ...tri(50), ...tri(2)], corners = position.length / 3;
  const made = inPieces({ position, normal: position.map(() => 1), data: Array.from({ length: corners * 4 }, (_, i) => i) }, [[0, 0], [50, 0], [70, 40], [90, 0]]);
  assert.deepEqual(made.pieces, [{ start: 0, count: 6 }, { start: 6, count: 3 }, { start: 9, count: 3 }]);
  assert.deepEqual([0, 3, 6, 9].map((i) => made.position[i * 3]), [0, 2, 50, 90]);
  assert.deepEqual(made.data.slice(0, 4), [12, 13, 14, 15]);
});
