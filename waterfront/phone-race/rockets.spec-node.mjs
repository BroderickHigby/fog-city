// The rockets of the small race: node --test waterfront/phone-race/rockets.spec-node.mjs
// The owner's words of December 23: "add rocket launchers to the user's car ... so it can blow up other cars and make them explode ...
// Then propagate this across all different services, like macOS, iOS, and web". These tests came before the code.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { FILES, readPhoneRace } from './data/read.mjs';
import { createPhoneRace, DT, HZ, RULES, stronger } from './race.mjs';
import { createRails } from './rails.mjs';
import { answerAt, LEVELS } from './results.mjs';
import { createRockets, ROCKET } from './rockets.mjs';
import { seeded } from '../race/rival-driver.mjs';

const MPH = 1 / 2.236936;
/** A street on paper, `half` m wide on each side: the cars keep their lane and their speed. Returns what the rocket did. */
function shoot({ you = { s: 500, d: 0, speed: 45 }, cars, half = 6, seconds = 5, drives = (c) => c }) {
  const it = createRockets(), events = []; let me = { ...you }, list = cars.map((c) => ({ speed: 45, fit: true, ...c })), wide = 0, fire = true;
  it.ready();
  for (let i = 0; i < seconds * HZ; i++) {
    me = { ...me, s: me.s + me.speed * DT }; list = list.map((c) => { const now = drives(c, i * DT); return { ...now, s: now.s + now.speed * DT }; });
    events.push(...it.step({ you: me, cars: list, room: () => half - 1, end: 9000 }, fire, DT).map((e) => ({ ...e, at: i * DT })));
    for (const r of it.list) wide = Math.max(wide, Math.abs(r.d)); fire = false;
  }
  return { events, wide, blast: events.find((e) => e.type === 'blast') ?? null };
}

test('the first rocket is there a few seconds after Go, and the next one a while after a shot; without one the button does nothing', () => {
  const it = createRockets(), street = { you: { s: 100, d: 0, speed: 40 }, cars: [], room: () => 5, end: 9000 }; let t = 0;
  const until = () => { const from = t; while (!it.loaded && t < 200) { it.step(street, false, DT); t += DT; } return t - from; };
  assert.equal(it.loaded, false); assert.deepEqual(it.step(street, true, DT), [], 'nothing flies yet');
  const first = until(); assert.ok(first > 3 && first < 9, `the first one after ${first.toFixed(1)} s`); assert.equal(it.load, 1);
  assert.equal(it.step(street, true, DT)[0].type, 'launch'); assert.equal(it.loaded, false); assert.ok(it.load < .02);
  const next = until(); assert.ok(next > 8 && next < 30, `the next one after ${next.toFixed(1)} s`);
  it.reset(); assert.equal(it.loaded, false); assert.equal(it.list.length, 0);
});

test('nobody has to aim: 8 of 10 rockets hit the car ahead, 15 to 90 m away, in any lane and at any speed', () => {
  const random = seeded(5), between = (a, b) => a + random() * (b - a); let hits = 0, most = 0; const all = 200;
  for (let i = 0; i < all; i++) {
    const you = { s: 500, d: between(-4, 4), speed: between(60, 135) * MPH }, ahead = between(15, 90), pace = Math.max(50 * MPH, you.speed + between(-12, 8)); let lane = between(-4.5, 4.5), to = lane;
    // (he drives as drivers do: now and then he changes his lane)
    const { blast } = shoot({ you, cars: [{ key: 'moss', s: you.s + ahead, d: lane, speed: pace }], drives: (c) => { if (random() < DT / 2) to = between(-4.5, 4.5); lane += Math.max(-4 * DT, Math.min(4 * DT, to - lane)); return { ...c, d: lane }; } });
    if (blast?.key === 'moss') { hits++; most = Math.max(most, blast.at); }
  }
  assert.ok(hits >= all * .8, `${hits} of ${all}`); assert.ok(most < 4, `the last one after ${most.toFixed(1)} s`);
});

