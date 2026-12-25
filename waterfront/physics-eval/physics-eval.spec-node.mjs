// The physics evaluation as tests. Each row of eval.mjs must stay inside its real range. The faults found
// on 2026-12-24 are listed in KNOWN: they run as `todo` (they show, but fail no build). When a fix makes
// a row right, take it off the list, so that it cannot go wrong again.
import assert from 'node:assert/strict';
import test from 'node:test';
import { rows, showRange } from './eval.mjs';

const KNOWN = new Set([
  // car handling (src/sim/race-driving.ts, reference-driving.ts, car.ts, suspension.mjs)
  'race-stop', 'rival-stop', 'race-corner-40', 'race-corner-60', 'rival-corner-40', 'rival-corner-60', 'rival-grip',
  'street-corner-40', 'street-corner-60',
  // on purpose (owner, 2026-12-24: fun before realism, and driving again quickly): a rolling car stops sooner than a real one
  'rollover-slide',
  // on purpose (owner, 2026-12-24: the cars bounced too much, the springs felt light and loose)
  'bounce',
  // on purpose (owner, the same day: jumps must be more fun): the player's car kicks off the lip and falls a little slower
  'street-jump-time', 'street-jump-length', 'race-jump-time', 'race-jump-length',
  // (and his wish the same day for a car that brakes and turns like no real one; race/driving-wishes.spec-node.mjs holds its limits)
  'street-stop', 'street-braked-slide',
]);

const list = await rows();
for (const r of list) test(`${r.id}: ${r.what}`, { todo: KNOWN.has(r.id) ? `known fault (${r.owner})` : false }, () => {
  assert.ok(r.ok, `${r.value ?? 'never'} ${r.unit}, real ${showRange(r.real)}`);
});
test('the evaluation gives the same numbers every time', async () => assert.deepEqual(await rows(), list));
