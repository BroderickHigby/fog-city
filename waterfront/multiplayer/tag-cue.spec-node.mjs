// Tag: who to chase or flee, how far and which way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bearing, clock, playing, tagCue } from './tag-cue.mjs';

const view = { phase: 'on', it: 0, from: 5000, until: 100_000, now: 10_000, in: [[0, 0], [1, 3000], [2, 1000]] };
const others = [{ slot: 1, name: 'Ben', x: 0, z: -100 }, { slot: 2, name: 'Cy', x: 40, z: 0 }, { slot: 3, name: 'Not playing', x: 1, z: 0 }];

test('the way to another car, from where this one faces', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' is not ' + b);
  near(bearing({ x: 0, z: 0, heading: 0 }, { x: 0, z: -10 }), 0);
  near(bearing({ x: 0, z: 0, heading: 0 }, { x: 10, z: 0 }), Math.PI / 2);
  near(bearing({ x: 0, z: 0, heading: Math.PI / 2 }, { x: 0, z: -10 }), -Math.PI / 2);
  near(bearing({ x: 0, z: 0, heading: 12 * Math.PI }, { x: 10, z: 0 }), Math.PI / 2);
});

test('it is shown the nearest driver who plays; the free are shown who is it', () => {
  const car = { x: 0, z: 0, heading: 0 };
  const it = tagCue({ view, me: 0, car, others, now: 12_000 });
  assert.deepEqual([it.it, it.target.name, it.target.metres, it.free, it.left, it.wait], [true, 'Cy', 40, 0, 88_000, 0]);
  const ben = tagCue({ view, me: 1, car, others: [{ slot: 0, name: 'Ana', x: 0, z: 30 }, others[1]], now: 12_000 });
  assert.deepEqual([ben.it, ben.target.name, ben.free], [false, 'Ana', 5000]);
  assert.equal(tagCue({ view, me: 1, car, others: [], now: 12_000 }).target, null, 'their car is not known yet');
  assert.equal(tagCue({ view, me: 3, car, others, now: 12_000 }), null);
  assert.equal(tagCue({ view: { phase: 'idle' }, me: 0, car, others, now: 0 }), null);
  assert.equal(playing({ phase: 'result', rows: [] }, 0), false);
  assert.deepEqual([clock(95_400), clock(0), clock(-5)], ['1:36', '0:00', '0:00']);
});
