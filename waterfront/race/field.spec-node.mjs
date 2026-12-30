// LC_ALL=C node --test waterfront/race/field.spec-node.mjs
// The field (drive notes 2026-11-29, "7 or 8 cars that race"): seven rivals with names, cars, colours
// and styles of their own; the 2 by 4 grid on every course; the standings; the purse; and the balance
// over 30 seeded races against the race test driver.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRaceCity, runTable, balance } from './field-table.mjs';
import { runFieldRace } from './field-race.mjs';
import { seedOf } from './rival-driver.mjs';
import { FIELD, PACK, FIELD_SIZE, fieldSizeFor, fieldOf, fieldChase, CHASE, GRID, gridSlots, gridOrder, createField, standings, PURSE, purseFor, SPREAD, spreadOn, tierPace, rivalDrive, stepRivals, SLEEP_TICKS, stirs } from './field.mjs';
import { circleBlocked } from '../../src/sim/world.ts';
import { carCircles } from '../../src/sim/car.ts';
import { streetVehicles, sportsVehicles } from '../street-vehicles.mjs';

const city = await loadRaceCity();

test('seven rivals, each with a name, a car the game has, a colour and a style of his or her own', () => {
  assert.equal(FIELD.length, 7);
  assert.equal(FIELD[0].id, 'dax');
  const models = new Set([...streetVehicles.map((m) => m.id), ...sportsVehicles.map((m) => m.id), 'taxi-sedan']);
  for (const f of FIELD) {
    assert.ok(f.name && f.style && f.tune, f.id);
    assert.ok(models.has(f.model), f.id + ': ' + f.model);
    assert.match(f.paint, /^#[0-9a-f]{6}$/);
  }
  assert.equal(new Set(FIELD.map((f) => f.paint)).size, 7, 'seven colours');
  assert.equal(new Set(FIELD.map((f) => f.style)).size, 7, 'seven styles');
  // (the styles are in the drive: a late braker plans harder braking, a drifter drifts sooner, a hoarder keeps his meter)
  const by = Object.fromEntries(FIELD.map((f) => [f.id, f.drive]));
  assert.ok(by.moss.brake > 7.5 && by.juno.driftSpeed < 11 && by.lark.hoard > 0 && by.tobias.defendMove > 1.4 && by.wes.mistakes[1] < 25 && by.priya.mistakes[0] > 25);
});

test('the grid on every course: 24 slots in full rows at the line, no two cars overlap, none in a wall or off the road', () => {
  for (const c of city.courses) {
    const slots = gridSlots(c);
    assert.equal(slots.length, FIELD_SIZE.full, c.id);
    for (const sl of slots) {
      assert.ok(sl.s >= GRID.room - 1e-6, c.id + ': on the route');
      const half = c.route.street(sl.s).width / 2;
      assert.ok(Math.abs(sl.offset) + .95 <= half + 1e-6, `${c.id}: slot ${sl.i} off the carriageway (${sl.offset.toFixed(2)} of ${half})`);
      for (const k of carCircles({ x: sl.x, z: sl.z, heading: sl.heading })) assert.equal(circleBlocked(city.world, k.x, k.z, k.r), false, `${c.id}: slot ${sl.i} in a wall`);
    }
    for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) {
      const a = carCircles(slots[i]), b = carCircles(slots[j]);
      assert.ok(a.every((p) => b.every((q) => Math.hypot(p.x - q.x, p.z - q.z) >= p.r + q.r + .3)), `${c.id}: slots ${i} and ${j} overlap`);
    }
    const cols = 1 + Math.max(...slots.map((s) => s.col));
    assert.ok(cols >= 2 && cols <= GRID.most && new Set(slots.map((s) => s.row)).size === Math.ceil(slots.length / cols), c.id + ': ' + cols + ' columns');
    // a phone's field stands on the same grid with the back places empty; a duel stands behind the line
    assert.deepEqual(gridSlots(c, FIELD_SIZE.phone), slots.slice(0, FIELD_SIZE.phone), c.id);
    assert.ok(gridSlots(c, 2).every((sl) => sl.s < c.start), c.id);
  }
  // the player's slot is in the middle rows, drawn from the seed; the rivals fill the rest
  const seen = new Set();
  for (let seed = 1; seed < 60; seed++) {
    const o = gridOrder(seed);
    assert.ok(o.player >= 2 && o.player <= 5);
    assert.equal(new Set([o.player, ...o.rivals]).size, 8);
    seen.add(o.player);
  }
  assert.equal(seen.size, 4, 'every middle slot comes up');
  const field = createField(city.courses[0], { seed: 7 });
  assert.equal(field.length, 7);
  assert.equal(new Set(field.map((f) => f.key)).size, 7);
});

