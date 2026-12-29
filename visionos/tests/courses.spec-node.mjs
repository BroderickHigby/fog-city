// The game's other courses in the visionOS drive against their source, the web game's race:
//  - the slice's Fisherman's Wharf sprint is the game's whole course (race/courses.mjs buildCourse on
//    the whole city): its line, gates, grid, cells, arrows and streets; the slice's own streets build
//    the same course again, and carry the city along it;
//  - the drive core's race on it is the game's: beside the game's own headless race
//    (race/field-race.mjs runFieldRace) every car is in the same place tick for tick;
//  - what the line pays is the game's (race/settle.mjs): $1,000 on Dax and the purse by place, the
//    result card in the game's words; a race left after Go costs the stake, also when the app closed
//    mid-race (race/forfeit.mjs, found when the device's record is next handed over);
//  - the course list is the game's (race/field-game.js createCourseMenu): nearest start first, its words;
//  - the free drive keeps the cab on the course's streets as it does on the drive's own course.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as tickOver } from 'node:timers/promises';
import { loadWorld, waterfrontCurbs } from '../../waterfront/world.mjs';
import { circleBlocked, meshGroundHeight } from '../../src/sim/world.ts';
import { buildCourse, courseCells, coursesByDistance, COURSES } from '../../waterfront/race/courses.mjs';
import { layoutPickups, crosswalksNear } from '../../waterfront/race/pickups.mjs';
import { gridSlots, FIELD, PURSE, purseFor } from '../../waterfront/race/field.mjs';
import { runFieldRace } from '../../waterfront/race/field-race.mjs';
import { createWaypoints } from '../../waterfront/race/waypoints-view.js';
import { WAYPOINTS } from '../../waterfront/race/waypoints.mjs';
import { LINES, STAKE_CENTS } from '../../waterfront/race/state.mjs';
import { resultLine } from '../../waterfront/race/swap.mjs';
import { FORFEIT_KEY } from '../../waterfront/race/forfeit.mjs';
import { OPENING_COURSE } from '../../waterfront/sticky/opening-course.mjs';
import { createDriveCore } from '../core/drive-core.mjs';
import { RACE_PHASES, COURSE_MENU } from '../core/race-session.mjs';
import { EMBARCADERO } from '../core/slices.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';

const json = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const slice = JSON.parse(json);
const W = slice.courses.find((c) => c.course === 'wharf');
// (the taxi's wallet, under the game's own key: waterfront/taximeter.mjs storageKey)
const WALLET_KEY = 'fog-city-waterfront.wallet.v2';
const WHARF = COURSES.find((c) => c.id === 'wharf');
const tiles = new URL('../../public/tiles/sf/', import.meta.url);
const full = loadWorld(async (url) => new Response(readFileSync(new URL(url.split('/').at(-1), tiles))));
const city = full.then(({ world, roads, route, lawns }) => ({ world, roads, route, lawns, curbs: waterfrontCurbs(route, roads, world).routeCurbs }));

