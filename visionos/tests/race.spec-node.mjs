// The opening race in the visionOS drive against its source, the web game's race:
//  - the slice's race is the game's opening course, grid, field and NOS cells, cut at the slice's line;
//  - the drive core's race tick is the game's: beside the game's own headless race
//    (waterfront/race/field-race.mjs runFieldRace) every car is in the same place tick for tick;
//  - a representative race on the slice (the count, a launch, the race key map, a drift, a crash and
//    a put-back, assisted racing, the line) matches the same race on the game's whole city;
//  - what the app must show happens: three chimes and Go, the brakes held, places, cells, the result.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { loadWorld, waterfrontCurbs } from '../../waterfront/world.mjs';
import { circleBlocked } from '../../src/sim/world.ts';
import { buildCourse, courseCells } from '../../waterfront/race/courses.mjs';
import { layoutPickups, crosswalksNear, PICKUPS } from '../../waterfront/race/pickups.mjs';
import { gridSlots, FIELD, OPENING_SLOT } from '../../waterfront/race/field.mjs';
import { runFieldRace } from '../../waterfront/race/field-race.mjs';
import { GO_TICK, TIMING, OPENING_REWARD_CENTS } from '../../waterfront/race/state.mjs';
import { RACE_TUNES } from '../../waterfront/race/tune.mjs';
import { BOOST } from '../../waterfront/race/boost.mjs';
import { RESPAWN } from '../../waterfront/race/course.mjs';
import { OPENING_COURSE } from '../../waterfront/sticky/opening-course.mjs';
import { createDriveCore, FRAME_FIELDS, POSE_FIELDS } from '../core/drive-core.mjs';
import { RACE_PHASES } from '../core/race-session.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';

const json = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const slice = JSON.parse(json);
const R = slice.race;
const tiles = new URL('../../public/tiles/sf/', import.meta.url);
const full = loadWorld(async (url) => new Response(readFileSync(new URL(url.split('/').at(-1), tiles))));
const city = full.then(({ world, roads, route, lawns }) => ({ world, roads, route, lawns, curbs: waterfrontCurbs(route, roads, world).routeCurbs }));

test('the slice\'s race is the game\'s opening course, grid, field and cells, cut at the slice\'s line', async () => {
  const { world, roads, streetJson } = await full;
  const course = buildCourse(roads, OPENING_COURSE);
  assert.equal(R.course, 'opening');
  assert.equal(R.start, course.start);
  assert.equal(R.pace, course.pace);
  assert.equal(R.finish, slice.drive.finish);
  assert.ok(R.finish < course.finish, 'the web race runs on to Marina Boulevard');
  assert.deepEqual(R.gates, course.gates.filter((g) => g < R.finish - 100));
  assert.ok(R.gates.length >= 2);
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
  assert.deepEqual(R.cells, cells.filter((c) => c.s < R.finish));
  assert.ok(R.cells.length >= 12 && R.cells.length <= 52, `${R.cells.length} cells fit a frame's cellsReady bits`);
  assert.deepEqual(R.cell, { radius: PICKUPS.radius, types: PICKUPS.types });
  assert.deepEqual(R.cues, JSON.parse(readFileSync(new URL('../../waterfront/race/start-cues.json', import.meta.url), 'utf8')));
});

/** The cars of a tick, as plain numbers. */
const carOf = (c) => [c.x, c.y, c.z, c.heading, c.speed, c.lateral ?? 0, c.yawRate ?? 0];

