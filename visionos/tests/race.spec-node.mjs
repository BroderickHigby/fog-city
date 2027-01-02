// The opening race in the visionOS drive against its source, the web game's race:
//  - the slice's race is the game's whole opening course to its own line on Marina Boulevard, with
//    its grid, field and NOS cells;
//  - the drive core's race tick is the game's: beside the game's own headless race
//    (waterfront/race/field-race.mjs runFieldRace) every car is in the same place tick for tick;
//  - a representative race on the slice (the count, a launch, the race key map, a drift, a crash and
//    a put-back, assisted racing, the line) matches the same race on the game's whole city;
//  - what the app must show happens: three chimes and Go, the brakes held, places, cells, the result;
//  - the floating arrows are the game's own waypoints (its gates over the course, its chevron boards
//    at the bend), and the turn line and the way back to the course read as the game's HUD does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { loadWorld, waterfrontCurbs } from '../../waterfront/world.mjs';
import { circleBlocked, meshGroundHeight } from '../../src/sim/world.ts';
import { buildCourse, courseCells } from '../../waterfront/race/courses.mjs';
import { layoutPickups, crosswalksNear, PICKUPS } from '../../waterfront/race/pickups.mjs';
import { gridSlots, fieldOf, purseFor, FIELD, OPENING_SLOT } from '../../waterfront/race/field.mjs';
import { OPENING_PRIZE_KEY } from '../../waterfront/race/opening-prize.mjs';
import { distanceText } from '../../waterfront/units.mjs';
import { runFieldRace } from '../../waterfront/race/field-race.mjs';
import { GO_TICK, TIMING, OPENING_REWARD_CENTS } from '../../waterfront/race/state.mjs';
import { RACE_TUNES } from '../../waterfront/race/tune.mjs';
import { BOOST } from '../../waterfront/race/boost.mjs';
import { RESPAWN } from '../../waterfront/race/course.mjs';
import { OPENING_COURSE } from '../../waterfront/sticky/opening-course.mjs';
import { createDriveCore, FRAME_FIELDS, POSE_FIELDS, RIVAL_LAMPS, RIVAL_LAMP_FIELDS, DRIVE_WEATHER } from '../core/drive-core.mjs';
import { cabTargets, filament } from '../../waterfront/taxi-lighting/conditions.mjs';
import { DT } from '../../src/sim/contract.ts';
import { RACE_PHASES, RACES_KEY } from '../core/race-session.mjs';
import { SLICE_FILE, gameParked } from '../tools/export-slice.mjs';
import { namedParked, parkedIds } from './parked-events.mjs';
import { gameSideCurbs } from './game-side-curbs.mjs';
import { gameSouthDeck } from './game-tyre.mjs';
import { gamePublicArt } from '../tools/game-public-art.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { rewardCents as rankCents } from '../../waterfront/career/ranks.mjs';

const json = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const slice = JSON.parse(json);
const R = slice.race;
const tiles = new URL('../../public/tiles/sf/', import.meta.url);
const full = loadWorld(async (url) => new Response(readFileSync(new URL(url.split('/').at(-1), tiles))));
const city = full.then(({ world, roads, route, lawns }) => ({ world, roads, route, lawns, curbs: waterfrontCurbs(route, roads, world).routeCurbs }));

test('the slice\'s race is the game\'s whole opening course: its line, gates, grid, field and cells', async () => {
  const { world, roads, streetJson } = await full;
  const course = buildCourse(roads, OPENING_COURSE);
  assert.equal(R.course, 'opening');
  assert.equal(R.start, course.start);
  assert.equal(R.pace, course.pace);
  assert.equal(R.finish, slice.drive.finish);
  assert.equal(R.finish, course.finish, 'the race ends on the web game\'s own line, on Marina Boulevard');
  assert.equal(R.name, course.name);
  assert.deepEqual(R.gates, [...course.gates], 'every gate of the course');
  assert.ok(R.gates.length >= 5);
  assert.deepEqual(R.web, { finish: course.finish, gates: [...course.gates], gateEvery: R.web.gateEvery });
  assert.deepEqual(R.grid.slots, gridSlots(course).map((p) => ({ i: p.i, s: p.s, offset: p.offset, x: p.x, z: p.z, heading: p.heading })));
  assert.equal(R.grid.playerSlot, OPENING_SLOT);
  const slot = R.grid.slots[OPENING_SLOT];
  assert.deepEqual(slice.drive.grid, { x: slot.x, z: slot.z, heading: slot.heading, s: slot.s });
  assert.deepEqual(R.field.map((f) => [f.id, f.name, f.model, f.paint]), FIELD.map((f) => [f.id, f.name, f.model, f.paint]));
  assert.equal(R.rewardCents, OPENING_REWARD_CENTS);
  // (the cells as the game lays them: race/index.js kitOf)
  const { rows, gold } = courseCells(course);
  const junctions = (await streetJson('street-markings.json')).junctions;
  const cells = layoutPickups(course.route, crosswalksNear(course.route, junctions, course.start, course.finish), { rows, gold, blocked: (x, z) => circleBlocked(world, x, z, 1.2) });
  assert.deepEqual(R.cells, cells, 'every cell of the course');
  assert.ok(R.cells.length >= 30 && R.cells.length <= 52, `${R.cells.length} cells fit a frame's cellsReady bits`);
  assert.deepEqual(R.cell, { radius: PICKUPS.radius, types: PICKUPS.types });
  assert.deepEqual(R.cues, JSON.parse(readFileSync(new URL('../../waterfront/race/start-cues.json', import.meta.url), 'utf8')));
});

/** The cars of a tick, as plain numbers. */
const carOf = (c) => [c.x, c.y, c.z, c.heading, c.speed, c.lateral ?? 0, c.yawRate ?? 0];

// (eight cars or fewer race on the small grid; a bigger field on the big one, with the pack's own rules: field.mjs)
for (const [rivals, seed] of [[7, 1], [3, 20261215], [9, 3]]) {
  test(`the core's race tick is the game's: beside runFieldRace, ${rivals + 1} cars are in the same place tick for tick (seed ${seed})`, async () => {
    const context = await city;
    const core = createDriveCore(slice, { context, harness: true });
    // (the game's own course: its route, line, gates, grid and rules)
    const course = buildCourse(context.roads, OPENING_COURSE);
    assert.deepEqual([course.finish, [...course.gates], [...(course.boostSpots ?? [])]], [R.finish, R.gates, R.boostSpots]);
    const want = [];
    const row = runFieldRace({ world: context.world, course, cells: R.cells, ground: core.ground, seed, entries: fieldOf(rivals + 1),
      onTick: ({ car, rivals: list, you }) => want.push({ car: carOf(car), rivals: list.map((it) => carOf(it.d.car)), best: you.best }) });
    assert.equal(row.playerRespawns, 0, 'the test driver was not put back in the reference race (pick another seed if the game changes this)');
    const playerAt = row.order.find((o) => o.key === 'player').at;
    assert.ok(playerAt !== null, 'the test driver finished');
    core.startRace({ rivals, seed });
    assert.equal(core.frame().racePhase, RACE_PHASES.racing, 'the harness starts at Go, as the headless race does');
    let t = 0, contacts = 0, cells = 0;
    for (; t < want.length; t++) {
      const f = core.stepRaceDriver();
      for (const e of core.takeEvents()) { if (e.type === 'rival-hit') contacts++; if (e.type === 'cell') cells++; }
      // (on the tick the player crosses, the opening run is over: its driver lifts a tick before the headless race's does)
      if (f.racePhase !== RACE_PHASES.racing) break;
      assert.deepEqual(carOf(core.car), want[t].car, `tick ${t}: the player's car`);
      assert.deepEqual(core.race.rivals.map((it) => carOf(it.d.car)), want[t].rivals, `tick ${t}: the rivals`);
      assert.equal(core.progress.best, want[t].best, `tick ${t}: the counted metre`);
    }
    // (the headless race runs on until every car is in; the opening run ends when the player crosses)
    assert.ok(t > 100 * 60 && t < want.length, `compared ${t} ticks`);
    assert.ok(Math.abs(core.race.crossedAt('player') - playerAt) < 0.011, `the same time at the line: ${core.race.crossedAt('player')} and ${playerAt}`);
    assert.equal(core.race.place(), 1 + row.order.filter((o) => o.key !== 'player' && o.at !== null && o.at < playerAt).length, 'the same place at the line');
    assert.ok(cells >= 1, 'the test driver took a cell');
    process.stdout.write(`race parity: ${rivals} rivals, seed ${seed}: ${t} ticks equal, the player in at ${playerAt} s, place ${core.race.place()}, ${contacts} contacts, ${cells} cells\n`);
  });
}

