// The small phone game's race, without a page: node --test waterfront/phone-race/race.spec-node.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { chaseOf, createPhoneRace, fightOf, HZ, leadAt, paceOf, RULES } from './race.mjs';
import { FILES, readPhoneRace } from './data/read.mjs';
import { createCrash } from './crash.mjs';
import { speedFor } from './help.mjs';

const [pack, boundary, street, race] = FILES.map((name, i) => { const bytes = fs.readFileSync(new URL('./data/' + name, import.meta.url)); return i ? JSON.parse(bytes) : new Uint8Array(bytes); });
const data = readPhoneRace({ pack, boundary, street, race });
const parked = JSON.parse(fs.readFileSync(new URL('./looks/parked.json', import.meta.url))).rows, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const make = (options) => createPhoneRace(data, { seed: 1, cars: 6, ...options });

test('six cars on the grid; nothing moves before the start', () => {
  const it = make();
  assert.equal(it.phase, 'grid');
  assert.equal(it.count, 0);
  assert.equal(it.rivals.length, 5);
  const { x, z } = it.car;
  for (let i = 0; i < HZ; i++) it.step({ throttle: 1, brake: 0, steer: 0, drift: false, boost: false });
  assert.ok(Math.hypot(it.car.x - x, it.car.z - z) < .5, 'the car waits for the start');
});

test('a whole race by itself: it starts, it ends once, and it can be driven again', () => {
  const it = make(), seen = [];
  it.start();
  assert.equal(it.phase, 'count');
  let ticks = 0;
  for (; ticks < HZ * 260 && it.phase !== 'done'; ticks++) { it.step(it.autopilot()); for (const e of it.events) if (e.type === 'go' || e.type === 'finish') seen.push(e.type); }
  assert.deepEqual(seen, ['go', 'finish']);
  assert.ok(it.seconds > 95 && it.seconds < 240, `a race takes two to four minutes: ${it.seconds.toFixed(1)} s`);
  assert.ok(it.place >= 1 && it.place <= 6);
  assert.ok(it.left < 5, 'the finish line');
  const place = it.place;
  for (let i = 0; i < HZ * 2; i++) it.step(it.autopilot());
  assert.equal(it.place, place, 'the place does not change after the finish');
  it.again();
  assert.equal(it.phase, 'count');
  assert.ok(it.progress.best < 120, 'back on the grid');
  assert.equal(it.rivals.length, 5);
});

test('nobody drives alone: a driver who takes every boost has rivals around him, and so has a slow one', () => {
  for (const [name, hands, least] of [['every boost', {}, .6], ['no boost and slow', { boost: false, cruise: 36, lateral: 9 }, .6]]) {
    const it = make(); let ticks = 0, near = 0;
    it.start();
    for (let i = 0; i < HZ * 260 && it.phase !== 'done'; i++) {
      it.step(it.autopilot(hands));
      if (it.phase !== 'race') continue;
      ticks++;
      if (it.rivals.some((r) => Math.abs(r.d.progress.best - it.progress.best) < 45)) near++;
    }
    assert.ok(near / ticks > least, `${name}: a rival within 45 m for ${Math.round(100 * near / ticks)} % of the race`);
  }
});

test('a hit is told once and with its own strength: a light touch after a hard hit says nothing', () => {
  const it = make(); let told = 0, hits = 0, last = 0;
  it.start();
  for (let i = 0; i < HZ * 90 && it.phase !== 'done'; i++) {
    const hands = it.autopilot({ boost: false });
    it.step(i % 300 > 240 ? { ...hands, steer: i % 600 > 300 ? 1 : -1 } : hands); // (off the road and into the barriers, again and again)
    told += it.events.filter((e) => e.type === 'hit' && !e.car).length;
    if (it.events.some((e) => e.type === 'back')) last = 0;
    hits += it.car.hits - last; last = it.car.hits;
  }
  assert.ok(hits > 3, `${hits} hits`);
  assert.equal(told, hits);
});