test('the slice\'s Fisherman\'s Wharf sprint is the game\'s whole course: its line, gates, grid, cells, arrows and streets', async () => {
  const { world, roads, route, streetJson } = await full;
  assert.deepEqual(slice.courses.map((c) => c.course), [...EMBARCADERO.courses]);
  const course = buildCourse(roads, WHARF, { north: route });
  for (const key of ['name', 'short', 'laps', 'closed', 'start', 'finish', 'lapLength', 'length']) assert.equal(W[key], course[key], key);
  assert.equal(W.pace, WHARF.pace);
  assert.deepEqual(W.gates, [...course.gates], 'every gate of the course');
  assert.deepEqual(W.boostSpots, [...course.boostSpots], 'the rivals\' burst metres');
  assert.equal(W.routeLength, course.route.length);
  // (the cells as the game lays them: race/index.js kitOf)
  const { rows, gold } = courseCells(course);
  const junctions = (await streetJson('street-markings.json')).junctions;
  const cells = layoutPickups(course.route, crosswalksNear(course.route, junctions, course.start, course.finish), { rows, gold, blocked: (x, z) => circleBlocked(world, x, z, 1.2) });
  assert.deepEqual(W.cells, cells, 'every cell of the course');
  assert.ok(W.cells.length >= 10 && W.cells.length <= 52, `${W.cells.length} cells fit a frame's cellsReady bits`);
  assert.deepEqual(W.grid.slots, gridSlots(course).map((p) => ({ i: p.i, s: p.s, offset: p.offset, x: p.x, z: p.z, heading: p.heading })), 'the 2 by 4 grid behind its line');
  // (the waypoints as the game's view places them: race/waypoints-view.js createWaypoints)
  const ground = (x, z) => meshGroundHeight(world, x, z);
  const way = createWaypoints({ scene: { add() {} }, route: course.route, world, ground, from: course.start, to: course.finish, laps: 1, lapLength: 0 });
  assert.deepEqual(W.arrows.boards.map((b) => [b.s, b.x, b.z, b.heading, b.side]), way.boards.map((b) => [b.s, b.x, b.z, b.heading, b.side]));
  assert.deepEqual(W.arrows.gates.map((g) => [g.s, g.x, g.z, g.heading]), way.gates.map((g) => [g.s, g.x, g.z, g.heading]));
  assert.deepEqual([W.arrows.board, W.arrows.gate, W.arrows.near], [WAYPOINTS.board, WAYPOINTS.gate, WAYPOINTS.near]);
  // (its streets, each whole in the slice's road graph, build the same course again)
  assert.deepEqual(W.streets, [...new Set(course.route.streets.map((s) => s.id))]);
  const edges = new Set(slice.roads.edges.map((e) => e.id));
  for (const id of W.streets) assert.ok(edges.has(id), `the slice's roads have the course's street ${id}`);
  const core = createDriveCore(slice, { harness: true });
  const again = buildCourse(slice.roads, WHARF, { north: core.route });
  assert.deepEqual([...again.route.path.xs], [...course.route.path.xs], 'the slice\'s streets give the game\'s way');
  assert.deepEqual([...again.route.path.zs], [...course.route.path.zs]);
  assert.deepEqual([again.start, again.finish, [...again.gates]], [course.start, course.finish, [...course.gates]]);
  // (the drive's ways: the slice holds the city within its buffer of the course's line)
  const mine = core.ways.find((w) => w.id === 'wharf');
  assert.ok(mine && mine.to === course.route.length, 'the course is one of the drive\'s ways');
  // (and the ground along it and either side is the whole city's: the slice carries its tiles)
  for (let s = 0; s <= course.route.length; s += 25) for (const d of [-60, 0, 60]) {
    const p = course.route.at(s, d);
    assert.equal(meshGroundHeight(core.world, p.x, p.z), meshGroundHeight(world, p.x, p.z), `the ground at course metre ${s}, ${d} m aside`);
  }
});

/** The cars of a tick, as plain numbers. */
const carOf = (c) => [c.x, c.y, c.z, c.heading, c.speed, c.lateral ?? 0, c.yawRate ?? 0];

for (const [rivals, seed] of [[7, 1], [3, 20261224]]) {
  test(`the core's race on the wharf is the game's: beside runFieldRace, ${rivals + 1} cars are in the same place tick for tick (seed ${seed})`, async () => {
    const context = await city;
    const core = createDriveCore(slice, { context, harness: true });
    const course = buildCourse(context.roads, WHARF, { north: context.route });
    const want = [];
    const row = runFieldRace({ world: context.world, course, cells: W.cells, ground: core.ground, seed, entries: FIELD.slice(0, rivals),
      onTick: ({ car, rivals: list, you }) => want.push({ car: carOf(car), rivals: list.map((it) => carOf(it.d.car)), best: you.best }) });
    assert.equal(row.playerRespawns, 0, 'the test driver was not put back in the reference race (pick another seed if the game changes this)');
    const playerAt = row.order.find((o) => o.key === 'player').at;
    assert.ok(playerAt !== null, 'the test driver finished');
    core.startRace({ course: 'wharf', rivals, seed });
    assert.equal(core.frame().racePhase, RACE_PHASES.racing, 'the harness starts at Go, as the headless race does');
    assert.equal(core.race.info().course, 'wharf');
    let t = 0;
    for (; t < want.length; t++) {
      const f = core.stepRaceDriver();
      core.takeEvents();
      if (f.racePhase !== RACE_PHASES.racing) break;
      assert.deepEqual(carOf(core.car), want[t].car, `tick ${t}: the player's car`);
      assert.deepEqual(core.race.rivals.map((it) => carOf(it.d.car)), want[t].rivals, `tick ${t}: the rivals`);
      assert.equal(core.progress.best, want[t].best, `tick ${t}: the counted metre`);
    }
    assert.ok(t > 50 * 60 && t < want.length, `compared ${t} ticks`);
    assert.ok(Math.abs(core.race.crossedAt('player') - playerAt) < 0.011, `the same time at the line: ${core.race.crossedAt('player')} and ${playerAt}`);
    assert.equal(core.race.place(), 1 + row.order.filter((o) => o.key !== 'player' && o.at !== null && o.at < playerAt).length, 'the same place at the line');
    process.stdout.write(`wharf parity: ${rivals} rivals, seed ${seed}: ${t} ticks equal, the player in at ${playerAt} s, place ${core.race.place()}\n`);
  });
}

