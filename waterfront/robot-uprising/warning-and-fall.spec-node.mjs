// The owner, 2026-12-25: "The character needs to fall down if too many robots come get him. And it needs to be clearly
// apparent that the robots are going to start attacking."
import test from 'node:test';
import assert from 'node:assert/strict';
import { TUNE, comeBack, createUprising, raid, rise, step } from './uprising.mjs';
import { createWaves, stepWaves } from './waves.mjs';
import { DEFEAT, beginDefeat, createDefeat, paceOf, placesBeside, stepDefeat } from './defeat.mjs';

const DT = 1 / 60, ON = ['hunt', 'strike', 'aim', 'stagger'];
const world = (over = {}) => ({ player: { x: 0, y: 0, z: 0 }, car: null, people: () => [], ground: () => 0, solid: () => false, ...over });
const crowd = (n) => Array.from({ length: n }, (_, i) => ({ id: i, x: 8 + i * 1.5, z: (i % 5) * 3 - 6, y: 0, heading: 0, v: 1, mode: 'walk' }));
/** Robots that stand round the player already. */
function ring(n, r = 3) {
  const s = createUprising(); rise(s); s.spread = false;
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; raid(s, { id: 100 + i, x: Math.sin(a) * r, z: -Math.cos(a) * r, y: 0, heading: a + Math.PI }); }
  for (const q of s.robots.values()) { q.phase = 'hunt'; q.t = 0; q.morph = 1; }
  return s;
}
/** Steps until `seconds` are over; each(s, t, events of the tick). */
function run(s, ctx, seconds, each, w = null) {
  for (let i = 0; i < seconds * 60; i++) { if (w) stepWaves(w, s, DT, ctx); step(s, DT, ctx); const now = s.events.concat(w?.events ?? []); s.events.length = 0; if (w) w.events.length = 0; if (each?.(s, i * DT, now) === false) return; }
}

test('every wave gives a warning, and nothing touches the player for three seconds or more after it', () => {
  const s = createUprising(3), w = createWaves(3), ctx = world({ people: () => crowd(9) }); rise(s);
  let warned = null, went = 0; const waves = [];
  run(s, ctx, 60, (u, t, now) => {
    u.health = TUNE.health;
    for (const e of now) {
      if (e.type === 'warn') { assert.ok(e.seconds >= 3, `${e.seconds} s`); warned = t; }
      if (e.type === 'attack') { assert.ok(t - warned >= 3, `after ${t - warned} s`); went++; waves.push(t - warned); }
      if (['struck', 'burned', 'aim', 'shoot'].includes(e.type)) assert.ok(warned !== null && went && t - warned >= 3, `${e.type} ${t - warned} s after the warning`);
    }
    // (they are beaten at once, so that the next wave comes)
    if (went && t - warned > 6) for (const r of [...u.robots.values()]) if (ON.includes(r.phase)) { r.phase = 'down'; r.t = 0; }
  }, w);
  assert.ok(went >= 2, `${went} attacks`); assert.ok(waves.every((v) => v < 6), 'and it does not last');
});

test('in the warning all of them turn to the player, stand and stare, and none comes nearer', () => {
  const s = createUprising(3), w = createWaves(3), ctx = world({ people: () => crowd(9) }); rise(s);
  let staring = 0, over = false; const from = new Map();
  run(s, ctx, 9, (u, t, now) => {
    over ||= now.some((e) => e.type === 'attack'); if (over) return false;
    for (const r of u.robots.values()) {
      if (!ON.includes(r.phase)) continue;
      const since = from.get(r.id) ?? { t, d: Math.hypot(r.x, r.z) }; from.set(r.id, since);
      assert.ok(Math.hypot(r.x, r.z) > since.d - .6, 'it stands');
      if (t - since.t > .8) { const a = Math.atan2(-r.x, r.z), off = Math.abs(Math.atan2(Math.sin(a - r.heading), Math.cos(a - r.heading))); assert.ok(off < .25, `turned to him (${off.toFixed(2)})`); staring++; }
    }
  }, w);
  assert.ok(over); assert.ok(staring > 60, `${staring} looks`);
});

