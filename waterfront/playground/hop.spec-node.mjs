// The cover of a jump (hop.mjs): it always ends, and the car is put there only once the city is in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HOP, startHop, stepHop } from './hop.mjs';

/** Steps of 0.1 s until the phase is one of `ends`; `city(t)` says { whole, built }. */
function run(hop, city, ends = ['done', 'failed']) {
  const seen = [];
  for (let t = 0; t < 90; t += 0.1) {
    if (seen.at(-1)?.phase !== hop.phase) seen.push({ phase: hop.phase, at: +t.toFixed(1) });
    if (ends.includes(hop.phase)) break;
    hop = stepHop(hop, 0.1, city(t));
  }
  return seen;
}

test('the picture stays a moment, waits for the streets, and goes', () => {
  assert.deepEqual(run(startHop(), () => ({})).map((s) => s.phase), ['move', 'load', 'fade', 'done']);
  const quick = run(startHop(), () => ({ built: true })).at(-1).at;
  assert.ok(quick >= HOP.least + HOP.fade - 0.11 && quick < HOP.least + HOP.fade + 0.5, 'gone after ' + quick + ' s');
  const slow = run(startHop(), (t) => ({ built: t > 4 }));
  assert.ok(slow.find((s) => s.phase === 'fade').at >= 4);
});

test('streets that never finish do not hold the player for ever', () => {
  const seen = run(startHop(), () => ({ built: false }));
  assert.equal(seen.at(-1).phase, 'done');
  assert.ok(seen.find((s) => s.phase === 'fade').at <= HOP.most + 0.3);
});

test('before the rest of the city is in, nothing is moved; it waits, or says that it failed', () => {
  const seen = run(startHop(false), (t) => ({ whole: t > 6 }));
  assert.deepEqual(seen.map((s) => s.phase), ['rest', 'move', 'load', 'fade', 'done']);
  assert.ok(seen[1].at >= 6);
  assert.deepEqual(run(startHop(false), () => ({ whole: false })).map((s) => s.phase), ['rest', 'failed']);
});

test('the last details are waited for until a jump has had its time, the streets for as long as they take', () => {
  const fades = (city) => run(startHop(), city).find((s) => s.phase === 'fade').at;
  const tree = fades((t) => ({ stands: t > 0.5, built: false })); // (a tree never comes)
  assert.ok(tree >= HOP.enough && tree < HOP.enough + 0.4, 'goes after ' + tree + ' s');
  assert.ok(fades((t) => ({ stands: t > 0.5, built: t > 1 })) < 1.4); // (all is there sooner)
  const streets = fades((t) => ({ stands: t > 4, built: false }));
  assert.ok(streets >= 4 && streets < 4.4, 'goes after ' + streets + ' s');
});
