// LC_ALL=C node --test waterfront/sticky/first-race.spec-node.mjs
// S0, the opening race: the course (4.8 km, Ferry Building to Marina Boulevard, six
// turns, the sights at the right metres) and the first race's tune. A novice can
// finish, while even the race driver has to fight for first place.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadRaceCity } from '../race/field-table.mjs';
import { runFieldRace } from '../race/field-race.mjs';
import { runNoviceRace, NOVICE, AVERAGE, VERY_SLOW } from './novice-race.mjs';
import { seedOf } from '../race/rival-driver.mjs';
import { OPENING_SIGHTS, sightAt, openingWanted, needsGridPlace, GRID_REACH_M } from './opening-course.mjs';
import { openingGrid } from './index.js';
import { pickStart, OPENING_START, startStill } from '../menu-starts/pick.mjs';
import { toLocal } from '../../src/geo/project.ts';
import { planKerb } from '../street-life/plan.mjs';
import { createParked } from '../parked.mjs';
import { keepOutLookup } from '../street-life/keep-out.mjs';
import { courseKeepOut, leavesForRace, COURSE_KEEP_OUT, RACE_TRAFFIC } from '../race/race-traffic.mjs';
import { gridSlots, gridOrder, orderFor, openingSlot, OPENING_SLOT, FIELD_SIZE } from '../race/field.mjs';

const city = await loadRaceCity();
const course = city.courses.find((c) => c.id === 'opening');
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

test('the opening sprint follows the north course from the Ferry Building past Pier 39 to Marina Boulevard', () => {
  assert.ok(course, 'courses.mjs registers the opening course');
  assert.ok(course.length >= 4800 && course.length <= 4820, course.length.toFixed(0));
  const grid = gridSlots(course)[OPENING_SLOT], finish = course.route.at(course.finish);
  const ferry = toLocal(37.7954097, -122.3936604);
  const angle = wrap(Math.atan2(ferry.x - grid.x, grid.z - ferry.z) - grid.heading);
  assert.ok(angle > 0 && angle < .35, 'clock tower in front and to the right at the grid');
  assert.ok(Math.hypot(grid.x - ferry.x, grid.z - ferry.z) < 180);
  // The entrance appears at (-1492, -1427) in sights/views.mjs.
  const pier = course.route.at(OPENING_SIGHTS.find((s) => s.id === 'pier39').s);
  assert.ok(Math.hypot(pier.x + 1492, pier.z + 1427) < 55, 'pass the Pier 39 entrance');
  const fort = course.route.districts.find((d) => d.name === 'Fort Mason');
  assert.ok(course.finish > fort.s && course.finish < fort.s + 210, 'finish just past Fort Mason');
  // The first passenger waits on this same westbound carriageway. No turn in the 140 m pickup window.
  const street = course.route.street(course.finish);
  assert.equal(street.id, 'c8702201');
  assert.equal(street.name, 'Marina Blvd');
  assert.ok(street.oneway && Math.sin(finish.heading) < 0);
  for (let d = 0; d <= 140; d += 5) {
    assert.equal(course.route.street(course.finish + d).id, street.id);
    assert.ok(Math.abs(wrap(course.route.at(course.finish + d).heading - finish.heading)) < .01);
  }
  assert.ok(course.route.length - course.finish >= COURSE_KEEP_OUT.after, 'room to stop past the finish');
  // These streets already have the north race's grade. Require the same carriageway
  // and the same direction, including the bend and the run-out after the finish.
  assert.deepEqual(course.route.streets, city.route.streets.slice(0, course.route.streets.length));
  assert.deepEqual([...new Set(course.route.streets.map((e) => e.name))], ['The Embarcadero', 'Beach St', 'Mason St', 'Bay St', 'Laguna St', 'Marina Blvd']);
  for (let s = 0; s < course.route.length; s += 10) assert.deepEqual(course.route.at(s), city.route.at(s));
});