/**
 * A representative race: [seconds, method, input]. The count with the gas pressed just before Go (the
 * launch), the controller through the race key map with a drift and a burst, the test driver, a
 * crash off the course and its put-back, the digital keys, then assisted racing to the line.
 */
const before = GO_TICK - TIMING.countIn;
export const RACE = Object.freeze([
  [(before - 8) / 60, 'stepPad', { stickX: 0.3 }],
  [8 / 60, 'stepPad', { rt: 1 }],
  [6, 'stepPad', { rt: 1 }],
  [1.2, 'stepPad', { rt: 1, stickX: -0.35, rb: 1 }],
  [0.5, 'stepPad', { rt: 1, lb: true }],
  [14, 'stepRaceDriver', {}],
  [3, 'stepPad', { rt: 1, stickX: 0.9 }],
  [4, 'stepPad', { rt: 0.4, stickX: 0.5, lt: 0.2 }],
  [3, 'stepDigital', { gas: true, left: true, kickdown: true }],
  [2, 'stepDigital', { reverse: true }],
  // (the rest of the course with the game's cautious new player at the wheel: six turns and the hill; since main 00232d1e
  // the reverse backs into a piece of the public art by Pier 1, and the line comes 2.4 s after 132 s did)
  [140, 'stepAssist', { gas: 1 }],
  [14, 'stepAssist', { gas: 0, brake: 0.5 }],
]);
export function runRace(core, options, record) {
  core.startRace(options);
  let tick = 0;
  for (const [seconds, method, input] of RACE) {
    const n = Math.round(seconds * 60);
    for (let i = 0; i < n; i++) {
      const frame = core[method](input);
      record(frame, core.takeEvents(), tick++);
    }
  }
  return tick;
}

test('a representative race on the slice matches the game\'s whole city tick for tick', async () => {
  // (the whole city with the game's whole parked fleet; the opening race clears its street of them on both. And the game's
  // public art, as main.js makes it: since main 00232d1e the race's reverse off the course backs into a piece by Pier 1)
  const context = { ...(await city), parked: (await gameParked(await full)).fleet, sideCurbs: await gameSideCurbs(await full), southDeck: await gameSouthDeck(await full), publicArt: (await gamePublicArt(await full)).art };
  const options = { rivals: 7, seed: 7 };
  const source = createDriveCore(slice, { context });
  const vision = createDriveCore(json);
  const mine = parkedIds(vision), named = { source: namedParked(source, mine), vision: namedParked(vision, mine) };
  const want = [];
  runRace(source, options, (f, e) => want.push([FRAME_FIELDS.map((k) => f[k]), JSON.stringify(named.source(e)), source.rivalsPacked(1)]));
  const seen = { count: [], go: null, launch: null, finish: null, drift: 0, boost: 0, cell: 0, recover: 0, hit: 0, phases: new Set(), places: new Set(), moved: 0, captions: 0 };
  let last, goTick = null;
  const ticks = runRace(vision, options, (f, e, t) => {
    FRAME_FIELDS.forEach((k, i) => assert.equal(f[k], want[t][0][i], `tick ${t} (${(t / 60).toFixed(2)} s): ${k}`));
    assert.equal(JSON.stringify(named.vision(e)), want[t][1], `tick ${t}: events`);
    assert.deepEqual(vision.rivalsPacked(1), want[t][2], `tick ${t}: the rivals as drawn`);
    seen.phases.add(f.racePhase);
    if (f.racePhase === RACE_PHASES.racing) seen.places.add(f.place);
    if (f.racePhase === RACE_PHASES.countdown) seen.moved = Math.max(seen.moved, Math.abs(f.speed));
    for (const ev of e) {
      if (ev.type === 'count') seen.count.push([ev.n, t]);
      if (ev.type === 'go') { seen.go = t; goTick = t; }
      if (ev.type === 'launch') seen.launch = ev.kind;
      if (ev.type === 'finish') seen.finish = ev;
      if (ev.type === 'drift') seen.drift++;
      if (ev.type === 'boost') seen.boost++;
      if (ev.type === 'cell') seen.cell++;
      if (ev.type === 'recover') seen.recover++;
      if (ev.type === 'hit') seen.hit++;
      if (ev.type === 'caption') seen.captions++;
    }
    last = f;
  });
  assert.equal(ticks, want.length);
  // (what makes it representative: everything the app must show happened)
  assert.deepEqual(seen.count.map((c) => c[0]), [1, 2, 3], 'three chimes: the first as the race starts');
  assert.deepEqual([seen.count[0][1], seen.count[2][1] - seen.count[1][1]], [0, TIMING.honkGap], 'a second between chimes');
  assert.equal(seen.go, GO_TICK - TIMING.countIn - 1, 'Go follows the third chime');
  assert.ok(seen.moved < 0.05, `the count holds the brakes (moved at ${seen.moved} m/s with the gas down)`);
  assert.equal(seen.launch, 'bonus', 'the gas pressed just before Go is a good launch');
  assert.ok(seen.boost >= 1, 'a burst fired');
  assert.ok(seen.cell >= 1, 'a cell taken');
  assert.ok(seen.recover >= 1, 'put back on the course after the crash');
  assert.ok(seen.places.size >= 2, 'the place changed');
  assert.ok(seen.finish, 'crossed the line');
  assert.equal(seen.finish.how, 'line');
  assert.equal(seen.finish.cents, OPENING_REWARD_CENTS, 'the opening run pays for finishing in any place');
  assert.equal(seen.finish.of, 8);
  assert.ok(seen.finish.place >= 1 && seen.finish.place <= 8);
  for (const p of [RACE_PHASES.countdown, RACE_PHASES.racing, RACE_PHASES.banner, RACE_PHASES.result]) assert.ok(seen.phases.has(p), `phase ${p}`);
  assert.equal(last.finished, 1);
  assert.equal(last.rewardCents, OPENING_REWARD_CENTS);
  process.stdout.write(`representative race: ${ticks} ticks, Go at tick ${goTick}, finish ${JSON.stringify(seen.finish)}, drifts ${seen.drift}, bursts ${seen.boost}, cells ${seen.cell}, put back ${seen.recover}, hits ${seen.hit}, captions ${seen.captions}\n`);
});

