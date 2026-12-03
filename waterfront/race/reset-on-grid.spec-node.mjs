// R on the grid or in the countdown puts the car back on its grid slot, facing the course (owner,
// 2026-12-03: "i started facing the wrong way in a race"). Before, it took the street recovery pose,
// which heads along the street's drawn direction: on the opening course's grid that is backwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resetKind } from './state.mjs';
import { loadRaceCity } from './field-table.mjs';
import { gridSlots } from './field.mjs';
import { recoveryPose } from '../recovery.mjs';

test('R on the grid or in the countdown is the grid slot; while racing the respawn; else the street', () => {
  assert.equal(resetKind({ phase: 'grid' }), 'grid');
  assert.equal(resetKind({ phase: 'countdown' }), 'grid');
  assert.equal(resetKind({ phase: 'racing' }), 'respawn');
  assert.equal(resetKind({ phase: 'idle' }), 'street');
});

test('why: the street pose at the opening grid faces against the course', async () => {
  const { world, roads, courses, ground } = await loadRaceCity();
  const slot = gridSlots(courses.find((c) => c.id === 'opening'))[3];
  const height = ground ?? (() => 0);
  const p = recoveryPose(slot, roads, world, height, () => []);
  assert.ok(p, 'a street pose near the grid');
  assert.ok(Math.cos(p.heading - slot.heading) < -0.9, 'the street pose faces backwards here: R must not use it on the grid');
});