test('one easy drift corner and no other sharp turn on the first leg to Pier 39', () => {
  const corners = [], pier = OPENING_SIGHTS.find((s) => s.id === 'pier39');
  for (let s = course.start + 20; s < pier.s; s += 10) {
    const turn = Math.abs(wrap(course.route.at(s + 25).heading - course.route.at(s - 25).heading));
    if (turn > .5) corners.push(s);
  }
  assert.ok(corners.length > 0, 'a corner');
  assert.ok(corners.every((s) => Math.abs(s - corners[0]) < 80), 'one corner: ' + corners.join(','));
  const pierTurn = course.route.districts.find((d) => d.name === 'Pier 39').s;
  const apex = corners[Math.floor(corners.length / 2)];
  assert.ok(Math.abs(apex - pierTurn) < 35, 'the turn is at Pier 39');
  assert.ok(wrap(course.route.at(apex + 25).heading - course.route.at(apex - 25).heading) < -.5, 'left onto Beach');
});

test('the sights are named where the course passes them, in order', () => {
  assert.deepEqual(OPENING_SIGHTS.map((s) => s.id), ['ferry-building', 'pier1', 'pier7', 'exploratorium',
    'levis-plaza', 'coit-tower', 'cruise-terminal', 'alcatraz-landing', 'pier39', 'pier41',
    'fishermans-wharf', 'hyde-beach-turnaround', 'ghirardelli', 'fort-mason']);
  let previous = course.start;
  for (const s of OPENING_SIGHTS) {
    const p = toLocal(s.lat, s.lon), n = course.route.nearest(p.x, p.z);
    // Announce Coit Tower before Pier 27 so they do not share a cue.
    assert.ok(Math.abs(n.s - s.s) < (s.id === 'coit-tower' ? 180 : 2), s.id + ' at ' + n.s.toFixed(0) + ', listed ' + s.s);
    assert.ok(s.line.includes(n.d > 0 ? 'right' : 'left'), s.id + ' on the correct side');
    assert.ok(s.s > previous && s.s <= course.finish + 1);
    assert.equal(sightAt(Math.floor(s.s))?.id, s.id);
    previous = s.s;
  }
  assert.equal(sightAt(0), null);
  assert.equal(sightAt(OPENING_SIGHTS.at(-1).s + 500), null);
});

test('the game opens with the race only when the page names no place to start', () => {
  const p = (q) => new URLSearchParams(q);
  assert.equal(openingWanted(p('')), true);
  assert.equal(openingWanted(p('weather=fog&cab=sedan')), true);
  assert.equal(openingWanted(p('view=marina')), false);
  assert.equal(openingWanted(p('sight=coit-tower')), false);
  assert.equal(openingWanted(p('perf')), false);
  assert.equal(openingWanted(p('perf&opening=1')), true);
  assert.equal(openingWanted(p('opening=0')), false);
});

const race = { world: city.world, course, cells: city.cellsOf.get(course.id), ground: city.ground };
test('a cautious start without NOS or drift can finish the opening race but does not win it', () => {
  for (const cruise of [NOVICE.cruise, 33]) {
    const r = runNoviceRace({ ...race, seed: seedOf('opening:1'), driver: { ...NOVICE, cruise } });
    assert.ok(r.seconds !== null && r.player > 1, JSON.stringify(r.order));
  }
});

test('the spread field: an average first drive is in the fight for the top three, a slow one is not last, and the start is clean', () => {
  for (const [driver, place, behind] of [[AVERAGE, 8, 7], [VERY_SLOW, 12, 45]]) {
    const r = runNoviceRace({ ...race, seed: seedOf('opening:2'), driver, after: 90 }), third = r.order[2];
    assert.ok(r.seconds !== null && r.player <= place && r.seconds - third.at < behind, JSON.stringify(r));
    // (a rival that waits for him leaves the road: this was 130 s, and a beginner on a phone could not get by)
    assert.ok(r.held < 40, 'held up for ' + r.held + ' s');
    // (the first 40 s: Go, the Embarcadero's first bends)
    assert.ok(r.hits.filter((h) => h.t < 40).length <= 3, JSON.stringify(r.hits));
  }
});