/** Steps a core, keeping what its store events write (as the app's DriveLoop keeps them), until `until` or `ticks`. */
function drive(core, kept, method, input, ticks, until = () => false) {
  const seen = [];
  for (let i = 0; i < ticks; i++) {
    const f = core[method](input);
    for (const e of core.takeEvents()) {
      seen.push(e);
      if (e.type === 'store') { if (e.text === null) delete kept[e.key]; else kept[e.key] = e.text; }
    }
    if (until(f)) break;
  }
  return seen;
}
const walletOf = (kept) => JSON.parse(kept[WALLET_KEY] ?? '{"cents":0,"recent":{}}');

test('the line pays as the game\'s: $1,000 on Dax and the purse by place, the result card in its words; leaving after Go costs the stake', async () => {
  const context = await city;
  const core = createDriveCore(slice, { context });
  const kept = {};
  core.keep(kept);
  core.startRace({ course: 'wharf', rivals: 3, seed: 7, kept });
  const info = core.race.info();
  // (main.js onGrid(pose, course): the cab on the course's streets, its map line and road rules)
  const wharfWay = core.ways.find((w) => w.id === 'wharf');
  assert.equal(core.navigation, wharfWay.route, 'on the wharf course\'s streets from its grid');
  assert.deepEqual([info.openingRun, info.stakeCents, info.purse, info.status], [false, STAKE_CENTS, [...PURSE], WHARF.name + ' · $1,000 on Dax']);
  for (const e of core.takeEvents()) if (e.type === 'store') kept[e.key] = e.text;
  const pending = JSON.parse(kept[FORFEIT_KEY]);
  assert.deepEqual(Object.values(pending).map((r) => [r.money, r.stakeCents, r.stage]), [['race:vision-1:1:leg1', STAKE_CENTS, 'start']], 'the forfeit record, written as the race is accepted');
  const seen = drive(core, kept, 'stepRaceDriver', {}, 60 * 200, (f) => f.racePhase === RACE_PHASES.result);
  const finish = seen.find((e) => e.type === 'finish');
  assert.ok(finish, 'the race reached its line');
  const place = finish.place, won = finish.won;
  const purse = purseFor(place);
  assert.equal(finish.stakeCents, won ? STAKE_CENTS : -STAKE_CENTS);
  assert.equal(finish.purseCents, purse);
  assert.equal(finish.banner, `${['1st', '2nd', '3rd', '4th'][place - 1]} of 4. ${resultLine({ won, how: 'line' })}${purse ? ' Purse +$' + purse / 100 + '.' : ''}`);
  const wallet = walletOf(kept);
  assert.equal(wallet.recent['race:vision-1:1:leg1'], won ? STAKE_CENTS : -STAKE_CENTS, 'the stake, on the race\'s money line');
  assert.equal(wallet.recent['race:vision-1:1:purse'], purse || undefined, 'the purse, on its own line');
  assert.equal(wallet.cents, (won ? STAKE_CENTS : -STAKE_CENTS) + purse);
  assert.equal(kept[FORFEIT_KEY], undefined, 'no forfeit record once the line has booked the stake');
  const card = core.race.card();
  assert.equal(card.title, `${['1st', '2nd', '3rd', '4th'][place - 1]} OF 4`);
  assert.equal(card.text, WHARF.name + '. ' + (won ? 'You beat Dax: he pays $1,000.' : 'Dax beat you: you owe him $1,000.'));
  const rows = new Map(card.rows);
  assert.equal(rows.get('Race'), (won ? '+' : '−') + '$1,000');
  assert.equal(rows.get('Purse'), purse ? '+$' + purse / 100 : '$0');
  assert.ok(card.rows.some(([label]) => label === '1. ' + (place === 1 ? 'You' : FIELD.find((f) => finish.first === f.name)?.name)), 'the field in the order it finished');
  process.stdout.write(`wharf money: ${finish.banner}\n`);
  // (race/index.js 'end': `if (!course.north) onEnd?.()`, main.js back on the north route's streets)
  drive(core, kept, 'stepRaceDriver', {}, 60 * 30, (f) => f.racePhase === RACE_PHASES.over || f.racePhase === RACE_PHASES.none);
  assert.equal(core.navigation, core.route, 'back on the drive\'s own streets once the race is over');

  // A race left after Go: the stake lost on its money line, Dax's line, no record left.
  core.startRace({ course: 'wharf', rivals: 3, seed: 8, kept });
  drive(core, kept, 'stepRaceDriver', {}, 60 * 12, (f) => f.racePhase === RACE_PHASES.racing && core.race.summary().seconds > 3);
  assert.equal(core.frame().racePhase, RACE_PHASES.racing);
  const before = walletOf(kept).cents;
  const [money] = Object.values(JSON.parse(kept[FORFEIT_KEY])).map((r) => r.money);
  assert.equal(money, 'race:vision-2:1:leg1', 'the next race on the device books under a money line of its own');
  core.reset();
  const left = drive(core, kept, 'stepPad', {}, 1);
  assert.equal(walletOf(kept).cents, before - STAKE_CENTS, 'leaving after Go costs the stake');
  assert.equal(walletOf(kept).recent[money], -STAKE_CENTS);
  assert.equal(kept[FORFEIT_KEY], undefined);
  assert.ok(left.some((e) => e.type === 'forfeit' && e.cents === STAKE_CENTS));
  assert.ok(left.some((e) => e.type === 'caption' && e.who === 'Dax' && LINES.forfeit.includes(e.text)), 'Dax\'s line as the game\'s reducer says it');
  // A race left by starting the next: the app hands over its record as of its last frame, and the
  // stake lost as the start resets the drive stands on the new race's store.
  core.startRace({ course: 'wharf', rivals: 1, seed: 10, kept });
  drive(core, kept, 'stepRaceDriver', {}, 60 * 12, (f) => f.racePhase === RACE_PHASES.racing && core.race.summary().seconds > 2);
  const lastFrame = walletOf(kept).cents;
  core.startRace({ course: 'wharf', rivals: 1, seed: 11, kept: { ...kept } });
  assert.equal(core.race.wallet().cents, lastFrame - STAKE_CENTS, 'the next race\'s wallet has the stake lost');
  drive(core, kept, 'stepPad', {}, 1);
  assert.equal(walletOf(kept).cents, lastFrame - STAKE_CENTS);
  core.reset();
  drive(core, kept, 'stepPad', {}, 1);
  const settled = walletOf(kept).cents;
  // A race left before Go costs nothing.
  core.startRace({ course: 'wharf', rivals: 3, seed: 9, kept });
  for (const e of core.takeEvents()) if (e.type === 'store') kept[e.key] = e.text;
  core.reset();
  drive(core, kept, 'stepPad', {}, 1);
  assert.equal(walletOf(kept).cents, settled, 'a cancel before Go costs nothing');
  assert.equal(kept[FORFEIT_KEY], undefined);
});

