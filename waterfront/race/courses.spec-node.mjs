// LC_ALL=C node --test waterfront/race/courses.spec-node.mjs
// Race courses around the city (drive notes 2026-11-29, "vary the race around the city"): the loader
// and each course: closed or point to point, its length, no kerb in a lane, no terrain crease that
// throws a car at race pace, a board row at every turn, cells off the crosswalks, and the park groups
// that stand within 6 m of a course held off it for the race.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRaceCity } from './field-table.mjs';
import { COURSES as board } from '../../server/leaderboard/courses.mjs';
import { advanceProgress, createProgress, rejoinProgress, respawnPose, COURSE } from './course.mjs';
import { buildCourse, COURSES, courseCells, coursesByDistance, START_COURSES } from './courses.mjs';
import { otherStreets } from '../city-surfaces/course-grade.mjs';
import { courseCorners, cornerBoards, WAYPOINTS } from './waypoints.mjs';
import { crosswalksNear, crosswalkDistance, PICKUPS } from './pickups.mjs';
import { gridSlots } from './field.mjs';
import { clearKeepOut, raceKeepOut } from './race-traffic.mjs';
import { createNeighborhoodCurbs } from '../neighborhood-curbs.mjs';
import { makeCurbs } from '../curbs.mjs';
import { prepareStreetDetail } from '../world.mjs';
import { holdParkGroups, PARK_HOLD } from './field-game.js';
import { placeGroups } from '../park-life/places.mjs';
import { makeCar } from '../../src/sim/car.ts';
import { carLimits, stepCarBody } from './car-step.mjs';
import { RACE_TUNES } from './tune.mjs';
import { raceAutopilot } from './autopilot.mjs';
import { restingSuspension, wheelSupports } from '../suspension.mjs';
import { circleBlocked, segmentBlocked } from '../../src/sim/world.ts';
import fs from 'node:fs';

const city = await loadRaceCity();
const { world, route, roads, courses, cellsOf, ground } = city;
const file = (n) => JSON.parse(fs.readFileSync(new URL('../../public/tiles/sf/' + n + '.json', import.meta.url)));
const junctions = file('street-markings').junctions;
const byId = (id) => courses.find((c) => c.id === id);

test('the loader builds every course: the north course is the game\'s route, the others are 2 to 6 km on real streets', () => {
  assert.deepEqual(courses.map((c) => c.id), COURSES.map((c) => c.id));
  // (the north course's route is the game's own, its nearest point windowed for a car in the race)
  assert.equal(byId('north').route.path, route.path);
  for (const c of courses) {
    assert.ok(c.finish > c.start && c.gates.length >= (c.length < 2000 ? 2 : 3), c.id);
    assert.ok(c.gates.every((g, i) => g > c.start && g < c.finish && (i === 0 || g > c.gates[i - 1])), c.id + ' gates in order');
    if (c.north) continue;
    // (a long trainer race, `long`: 10 to 25 km, the long-races test below)
    assert.ok(c.long ? c.length >= 10000 && c.length <= 25000 : c.length >= 2000 && c.length <= 6000, c.id + ' ' + c.length.toFixed(0) + ' m');
    // (every street of the course is a named street of the road graph, never a path or stairs)
    assert.ok(c.route.streets.every((st) => st.name && roads.edges.some((e) => e.id === st.id && !['path', 'stairs', 'footway'].includes(e.kind))), c.id);
  }
  // the wharf sprint is point to point; the park loop is closed and runs twice round
  const wharf = byId('wharf'), ggp = byId('ggp');
  assert.equal(wharf.closed, false);
  // (its finish on North Point St at Stockton St stands a block from the start at Pier 39)
  assert.ok(Math.hypot(wharf.route.at(wharf.start).x - wharf.route.at(wharf.finish).x, wharf.route.at(wharf.start).z - wharf.route.at(wharf.finish).z) > 200);
  assert.equal(ggp.closed, true); assert.equal(ggp.laps, 2);
  const a = ggp.route.lap.at(0), b = ggp.route.lap.at(ggp.lapLength);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1, 'the lap closes');
  assert.ok(Math.abs(ggp.finish - ggp.start - 2 * ggp.lapLength) < 1e-6);
  // a closed course's nearest point takes the lap from the car's own counted metre
  const p = ggp.route.at(ggp.start + 300);
  assert.ok(Math.abs(ggp.route.nearest(p.x, p.z).s - (ggp.start + 300)) < .5);
  assert.ok(Math.abs(ggp.route.nearest(p.x, p.z, ggp.start + 300 + ggp.lapLength - 10).s - (ggp.start + 300 + ggp.lapLength)) < .5);
  // Alamo Square and the Panhandle: one closed lap; where the lap crosses itself (Fell St at Scott St)
  // its two passes stand more than 1 km apart on the lap, so a field never meets itself there
  const alamo = byId('alamo');
  assert.equal(alamo.closed, true); assert.equal(alamo.laps, 1);
  const la = alamo.route.lap.at(0), lb = alamo.route.lap.at(alamo.lapLength);
  assert.ok(Math.hypot(la.x - lb.x, la.z - lb.z) < 1, 'the Alamo lap closes');
  const names = new Set(alamo.route.streets.map((st) => st.name));
  for (const n of ['Steiner St', 'Fell St', 'Oak St', 'Scott St', 'Fulton St']) assert.ok(names.has(n), n);
  let crossing = Infinity;
  for (let s = 0; s < alamo.lapLength; s += 4) {
    const p = alamo.route.lap.at(s);
    for (let t = s + 80; t < alamo.lapLength - 80 + s && t < alamo.lapLength; t += 4) {
      const q = alamo.route.lap.at(t);
      if (Math.hypot(p.x - q.x, p.z - q.z) < 12) crossing = Math.min(crossing, Math.min(t - s, alamo.lapLength - (t - s)));
    }
  }
  assert.ok(crossing > 1000, 'the lap meets itself ' + crossing + ' m apart');
  // the course list: nearest first
  const near = coursesByDistance(courses, wharf.startPose.x + 20, wharf.startPose.z);
  assert.equal(near[0].course.id, 'wharf');
});