// The owner, 2026-12-25: "when they die, I should fall down ... I should respawn."
test('with no health left he is beaten, once, on foot and in the car; the way he goes over is away from them', () => {
  for (const car of [null, { x: 0, z: 0, heading: 0, speed: 0, hl: 2.2, hw: .95 }]) {
    const s = ring(8); let beaten = 0, last = null;
    run(s, world({ car }), 60, (u, t, now) => { for (const e of now) if (e.type === 'beaten') { beaten++; last = e; } });
    assert.equal(beaten, 1); assert.equal(last.car, Boolean(car)); assert.ok(Math.abs(Math.hypot(last.x, last.z) - 1) < 1e-6); assert.equal(s.health, 0);
  }
});

test('nobody is beaten in the first ten seconds of an attack, whatever he does or does not do', () => {
  for (let seed = 1; seed <= 8; seed++) {
    const s = createUprising(seed), w = createWaves(seed); rise(s); let went = null, beaten = null;
    run(s, world({ people: () => crowd(9) }), 90, (u, t, now) => { for (const e of now) { if (e.type === 'attack') went ??= t; if (e.type === 'beaten') beaten = t; } return beaten === null; }, w);
    assert.ok(went !== null); assert.ok(beaten === null || beaten - went >= 10, `seed ${seed}: beaten after ${(beaten - went).toFixed(1)} s`);
  }
});

test('nobody touches him on the ground, and they step back from him', () => {
  const s = ring(8); s.health = 5; let since = null;
  run(s, world(), 8, (u, t, now) => {
    if (since !== null) assert.ok(!now.some((e) => ['struck', 'burned', 'aim', 'shoot'].includes(e.type)));
    if (now.some((e) => e.type === 'beaten')) since = t;
    if (since !== null) assert.equal(u.bolts.length, 0);
  });
  assert.ok(since !== null); assert.ok(Math.min(...[...s.robots.values()].map((r) => Math.hypot(r.x, r.z))) > 2.5);
});

test('he comes back whole, the fight is over and no robot is left; the next fight starts from new', () => {
  const s = ring(8); s.health = 5; run(s, world(), 4); assert.ok(s.beaten);
  comeBack(s); assert.equal(s.beaten, null); assert.equal(s.health, TUNE.health); assert.equal(s.on, false); assert.equal(s.robots.size, 0);
  run(s, world(), 5, (u, t, now) => { assert.equal(now.length, 0); });
  rise(s); assert.equal(s.on, true); assert.equal(s.broken, 0);
});

test('the big word: time runs slow at first, and he is back three seconds later by the clock on the wall, ten times in a row', () => {
  const d = createDefeat(); assert.equal(paceOf(d), 1);
  for (let n = 0; n < 10; n++) {
    beginDefeat(d); let wall = 0, back = false; assert.ok(paceOf(d) < .5);
    while (!back && wall < 9) { back = stepDefeat(d, DT * paceOf(d)); wall += DT; }
    assert.ok(back && Math.abs(wall - DEFEAT.back) < .1, `${wall.toFixed(2)} s`); assert.ok(wall <= 5); assert.equal(paceOf(d), 1);
  }
});

test('the places beside the car: the first is by the driver\'s door, none is in the car, all are within 100 ft', () => {
  const car = { x: 40, z: -7, heading: 1.1 }, half = { hw: .95, hl: 2.3 }, places = placesBeside(car, half), fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
  const right = (p) => -(p.x - car.x) * fz + (p.z - car.z) * fx, along = (p) => (p.x - car.x) * fx + (p.z - car.z) * fz;
  assert.ok(right(places[0]) < -half.hw - .4 && right(places[0]) > -2.6);
  for (const p of places) { assert.ok(Math.abs(right(p)) > half.hw + .4 || Math.abs(along(p)) > half.hl + .4); assert.ok(Math.hypot(p.x - car.x, p.z - car.z) < 35); }
  assert.ok(places.length > 60);
});
