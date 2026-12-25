import test from 'node:test';
import assert from 'node:assert/strict';
import { PICTURE, spot, twoBytes } from './phone-people.mjs';
import { surroundings, touches } from './phone-people-places.mjs';

test('a direction survives two bytes', () => {
  const back = ([a, b]) => { let x = a / 127.5 - 1, z = b / 127.5 - 1; const y = 1 - Math.abs(x) - Math.abs(z); if (y < 0) [x, z] = [(1 - Math.abs(z)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (z < 0 ? -1 : 1)]; const n = Math.hypot(x, y, z); return [x / n, y / n, z / n]; };
  for (let i = 0; i < 400; i++) { const y = 1 - (i + .5) / 200, r = Math.sqrt(1 - y * y), a = i * 2.39996, d = [r * Math.cos(a), y, r * Math.sin(a)], e = back(twoBytes(...d)); assert.ok(d.reduce((sum, v, k) => sum + v * e[k], 0) > .999, `${d} ${e}`); }
});
test('every body reads its own field of the picture', () => {
  for (let k = 0; k < 8; k++) for (const part of ['body', 'face', 'hair']) for (const [u, v] of [[0, 0], [1, 1], [1.3, -.4]]) { const [x, y] = spot(k, part, u, v).map((t) => t * PICTURE); assert.equal(Math.floor(x / 256), k % 4); assert.equal(Math.floor(y / 512), Math.floor(k / 4)); }
});
test('a triangle touches a box: corners inside, a large one that goes through it, and near misses', () => {
  const box = [[0, 1, 0], [.3, .8, .3]];
  assert.ok(touches(...box, [0, 1, 0], [5, 1, 0], [5, 2, 0])); assert.ok(touches(...box, [-9, 1, -9], [9, 1, -9], [0, 1, 12]));
  assert.ok(!touches(...box, [-9, 1.9, -9], [9, 1.9, -9], [0, 1.9, 12])); assert.ok(!touches(...box, [.5, 0, -5], [.5, 2, -5], [.5, 1, 5])); assert.ok(!touches(...box, [.7, 0, 0], [0, 0, .7], [.7, 2, .7]));
});
test('room and floor: a sidewalk with a wall and a post', () => {
  const quad = (a, b, c, d) => ({ p: [...a, ...b, ...c, ...d], index: [0, 1, 2, 0, 2, 3] });
  const around = surroundings({ ground: quad([-20, 0, -20], [20, 0, -20], [20, 0, 20], [-20, 0, 20]), building: quad([3, 0, -20], [3, 6, -20], [3, 6, 20], [3, 0, 20]), road: quad([-20, .1, -20], [-10, .1, -20], [-10, .1, 20], [-20, .1, 20]) }, () => true, [{ x: 0, z: 5, r: .3 }]);
  assert.equal(around.floor(0, 0, .1), 0); assert.equal(around.floor(-15, 0, .1), null, 'the road is no floor'); assert.equal(around.floor(0, 0, 4), null);
  assert.ok(around.room(0, 0, 0)); assert.ok(!around.room(2.8, 0, 0), 'in the wall'); assert.ok(!around.room(0, 0, 5.4), 'at the post'); assert.ok(around.room(0, 0, 7));
});