for (const [rivals, seed] of [[7, 1], [3, 20261215]]) {
  test(`the core's race tick is the game's: beside runFieldRace, ${rivals + 1} cars are in the same place tick for tick (seed ${seed})`, async () => {
    const context = await city;
    const core = createDriveCore(slice, { context, harness: true });
    // (the game's course with this slice's line: its own route, grid and rules)
    const course = { ...buildCourse(context.roads, OPENING_COURSE), finish: R.finish, gates: R.gates, boostSpots: R.boostSpots };
    const want = [];
    const row = runFieldRace({ world: context.world, course, cells: R.cells, ground: core.ground, seed, entries: FIELD.slice(0, rivals),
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
    assert.ok(t > 30 * 60 && t < want.length, `compared ${t} ticks`);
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
  [70, 'stepAssist', { gas: 1 }],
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
  const context = await city;
  const options = { rivals: 7, seed: 7 };
  const source = createDriveCore(slice, { context });
  const vision = createDriveCore(json);
  const want = [];
  runRace(source, options, (f, e) => want.push([FRAME_FIELDS.map((k) => f[k]), JSON.stringify(e), source.rivalsPacked(1)]));
  const seen = { count: [], go: null, launch: null, finish: null, drift: 0, boost: 0, cell: 0, recover: 0, hit: 0, phases: new Set(), places: new Set(), moved: 0, captions: 0 };
  let last, goTick = null;
  const ticks = runRace(vision, options, (f, e, t) => {
    FRAME_FIELDS.forEach((k, i) => assert.equal(f[k], want[t][0][i], `tick ${t} (${(t / 60).toFixed(2)} s): ${k}`));
    assert.equal(JSON.stringify(e), want[t][1], `tick ${t}: events`);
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

test('the race the app shows: the grid, the count, the cars on the road, cells that come back, and the result card', () => {
  const core = createDriveCore(json);
  const first = core.startRace({ rivals: 3, seed: 5 });
  const info = core.raceInfo();
  assert.equal(first.racePhase, RACE_PHASES.countdown);
  assert.equal(first.fieldSize, 4);
  assert.equal(first.chimes, 1);
  assert.ok(Math.abs(first.goIn - (GO_TICK - TIMING.countIn) / 60) < 1e-9);
  assert.deepEqual(info.rivals.map((r) => r.id), ['dax', 'priya', 'moss'], 'the first of the game\'s field, in its order');
  assert.equal(info.playerSlot, OPENING_SLOT);
  assert.deepEqual([first.x, first.z], [slice.drive.grid.x, slice.drive.grid.z], 'the player on the opening slot');
  assert.equal(new Set([info.playerSlot, ...info.rivals.map((r) => r.slot)]).size, 4, 'one car to a slot');
  assert.equal(info.cells.length, R.cells.length);
  assert.equal(first.cellsReady, 2 ** R.cells.length - 1, 'every cell stands');
  // (the grid as drawn: each rival on its slot, on the ground)
  const poses = core.rivalsPacked(1), n = POSE_FIELDS.length;
  assert.equal(poses.length, 3 * n);
  info.rivals.forEach((r, i) => {
    const slot = R.grid.slots[r.slot], x = poses[i * n + POSE_FIELDS.indexOf('x')], z = poses[i * n + POSE_FIELDS.indexOf('z')], y = poses[i * n + POSE_FIELDS.indexOf('y')];
    assert.ok(Math.hypot(x - slot.x, z - slot.z) < 0.01, `${r.id} on slot ${r.slot}`);
    assert.ok(Math.abs(y - core.ground(x, z)) < 0.5, `${r.id} on the ground`);
  });
  // R in the count is the grid slot again.
  for (let i = 0; i < 30; i++) core.stepPad({ rt: 1, stickX: 1 });
  core.recover(true);
  assert.deepEqual([core.car.x, core.car.z, core.car.speed], [slice.drive.grid.x, slice.drive.grid.z, 0]);
  core.takeEvents();
  // The race: the test driver, without NOS so the field stays close.
  let f = core.frame(), offRoad = 0, ticks = 0, taken = null, back = null, maxBoost = 0, racedAt = null, grace = 0;
  const phases = [f.racePhase];
  while (f.racePhase !== RACE_PHASES.over && ticks < 60 * 240) {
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
  assert.ok(offRoad < 60, `the rivals keep to the road (${offRoad} car-ticks off it)`);
  const s = core.race.summary();
  assert.equal(s.how, 'line');
  assert.equal(s.cents, OPENING_REWARD_CENTS);
  assert.ok(s.seconds > 40 && s.seconds < 120, `${s.seconds} s`);
  // A free drive again: no race in the frame.
  core.reset();
  assert.equal(core.frame().racePhase, RACE_PHASES.none);
  assert.equal(core.raceInfo(), null);
  assert.deepEqual(core.rivalsPacked(1), []);
});

test('the race tune drives the car from the grid, and the same race twice is the same race', () => {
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
  // (the race tune's brakes match its grip, race/tune.mjs: a far shorter stop than the street taxi's from the same pedal)
  const free = stop(createDriveCore(json), 0);
  const perSpeed = (r) => r.metres / (r.v * r.v);
  assert.ok(a.braked.v > 20 && free.v > 20, `${a.braked.v} and ${free.v} m/s`);
  assert.ok(perSpeed(a.braked) < perSpeed(free) * 0.8, `race: ${a.braked.metres.toFixed(1)} m from ${a.braked.v.toFixed(1)} m/s; street: ${free.metres.toFixed(1)} m from ${free.v.toFixed(1)} m/s`);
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
  assert.deepEqual(info.boost, { pip: BOOST.pip, pips: BOOST.pips, max: BOOST.max });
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
  assert.match(mid.text.clock, /^\d:\d\d\.\d · \d\.\d km$/);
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
  // Every meter note is one of the game's.
  const notes = new Set(events.filter((e) => e.note).map((e) => e.note));
  const fixed = new Set([HUD_WORDS.cell, HUD_WORDS.gold, HUD_WORDS.near, HUD_WORDS.slip, HUD_WORDS.launch, HUD_WORDS.wheelspin, HUD_WORDS.boost]);
  for (const n of notes) assert.ok(fixed.has(n) || /^Drift [123] · \+\d\.\d m\/s$/.test(n), n);
  assert.ok(notes.has(HUD_WORDS.cell) && notes.has(HUD_WORDS.boost), [...notes].join(', '));
  for (const e of events.filter((e) => e.type === 'cell')) assert.ok(Number.isInteger(e.cell) && e.cell >= 0 && e.cell < R.cells.length && e.units === R.cell.types[e.kind].units);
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