test('the race the app shows: the grid, the count, the cars on the road, cells that come back, and the result card', async () => {
  const { roads } = await city;
  const core = createDriveCore(json);
  const first = core.startRace({ rivals: 3, seed: 5 });
  const info = core.raceInfo();
  assert.equal(first.racePhase, RACE_PHASES.countdown);
  assert.equal(first.fieldSize, 4);
  assert.equal(first.chimes, 1);
  assert.ok(Math.abs(first.goIn - (GO_TICK - TIMING.countIn) / 60) < 1e-9);
  assert.deepEqual(info.rivals.map((r) => r.id), ['dax', 'priya', 'moss'], 'the first of the game\'s field, in its order');
  // (field.mjs openingSlot: the opening slot of a field that has it, else the last of a smaller one's grid)
  assert.equal(info.playerSlot, Math.min(OPENING_SLOT, first.fieldSize - 1));
  // (race/index.js: `gridSlots(gridCourse, field.length + 1)`, a small field's own grid, so four cars stand on four slots of their own)
  const small = gridSlots(buildCourse(roads, OPENING_COURSE), first.fieldSize), mine = small[info.playerSlot];
  assert.ok(Math.hypot(first.x - mine.x, first.z - mine.z) < 1e-6 && Math.abs(info.grid.heading - mine.heading) < 1e-9, 'the player on the small grid\'s opening slot');
  assert.deepEqual([first.x, first.z], [info.grid.x, info.grid.z]);
  assert.equal(new Set([info.playerSlot, ...info.rivals.map((r) => r.slot)]).size, 4, 'one car to a slot');
  assert.equal(info.cells.length, R.cells.length);
  assert.equal(first.cellsReady, 2 ** R.cells.length - 1, 'every cell stands');
  // (the grid as drawn: each rival on its slot, on the ground)
  const poses = core.rivalsPacked(1), n = POSE_FIELDS.length;
  assert.equal(poses.length, 3 * n);
  info.rivals.forEach((r, i) => {
    const slot = small[r.slot], x = poses[i * n + POSE_FIELDS.indexOf('x')], z = poses[i * n + POSE_FIELDS.indexOf('z')], y = poses[i * n + POSE_FIELDS.indexOf('y')];
    assert.ok(Math.hypot(x - slot.x, z - slot.z) < 0.01, `${r.id} on slot ${r.slot}`);
    assert.ok(Math.abs(y - core.ground(x, z)) < 0.5, `${r.id} on the ground`);
  });
  // R in the count is the grid slot again.
  for (let i = 0; i < 30; i++) core.stepPad({ rt: 1, stickX: 1 });
  core.recover(true);
  assert.deepEqual([core.car.x, core.car.z, core.car.speed], [info.grid.x, info.grid.z, 0]);
  core.takeEvents();
  // The race: the test driver, without NOS so the field stays close.
  let f = core.frame(), offRoad = 0, ticks = 0, taken = null, back = null, maxBoost = 0, racedAt = null, grace = 0;
  const phases = [f.racePhase];
  while (f.racePhase !== RACE_PHASES.over && ticks < 60 * 360) {
    f = core.stepRaceDriver({ boost: false });
    ticks++;
    if (f.racePhase !== phases.at(-1)) phases.push(f.racePhase);
    if (f.racePhase === RACE_PHASES.racing) {
      racedAt ??= ticks;
      assert.ok(f.place >= 1 && f.place <= 4);
      maxBoost = Math.max(maxBoost, f.boost);
      for (const it of core.race.rivals) {
        const near = core.route.nearest(it.d.car.x, it.d.car.z);
        if (near.dist > core.route.street(near.s).width / 2 + 1) offRoad++;
      }
      // (a put-back mid race: behind the counted metre, rolling, and no car contact through its grace)
      if (ticks === racedAt + 20 * 60) {
        const best = core.progress.best;
        core.recover(true);
        assert.ok(core.route.nearest(core.car.x, core.car.z).s <= best && core.car.speed >= RESPAWN.least - 1e-9 && core.car.speed <= 12);
        assert.deepEqual(core.race.obstacles(core.car), []);
      }
      grace += f.raceGrace;
    }
    for (const e of core.takeEvents()) if (e.type === 'cell' && taken === null) taken = { id: e.cell, tick: ticks };
    if (taken && back === null && Math.floor(f.cellsReady / 2 ** taken.id) % 2 === 1 && ticks > taken.tick) back = ticks;
    if (taken && ticks === taken.tick) assert.equal(Math.floor(f.cellsReady / 2 ** taken.id) % 2, 0, 'a taken cell is gone');
  }
  assert.deepEqual(phases, [RACE_PHASES.countdown, RACE_PHASES.racing, RACE_PHASES.banner, RACE_PHASES.result, RACE_PHASES.over]);
  assert.equal(racedAt, GO_TICK - TIMING.countIn - 30, 'Go after the count (30 of its ticks were spent on the grid above)');
  assert.ok(grace >= RESPAWN.graceTicks - 2 && grace <= RESPAWN.graceTicks, `a put-back gives 1.5 s without car contact (${grace} ticks)`);
  assert.ok(taken, 'a cell was taken');
  assert.ok(back !== null && back - taken.tick >= PICKUPS.types.boost.respawn - 1 && back - taken.tick <= PICKUPS.types.boost.respawn + 1, `a boost cell is back 8 s later (${back - taken.tick} ticks)`);
  assert.ok(maxBoost >= BOOST.pip, 'the meter fills');
  // (39 car-ticks on main 9ba7b914; 68 since main 00232d1e, the game's own Moss running wide for a second by the Marina Blvd
  // crosswalk, route metre 4,479, at most 2.5 m past the road's edge: the rivals' ticks are the game's, race tick for tick above)
  assert.ok(offRoad < 90, `the rivals keep to the road (${offRoad} car-ticks off it)`);
  const s = core.race.summary();
  assert.equal(s.how, 'line');
  assert.equal(s.cents, OPENING_REWARD_CENTS);
  assert.ok(s.seconds > 100 && s.seconds < 200, `${s.seconds} s`);
  // A free drive again: no race in the frame.
  core.reset();
  assert.equal(core.frame().racePhase, RACE_PHASES.none);
  assert.equal(core.raceInfo(), null);
  assert.deepEqual(core.rivalsPacked(1), []);
});

test('the race tune drives the car from the grid, and the same race twice is the same race', async () => {
  const go = GO_TICK - TIMING.countIn;
  /** Full gas for 6 s, then the brake pedal to a stop: the speed reached and the metres the stop took. */
  const stop = (core, from) => {
    let f;
    for (let i = 0; i < from + 60 * 6; i++) f = core.stepPad({ rt: 1 });
    const v = f.speed, s0 = f.routeS;
    let ticks = 0;
    while (f.speed > 0.5 && ticks++ < 600) f = core.stepPad({ lt: 1 });
    return { v, metres: f.routeS - s0, trace: [f.x, f.z, f.speed, f.place, ticks] };
  };
  const run = () => {
    const core = createDriveCore(json);
    core.startRace({ rivals: 2, seed: 11 });
    const braked = stop(core, go);
    return { braked, poses: core.rivalsPacked(0.5) };
  };
  const a = run(), b = run();
  assert.deepEqual(a.braked, b.braked);
  assert.deepEqual(a.poses, b.poses);
  // (the race tune is the player's, race/tune.mjs PLAYER_TUNES: its own pull, well short of the street's quick road
  // (QUICK_ROAD, a free drive since the owner's wish of 2026-12-24), and its SHARP brakes, between `brake` and `stop` m/s^2)
  const { PLAYER_TUNES } = await import('../../waterfront/race/tune.mjs');
  const free = stop(createDriveCore(json), 0);
  const perSpeed = (r) => r.metres / (r.v * r.v);
  const words = `race: ${a.braked.metres.toFixed(1)} m from ${a.braked.v.toFixed(1)} m/s; street: ${free.metres.toFixed(1)} m from ${free.v.toFixed(1)} m/s`;
  assert.ok(a.braked.v > 20 && free.v > 20, words);
  assert.ok(a.braked.v < free.v * 0.8, 'the race tune\'s own pull: ' + words);
  const T = PLAYER_TUNES.taxi;
  assert.ok(perSpeed(a.braked) > 0.9 / (2 * T.stop) && perSpeed(a.braked) < 1.1 / (2 * T.brake), 'the race tune\'s brakes: ' + words);
  assert.ok(a.braked.v <= RACE_TUNES.taxi.maxSpeed);
});

test('assisted racing finishes the race: the game\'s cautious new player holds the line, the player sets the pace', () => {
  const core = createDriveCore(json);
  core.startRace({ rivals: 7, seed: 3 });
  let f, ticks = 0, top = 0, recoveries = 0;
  do {
    f = core.stepAssist({ gas: 1 });
    top = Math.max(top, f.speed);
    for (const e of core.takeEvents()) if (e.type === 'recover') recoveries++;
  } while (f.racePhase < RACE_PHASES.banner && ++ticks < 60 * 200);
  const s = core.race.summary();
  assert.equal(s.how, 'line', JSON.stringify(s));
  assert.equal(s.cents, OPENING_REWARD_CENTS);
  assert.ok(top <= 36 + 1.5, `the novice's top speed (${top.toFixed(1)} m/s)`);
  assert.equal(recoveries, 0, 'never off the course');
  // The pace is automatic gas, as the game's touch panel's (race/boost.mjs LAUNCH): held through the
  // count it is no wheelspin and no bonus; set going just as Go sounds it earns the launch bonus; and
  // a real pedal held through the count is still a wheelspin.
  assert.equal(s.launched, null, 'automatic gas never spins the wheels');
  const launchOf = (step) => {
    const c = createDriveCore(json);
    c.startRace({ rivals: 1, seed: 3 });
    const got = [];
    for (let t = 0; t < 60 * 5; t++) { step(c, t); got.push(...c.takeEvents().filter((e) => e.type === 'launch').map((e) => e.kind)); }
    return [got, c.race.summary().launched];
  };
  const go = GO_TICK - TIMING.countIn; // (the tick of Go from a staged start)
  assert.deepEqual(launchOf((c) => c.stepAssist({ gas: 1 })), [[], null]);
  assert.deepEqual(launchOf((c, t) => c.stepAssist({ gas: t >= go - 5 ? 1 : 0 })), [['bonus'], 'bonus']);
  assert.deepEqual(launchOf((c) => c.stepDigital({ gas: true })), [['wheelspin'], 'wheelspin']);
  assert.deepEqual(launchOf((c, t) => c.stepDigital({ gas: t >= go - 5 })), [['bonus'], 'bonus']);
  // (half pace is slower; the brake stops the car)
  const slow = createDriveCore(json);
  slow.startRace({ rivals: 0 });
  let v = 0;
  for (let i = 0; i < 60 * 25; i++) v = Math.max(v, slow.stepAssist({ gas: 0.5 }).speed);
  assert.ok(v > 12 && v <= 19.5, `half pace ${v.toFixed(1)} m/s`);
  for (let i = 0; i < 60 * 6; i++) f = slow.stepAssist({ gas: 0, brake: 1 });
  assert.ok(Math.abs(f.speed) < 0.3, 'the brake stops the car');
  process.stdout.write(`assisted race: place ${s.place} of ${s.of} in ${s.seconds.toFixed(1)} s, top ${top.toFixed(1)} m/s\n`);
});