test('the wharf course\'s keep-clear block still covers its Hyde St block, from the Jefferson St corner to past the Beach St turn', () => {
  // (race-traffic.mjs: no street car there in a race; the playthrough's car stood at -2372, -1262 behind their queue)
  const wharf = city.courses.find((c) => c.id === 'wharf'), [[from, to]] = wharf.keepClear, hyde = [];
  for (let s = 900; s <= 1400; s += 5) if (wharf.route.street(s).name === 'Hyde St') hyde.push(s);
  assert.ok(hyde.length >= 15, 'the course runs on Hyde St for ' + hyde.length * 5 + ' m');
  assert.ok(from <= hyde[0] && hyde[0] - from <= 40, `Hyde St from ${hyde[0]} m, kept clear from ${from} m`);
  assert.ok(hyde.at(-1) + 25 <= to, `Hyde St to ${hyde.at(-1)} m, kept clear to ${to} m`);
  assert.equal(wharf.route.street(to).name, 'Beach St', 'the block ends on Beach St, past the turn');
  const stuck = wharf.route.nearest(-2372, -1262);
  assert.ok(stuck.s >= from && stuck.s <= to && stuck.dist < 10, JSON.stringify(stuck));
});

test('the coast and ballpark grids use the matching leaderboard courses and have room to boost', () => {
  for (const [id, closed, street] of [['ocean', true, 'Great Hwy'], ['south-beach', false, 'King St']]) {
    const c = byId(id);
    assert.equal(c.closed, closed);
    assert.equal(c.name, board[id].name);
    assert.ok(c.length / 70 * 1000 > board[id].floorMs);
    assert.ok(c.route.streets.some((s) => s.name === street));
    assert.ok(c.boostSpots.length >= 2);
    assert.equal(coursesByDistance(courses, c.startPose.x, c.startPose.z)[0].course.id, id);
  }
});

