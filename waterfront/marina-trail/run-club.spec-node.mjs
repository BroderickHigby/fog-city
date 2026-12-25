import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createRunClub, runClip } from './run-club.js';

test('nothing at the run club is fixed to the ground: a car moves whatever it meets there', () => {
  const club = createRunClub(new T.Scene(), () => 3, 7, { add() {}, pose: () => null });
  const near = club.nearby({ x: -4263, z: -1183 });
  assert.ok(near.length > 8);
  for (const o of near) assert.ok(o.person || o.knock, `a fixed obstacle at ${o.x}, ${o.z}`);
});

test('who steps aside at the run club runs: the clip is the one with that name', () => {
  assert.equal(runClip([{ name: 'idle' }, { name: 'walk' }, { name: 'run' }]).name, 'run');
});
