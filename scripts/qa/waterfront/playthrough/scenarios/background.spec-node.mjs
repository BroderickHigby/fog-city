import test from 'node:test';
import assert from 'node:assert/strict';
import { leaps } from './background.mjs';

const at = (more) => ({ tick: 6000, x: 0, z: 0, race: 'racing', clock: 20, fare: null, trip: null, onFoot: false, cents: 0, ...more });

test('a second and a half of the game after the return is right', () => {
  assert.deepEqual(leaps(at(), at({ tick: 6090, x: 40, clock: 21.5 }), 1.5), []);
});
test('five minutes driven in one frame, a lost race, a lost rider and lost money are told', () => {
  const bad = leaps(at({ fare: 'pickup', trip: 7 }), at({ tick: 24000, x: 900, race: 'idle', clock: null, cents: -100000 }), 1.5).join('; ');
  for (const words of [/ran 300 s on/, /900 m away/, /from "racing" to "idle"/, /from "pickup" to "null"/, /to -100000 cents/]) assert.match(bad, words);
});