test('it takes the nearest car ahead, never the one that fires it, and nobody behind', () => {
  assert.equal(shoot({ cars: [{ key: 'far', s: 560, d: 0 }, { key: 'near', s: 530, d: 2 }, { key: 'behind', s: 480, d: 0 }] }).blast?.key, 'near');
  const { events, wide } = shoot({ cars: [{ key: 'behind', s: 480, d: 0 }] });
  assert.deepEqual(events.map((e) => e.type), ['launch', 'fizz'], 'without a car ahead it goes out in the air'); assert.ok(wide < .5);
  assert.equal(shoot({ cars: [{ key: 'rolls', s: 540, d: 0, fit: false }] }).blast, null, 'who lies on his roof is no target');
});

test('who drives beside the player is no target, and a shot at somebody farther ahead does not hit him', () => {
  for (const d of [-3, 3]) for (const ahead of [-1, 1, 2.5, 4]) {
    const beside = { key: 'beside', s: 500 + ahead, d }, { blast, events } = shoot({ cars: [beside, { key: 'far', s: 545, d: 0 }] });
    assert.equal(blast?.key, 'far', `${ahead} m ahead, ${d} m to the side: ${events.map((e) => `${e.type} ${e.key}`).join(', ')}`); assert.ok(blast.at > .3, 'not at the launcher');
  }
  assert.equal(shoot({ cars: [{ key: 'bumper', s: 505, d: .4 }] }).blast?.key, 'bumper', 'who is right before the car is hit');
  assert.equal(shoot({ cars: [{ key: 'lane', s: 520, d: 3 }] }).blast?.key, 'lane', 'and so is who is in the next lane, some cars ahead');
});

test('with nobody ahead it goes out in the air: who drove beside the player at the shot is never hit, also when he comes past', () => {
  for (const d of [-3, 3]) for (const quicker of [0, 4, 10]) {
    const { blast, events } = shoot({ cars: [{ key: 'beside', s: 502.5, d, speed: 45 + quicker }] }); assert.equal(blast, null, `${quicker} m/s quicker, ${d} m to the side`); assert.equal(events.at(-1).type, 'fizz');
  }
});

test('it stays over the road, however far to the side the other one is', () => {
  for (const d of [-9, 9]) { const { wide } = shoot({ cars: [{ key: 'moss', s: 540, d }], half: 6 }); assert.ok(wide <= 5.01, `${wide.toFixed(1)} m from the middle`); }
});

// --- in the race ---
const [pack, boundary, street, race] = FILES.map((name, i) => { const b = readFileSync(new URL(`./data/${name}`, import.meta.url)); return i ? JSON.parse(b) : new Uint8Array(b); });
const data = readPhoneRace({ pack, boundary, street, race }), parked = JSON.parse(readFileSync(new URL('./looks/parked.json', import.meta.url))).rows;
/** A race with a driver who fires (or not) as soon as he has a rocket and somebody is in front of him. */
function drive({ seed, fires = true, back = false, seconds = 60, each = () => {} }) {
  const it = createPhoneRace(data, { seed, parked, hard: 0 }); if (back) it.grid(seed, true); it.start(); const blasts = [];
  for (let t = 0; t < seconds * HZ && it.phase !== 'done'; t++) {
    it.step({ ...it.autopilot(), rocket: fires && it.rocket.loaded && Boolean(it.rocket.aim) });
    for (const e of it.events) if (e.type === 'blast') blasts.push({ ...e, seconds: it.seconds });
    each(it, t);
  }
  return { it, blasts };
}

/** How far inside the rails a place is, m. (The rails and not the width of the street: on the outside of a corner they stand farther out.) */
const { sides } = createRails(data, createPhoneRace(data, { parked }).course.route, { parked });
const inside = ({ x, z }) => Math.min(...sides.map((line, k) => {
  let least = Infinity, on = 1;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], dx = line[i].x - a.x, dz = line[i].z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1))), far = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
    if (far < least) { least = far; on = Math.sign((z - a.z) * dx - (x - a.x) * dz) || 1; } // (1: right of the line)
  }
  return least * (k ? -on : on);
}));

/** The first eight races, there and back in turn. Whom a rocket meets changes with every change of the cars; that it meets somebody in most races does not. */
const RACES = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => [seed, seed % 2 === 0]);

