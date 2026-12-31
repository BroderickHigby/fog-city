// LC_ALL=C node --test waterfront/robot-uprising/fair-time.spec-node.mjs
// The owner, 2026-12-25: "we have the robots running towards us in a reasonable amount of time, so we're able to shoot them."
// In the open, on foot and in a standing car, in an early, a middle and the largest wave, against a player who does nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LOST, TUNE, createUprising, hit, raid, rise, step } from './uprising.mjs';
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

/** One wave against somebody who does nothing but stand, run sideways at `pace` m/s, sit in the car, or drive it at `pace` m/s back and forth over 120 m of a street (less than 0: he backs up; a function tells the pace at each second). `left`: he has shot all but so many as soon as they come. `out`: s after the attack he gets out. When the shots come, s after the attack, how long after the start of the wave he is beaten, and the most that aimed at one time. */
function shotsAt(n, seed, still, pace, { left = Infinity, out = Infinity } = {}) {
  const car = still && { ...still }, paceAt = typeof pace === 'function' ? pace : () => pace;
  const s = createUprising(seed), w = createWaves(seed), people = crowd(seed + 4), player = { x: 0, y: 0, z: 0 }, ctx = { player, car, people: () => people, ground: () => 0, solid: () => false, sees: () => true, view: 0 };
  let attack = null, first = null, last = 0, gap = 0, down = null, turn = -1, most = 0; rise(s); w.n = n - 1; w.phase = 'rest'; w.t = 99;
  for (let t = 0; t < 40 && !(t - attack > 20 && attack !== null); t += DT) {
    const v = attack === null ? 0 : paceAt(t - attack);
    if (attack !== null && t - attack > out) ctx.car = null;
    // (who drives leaves some behind: they are people again, and others only turn into robots)
    const there = [...s.robots.values()].filter((r) => (car && pace ? ['hunt', 'aim', 'strike', 'stagger'].includes(r.phase) : r.phase !== 'down') && !(r.lost & LOST.armR)).sort((a, b) => Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z)), near = there[0];
    if (ctx.car) { const way = turn * Math.sign(v); car.speed = v; car.z += turn * v * DT; if (car.z * way > 60) turn = -turn; car.heading = turn < 0 ? 0 : Math.PI; player.z = car.z; }
    if (near && v && !car) { const d = Math.hypot(near.x - player.x, near.z - player.z) || 1; player.x -= (near.z - player.z) / d * v * DT; player.z += (near.x - player.x) / d * v * DT; }
    if (attack !== null) for (const r of [...s.robots.values()].filter((o) => ['turn', 'hunt', 'aim', 'strike', 'stagger'].includes(o.phase)).slice(left)) hit(s, r, 99);
    stepWaves(w, s, DT, ctx); step(s, DT, ctx); if (w.n !== n) break;
    if (s.beaten || s.health <= 0) down ??= t; s.beaten = null; if (down !== null) s.health = 100;
    for (const e of s.events) { if (e.type === 'attack') { attack ??= t; last = t; } if (e.type === 'shoot') { first ??= t - attack; last = t; } } s.events.length = w.events.length = 0;
    most = Math.max(most, [...s.robots.values()].filter((r) => r.phase === 'aim').length);
    if (attack === null) continue;
    if (!near || Math.hypot(near.x - player.x, near.z - player.z) > 30.48) last = t; else if (first !== null) gap = Math.max(gap, t - last);
  }
  return { first, gap, down, most };
}
const bursts = (top, on, off) => (t) => { const k = t % (on + off); return Math.max(0, Math.min(top, k * 6, (on - k) * 10)); }; // (he drives, brakes and stands, again and again)
// (issue 462, test 10. Before, all that had reached him only struck: 6 to 16 s went by without a shot)
// (who drives runs over some that aim at him. The slow ones were left alone longest: up to 4.2 s at 13 mph)
const DRIVES = [[7, 3], [11, 5], [13, 6], [16, 7], [18, 8], [30, 13.4], [45, 20]].map(([mph, pace]) => [`who drives at ${mph} mph`, CAR, pace]);
// (who stops after a fast drive had only runners round him, up to 3.2 s. Not held here: who starts out of a crowd that has stood round him for long blows them up one after
// the other, and each pushes the others off their aim: 2.7 s at the longest)
const STOPS = [['who drives 5 s and stands 5 s', CAR, bursts(15, 5, 5)], ['who drives 6 s and then stands', CAR, bursts(20, 6, 99)], ['who gets out after a fast drive', CAR, 15, { out: 5 }], ['who backs up at 6 mph', CAR, -2.6], ['who backs up at 8 mph', CAR, -3.5]];
// (the last ones of a wave struck, rested and only then aimed: 3 s with one left, 2.5 s with two. The last one of all runs to him when it is far off, and the push of a slow car can break an aim)
const LAST = [[1, 2.8], [2, 2.2]].flatMap(([left, most]) => [['who stands', null, 0], ['who runs sideways', null, 6.9], ['in the car', CAR, 0], ['who drives at 7 mph', CAR, 3], ['who backs up at 7 mph', CAR, -3]].map(([who, car, pace]) => [`${who}, with ${left} of them left`, car, pace, { left }, [1, 4], most]));
for (const [who, car, pace, more, waves = [1, 2, 4, 12], pause = 2] of [['who stands', null, 0], ['who runs sideways', null, 6.9], ['in the car', CAR, 0], ...DRIVES, ...STOPS, ...LAST]) test(`they shoot back at one ${who}: the first shot within 5 s of the attack, then never ${pause} s without one while they are within 100 ft, and never more than ${TUNE.shooters} aim at one time`, () => {
  for (const n of waves) for (let seed = 1; seed <= 10; seed++) {
    const { first, gap, most } = shotsAt(n, seed, car, pace, more), at = `wave ${n}, seed ${seed}`;
    assert.ok(first !== null && first <= 5, `${at}: the first shot after ${first} s`);
    assert.ok(gap <= pause, `${at}: ${gap.toFixed(2)} s without a shot`);
    assert.ok(most <= TUNE.shooters, `${at}: ${most} aimed at one time`);
  }
});
test('four in the way of the car aim: nobody beside the street joins them', () => {
  for (const v of [10, 13.4, 20]) {
    const s = createUprising(3); rise(s); s.taking = 0; s.t = 20; s.paced = true; s.shotAt = s.t - .3;
    const car = { ...CAR, speed: v }, player = { x: 0, y: 0, z: 0 }, ctx = { player, car, people: () => [], ground: () => 0, solid: () => false, sees: () => true, view: 0 };
    const put = (id, x, z, wait) => Object.assign(raid(s, { id, x, z, y: 0 }), { phase: 'hunt', t: 0, wait, go: s.t });
    for (let i = 0; i < 4; i++) put(i, i % 2 ? .6 : -.6, -10.6 - i, 0);
    for (let i = 0; i < 6; i++) put(100 + i, 14 + 1.5 * i, -12, 9);
    let most = 0; for (let k = 0; k < 120; k++) { car.z -= v * DT; player.z = car.z; step(s, DT, ctx); s.events.length = 0; most = Math.max(most, [...s.robots.values()].filter((r) => r.phase === 'aim').length); }
    assert.equal(most, TUNE.shooters, `${v} m/s: ${most} aimed at one time`);
  }
});
test('he who does nothing is not beaten in the first 10 seconds of any wave, on foot or in the car (issue 587, test 1)', () => {
  for (const car of [null, CAR]) for (const n of [1, 2, 4, 12]) for (let seed = 1; seed <= 10; seed++) { const { down } = shotsAt(n, seed, car, 0); assert.ok(down === null || down >= 10, `${car ? 'car' : 'foot'}, wave ${n}, seed ${seed}: beaten after ${down?.toFixed(1)} s`); }
});
/** Who has little practice in a slow car: he drives it at `pace` m/s back and forth over 120 m of a street and shoots down the nearest one every so many s (none: he never shoots). Is he beaten in this wave, within a minute? */
function loses(n, seed, pace, every) {
  const car = { ...CAR }, s = createUprising(seed), w = createWaves(seed), people = crowd(seed + 4), player = { x: 0, y: 0, z: 0 }, ctx = { player, car, people: () => people, ground: () => 0, solid: () => false, sees: () => true, view: 0 };
  let attack = null, turn = -1, gun = 0; rise(s); w.n = n - 1; w.phase = 'rest'; w.t = 99;
  for (let t = 0; t < 90 && !(t - attack > 60 && attack !== null); t += DT) {
    const v = attack === null ? 0 : pace; car.speed = v; car.z += turn * v * DT; if (car.z * turn > 60) turn = -turn; car.heading = turn < 0 ? 0 : Math.PI; player.z = car.z;
    if (attack !== null && every && (gun += DT) >= every) { gun = 0; const [near] = [...s.robots.values()].filter((r) => ['hunt', 'aim', 'strike', 'stagger'].includes(r.phase)).sort((a, b) => Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z)); if (near) hit(s, near, 99); }
    stepWaves(w, s, DT, ctx); step(s, DT, ctx);
    if (s.events.some((e) => e.type === 'attack')) attack ??= t; s.events.length = w.events.length = 0;
    if (s.beaten || s.health <= 0) return true;
    if (attack !== null && w.n !== n) return false;
  }
  return false;
}
// (so it was before a shot came every two seconds: 0, 2 and 3 of 40 were beaten. With shots that also kept him from getting well it was 40, 40 and 36)
for (const [what, n, pace, every] of [['who only drives on at 7 mph is not beaten in the first wave', 1, 3, null], ['who drives at 7 mph and shoots one down every 4 s wins the second', 2, 3, 4], ['who drives at 13 mph and shoots one down every 4 s wins the fourth', 4, 6, 4]]) test(`the shots that only keep the blows going do not stop him from getting well: ${what} (issue 462)`, () => {
  const beaten = Array.from({ length: 40 }, (_, i) => i + 1).filter((seed) => loses(n, seed, pace, every)); assert.ok(beaten.length <= 5, `${beaten.length} of 40 were beaten: seeds ${beaten.join(', ')}`);
});