test('the bundle races in a bare JavaScript context exactly as the core module', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = json;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const modes = vm.runInContext('FogCityDriveCore.MODES', context);
  const info = JSON.parse(bridge.startRace(3, 9));
  assert.deepEqual(info.rivals.map((r) => r.id), ['dax', 'priya', 'moss']);
  const core = createDriveCore(json);
  core.startRace({ rivals: 3, seed: 9 });
  for (let t = 0; t < 60 * 25; t++) {
    const packed = bridge.tick(modes.driver, 1), f = core.stepRaceDriver({ boost: true });
    assert.deepEqual([...packed], FRAME_FIELDS.map((k) => f[k]), `tick ${t}`);
    assert.equal(bridge.events(), JSON.stringify(core.takeEvents()), `tick ${t}: events`);
    if (t % 30 === 0) assert.deepEqual([...bridge.rivals(0.5)], core.rivalsPacked(0.5), `tick ${t}: rivals`);
    if (t % 30 === 0) assert.deepEqual([...bridge.rivalLamps()], core.rivalLampsPacked(), `tick ${t}: the rivals' lamps`);
  }
  assert.ok(core.frame().racePhase === RACE_PHASES.racing && core.frame().routeS > 500);
  // (a free drive again through the bridge)
  assert.equal(bridge.reset()[FRAME_FIELDS.indexOf('racePhase')], RACE_PHASES.none);
});

test('the app shows the game\'s own words: count labels, the place line, standings rows, the banner and the chime', async () => {
  const { ordinal } = await import('../../waterfront/multiplayer/protocol.mjs');
  const { raceClock } = await import('../../waterfront/race/course.mjs');
  const { startChime } = await import('../../waterfront/race/start-chime.mjs');
  const { HUD_WORDS } = await import('../core/race-session.mjs');
  const cues = R.cues;
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = json;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const modes = vm.runInContext('FogCityDriveCore.MODES', context);
  const F = (f, k) => f[FRAME_FIELDS.indexOf(k)];
  // No race, no race words.
  assert.equal(bridge.raceText(), 'null');
  const info = JSON.parse(bridge.startRace(3, 7));
  assert.deepEqual(info.boost, { pip: BOOST.pip, pips: BOOST.pips, max: BOOST.max, rack: BOOST.rack });
  const events = [];
  let f, ticks = 0, mid = null;
  do {
    f = bridge.tick(modes.driver, 1);
    for (const e of JSON.parse(bridge.events())) events.push({ ...e, tick: ticks });
    if (ticks === 60 * 20) mid = { text: JSON.parse(bridge.raceText()), place: F(f, 'place'), clock: F(f, 'raceClock') };
  } while (F(f, 'racePhase') < RACE_PHASES.banner && ++ticks < 60 * 200);
  // The count: the game's labels and pitches, a second apart, then Go.
  const count = events.filter((e) => e.type === 'count');
  assert.deepEqual(count.map((e) => [e.n, e.of, e.label, e.hz]), cues.countdown.map((c, i) => [i + 1, 3, c.label, c.pitchHz]));
  const go = events.find((e) => e.type === 'go');
  assert.deepEqual([go.label, go.hz], [cues.go.label, cues.go.pitchHz]);
  assert.ok(count.every((e, i) => i === 0 || Math.abs(e.tick - count[i - 1].tick - cues.intervalMs * 0.06) <= 1), 'a second between the count\'s notes');
  assert.ok(go.tick > count.at(-1).tick && go.tick - count.at(-1).tick <= cues.goDelayMs * 0.06 + 1);
  // Mid race: the place line, the gaps, the clock and the rows.
  assert.equal(mid.text.place, ordinal(mid.place) + ' of 4');
  assert.match(mid.text.clock, /^\d:\d\d\.\d · (\d+ ft|\d+\.\d mi)$/, 'the way to the line in feet or miles, units.mjs distanceText');
  assert.ok(mid.text.clock.startsWith(raceClock(mid.clock)), `${mid.text.clock} from ${mid.clock}`);
  assert.equal(mid.text.rows.length, 4);
  assert.equal(mid.text.rows.filter((r) => r.player).length, 1);
  const me = mid.text.rows.findIndex((r) => r.player);
  assert.equal(me, mid.place - 1);
  assert.deepEqual([mid.text.rows[me].name, mid.text.rows[me].colour], [HUD_WORDS.you, HUD_WORDS.youColour]);
  assert.equal(mid.text.rows[0].gap, '');
  for (const r of mid.text.rows.slice(1)) assert.match(r.gap, /^\+\d+\.\d$/);
  for (const r of mid.text.rows.filter((r) => !r.player)) {
    const entry = FIELD.find((e) => e.name === r.name);
    assert.ok(entry && entry.paint === r.colour, r.name);
  }
  assert.match(mid.text.gap, me === 0 ? /^Leading · ▼ .+ \d+\.\d\u00a0s$/ : /^▲ .+ \d+\.\d\u00a0s( · ▼ .+ \d+\.\d\u00a0s)?$/);
  // The opening race has little to read (race/index.js pay): the bottles flash for a cell, a burst, a drift..., and only
  // the last stretch is said in words.
  const notes = new Set(events.filter((e) => e.note).map((e) => e.note));
  assert.deepEqual([...notes], [HUD_WORDS.stretch], [...notes].join(', '));
  assert.ok(events.some((e) => e.type === 'cell' && e.flash === 1) && events.some((e) => e.type === 'boost' && e.flash === 1), 'the bottles flash');
  // (a cell gives its kind's units, and a car far behind more: the game's comeback, race/index.js catchUpUnits; a gold one never more)
  for (const e of events.filter((e) => e.type === 'cell'))
    assert.ok(Number.isInteger(e.cell) && e.cell >= 0 && e.cell < R.cells.length && (e.kind === 'gold' ? e.units === R.cell.types[e.kind].units : e.units >= R.cell.types[e.kind].units));
  for (const e of events.filter((e) => e.type === 'caption')) assert.ok(Math.abs(e.seconds - (2.6 + e.text.length * 0.045)) < 1e-9 && typeof e.who === 'string');
  // The line: the banner, the title and the time, worded as the game's result.
  const finish = events.find((e) => e.type === 'finish');
  assert.ok(finish, 'the race was finished');
  assert.equal(finish.title, ordinal(finish.place) + ' of 4');
  assert.equal(finish.clock, raceClock(finish.seconds));
  assert.equal(finish.banner, 'You earned $1,000');
  assert.equal(finish.cents, OPENING_REWARD_CENTS);
  assert.equal(finish.first, finish.place === 1 ? 'You' : JSON.parse(bridge.raceText()).rows[0].name);
  const after = JSON.parse(bridge.raceText());
  assert.ok(after.rows.find((r) => r.player).done, 'the player\'s row is marked finished');
  // The chime: the game's own samples for each note of the count and for Go.
  for (const rate of [44100, 48000]) for (let n = 0; n <= 3; n++) {
    const got = bridge.chime(n, rate), want = startChime(n > 0 ? cues.countdown[n - 1].cue : cues.go.cue, rate);
    assert.equal(got.length, want.length);
    assert.ok(got.length > rate * 0.1 && got.length < rate * 1.5, `${got.length} samples`);
    assert.deepEqual([...got], Array.from(want));
    assert.ok(got.every((v) => Number.isFinite(v) && Math.abs(v) <= 1));
  }
  assert.ok(bridge.chime(0, 48000).length > bridge.chime(1, 48000).length, 'Go rings longer than a count note');
});

