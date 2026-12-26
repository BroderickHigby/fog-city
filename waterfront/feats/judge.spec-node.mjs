// The judge on a scripted car: every feat of the list can be done, a jump of the car, a reset or the autopilot does
// not count, a scrape ends a clean try, and the counts last in the record.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FEATS } from './list.mjs';
import { HILLTOPS, ROUTES, WEATHERS } from './places.mjs';
import { RULES, begunFeats, countFeats, createJudge, createTotals, inDistrict, nearSegment, progressOf } from './judge.mjs';
import { freshRecord } from './record.mjs';

const route = (id) => ROUTES.find((r) => r.id === id);

/** A car, a judge and a record; `go` drives the car along points in steps, at a speed, and collects what is done. */
function rig({ districts = [], totals = createTotals({ medalDistricts: ['marina', 'russian'], albumPages: ['a', 'b'], relicSets: ['dotcom', 'crypto'], cityDistricts: districts.map((d) => d.id) }) } = {}) {
  const judge = createJudge({ districts });
  const rec = freshRecord();
  const car = { x: 0, z: 0, speed: 0, lateral: 0, grounded: true, airTicks: 0, hits: 0, personBumps: 0, sinceContact: 9999, landingSpeed: 0, roll: 0, yawRate: 0 };
  const facts = { ok: true, pause: false, weather: 'clear', shift: false, relicSet: () => null };
  const done = new Set();
  const out = [];
  const take = () => { for (const id of out) { done.add(id); rec.done[id] = 1; } out.length = 0; };
  const step = (ticks = 10) => { judge.step(car, facts, ticks, rec, totals, out); take(); };
  const event = (type, e) => { judge.event(type, e, facts, rec, totals, out); take(); };
  /** Put the car somewhere (as the game's Jump there or R do: the judge sees a jump of the car). */
  const place = (x, z, speed = 0) => { car.x = x; car.z = z; car.speed = speed; step(1); };
  /** Drive along `points` ([x, z]) in steps of `every` m at `speed` m/s. */
  function go(points, { speed = 14, every = 4 } = {}) {
    car.speed = speed;
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1], [bx, bz] = points[i];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / every));
      for (let k = 1; k <= n; k++) {
        car.x = ax + ((bx - ax) * k) / n; car.z = az + ((bz - az) * k) / n;
        step(Math.max(1, Math.round((Math.hypot(bx - ax, bz - az) / n / speed) * 60)));
      }
    }
  }
  /** One jump: `air` ticks off the ground over `dist` m, landed as `land` says. */
  function jump(air, dist = 10, land = {}) {
    car.speed = 20; car.grounded = false;
    const slices = Math.max(1, Math.ceil(air / 10));
    for (let k = 1; k <= slices; k++) { car.airTicks = Math.min(air, k * 10); car.x += dist / slices; step(car.airTicks - Math.min(air, (k - 1) * 10)); }
    car.grounded = true; car.airTicks = 0;
    car.landingSpeed = land.speed ?? 6; car.roll = land.roll ?? 0.3; car.yawRate = land.yaw ?? 0; car.lateral = land.lateral ?? 0;
    step(2);
    car.landingSpeed = 0; car.roll = 0; car.yawRate = 0; car.lateral = 0;
  }
  return { judge, rec, car, facts, done, totals, step, event, place, go, jump };
}

/** From 120 m away straight onto (x, z). */
const toward = (x, z, from = 120) => [[x - from, z], [x, z]];

test('air: a second and two seconds off the ground, a long jump, a stuck landing, three in a row, 25 jumps', () => {
  const r = rig();
  r.place(0, 0, 20); r.go([[0, 0], [100, 0]], { speed: 20 });
  r.jump(40, 8);
  assert.equal(r.done.size, 0, 'a short hop is no feat');
  r.jump(70, 12, { speed: 6 });
  assert.ok(r.done.has('air-1s'));
  assert.ok(!r.done.has('air-2s') && !r.done.has('air-long') && !r.done.has('air-stick'));
  r.go([[r.car.x, 0], [r.car.x + 60, 0]], { speed: 20 });
  r.jump(125, 30, { speed: 3, roll: 0.05, yaw: 0.1 });
  assert.ok(r.done.has('air-2s') && r.done.has('air-long'));
  assert.ok(!r.done.has('air-stick'), 'a stuck landing waits a moment without a scrape');
  r.step(40);
  assert.ok(r.done.has('air-stick'));
  // (three jumps of half a second inside 20 s: the hop above, the two big ones; the first three were spread out)
  assert.ok(r.done.has('air-triple'));
  while (r.rec.n.jumps < 25) { r.go([[r.car.x, 0], [r.car.x + 30, 0]], { speed: 20 }); r.jump(35, 8); }
  assert.ok(r.done.has('air-25'));
});

