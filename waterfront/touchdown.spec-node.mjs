// LC_ALL=C node --test waterfront/touchdown.spec-node.mjs
// The thump at the end of a jump (issue 557), through the game's own step and drawing math on the real hills.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createTouchdown, strengthOf, TOUCHDOWN } from './touchdown.mjs';
import { kerbPlan } from './contact-effects/kerb-sounds.mjs';
import { createRig, startAt, profileWorld, DT, HZ } from './physics-eval/rig.mjs';
import { createBodyFilter, drivingPose } from './driving-pose.mjs';

const DEG = Math.PI / 180;
const land = (fall, seconds = 1) => {
  const t = createTouchdown();
  for (let i = 0; i < seconds * HZ; i++) t.tick({ grounded: false }, DT);
  return [t, t.tick({ grounded: true, landingSpeed: fall }, DT)];
};
const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;

/** A 15 % ramp with a drop to a flat, at v m/s: how far the drawn body comes down over its wheels, frame by frame from the touch. */
function dips(v, thump) {
  const world = profileWorld((z) => (z > -20 ? 0 : z > -60 ? .15 * (-20 - z) : 0), { cell: .5, from: -400 });
  const rig = createRig({ setup: 'street', world, car: startAt(v) }), filter = createBodyFilter(), touch = createTouchdown(), out = [];
  let landed = 0, before = null;
  for (let i = 0; i < 6 * HZ && out.length < HZ * 1.2; i++) {
    const c = rig.car, s = rig.suspension;
    rig.step({ throttle: .3 });
    const hit = touch.tick(rig.car, DT);
    if (hit && !landed) { landed = hit; before = c; }
    touch.frame(DT);
    const r = drivingPose(c, rig.car, s, rig.suspension, 1), raw = filter.apply(r.car, r.suspension, DT), p = thump ? touch.press(raw) : raw;
    if (landed) out.push(mean(p.wheels) - p.offset);
  }
  return { out, landed, before, after: rig.car };
}

test('a jump lands with a thump, a hop over a bump or a curb does not, and nobody hears one from a wreck', () => {
  assert.equal(strengthOf(.2, 9), 0);
  assert.equal(strengthOf(.6, 1), TOUCHDOWN.least);
  assert.ok(strengthOf(1, 4) < strengthOf(1, 7) && strengthOf(1, 30) === 1);
  assert.ok(land(6)[1] > .5);
  const t = createTouchdown();
  for (let i = 0; i < HZ; i++) t.tick({ grounded: false }, DT);
  assert.equal(t.tick({ grounded: true, landingSpeed: 9 }, DT, true), 0);
  assert.equal(t.shake(), null);
});

test('the springs press in by 8 cm or more, once, and are back within 0.6 s', () => {
  for (const v of [20, 28, 36]) {
    const { out, landed } = dips(v, true), plain = dips(v, false).out, deepest = Math.max(...out);
    assert.ok(landed, v + ' m/s jumped');
    assert.ok(deepest >= .08 && deepest <= .125, `${v} m/s: ${(deepest * 100).toFixed(1)} cm`);
    assert.ok(deepest > Math.max(...plain), 'more than the springs alone');
    assert.ok(out.slice(HZ * .6 | 0).every((d) => Math.abs(d) < .025), `${v} m/s: still ${(Math.max(...out.slice(HZ * .6 | 0).map(Math.abs)) * 100).toFixed(1)} cm after 0.6 s`);
  }
});

test('the camera knock is short, stronger for a harder landing, and off for a player who asks for less motion', () => {
  const peak = (fall) => { const [t] = land(fall); let most = 0, last = 0; for (let s = 0; s < 1; s += 1 / 240) { const k = t.shake(); if (k) { most = Math.max(most, Math.abs(k.x)); last = s; } t.frame(1 / 240); } return { most: most / DEG, last }; };
  const soft = peak(2.5), hard = peak(9);
  assert.ok(soft.most > .15 && hard.most > soft.most * 2 && hard.most < 1.4, `${soft.most} ${hard.most}`);
  assert.ok(hard.last <= .4);
  assert.equal(land(9)[0].shake(true), null);
});

test('the sound of a real landing goes deep, and deeper for a harder one; a small drop sounds as before', () => {
  const low = (level, jump = true) => Math.min(...kerbPlan({ kind: 'landing', level, gain: level, jump }).layers.map((l) => l.rate));
  assert.ok(low(.8, false) > .85);
  assert.ok(low(.6) < .6 && low(1) < low(.6));
  assert.ok(kerbPlan({ kind: 'landing', level: 1, gain: 1, jump: true }).layers.every((l) => l.delay < .05));
});

test('the car drives on: a second after the landing it has 85 % of its speed and goes the same way, within 6 degrees', () => {
  const way = (c) => c.heading + Math.atan2(c.lateral, c.speed);
  for (const v of [20, 28, 36]) {
    const { before, after } = dips(v, true);
    assert.ok(Math.hypot(after.speed, after.lateral) > .85 * Math.hypot(before.speed, before.lateral));
    assert.ok(Math.abs(way(after) - way(before)) < 6 * DEG, `${v} m/s: ${((way(after) - way(before)) / DEG).toFixed(1)} degrees`);
  }
});