test('the car that is hit flies up, rolls, comes down on the road, and drives on 3 to 5 seconds later than without the hit', () => {
  const lost = [];
  for (const [seed, back] of RACES) {
    if (lost.length === 5) break;
    // (the same race twice: with one rocket, and without)
    let hit = null, high = 0, rolled = 0, rail = 9; const reaches = [new Map(), new Map()];
    const watch = (n) => (it) => { const { key } = hit ?? {}; if (!key) return; const r = it.rivals.find((q) => q.key === key), m = Math.floor(r.d.progress.best / 10); if (!reaches[n].has(m)) reaches[n].set(m, it.seconds); };
    // (he fires at a car that drives: who was knocked a moment before and slides across the street loses his seconds without a rocket too)
    let fired = false; const first = createPhoneRace(data, { seed, parked, hard: 0 }); if (back) first.grid(seed, true); first.start();
    const drives = (key) => Math.abs(first.rivals.find((r) => r.key === key)?.d.car.lateral ?? 9) < 3;
    // (45 s with the count for the shot, and 20 s after the hit for the way)
    let end = 45 * HZ;
    for (let t = 0; t < end; t++) {
      const fire = !fired && first.rocket.loaded && drives(first.rocket.aim); first.step({ ...first.autopilot(), rocket: fire }); fired ||= fire;
      for (const e of first.events) if (e.type === 'blast' && !hit) { hit = { key: e.key, metre: first.rivals.find((q) => q.key === e.key).d.progress.best, at: first.seconds }; end = t + 20 * HZ; }
      if (hit) {
        const { d } = first.rivals.find((q) => q.key === hit.key); watch(0)(first);
        if (first.seconds < hit.at + 5) { high = Math.max(high, d.car.y - first.ground(d.car.x, d.car.z)); rail = Math.min(rail, inside(d.car)); if (!d.susp.tumble) hit.up ??= first.seconds - hit.at; else if (!hit.up) rolled = Math.max(rolled, Math.abs(d.susp.tumble.righting ? 0 : d.susp.tumble.angle)); }
      }
    }
    if (!hit) continue; // (his one rocket found nobody: the next race)
    assert.ok(high > 1.2 && high < 4, `seed ${seed}: ${high.toFixed(1)} m up`); assert.ok(rolled > Math.PI, `seed ${seed}: it rolled ${rolled.toFixed(1)} rad`); assert.ok(rail > .8, `seed ${seed}: ${rail.toFixed(1)} m from the rail`); // (half of a car is .97)
    assert.ok(hit.up > 1 && hit.up < 3.2, `seed ${seed}: on its wheels after ${hit.up?.toFixed(1)} s`); // (somebody else may run into it later)
    drive({ seed, back, fires: false, seconds: end / HZ, each: watch(1) });
    const m = Math.floor(hit.metre / 10) + 40, late = reaches[0].get(m) - reaches[1].get(m); assert.ok(late > 0, `seed ${seed}: metre ${m * 10}`); lost.push(late);
  }
  assert.equal(lost.length, 5, 'in five of the first eight races one rocket is enough for a hit');
  const mean = lost.reduce((a, b) => a + b, 0) / lost.length; assert.ok(mean > 3 && mean < 5, `it cost ${lost.map((s) => s.toFixed(1)).join(' ')} s`);
});

test('the car that is hit flies over the player, it never throws him: he drives on under it', () => {
  // (a hit right in front of his nose put his own car on its roof, one time in four)
  let blasts = 0, near = 0; const met = [];
  for (const [seed, back] of [[1, false], [3, false], [3, true], [5, false], [6, false]]) {
    let up = null;
    drive({ seed, back, seconds: 110, each: (it) => {
      const { d } = it.rivals.find((r) => r.key === up?.key) ?? {}; if (d && d.car.grounded !== false && it.seconds > up.at + .5) up = null;
      for (const e of it.events) {
        if (e.type === 'hit' && e.key && e.key === up?.key) met.push(`seed ${seed}${back ? ' back' : ''}: ${Math.round(e.speed / MPH)} mph, ${(it.seconds - up.at).toFixed(2)} s after the hit`);
        if (e.type === 'blast') { blasts++; up = { key: e.key, at: it.seconds }; if (Math.hypot(e.x - it.car.x, e.z - it.car.z) < 14) near++; }
      }
    } });
  }
  assert.ok(blasts >= 15 && near >= 4, `${blasts} hits, ${near} of them right in front of him`); assert.deepEqual(met, []);
});