test('air: a scrape in the flight keeps the air time but spoils the jump; a hard landing or a scrape after it spoils the stick', () => {
  const r = rig();
  r.place(0, 0, 20); r.go([[0, 0], [100, 0]], { speed: 20 });
  r.car.grounded = false; r.car.airTicks = 30; r.car.x += 10; r.step(30);
  r.car.hits++; r.car.airTicks = 90; r.car.x += 30; r.step(60);
  r.car.grounded = true; r.car.airTicks = 0; r.car.landingSpeed = 1; r.step(2); r.step(40);
  assert.ok(r.done.has('air-1s'), 'a second in the air, a mirror clipped or not');
  assert.equal(r.rec.n.jumps, 0, 'not a clean jump');
  assert.ok(!r.done.has('air-long') && !r.done.has('air-stick'));
  r.done.delete('air-1s'); delete r.rec.done['air-1s'];
  r.go([[r.car.x, 0], [r.car.x + 40, 0]], { speed: 20 });
  r.jump(80, 10, { speed: 2, roll: 0, yaw: 0 });
  r.car.hits++; r.step(10); r.step(40);
  assert.ok(r.done.has('air-1s') && !r.done.has('air-stick'));
  r.go([[r.car.x, 0], [r.car.x + 40, 0]], { speed: 20 });
  r.jump(80, 10, { speed: 8 });
  r.step(40);
  assert.ok(!r.done.has('air-stick'), 'a hard landing is not stuck');
});

test('three jumps far apart or with a scrape between are not a triple', () => {
  const r = rig();
  r.place(0, 0, 20); r.go([[0, 0], [100, 0]], { speed: 20 });
  r.jump(35); r.step(RULES.triple); r.jump(35); r.jump(35);
  assert.ok(!r.done.has('air-triple'));
  r.car.hits++; r.step(5);
  r.jump(35); r.jump(35);
  assert.ok(!r.done.has('air-triple'), 'the scrape forgot the jumps before it');
  r.jump(35);
  assert.ok(r.done.has('air-triple'));
});

test('hilltops count when driven onto, once each; four of them and all eight are feats', () => {
  const r = rig();
  for (const [i, h] of HILLTOPS.entries()) {
    r.place(h.x - 150, h.z, 14);
    r.go(toward(h.x, h.z, 150));
    assert.ok(r.rec.hills[h.id], h.id);
    if (i === 0) assert.ok(r.done.has('hill-twin'));
    if (i === 2) assert.ok(!r.done.has('hills-4'));
    if (i === 3) assert.ok(r.done.has('hills-4'));
  }
  assert.ok(r.done.has('hills-8'));
  assert.deepEqual(progressOf('hills-8', r.rec, r.totals), [8, 8]);
});

test('a jump of the car onto a place, the autopilot or a menu never count it', () => {
  const r = rig();
  const h = HILLTOPS[1];
  // (put on the top itself, then a few metres on it: the car has not driven there)
  r.place(h.x, h.z, 5); r.go([[h.x, h.z], [h.x + 20, h.z]], { speed: 5 });
  assert.ok(!r.rec.hills[h.id], 'a jump of the car');
  r.place(h.x - 200, h.z, 14);
  r.facts.ok = false; r.go(toward(h.x, h.z, 200)); r.facts.ok = true; r.go([[h.x, h.z], [h.x + 20, h.z]], { speed: 5 });
  assert.ok(!r.rec.hills[h.id], 'the autopilot drove there');
  // (a menu: nothing counts while it is open; the drive before it still does after)
  r.place(h.x - 200, h.z, 14); r.go([[h.x - 200, h.z], [h.x - 100, h.z]]);
  r.facts.pause = true; r.go([[h.x - 100, h.z], [h.x, h.z]]); r.facts.pause = false;
  assert.ok(!r.rec.hills[h.id], 'under a menu');
  r.go([[h.x, h.z], [h.x - 30, h.z]]);
  assert.ok(r.rec.hills[h.id], 'driven, after the menu');
});

test('a reset that stands the car still, or another car with its counters at zero, ends every try', () => {
  const r = rig();
  const m = route('market');
  r.place(m.gates[0][0] - 100, m.gates[0][1], 14);
  r.go([[m.gates[0][0] - 100, m.gates[0][1]], ...m.gates.slice(0, 6)]);
  assert.match(r.judge.info().routes.market, /^\d+ of 21$/);
  // (R: the car stands where it was fast, no touch: the try ends)
  r.car.speed = 0; r.step(1);
  assert.equal(r.judge.info().routes.market, null);
  r.place(m.gates[0][0] - 100, m.gates[0][1], 14);
  r.go([[m.gates[0][0] - 100, m.gates[0][1]], ...m.gates.slice(0, 6)]);
  r.car.hits = -1; r.step(1); r.car.hits = 0;
  assert.equal(r.judge.info().routes.market, null);
});