test('a stake race the app closed after Go costs the stake when the device\'s record is next handed over (race/forfeit.mjs)', async () => {
  const context = await city;
  const kept = {};
  const first = createDriveCore(slice, { context });
  first.keep(kept);
  first.startRace({ course: 'wharf', rivals: 1, seed: 3, kept });
  drive(first, kept, 'stepRaceDriver', {}, 60 * 10, (f) => f.racePhase === RACE_PHASES.racing && first.race.summary().seconds > 2);
  const record = Object.values(JSON.parse(kept[FORFEIT_KEY]));
  assert.deepEqual(record.map((r) => r.stage), ['leg1'], 'Go moved the record to leg1');
  // (the app closed: the next drive is handed the device's record)
  const next = createDriveCore(slice, { context });
  next.keep({ ...kept });
  await tickOver();
  const seen = next.takeEvents();
  const stored = {};
  for (const e of seen) if (e.type === 'store') stored[e.key] = e.text;
  const wallet = JSON.parse(stored[WALLET_KEY]);
  assert.equal(wallet.recent[record[0].money], -STAKE_CENTS, 'the stake booked as lost on the race\'s own money line');
  assert.equal(stored[FORFEIT_KEY], null, 'the record is gone');
  assert.ok(seen.some((e) => e.type === 'forfeit' && e.lost === 1 && e.cents === STAKE_CENTS));
  assert.ok(seen.some((e) => e.type === 'caption' && e.who === 'Dax' && e.text === LINES.forfeit[0]), 'Dax says so, as the game does on load');
  // (a record left before Go costs nothing: it goes)
  const early = createDriveCore(slice, { context });
  const keptEarly = {};
  early.keep(keptEarly);
  early.startRace({ course: 'wharf', rivals: 1, seed: 3, kept: keptEarly });
  for (const e of early.takeEvents()) if (e.type === 'store') keptEarly[e.key] = e.text;
  const after = createDriveCore(slice, { context });
  after.keep({ ...keptEarly });
  await tickOver();
  const quiet = after.takeEvents();
  assert.ok(!quiet.some((e) => e.type === 'store' && e.key === WALLET_KEY), 'no stake booked for a race left before Go');
  assert.ok(quiet.some((e) => e.type === 'store' && e.key === FORFEIT_KEY && e.text === null));
});

