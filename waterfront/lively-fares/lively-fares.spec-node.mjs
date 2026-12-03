// Lively fares: the run, the wave, the show's states and the rating (node --test).
import test from 'node:test';
import assert from 'node:assert/strict';
import { LIVELY, eagerPace, pathLeft, eagerHail } from './pace.mjs';
import { SHOW, createShow, stepShow, rateRide, tipCents } from './show.mjs';

test('the rider runs to the cab and eases to a walk for the hand plant', () => {
  assert.equal(eagerPace(10), LIVELY.run);
  assert.ok(eagerPace(10) >= 2.4, 'fast enough for the run clip');
  assert.ok(eagerPace(2) < LIVELY.run && eagerPace(2) > LIVELY.walk);
  assert.ok(eagerPace(.4) <= LIVELY.walk, 'a walking step at the door (the convertible rail plant slows it further)');
  let last = Infinity;
  for (let d = 12; d > 0; d -= .05) { const v = eagerPace(d); assert.ok(v <= last + 1e-9, 'never speeds up nearer the door'); last = v; }
  assert.equal(eagerPace(0), 0);
  assert.equal(pathLeft(0, 0, [{ x: 3, z: 4 }, { x: 3, z: 10 }]), 11);
});

test('the hail waves hard and never rests, and loops without a jump', () => {
  const plain = { activity: 'hail', t: 4 };
  const a = eagerHail(plain);
  assert.equal(a.activity, 'hail');
  for (let t = 0; t < 30; t += .01) {
    const h = eagerHail({ activity: 'hail', t });
    assert.ok(h.t >= 0 && h.t < 2.6, 'always inside the 2.6 s wave window, never the rest');
  }
  // clip time = t * 0.62 mod 0.53: the fold point lands on a whole cycle
  const cyc = (t) => (t * .62) % .53;
  assert.ok(Math.abs(cyc(LIVELY.waveLoop - 1e-9) - .53) < 1e-6 || cyc(LIVELY.waveLoop - 1e-9) < 1e-6);
  assert.deepEqual(eagerHail({ activity: 'wait' }), { activity: 'wait' });
  assert.equal(eagerHail(null), null);
});

const MOOD = { name: 'Tourist', line: 'First time in San Francisco!' };
function run(script) {
  let show = createShow();
  const seen = [];
  for (const [seconds, obs] of script) {
    for (let t = 0; t < seconds; t += 1 / 60) {
      const r = stepShow(show, obs, 1 / 60);
      show = r.show;
      for (const c of r.cues) seen.push({ ...c, stage: show.stage });
    }
  }
  return { show, seen, types: seen.map((c) => c.type) };
}

test('a whole fare: hail, run, hop in, the line, the meter flourish, hop out, the tip, the rating, the next arrow', () => {
  const pay = { fare: 1200, speedTip: 450, styleTip: 0, calm: 0, multiplier: 1, total: 1650, late: false, line: 'I saw everything!', poorLine: 'Was the bumper part of the tour?' };
  const { show, seen, types } = run([
    [1, { tripId: 'a', phase: 'pickup', rider: 'waiting', mood: MOOD }],
    [2, { tripId: 'a', phase: 'pickup', rider: 'hailing', mood: MOOD }],
    [1.5, { tripId: 'a', phase: 'pickup', rider: 'approaching', mood: MOOD }],
    [1.6, { tripId: 'a', phase: 'pickup', rider: 'boarding', mood: MOOD }],
    [30, { tripId: 'a', phase: 'drop', rider: 'boarded', mood: MOOD }],
    [.2, { tripId: 'a', phase: 'complete', rider: 'boarded', mood: MOOD }],
    [1.5, { tripId: null, phase: null, rider: 'exiting', mood: null, pay }],
    [1, { tripId: null, phase: null, rider: 'walking-off', mood: null, pay }],
    [3, { tripId: null, phase: null, rider: 'walking-off', mood: null, pay, target: true }],
  ]);
  assert.deepEqual(types, ['hail', 'run', 'hop-in', 'caption', 'flourish', 'hop-out', 'tip', 'sound', 'rating', 'parting', 'next']);
  const caption = seen.find((c) => c.type === 'caption');
  assert.equal(caption.text, MOOD.line);
  assert.equal(caption.who, 'Tourist');
  assert.deepEqual(seen.find((c) => c.type === 'tip'), { type: 'tip', cents: 450, total: 1650, stage: 'paid' });
  assert.equal(seen.find((c) => c.type === 'sound').id, 'cash');
  assert.equal(seen.find((c) => c.type === 'rating').text, '★★★★★ Fast!');
  assert.equal(show.stage, 'idle');
});