test('whole streets: gates in order, either way where it is two-way, down only where it is one-way', () => {
  for (const [id, feat] of [['market', 'st-market'], ['embarcadero', 'st-embarcadero'], ['great-hwy', 'st-great-hwy'], ['hyde', 'st-hyde']]) {
    const g = route(id).gates;
    const a = rig();
    a.place(g[0][0] - 100, g[0][1], 14); a.go([[g[0][0] - 100, g[0][1]], ...g]);
    assert.ok(a.done.has(feat), id + ' forward');
    const b = rig();
    const back = [...g].reverse();
    b.place(back[0][0] + 100, back[0][1], 14); b.go([[back[0][0] + 100, back[0][1]], ...back]);
    assert.ok(b.done.has(feat), id + ' backward');
  }
  for (const [id, feat] of [['filbert', 'hill-filbert'], ['22nd', 'hill-22nd'], ['lombard', 'hill-lombard']]) {
    const g = route(id).gates;
    const up = rig();
    const back = [...g].reverse();
    up.place(back[0][0] + 80, back[0][1], 8); up.go([[back[0][0] + 80, back[0][1]], ...back], { speed: 8 });
    assert.ok(!up.done.has(feat), id + ' climbed is not driven down');
    const down = rig();
    down.place(g[0][0] - 80, g[0][1], 8); down.go([[g[0][0] - 80, g[0][1]], ...g], { speed: 8 });
    assert.ok(down.done.has(feat), id + ' down');
  }
});

test('a street left for too long, a skipped gate or a scrape on a clean block ends the try', () => {
  const g = route('market').gates;
  const a = rig();
  a.place(g[0][0] - 100, g[0][1], 14);
  a.go([[g[0][0] - 100, g[0][1]], ...g.slice(0, 8)]);
  // (off Market St for a while: 300 m south, and back to the next gate a minute later)
  const [x, z] = g[7];
  a.go([[x, z], [x, z + 300], [x + 50, z + 300]], { speed: 4 });
  a.go([[x + 50, z + 300], g[8], ...g.slice(9)]);
  assert.ok(!a.done.has('st-market'));
  const f = route('lombard').gates;
  const b = rig();
  b.place(f[0][0] - 60, f[0][1], 6);
  b.go([[f[0][0] - 60, f[0][1]], f[0], f[1]], { speed: 6 });
  b.car.hits++; b.step(5);
  b.go([f[1], f[2]], { speed: 6 });
  assert.ok(!b.done.has('hill-lombard'), 'a curb touched');
  // (the Great Highway is not a clean feat: a bump in traffic does not end it)
  const c = rig(), h = route('great-hwy').gates;
  c.place(h[0][0] - 100, h[0][1], 20);
  c.go([[h[0][0] - 100, h[0][1]], ...h.slice(0, 10)], { speed: 20 });
  c.car.hits++; c.step(5);
  c.go(h.slice(9), { speed: 20 });
  assert.ok(c.done.has('st-great-hwy'));
});

test('clean miles end at a scrape; the lifetime miles last', () => {
  const r = rig();
  r.place(0, 0, 25);
  r.go([[0, 0], [2900, 0]], { speed: 25, every: 20 });
  r.car.hits++; r.step(5);
  r.go([[2900, 0], [5000, 0]], { speed: 25, every: 20 });
  assert.ok(!r.done.has('st-clean-3'));
  r.go([[5000, 0], [6500, 0]], { speed: 25, every: 20 });
  assert.ok(r.done.has('st-clean-3'));
  r.go([[6500, 0], [6500, 7000]], { speed: 25, every: 20 });
  assert.ok(r.done.has('st-clean-10'));
  r.rec.n.metres = 49990;
  r.go([[6500, 7000], [6500, 7020]], { speed: 10 });
  assert.ok(r.done.has('st-50k'));
});

test('a bump into a person ends a clean try like a scrape does', () => {
  const r = rig();
  r.place(0, 0, 25);
  r.go([[0, 0], [2900, 0]], { speed: 25, every: 20 });
  r.car.personBumps++; r.step(5);
  r.go([[2900, 0], [5000, 0]], { speed: 25, every: 20 });
  assert.ok(!r.done.has('st-clean-3'));
  r.go([[5000, 0], [6500, 0]], { speed: 25, every: 20 });
  assert.ok(r.done.has('st-clean-3'));
});

