// Rivals who go for the player: node --test waterfront/phone-race/rough.spec-node.mjs
// The owner's words of December 25: "more competitive tough drivers that knock you and your car". These tests came before the code.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { FILES, readPhoneRace } from './data/read.mjs';
import { createPhoneRace, DT, HZ } from './race.mjs';
import { createRough, ROUGH } from './rough.mjs';
import { createThumb } from './thumbs.mjs';

const MPH = 1 / 2.236936, YOU = Object.freeze({ s: 500, d: 0, speed: 45 });
/** A street on paper: cars that do what they are told at once. Returns the phases that the driver `key` went through, with their seconds. */
function play(rough, cars, { you = YOU, seconds = 20, straight = () => true, room = 6, meets = true } = {}) {
  const log = []; let me = { ...you }, list = cars.map((c) => ({ speed: 45, fit: true, ...c }));
  for (let i = 0; i < seconds * HZ; i++) {
    me = { ...me, s: me.s + me.speed * DT }; rough.step({ you: me, rivals: list, straight, room }, DT);
    list = list.map((c) => {
      const does = rough.of(c.key); if (!does) return { ...c, s: c.s + me.speed * DT };
      const last = log.at(-1); if (!last || last.phase !== does.phase || last.key !== c.key) log.push({ key: c.key, phase: does.phase, kind: does.kind, at: i * DT, from: c.d, seconds: 0 }); log.at(-1).seconds += DT; log.at(-1).to = c.d;
      const d = c.d + Math.max(-6 * DT, Math.min(6 * DT, does.lane - c.d)), touches = Math.abs(d - me.d) < 1.9 && Math.abs(c.s - me.s) < 4.4;
      if (touches && meets) rough.hit(c.key, 4);
      return { ...c, s: c.s + does.speed * DT, d: touches ? c.d : d };
    });
  }
  return log;
}
const ready = (hard = .5) => { const it = createRough({ seed: 1, hard }); it.step({ you: { ...YOU, s: 0 }, rivals: [], straight: () => true, room: 6 }, ROUGH.first); return it; };

test('one comes alongside, leans away for a moment as a sign, comes over hard, and then leaves the player alone for a while', () => {
  const log = play(ready(), [{ key: 'moss', s: 488, d: 3.4 }], { seconds: 6 }), names = log.map((it) => it.phase).join(' ');
  assert.ok(names.startsWith('come lean over off'), names); const [, lean, over] = log;
  assert.ok(lean.seconds >= .25 && lean.seconds <= .6, `the sign: ${lean.seconds.toFixed(2)} s`); assert.ok(lean.to > lean.from, 'away from the player first');
  assert.ok(over.to < over.from - .8 && over.seconds < 1, 'and then to him'); assert.equal(log.filter((it) => it.phase === 'over').length, 1, 'once');
});

test('who gets away in time is not hit, and the attack ends by itself', () => {
  const log = play(ready(), [{ key: 'moss', s: 497, d: 3.4 }], { seconds: 4, meets: false });
  assert.ok(log.some((it) => it.phase === 'over' && it.seconds <= ROUGH.over + DT)); assert.ok(log.some((it) => it.phase === 'off'));
});

test('nobody goes for a slow player, in a corner, right after Go, or while he rolls himself', () => {
  const car = [{ key: 'moss', s: 497, d: 3.4 }];
  assert.equal(play(ready(), car, { you: { ...YOU, speed: 25 * MPH }, seconds: 5 }).length, 0, 'slow'); assert.equal(play(ready(), car, { straight: () => false, seconds: 5 }).length, 0, 'a corner');
  assert.equal(play(createRough({ seed: 1, hard: 1 }), car, { seconds: ROUGH.first - .5 }).length, 0, 'right after Go'); assert.equal(play(ready(), [{ ...car[0], fit: false }], { seconds: 5 }).length, 0, 'he cannot');
});