test('the opening grid is competitive and winnable with drift and NOS', () => {
  const rows = [1, 2, 3, 4].map((n) => runFieldRace({ ...race, seed: seedOf('field:' + n) }));
  const wins = rows.filter((r) => r.player === 1).length;
  const results = JSON.stringify(rows.map((r) => r.order));
  // (a win, or a loss by a second or two: the quick cars of 2026-12-24 change places more)
  assert.ok(wins <= 2 && rows.some((r) => r.player === 1 || (r.player === 2 && r.order[1].behind < 2)), results);
  assert.ok(rows.every((r) => r.playerSlot === OPENING_SLOT + 1 && r.order.every((o) => o.at !== null)), results);
  // (one runaway in twelve races is a wreck behind the leader, not the rule)
  assert.ok(rows.filter((r) => r.order[1].behind < 8).length >= 3 && rows.every((r) => r.order[1].behind < 15), results);
});

// First-race polish (owner, 2026-12-03: "make the race start in the daytime on a clear path and make sure that
// people can actually race it"). Kerb-parked cars planned in the Beach St and Embarcadero junction stood in the
// course. The opening course hands street-life a keep-out corridor (race-traffic.mjs courseKeepOut); here it is
// checked against the real city's kerb-car plan.
const kept = keepOutLookup(courseKeepOut(course));
test('mapped parking on Bay and Marina clears too, leaving side streets and player rides alone', () => {
  const parking = JSON.parse(readFileSync(new URL('../../public/tiles/sf/parking.json', import.meta.url)));
  const fleet = createParked(city.world, city.roads, city.route, parking);
  const corridor = fleet.cars.filter((v) => kept(v.state));
  const streets = corridor.map((v) => course.route.street(course.route.nearest(v.state.x, v.state.z).s).name);
  assert.ok(streets.includes('Bay St') && streets.includes('Marina Blvd'));
  const [ride, other] = corridor;
  ride.taken = true;
  assert.ok(fleet.nearby(other.state).length > 0);
  // Both the start menu and the grid clear the course.
  for (let pass = 0; pass < 2; pass++) fleet.keepOut(courseKeepOut(course));
  for (const v of fleet.cars) assert.equal(Boolean(v.taken), kept(v.state), v.id);
  assert.deepEqual(fleet.nearby(other.state), []);
  assert.ok(fleet.open(other.state.x, other.state.z));
  fleet.keepOut([]);
  assert.deepEqual(fleet.cars.filter((v) => v.taken), [ride]);
  assert.ok(fleet.nearby(other.state).length > 0);
});

