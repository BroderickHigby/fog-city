// node --test waterfront/playground/brief.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { SMALL, firstView, medalsWon, nearby, whyEnded } from './brief.mjs';

test('why a run ended: a headline and the rest, and never "No score"', () => {
  assert.deepEqual(whyEnded('Out of time.'), ['Out of time', '']);
  assert.deepEqual(whyEnded('Out of time. A delivery robot took the space.'), ['Out of time', 'A delivery robot took the space.']);
  assert.deepEqual(whyEnded('Spilled. The cab has a culture now.'), ['Spilled', 'The cab has a culture now.']);
  assert.deepEqual(whyEnded('False start: wait for GO.'), ['False start', 'Wait for GO.']);
  assert.deepEqual(whyEnded('People first: you touched someone. No score.'), ['People first', 'You touched someone.']);
  assert.deepEqual(whyEnded('Stopped.'), ['Stopped', '']);
  assert.deepEqual(whyEnded('Stopped'), ['Stopped', '']);
  assert.deepEqual(whyEnded(undefined), ['Stopped', '']);
});

test('the things nearest to the player, only the kinds the map shows, nearest first', () => {
  const at = (id, kind, x) => ({ id, kind, start: { x, z: 0 } });
  const list = [at('far', 'jump', 900), at('near', 'jump', 100), at('hidden', 'photo', 10), at('mid', 'trap', -400)];
  assert.deepEqual(nearby(list, { x: 0, z: 0 }, (c) => c.kind !== 'photo', 2).map(({ c, d }) => [c.id, d]), [['near', 100], ['mid', 400]]);
  assert.equal(nearby(list, { x: 0, z: 0 }).length, 4);
  assert.deepEqual(nearby(list, null), []);
});

test('the medals won: only those there are', () => {
  assert.equal(medalsWon({ gold: 2, silver: 0, bronze: 1, done: 9 }), '2 gold · 1 bronze');
  assert.equal(medalsWon({ gold: 0, silver: 0, bronze: 0, done: 4 }), '');
  assert.equal(medalsWon(null), '');
});

test('a phone\'s map opens round the player, or on the whole way to the waypoint; a big one shows the city', () => {
  const me = { x: 1000, z: -500 };
  const near = firstView({ W: 540, H: 340, me });
  assert.deepEqual([near.x, near.z], [1000, -500]);
  assert.ok(340 / near.k > 2000 && 340 / near.k < 3500, 'about two miles from edge to edge: ' + 340 / near.k);
  const points = [[1000, -500], [2000, -500], [2000, 1500]];
  for (const [W, H] of [[540, 340], [390, 430]]) {
    const v = firstView({ W, H, me, points });
    for (const [x, z] of points) {
      const px = (x - v.x) * v.k + W / 2, py = (z - v.z) * v.k + H / 2;
      assert.ok(px >= 40 && px <= W - 40 && py >= 40 && py <= H - 40, `${x}, ${z} at ${px.toFixed(0)}, ${py.toFixed(0)} of ${W} x ${H}`);
    }
  }
  assert.ok(firstView({ W: 540, H: 340, me, points: [[1000, -500], [1010, -500]] }).k <= 0.6, 'a short way is not blown up');
  assert.equal(firstView({ W: 1000, H: 700, me }), null);
  assert.equal(firstView({ W: 540, H: 340, me: null }), null);
  assert.ok(SMALL.width > 540 && SMALL.height > 340);
});
