// The game's other courses in the visionOS drive against their source, the web game's race:
//  - the slice's Fisherman's Wharf sprint is the game's whole course (race/courses.mjs buildCourse on
//    the whole city): its line, gates, grid, cells, arrows and streets; the slice's own streets build
//    the same course again, and carry the city along it;
//  - the drive core's race on it is the game's: beside the game's own headless race
//    (race/field-race.mjs runFieldRace) every car is in the same place tick for tick;
//  - what the line pays is the game's (race/settle.mjs): the wharf is a ladder course (ladder.mjs), its prize by place,
//    the result card in the game's words (result-rows.mjs) with the course's record (records.mjs); leaving a race is free;
//  - the course list is the game's (race/field-game.js createCourseMenu): nearest start first, its words;
//  - the free drive keeps the cab on the course's streets as it does on the drive's own course.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadWorld, waterfrontCurbs } from '../../waterfront/world.mjs';
import { circleBlocked, meshGroundHeight } from '../../src/sim/world.ts';
import { buildCourse, courseCells, coursesByDistance, COURSES } from '../../waterfront/race/courses.mjs';
import { layoutPickups, crosswalksNear } from '../../waterfront/race/pickups.mjs';
import { gridSlots, fieldOf, FIELD } from '../../waterfront/race/field.mjs';
import { runFieldRace } from '../../waterfront/race/field-race.mjs';
import { createWaypoints } from '../../waterfront/race/waypoints-view.js';
import { WAYPOINTS } from '../../waterfront/race/waypoints.mjs';
import { prizeFor, prizeResult, dollars } from '../../waterfront/race/ladder.mjs';
import { distanceText, miles } from '../../waterfront/units.mjs';
import { RECORDS_KEY } from '../../waterfront/race/records.mjs';
import { CARD_ROWS } from '../../waterfront/race/result-rows.mjs';
import { rewardCents } from '../../waterfront/career/ranks.mjs';
import { OPENING_COURSE } from '../../waterfront/sticky/opening-course.mjs';
import { createDriveCore } from '../core/drive-core.mjs';
import { RACE_PHASES, COURSE_MENU, DRAWN_LEAST } from '../core/race-session.mjs';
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