test('the grid stands still: on every course no car drops, rolls or creeps while the countdown runs', () => {
  for (const course of city.courses) {
    let list = createField(course, { seed: 7, entries: fieldOf(), order: gridOrder(7, fieldOf().length), ground: city.ground, world: city.world });
    const pose = ({ d }) => [d.car.x, d.car.y + d.susp.offset, d.car.z, d.car.pitch + d.susp.pitch, d.car.roll - d.susp.roll];
    const put = list.map(pose);
    for (let tick = 0; tick < 60; tick++) {
      list = stepRivals(list, { route: course.route, world: city.world, dt: 1 / 60, racing: false, hold: true, finish: course.finish, gates: course.gates, ground: city.ground, tireHeight: () => 0,
        targetOffset: () => 0, boostSpots: [], player: null, people: [], obstacles: () => [], pace: () => 1, chase: () => 0, leadS: () => 0, cells: () => [] }).list;
      list.forEach((it, i) => pose(it).forEach((v, k) => assert.ok(Math.abs(v - put[i][k]) < (k < 3 ? .001 : .0009), `${course.id} ${it.key} ${['x', 'y', 'z', 'pitch', 'roll'][k]} ${v - put[i][k]} after ${tick + 1} ticks`)));
    }
  }
});

test('behind the loading photo the grid may sleep: a step moves no car, and one that is not at rest wakes it', () => {
  const step = (course, list) => stepRivals(list, { route: course.route, world: city.world, dt: 1 / 60, racing: false, hold: true, finish: course.finish, gates: course.gates, ground: city.ground, tireHeight: () => 0,
    targetOffset: () => 0, boostSpots: [], player: null, people: [], obstacles: () => [], pace: () => 1, chase: () => 0, leadS: () => 0, cells: () => [] }).list;
  const cars = (list) => list.map((it) => it.d);
  for (const course of city.courses) {
    let list = createField(course, { seed: 7, entries: fieldOf(), order: gridOrder(7, fieldOf().length), ground: city.ground, world: city.world }), stirred = 0;
    for (let tick = 0; tick < 60; tick++) { const next = step(course, list); if (stirs(cars(list), cars(next))) stirred++; list = next; }
    assert.ok(stirred < 30, `${course.id}: it still moves after half a second (${stirred} ticks)`);
    assert.equal(stirs(cars(list), cars(step(course, list))), false, course.id);
    const up = list.map((it, i) => (i === 3 ? { ...it, d: { ...it.d, car: { ...it.d.car, y: it.d.car.y + .02 } } } : it));
    assert.equal(stirs(cars(up), cars(step(course, up))), true, `${course.id}: a car in the air`);
  }
  assert.equal(stirs([{ car: { x: 0 } }], []), true, 'another field');
  assert.ok(SLEEP_TICKS > 1 && SLEEP_TICKS <= 30);
});