test('one at a time, and more often against a good player', () => {
  const cars = [{ key: 'moss', s: 497, d: 3.4 }, { key: 'dax', s: 494, d: -3.4 }, { key: 'juno', s: 480, d: 0 }], count = (hard) => play(ready(hard), cars, { seconds: 60 }).filter((it) => it.phase === 'over').length;
  const [easy, hard] = [count(0), count(1)]; assert.ok(easy >= 4 && hard >= easy * 1.5, `${easy} and ${hard} in a minute`);
  const rough = ready(1); let most = 0; let list = cars.map((c) => ({ speed: 45, fit: true, ...c })); for (let i = 0; i < 600; i++) { rough.step({ you: YOU, rivals: list, straight: () => true, room: 6 }, DT); most = Math.max(most, list.filter((c) => rough.of(c.key)).length); } assert.equal(most, 1);
});

test('whom the player has hit comes back at him first', () => {
  const rough = ready(0), cars = [{ key: 'moss', s: 497, d: 3.4 }, { key: 'dax', s: 494, d: -3.4 }];
  rough.hit('dax', 5); const [first] = play(rough, cars, { seconds: 8 }); assert.equal(first.key, 'dax');
});

// --- in the race ---
const [pack, boundary, street, race] = FILES.map((name, i) => { const b = readFileSync(new URL(`./data/${name}`, import.meta.url)); return i ? JSON.parse(b) : new Uint8Array(b); });
const data = readPhoneRace({ pack, boundary, street, race }), parked = JSON.parse(readFileSync(new URL('./looks/parked.json', import.meta.url))).rows;

test('a race with them: at least three knocks on average, and none ends it', () => {
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), races = [];
  for (const [seed, back] of [[1, false], [2, true], [3, false], [4, true]]) {
    const it = createPhoneRace(data, { seed, parked, hard: .4 }); if (back) it.grid(seed, true); const thumb = createThumb('average', it, seed), knocks = [], bumps = new Set(); it.start();
    for (let t = 0; t < HZ * 200 && it.phase !== 'done'; t++) {
      const at = it.course.route.nearest(it.car.x, it.car.z, it.progress.s), before = { speed: it.car.speed, d: at.d, across: it.car.speed * Math.sin(it.car.heading - it.course.route.at(at.s).heading) }, hands = thumb.step(); if (it.phase !== 'race') continue;
      const { route } = it.course, near = route.nearest(it.car.x, it.car.z, it.progress.s);
      for (const k of knocks) if (k.t < .5) { k.t += DT; k.braked ||= hands.brake > 0; if (!k.braked) k.least = Math.min(k.least, it.car.speed); k.aside = Math.max(k.aside, Math.abs(near.d - k.d - k.across * k.t)); k.turned = Math.max(k.turned, Math.abs(wrap(it.car.heading - route.at(near.s).heading))); k.rolled ||= Boolean(it.springs.tumble); }
      for (const e of it.events) { if (e.type === 'knock') knocks.push({ ...e, t: 0, before: before.speed, least: it.car.speed, d: before.d, across: before.across, aside: 0, turned: 0, rolled: false }); }
      // (a hard bump: somebody runs into the tail of the player's car at over 27 mph while it drives. The player's own runs into others are his)
      if (before.speed > 15) for (const k of it.touch.contacts) { const c = it.rivals.find((r) => r.key === k.key)?.d.car; if (c && k.speed > 12 && route.nearest(c.x, c.z, near.s).s < near.s - 1.5) bumps.add(k.key); }
    }
    // (`aside`: from the line he was already on. One knock met him on his way across the street at 10 m/s, his own steering)
    races.push({ knocks, rear: bumps.size, seconds: it.seconds });
  }
  const all = races.flatMap((it) => it.knocks); assert.ok(all.length / races.length >= 3, races.map((it) => it.knocks.length).join(' '));
  for (const k of all) {
    assert.ok(!k.rolled && k.turned < .8, `turned ${k.turned.toFixed(2)}`); assert.ok(k.least > k.before * .88, `${(k.before / MPH).toFixed(0)} mph, then ${(k.least / MPH).toFixed(0)}`); assert.ok(k.aside < 4, `${k.aside.toFixed(1)} m aside`); // (his own steering of that half second is in it: a knock alone is 1 m, 3.7 m at most in 78 knocks)
  }
  assert.ok(all.filter((k) => k.aside > .35).length > all.length / 2, `one feels them: ${all.map((k) => k.aside.toFixed(1)).join(' ')} m`);
  assert.ok(races.reduce((sum, it) => sum + it.rear, 0) <= 1, 'hard bumps are rare');
});
