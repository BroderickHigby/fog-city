// R on the grid or in the countdown puts the car back on its grid slot, facing the course (owner,
// 2026-12-03: "i started facing the wrong way in a race"). Before, it took the street recovery pose,
// which headed along the street's drawn direction: on the old Beach St grid that was backwards. (Since the missions
// it goes the car's own way on a two-way street: recovery.mjs.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { resetKind } from './state.mjs';
import { loadRaceCity } from './field-table.mjs';
import { gridSlots } from './field.mjs';
import { buildCourse } from './courses.mjs';
import { recoveryPose } from '../recovery.mjs';

test('R on the grid or in the countdown is the grid slot; while racing the respawn; else the street', () => {
  assert.equal(resetKind({ phase: 'grid' }), 'grid');
  assert.equal(resetKind({ phase: 'countdown' }), 'grid');
  assert.equal(resetKind({ phase: 'racing' }), 'respawn');
  assert.equal(resetKind({ phase: 'idle' }), 'street');
});

test('street recovery faces the car\'s own way too, on an eastbound grid on Beach St', async () => {
  const { world, roads, ground } = await loadRaceCity();
  // Keep the original eastbound grid independent of later opening routes.
  const stops = [['n25479000', 'Beach St at Powell St'], ['n25477000', 'Beach St'],
    ['n25475000', 'Pier 39'], ['n24550000', 'Ferry Building']];
  const slot = gridSlots(buildCourse(roads, { start: 60, stops }))[3];
  const height = ground ?? (() => 0);
  const p = recoveryPose(slot, roads, world, height, () => []);
  assert.ok(p, 'a street pose near the grid');
  assert.ok(Math.cos(p.heading - slot.heading) > 0.9, 'the street pose faced backwards here once');
});