test('the standings: cars in at the line first by their time, the rest by their counted metre; the purse by position', () => {
  const keys = standings([{ key: 'a', best: 900, at: null }, { key: 'b', best: 1200, at: 80.5 }, { key: 'c', best: 1250, at: 79.2 }, { key: 'd', best: 1100, at: null }]);
  assert.deepEqual(keys, ['c', 'b', 'd', 'a']);
  assert.deepEqual(PURSE, [50000, 25000, 10000, 5000, 0, 0, 0, 0]);
  assert.equal(purseFor(1), 50000); assert.equal(purseFor(4), 5000); assert.equal(purseFor(8), 0); assert.equal(purseFor(9), 0);
});

test('the opening field protects the F line while the standard north race keeps its passing rules', () => {
  for (const id of ['opening', 'north']) {
    const field = createField(city.courses.find((c) => c.id === id));
    for (const { d } of field) assert.equal(d.avoidRailMedian, id === 'opening', id);
  }
});

// (he wins about one race in ten: 16 of 140 on the ground before the streets of downtown were laid level, 12 of 160 after; so 30 races have from one win up)
test('30 seeded races against the race test driver: he averages 2nd to 6th, wins 1 to 12, and at least five rivals beat him', async () => {
  const rows = await runTable({ count: 30, from: 1, course: 'north', workers: 5 });
  const b = balance(rows);
  const table = rows.map((r) => `${r.race} slot ${r.playerSlot}: ${r.order.map((o) => o.name.split(' ')[0] + (o.behind ? '+' + o.behind.toFixed(1) : '')).join(', ')}`).join('\n');
  assert.ok(b.mean >= 2 && b.mean <= 6, 'mean ' + b.mean + '\n' + table);
  assert.ok(b.wins >= 1 && b.wins <= 12, 'wins ' + b.wins + '\n' + table);
  assert.ok(Object.keys(b.beat).length >= 5, table);
  // every car reaches the line in every race
  assert.ok(rows.every((r) => r.order.every((o) => o.at !== null)), table);
  // Each driver must at least threaten the NOS taxi, including the slower finishers.
  for (const f of FIELD) {
    const close = rows.some((r) => r.order.find((o) => o.key === 'race:' + f.id).at <= r.order[r.player - 1].at + 4);
    assert.ok(close, f.name + ' never came within four seconds\n' + table);
  }
});

test('the same race driver never gets on the podium if he leaves his NOS unused, and the winner is out of sight', () => {
  const course = city.courses.find((c) => c.id === 'north');
  const rows = [1, 2, 3, 4, 5].map((n) => runFieldRace({ world: city.world, ground: city.ground, course, cells: city.cellsOf.get(course.id), seed: seedOf('field:' + n), boost: false }));
  const places = rows.map((r) => r.player), mean = places.reduce((a, b) => a + b, 0) / rows.length;
  // (the back half until the player's car got its sharp turns and brakes, 2026-12-24: a perfect driver now makes up much of it in the corners)
  assert.ok(mean >= 5 && Math.min(...places) > 3, 'places ' + places.join(' '));
  const behind = rows.map((r) => r.order.find((o) => o.key === 'player').behind);
  assert.ok(behind.every((b) => b > 3), 'behind ' + behind.join(' '));
});

test('every rival is seen at the wheel: a tiered car with a cabin seats its driver, one without has dark glass', async () => {
  const { TIERED, FIELD_CABINS, DARK_GLASS } = await import('./field-game.js');
  for (const e of FIELD) {
    // (Dax's spider and the taxi are drawn by their ride views, which seat their own drivers)
    if (e.id === 'dax' || !TIERED.has(e.model)) continue;
    const cabin = FIELD_CABINS[e.model];
    assert.ok(cabin && cabin.driverOffset.length === 3, e.name + ' in a ' + e.model + ' has a seat');
    // (the seat stays inside the car: within 0.3 m of the taxi's own seat height, and the cockpit's depth)
    assert.ok(Math.abs(cabin.driverOffset[1]) <= .3 && Math.abs(cabin.driverOffset[2]) <= .8);
  }
  assert.ok(DARK_GLASS.opacity > .85, 'an empty cabin does not show through its glass');
  assert.equal(FIELD_CABINS['cargo-van'], undefined, 'the van, with no seat for the body, gets the dark glass');
});