test('the rails do not drive the race: a thumb held to one side is much slower than a driver who steers', () => {
  const run = (hands) => { const it = make(); it.start(); for (let i = 0; i < HZ * 260 && it.phase !== 'done'; i++) it.step(hands(it)); return it.seconds; };
  const steers = run((it) => it.autopilot({ boost: false })), leans = [-.3, .3].map((steer) => run(() => ({ throttle: 1, brake: 0, steer, drift: false, boost: false })));
  for (const seconds of leans) assert.ok(seconds > steers + 20, `${seconds.toFixed(0)} s, and ${steers.toFixed(0)} s with steering`);
});

test('a rival far behind chases, but not in the last metres', () => {
  assert.equal(chaseOf(1, 2000), 0, 'in front');
  assert.equal(chaseOf(-5, 2000), 1, 'far behind');
  assert.equal(chaseOf(-5, 100), 0, 'near the line');
  assert.ok(paceOf(1, 6, 1, 2000) < .5, 'a leader waits');
  assert.ok(paceOf(1, 6, 1, 50) >= RULES.band.endLeast, 'but not at the line');
});

test('the rivals fight for the places in front of the player, and after wins to the line', () => {
  assert.equal(fightOf(3, 1, 2000), 0, 'far enough in front');
  assert.equal(fightOf(1, 3, 2000), RULES.push, 'in front, but not far enough');
  assert.equal(fightOf(-3, -1, 2000), 1, 'behind the player everybody comes back');
  assert.equal(fightOf(.5, -1, 2000), 0, 'he wants to be behind the player: no reason to hurry');
  assert.equal(fightOf(-3, 1, 100), 0, 'an even end for a new player');
  assert.ok(fightOf(-3, 1, 100, 1.6) > 1, 'after four wins nobody gives way');
});

test('a car that a hard hit rolled over is on its wheels again soon, still moving', () => {
  const it = make(); let rolled = 0, longest = 0;
  it.start();
  for (let i = 0; i < HZ * 200 && it.phase !== 'done'; i++) {
    const hands = it.autopilot({ boost: true, cruise: 90 });
    it.step({ ...hands, brake: 0, throttle: 1, steer: i % 400 > 340 ? 1 : hands.steer }); // (into the barriers at 110 mph, again and again)
    rolled = it.springs.tumble && !it.springs.tumble.righting ? rolled + 1 : 0; longest = Math.max(longest, rolled / HZ);
  }
  assert.ok(longest > .5, 'at least one car rolled over in this test');
  assert.ok(longest < RULES.roll + .1, `it rolled for ${longest.toFixed(1)} s`);
});

test('a rival who has spun faces the race again soon, also with his nose in a barrier', () => {
  // (the barrier held it, and he crept along the street the wrong way for ten seconds)
  for (const [metre, side, turn] of [[900, -1, -2], [900, 0, 3], [900, 1, 2], [2300, -1, -2], [2300, 0, 3], [3300, 1, 3]]) {
    const it = make(), { route } = it.course, stop = { throttle: 0, brake: 1, steer: 0, drift: false, boost: false };
    it.start(); while (it.progress.best < metre - 60) it.step(it.autopilot());
    for (let i = 0; i < HZ * 4; i++) it.step(stop); // (the player stays behind)
    const { key } = it.rivals[0], he = () => it.rivals.find((r) => r.key === key).d, off = () => Math.abs(wrap(he().car.heading - route.at(he().progress.s).heading));
    const s = he().progress.s, p = route.at(s, side * (route.street(s).width / 2 - 1.6)); he().car = { ...he().car, x: p.x, z: p.z, heading: p.heading + turn, speed: 9, lateral: 0 };
    let ticks = 0; while (ticks < HZ * 20 && off() > .4) { it.step(stop); ticks++; }
    assert.ok(ticks < HZ * 5, `metre ${metre}, side ${side}, turned by ${turn}: ${(ticks / HZ).toFixed(1)} s`);
  }
});