test('the iconic courses (2026-12-15) run their landmark streets, each with its leaderboard entry', () => {
  const want = {
    'golden-gate': [false, ['Lincoln Blvd']],
    castro: [true, ['Castro St', '18th St', 'Church St', 'Market St']],
    coit: [false, ['Grant Ave', 'Broadway', 'Stockton St', 'Lombard St', 'Telegraph Hill Blvd']],
    lombard: [true, ['Bay St', 'Hyde St', 'Lombard St', 'Polk St']],
  };
  for (const [id, [closed, streets]] of Object.entries(want)) {
    const c = byId(id);
    assert.equal(c.closed, closed, id);
    const names = new Set(c.route.streets.map((st) => st.name));
    for (const n of streets) assert.ok(names.has(n), id + ' runs ' + n);
    assert.equal(c.name, board[id]?.name, id + ' on the leaderboard');
    assert.ok(c.length / 70 * 1000 > board[id].floorMs, id + ' floor under an honest run');
    assert.equal(coursesByDistance(courses, c.startPose.x, c.startPose.z)[0].course.id, id, id + ' is the nearest at its own line');
  }
  // (the Golden Gate sprint passes under the bridge's south approach, by the toll plaza)
  const gg = byId('golden-gate');
  let under = Infinity;
  for (let s = gg.start; s < gg.finish; s += 5) { const p = gg.route.at(s); under = Math.min(under, Math.hypot(p.x + 7220, p.z + 990)); }
  assert.ok(under < 40, 'under the bridge: ' + under.toFixed(0) + ' m');
  // (the Chinatown run ends at the foot of Telegraph Hill Blvd, before its switchbacks, the Lombard St loop turns at the top of the crooked block)
  const coit = byId('coit'), top = coit.route.at(coit.finish);
  assert.equal(coit.route.street(coit.finish).name, 'Telegraph Hill Blvd');
  assert.ok(Math.hypot(top.x + 1121, top.z + 902) < 30, 'the finish below Coit Tower');
  const lombard = byId('lombard');
  let crooked = Infinity;
  for (let s = lombard.start; s < lombard.start + lombard.lapLength; s += 2) { const p = lombard.route.at(s); crooked = Math.min(crooked, Math.hypot(p.x + 2282, p.z + 721)); }
  assert.ok(crooked < 12, 'the loop turns at Lombard St and Hyde St: ' + crooked.toFixed(1) + ' m');
});

test('every course of the list and of a game\'s start takes its parked cars away for a duel, for eight cars online and for the big field', () => {
  // (2026-12-25, the live game: a duel or an online race on Market Street stopped it with an error. The course's own point at a
  // curb corner had the name of the stretches that are kept free of standing cars)
  const starts = START_COURSES.map((def) => (def.sameRoad ? { ...byId('coit'), ...def, route: byId('coit').route } : buildCourse(roads, def)));
  for (const course of [...courses, ...starts]) {
    for (const cars of [2, 8, 24]) {
      const zones = raceKeepOut(course, gridSlots(course, cars), cars > 8);
      assert.ok(zones.length && zones.every((k) => [k.x, k.z, k.r].every(Number.isFinite) && k.r > 1), `${course.id} with ${cars} cars`);
    }
    assert.ok((course.clear ?? []).every(([from, to]) => from < to && course.start + to < course.finish), course.id + ': its stretches lie on it');
  }
  // (Lombard St's hilltop is the one that names one)
  assert.ok(clearKeepOut(byId('lombard')).length > 3);
});

test('rolling back before a sharp bend resets the search window without skipping a gate', () => {
  const c = byId('south-beach'), r = c.route;
  const s = 360, gate = c.gates.filter((g) => g <= s).length;
  const progress = { ...createProgress(s), gate, back: 62, dist: 32 };
  const pose = respawnPose(r, progress);
  assert.ok(s - pose.s > COURSE.jump, 'the recovery is beyond the usual shortcut limit');
  const reset = rejoinProgress(progress, pose);
  const near = r.nearest(pose.x, pose.z, reset.s);
  assert.ok(near.dist < COURSE.onRoute && Math.abs(near.s - pose.s) < 1);
  assert.deepEqual(reset, { s: pose.s, best: s, gate, back: 0, dist: 0 });
  const after = advanceProgress(reset, near, c.gates);
  assert.equal(after.best, s);
  assert.equal(after.gate, gate);
});