/**
 * A race in which a test puts the cars where it wants them: `at(metre)` drives there, `put(key, s, d, speed)` puts a rival on the street,
 * and `alone(keys)` sends all the others back, out of the way.
 */
function stage(seed = 1, back = false) {
  const it = createPhoneRace(data, { seed, parked, hard: 0 }); if (back) it.grid(seed, true); const { route } = it.course, who = (key) => it.rivals.find((r) => r.key === key); it.start();
  const put = (key, s, d, speed, more = {}) => {
    const r = who(key).d, p = route.at(s, d); r.car = { ...r.car, x: p.x, z: p.z, y: it.ground(p.x, p.z) + (more.up ?? 0), heading: p.heading, speed, lateral: 0, vy: more.vy ?? 0, grounded: !more.up }; r.progress = { ...r.progress, s, best: s };
  };
  return { it, route, who, put, at: (metre) => { while (it.progress.best < metre) it.step(it.autopilot()); }, alone: (keys) => it.rivals.filter((r) => !keys.includes(r.key)).forEach((r, i) => put(r.key, it.progress.s - 60 - 12 * i, 0, 40)) };
}

test('however far ahead a car is hit, he drives on under it: it never comes down on him, right in front of his wheels, or stands up in his way', () => {
  // (a car that was hit 45 to 95 m ahead came down just before he was there and still rolled: it was solid at once, and threw him over at up to 100 mph.
  // One that was hit 84 to 113 m ahead had just stood up when he came: who drove at it was thrown over one time in six)
  const { it, route, who, put, at, alone } = stage(), { key } = it.rivals[0], met = []; let metre = it.course.start + 340, hits = 0, under = 0, least = 9;
  for (let far = 14; far <= 110; far += 8, metre += 260) {
    at(metre); const me = route.nearest(it.car.x, it.car.z, it.progress.s); alone([key]); put(key, me.s + far, me.d, 38); it.rocket.ready();
    let hit = null, stood = null, passes = false;
    for (let i = 0; i < HZ * 8 && !(stood && it.seconds > stood + 2.5); i++) {
      // (he drives right at the car that was hit, also when it stands again)
      const c = who(key).d.car; it.step({ ...it.autopilot({ lane: hit ? route.nearest(c.x, c.z, who(key).d.progress.s).d : me.d }), rocket: i === 0 });
      for (const e of it.events) { if (e.type === 'blast' && e.key === key) { hit ??= it.seconds; hits++; } if (hit && e.type === 'hit' && e.key === key && (!stood || e.speed > RULES.crash.from)) met.push(`shot ${far} m ahead: ${Math.round(e.speed / MPH)} mph, ${(it.seconds - hit).toFixed(2)} s after the hit`); }
      if (!hit) continue; assert.ok(!it.springs.tumble, `shot ${far} m ahead: he rolls`);
      const { car: h, susp } = who(key).d, dx = h.x - it.car.x, dz = h.z - it.car.z, sin = Math.sin(it.car.heading), cos = Math.cos(it.car.heading);
      if (!stood && Math.abs(dx * sin - dz * cos) < 4.2 && Math.abs(dx * cos + dz * sin) < 1.8) { passes = true; least = Math.min(least, h.y - it.ground(h.x, h.z)); }
      if (it.seconds > hit + .3 && !susp.tumble && h.grounded !== false) stood ??= it.seconds;
    }
    under += passes;
  }
  assert.ok(hits >= 11, `${hits} of 13 shots`); assert.ok(under >= 5, `${under} times under it`); assert.deepEqual(met, []); assert.ok(least > .9, `he drives through it: it was only ${least.toFixed(2)} m up`);
});