const kerbCars = (() => {
  const degree = new Map();
  for (const e of city.roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let s = 0; s <= course.route.length; s += 10) { const p = course.route.at(s); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  // (no parking rules: every kerb that could hold cars does, the most the game can plan)
  return planKerb([x0 - 80, z0 - 80, x1 + 80, z1 + 80], { roads: city.roads, rules: new Map(), degree, ground: () => 3, buildings: [], cameras: [] }).cars
    .map((c) => ({ c, n: course.route.nearest(c.x, c.z) })).map(({ c, n }) => ({ c, s: n.s, dist: n.dist, width: course.route.street(n.s).width }));
})();

test('the opening course is closed to kerb-parked cars: none of the city\'s planned cars stands on its street', () => {
  const K = COURSE_KEEP_OUT;
  const along = kerbCars.filter((k) => k.s >= course.start - K.back + K.step && k.s <= course.finish + K.after - K.step);
  const onStreet = along.filter((k) => k.dist <= k.width / 2);
  // (the plan does put cars there: without the corridor this test's street is not empty)
  assert.ok(onStreet.length > 50, 'planned on the course\'s street: ' + onStreet.length);
  const left = onStreet.filter((k) => !kept(k.c));
  assert.deepEqual(left.map((k) => `${k.s.toFixed(0)} m, ${k.dist.toFixed(1)} m off`), []);
});

test('no kerb car that is left could reach the road: each stands more than its own half length beyond the kerb', () => {
  const K = COURSE_KEEP_OUT;
  const along = kerbCars.filter((k) => k.s >= course.start - K.back + K.step && k.s <= course.finish + K.after - K.step && !kept(k.c));
  assert.ok(along.length > 100, 'kerb cars left around the course: ' + along.length);
  // (whichever way it is parked: a car on a side street's kerb stands nose to the course)
  const reaching = along.filter((k) => k.dist - k.c.half < k.width / 2);
  assert.deepEqual(reaching.map((k) => `${k.s.toFixed(0)} m: centre ${k.dist.toFixed(1)} m off, half length ${k.c.half}, road half width ${(k.width / 2).toFixed(1)}`), []);
});

test('the corridor is the course\'s own street: cars parked on the streets beside it stay', () => {
  const K = COURSE_KEEP_OUT;
  const beside = kerbCars.filter((k) => k.dist > Math.max(K.min, k.width / 2 + K.margin) + K.step);
  assert.ok(beside.length > 1000, 'the plan around the course: ' + beside.length);
  assert.equal(beside.filter((k) => kept(k.c)).length, 0);
  const from = Math.max(0, course.start - K.back);
  assert.equal(kept.size, 1 + Math.floor((course.finish + K.after - from) / K.step));
});

test('every grid place, the first corner and the finish line stand inside the corridor', () => {
  const slots = gridSlots(course);
  assert.equal(slots.length, FIELD_SIZE.full);
  for (const [i, g] of slots.entries()) assert.ok(kept(g), 'grid place ' + i);
  for (const s of [course.start, course.route.districts.find((d) => d.name === 'Pier 39').s, course.finish, course.finish + 100]) {
    const w = course.route.street(s).width;
    for (const d of [-w / 2, 0, w / 2]) assert.ok(kept(course.route.at(s, d)), s.toFixed(0) + ' m, ' + d.toFixed(1) + ' m off');
  }
});

test('every metre of the opening course, kerb to kerb, is inside the corridor', () => {
  const K = COURSE_KEEP_OUT;
  for (let s = course.start - K.back + K.step; s <= course.finish + K.after - K.step; s += 1) {
    const w = Math.min(course.route.street(s).width, course.route.street(s - K.step).width, course.route.street(s + K.step).width);
    for (const d of [-w / 2, -w / 4, 0, w / 4, w / 2]) assert.ok(kept(course.route.at(s, d)), s.toFixed(0) + ' m, ' + d.toFixed(1) + ' m off');
  }
});

test('the opening course is closed to traffic: every car on it leaves for the race, the next street keeps its cars', () => {
  const closed = { start: course.start, finish: course.finish, north: course.north, clear: Boolean(course.opening) };
  assert.equal(closed.clear, true, 'the opening course is marked as the opening');
  const cars = Array.from({ length: 300 }, (_, i) => ({ id: 'traffic-' + i }));
  for (let s = 0; s <= course.finish + 60; s += 25) assert.ok(cars.every((v) => leavesForRace(v, { s, dist: 4 }, closed)), 'at ' + s);
  assert.ok(cars.every((v) => !leavesForRace(v, { s: 1000, dist: RACE_TRAFFIC.near + 1 }, closed)));
  // (the other courses are not closed: they keep their thinned traffic)
  for (const other of city.courses.filter((c) => c.id !== 'opening')) assert.ok(!other.opening, other.id);
});

// The game starts where the menu shows it (owner, 2026-12-04: "make sure that wherever they show up on the map is
// where the game starts"): a first visit loads on the opening grid, the loading picture is that spot, and the race
// starts from it with no jump.
// (CI, 2026-12-04: the race drew the player's slot from the session, 2 to 5, so the taxi jumped up to 8.8 m from
// where the menu showed it when Race was pressed)
test('every opening race puts the player on the place the menu showed, whatever the session', () => {
  const grid = openingGrid(city.roads), slots = gridSlots(course), at = new Set();
  for (let seed = 1; seed <= 400; seed++) {
    const o = orderFor(course, seed, FIELD_SIZE.full - 1), p = slots[o.player];
    assert.ok(Math.hypot(p.x - grid.x, p.z - grid.z) < .01, `seed ${seed}: slot ${o.player}`);
    assert.equal(new Set([o.player, ...o.rivals]).size, FIELD_SIZE.full, 'no rival on the player\'s place');
    // (the rivals stand in the seed's order, as they would have: only the player's own place is fixed)
    const drawn = gridOrder(seed, FIELD_SIZE.full - 1);
    if (drawn.player === OPENING_SLOT) assert.deepEqual(o, drawn);
  }
  // any other course still draws the player's place
  for (let seed = 1; seed <= 60; seed++) at.add(orderFor(city.courses.find((c) => !c.opening), seed).player);
  assert.equal(at.size, 4);
});

test('no rival stands on the player\'s car, in the menu or the race, whatever the size of the field', () => {
  for (const size of [2, 6, 8, 9, FIELD_SIZE.slowest, FIELD_SIZE.slow, FIELD_SIZE.phone, FIELD_SIZE.full]) {
    const slots = gridSlots(course, size), menu = openingSlot(course, size);
    for (let seed = 1; seed <= 5; seed++) {
      const order = orderFor(course, seed, size - 1);
      assert.deepEqual(slots[order.player], menu, size + ' cars: the race keeps the menu\'s place');
      for (const i of order.rivals) assert.ok(Math.hypot(slots[i].x - menu.x, slots[i].z - menu.z) > 3, size + ' cars: a clear place');
    }
  }
});

test('the place the game loads on is the player\'s grid place of the opening race', () => {
  const grid = openingGrid(city.roads), slots = gridSlots(course);
  assert.ok(grid, 'the real city has the opening course');
  assert.ok(Math.hypot(grid.x - slots[OPENING_SLOT].x, grid.z - slots[OPENING_SLOT].z) < .01 && Math.abs(wrap(grid.heading - slots[OPENING_SLOT].heading)) < 1e-6, 'its grid place');
  // on The Embarcadero, behind the start line, facing down the course, inside the road
  const n = course.route.nearest(grid.x, grid.z), st = course.route.street(n.s);
  assert.equal(st.name, 'The Embarcadero');
  assert.ok(n.s < course.start && n.s > course.start - 40, 'behind the line: ' + n.s.toFixed(1) + ' of ' + course.start);
  assert.ok(n.dist < st.width / 2 - 1, 'in the road: ' + n.dist.toFixed(1) + ' m off the centre of ' + st.width + ' m');
  assert.ok(Math.abs(wrap(grid.heading - course.route.at(n.s).heading)) < .1, 'facing down the course');
  assert.equal(needsGridPlace(grid, grid), false, 'started there: the menu moves nothing');
  // no city, or one without these streets: no grid, and the game starts where it always did
  assert.equal(openingGrid(null), null);
  assert.equal(openingGrid({ edges: [], nodes: [] }), null);
});

test('the loading picture, the menu and the start are one place for a first visit, and only for one', () => {
  const p = (q) => new URLSearchParams(q);
  for (const q of ['', 'weather=night', 'cab=sedan', 'quality=low&analytics=off']) {
    assert.equal(openingWanted(p(q)), true, q);
    assert.deepEqual(pickStart(p(q)), { id: OPENING_START, chosen: false, opening: true, race: 'ferry' }, q);
  }
  assert.equal(startStill(OPENING_START, 'clear'), 'race-grid-day.webp');
  assert.equal(startStill(OPENING_START, 'night'), 'race-grid-night.webp');
  // a page that names its own place neither starts on the grid nor shows its picture
  for (const q of ['view=marina', 'view=castro', 'opening=0', 'perf=1']) {
    assert.equal(openingWanted(p(q)), false, q);
    assert.notEqual(pickStart(p(q))?.id, OPENING_START, q);
  }
  for (const q of ['sight=coit-tower', 'photo=1', 'tune=1']) { assert.equal(openingWanted(p(q)), false, q); assert.equal(pickStart(p(q)), null, q); }
});

test('the menu moves the car to the grid only from somewhere else; a taxi waiting behind a sports car stays', () => {
  const grid = openingGrid(city.roads);
  const back = (m) => ({ x: grid.x - Math.sin(grid.heading) * m, z: grid.z + Math.cos(grid.heading) * m });
  assert.equal(GRID_REACH_M, 12);
  assert.equal(needsGridPlace(back(0), grid), false);
  assert.equal(needsGridPlace(back(8), grid), false, 'the taxi 8 m behind a ?cab= sports car');
  assert.equal(needsGridPlace(back(12.1), grid), true);
  assert.equal(needsGridPlace({ x: -3854, z: -1210 }, grid), true, 'from Marina Blvd');
  assert.equal(needsGridPlace(null, grid), true);
  assert.equal(needsGridPlace({ x: NaN, z: 0 }, grid), true);
  assert.equal(needsGridPlace(back(500), null), false, 'no grid, nothing to move to');
});
