// LC_ALL=C node --test waterfront/robot-uprising/fair-time.spec-node.mjs
// The owner, 2026-12-25: "we have the robots running towards us in a reasonable amount of time, so we're able to shoot them."
// In the open, on foot and in a standing car, in an early, a middle and the largest wave, against a player who does nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LOST, TUNE, createUprising, hit, rise, step } from './uprising.mjs';
import { createWaves, stepWaves } from './waves.mjs';

const DT = 1 / 60, CAR = { x: 0, z: 0, heading: 0, speed: 0, hw: 1, hl: 2.3 };
const crowd = (seed) => { let k = seed; const rnd = () => (k = (k * 16807) % 2147483647) / 2147483647; return Array.from({ length: 24 }, (_, i) => { const a = rnd() * Math.PI * 2, d = 4 + rnd() * 55; return { id: i, x: Math.sin(a) * d, z: -Math.cos(a) * d, y: 0, heading: rnd() * 6, v: 1.3, mode: 'walk' }; }); };
/** One wave: when it attacks, and of each robot how long it was there to shoot at before its first blow. */
function wave(n, seed, car) {
  const s = createUprising(seed), w = createWaves(seed), people = crowd(seed + 4), seen = new Map(), struck = new Map(); let attack = null;
  const ctx = { player: { x: 0, y: 0, z: 0 }, car, people: () => people, ground: () => 0, solid: () => false, sees: () => true, view: 0 };
  rise(s); w.n = n - 1; w.phase = 'rest'; w.t = 99;
  for (let t = 0; t < 40; t += DT) {
    stepWaves(w, s, DT, ctx); step(s, DT, ctx); if (w.n !== n) break;
    s.health = 100; s.beaten = null; // (he stands through it all)
    if (s.events.some((e) => e.type === 'attack')) attack ??= t; s.events.length = w.events.length = 0;
    for (const r of s.robots.values()) {
      if (!seen.has(r.id) && (r.phase === 'hunt' || (r.phase === 'turn' && r.morph > .6))) seen.set(r.id, t);
      if (r.phase === 'strike' && r.struck && !struck.has(r.id)) struck.set(r.id, t);
      if (t > struck.get(r.id) + .5 && r.phase !== 'down') hit(s, r, 99); // (gone after its blow, so the next one gets there)
    }
  }
  return { attack, blows: [...struck].map(([id, t]) => ({ t, time: t - seen.get(id) })) };
}
for (const [where, car] of [['on foot', null], ['in the car', CAR]]) test(`a fair time to shoot, ${where}: 3 s or more from a robot's first sight to its first blow, and never more than three blows in one second`, () => {
  for (const n of [1, 2, 4, 12]) for (let seed = 1; seed <= 10; seed++) {
    const { attack, blows } = wave(n, seed, car), at = `wave ${n}, seed ${seed}`;
    assert.ok(blows.length >= 5, `${at}: ${blows.length} came`);
    assert.ok(blows[0].t - attack >= 3, `${at}: the first blow ${(blows[0].t - attack).toFixed(1)} s after the attack began`);
    for (const b of blows) {
      assert.ok(b.time >= 3, `${at}: only ${b.time.toFixed(1)} s to shoot`);
      assert.ok(blows.filter((o) => o.t >= b.t && o.t < b.t + 1).length <= 3, `${at}: too many at once`);
    }
  }
});
test('and they do come: the first blow within 8 s of the attack', () => { for (let seed = 1; seed <= 10; seed++) { const { attack, blows } = wave(1, seed, null); assert.ok(blows[0].t - attack <= 8, `${blows[0].t - attack}`); } });

/** One wave against somebody who does nothing but stand, run sideways at `pace` m/s, sit in the car, or drive it at `pace` m/s back and forth over 120 m of a street: when the shots come, s after the attack, and how long after the start of the wave he is beaten. */
function shotsAt(n, seed, still, pace) {
  const car = still && { ...still, speed: pace };
  const s = createUprising(seed), w = createWaves(seed), people = crowd(seed + 4), player = { x: 0, y: 0, z: 0 }, ctx = { player, car, people: () => people, ground: () => 0, solid: () => false, sees: () => true, view: 0 };
  let attack = null, first = null, last = 0, gap = 0, down = null, turn = -1; rise(s); w.n = n - 1; w.phase = 'rest'; w.t = 99;
  for (let t = 0; t < 40 && !(t - attack > 20 && attack !== null); t += DT) {
    // (who drives leaves some behind: they are people again, and others only turn into robots)
    const there = [...s.robots.values()].filter((r) => (car && pace ? ['hunt', 'aim', 'strike', 'stagger'].includes(r.phase) : r.phase !== 'down') && !(r.lost & LOST.armR)).sort((a, b) => Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z)), near = there[0];
    if (attack !== null && car && pace) { car.z += turn * pace * DT; if (Math.abs(car.z) > 60) turn = -turn; car.heading = turn < 0 ? 0 : Math.PI; player.z = car.z; }
    if (attack !== null && near && pace && !car) { const d = Math.hypot(near.x - player.x, near.z - player.z) || 1; player.x -= (near.z - player.z) / d * pace * DT; player.z += (near.x - player.x) / d * pace * DT; }
    stepWaves(w, s, DT, ctx); step(s, DT, ctx); if (w.n !== n) break;
    if (s.beaten || s.health <= 0) down ??= t; s.beaten = null; if (down !== null) s.health = 100;
    for (const e of s.events) { if (e.type === 'attack') { attack ??= t; last = t; } if (e.type === 'shoot') { first ??= t - attack; last = t; } } s.events.length = w.events.length = 0;
    if (attack === null) continue;
    if (!near || Math.hypot(near.x - player.x, near.z - player.z) > 30.48) last = t; else if (first !== null) gap = Math.max(gap, t - last);
  }
  return { first, gap, down };
}
// (issue 462, test 10. Before, all that had reached him only struck: 6 to 16 s went by without a shot)
// (who drives runs over some that aim at him. The slow ones were left alone longest: up to 4.2 s at 13 mph)
const DRIVES = [[7, 3], [11, 5], [13, 6], [16, 7], [18, 8], [30, 13.4], [45, 20]].map(([mph, pace]) => [`who drives at ${mph} mph`, CAR, pace]);
for (const [who, car, pace] of [['who stands', null, 0], ['who runs sideways', null, 6.9], ['in the car', CAR, 0], ...DRIVES]) test(`they shoot back at one ${who}: the first shot within 5 s of the attack, then never 2 s without one while they are within 100 ft`, () => {
  for (const n of [1, 2, 4, 12]) for (let seed = 1; seed <= 10; seed++) {
    const { first, gap } = shotsAt(n, seed, car, pace), at = `wave ${n}, seed ${seed}`;
    assert.ok(first !== null && first <= 5, `${at}: the first shot after ${first} s`);
    assert.ok(gap <= 2, `${at}: ${gap.toFixed(1)} s without a shot`);
  }
});
test('he who does nothing is not beaten in the first 10 seconds of any wave, on foot or in the car (issue 587, test 1)', () => {
  for (const car of [null, CAR]) for (const n of [1, 2, 4, 12]) for (let seed = 1; seed <= 10; seed++) { const { down } = shotsAt(n, seed, car, 0); assert.ok(down === null || down >= 10, `${car ? 'car' : 'foot'}, wave ${n}, seed ${seed}: beaten after ${down?.toFixed(1)} s`); }
});