test('no kerb in a lane on any new course (the game\'s own kerbs: the route\'s and the streets\' streamed ones)', () => {
  const { markings } = prepareStreetDetail({ markings: file('street-markings'), furniture: file('street-furniture'), signs: file('street-signs') });
  const routeCurbs = makeCurbs(route, roads, world);
  const hood = createNeighborhoodCurbs(roads, world, { route, markings, maxLiveChunks: 1e6, maxLiveSegments: 1e9, unloadM: 1e9, behindUnloadM: 1e9 });
  for (const c of courses.filter((x) => !x.north)) {
    const r = c.route, end = c.closed ? c.start + c.lapLength : c.finish;
    for (let s = c.start - 40; s < end + 20; s += 40) hood.prime(r.at(s));
    let hits = 0;
    for (let s = Math.max(0, c.start - 40); s <= end; s += .5) {
      // (the lanes: the carriageway less half a metre each side)
      const half = r.street(s).width / 2 - .5;
      for (let o = -half; o <= half; o += .5) { const p = r.at(s, o); if (Math.max(hood.contact(p.x, p.z), routeCurbs.contact(p.x, p.z)) > .01) hits++; }
    }
    assert.equal(hits, 0, c.id + ': ' + hits + ' kerb samples in the lanes');
  }
});

for (const cruise of [50, 60]) test(`no crease throws a car: the race taxi at ${cruise} m/s round each course stays on the road, but for the two crests of the northern route and the hill course's jump (hills.spec-node.mjs)`, () => {
  const DT = 1 / 60, tune = RACE_TUNES.taxi, wheels = ['pavement', 'pavement', 'pavement', 'pavement'], tire = () => 0;
  const road = { grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels };
  for (const c of courses) {
    const r = c.route, p0 = r.at(c.start, r.lane(c.start));
    let car = { ...makeCar(p0.x, p0.z, p0.heading, ground(p0.x, p0.z)), speed: 20 }, susp = restingSuspension(wheelSupports(car, tire));
    let air = 0, longest = 0, jolt = 0, last = [car.y, car.y], s = c.start, walls = 0;
    // (a long trainer race, 22 km, takes longer than 400 s at 50 m/s: twice its length at the cruise)
    for (let t = 0; t < Math.max(400, 2 * c.length / cruise) * 60 && s < c.finish; t++) {
      const near = r.nearest(car.x, car.z, s); s = near.s;
      const input = raceAutopilot(r, car, near, { lateral: 17, cruise, drift: false, boost: false });
      ({ car, suspension: susp } = stepCarBody({ world, car, input: { throttle: input.throttle, steer: input.steer, brake: input.brake, actions: 0 }, suspension: susp,
        limits: carLimits(car, susp, wheels, 0, { manual: true, tune }), roadFeel: road, tireHeight: tire, dt: DT }));
      // (a jump the course keeps, race/hills.mjs: the level crossing before it, its flight, its landing and the settle after, to 120 m past the lip)
      // (by lap metre: a closed course meets its jumps on every lap)
      const ls = c.closed ? s % c.lapLength : s, jump = (c.jumps ?? []).some((j) => ls > j.s - (j.before ?? 25) && ls < j.s + 120);
      air = car.grounded || jump ? 0 : air + 1; longest = Math.max(longest, air);
      if (car.sinceContact === 0) walls++;
      const body = car.y + susp.offset;
      if (t > 2 && !jump) jolt = Math.max(jolt, Math.abs(body - 2 * last[1] + last[0]) / (DT * DT));
      last = [last[1], body];
    }
    assert.ok(s >= c.finish, c.id + ' reached the line: ' + s.toFixed(0));
    // Two crests of the northern route (3.3 and 3.4 km) are real jumps now: the firm springs and the speed of 2026-12-24 (the owner
    // wants big jumps) fly the car 0.6 s at 112 mph and 0.75 s at 125 mph. It lands on its wheels, off every wall, and drives on.
    // The other courses keep it on the road.
    const flies = c.id === 'north' || c.id === 'opening';
    assert.ok(longest < (flies ? 48 : cruise > 50 ? 34 : 28), c.id + ': ' + longest + ' ticks in the air at once');
    if (!flies) assert.ok(jolt < 72, c.id + ': jolt ' + jolt.toFixed(1) + ' m/s^2');
    assert.ok(!susp.tumble, c.id + ': on its wheels at the line');
    assert.ok(walls < 30, c.id + ': ' + walls + ' ticks against a wall');
  }
});