// First-race polish (owner, 2026-12-03: "get the other cars to render properly"): a rival a few lengths ahead
// was the mid model from 12 m and the far one, a plain shape with no shadow, from 40 m.
test('rivals are drawn as the full model on the grid and for the cars the player races against', async () => {
  const { FIELD_VIEW, fieldTier } = await import('./field-game.js');
  const { loadRaceCity } = await import('./field-table.mjs');
  const city = await loadRaceCity();
  assert.equal(fieldTier(0), 'near'); assert.equal(fieldTier(FIELD_VIEW.nearTier - .01), 'near');
  assert.equal(fieldTier(FIELD_VIEW.nearTier), 'mid'); assert.equal(fieldTier(FIELD_VIEW.midTier - .01), 'mid');
  assert.equal(fieldTier(FIELD_VIEW.midTier), 'far'); assert.equal(fieldTier(1e6), 'far');
  // six car lengths (a car is about 4.6 m) is still the full model; the far one starts past 100 m
  assert.ok(FIELD_VIEW.nearTier >= 6 * 4.6, 'full model to ' + FIELD_VIEW.nearTier + ' m');
  assert.ok(FIELD_VIEW.midTier >= 100, 'mid model to ' + FIELD_VIEW.midTier + ' m');
  assert.ok(FIELD_VIEW.nearTier < FIELD_VIEW.midTier && FIELD_VIEW.midTier < FIELD_VIEW.hide);
  // on every course's grid, from the chase camera 8 m behind and 3 m over the player's place, all eight cars of the story are the full model
  for (const course of city.courses) {
    const slots = gridSlots(course, 8), me = slots[3];
    const cam = { x: me.x - Math.sin(me.heading) * 8, z: me.z + Math.cos(me.heading) * 8, y: 3 };
    for (const [i, g] of slots.entries()) {
      const d = Math.hypot(g.x - cam.x, g.z - cam.z, cam.y);
      assert.equal(fieldTier(d), 'near', `${course.id}: grid place ${i} at ${d.toFixed(1)} m`);
    }
  }
});

test('a big field: 24 cars, 20 on a phone, every driver with a name, a colour and a key of his own, in a closed car', () => {
  assert.equal(fieldOf().length + 1, FIELD_SIZE.full);
  assert.equal(fieldOf(FIELD_SIZE.phone).length + 1, FIELD_SIZE.phone);
  assert.deepEqual(fieldOf(8), [...FIELD]);
  const all = fieldOf();
  for (const k of ['id', 'name', 'paint']) assert.equal(new Set(all.map((f) => f[k])).size, all.length, k);
  assert.ok(PACK.every((f) => f.pack && !/roadster|spider/.test(f.model)), 'no empty seat in an open car');
  const drawn = new Set();
  for (let seed = 1; seed < 80; seed++) {
    const o = gridOrder(seed, all.length);
    assert.equal(new Set([o.player, ...o.rivals]).size, FIELD_SIZE.full);
    drawn.add(o.player);
  }
  assert.ok(Math.min(...drawn) >= 4 && Math.max(...drawn) <= 12, 'cars in front and behind: ' + [...drawn]);
});

test('the chase: none beside the player or ahead, all of it a few seconds back, none on the last stretch', () => {
  assert.equal(fieldChase(20, 30, 2000), 0);
  assert.equal(fieldChase(-5, 30, 2000), 0);
  assert.equal(fieldChase(-300, 30, 2000), 1);
  assert.ok(fieldChase(-60, 30, 2000) > 0 && fieldChase(-60, 30, 2000) < 1);
  assert.equal(fieldChase(-300, 30, CHASE.last - 1), 0);
});

test('a car out of the race stands behind every running car, and behind none that finished', () => {
  assert.deepEqual(standings([{ key: 'a', best: 900, at: null, out: true }, { key: 'b', best: 100, at: null }, { key: 'c', best: 950, at: 40 }]), ['c', 'b', 'a']);
});