test('a corner does not hold the rivals: nobody comes out of it into the back of a slow car', () => {
  // (they counted their lead with the player's speed of the moment: with the player in a corner they waited behind it at 30 mph)
  // (a crash is no waiting: who spins or rolls does not count for eight seconds, nor who comes up behind him then)
  let slow = 0, races = 0;
  for (const back of [false, true]) {
    const it = make({ parked }), down = new Map(); if (back) it.grid(1, true);
    const { route, start, finish } = it.course; it.start(); races++;
    for (let i = 0; i < HZ * 260 && it.phase !== 'done'; i++) {
      it.step(it.autopilot({ lateral: 13, drift: false }));
      for (const { key, d } of it.rivals) if (d.loose || d.susp.tumble || d.back || d.reverse > 0) down.set(key, { at: it.seconds, s: d.progress.s });
      if (it.phase === 'race') for (const { d } of it.rivals) {
        const { s } = d.progress; if ([...down.values()].some((c) => it.seconds - c.at < 8 && c.s > s - 200 && c.s < s + 90)) continue;
        if (s > start + 90 && s < finish - 20 && d.car.speed < 24.5 && speedFor(route, s, 47, 15) > 40 && speedFor(route, s - 45, 47, 15) > 36) slow++;
      }
    }
  }
  assert.ok(slow / HZ / races < 2.5, `five rivals drove under 55 mph on open street for ${(slow / HZ / races).toFixed(1)} s in a race`);
});

test('a boost at Go does not end in the back of the car ahead', () => {
  // (the robot player, 2026-12-24: at 124 mph into the one before him, who did 95, in every race)
  for (const back of [false, true]) {
    const it = make({ parked }); if (back) it.grid(1, true);
    const at = (car) => it.course.route.nearest(car.x, car.z, it.course.start), first = it.rivals.map((r) => at(r.d.car)).sort((a, b) => b.s - a.s).slice(0, 2), own = at(it.car);
    assert.ok(Math.abs(first[0].d - first[1].d) > 6 && first.every((q) => Math.abs(q.d - own.d) > 1.2), 'the first row stands apart: the player sees a free street');
  }
  for (const [back, wait] of [[false, 0], [false, 1], [true, 1]]) for (const seed of [1, 2, 3]) {
    const it = make({ seed, parked }); if (back) it.grid(seed, true);
    let hardest = 0; it.start();
    while (it.phase !== 'race' || it.seconds < 6) {
      it.step({ ...it.autopilot({ lateral: 12, boost: false }), boost: it.phase === 'race' && it.seconds >= wait && it.seconds < wait + .1 });
      for (const e of it.events) if (e.type === 'hit' && e.car) hardest = Math.max(hardest, e.speed);
    }
    assert.ok(hardest < 7, `${back ? 'the way back' : 'the way there'}, boost ${wait} s after Go, race ${seed}: a bump at ${Math.round(hardest * 2.237)} mph`);
  }
});