test('every turn of every course has its row of turn boards, and every cell stands off the crosswalks', () => {
  const inside = (x, z, rad) => circleBlocked(world, x, z, rad);
  const seen = (ax, az, ay, bx, bz, by) => { const y = (ay + by) / 2; return !segmentBlocked(world, ax, az, bx, bz, { bottom: Math.min(ay, by), top: Math.max(ay, by) + .2 }) || !segmentBlocked(world, ax, az, bx, bz, { bottom: y - .1, top: y + .1 }); };
  for (const c of courses) {
    const to = c.closed ? c.start + c.lapLength : c.finish;
    const corners = courseCorners(c.route, c.start, to);
    if (c.opening) {
      // Beach, Mason, Bay, Laguna, Marina and the bend onto the westbound carriageway.
      assert.deepEqual(corners.map((k) => k.side), [-1, -1, 1, 1, -1, 1]);
      assert.deepEqual(corners.map((k) => k.sharp), [false, true, true, true, true, true]);
    } else if (c.id === 'california') assert.equal(corners.length, 0, 'California St runs straight');
    else assert.ok(corners.length >= 2, c.id + ' turns: ' + corners.length);
    corners.forEach((k, i) => {
      const boards = cornerBoards(c.route, k, { inside, seen, ground, prev: i ? corners[i - 1].s : c.start });
      // (a row of at least two: a board that would stand in a building is left out)
      assert.ok(boards.length >= 2, `${c.id}: turn at ${k.s.toFixed(0)} has ${boards.length} boards`);
    });
    const cells = cellsOf.get(c.id), cw = crosswalksNear(c.route, junctions, c.start, to);
    const { rows } = courseCells(c);
    assert.ok(cells.filter((x) => x.type === 'boost').length >= rows.length * 2, c.id + ' boost cells');
    for (const cell of cells) for (const w of cw) assert.ok(crosswalkDistance(w, cell.x, cell.z) >= PICKUPS.crosswalk - 1e-6, `${c.id}: a cell on a crosswalk at ${cell.s}`);
  }
  void WAYPOINTS;
});

test('park groups within 6 m of a park course (the Golden Gate Park loop, the Panhandle) are held off it for the race, and come back after', () => {
  const ggp = byId('ggp');
  const groups = placeGroups().map((g) => ({ ...g }));
  const api = { groups };
  const before = groups.map((g) => g.id);
  const hold = holdParkGroups(api, ggp);
  // (the skate ring, the swing class, the run club, and the walkers and riders of the car-free JFK Drive)
  const ids = (names) => placeGroups().filter((g) => names.includes(g.activity)).map((g) => g.id).sort();
  assert.deepEqual([...hold.held].sort(), ids(['skate-ring', 'swing-class', 'run-club', 'park-road']), 'held: ' + hold.held.join(', '));
  for (const id of hold.held) assert.ok(!groups.some((g) => g.id === id));
  for (const g of groups) {
    const n = ggp.route.nearest(g.x, g.z);
    if (n.s < ggp.start - 60 || n.s > ggp.start + ggp.lapLength + 60) continue;
    assert.ok(n.dist - ggp.route.street(n.s).width / 2 >= PARK_HOLD.reach + (g.radius ?? PARK_HOLD.group), g.id + ' stands ' + (n.dist - ggp.route.street(n.s).width / 2).toFixed(1) + ' m from the course');
  }
  hold.restore();
  assert.deepEqual(groups.map((g) => g.id), before);
  // (the Alamo lap: the picnics and the photo group in the square and on the Panhandle all stand clear)
  const alamo = byId('alamo'), again = holdParkGroups({ groups: placeGroups().map((g) => ({ ...g })) }, alamo);
  assert.deepEqual(again.held, []);
  for (const g of placeGroups()) {
    const n = alamo.route.nearest(g.x, g.z);
    assert.ok(n.dist - alamo.route.street(n.s).width / 2 >= PARK_HOLD.reach + (g.radius ?? PARK_HOLD.group), g.id + ' by the Alamo lap');
  }
});

test('a course\'s grade leaves the streets beside it their own ground (Midcrest Way below the Twin Peaks race)', () => {
  const c = buildCourse(roads, START_COURSES.find((d) => d.id === 'twinpeaks')), other = otherStreets(roads, c.route, c.grade.spare);
  const way = roads.edges.find((e) => e.id === 'c9005000');
  assert.ok(way.points.every(([x, z]) => other(x, z)));
  const p = c.route.at(300);
  assert.equal(other(p.x, p.z), false);
});
