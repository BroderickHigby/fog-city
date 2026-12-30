import test from 'node:test';
import assert from 'node:assert/strict';
import { createUprising, canShow, comeBack, rise, lower, calm, carGap, show, step, targets, hit, taken, TUNE } from './uprising.mjs';
import { GUNS, createCell, firstHit, pickTarget, spreadShot, unit } from './guns.mjs';

const DT = 1 / 60;
const crowd = (n) => Array.from({ length: n }, (_, i) => ({ id: i, x: 8 + i * 1.5, z: (i % 5) * 3 - 6, y: 0, heading: 0, v: 1, mode: 'walk' }));
function world(people, over = {}) {
  return { player: { x: 0, y: 0, z: 0 }, car: null, people: () => people, ground: () => 0, solid: () => false, ...over };
}
const run = (s, ctx, seconds, each) => { for (let i = 0; i < seconds * 60; i++) { step(s, DT, ctx); each?.(s); } };

test('nothing happens until the gun is out', () => {
  const s = createUprising(); run(s, world(crowd(10)), 3);
  assert.equal(s.robots.size, 0);
});

test('the change spreads outward and each person stands still while it happens', () => {
  const s = createUprising(), people = crowd(20), ctx = world(people);
  rise(s); run(s, ctx, .8);
  const near = [...s.robots.values()];
  assert.ok(near.length > 0 && near.length < 20);
  assert.ok(near.every((r) => Math.hypot(r.x, r.z) < s.wave + .5));
  assert.ok(near.every((r) => r.phase === 'turn' && r.v === 0 && r.morph < 1));
  run(s, ctx, 3);
  assert.equal(s.robots.size, 20);
});

test("the person's own record is never written", () => {
  const people = crowd(12), before = JSON.stringify(people), s = createUprising(), ctx = world(people);
  rise(s); run(s, ctx, 6); for (const r of targets(s)) hit(s, r, 5, { x: 2, z: 0 }); run(s, ctx, 3); calm(s); run(s, ctx, 16);
  assert.equal(JSON.stringify(people), before);
});

test('they reach the player, strike, and the fight can be lost; then everyone turns back and goes home', () => {
  const people = crowd(16), s = createUprising(), ctx = world(people);
  rise(s);
  let struck = 0, over = false;
  run(s, ctx, 60, (u) => { for (const e of u.events) { struck += e.type === 'struck'; if (e.type === 'beaten') { over = true; assert.ok(u.beaten); comeBack(u); } } u.events.length = 0; return !over; });
  assert.ok(struck >= 5); assert.ok(over); assert.equal(s.on, false); assert.equal(s.health, TUNE.health);
  assert.equal(s.robots.size, 0, 'everyone is a person again');
});

test('they go round a wall', () => {
  const s = createUprising(3), solid = (x, z) => x > 5 && x < 6 && Math.abs(z) < 5;
  const ctx = world([{ id: 4, x: 14, z: 0, y: 0 }], { solid });
  rise(s); let nearest = 99;
  run(s, ctx, 30, (u) => { const r = u.robots.get(4); if (r) { assert.ok(!solid(r.x, r.z)); nearest = Math.min(nearest, Math.hypot(r.x, r.z)); } });
  assert.ok(nearest < 2, 'got to ' + nearest);
});

test('the fare on board or being picked up is left alone', () => {
  const s = createUprising(), ctx = world([{ id: 1, x: 3, z: 0, y: 0, onFare: true }, { id: 2, x: 3, z: 1, y: 0, visible: false }]);
  rise(s); run(s, ctx, 2);
  assert.ok(!taken(s, 1) && !taken(s, 2));
});

test('the same inputs give the same fight', () => {
  const go = () => { const s = createUprising(5), ctx = world(crowd(20)); rise(s); run(s, ctx, 12); return JSON.stringify([...s.robots.values()].map((r) => [r.id, r.x, r.z, r.phase]).concat([s.health])); };
  assert.equal(go(), go());
});

