// node --test scripts/qa/waterfront/playthrough/scenarios/whole-game.spec-node.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { eveningWrong, startOf } from './whole-game.mjs';

test('each seed has its own district, and they come round again', () => {
  const ids = ['ferry', 'golden-gate', 'market'];
  assert.deepEqual([1, 2, 3, 4, 5].map((seed) => startOf(seed, ids)), ['ferry', 'golden-gate', 'market', 'ferry', 'golden-gate']);
  assert.equal(startOf(1, []), null);
});

test('an evening with all its parts passes, and one lost ride is no fault', () => {
  assert.equal(eveningWrong({ rides: 5, races: 2, robots: 10, errors: [] }), '');
  assert.equal(eveningWrong({ rides: 4, races: 2, robots: 6, errors: [] }), '');
});

test('what is missing is named', () => {
  assert.equal(eveningWrong({ rides: 3, races: 1, robots: 2, errors: ['x is not a function', 'y'] }),
    'only 3 of 5 rides were paid; only 1 of 2 races came to the line; only 2 robots were beaten; 2 page errors, the first: x is not a function');
});