test('a slow machine races fewer cars, by its usual frame and not by a stall or two', () => {
  const frames = (s, n = 120) => Array.from({ length: n }, () => s);
  assert.equal(fieldSizeFor([]), FIELD_SIZE.full, 'nothing seen yet');
  assert.equal(fieldSizeFor(frames(1 / 60)), FIELD_SIZE.full);
  assert.equal(fieldSizeFor([...frames(1 / 60), ...frames(.16, 40)]), FIELD_SIZE.full, 'stalls while the city loads');
  assert.equal(fieldSizeFor(frames(1 / 60), true), FIELD_SIZE.phone);
  assert.equal(fieldSizeFor(frames(1 / 20)), FIELD_SIZE.slow);
  assert.equal(fieldSizeFor(frames(1 / 6), true), FIELD_SIZE.slowest);
  assert.ok(FIELD_SIZE.slowest > CHASE.cars, 'still a big field: the chase and its rules hold');
});

test('the spread: the first five race on, the rest part round an average driver, and a fast driver has the whole field against him', () => {
  const off = spreadOn(960, 1000), on = spreadOn(600, 1000);
  assert.equal(off.on, 0);
  assert.equal(on.on, 1);
  assert.equal(spreadOn(-20, SPREAD.after).on, 0); // (on the grid and just after Go)
  assert.equal(tierPace(SPREAD.first, 1000, on), 1);
  assert.equal(tierPace(1, 1000, off), 1);
  // level with the player, the car at `level` drives as he does; the last falls back, and one far ahead of its place waits
  const level = SPREAD.first + SPREAD.level * (1 - SPREAD.first);
  assert.ok(Math.abs(tierPace(level, 600, on) - .6) < 1e-9);
  assert.ok(tierPace(1, 600, on) < tierPace(level, 600, on));
  assert.equal(tierPace(1, 1000, on), SPREAD.least);
  const it = { tier: 1, d: { progress: { best: 960 } } }, drive = { leadM: 0, speed: 20, left: 1000 };
  assert.deepEqual(rivalDrive({ start: 0 }, it, { ...drive, spread: off }), rivalDrive({ start: 0 }, it, drive));
  // Dax stands in the list without a tier (index.js fieldStep): he drives as before, at a pace that is a number
  const dax = { d: it.d };
  assert.deepEqual(rivalDrive({ start: 0 }, dax, { ...drive, spread: on }), rivalDrive({ start: 0 }, dax, drive));
  assert.ok(Number.isFinite(rivalDrive({ start: 0 }, dax, { ...drive, spread: on }).pace));
});

test('two rivals one inside the other slide apart, driving or parked, on the road', async () => {
  const { loadRaceCity } = await import('./field-table.mjs');
  const city = await loadRaceCity(), course = city.courses.find((c) => c.id === 'coit'), { route } = course;
  const { createField, fieldOf, stepRivals, orderFor } = await import('./field.mjs'), entries = fieldOf();
  for (const racing of [true, false]) {
    let list = createField(course, { seed: 1, order: orderFor(course, 1, entries.length), ground: city.ground, entries });
    list[1] = { ...list[1], d: { ...list[1].d, car: { ...list[0].d.car }, progress: list[0].d.progress } };
    const far = { x: list[0].d.car.x + 500, z: list[0].d.car.z };
    for (let i = 0; i < 90; i++) {
      list = stepRivals(list, { route, world: city.world, dt: 1 / 60, racing, finish: course.finish, people: [], targetOffset: (s) => route.lane(s), ground: city.ground, tireHeight: () => 0, boostSpots: [], viewer: far }).list;
    }
    const [a, b] = list.map((it) => it.d.car);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 1.5, 'racing ' + racing + ': ' + Math.hypot(a.x - b.x, a.z - b.z));
  }
});