test('a paused race resumes as the game does: 3, 2, 1 in 1.5 s after Go, and the three-chime count again before it', async () => {
  const { COUNT_IN, PAUSABLE } = await import('../../waterfront/race/pause.mjs');
  const { HUD_WORDS } = await import('../core/race-session.mjs');
  const frameDt = 1 / 90;
  // A free drive is never held by the race's pause.
  const free = createDriveCore(json);
  assert.deepEqual(free.racePause(true, frameDt), { paused: false, digit: null });
  const core = createDriveCore(json);
  core.startRace({ rivals: 3, seed: 7 });
  const tick = () => core.stepDigital({ gas: true });
  const events = [];
  const drain = () => { const got = core.takeEvents(); events.push(...got); return got; };
  // In the count (the first chime has sounded; the second comes 60 ticks on): stop for a while.
  for (let i = 0; i < 90; i++) tick();
  drain();
  assert.deepEqual(events.filter((e) => e.type === 'count').map((e) => e.n), [1, 2]);
  assert.ok(core.race.summary().launched === 'wheelspin' || core.frame().goIn < 2, 'the throttle was held through the count');
  const held = core.frame();
  for (let i = 0; i < 200; i++) assert.deepEqual(core.racePause(true, frameDt), { paused: true, digit: null });
  assert.deepEqual(core.frame(), held, 'nothing moves while the menu is open');
  assert.equal(core.raceText().ready, null);
  // The menu closes: no count-in, the three-chime count starts again, and so does the launch.
  assert.deepEqual(core.racePause(false, frameDt), { paused: false, digit: null });
  const again = drain();
  assert.deepEqual(again.map((e) => e.type), ['count-restart']);
  assert.equal(core.frame().goIn, GO_TICK / 60);
  assert.equal(core.frame().chimes, 0);
  assert.equal(core.race.summary().launched, null);
  assert.ok(core.race.held(), 'the brakes are held again');
  events.length = 0;
  let ticks = 0;
  while (core.frame().racePhase === RACE_PHASES.countdown && ticks < 600) {
    assert.deepEqual(core.racePause(false, frameDt), { paused: false, digit: null });
    core.stepDigital({});
    for (const e of drain()) e.tick = ticks;
    ticks++;
  }
  assert.equal(ticks, GO_TICK, 'the whole count again');
  assert.deepEqual(events.filter((e) => e.type === 'count').map((e) => [e.n, e.tick]), [0, 1, 2].map((n) => [n + 1, TIMING.countIn + n * TIMING.honkGap - 1]));
  assert.equal(events.filter((e) => e.type === 'go').length, 1);
  assert.equal(Math.abs(core.car.speed) < 0.2, true, 'held on the grid until Go');
  // After Go: five seconds of racing, then a stop.
  for (let i = 0; i < 300; i++) tick();
  drain();
  const racing = core.frame(), rivals = core.rivalsPacked(1);
  assert.equal(racing.racePhase, RACE_PHASES.racing);
  assert.ok(racing.speed > 10);
  for (let i = 0; i < 50; i++) assert.deepEqual(core.racePause(true, frameDt), { paused: true, digit: null });
  // The menu closes: 3, 2, 1 for half a second each on drawn-frame time, the sim held, "Get ready".
  const digits = [];
  let frames = 0;
  for (;;) {
    const r = core.racePause(false, frameDt);
    if (!r.paused) break;
    digits.push(r.digit);
    assert.equal(core.raceText().ready, r.digit ? HUD_WORDS.ready : null);
    frames++;
    assert.ok(frames < 1000);
  }
  assert.equal(frames, Math.round(COUNT_IN / frameDt));
  assert.deepEqual([...new Set(digits.slice(0, -1))], ['3', '2', '1']);
  assert.equal(digits.at(-1), null, 'the last held frame ends the count-in');
  for (const d of ['3', '2', '1']) assert.ok(Math.abs(digits.filter((x) => x === d).length - 45) <= 1, `${d} for half a second`);
  assert.deepEqual(core.frame(), racing, 'the race clock and every car stood still');
  assert.deepEqual(core.rivalsPacked(1), rivals);
  assert.deepEqual(drain(), [], 'a count-in makes no race events');
  // A slow frame cannot skip the hold (the count-in runs on the frames drawn, as the game's).
  assert.deepEqual(core.racePause(true, frameDt), { paused: true, digit: null });
  assert.deepEqual(core.racePause(false, 0.5), { paused: true, digit: '2' });
  assert.deepEqual(core.racePause(false, 2), { paused: true, digit: null });
  assert.deepEqual(core.racePause(false, frameDt), { paused: false, digit: null });
  tick();
  assert.equal(core.frame().raceClock, racing.raceClock + 1 / 60);
  // The bridge says it in one number: -1 held, the digit, 0 run.
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = json;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const modes = vm.runInContext('FogCityDriveCore.MODES', context);
  assert.equal(bridge.racePause(1, frameDt), 0, 'no race, no hold');
  bridge.startRace(3, 7);
  while (bridge.tick(modes.digital, 0)[FRAME_FIELDS.indexOf('racePhase')] !== RACE_PHASES.racing);
  assert.equal(bridge.racePause(0, frameDt), 0);
  assert.equal(bridge.racePause(1, frameDt), -1);
  const seen = [];
  for (let v = bridge.racePause(0, frameDt); v !== 0; v = bridge.racePause(0, frameDt)) seen.push(v);
  assert.equal(seen.length, 135);
  assert.deepEqual([...new Set(seen)], [3, 2, 1, -1]);
  assert.equal(JSON.parse(bridge.raceText()).ready, null);
  // The game pauses a race from the grid to the line, and only there.
  assert.deepEqual([...PAUSABLE], ['grid', 'countdown', 'racing']);
  let f;
  do f = bridge.tick(modes.driver, 1); while (f[FRAME_FIELDS.indexOf('racePhase')] < RACE_PHASES.banner);
  assert.equal(bridge.racePause(1, frameDt), 0, 'past the line the race itself holds nothing (the app\'s own pause still stops the frame loop)');
});