test('sights count only at their time of day, and only when driven to', () => {
  const r = rig();
  const coit = HILLTOPS.find((h) => h.id === 'telegraph');
  r.place(coit.x - 150, coit.z, 12); r.go(toward(coit.x, coit.z, 150));
  assert.ok(!r.done.has('sky-coit-night'), 'by day');
  r.facts.weather = 'night';
  r.place(coit.x - 150, coit.z, 12); r.go(toward(coit.x, coit.z, 150));
  assert.ok(r.done.has('sky-coit-night'));
  r.facts.weather = 'blue-hour';
  r.place(-7372, -1500, 20); r.go([[-7372, -1500], [-7372, -1700]], { speed: 20 });
  assert.ok(r.done.has('sky-gg-dusk'));
  r.facts.weather = 'fog';
  const tp = HILLTOPS[0];
  r.place(tp.x - 150, tp.z, 12); r.go(toward(tp.x, tp.z, 150));
  assert.ok(r.done.has('sky-peaks-fog'));
  r.facts.weather = 'morning';
  const beach = route('great-hwy').gates[5];
  r.place(beach[0] - 150, beach[1], 15); r.go(toward(beach[0], beach[1], 150));
  assert.ok(r.done.has('sky-dawn-beach'));
});

test('districts: at the wheel in 20, and in every one', () => {
  const districts = Array.from({ length: 24 }, (_, i) => ({ id: 'd' + i, bbox: [i * 100, 0, i * 100 + 100, 100], polygons: [[[[i * 100, 0], [i * 100 + 100, 0], [i * 100 + 100, 100], [i * 100, 100]]]] }));
  assert.ok(inDistrict(districts[3], 350, 50) && !inDistrict(districts[3], 450, 50));
  const r = rig({ districts });
  r.place(-100, 50, 14);
  r.go([[-100, 50], [2400, 50]], { speed: 14, every: 5 });
  assert.equal(Object.keys(r.rec.districts).length, 24);
  assert.ok(r.done.has('city-districts-20') && r.done.has('city-districts-all'));
});

test('the events: fares, a fog fare, every weather, a mile in one shift, a clean shift', () => {
  const r = rig();
  r.place(0, 0, 10); r.go([[0, 0], [100, 0]]);
  r.event('fare', { mode: 'ride_along', metres: 9000 });
  assert.equal(r.rec.n.fares, 0, 'the game drove that one');
  r.facts.shift = true; r.step(5);
  r.event('fare', { mode: 'drive', metres: 600 });
  assert.ok(!r.done.has('cab-long'), 'not a mile yet');
  for (const w of WEATHERS) { r.facts.weather = w; r.event('fare', { mode: 'drive', metres: 900 }); }
  assert.ok(r.done.has('sky-fog-fare') && r.done.has('sky-all-weather'));
  assert.ok(r.done.has('cab-clean-shift'), 'six fares, no scrape');
  assert.ok(r.done.has('cab-long'));
  while (r.rec.n.fares < 10) r.event('fare', { mode: 'drive', metres: 900 });
  assert.ok(r.done.has('cab-10') && !r.done.has('cab-50'));
  while (r.rec.n.fares < 50) r.event('fare', { mode: 'drive', metres: 900 });
  assert.ok(r.done.has('cab-50'));
});

test('a scrape in a shift spoils it; a new shift starts clean', () => {
  const r = rig();
  r.place(0, 0, 10); r.go([[0, 0], [100, 0]]);
  r.facts.shift = true; r.step(5);
  r.event('fare', { mode: 'drive', metres: 900 }); r.event('fare', { mode: 'drive', metres: 900 });
  r.car.hits++; r.step(5);
  for (let i = 0; i < 4; i++) r.event('fare', { mode: 'drive', metres: 900 });
  assert.ok(!r.done.has('cab-clean-shift'));
  r.facts.shift = false; r.step(5); r.facts.shift = true; r.step(5);
  for (let i = 0; i < 5; i++) r.event('fare', { mode: 'drive', metres: 900 });
  assert.ok(r.done.has('cab-clean-shift'));
});

