import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { inward, middleLine, WIDE_M } from './phone-bay-street.mjs';
import { finder } from '../../waterfront/phone-race/looks/road-shape.mjs';

test('the old left curb moves in, the road and the houses further off do not', () => {
  assert.equal(inward(-9), 3.5); assert.equal(inward(-9.8), 3.5); assert.equal(inward(-8), 0); assert.equal(inward(9), 0); assert.equal(inward(-15), 0);
  assert.ok(inward(-12) > 0 && inward(-12) < 3.5);
});

test('the race line moves to the middle, stays in one piece, and a second run changes nothing', () => {
  const edges = [{ name: 'Mason St', width: 11, points: [[0, -100], [0, 0]] }, { name: 'Bay St', width: 18, points: [[0, 0], [-100, 0]] }, { name: 'Bay St', width: 18, points: [[-100, 0], [-200, 0]] }, { name: 'Bay St', width: 11.4, points: [[-200, 0], [-300, 0]] }];
  const out = middleLine(edges);
  for (let i = 1; i < out.length; i++) assert.deepEqual(out[i].points[0], out[i - 1].points.at(-1));
  assert.deepEqual(out[1].points, [[0, -1.75], [-100, -1.75]]); assert.deepEqual(out[3].points, [[-200, -1.75], [-300, 0]]); assert.equal(out[1].width, WIDE_M);
  assert.deepEqual(middleLine(out), out);
});

test('on Bay Street every left curb of the game stands at the edge of the road', () => {
  const read = (name) => JSON.parse(fs.readFileSync(new URL('../../waterfront/phone-race/data/' + name, import.meta.url))), race = read('route.json'), near = finder(race);
  const lats = read('street.json').curbs.flatMap((c) => c.points.map(([x, z]) => near(x, z))).filter((q) => q && q.s > 2870 && q.s < 3850 && q.lat < 0).map((q) => q.lat);
  assert.ok(lats.length > 100); for (const lat of lats) assert.ok(Math.abs(lat + WIDE_M / 2) < .4, String(lat));
});