test('the first race shows the game\'s NOS hint, and firing a burst ends it for good', async () => {
  const { NOS_HINT, hintText, firstCellMetre } = await import('../../waterfront/race/nos-hint.mjs');
  const first = firstCellMetre(R.cells);
  assert.ok(first > R.start + 50 && first < R.finish, `the first bottles stand at ${first} m`);
  const run = (kept, { boost, until }) => {
    const core = createDriveCore(json);
    core.startRace({ rivals: 3, seed: 7, kept });
    const log = [];
    let t = 0, f;
    do {
      f = core.stepRaceDriver({ boost });
      // (the hint's own record: the line's pay is kept too, in the wallet; its own test is below)
      for (const e of core.takeEvents()) if (e.type === 'hint' || (e.type === 'store' && e.key === NOS_HINT.key) || e.type === 'cell' || e.type === 'boost') log.push({ ...e, tick: t, at: core.race.progress.best, shown: core.raceText().hint });
      t++;
    } while (!until(f, log, core) && t < 60 * 120);
    const all = core.race.kept();
    return { core, log, kept: Object.fromEntries(Object.entries(all).filter(([k]) => k === NOS_HINT.key)), all };
  };
  // The first race on this device, keeping the NOS: "Grab the NOS" on the way to the first row.
  const a = run({}, { boost: false, until: (f) => f.racePhase >= RACE_PHASES.banner });
  const hints = a.log.filter((e) => e.type === 'hint');
  assert.deepEqual(hints.map((e) => e.kind).slice(0, 2), ['grab', null]);
  const grab = hints[0];
  assert.ok(grab.at >= first - NOS_HINT.ahead && grab.at < first - NOS_HINT.ahead + 2, `shown ${(first - grab.at).toFixed(1)} m before the row`);
  assert.deepEqual(grab.shown, { keys: 'Grab the NOS · Shift to use it', touch: 'Grab the NOS · tap Boost', pad: 'Grab the NOS · A to use it' }, 'A fires the NOS on a pad today (pad-buttons.mjs)');
  assert.deepEqual(grab.shown, { keys: hintText('grab', 'keys'), touch: hintText('grab', 'touch'), pad: hintText('grab', 'pad') });
  const stores = a.log.filter((e) => e.type === 'store');
  assert.deepEqual(stores.map((e) => [e.key, e.text, e.tick]), [[NOS_HINT.key, JSON.stringify({ approached: true, used: false }), grab.tick]]);
  // It goes after five seconds or at the first bottle, whichever is first; the bottle brings "NOS ready" 1.2 s later.
  const cell = a.log.find((e) => e.type === 'cell');
  assert.ok(cell, 'the driver took a bottle');
  // (the hint's clock adds a tick's seconds each tick, so a time can land one tick late)
  const within = (got, want, what) => assert.ok(got - want >= 0 && got - want <= 1, `${what}: tick ${got}, expected ${want}`);
  within(hints[1].tick, Math.min(cell.tick, grab.tick + NOS_HINT.show * 60), 'the approach hint goes');
  assert.equal(hints[1].shown, null);
  const ready = hints[2];
  assert.equal(ready.kind, 'ready');
  within(ready.tick, cell.tick + NOS_HINT.afterPickup * 60, 'NOS ready shows');
  assert.deepEqual(ready.shown, { keys: 'NOS ready · Shift to use it', touch: 'NOS ready · tap Boost', pad: 'NOS ready · A to use it' });
  assert.equal(hints[3].kind, null);
  within(hints[3].tick, ready.tick + NOS_HINT.afterShow * 60, 'NOS ready goes');
  assert.equal(hints.length, 4, 'once in a race');
  assert.deepEqual(a.kept, { [NOS_HINT.key]: JSON.stringify({ approached: true, used: false }) });
  assert.deepEqual(a.core.race.hint().saved, { approached: true, used: false });
  // The next race remembers: no "Grab the NOS"; "NOS ready" once more, and a burst ends it at once and for good.
  const b = run(a.kept, { boost: true, until: (f) => f.racePhase >= RACE_PHASES.banner });
  const second = b.log.filter((e) => e.type === 'hint');
  assert.ok(second.every((e) => e.kind !== 'grab'), 'the approach hint is shown in the first race only');
  const fired = b.log.find((e) => e.type === 'boost');
  assert.ok(fired, 'the driver fired a burst');
  const used = b.log.filter((e) => e.type === 'store');
  assert.deepEqual(used.map((e) => [e.key, e.text]), [[NOS_HINT.key, JSON.stringify({ approached: true, used: true })]]);
  assert.ok(used[0].tick - fired.tick >= 0 && used[0].tick - fired.tick <= 1, 'remembered as the burst fires');
  assert.ok(second.every((e) => e.tick <= used[0].tick), 'nothing after the burst');
  if (second.length) assert.equal(second.at(-1).kind, null);
  // And a third race says nothing.
  const c = run(b.kept, { boost: false, until: (f) => f.racePhase >= RACE_PHASES.banner });
  assert.deepEqual(c.log.filter((e) => e.type === 'hint' || e.type === 'store'), []);
  assert.equal(c.core.raceText().hint, null);
  // A record that cannot be read is no record (the game's readHint), through the bridge's JSON too.
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = json;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const modes = vm.runInContext('FogCityDriveCore.MODES', context);
  for (const [kept, want] of [['not json', true], ['', true], [JSON.stringify({ [NOS_HINT.key]: '{broken' }), true], [JSON.stringify(b.kept), false]]) {
    bridge.startRace(3, 7, kept);
    const seen = [];
    for (let t = 0; t < 60 * 25; t++) { bridge.tick(modes.driver, 0); seen.push(...JSON.parse(bridge.events()).filter((e) => e.type === 'hint')); }
    assert.equal(seen.some((e) => e.kind === 'grab'), want, JSON.stringify(kept));
  }
  // The game's headless race (the harness) has no hint.
  const bare = createDriveCore(json, { harness: true });
  bare.startRace({ rivals: 3, seed: 7 });
  const quiet = [];
  for (let t = 0; t < 60 * 25; t++) { bare.stepRaceDriver({ boost: false }); quiet.push(...bare.takeEvents().filter((e) => e.type === 'hint' || e.type === 'store')); }
  assert.deepEqual(quiet, []);
});

test('the slice\'s floating arrows are the game\'s own waypoints on the opening course: its gates over the road, its chevron boards at every turn', async () => {
  const { world, roads } = await full;
  const { createWaypoints } = await import('../../waterfront/race/waypoints-view.js');
  const { WAYPOINTS } = await import('../../waterfront/race/waypoints.mjs');
  const course = buildCourse(roads, OPENING_COURSE);
  const ground = (x, z) => meshGroundHeight(world, x, z);
  // (the game's own view code, as race/index.js kitOf builds it for the course; no page here, so nothing is drawn)
  const way = createWaypoints({ scene: { add() {} }, route: course.route, world, ground, from: course.start, to: course.finish });
  const A = R.arrows;
  // Every gate of the course, each where the game hangs it.
  assert.deepEqual(A.gates, way.gates.map((g) => ({ s: g.s, x: g.x, z: g.z, ground: ground(g.x, g.z), heading: g.heading })));
  assert.ok(A.gates.length >= 20, `${A.gates.length} gates`);
  // Every turn, each with every board of its row.
  // (each marked `told` where the game's turn warning calls it: waypoints-view.js, a real turn or a sharp bend)
  const { isRealTurn } = await import('../../waterfront/turn-ahead.mjs');
  assert.deepEqual(A.corners, way.corners.map((c) => ({ s: c.s, angle: c.angle, side: c.side, sharp: c.sharp, told: Boolean(c.sharp || isRealTurn(course.route, c)) })));
  assert.deepEqual(A.boards, way.boards.map((b) => ({ corner: b.corner, s: b.s, x: b.x, z: b.z, ground: b.ground, y: b.y, heading: b.heading, side: b.side })));
  // (the bend into Beach St at Pier 39, left into Mason St, right into Bay St, right into Laguna St,
  // left into Marina Boulevard and its bend to the right before the line)
  assert.deepEqual(A.corners.map((c) => [c.side, c.sharp]), [[-1, false], [-1, true], [1, true], [1, true], [-1, true], [1, true]]);
  for (const i of A.corners.keys()) assert.ok(A.boards.filter((b) => b.corner === i).length >= 3, `turn ${i} has its row of boards`);
  assert.deepEqual([A.board, A.gate, A.near], [{ ...WAYPOINTS.board }, { ...WAYPOINTS.gate }, [...WAYPOINTS.near]]);

  // What the app is told (raceInfo): the centre of each quad, on the slice's own ground and route.
  const core = createDriveCore(json);
  core.startRace({ rivals: 3, seed: 5 });
  const info = core.raceInfo().arrows;
  assert.deepEqual(info.gate, { w: WAYPOINTS.gate.w, h: WAYPOINTS.gate.h });
  assert.deepEqual(info.board, { w: WAYPOINTS.board.w, h: WAYPOINTS.board.h });
  assert.deepEqual(info.near, [...WAYPOINTS.near]);
  assert.equal(info.gates.length, A.gates.length);
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  info.gates.forEach((g, i) => {
    const near = core.route.nearest(g.x, g.z), here = core.ground(g.x, g.z);
    assert.ok(near.dist < 0.01 && Math.abs(near.s - g.s) < 0.01, `gate ${i} hangs over the course at metre ${g.s}`);
    assert.equal(g.y, here + WAYPOINTS.gate.y, `gate ${i}: the slice's ground is the city's`);
    // (lower edge 6.4 m up: nothing under it, and the tallest thing on the road passes below)
    assert.ok(g.y - info.gate.h / 2 - here > 6, `gate ${i} floats`);
    assert.ok(Math.abs(wrap(g.heading - core.route.at(g.s).heading)) < 1e-9, `gate ${i} lies across the road`);
    assert.ok(info.gate.w <= core.route.street(g.s).width + 2, `gate ${i} is no wider than its street`);
    // (waypoints.mjs courseGates: every 200 m, and one that would hang within 45 m of a turn hangs 45 m past it)
    if (i) assert.ok(g.s - info.gates[i - 1].s >= WAYPOINTS.gateEvery - 1e-9 && g.s - info.gates[i - 1].s <= WAYPOINTS.gateEvery + 2 * WAYPOINTS.gateClear, `gate ${i} hangs ${(g.s - info.gates[i - 1].s).toFixed(0)} m after the one before`);
    assert.ok(A.corners.every((c) => Math.abs(c.s - g.s) >= WAYPOINTS.gateClear - 1e-9), `gate ${i} hangs clear of every turn`);
  });
  assert.equal(info.boards.length, A.boards.length);
  info.boards.forEach((b, i) => {
    const corner = A.corners[A.boards[i].corner], here = core.ground(b.x, b.z), near = core.route.nearest(b.x, b.z);
    assert.equal(b.side, corner.side, `board ${i} points the way the course turns`);
    assert.equal(b.y, here + A.boards[i].y);
    // (owner, 2026-12-03: floating, no posts: the lower edge clears a van's roof)
    assert.ok(b.y - info.board.h / 2 - here >= 2.8 - 1e-9, `board ${i} floats ${(b.y - info.board.h / 2 - here).toFixed(2)} m up`);
    // (the game stands a board at the outside of its turn, where it is seen from the approach: at the road's
    // edge or beyond it. One on Marina Boulevard reaches half a metre in over the kerb line, floating.)
    assert.ok(near.dist > core.route.street(near.s).width / 2 - 1, `board ${i} stands at the road's edge or beyond (${near.dist.toFixed(2)} m from the middle)`);
    assert.equal(-corner.side * Math.sign(near.d), 1, `board ${i} stands at the outside of the turn`);
    assert.ok(!circleBlocked(core.world, b.x, b.z, 0.6), `board ${i} is not in a building`);
    // (its face looks back down the course at the car coming: within a quarter turn of the approach reversed)
    assert.ok(Math.abs(wrap(b.heading - (core.route.at(corner.s - 30).heading + Math.PI))) < Math.PI / 4, `board ${i} faces the approach`);
  });
});