test('a shot hits the first robot in its line and nothing beside it', () => {
  const o = { x: 0, y: 1.4, z: 0 }, d = { x: 0, y: 0, z: -1 }, robots = [{ id: 1, x: 0, y: 0, z: -20 }, { id: 2, x: .1, y: 0, z: -9 }, { id: 3, x: 2, y: 0, z: -4 }, { id: 4, x: 0, y: 0, z: 5 }];
  assert.equal(firstHit(robots, o, d, 90).robot.id, 2);
  assert.equal(firstHit(robots, o, d, 5), null);
  assert.equal(firstHit(robots, o, unit({ x: 0, y: .5, z: -1 }), 90), null, 'over their heads');
  assert.equal(pickTarget(robots, o, unit({ x: .04, y: 0, z: -1 }), { cone: .05 }).robot.id, 2);
  assert.equal(pickTarget(robots, o, { x: 0, y: 0, z: -1 }, { clear: () => false }), null);
  for (let i = 0; i < 20; i++) assert.ok(Math.acos(Math.min(1, -spreadShot(d, .075, i, i / 20).z)) <= .076);
  assert.deepEqual(GUNS.map((g) => g.key), [3, 2, 1]);
});

// ---- The owner's list of 2026-12-24 ("they should all be running faster towards the car", "it should look like actual
// robots shooting", "you should be able to run them over", "blow up in a very satisfying way"), as pass or fail.
const parked = (over = {}) => ({ x: 0, y: 0, z: 0, heading: 0, speed: 0, hl: 2.3, hw: .95, ...over });
const metal = (s, id, x, z) => { s.robots.get(id).phase = 'hunt'; Object.assign(s.robots.get(id), { morph: 1, x, z, t: 0, wait: 99 }); return s.robots.get(id); };

test('a robot reaches a standing car from 100 ft in under 5 s, at 15 mph or more', () => {
  for (let id = 0; id < 12; id++) {
    const car = parked(), s = createUprising(id + 1), ctx = world([{ id, x: 30.5, z: 0, y: 0 }], { car, player: car });
    rise(s); s.wave = 60; step(s, DT, ctx); const r = metal(s, id, 30.5, 0);
    let t = 0, top = 0; while (r.phase !== 'strike' && t < 20) { step(s, DT, ctx); top = Math.max(top, r.v); t += DT; }
    assert.ok(t < 5, `robot ${id} took ${t.toFixed(1)} s`); assert.ok(top >= 6.7, `robot ${id} ran ${top.toFixed(1)} m/s`);
  }
});

test('robots stop, aim for all to see, and shoot bolts that can be dodged and never pass a wall', () => {
  const s = createUprising(4), ctx = world(crowd(14).map((p) => ({ ...p, x: p.x + 14 })));
  rise(s); const aims = new Map(); let fired = 0, landed = 0, fastest = 0;
  run(s, ctx, 14, (u) => {
    for (const r of u.robots.values()) { if (r.phase === 'aim' && !r.fired) aims.set(r.id, r.t); }
    for (const e of u.events) { if (e.type === 'shoot') { fired++; assert.ok(aims.get(e.robot.id) >= TUNE.aim - .05, 'it aimed first'); } landed += e.type === 'burned'; }
    for (const b of u.bolts) fastest = Math.max(fastest, Math.hypot(b.vx, b.vz));
    u.events.length = 0; u.health = 100;
  });
  assert.ok(fired >= 6, 'shots ' + fired); assert.ok(landed >= 1, 'some land on someone who stands still');
  assert.ok(fastest > 12 && fastest < 30, 'a bolt can be seen and dodged: ' + fastest);
  // The same fight with a player who keeps going sideways: most bolts miss.
  const m = createUprising(4), move = world(crowd(14).map((p) => ({ ...p, x: p.x + 14 }))); rise(m); let shot = 0, burned = 0, t = 0;
  run(m, move, 14, (u) => { t += DT; move.player.z = Math.sin(t * 1.1) * 9; for (const e of u.events) { shot += e.type === 'shoot'; burned += e.type === 'burned'; } u.events.length = 0; u.health = 100; });
  assert.ok(burned < shot * .5, `${burned} of ${shot} hit a player who moves`);
  // A wall all round the player: nothing comes through.
  const w = createUprising(4), wall = world(crowd(14).map((p) => ({ ...p, x: p.x + 14 })), { solid: (x, z) => Math.abs(Math.hypot(x, z) - 6) < .5, sees: () => true }); rise(w); let through = 0;
  run(w, wall, 14, (u) => { through += u.events.filter((e) => e.type === 'burned').length; u.events.length = 0; }); assert.equal(through, 0);
});

