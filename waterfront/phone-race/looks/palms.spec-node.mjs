import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crossings, finder } from './road-shape.mjs';
import { PLANTED, SURVEY, palmPlaces, palmReplaced, palmShape } from './palm-shape.mjs';

const read = (name) => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url))), race = read('route.json'), street = read('street.json');
const segments = street.curbs.flatMap(({ points }) => points.slice(1).map((p, i) => ({ a: { x: points[i][0], z: points[i][1] }, b: { x: p[0], z: p[1] } })));
const places = palmPlaces(race, crossings(race, segments, street.props));

test('the row stands in the median, clear of the lanes and of each other', () => {
  const near = finder(race);
  assert.ok(places.length > 90 && places.length < 160, `${places.length} palms`);
  for (const p of places.slice(SURVEY.length + PLANTED.length)) { const at = near(p.x, p.z); assert.ok(at && at.lat < -8.5 && at.lat > -12, `lat ${at?.lat}`); }
  places.forEach((p, i) => places.slice(SURVEY.length + PLANTED.length).forEach((q) => assert.ok(p === q || Math.hypot(p.x - q.x, p.z - q.z) >= 8, `palm ${i}`)));
});

test('a palm is finite numbers, and light', () => {
  const s = palmShape({ fronds: 84, steps: 5, sides: 9, rings: 6 }), corners = s.position.length / 3;
  assert.ok(s.index.length / 3 < 1900 && corners < 65536);
  assert.ok([...s.position, ...s.normal, ...s.leaf].every(Number.isFinite)); assert.ok(s.index.every((i) => i < corners));
});

test('only the shapes of the old palms are replaced', () => {
  const [x, z] = SURVEY[0];
  assert.ok(palmReplaced(x + 5, 12, z, 'leaf')); assert.ok(palmReplaced(x + .5, 3, z, 'solid')); assert.ok(!palmReplaced(x + 2, 3, z, 'solid')); assert.ok(!palmReplaced(x + 40, 12, z, 'leaf'));
});