test('the events: flow chains, requests, happenings, races, medals, the album, relic sets, three relics in one night', () => {
  const r = rig({ totals: createTotals({ medalDistricts: ['marina', 'russian', 'a1', 'a2', 'a3'], albumPages: ['a', 'b'], relicSets: ['dotcom', 'crypto'] }) });
  r.event('flow', { points: 400, cents: 400, moves: 5, chain: 3, counts: { near: 3, drift: 2 } });
  assert.ok(r.done.has('flow-x3') && !r.done.has('flow-x5'));
  r.event('flow', { points: 6000, cents: 6000, moves: 21, chain: 5, counts: { near: 4, thread: 1, drift: 3, air: 2, speed: 2 } });
  for (const id of ['flow-x5', 'flow-20', 'flow-50', 'flow-thread', 'flow-mix']) assert.ok(r.done.has(id), id);
  for (let i = 0; i < 4; i++) r.event('request', { id: 'q' + i, met: true });
  r.event('request', { id: 'q9', met: false });
  assert.ok(!r.done.has('cab-requests'));
  r.event('request', { id: 'q5', met: true });
  assert.ok(r.done.has('cab-requests'));
  for (let i = 0; i < 3; i++) r.event('happening', { id: 'h' + i });
  assert.ok(r.done.has('cab-happenings'));
  r.event('race', { course: 'north', won: true }); r.event('race', { course: 'north', won: true }); r.event('race', { course: 'hills', won: false });
  assert.ok(!r.done.has('city-dax'));
  r.event('race', { course: 'hills', won: true }); r.event('race', { course: 'ballpark', won: true });
  assert.ok(r.done.has('city-dax'));
  r.event('challenge', { id: 'c1', district: 'marina', medal: 'bronze' });
  r.event('challenge', { id: 'c2', district: 'russian', medal: null });
  assert.ok(!r.done.has('city-medals-all'));
  r.event('challenge', { id: 'c3', district: 'russian', medal: 'gold' });
  r.event('challenge', { id: 'c4', district: 'atlantis', medal: 'gold' });
  r.event('challenge', { id: 'a1', district: 'a1', medal: 'silver' }); r.event('challenge', { id: 'a2', district: 'a2', medal: 'silver' });
  assert.ok(!r.done.has('city-medals-5') && !r.done.has('city-medals-all'), 'a district the Playground does not list does not count');
  r.event('challenge', { id: 'a3', district: 'a3', medal: 'silver' });
  assert.ok(r.done.has('city-medals-5') && r.done.has('city-medals-all'));
  r.event('postcard', { id: 'p1', page: 'a' }); r.event('postcard', { id: 'p2', page: 'b' });
  assert.ok(r.done.has('city-album'));
  r.facts.relicSet = (id) => (id.startsWith('d') ? 'dotcom' : 'crypto');
  r.facts.weather = 'night'; r.step(1);
  r.event('relic', { id: 'd1' }); r.event('relic', { id: 'c1' });
  assert.ok(r.done.has('city-relic-sets') && !r.done.has('sky-night-relics'));
  r.facts.weather = 'clear'; r.step(1); r.facts.weather = 'night'; r.step(1);
  r.event('relic', { id: 'd2' }); r.event('relic', { id: 'd3' });
  assert.ok(!r.done.has('sky-night-relics'), 'the night began again');
  r.event('relic', { id: 'd4' });
  assert.ok(r.done.has('sky-night-relics'));
});

/** The wave 4 events, all done: two endings of one regular, ten items back, both cable car runs, seven lookouts, startups. */
function aroundTown(r) {
  r.event('regular', { id: 'wen', step: 4, ending: 'a', cents: 1200 }); r.event('regular', { id: 'wen', step: 4, ending: 'b', cents: 1200 });
  for (let i = 0; i < 10; i++) r.event('lost', { id: 'l' + i, returned: true, cents: 900 });
  r.event('grip', { leg: 'outbound', full: true, medal: 'gold', cents: 5000, letgos: 2, letgoCount: 2 });
  r.event('grip', { leg: 'inbound', full: true, medal: 'silver', cents: 4000, letgos: 1, letgoCount: 2 });
  for (const place of ['coit', 'mason', 'alamo', 'corona', 'twin', 'bernal', 'grandview']) r.event('viewer', { place, cents: 600, flagged: 1, missed: 0, falseFlags: 0 });
  r.event('angel', { kind: 'stake', open: 4, cents: -40000 });
  r.event('angel', { kind: 'exit', cents: 400000, mult: 10 });
}