test('a rival gets out of the way of a player who comes up much faster in his lane', () => {
  // (he is put 45 m ahead of the player, at 60 mph; the player does 105 mph and keeps to the lane)
  const it = make({ parked }), { route } = it.course, last = it.rivals.reduce((a, r) => (r.slot > a.slot ? r : a)).key, he = () => it.rivals.find((r) => r.key === last).d, bumps = [];
  const at = (car, s, d, speed) => { const p = route.at(s, route.lane(s) + d); return { ...car, x: p.x, z: p.z, heading: p.heading, speed, lateral: 0 }; };
  const drive = (own) => { it.step(it.autopilot({ boost: false, lane: route.lane(it.progress.s) + own })); return it.events.reduce((most, e) => (e.type === 'hit' && e.car ? Math.max(most, e.speed) : most), 0); };
  it.start();
  for (const [metre, own, his] of [[450, 0, .4], [700, 2, 1.6], [950, -2, -1.6], [1200, 0, -.4], [1450, 2, 2.4], [1700, -2, -1.6]]) {
    while (it.progress.best < metre) drive(own);
    const s = it.progress.s, d = he(); it.rivals.filter((r) => r.key !== last).forEach((r, i) => { r.d.car = at(r.d.car, s - 150 - 20 * i, 0, 30); r.d.progress = { ...r.d.progress, s: s - 150 - 20 * i, best: s - 150 - 20 * i }; });
    d.car = at(d.car, s + 45, his, 27); d.progress = { ...d.progress, s: s + 45, best: s + 45 };
    let hardest = 0; for (let i = 0; i < HZ * 3.5; i++) hardest = Math.max(hardest, drive(own));
    bumps.push(Math.round(hardest * 2.237));
  }
  assert.ok(bumps.every((mph) => mph < 16), `bumps at ${bumps.join(', ')} mph`);
});

test('a big field: the player starts in the last row and comes forward through it', () => {
  const it = make({ cars: 12 }), { route } = it.course, at = (car) => route.nearest(car.x, car.z, it.course.start);
  assert.equal(it.size, 12); assert.equal(it.rivals.length, 11);
  const me = at(it.car), others = it.rivals.map((r) => at(r.d.car));
  assert.ok(others.every((o) => o.s > me.s - 1), 'nobody stands behind him');
  const all = [me, ...others];
  for (const a of all) {
    assert.ok(a.s < it.course.start && Math.abs(a.d) < route.street(a.s).width / 2 - 1, 'behind the line, on the road');
    for (const b of all) if (a !== b) assert.ok(Math.abs(a.s - b.s) > 6 || Math.abs(a.d - b.d) > 3, 'a car length or a lane between two cars');
  }
  const places = []; let next = .1;
  it.start();
  for (let i = 0; i < HZ * 200 && it.phase !== 'done'; i++) { it.step(it.autopilot()); if ((it.progress.best - it.course.start) / it.course.length > next) { places.push(it.place); next += .2; } }
  assert.ok(places[0] >= 4 && it.place <= 4, `a good driver passes them one after the other: ${places.join(' ')}, at the line ${it.place}`);
});

test('the most cars (for the test on a device): room for everybody on the grid at both ends, and a race that ends', () => {
  assert.equal(RULES.most, 20);
  const it = make({ cars: RULES.most, parked });
  for (const back of [false, true]) {
    it.grid(1, back);
    const { route, start } = it.course, all = [it.car, ...it.rivals.map((r) => r.d.car)].map((car) => route.nearest(car.x, car.z, start));
    assert.equal(all.length, 20);
    for (const [i, a] of all.entries()) {
      assert.ok(a.s > 8 && a.s < start && Math.abs(a.d) < route.street(a.s).width / 2 - 1, `car ${i} stands on the street behind the line: metre ${a.s.toFixed(1)}`);
      for (const b of all.slice(i + 1)) assert.ok(Math.abs(a.s - b.s) > 6 || Math.abs(a.d - b.d) > 3, 'a car length or a lane between two cars');
    }
    let backs = 0;
    it.start();
    for (let i = 0; i < HZ * 260 && it.phase !== 'done'; i++) { it.step(it.autopilot()); backs += it.events.filter((e) => e.type === 'back').length; }
    assert.equal(it.phase, 'done'); assert.equal(backs, 0, 'nobody is put back on the street');
  }
});

test('in a big field the last rival is passed first and the first one near the end', () => {
  const passed = (rank) => { for (let done = 0; done <= 1; done += .01) if (leadAt(rank, 11, done) <= 0) return done; return 1; };
  const when = Array.from({ length: 11 }, (_, rank) => passed(rank));
  for (let i = 1; i < when.length; i++) assert.ok(when[i] < when[i - 1], when.join(' '));
  assert.ok(when[10] < .1 && when[0] > .85);
  assert.equal(leadAt(10, 11, 1), -RULES.field.behind, 'who was passed long ago stays not too far behind');
});