// (a course with a drawn slot takes four rivals at least: race-session.mjs DRAWN_LEAST)
for (const [rivals, seed] of [[7, 1], [4, 20261224], [9, 5]]) {
  test(`the core's race on the wharf is the game's: beside runFieldRace, ${rivals + 1} cars are in the same place tick for tick (seed ${seed})`, async () => {
    const context = await city;
    const core = createDriveCore(slice, { context, harness: true });
    const course = buildCourse(context.roads, WHARF, { north: context.route });
    const want = [];
    const row = runFieldRace({ world: context.world, course, cells: W.cells, ground: core.ground, seed, entries: fieldOf(rivals + 1),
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

test('the line pays as the game\'s: a ladder course its prize by place, the result card in its words; leaving a race is free', async () => {
  const context = await city;
  const core = createDriveCore(slice, { context });
  const kept = {};
  core.keep(kept);
  core.startRace({ course: 'wharf', rivals: 4, seed: 7, kept });
  const info = core.race.info();
  // (main.js onGrid(pose, course): the cab on the course's streets, its map line and road rules)
  const wharfWay = core.ways.find((w) => w.id === 'wharf');
  assert.equal(core.navigation, wharfWay.route, 'on the wharf course\'s streets from its grid');
  // (a ladder course, ladder.mjs: no Dax stake and no purse; race/index.js hud: "Level 5 · 1st pays $2,000")
  assert.equal(WHARF.level, 5);
  assert.deepEqual([info.openingRun, info.level, info.stakeCents, info.purse, info.status], [false, WHARF.level, 0, [], WHARF.name + ' · Level 5 · 1st pays ' + dollars(prizeFor(1, 5))]);
  const seen = drive(core, kept, 'stepRaceDriver', {}, 60 * 200, (f) => f.racePhase === RACE_PHASES.result);
  const finish = seen.find((e) => e.type === 'finish');
  assert.ok(finish, 'the race reached its line');
  const place = finish.place, prize = prizeFor(place, WHARF.level, 5);
  assert.equal(finish.prizeCents, prize);
  assert.deepEqual([finish.stakeCents, finish.purseCents, finish.level], [prize, 0, WHARF.level], 'the prize on the race\'s money line, no purse');
  assert.ok(finish.banner.startsWith(`${['1st', '2nd', '3rd', '4th', '5th'][place - 1]} of 5. ${prizeResult(prize)}`), finish.banner);
  const wallet = walletOf(kept);
  assert.equal(wallet.recent['race:vision-1:1:leg1'], prize || undefined, 'the prize, on the race\'s money line');
  assert.equal(wallet.recent['race:vision-1:1:purse'], undefined, 'no purse');
  // (and the cash of the ranks the race's XP brings, the career's: career/index.js settle, `meter.adjust('rank:' + n, rewardCents(n))`)
  const ranks = Object.entries(wallet.recent).filter(([id]) => id.startsWith('rank:'));
  assert.deepEqual(ranks, ranks.map(([id]) => [id, rewardCents(Number(id.slice(5)))]), 'each rank\'s own cash');
  assert.equal(wallet.cents, prize + ranks.reduce((sum, [, cents]) => sum + cents, 0));
  const card = core.race.card();
  assert.equal(card.title, `${['1st', '2nd', '3rd', '4th', '5th'][place - 1]} OF 5`);
  assert.equal(card.text, WHARF.name + '. Level 5. ' + prizeResult(prize));
  const rows = new Map(card.rows);
  assert.equal(rows.get('Prize'), (prize >= 0 ? '+' : '−') + dollars(prize));
  assert.equal(rows.get('Best time'), 'First finish', 'the first finish on the course, records.mjs');
  assert.ok(!rows.has('Race') && !rows.has('Purse'));
  assert.ok(card.rows.length <= CARD_ROWS, 'at most ten rows, result-rows.mjs');
  assert.ok(card.rows.some(([label]) => label === '1. ' + (place === 1 ? 'You' : FIELD.find((f) => finish.first === f.name)?.name)), 'the winner first');
  // (records.mjs: the course's best time and place, kept on the device)
  assert.deepEqual(JSON.parse(kept[RECORDS_KEY]).courses.wharf.place, place);
  process.stdout.write(`wharf money: ${finish.banner}\n`);
  // (race/index.js 'end': `if (!course.north) onEnd?.()`, main.js back on the north route's streets)
  drive(core, kept, 'stepRaceDriver', {}, 60 * 30, (f) => f.racePhase === RACE_PHASES.over || f.racePhase === RACE_PHASES.none);
  assert.equal(core.navigation, core.route, 'back on the drive\'s own streets once the race is over');

  // A race left after Go costs nothing (race/settle.mjs: how 'forfeit' moves no money, a7fb024f), and no record is kept of it.
  core.startRace({ course: 'wharf', rivals: 4, seed: 8, kept });
  drive(core, kept, 'stepRaceDriver', {}, 60 * 12, (f) => f.racePhase === RACE_PHASES.racing && core.race.summary().seconds > 3);
  assert.equal(core.frame().racePhase, RACE_PHASES.racing);
  const before = walletOf(kept).cents;
  core.reset();
  const left = drive(core, kept, 'stepPad', {}, 1);
  assert.equal(walletOf(kept).cents, before, 'leaving after Go is free');
  assert.ok(!left.some((e) => e.type === 'forfeit'));
  assert.ok(!Object.keys(kept).some((k) => /forfeit/i.test(k)), 'no forfeit record on the device');
  // A race left before Go costs nothing either.
  core.startRace({ course: 'wharf', rivals: 4, seed: 9, kept });
  for (const e of core.takeEvents()) if (e.type === 'store') kept[e.key] = e.text;
  core.reset();
  drive(core, kept, 'stepPad', {}, 1);
  assert.equal(walletOf(kept).cents, before, 'a cancel before Go costs nothing');
});

test('the course list is the game\'s: nearest start first, in its words, without the opening race; a pick from it races that course', async () => {
  const context = await city;
  const core = createDriveCore(slice, { context, harness: true });
  const opening = buildCourse(context.roads, OPENING_COURSE), wharf = buildCourse(context.roads, WHARF, { north: context.route });
  for (const at of [opening.startPose, wharf.startPose, { x: -1500, z: -1800 }]) {
    core.placeCar({ x: at.x, z: at.z, heading: 0, speed: 0 });
    // (race/index.js `menu.open(listed, ...)`: `listed = courses.filter(c => !c.openingAt)`)
    const want = coursesByDistance([wharf], core.car.x, core.car.z);
    const list = core.courseList();
    assert.deepEqual(list.map((it) => [it.id, it.dist]), want.map((it) => [it.course.id, Math.round(it.dist)]));
    assert.deepEqual(list.map((it) => it.where), want.map((it, i) => (i === 0 && it.dist < COURSE_MENU.here ? 'Race here' : i === 0 ? 'Go to the start · ' + distanceText(it.dist) + ' away' : distanceText(it.dist) + ' away')));
    assert.deepEqual(list.map((it) => it.line), want.map((it) => miles(it.course.length) + ' mi'));
    assert.deepEqual(list.map((it) => it.prize), ['Level 5 · 1st pays ' + dollars(prizeFor(1, 5))]);
    assert.deepEqual(list.map((it) => it.best), [''], 'no best line before the first finish');
  }
  core.startRace({ course: 'wharf', rivals: 1 });
  assert.deepEqual([core.race.info().course, core.race.info().openingRun, core.race.info().level], ['wharf', false, 5], 'a pick from the list races its course');
  assert.equal(core.race.info().rivals.length, DRAWN_LEAST, 'with the fewest rivals its drawn grid slot takes');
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