test('the cues come once each, in time', () => {
  const pay = { fare: 1000, speedTip: 0, styleTip: 0, calm: 600, multiplier: 1, total: 1600, late: false, line: 'Smooth' };
  let show = createShow(), t = 0;
  const at = {};
  const steps = [[0, { tripId: 'b', phase: 'pickup', rider: 'boarding', mood: MOOD }], [1, { tripId: 'b', phase: 'drop', rider: 'boarded', mood: MOOD }],
    [5, { tripId: 'b', phase: 'complete', rider: 'exiting', mood: MOOD, pay }], [9, { tripId: null, rider: 'gone', pay, target: true }]];
  for (let i = 0; i < 60 * 12; i++, t += 1 / 60) {
    const obs = [...steps].reverse().find(([from]) => t >= from)[1];
    const r = stepShow(show, obs, 1 / 60);
    show = r.show;
    for (const c of r.cues) { assert.equal(at[c.type], undefined, c.type + ' twice'); at[c.type] = t; }
  }
  assert.ok(Math.abs(at.flourish - at.caption - SHOW.flourishAfter) < .05, 'the flourish follows the line');
  assert.ok(Math.abs(at.rating - at.tip - SHOW.ratingAfter) < .05, 'the rating follows the tip pop');
  assert.ok(at.next >= 9 && at.next - at.tip >= SHOW.ratingAfter + SHOW.nextAfter - .05, 'the arrow waits for the next pick-up and for the rating');
});

test('a fare called off before the ride ends the show; the cab rolling off goes back to the hail', () => {
  const r1 = run([[1, { tripId: 'c', phase: 'pickup', rider: 'approaching' }], [.5, { tripId: 'c', phase: 'pickup', rider: 'waiting' }], [.5, { tripId: null, phase: null, rider: 'leaving' }]]);
  assert.deepEqual(r1.types, ['hail', 'run', 'end']);
  assert.equal(r1.show.stage, 'idle');
  // a new trip mid-show starts over
  const r2 = run([[1, { tripId: 'd', phase: 'pickup', rider: 'approaching' }], [1, { tripId: 'e', phase: 'pickup', rider: 'hailing' }]]);
  assert.deepEqual(r2.types, ['hail', 'run', 'hail']);
  assert.equal(r2.show.count, 2);
});

test('the rating reads the ride', () => {
  assert.equal(rateRide({ fare: 1000, speedTip: 0, total: 1000, late: true }).text, '★★☆☆☆ Late…');
  assert.equal(rateRide({ fare: 1000, speedTip: 300, total: 1300, line: 'p', poorLine: 'p' }).stars, 3);
  assert.equal(rateRide({ fare: 1000, speedTip: 50, multiplier: 3, total: 3300 }).word, 'Stylish!');
  assert.equal(rateRide({ fare: 1000, speedTip: 50, calm: 400, multiplier: 1, total: 1450 }).word, 'Smooth!');
  assert.equal(rateRide({ fare: 1000, speedTip: 10, calm: 0, multiplier: 1, total: 1010 }).text, '★★★★☆ Thanks!');
  assert.equal(tipCents({ fare: 1000, total: 1450 }), 450);
  assert.equal(tipCents(null), 0);
});

test('the next fare booked during the rating still gets its arrow, before its hail', () => {
  const pay = { fare: 1000, speedTip: 400, total: 1400, line: 'Yes' };
  const { types } = run([[.5, { tripId: 'f', phase: 'pickup', rider: 'boarding', mood: MOOD }], [2, { tripId: 'f', phase: 'drop', rider: 'boarded', mood: MOOD }],
    [1, { tripId: null, rider: 'exiting', pay }], [1.5, { tripId: 'g', phase: 'pickup', rider: 'waiting', mood: MOOD }]]);
  assert.deepEqual(types.slice(-3), ['parting', 'next', 'hail']);
});