test('around town: a regular\'s story and both its endings, lost items given back, the cable car, the coin viewers, startups', () => {
  const r = rig();
  // a regular's ride that is not the last, or the last of another regular, is no ending of this one
  r.event('regular', { id: 'wen', step: 2, ending: null, cents: 600 });
  assert.ok(!r.done.has('reg-story'));
  r.event('regular', { id: 'wen', step: 4, ending: 'a', cents: 1200 });
  assert.ok(r.done.has('reg-story') && !r.done.has('reg-both'));
  r.event('regular', { id: 'dot', step: 4, ending: 'b', cents: 1200 });
  assert.ok(!r.done.has('reg-both'), 'two endings of two regulars');
  r.event('regular', { id: 'wen', step: 4, ending: 'b', cents: 0 });
  assert.ok(r.done.has('reg-both'), 'both endings of one regular (a late last ride still ends the story)');
  // a kept item counts for nothing
  r.event('lost', { id: 'x', returned: false, cents: 0 });
  assert.ok(!r.done.has('lost-first') && r.rec.n.returns === 0);
  for (let i = 0; i < 9; i++) r.event('lost', { id: 'l' + i, returned: true, cents: 900 });
  assert.ok(r.done.has('lost-first') && !r.done.has('lost-ten'));
  r.event('lost', { id: 'l9', returned: true, cents: 900 });
  assert.ok(r.done.has('lost-ten'));
  // the cable car: a run picked up mid-line has no medal and is no whole run; a gold one is
  r.event('grip', { leg: 'outbound', full: false, medal: null, cents: 1500, letgos: 1, letgoCount: 1 });
  assert.ok(!r.done.has('grip-override') && !r.rec.legs.outbound);
  r.event('grip', { leg: 'outbound', full: true, medal: 'silver', cents: 4000, letgos: 1, letgoCount: 2 });
  assert.ok(r.rec.legs.outbound && !r.done.has('grip-gold') && !r.done.has('grip-override'));
  r.event('grip', { leg: 'outbound', full: true, medal: 'gold', cents: 5000, letgos: 2, letgoCount: 2 });
  assert.ok(r.done.has('grip-gold') && r.done.has('grip-override') && !r.done.has('grip-both'));
  assert.deepEqual(progressOf('grip-both', r.rec, r.totals), [1, 2]);
  r.event('grip', { leg: 'inbound', full: true, medal: 'bronze', cents: 2500, letgos: 0, letgoCount: 2 });
  assert.ok(r.done.has('grip-both'));
  // the coin viewers: a look that paid nothing is no lookout; a false flag or a missed name is no sharp eye
  r.event('viewer', { place: 'coit', cents: 0, flagged: 2, missed: 0, falseFlags: 0 });
  assert.deepEqual(r.rec.lookouts, {});
  r.event('viewer', { place: 'coit', cents: 500, flagged: 1, missed: 1, falseFlags: 0 });
  r.event('viewer', { place: 'twin', cents: 500, flagged: 2, missed: 0, falseFlags: 1 });
  r.event('viewer', { place: 'twin', cents: 500, flagged: 0, missed: 0, falseFlags: 0 });
  assert.ok(!r.done.has('view-sharp'));
  r.event('viewer', { place: 'bernal', cents: 700, flagged: 2, missed: 0, falseFlags: 0 });
  assert.ok(r.done.has('view-sharp'));
  assert.deepEqual(progressOf('view-all', r.rec, r.totals), [3, 7]);
  for (const place of ['mason', 'alamo', 'corona', 'grandview']) r.event('viewer', { place, cents: 500, flagged: 0, missed: 0, falseFlags: 0 });
  assert.ok(r.done.has('view-all'));
  // startups: a fold and an exit for less than the stake are no exit; three stakes open are not four
  r.event('angel', { kind: 'fold', cents: 0, mult: 0 });
  r.event('angel', { kind: 'exit', cents: 9000, mult: 0.3 });
  r.event('angel', { kind: 'stake', cents: -20000, open: 3 });
  assert.ok(!r.done.has('angel-exit') && !r.done.has('angel-four'));
  r.event('angel', { kind: 'exit', cents: 60000, mult: 2 });
  r.event('angel', { kind: 'stake', cents: -20000, open: 4 });
  assert.ok(r.done.has('angel-exit') && r.done.has('angel-four') && !r.done.has('angel-10x'));
  r.event('angel', { kind: 'exit', cents: 400000, mult: 10 });
  assert.ok(r.done.has('angel-10x'));
  // the counts last in the record
  assert.equal(r.rec.n.returns, 10);
  assert.deepEqual(Object.keys(r.rec.endings).sort(), ['dot:b', 'wen:a', 'wen:b']);
});

/** Both cold chain runs in a day, and out of the mixer. */
function deliveriesAndMixer(r) {
  r.event('coldchain', { run: 'dough', delivered: true, grade: 'A', cents: 9000, inBand: 1, day: 20811, price: 18 });
  r.event('coldchain', { run: 'bricks', delivered: true, grade: 'A', cents: 9000, inBand: 1, day: 20811, utilization: 100 });
  r.event('mixer', { escaped: true, clean: true, unseen: true, weather: 'clear', seconds: 40, clock: 100, cents: 8000 });
}