test('it never hangs in the air: he stops, or drives as slowly as the car that he hit, and it comes down, stands up and drives on', () => {
  // (the help to stay above him had no end: over a player who stood still a car hung 2.4 m up for good, and it could rise to 4.7 m)
  const { it, route, who, put, at, alone } = stage(), { key } = it.rivals[0], hand = (v) => ({ throttle: Math.max(0, Math.min(1, v)), brake: Math.max(0, Math.min(1, -v)), boost: false, drift: false }); let metre = it.course.start + 340;
  /** From the hit on until the two can touch again: { flight (s, the longest one), high (m), after (s) }. */
  const watch = (drive, most) => {
    let flight = 0, run = 0, high = 0, after = 0;
    for (; after < most && who(key).over; after += DT) {
      const c = who(key).d.car, dx = c.x - it.car.x, dz = c.z - it.car.z; it.step({ ...it.autopilot({ lane: route.nearest(c.x, c.z, who(key).d.progress.s).d }), ...hand(drive(dx * Math.sin(it.car.heading) - dz * Math.cos(it.car.heading), it.car.speed - c.speed)) });
      const h = who(key).d.car; high = Math.max(high, h.y - it.ground(h.x, h.z)); run = h.grounded === false ? run + DT : 0; flight = Math.max(flight, run);
    }
    return { flight, high, after };
  };
  const right = ({ flight, high, after }, most, words) => assert.ok(flight < 2.5 && high < 3.5 && after < most, `${words}: ${flight.toFixed(1)} s in the air in one go, up to ${high.toFixed(1)} m, solid again after ${after.toFixed(1)} s`);
  const hands = { 'he brakes': () => -1, 'he keeps under it': (ahead, more) => ahead * .5 - more * .25, 'he keeps 5 m behind it': (ahead, more) => (ahead - 5) * .5 - more * .25, 'he lets it roll': () => 0 };
  for (const [name, drive] of Object.entries(hands)) for (const far of [10, 26, 40]) {
    at(metre); metre += 280; const me = route.nearest(it.car.x, it.car.z, it.progress.s); alone([key]); put(key, me.s + far, me.d, 38); it.rocket.ready();
    for (let i = 0; i < HZ * 2 && !who(key).over; i++) it.step({ ...it.autopilot({ lane: me.d }), rocket: i === 0 });
    assert.ok(who(key).over, `${name}, ${far} m: hit`); right(watch(drive, 12), 12, `${name}, hit ${far} m ahead`);
  }
  // (and he stands: it lies right before him)
  for (let i = 0; i < HZ * 9 && it.car.speed > .3; i++) it.step({ ...it.autopilot(), ...hand(-1) });
  const me = route.nearest(it.car.x, it.car.z, it.progress.s); alone([key]); put(key, me.s + 3, me.d, 0); who(key).over = true; right(watch(() => -1, 6), 6, 'he stands');
});

test('it comes down when he is as good as past it, and stays down: it never flies up a second time behind him', () => {
  // (its nose was still beside his tail, so it got the help to stay above him: it jumped 3.3 m up behind his back and stood a second later)
  const { it, route, who, put, at, alone } = stage(), { key } = it.rivals[0]; let metre = it.course.start + 340;
  for (const slower of [10, 14, 18]) for (const behind of [1.2, 1.8, 2.4]) {
    at(metre); metre += 130; const me = route.nearest(it.car.x, it.car.z, it.progress.s), words = `${behind} m behind him, ${slower} m/s slower`; let high = 0;
    alone([key]); put(key, me.s - behind, me.d, it.car.speed - slower, { up: .05, vy: -5 }); who(key).over = 1;
    for (let i = 0; i < HZ; i++) { it.step(it.autopilot({ lane: me.d })); const c = who(key).d.car; high = Math.max(high, c.y - it.ground(c.x, c.z)); }
    assert.ok(high < .5, `${words}: ${high.toFixed(1)} m up`); assert.ok(!who(key).over, `${words}: they can touch again`);
  }
});