test('never more than five aim at once', () => {
  const s = createUprising(9), ctx = world(Array.from({ length: 40 }, (_, i) => ({ id: i, x: 18 * Math.cos(i), z: 18 * Math.sin(i), y: 0 }))); let most = 0;
  rise(s); run(s, ctx, 12, (u) => { most = Math.max(most, [...u.robots.values()].filter((r) => r.phase === 'aim').length); u.health = 100; });
  assert.ok(most >= 2 && most <= 5, String(most));
});

test('a beaten robot blows up on the same tick', () => {
  const s = createUprising(2), ctx = world([{ id: 0, x: 20, z: 0, y: 0 }], { player: { x: -20, y: 0, z: 0 } });
  rise(s); s.wave = 80; step(s, DT, ctx); metal(s, 0, 20, 0); s.events.length = 0;
  assert.equal(hit(s, s.robots.get(0), 9, { x: 1, z: 0 }), true);
  assert.equal(s.events.filter((e) => e.type === 'broke').length, 1);
});

test('a beaten robot is a person again and goes home, and stays one for a while', () => {
  const people = [{ id: 0, x: 40, z: 0, y: 0 }], s = createUprising(), ctx = world(people);
  rise(s); s.wave = 60; step(s, DT, ctx); const r = metal(s, 0, 30, 0);
  hit(s, r, 9); assert.equal(r.phase, 'down'); assert.equal(hit(s, r, 5), false, 'what is down is not hit again');
  let back = false; run(s, ctx, TUNE.down + 13, () => { back ||= r.phase === 'back'; });
  assert.ok(back); assert.equal(s.robots.size, 0); assert.ok(s.on);
  run(s, ctx, TUNE.spare); assert.equal(s.robots.size, 1, 'and then the change can reach them again');
});

test('the gun put away: nobody new turns, and those who are robots stay robots until they are beaten or left behind', () => {
  const people = crowd(6).map((p) => ({ ...p, x: p.x + 20 })), s = createUprising(), ctx = world(people);
  rise(s); run(s, ctx, 3); assert.equal(s.robots.size, 6); s.health = 1e6;
  lower(s); people.push({ id: 77, x: 5, z: 0, y: 0 }); run(s, ctx, 5);
  assert.ok(!taken(s, 77)); assert.equal(s.robots.size, 6); assert.ok(s.on);
  for (const r of targets(s)) hit(s, r, 9); run(s, ctx, TUNE.down + 14); assert.equal(s.robots.size, 0); assert.equal(s.on, false, 'over');
  rise(s); run(s, ctx, 3); lower(s); ctx.player = { x: 900, y: 0, z: 0 }; run(s, ctx, 1); assert.equal(s.robots.size, 0); assert.equal(s.on, false);
});

test('a car at 20 mph blows robots up, a slow one shoves them aside, and people are only moved out of the way', () => {
  const people = [{ id: 1, x: 0, z: -10, y: 0 }], s = createUprising(), car = parked({ speed: 12 }), ctx = world(people, { car, player: car });
  rise(s); s.wave = 30; step(s, DT, ctx); car.z = -10; step(s, DT, ctx);
  assert.equal(s.broken, 0); assert.ok(Math.abs(s.robots.get(1).x) > .95, 'moved out of the way');
  let r = metal(s, 1, 0, -20); car.x = 0; car.z = -17.7; car.speed = 8.94; s.events.length = 0; step(s, DT, ctx);
  assert.equal(s.broken, 1); assert.equal(s.events.find((e) => e.type === 'broke').how, 'car');
  const slow = createUprising(), c2 = parked({ speed: 2 }), x2 = world([{ id: 1, x: 9, z: 0, y: 0 }], { car: c2, player: c2 });
  rise(slow); slow.wave = 30; step(slow, DT, x2); r = metal(slow, 1, .3, -2.4); step(slow, DT, x2);
  assert.equal(slow.broken, 0); assert.ok(carGap(c2, r.x, r.z) >= .2, 'out of the car body');
});