test('the cold chain runs and the mixer', () => {
  const r = rig();
  // cold chain: a lost run is nothing; the starter out of its band for a moment is no perfect rise
  r.event('coldchain', { run: 'dough', delivered: false, grade: null, cents: 0, inBand: 1, day: 20810 });
  r.event('coldchain', { run: 'dough', delivered: true, grade: 'B', cents: 6000, inBand: 0.93, day: 20810 });
  assert.ok(!r.done.has('cold-rise'));
  r.event('coldchain', { run: 'bricks', delivered: true, grade: 'B', cents: 6000, inBand: 0.9, day: 20811, utilization: 97 });
  assert.ok(!r.done.has('cold-cool') && !r.done.has('cold-day'), 'the chips throttled, and on another day than the starter');
  assert.deepEqual(Object.keys(r.rec.coldruns), ['20811:bricks'], 'only the latest day is kept');
  r.event('coldchain', { run: 'dough', delivered: true, grade: 'A', cents: 9000, inBand: 1, day: 20811 });
  assert.ok(r.done.has('cold-rise') && r.done.has('cold-day'));
  r.event('coldchain', { run: 'bricks', delivered: true, grade: 'A', cents: 9000, inBand: 1, day: 20812, utilization: 100 });
  assert.ok(r.done.has('cold-cool'));
  // the mixer: caught or late is nothing; seen in the fog is not unseen, and not a clear day
  r.event('mixer', { escaped: false, clean: false, unseen: false, how: 'caught', weather: 'clear', seconds: 30, clock: 100, cents: 0 });
  r.event('mixer', { escaped: true, clean: true, unseen: false, weather: 'fog', seconds: 70, clock: 100, cents: 6000 });
  assert.ok(!r.done.has('mixer-ghost') && !r.done.has('mixer-sun') && !r.done.has('mixer-quick'));
  r.event('mixer', { escaped: true, clean: false, unseen: false, weather: 'clear', seconds: 50, clock: 100, cents: 3000 });
  assert.ok(r.done.has('mixer-quick') && !r.done.has('mixer-sun'), 'cornered once on a clear day');
  r.event('mixer', { escaped: true, clean: true, unseen: true, weather: 'morning', seconds: 80, clock: 100, cents: 7000 });
  assert.ok(r.done.has('mixer-ghost') && r.done.has('mixer-sun'));
});

test('every feat of the list can be done by the judge', () => {
  // (each scripted run above, once more in one place, against the whole list)
  const ids = new Set();
  const all = (r) => { for (const id of r.done) ids.add(id); };
  const districts = Array.from({ length: 21 }, (_, i) => ({ id: 'd' + i, bbox: [i * 100, 0, i * 100 + 100, 100], polygons: [[[[i * 100, 0], [i * 100 + 100, 0], [i * 100 + 100, 100], [i * 100, 100]]]] }));
  const r = rig({ districts, totals: createTotals({ medalDistricts: ['marina', 'russian', 'x1', 'x2', 'x3'], albumPages: ['a', 'b'], relicSets: ['dotcom', 'crypto'], cityDistricts: districts.map((d) => d.id) }) });
  r.place(-100, 50, 20); r.go([[-100, 50], [2100, 50]], { speed: 20, every: 5 });
  r.jump(35); r.jump(70, 12); r.go([[r.car.x, 50], [r.car.x + 60, 50]], { speed: 20 }); r.jump(125, 30, { speed: 3, roll: 0, yaw: 0 }); r.step(40);
  while (r.rec.n.jumps < 25) { r.go([[r.car.x, 50], [r.car.x + 30, 50]], { speed: 20 }); r.jump(35); }
  for (const h of HILLTOPS) { r.place(h.x - 150, h.z, 14); r.go(toward(h.x, h.z, 150)); }
  for (const g of ROUTES) { const s = g.gates; r.place(s[0][0] - 100, s[0][1], 10); r.go([[s[0][0] - 100, s[0][1]], ...s], { speed: 10 }); }
  r.place(0, 5000, 25); r.go([[0, 5000], [0, 15500]], { speed: 25, every: 20 });
  r.rec.n.metres = Math.max(r.rec.n.metres, 49990); r.go([[0, 15500], [0, 15520]]);
  for (const [w, x, z] of [['night', -1064.3, -800.9], ['dusk', -7372, -1660], ['fog', -4691.6, 4504.1], ['morning', -10264, 3526.9]]) { r.facts.weather = w; r.place(x - 150, z, 12); r.go(toward(x, z, 150)); }
  r.facts.shift = true; r.step(5);
  for (const w of WEATHERS) { r.facts.weather = w; r.event('fare', { mode: 'drive', metres: 5200 }); }
  while (r.rec.n.fares < 50) r.event('fare', { mode: 'drive', metres: 900 });
  r.event('flow', { points: 6000, cents: 6000, moves: 21, chain: 5, counts: { near: 4, thread: 1, drift: 3, air: 2, speed: 2 } });
  for (let i = 0; i < 5; i++) r.event('request', { met: true });
  for (let i = 0; i < 3; i++) r.event('happening', { id: 'h' + i });
  for (const c of ['a', 'b', 'c']) r.event('race', { course: c, won: true });
  for (const d of ['marina', 'russian', 'x1', 'x2', 'x3']) r.event('challenge', { id: d, district: d, medal: 'bronze' });
  r.event('postcard', { page: 'a' }); r.event('postcard', { page: 'b' });
  r.facts.relicSet = (id) => id; r.facts.weather = 'night'; r.step(1);
  for (const id of ['dotcom', 'crypto', 'dotcom']) r.event('relic', { id });
  aroundTown(r);
  deliveriesAndMixer(r);
  all(r);
  const missing = FEATS.map((f) => f.id).filter((id) => !ids.has(id));
  assert.deepEqual(missing, []);
});