test('the next gate is bright and the passed ones go; the turn line and the way back read as the game\'s HUD', async () => {
  const { roads } = await full;
  const { WAYPOINTS, courseCorners, turnWarning, backToCourse } = await import('../../waterfront/race/waypoints.mjs');
  const { HUD_WORDS } = await import('../core/race-session.mjs');
  const course = buildCourse(roads, OPENING_COURSE);
  // (the course's turns, as the game finds them, and the ones its warning calls: real turns and bends sharp enough to
  // brake for, not each jog of a street's line: waypoints-view.js `told`, turn-ahead.mjs isRealTurn)
  const { isRealTurn } = await import('../../waterfront/turn-ahead.mjs');
  const corners = courseCorners(course.route, course.start, course.finish).filter((c) => c.sharp || isRealTurn(course.route, c));
  const core = createDriveCore(json);
  // A free drive: no arrows.
  assert.deepEqual([core.frame().nextArrow, core.frame().arrowsOn], [-1, 0]);
  let f = core.startRace({ rivals: 3, seed: 5 });
  const gates = core.raceInfo().arrows.gates;
  assert.deepEqual([f.racePhase, f.nextArrow, f.arrowsOn], [RACE_PHASES.countdown, 0, 1], 'the arrows show from the count, the first gate bright');
  assert.equal(core.raceText().turn, null, 'no turn within the warning\'s reach of the grid');
  const nexts = [0], called = [];
  let previous = null, ticks = 0;
  while (f.racePhase <= RACE_PHASES.racing && ticks < 60 * 300) {
    f = core.stepRaceDriver();
    ticks++;
    const shown = f.racePhase === RACE_PHASES.countdown || f.racePhase === RACE_PHASES.racing;
    assert.equal(f.arrowsOn, shown ? 1 : 0, `tick ${ticks}`);
    assert.equal(f.nextArrow, shown ? gates.findIndex((g) => g.s > f.best) : -1, `tick ${ticks}: the first gate past metre ${f.best}`);
    if (f.nextArrow !== nexts.at(-1)) nexts.push(f.nextArrow);
    if (!shown) break;
    // The turn line: the game's turnWarning for the counted metre and the car's pace, worded as
    // waypoints-view.js words it, its arrow leaning no further than the game's.
    const pace = Math.hypot(f.speed, f.lateral);
    const w = turnWarning(corners, f.best, f.speed < 0 ? -pace : pace, WAYPOINTS, previous);
    previous = w;
    const text = core.raceText();
    if (!w) assert.equal(text.turn, null, `tick ${ticks}: no turn line at metre ${f.best}`);
    else {
      assert.deepEqual(text.turn, { text: w.brake ? 'Brake · ' + w.distance : w.text, brake: w.brake, angle: Math.max(-1.6, Math.min(1.6, w.angle)) }, `tick ${ticks}`);
      // (what is called for each turn in order: its lines as they change, and the brake calls)
      if (called.at(-1)?.corner !== w.corner) called.push({ corner: w.corner, lines: [], braked: 0 });
      const call = called.at(-1);
      if (text.turn.text !== call.lines.at(-1)) call.lines.push(text.turn.text);
      call.braked += w.brake ? 1 : 0;
    }
    assert.equal(text.back, null, 'the test driver keeps to the course');
  }
  // Every gate was the bright one in turn, then none before the line.
  assert.deepEqual(nexts, [...gates.keys(), -1]);
  assert.equal(f.racePhase, RACE_PHASES.banner, 'the race was finished');
  assert.deepEqual([f.nextArrow, f.arrowsOn], [-1, 0], 'the arrows go at the line');
  assert.deepEqual([core.raceText().turn, core.raceText().back], [null, null]);
  // Every turn the game calls is called, in order, and only those (the slice marks them `told`).
  assert.deepEqual(called.map((c) => c.corner), corners);
  assert.equal(called.length, R.arrows.corners.filter((c) => c.told).length);
  assert.ok(R.arrows.corners.every((c) => typeof c.told === 'boolean'));
  // Each counted down in feet (units.mjs distanceText), its side to the last; a sharp turn the test driver comes at fast
  // gets the game's brake call on the way in, a bend does not.
  for (const c of called) {
    const word = c.corner.side > 0 ? 'Right' : 'Left', said = c.corner.sharp && Math.abs(c.corner.angle) > 2 ? 'Hard ' + word.toLowerCase() : word;
    assert.ok(c.lines.length >= 5, c.lines.join(' | '));
    // (the last call is the turn, or for a sharp one the brake, in the last 20 ft: today's faster test driver can be past
    // a corner's 10 ft mark within a tick of its 20 ft one; the call itself is the game's own on every tick, above)
    const last = (c.corner.sharp ? new RegExp(`^(?:${said}|Brake) · (\\d+) ft$`) : new RegExp(`^${said} · (\\d+) ft$`)).exec(c.lines.at(-1));
    assert.ok(last && Number(last[1]) <= 20, `the last call for the turn at metre ${Math.round(c.corner.s)}: ${c.lines.at(-1)}`);
    for (const l of c.lines) assert.match(l, new RegExp(`^(${said}|Brake) · (\\d+ ft|\\d\\.\\d mi)$`));
    if (c.corner.sharp) assert.ok(c.braked > 0 && c.lines.some((l) => l.startsWith('Brake · ')), `the ${word.toLowerCase()} at metre ${Math.round(c.corner.s)} is called with the brake`);
    else assert.equal(c.braked, 0, 'a bend is not a sharp turn: no brake call');
  }
  process.stdout.write(`arrows: gates ${nexts.join(' ')}; the turn lines ${called.map((c) => c.lines[0] + ' to ' + c.lines.at(-1)).join('; ')}\n`);

  // Off the course: the way back, as the game's backToCourse gives it for the car and the counted metre.
  core.startRace({ rivals: 3, seed: 5 });
  for (let i = 0; i < GO_TICK - TIMING.countIn + 60 * 8; i++) f = core.stepRaceDriver();
  const on = core.route.at(f.best);
  // (stood 20 m off the road to the right of the course, pointing along it)
  const off = core.route.at(f.best, 20);
  core.placeCar({ x: off.x, z: off.z, heading: on.heading, y: core.ground(off.x, off.z), speed: 0 });
  const back = core.raceText().back;
  const want = backToCourse(course.route, { x: off.x, z: off.z, heading: on.heading }, f.best);
  assert.ok(want && want.dist > WAYPOINTS.offDist, `the car stands ${want?.dist} m off the course`);
  assert.equal(back.text, 'Back to the course · ' + distanceText(want.dist), 'worded as waypoints-view.js: units.mjs distanceText');
  assert.equal(back.text, HUD_WORDS.back(want.dist));
  assert.ok(Math.abs(back.bearing - want.bearing) < 1e-9);
  assert.ok(back.bearing < -0.3 && back.bearing > -Math.PI / 2, `the course is ahead and to the left (${back.bearing.toFixed(2)} rad)`);
  // (10 m off it is still on the course)
  const edge = core.route.at(f.best, 10);
  core.placeCar({ x: edge.x, z: edge.z, heading: on.heading, y: core.ground(edge.x, edge.z), speed: 0 });
  assert.equal(core.raceText().back, null);
});

