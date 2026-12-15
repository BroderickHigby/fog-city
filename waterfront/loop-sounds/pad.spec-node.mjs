// The gamepad's pulses: never stronger than a light curb strike, and only for the player who drives with the pad.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PULSES, RECENT_MS, createPadWatch, padActive } from './pad.mjs';
import { createPad } from './pad.js';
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

/** A pretend page with one gamepad: its sticks, its actuator (`effects` as Chrome lists them) and the events. */
function pretendPad({ effects = ['dual-rumble', 'trigger-rumble'], actuator = true } = {}) {
  const played = [], listeners = {};
  const pad = {
    connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
    vibrationActuator: actuator ? { effects, playEffect: (type, o) => { played.push({ type, ...o }); return Promise.resolve('complete'); } } : null,
  };
  const nav = { getGamepads: () => [null, pad] };
  const target = { addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); } };
  const fire = (type, e = {}) => { for (const fn of listeners[type] ?? []) fn(e); };
  return { pad, nav, target, played, fire };
}

test('pad.js: a pulse goes to the pad the player drives with, as a light dual rumble, and not after a key', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let ms = 1000;
  const p = pretendPad();
  const pad = createPad({ nav: p.nav, target: p.target, now: () => ms });
  assert.equal(pad.pulse('bank'), false, 'the pad lies still: the keyboard may be driving');
  p.pad.axes[0] = 0.4; // (steering with the stick)
  pad.frame(1, true);
  p.pad.axes[0] = 0;
  ms += 500;
  assert.equal(pad.pulse('bank'), true);
  assert.deepEqual(p.played, [{ type: 'dual-rumble', startDelay: 0, duration: 40, strongMagnitude: 0.04, weakMagnitude: 0.18 }]);
  assert.equal(pad.pulse('rank'), true);
  assert.equal(p.played.length, 2, "the rank's second beat comes later");
  t.mock.timers.tick(160);
  assert.equal(p.played.length, 3);
  assert.equal(p.played[2].weakMagnitude, 0.24);
  assert.equal(pad.pulse('tick'), false, 'a tick is not felt');
  p.fire('keydown');
  ms += 10;
  assert.equal(pad.pulse('find'), false, 'a key since: the keyboard drives now');
  // (the pad again, looked at every 20 ticks while the player plays)
  p.pad.buttons[7].value = 0.6;
  pad.frame(5, true);
  assert.equal(pad.pulse('find'), false, 'not looked at yet');
  pad.frame(20, true);
  assert.equal(pad.pulse('find'), true);
  p.fire('pointerdown', { pointerType: 'mouse' });
  assert.equal(pad.pulse('find'), true, 'a mouse click does not put the pad down');
  p.fire('pointerdown', { pointerType: 'touch' });
  assert.equal(pad.pulse('find'), false, 'a touch does');
  assert.equal(pad.info().pulses, 4);
});

test('pad.js: no pad, a pad that cannot rumble, or a pad gone: no pulse and nothing thrown', () => {
  let ms = 0;
  const none = createPad({ nav: { getGamepads: () => [null, null] }, target: {}, now: () => ms });
  none.frame(30, true);
  assert.equal(none.pulse('bank'), false);
  assert.equal(createPad({ nav: undefined, target: {}, now: () => ms }).pulse('rank'), false, 'no navigator at all');

  for (const p of [pretendPad({ actuator: false }), pretendPad({ effects: ['trigger-rumble'] })]) {
    const pad = createPad({ nav: p.nav, target: p.target, now: () => ms });
    p.pad.axes[1] = -0.8;
    pad.frame(30, true);
    assert.equal(pad.pulse('bank'), false);
    assert.equal(pad.info().refused, 1);
    assert.equal(p.played.length, 0);
  }

  const p = pretendPad();
  const pad = createPad({ nav: p.nav, target: p.target, now: () => ms });
  p.pad.axes[0] = 0.5;
  pad.frame(30, false);
  assert.equal(pad.pulse('bank'), false, 'not looked at while the player neither drives nor walks (a menu)');
  pad.frame(30, true);
  assert.equal(pad.pulse('bank'), true);
  p.pad.connected = false;
  p.fire('gamepaddisconnected');
  assert.equal(pad.pulse('bank'), false, 'the pad gone');
  p.pad.vibrationActuator.playEffect = () => { throw new Error('no'); };
  p.pad.connected = true;
  p.fire('gamepadconnected');
  ms += 1;
  assert.doesNotThrow(() => pad.pulse('bank'));
});
