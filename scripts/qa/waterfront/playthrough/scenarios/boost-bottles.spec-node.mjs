import assert from 'node:assert/strict';
import test from 'node:test';
import { afterBrake, brief, emptyPress, kept, lostToBrake, press, spoilt, stopWrong, weak } from './boost-bottles.mjs';

const MPH = 2.236936;
/** Notes of straight.page.js, one a step: 40 steps at `v` m/s, the button down for 5, and `add(k)` m/s on top in the k-th step after the
 *  press. The flame burns from the second step after the press on for `burns` steps; `brakes`: the step after the press with the brake down. */
const notes = (n, add, fired, { burns = 120, brakes = Infinity } = {}) => Array.from({ length: n }, (_, k) => {
  const after = k - 40, down = after >= 0 && after < 5;
  return [100 + k, 67 + (after >= 0 ? add(after) : 0), k, 0, 0, 0, 0, 1, Number(after >= brakes), 0, 0, 0, 0, 0, Number(down), Number(fired && after > 1 && after < 2 + burns)];
});

test('one press of the boost: the speed before it, what came on top, and how long its flame burnt', () => {
  const full = press(notes(170, (k) => Math.min(12, k * .4), true));
  assert.deepEqual(full, { from: +(67 * MPH).toFixed(1), gain: +(12 * MPH).toFixed(1), flame: true, seconds: 2 });
  assert.equal(press(notes(170, () => 9, true, { burns: 60 })).seconds, 1, 'the bottle of one second that he found too short');
  assert.deepEqual(press(notes(170, () => 0, false)), { from: full.from, gain: 0, flame: false, seconds: 0 });
  assert.equal(press(notes(160, (k) => k, true)), null, 'the try is still running');
  assert.equal(press(notes(39, () => 0, true)), null, 'the button was not down yet');
});

test('what comes long after the press is not the bottle\'s', () => {
  assert.equal(press(notes(260, (k) => (k > 126 ? 20 : 3), true)).gain, +(3 * MPH).toFixed(1));
});

test('the brake stops a boost: the flame goes out with it, and most of the bottle stays', () => {
  assert.equal(afterBrake(notes(170, () => 5, true, { burns: 30, brakes: 31 })), .02, 'one step, and it is out');
  assert.equal(afterBrake(notes(170, () => 5, true, { burns: 120, brakes: 32 })), 1.5, 'it burns on under the brake');
  assert.equal(afterBrake(notes(170, () => 5, true)), null, 'nobody braked');
  assert.equal(stopWrong({ after: .12, lost: 15, spent: .25 }), '', 'the picture after the pedal shows no flame any more');
  assert.equal(stopWrong({ after: .02, lost: 15, spent: null }), '', 'a build that does not tell what is in the meter');
  assert.match(stopWrong({ after: 1.02, lost: -10, spent: .7 }), /burnt on for 1.02 s/, 'a controller on the street, 2026-12-25: the burst held the gas down');
  assert.match(stopWrong({ after: .1, lost: 1.2, spent: .25 }), /took only 1.2 mph/);
  assert.match(stopWrong({ after: 0, lost: 15, spent: 1 }), /took 1 of a bottle/);
});

test('the brake is measured from its first step to its last', () => {
  const line = Array.from({ length: 40 }, (_, k) => { const q = Array(16).fill(0); q[1] = k < 20 ? 70 : Math.max(62, 70 - (k - 20) * .5); q[8] = k >= 20 && k < 35 ? 1 : 0; return q; });
  assert.equal(lostToBrake(line), +(7 * MPH).toFixed(1));
  assert.equal(lostToBrake(line.slice(0, 20)), null, 'nobody braked');
});

test('a weak bottle is one that added too little, not one whose boost ended in a crash or began behind a slow car', () => {
  const good = { from: 148.2, gain: 26.1, flame: true }, poor = { from: 148.2, gain: 9.4, flame: true }, none = { from: 148.2, gain: 1.2, flame: false };
  assert.deepEqual(weak([good, poor, none]), ['9.4 mph from 148.2', '1.2 mph from 148.2'], 'a press that did nothing on a free road is a fault');
  assert.deepEqual(weak([good, { ...none, hit: { key: 'traffic-43', wreck: true } }, { ...poor, from: 120, disturbed: true }]), []);
});

test('a bottle that burnt too short is one on a free road: a wreck puts the flame out, and that is not the bottle', () => {
  const good = { from: 148.2, gain: 26.1, flame: true, seconds: 1.9 }, short = { ...good, seconds: 1 };
  assert.deepEqual(brief([good, short]), ['1 s']);
  // (seen on 2026-12-29: a litter bin on the road before the press, 104 mph at the press, and a flame of 1.4 s)
  assert.deepEqual(brief([good, { from: 104.3, gain: 44.9, flame: true, seconds: 1.4, disturbed: true }, { ...short, hit: { key: 'traffic-43', wreck: true } }]), []);
});

test('a press is kept with what the car hit, so that a crash under a burning bottle is no fault of the bottle', () => {
  const car = { key: 'traffic-43', wreck: false }, full = { from: 148.2, gain: 26.1, flame: true, seconds: 2 }, poor = { ...full, gain: 4, seconds: 1 };
  const crashed = kept({ p: poor, hit: car }), touched = kept({ p: full, hit: car }), free = kept({ p: poor }), slow = kept({ p: { ...full, from: 104.3 } });
  assert.deepEqual([crashed, touched, free, slow].map(spoilt), [true, false, false, true], 'who touched something and did all the same is as good as any');
  assert.deepEqual(brief([crashed, touched, slow]), []); assert.deepEqual(weak([crashed, touched, slow]), []);
  assert.deepEqual(brief([free]), ['1 s'], 'on a free road it is the bottle'); assert.deepEqual(weak([free]), ['4 mph from 148.2']);
  assert.deepEqual(kept({ before: 3, p: full }), { before: 3, ...full }, 'nothing more to say of a good press');
});

test('a press with an empty meter has three tries, and a fourth only when the race paid into the meter during the third', async () => {
  const slow = { disturbed: true, flame: false }, paid = { flame: true, gain: 20, paid: 3 }, dark = { flame: false, gain: 0 }, fault = { flame: true, gain: 20 };
  for (const [what, tries, counted] of [
    ['a clean press', [dark], 1],
    ['too slow each time', [slow, slow, slow, dark], 3],
    ['the race paid each time', [paid, paid, paid, paid, dark], 4],
    ['the race paid during the third', [slow, slow, paid, dark], 4],
    ['the race paid at first, and then the car was too slow', [paid, paid, slow, dark], 3],
    ['an empty meter that boosts', [fault], 1],
    ['the same after a try that the race paid', [paid, fault], 2],
  ]) {
    let n = 0;
    assert.equal(await emptyPress(null, null, async () => tries[n++]), tries[counted - 1], what);
    assert.equal(n, counted, what);
  }
});