test('the line pays into the taxi\'s wallet as the game books it: the opening race\'s $1,000 once, then the purse by place, each its own booking, which a shift then takes up', () => {
  const WALLET = 'fog-city-waterfront.wallet.v2';
  const race = (kept, rivals) => {
    // (the drive made with what the device kept, as the app makes it, so that the career goes on from its record)
    const core = createDriveCore(json, { kept });
    core.startRace({ rivals, seed: 7, kept });
    const stores = [];
    let f, t = 0, finish = null;
    do {
      f = core.stepAssist({ gas: 1 });
      for (const e of core.takeEvents()) {
        if (e.type === 'finish') finish = { ...e, tick: t };
        if (e.type === 'store' && (e.key === RACES_KEY || e.key === WALLET)) stores.push({ ...e, tick: t });
      }
      t++;
    } while (f.racePhase < RACE_PHASES.banner && t < 60 * 200);
    return { finish, stores, kept: core.race.kept(), paid: core.careerInfo().paid };
  };
  // (and the cash of the ranks a race's XP brings, the career's, into the same wallet in the same tick as the line's, each its
  // own booking: career/index.js settle, `meter.adjust('rank:' + n, rewardCents(n))`)
  const rankLines = (to) => Object.fromEntries(Array.from({ length: Math.max(0, to - 1) }, (_, i) => ['rank:' + (i + 2), rankCents(i + 2)]));
  const cash = (lines) => Object.values(lines).reduce((sum, cents) => sum + cents, 0);
  // (race/index.js 'finish': settle.mjs, then `meter.adjust(award.id, award.cents)`; the opening run pays at the line, in any place)
  const a = race({}, 1);
  assert.equal(a.finish.how, 'line');
  assert.equal(a.finish.cents, OPENING_REWARD_CENTS);
  assert.ok(a.paid >= 2, 'the race brings a new rank');
  const ranksA = rankLines(a.paid);
  assert.deepEqual(a.stores.map((e) => [e.key, e.tick]), [[RACES_KEY, a.finish.tick], [WALLET, a.finish.tick], ...Object.keys(ranksA).map(() => [WALLET, a.finish.tick])], 'kept as the line is crossed');
  assert.equal(a.kept[RACES_KEY], '1');
  assert.deepEqual(JSON.parse(a.kept[WALLET]), { cents: OPENING_REWARD_CENTS + cash(ranksA), rides: 0, recent: { 'race:vision-1:1:finish': OPENING_REWARD_CENTS, ...ranksA } });
  // (opening-prize.mjs: the $1,000 is paid once per player, kept on the device)
  assert.deepEqual(JSON.parse(a.kept[OPENING_PRIZE_KEY]), { paid: true });
  // the next opening run on the device pays the purse by place (settle.mjs), a booking of its own (the game's page session:
  // here the device's count)
  const b = race(a.kept, 3);
  assert.equal(b.kept[RACES_KEY], '2');
  assert.equal(b.finish.rewardCents, 0, 'no second $1,000');
  const purse = purseFor(b.finish.place), ranksB = rankLines(b.paid);
  assert.ok(b.paid >= a.paid, 'the career goes on from the first race\'s record');
  assert.deepEqual(JSON.parse(b.kept[WALLET]), { cents: OPENING_REWARD_CENTS + purse + cash(ranksB), rides: 0, recent: { 'race:vision-1:1:finish': OPENING_REWARD_CENTS, ...(purse ? { 'race:vision-2:1:purse': purse } : {}), ...ranksB } });
  // and a taxi shift takes up the wallet the races filled, as the game's taximeter reads its one balance
  const shift = createDriveCore(json, { traffic: true, kept: b.kept });
  shift.startShift({ kept: b.kept });
  assert.deepEqual(shift.shiftInfo().wallet, { cents: OPENING_REWARD_CENTS + purse + cash(ranksB), rides: 0 });
  // (a wallet that cannot be read is left as it is, as taximeter.mjs restore() leaves it: the game
  // stops keeping its balance rather than write over a record it cannot read)
  const c = race({ [WALLET]: '{broken', [RACES_KEY]: 'x' }, 0);
  assert.equal(c.kept[RACES_KEY], '1');
  assert.equal(c.kept[WALLET], '{broken');
  assert.deepEqual(c.stores.map((e) => e.key), [RACES_KEY]);
});

test('the race\'s cars light their stop and reversing lamps as the game\'s cab lighting does: on the grid, as each brakes or stands, through the filament', () => {
  // race/index.js hands each rival's view `braking = state.phase !== 'racing' || lastBrake > .1` every
  // drawn frame; the cab's lighting (taxi-lighting/index.js update) runs cabTargets of the car's speed
  // and that brake through the filament, an LED stop bank following its target at once. The core
  // keeps each lamp's level a tick at a time from the race's own state after the tick.
  const core = createDriveCore(json);
  core.startRace({ rivals: 7, seed: 3 });
  const ids = core.race.info().rivals.map((r) => r.id), width = RIVAL_LAMP_FIELDS.length;
  assert.deepEqual(RIVAL_LAMP_FIELDS, ['stopNow', 'stop', 'reverse']);
  assert.deepEqual(core.rivalLampsPacked(), Array(ids.length * width).fill(0), 'dark before the first tick, as a cab is made');
  let level = ids.map(() => ({ tail: cabTargets({ weather: DRIVE_WEATHER }).tail, brake: 0, reverse: 0 }));
  const lit = ids.map(() => ({ grid: 0, racing: 0, dark: 0, backing: 0 }));
  let f, t = 0;
  do {
    f = core.stepAssist({ gas: 1 });
    const l = core.rivalLampsPacked(), phase = core.race.state.phase;
    core.race.rivals.forEach((it, i) => {
      const target = cabTargets({ speed: it.d.car.speed, brake: phase !== 'racing' || (it.d.lastBrake ?? 0) > RIVAL_LAMPS.lastBrake, weather: DRIVE_WEATHER });
      level[i] = { tail: filament(level[i].tail, target.tail, DT), brake: filament(level[i].brake, target.brake, DT), reverse: filament(level[i].reverse, target.reverse, DT) };
      assert.deepEqual(l.slice(i * width, (i + 1) * width), [target.brake, level[i].brake, level[i].reverse], `${ids[i]} at tick ${t} (${phase})`);
      if (target.brake && phase === 'racing') lit[i].racing++;
      else if (target.brake) lit[i].grid++;
      else lit[i].dark++;
      if (target.reverse) lit[i].backing++;
    });
    t++;
  } while (f.racePhase < RACE_PHASES.banner && t < 60 * 200);
  // (every car lit on the grid and through the count; under way each brakes now and then and is dark the rest)
  for (const [i, n] of lit.entries()) {
    assert.ok(n.grid >= GO_TICK - TIMING.countIn - 1, `${ids[i]}: lit while it waits (${JSON.stringify(n)})`);
    assert.ok(n.racing > 30 && n.dark > 60 * 30, `${ids[i]}: lit as it brakes, dark under way (${JSON.stringify(n)})`);
  }
  process.stdout.write(`rivals' lamps over ${t} ticks: ${ids.map((id, i) => `${id} ${lit[i].racing} braking, ${lit[i].backing} backing`).join('; ')}\n`);
});
