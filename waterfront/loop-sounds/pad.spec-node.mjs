// The gamepad's pulses: never stronger than a light curb strike, and only for the player who drives with the pad.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PULSES, RECENT_MS, createPadWatch, padActive } from './pad.mjs';
import { impactFeedback } from '../gamepad-feedback.mjs';

test('every pulse is under a light curb strike, on both motors and in length', () => {
  const still = { hits: 0, impactSpeed: 0, speed: 10, lateral: 0, grounded: true, landingSpeed: 0 };
  const curb = impactFeedback({ impact: 0.3 }, { impact: 0 }, still, still);
  assert.ok(curb, 'a 0.3 strike rumbles');
  assert.deepEqual(Object.keys(PULSES).sort(), ['bank', 'find', 'rank']);
  for (const [id, list] of Object.entries(PULSES)) {
    assert.ok(list.length >= 1 && list.length <= 2, id);
    for (const p of list) {
      assert.ok(p.strong <= curb.strongMagnitude && p.weak <= curb.weakMagnitude, id + ' magnitudes');
      assert.ok(p.ms <= curb.duration && p.ms >= 20, id + ' length');
      assert.ok(p.at >= 0 && p.at < 0.5);
    }
  }
  assert.ok(PULSES.rank.length === 2 && PULSES.rank[1].at > PULSES.rank[0].at + 0.05, 'a rank-up beats twice');
});

test('the pad is in use when its stick leaves the dead zone or a trigger or button is down', () => {
  const pad = (axes = [0, 0, 0, 0], pressed = -1, value = 0) => ({ connected: true, axes, buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === pressed, value: i === pressed ? value : 0 })) });
  assert.equal(padActive(pad()), false, 'lying still');
  assert.equal(padActive(pad([0.08, -0.1, 0, 0])), false, 'inside the dead zone');
  assert.equal(padActive(pad([0.3, 0, 0, 0])), true, 'steering');
  assert.equal(padActive(pad([0, 0.5, 0, 0])), true, 'the stick forward (on foot)');
  assert.equal(padActive(pad(undefined, 7, 0.4)), true, 'the throttle trigger');
  assert.equal(padActive({ connected: true, axes: [0, 0], buttons: [{ pressed: false, value: 0.2 }] }), true, 'a half-pressed trigger');
  assert.equal(padActive({ ...pad([0.9, 0]), connected: false }), false, 'gone');
  assert.equal(padActive(null), false);
});

test('the pulse is for the player who moved the pad last, lately', () => {
  const w = createPadWatch();
  assert.equal(w.driving(0), false, 'no pad seen');
  w.pad(1000);
  assert.equal(w.driving(1500), true);
  w.other(2000);
  assert.equal(w.driving(2100), false, 'a key since: the keyboard drives');
  w.pad(3000);
  assert.equal(w.driving(3000 + RECENT_MS), true);
  assert.equal(w.driving(3001 + RECENT_MS), false, 'the pad put down a while ago');
  assert.deepEqual(w.info(4000), { sincePad: 1000, sinceOther: 2000 });
});
