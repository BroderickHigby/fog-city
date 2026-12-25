import assert from 'node:assert/strict';
import test from 'node:test';
import { loopState } from '../loops/state.mjs';
import { hideEncounters } from './index.js';

const driving = { mode: 'driver', car: { speed: 10 } };
test('only the occupied leg excludes encounters during a fare', () => {
  const hidden = (phase) => hideEncounters(loopState({ ...driving, fare: { phase } }), false);
  assert.deepEqual(['idle', 'pickup', 'drop', 'idle'].map(hidden), [false, false, true, false]);
});

test('a race, run or mission excludes encounters, including before the mission class arrives', () => {
  for (const flags of [{ racing: true }, { run: { id: 'drift' } }, { mission: true }]) {
    assert.equal(hideEncounters(loopState(driving, flags), false), true);
  }
  assert.equal(hideEncounters(loopState(driving), true), true);
});
