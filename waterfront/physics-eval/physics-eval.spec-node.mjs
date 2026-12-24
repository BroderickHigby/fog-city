// The physics evaluation as tests. Each row of eval.mjs must stay inside its real range. The faults found
// on 2026-12-24 are listed in KNOWN: they run as `todo` (they show, but fail no build). When a fix makes
// a row right, take it off the list, so that it cannot go wrong again.
import assert from 'node:assert/strict';
import test from 'node:test';
import { rows, showRange } from './eval.mjs';

const KNOWN = new Set([
  // car handling (src/sim/race-driving.ts, reference-driving.ts, car.ts, suspension.mjs)
  'race-braked-slide', 'rival-braked-slide', 'race-momentum-stopped', 'rival-momentum-stopped',
  'race-stop', 'rival-stop', 'race-corner-40', 'race-corner-60', 'rival-corner-40', 'rival-corner-60', 'rival-grip',
  'street-corner-40', 'street-corner-60', 'tip-over', 'rollover-slide',
  'side-hit-push-20', 'side-hit-push-45', 'side-hit-spin-45', 'wall-5',
  'street-tunnel-thin-wall', 'race-tunnel-thin-wall', 'rival-tunnel-thin-wall',
  // wrecks and street objects (physics/engine.mjs, race/rockets, knockables, promenade/ferry-stalls.js)
  'cart-hit', 'cart-moves', 'wreck-snag', 'wreck-slide', 'wreck-driven', 'wreck-momentum', 'blast-mass', 'post-loss-race',
  'knock-100-speed', 'knock-400-loss', 'knock-400-speed', 'knock-1000-loss', 'knock-1000-speed',
]);

const list = await rows();
for (const r of list) test(`${r.id}: ${r.what}`, { todo: KNOWN.has(r.id) ? `known fault (${r.owner})` : false }, () => {
  assert.ok(r.ok, `${r.value ?? 'never'} ${r.unit}, real ${showRange(r.real)}`);
});
test('the evaluation gives the same numbers every time', async () => assert.deepEqual(await rows(), list));