test('the course list is the game\'s: nearest start first, in its words; a pick from it is the stake race, the opening course\'s too', async () => {
  const context = await city;
  const core = createDriveCore(slice, { context, harness: true });
  const opening = buildCourse(context.roads, OPENING_COURSE), wharf = buildCourse(context.roads, WHARF, { north: context.route });
  for (const at of [opening.startPose, wharf.startPose, { x: -1500, z: -1800 }]) {
    core.placeCar({ x: at.x, z: at.z, heading: 0, speed: 0 });
    const want = coursesByDistance([opening, wharf], core.car.x, core.car.z);
    const list = core.courseList();
    assert.deepEqual(list.map((it) => [it.id, it.dist]), want.map((it) => [it.course.id, Math.round(it.dist)]));
    assert.deepEqual(list.map((it) => it.where), want.map((it, i) => (i === 0 && it.dist < COURSE_MENU.here ? 'Race here' : i === 0 ? 'Go to the start · ' + (it.dist / 1000).toFixed(1) + ' km away' : (it.dist / 1000).toFixed(1) + ' km away')));
    assert.deepEqual(list.map((it) => it.line), want.map((it) => (it.course.length / 1000).toFixed(1) + ' km · 1 lap · ' + it.course.short));
  }
  core.startRace({ course: 'opening', rivals: 1 });
  assert.deepEqual([core.race.info().course, core.race.info().openingRun, core.race.info().stakeCents], ['opening', false, STAKE_CENTS], 'the opening course from the list races for the stake');
  core.startRace({ rivals: 1 });
  assert.deepEqual([core.race.info().openingRun, core.race.info().stakeCents], [true, 0], 'the Race button\'s opening run pays at the line, no stake');
  assert.throws(() => core.startRace({ course: 'ocean' }), /no ocean course/);
});

test('the free drive keeps the cab on the course\'s streets as on the drive\'s own: no put-back on Jefferson Street', async () => {
  const context = await city;
  const core = createDriveCore(slice, { context, harness: true });
  const wharf = buildCourse(context.roads, WHARF, { north: context.route });
  // (the furthest the course runs from the drive's own course)
  let far = 0, farS = 0;
  for (let s = wharf.start; s < wharf.finish; s += 10) { const p = wharf.route.at(s, wharf.route.lane(s)); const d = core.route.nearest(p.x, p.z).dist; if (d > far) { far = d; farS = s; } }
  assert.ok(far > 160, `the course runs ${far.toFixed(0)} m from the drive's own course at its metre ${farS}`);
  const p = wharf.route.at(farS - 120, wharf.route.lane(farS - 120));
  core.placeCar({ x: p.x, y: core.ground(p.x, p.z), z: p.z, heading: p.heading, speed: 0 });
  let recovered = 0;
  for (let i = 0; i < 60 * 8; i++) {
    core.stepAssist({ gas: 0.3 });
    for (const e of core.takeEvents()) if (e.type === 'recover') recovered++;
  }
  const at = wharf.route.nearest(core.car.x, core.car.z);
  assert.equal(recovered, 0, 'never put back');
  assert.ok(at.dist < 40, `the cab is still on the course's streets, ${at.dist.toFixed(1)} m from its line`);
  // (near the edge of what the slice carries beside it, it is put back onto that course, not onto the drive's own)
  const edge = wharf.route.at(farS, wharf.route.lane(farS) + 0.7 * slice.drive.buffer + 6);
  assert.ok(core.route.nearest(edge.x, edge.z).dist > wharf.route.nearest(edge.x, edge.z).dist);
  core.placeCar({ x: edge.x, y: core.ground(edge.x, edge.z), z: edge.z, heading: edge.heading, speed: 0 });
  core.takeEvents();
  let back = null;
  for (let i = 0; i < 10 && !back; i++) { core.stepPad({}); back = core.takeEvents().find((e) => e.type === 'recover') ?? null; }
  assert.ok(back, 'a cab at the slice\'s edge is put back');
  assert.ok(wharf.route.nearest(back.x, back.z).dist < 8, `onto the course it was beside: ${wharf.route.nearest(back.x, back.z).dist.toFixed(1)} m from its line`);
});