test('a car that has just stood up in a bend is not in his way either, although it is far beside the line of his nose', () => {
  // (in his own lane, 35 or 50 m ahead: measured along his nose it was up to 6 m beside him, so it was solid at once, and at all of these places he was
  // thrown over when he drove at it)
  let bends = 0;
  for (const [seed, back, places] of [[1, false, [[361, 35], [1447, 50], [1863, 50], [2202, 50], [3889, 50], [4512, 35]]], [2, true, [[2619, 50], [3845, 50]]]]) {
    const { it, route, who, put, at, alone } = stage(seed, back), { key } = it.rivals[0];
    for (const [metre, far] of places) {
      at(metre); const me = route.nearest(it.car.x, it.car.z, it.progress.s); alone([key]); put(key, me.s + far, me.d, 4); who(key).over = true;
      const { x, z } = who(key).d.car; bends += Math.abs((x - it.car.x) * Math.cos(it.car.heading) + (z - it.car.z) * Math.sin(it.car.heading)) > 2.6;
      for (let i = 0; i < HZ * 3; i++) {
        const c = who(key).d.car, words = `seed ${seed}, metre ${metre}, ${(i * DT).toFixed(1)} s`; it.step(it.autopilot({ lane: route.nearest(c.x, c.z, who(key).d.progress.s).d }));
        for (const e of it.events) assert.ok(!(e.type === 'hit' && e.key === key && e.speed > RULES.crash.from), `${words}: he runs into it at ${Math.round(e.speed / MPH)} mph`);
        assert.ok(!it.springs.tumble, `${words}: he rolls`);
      }
    }
  }
  assert.ok(bends >= 6, `${bends} of 8 beside the line of his nose`);
});

test('he drives on beside it: once it stands, and there is room between them, they can touch again', () => {
  // (it stayed a ghost for as long as he was within 5.5 m of it: here he could drive through it 12 and 25 s after the hit)
  for (const [seed, back, metre] of [[1, false, 2667], [2, true, 2304]]) {
    const { it, route, who, put, at, alone } = stage(seed, back), { key } = it.rivals[0]; at(metre);
    const me = route.nearest(it.car.x, it.car.z, it.progress.s); alone([key]); put(key, me.s + 14, me.d, 40); it.rocket.ready();
    for (let i = 0; i < HZ * 2 && !who(key).over; i++) it.step({ ...it.autopilot({ lane: me.d }), rocket: i === 0 });
    assert.ok(who(key).over, `metre ${metre}: hit`); let after = 0;
    for (; after < 25 && who(key).over; after += DT) {
      const c = who(key).d.car, { d } = route.nearest(c.x, c.z, who(key).d.progress.s), along = (c.x - it.car.x) * Math.sin(it.car.heading) - (c.z - it.car.z) * Math.cos(it.car.heading), v = along * .5 - (it.car.speed - c.speed) * .25;
      it.step({ ...it.autopilot({ lane: d + (d > 0 ? -2.4 : 2.4) }), throttle: Math.max(0, Math.min(1, v)), brake: Math.max(0, Math.min(1, -v)), boost: false, drift: false });
    }
    assert.ok(after < 10, `seed ${seed}, metre ${metre}: solid again after ${after.toFixed(1)} s`);
  }
});

test('another rival drives on under a car that flies, too: he is neither stopped nor thrown over', () => {
  // (a car had no height for the others: 50 of 54 rivals rolled over against the empty air under it)
  const { it, who, put, at, alone } = stage(), [key, other] = it.rivals.map((r) => r.key); let under = 0;
  for (const metre of [460, 1600, 3300]) {
    at(metre);
    for (const gap of [9, 13, 18]) for (const aside of [-.8, .8]) {
      const { s } = it.progress, words = `metre ${metre}, ${gap} m behind it`; alone([key, other]); put(key, s + 60, aside, 12, { vy: 7.4, up: .6 }); who(key).over = 1; put(other, s + 60 - gap, 0, 44); let least = 9, was = 44;
      for (let i = 0; i < HZ * .6; i++) { it.step(it.autopilot()); const a = who(key).d.car, { car: b, susp } = who(other).d; least = Math.min(least, Math.hypot(a.x - b.x, a.z - b.z)); assert.ok(!susp.tumble && was - b.speed < 2, `${words}: ${Math.round(was / MPH)} to ${Math.round(b.speed / MPH)} mph`); was = b.speed; }
      under += least < 3;
    }
  }
  assert.ok(under >= 12, `only ${under} of 18 were under it`);
});

test('in the race most rockets find somebody, on both ways, and every one stays over the road', () => {
  let shots = 0, hits = 0;
  for (const [seed, back] of [[1, false], [2, true], [3, false], [6, true]]) {
    const { it, blasts } = drive({ seed, back, seconds: 200, each: (race) => { shots += race.events.filter((e) => e.type === 'launch').length; for (const r of race.rocket.list) { const { route } = race.course; assert.ok(Math.abs(r.d) <= route.street(r.s).width / 2, 'over the road'); } } });
    hits += blasts.length; assert.equal(it.phase, 'done'); assert.ok(blasts.every((e) => Number.isFinite(e.x + e.y + e.z)));
  }
  assert.ok(shots >= 8, `${shots} shots`); assert.ok(hits >= shots * .7, `${hits} of ${shots}`);
});