test('a car backing up into robots mows them down too (owner, 2026-12-28: "you are not able to mow them down in reverse")', () => {
  const s = createUprising(), car = parked({ speed: -3 }), ctx = world([{ id: 1, x: 0, z: 20, y: 0 }], { car, player: car });
  rise(s); s.wave = 30; step(s, DT, ctx);
  // (the robot stands just behind the car's tail: car at z 0 facing north, its back toward +z)
  metal(s, 1, 0, 2.4); s.events.length = 0; step(s, DT, ctx);
  assert.equal(s.broken, 1, 'backing up at 7 mph breaks it');
  assert.equal(s.events.find((e) => e.type === 'broke').how, 'car');
  const slow = createUprising(), c2 = parked({ speed: -1 }), x2 = world([{ id: 1, x: 0, z: 20, y: 0 }], { car: c2, player: c2 });
  rise(slow); slow.wave = 30; step(slow, DT, x2); metal(slow, 1, 0, 2.4); step(slow, DT, x2);
  assert.equal(slow.broken, 0, 'a crawl backwards only shoves');
});

test('bolts burn a car less than a person, and each is told so the game can show it', () => {
  const at = (car) => { const p = car ?? { x: 0, y: 0, z: 0 }, s = createUprising(), ctx = world([], { car, player: p }); rise(s); s.bolts.push({ x: 6, y: 1.1, z: 0, vx: -20, vy: 0, vz: 0, t: 0, id: 1 }); run(s, ctx, 1); assert.equal(s.bolts.length, 0); assert.equal(s.events.filter((e) => e.type === 'burned').length, 1); return 100 - s.health; };
  const foot = at(null), car = at(parked()); assert.ok(foot > car && car > 0, `${foot} ${car}`);
});

test('the ray gun is automatic, and its reload takes under 2 s', () => {
  const g = GUNS[0]; assert.equal(g.id, 'ray'); assert.equal(g.auto, true); assert.ok(g.every <= .17);
  const m = createCell(g); let shots = 0, longest = 0, gap = 0;
  for (let i = 0; i < 60 * 20; i++) { m.step(DT); gap += DT; if (m.ready() && i % Math.round(g.every * 60) === 0) { m.spend(); shots++; longest = Math.max(longest, gap); gap = 0; } }
  assert.ok(shots > g.cell * 2, 'keeps firing: ' + shots); assert.ok(longest > .8 && longest < 2, 'the reload: ' + longest);
});

test('robots that have reached the player never stand in one another or in the player', () => {
  const people = crowd(14), s = createUprising(), ctx = world(people);
  rise(s); let closest = 9, atPlayer = 9, together = 0;
  run(s, ctx, 25, (u) => {
    u.health = TUNE.health; u.events.length = 0;
    const up = [...u.robots.values()].filter((r) => ['hunt', 'strike', 'aim'].includes(r.phase) && Math.hypot(r.x, r.z) < 4);
    if (u.t < 12) return;
    together = Math.max(together, up.length);
    for (const r of up) { atPlayer = Math.min(atPlayer, Math.hypot(r.x, r.z)); for (const o of up) if (o.id > r.id) closest = Math.min(closest, Math.hypot(r.x - o.x, r.z - o.z)); }
  });
  assert.ok(together >= 6, `${together} robots near the player`);
  assert.ok(closest > .6, `two robots ${closest.toFixed(2)} m apart`); assert.ok(atPlayer > .85, `a robot ${atPlayer.toFixed(2)} m from the player`);
});

