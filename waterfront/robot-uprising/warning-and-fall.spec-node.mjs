// The owner, 2026-12-25: "The character needs to fall down if too many robots come get him. And it needs to be clearly
// apparent that the robots are going to start attacking."
import test from 'node:test';
import assert from 'node:assert/strict';
import { FALL, TUNE, createUprising, raid, rise, step } from './uprising.mjs';
import { WAVE, createWaves, stepWaves } from './waves.mjs';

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

test('too many robots on him: he falls, also with health left; two never bring him down that way', () => {
  for (const n of [5, 8]) {
    const s = ring(n); let at = null; run(s, world(), 6, (u, t, now) => { u.health = TUNE.health; if (now.some((e) => e.type === 'fall')) { at = t; return false; } });
    assert.ok(at !== null && at > .8 && at < 4, `${n} robots: ${at}`);
  }
  const s = ring(2); run(s, world(), 12, (u, t, now) => { u.health = TUNE.health; assert.ok(!now.some((e) => e.type === 'fall')); });
});

test('with no health left he falls too, and the fight goes on', () => {
  const s = ring(3); let fell = false; s.health = 5;
  run(s, world(), 5, (u, t, now) => { fell ||= now.some((e) => e.type === 'fall'); });
  assert.ok(fell); assert.equal(s.on, true); assert.ok(s.health >= 50);
});

test('nobody touches him on the ground; he stands within 3.5 s, with room and a moment to breathe', () => {
  const s = ring(8); let fell = null, up = null, health = 0, near = 9, hurt = null;
  run(s, world(), 20, (u, t, now) => {
    for (const e of now) {
      if (e.type === 'fall') { fell = t; health = u.health; }
      if (e.type === 'up') { up = t; near = Math.min(...[...u.robots.values()].map((r) => Math.hypot(r.x, r.z))); assert.ok(u.health >= 50, 'enough health to go on'); }
      if (fell !== null && ['struck', 'burned'].includes(e.type)) { hurt ??= t; }
    }
    if (fell !== null && up === null) { assert.ok(u.health >= health); assert.equal(u.bolts.length, 0); }
    return hurt === null;
  });
  assert.ok(up - fell <= 3.5, `${(up - fell).toFixed(2)} s on the ground`); assert.ok(near > 2.5, `the nearest ${near.toFixed(1)} m off`);
  assert.ok(hurt - up >= 1.5, `hurt ${(hurt - up).toFixed(2)} s after he stood`); assert.ok(Math.abs(FALL.down + FALL.lie + FALL.up - (up - fell)) < .1);
});

test('three falls in one wave end the fight, and a new wave starts the count again', () => {
  const s = ring(8); let falls = 0, over = null;
  run(s, world(), 60, (u, t, now) => { for (const e of now) { falls += e.type === 'fall'; if (e.type === 'overrun') over = t; } return over === null; });
  assert.equal(falls, 3); assert.ok(over !== null); assert.equal(s.on, false);
  const u = createUprising(), w = createWaves(); rise(u); u.falls = 2; stepWaves(w, u, DT, world()); assert.equal(u.falls, 0);
});

test('in the car he does not fall', () => {
  const s = ring(8); const ctx = world({ car: { x: 0, z: 0, heading: 0, speed: 0, hl: 2.2, hw: .95 } });
  let over = false; run(s, ctx, 60, (u, t, now) => { assert.ok(!now.some((e) => e.type === 'fall')); over ||= now.some((e) => e.type === 'overrun'); });
  assert.ok(over);
});