test('the same seed and the same hands give the same race', () => {
  const run = () => { const it = make({ seed: 7 }); it.start(); for (let i = 0; i < HZ * 20; i++) it.step(it.autopilot()); return [it.car.x, it.car.z, it.place, ...it.rivals.map((r) => r.car?.x ?? it.rivalPose(r, 1).pose.x)]; };
  assert.deepEqual(run(), run());
});

test('the inside of a corner does not stop a car: one who cuts the corners at a walk of 20 mph slides round them', () => {
  const it = make({ cars: 2, parked, pace: .3 });
  for (const lane of [6, 7.5]) for (const back of [false, true]) {
    it.grid(1, back); it.start(); const { route } = it.course;
    for (let t = 0; t < HZ * 300 && it.phase !== 'done'; t++) {
      const { s } = it.progress, turn = wrap(route.at(s + 26).heading - route.at(s - 12).heading), corner = Math.abs(turn) > .5, pace = () => Math.hypot(it.car.speed, it.car.lateral ?? 0), before = pace();
      it.step(it.autopilot({ boost: false, cruise: corner ? 9 : 45, lateral: 30, lane: corner ? Math.sign(turn) * lane : 1.8 }));
      // (the speed over the ground: the barrier at the outside of a corner, met at half a right angle, turns a part of it sideways)
      if (corner && before > 6) assert.ok(pace() > before * .6, `${back ? 'back' : 'there'}, metre ${s.toFixed(0)}, lane ${lane}: ${(before * 2.237).toFixed(0)} mph, one tick later ${(pace() * 2.237).toFixed(0)}`);
    }
  }
});

test('a car between a rival and the rail goes on along the rail: a light touch takes little more than its own speed, and is never a crash', () => {
  let most = -Infinity, met = 0;
  for (const [seed, lateral] of [[1, 4], [1, 7], [2, 4], [6, 7]]) {
    const it = make({ seed, parked }), crash = createCrash({ ground: it.ground }); it.start(); const { route } = it.course;
    for (let t = 0; t < HZ * 24; t++) {
      const { s } = it.progress, { speed, heading } = it.car;
      // (his right side is at the rail, and from second 7 on, once a second, somebody is beside him and comes over)
      if (it.seconds > 7 && t % HZ === 0) {
        const [r] = it.rivals, me = route.nearest(it.car.x, it.car.z, s), { x, z } = route.at(s, me.d - 2.1);
        it.rivals[0] = { ...r, d: { ...r.d, car: { ...r.d.car, x, z, heading, speed, lateral }, progress: { ...r.d.progress, s, best: s }, back: null, loose: null, reverse: 0 } };
      }
      it.step({ ...it.autopilot({ lane: route.street(s).width / 2 - .5, boost: false, cruise: 45, lateral: 30 }), throttle: 1 });
      const hits = it.events.filter((e) => e.car).map((e) => e.speed), hit = Math.max(...hits), heard = Math.max(0, ...crash.step(it, { ...it.car, fx: 0, fz: -1 }, 1 / HZ).events.map((e) => e.speed)); // (over 22 mph it is a crash, and that may cost him more)
      if (it.seconds > 7 && hits.length && hit < 10) {
        const at = `seed ${seed}, ${it.seconds.toFixed(1)} s: a touch at ${(hit * 2.237).toFixed(0)} mph`; met++; most = Math.max(most, speed - it.car.speed - hit * 1.5);
        assert.ok(!it.springs.tumble, `${at} threw him`); assert.ok(heard < 11, `${at} sounds like one at ${(heard * 2.237).toFixed(0)} mph`);
      }
    }
  }
  assert.ok(met >= 40, `he was hit ${met} times`); assert.ok(most < 1.5, `one tick took ${(most * 2.237).toFixed(0)} mph more than one and a half times the touch's own speed`);
});