// The owner, 2026-12-25: "I should be able to shoot the people, they should explode."
test('anyone on the street who is shot at turns out to be a robot and blows up at once, in a fight or not', () => {
  for (const fight of [false, true]) {
    const s = createUprising(); if (fight) { rise(s); s.taking = 0; }
    const people = crowd(12), before = structuredClone(people), w = world(people);
    for (const p of people) {
      const at = s.t, r = show(s, p, { x: 3, z: 0 }, w.ground); assert.ok(r, 'nobody ignores a shot'); assert.equal(taken(s, p.id), true);
      let broke = null, metal = 0;
      for (let i = 0; i < 60 && broke === null; i++) { s.events.length = 0; step(s, DT, w); metal = Math.max(metal, r.morph); if (s.events.some((e) => e.type === 'broke' && e.robot === r && e.how === 'shot')) broke = s.t - at; }
      assert.ok(broke !== null && broke <= .25, `${broke} s`); assert.equal(metal, 1, 'it is all metal before it breaks: no person is hurt');
    }
    assert.deepEqual(people, before, 'their own records are not touched');
    for (let i = 0; i < 60 * 40 && s.robots.size; i++) { s.events.length = 0; step(s, DT, { ...w, player: { x: -40, y: 0, z: 0 } }); if (fight && i === 60 * 20) calm(s); }
    assert.equal(s.robots.size, 0, 'and later they are those people again');
  }
});
test('people who meet a shot are beaten robots too, but the count of the wave leaves them out', () => {
  const people = crowd(6), w = world(people), s = createUprising(); rise(s); s.taking = 1; while (!s.robots.size) step(s, DT, w); s.taking = 0;
  const [mine] = [...s.robots.values()], other = people.find((p) => p.id !== mine.id);
  show(s, people.find((p) => p.id === mine.id), { x: 1, z: 0 }, w.ground); assert.equal(s.shows, 0, 'one who turns already is of the wave');
  show(s, other, { x: 1, z: 0 }, w.ground); assert.equal(s.shows, 1);
  for (let i = 0; i < 30; i++) step(s, DT, w);
  assert.deepEqual([s.broken, s.shows], [2, 1], 'two who stand side by side and are shot in one moment both blow up'); calm(s); s.on = false; rise(s); assert.equal(s.shows, 0, 'a new fight counts anew');
});
test('also one who stands right before a car that rolls blows up: the bumper does not make a robot of him', () => {
  for (const speed of [1.5, 3, 4.5, 14]) for (const ahead of [0, .3, .8, 1.5, 2.3]) for (const across of [-.8, 0, .6]) {
    const car = { x: 0, z: 0, heading: 0, speed, hl: 2.3, hw: .95 }, p = { ...crowd(1)[0], x: across, z: -2.3 - ahead }, s = createUprising(); rise(s); s.taking = 0;
    const w = world([p], { car }); show(s, p, { x: 0, z: -1 }, w.ground);
    for (let i = 0; i < 18; i++) { car.z -= speed * DT; w.player.z = car.z; step(s, DT, w); }
    assert.deepEqual([s.broken, s.robots.get(p.id).shown], [1, null], `${speed} m/s, ${ahead} m before the bumper, ${across} m aside`);
  }
});
test('one who is just turning back into a person is shown again; children, animals and anyone seated never are', () => {
  const s = createUprising(), [p] = crowd(1), w = world([p]);
  show(s, p, { x: 1, z: 0 }, w.ground); let again = false;
  for (let i = 0; i < 60 * 12 && !again; i++) { step(s, DT, w); const r = s.robots.get(p.id); if (r && (r.phase === 'back' || r.phase === 'home')) again = Boolean(show(s, p, { x: 1, z: 0 }, w.ground)); }
  assert.ok(again); assert.equal(s.robots.get(p.id).shown.x, 1); assert.equal(canShow(s, p), false, 'once is enough');
  for (const no of ['child', 'animal', 'seated', 'aid', 'onFare']) assert.equal(canShow(s, { ...p, id: 77, [no]: true }), false, no);
  assert.equal(canShow(s, { ...p, id: 77, visible: false }), false); assert.equal(canShow(s, { ...p, id: 77 }), true);
});
// (Dec 30: at the Ferry Building a woman stood up to her knees in the paving, 0.6 m over the terrain there: a walker of the crowd has no height of their own, and the ground was asked near sea level)
test('whoever turns, on a hill or on a plaza over the terrain, stands where the crowd drew them, from the first moment on', () => {
  // The ground as the game gives it: near a height, a deck at most half a meter higher than that; without a height, what the crowd walks on.
  const ground = (terrain, deck) => (x, z, y) => (!Number.isFinite(y) || deck <= y + .5 ? deck : terrain);
  for (const [terrain, deck] of [[2.1, 2.7], [60, 60.15], [0, .15], [3, 8]]) for (const how of ['wave', 'shot']) {
    const s = createUprising(), people = crowd(4).map(({ y, ...p }) => p), ctx = world(people, { player: { x: 0, y: deck, z: 0 }, ground: ground(terrain, deck) });
    if (how === 'wave') rise(s); else show(s, people[0], { x: 1, z: 0 }, ctx.ground);
    let seen = 0, low = Infinity; run(s, ctx, 2, (u) => { for (const r of u.robots.values()) if (r.src) { seen++; low = Math.min(low, r.y); } });
    assert.ok(seen > 60); assert.ok(Math.abs(low - deck) < .01, `${how}: at ${low.toFixed(2)} m, the paving is at ${deck} m`);
  }
});