test('a rocket in the launcher changes nothing, only a shot does: nobody drives another way because of it', () => {
  const run = (o) => { const at = []; drive({ seed: 7, seconds: 20, ...o, each: (it, t) => { if (o.early && t === 0) it.rocket.ready(); if (t % HZ === 0) at.push(it.car.x, ...it.rivals.map((r) => r.d.car.x)); } }); return at; };
  const calm = run({ fires: false }); assert.deepEqual(run({ fires: false, early: true }), calm, 'one that is there from the first metre'); assert.notDeepEqual(run({ fires: true }), calm);
  assert.ok(ROCKET.first > RULES.launch, 'nobody is hit in the first metres');
});

test('after a hit the others come closer at the higher levels, so that the player has somebody to fight again (at the level of a new player their answer is 0)', () => {
  // (the same race with one shot, with the others' answer at the highest level and without it: how far behind the player all the others
  // are, 15 s after the hit. One of them alone says little: whom he meets on the way changes with everything)
  const behind = (seed, back, answer) => {
    const it = createPhoneRace(data, { seed, parked, hard: 0, answer }); if (back) it.grid(seed, true); it.start(); let hit = null, fired = false;
    for (let t = 0; t < 45 * HZ; t++) {
      const fire = !fired && it.rocket.loaded && Boolean(it.rocket.aim); it.step({ ...it.autopilot(), rocket: fire }); fired ||= fire;
      for (const e of it.events) if (e.type === 'blast') hit ??= { key: e.key, at: it.seconds };
      if (hit && it.seconds >= hit.at + 15) break;
    }
    if (!hit) return null; // (his one rocket found nobody: the next race)
    const gaps = it.rivals.filter((r) => r.key !== hit.key).map((r) => it.progress.best - r.d.progress.best);
    return gaps.reduce((a, b) => a + b, 0) / gaps.length;
  };
  assert.equal(answerAt(LEVELS.first), 0, 'a new player'); assert.ok(answerAt(LEVELS.most) > answerAt(5) && answerAt(5) > 0, 'more at every level');
  const closer = [];
  for (const [seed, back] of RACES) { const without = behind(seed, back, 0); if (without !== null) closer.push(without - behind(seed, back, answerAt(LEVELS.most))); }
  assert.ok(closer.length >= 5, `in ${closer.length} of eight races one rocket is enough for a hit`);
  const words = `closer by ${closer.map((m) => m.toFixed(0)).join(' ')} m`, sorted = [...closer].sort((a, b) => a - b), mean = closer.reduce((a, b) => a + b, 0) / closer.length;
  assert.ok(mean > 10, words); assert.ok(sorted[Math.floor((sorted.length - 1) / 2)] > 5, `${words}: not only in one race`);
});

test('without a shot nobody gets a stronger engine, at any level', () => {
  const run = (answer) => { const it = createPhoneRace(data, { seed: 5, parked, answer }), at = []; it.start(); for (let t = 0; t < 25 * HZ; t++) { it.step(it.autopilot()); if (t % HZ === 0) at.push(it.car.x, ...it.rivals.flatMap((r) => [r.d.car.x, r.d.car.speed])); } return at; };
  assert.deepEqual(run(.3), run(0));
});

test('a stronger engine comes in steps of one percent, one object for each step, and never more than 30 %', () => {
  const tune = { power: 5, drive: 10, top: 50, brake: 20 };
  assert.equal(stronger(tune, 0), tune); assert.equal(stronger(tune, .004), tune); assert.equal(stronger(tune, -1), tune);
  const a = stronger(tune, .1); assert.equal(stronger(tune, .102), a, 'the same object: nothing new is made in every tick'); assert.ok(Math.abs(a.top - 55) < 1e-9); assert.equal(a.brake, 20);
  assert.ok(Math.abs(stronger(tune, 9).power - 6.5) < 1e-9); assert.notEqual(stronger({ ...tune }, .1), a);
});