test('a count that the game knows only later waits for it, and a record read again completes what it reached', () => {
  const rec = freshRecord();
  rec.medals = { marina: 1, russian: 1, a: 1, b: 1, c: 1 };
  rec.n.fares = 12;
  const out = [];
  countFeats(rec, createTotals({}), out);
  assert.deepEqual(out.sort(), ['cab-10', 'city-medals-5']);
  assert.equal(progressOf('city-medals-all', rec, createTotals({}))[1], 0, 'not known yet: the page shows no number');
  out.length = 0;
  countFeats(rec, createTotals({ medalDistricts: ['marina', 'russian'] }), out);
  assert.ok(out.includes('city-medals-all'));
});

test('a gate is passed by the way between two frames, not only by where the car stands', () => {
  assert.ok(nearSegment(0, 0, 100, 0, 50, 8, 10));
  assert.ok(!nearSegment(0, 0, 100, 0, 50, 12, 10));
  assert.ok(!nearSegment(0, 0, 100, 0, 130, 0, 10));
  assert.ok(nearSegment(5, 5, 5, 5, 0, 0, 8));
});

test('a frame where nothing happens allocates nothing and costs little', () => {
  const r = rig();
  r.place(0, 0, 20); r.go([[0, 0], [200, 0]], { speed: 20 });
  const out = [];
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < 5000; i++) { r.car.x += 0.1; r.judge.step(r.car, r.facts, 1, r.rec, r.totals, out); }
  const us = Number(process.hrtime.bigint() - t0) / 1000 / 5000;
  assert.equal(out.length, 0);
  assert.ok(us < 20, us.toFixed(2) + ' µs a frame');
});

test('in the game the districts are looked up outside the frame: the frame only asks', () => {
  const districts = [{ id: 'd0', bbox: [0, 0, 500, 500], polygons: [[[[0, 0], [500, 0], [500, 500], [0, 500]]]] }];
  const judge = createJudge({ districts, inline: false });
  const rec = freshRecord(), totals = createTotals({ cityDistricts: ['d0'] }), out = [];
  const car = { x: 10, z: 10, speed: 10, lateral: 0, grounded: true, airTicks: 0, hits: 0, personBumps: 0, sinceContact: 9999 };
  const facts = { ok: true, pause: false, weather: 'clear', shift: false };
  judge.step(car, facts, 1, rec, totals, out);
  for (let i = 0; i < 20; i++) { car.x += 10; judge.step(car, facts, 60, rec, totals, out); }
  assert.deepEqual(rec.districts, {});
  assert.equal(judge.wantsLook(), true);
  judge.lookNow(rec, totals, out);
  assert.deepEqual(rec.districts, { d0: 1 });
  assert.equal(judge.wantsLook(), false);
});

test('the feats begun and not done, the nearest to done first', () => {
  const rec = freshRecord(), totals = createTotals({ cityDistricts: ['a', 'b', 'c', 'd'] });
  assert.deepEqual(begunFeats(FEATS, rec, totals), [], 'nothing done yet');
  rec.n.fares = 9;
  for (const id of ['a', 'b', 'c']) rec.districts[id] = 1;
  const begun = () => begunFeats(FEATS, rec, totals).map((n) => [n.feat.id, n.have, n.need]);
  assert.deepEqual(begun(), [['cab-10', 9, 10], ['city-districts-all', 3, 4], ['cab-50', 9, 50], ['city-districts-20', 3, 20]]);
  rec.done['cab-10'] = 1;
  assert.equal(begun()[0][0], 'city-districts-all', 'one done is not begun any more');
});
