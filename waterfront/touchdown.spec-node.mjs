// LC_ALL=C node --test waterfront/touchdown.spec-node.mjs
// The thump at the end of a jump (issue 557), through the game's own step and drawing math on the real hills.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createTouchdown, strengthOf, TOUCHDOWN } from './touchdown.mjs';
import { kerbPlan } from './contact-effects/kerb-sounds.mjs';
import { createRig, startAt, profileWorld, DT, HZ } from './physics-eval/rig.mjs';
import { createBodyFilter, drivingPose } from './driving-pose.mjs';
import { createDrawn } from './physics-eval/sink.mjs';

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
    const hit = touch.tick(rig.car, DT, false, rig.suspension.flight);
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

/** A jump off a hill at v m/s as the game draws it: the body's nose and lean (degrees), and how deep anything is in the road. */
function flightOf(v, { drop = .12, motion = true } = {}) {
  const world = profileWorld((z) => (z > -20 ? 0 : z > -60 ? .15 * (-20 - z) : Math.max(0, 6 + drop * (z + 60))), { cell: .5, from: -400 });
  const rig = createRig({ setup: 'street', world, car: startAt(v) }), draw = createDrawn(world, motion ? createTouchdown() : null), out = { air: [], land: [], sunk: 0, step: 0 };
  let last = null, flown = 0, landed = false, road = 0;
  for (let i = 0; i < 7 * HZ && out.land.length < HZ && rig.car.z > -380; i++) {
    const c = rig.car, s = rig.suspension;
    rig.step({ throttle: .3 });
    const d = draw(c, rig.car, s, rig.suspension), now = { nose: (rig.car.pitch + d.springs.pitch) / DEG, lean: (d.springs.roll - rig.car.roll) / DEG, own: d.springs.pitch / DEG, high: d.springs.offset, over: d.springs.offset - mean(d.springs.wheels), y: rig.car.y, up: rig.car.vy };
    out.sunk = Math.max(out.sunk, -Math.min(...d.wheels, ...d.floor));
    if (rig.car.grounded !== false && !out.air.length) { road = rig.car.vy; out.edge = d.springs.offset; }
    if (rig.car.grounded === false) { flown += DT; if (!landed) out.air.push(now); } else { if (flown > .4) landed = true; flown = 0; }
    if (landed) out.land.push(now);
    if (last && (flown || landed)) out.step = Math.max(out.step, Math.abs(now.nose - last.nose), Math.abs(now.lean - last.lean));
    last = now;
  }
  return { ...out, road, car: rig.car };
}
const spread = (l) => Math.max(...l) - Math.min(...l);

test('in a jump the nose dips 15 degrees or more, only down from its top on, and the car leans 8 degrees or more and comes back', () => {
  for (const v of [22, 28, 36]) {
    const { air } = flightOf(v), nose = air.map((p) => p.nose), lean = air.map((p) => Math.abs(p.lean)), top = nose.indexOf(Math.max(...nose));
    assert.ok(nose[top] - nose.at(-1) >= 15, `${v} m/s: nose ${(nose[top] - nose.at(-1)).toFixed(1)} degrees down`);
    assert.ok(top < nose.length * .5 && nose.slice(top).every((n, i, l) => n <= Math.min(...l.slice(0, i + 1)) + .5), `${v} m/s: up again`);
    assert.ok(Math.max(...lean) >= 8 && lean.at(-1) < Math.max(...lean) * .75, `${v} m/s: lean ${Math.max(...lean).toFixed(1)}, at the landing ${lean.at(-1).toFixed(1)}`);
  }
});

test('the car leaves the edge without a hop, and falls as fast as in life or a little faster', () => {
  for (const v of [22, 28, 36]) {
    const { air, road, edge } = flightOf(v);
    assert.ok(air.slice(0, 30).every((p) => p.up <= road), `${v} m/s: pushed up`);
    assert.ok(Math.max(...air.slice(0, 30).map((p) => p.high)) <= Math.max(0, edge) + .025, `${v} m/s: hops on its springs`);
    for (let i = 1; i < 6; i++) assert.ok(Math.abs(air[i].high - air[i - 1].high) < .015, `${v} m/s: ${(Math.abs(air[i].high - air[i - 1].high) * 100).toFixed(1)} cm in one frame`);
    const g = (air[3].up - air.at(-1).up) / ((air.length - 4) * DT) / 9.81;
    assert.ok(g >= 1 && g <= 1.15, `${v} m/s: ${g.toFixed(2)} g`);
  }
});

test('the landing is one deep squat, one small rebound, and then the car is still: no bounce', () => {
  for (const v of [22, 28, 36]) for (const drop of [0, .12]) {
    const { land: down } = flightOf(v, { drop }), over = down.map((p) => p.over), own = down.map((p) => p.own), low = over.indexOf(Math.min(...over)), rest = own.at(-1), name = `${v} m/s, drop ${drop}`;
    assert.ok(over[low] <= -.1 && low < .25 * HZ, `${name}: ${(over[low] * 100).toFixed(1)} cm at ${(low * DT).toFixed(2)} s`);
    assert.ok(Math.max(...over.slice(low)) <= .0254, `${name}: ${(Math.max(...over.slice(low)) * 100).toFixed(1)} cm up`);
    assert.ok(Math.max(...own.slice(low)) - rest <= 2, `${name}: nose ${(Math.max(...own.slice(low)) - rest).toFixed(1)} degrees up`);
    const later = down.slice(.8 * HZ | 0);
    assert.ok(later.every((p) => Math.abs(p.over) <= .0127 && Math.abs(p.own - rest) <= .5), `${name}: still moves ${(Math.max(...later.map((p) => Math.abs(p.over))) * 100).toFixed(1)} cm after 0.8 s`);
  }
});

test('the body\'s own motion never puts the car in the road, never jerks, and never changes how it drives', () => {
  for (const v of [22, 28, 36]) for (const drop of [0, .12]) {
    const a = flightOf(v, { drop }), b = flightOf(v, { drop, motion: false });
    assert.ok(a.sunk <= .05, `${v} m/s: ${(a.sunk * 100).toFixed(1)} cm in the road`);
    assert.ok(a.step <= 3, `${v} m/s: ${a.step.toFixed(1)} degrees in one frame`);
    assert.deepEqual(a.car, b.car);
  }
});

test('a short hop sets nothing off, and less motion means a third of it', () => {
  const springs = { offset: 0, pitch: 0, roll: 0, wheels: [0, 0, 0, 0] }, fly = (lasts) => ({ big: true, t: lasts * .2, left: lasts * .8, lasts, crook: { bank: .05 } });
  const hop = createTouchdown(); hop.tick({ grounded: false }, DT, false, fly(.3));
  assert.ok(Math.abs(hop.press(springs).pitch) < 1e-9);
  const jump = createTouchdown(); jump.tick({ grounded: false }, DT, false, { ...fly(1), left: 1 });
  for (let i = 1; i < .33 * HZ; i++) jump.tick({ grounded: false }, DT, false, { ...fly(1), left: 1 - i * DT });
  assert.ok(jump.press(springs).pitch > 8 * DEG);
  assert.ok(jump.press(springs, true).pitch <= jump.press(springs).pitch * .34);
  jump.clear();
  assert.equal(jump.press(springs), springs);
});
