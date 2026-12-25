// The second course, Marina Boulevard to the Golden Gate Bridge: node --test waterfront/phone-race/gate/gate.spec-node.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { COURSES, readCourse } from '../../../scripts/assets/phone-course.mjs';
import { oneStreet, straightened } from '../../../scripts/assets/phone-boulevard.mjs';
import { offTheRoad } from '../../../scripts/assets/phone-street/off-the-road.mjs';
import { circleBlocked } from '../../../src/sim/world.ts';
import { bends } from '../easy-line.mjs';
import { cornerAt } from '../help.mjs';
import { createPedals, stepPedals } from '../pedals.mjs';
import { createPhoneRace, DT, HZ } from '../race.mjs';
import { createRails, railedWorld } from '../rails.mjs';
import { createThumb, THUMBS } from '../thumbs.mjs';

const { race, data } = readCourse(COURSES.gate), game = createPhoneRace(data, { seed: 1 }), { route, start, finish } = game.course, turned = (c) => Math.round(c.turn * 180 / Math.PI);
const roads = JSON.parse(fs.readFileSync(new URL('../../../public/tiles/sf/roads.json', import.meta.url)));

test('it goes on where the first race ends, along the bay to the bridge', () => {
  const first = readCourse(COURSES.piers).race.finish, [x, z] = race.points[Math.round(start / race.step)];
  assert.ok(Math.hypot(x - first.x, z - first.z) < 25, `${Math.hypot(x - first.x, z - first.z).toFixed(0)} m from the first finish`);
  assert.deepEqual([...new Set(race.itinerary.edges.map((e) => e.name))], ['Marina Blvd', 'Mason St', 'Old Mason St', 'Marine Dr']);
  assert.ok(finish - start > 4000 && finish - start < 4200, `${finish - start} m`);
  assert.ok(race.back > start + 150 && race.back < 500);
});

test('Marina Boulevard is one wide street: its two halves do not swing to each crossing', () => {
  const wide = race.itinerary.edges.filter((e) => e.name === 'Marina Blvd' && e.width > 17);
  assert.ok(wide.length >= 8 && wide.every((e) => !e.oneway && e.lanes === 4));
  assert.deepEqual(bends(route).filter((c) => c.a > start && c.a < 1600).map(turned), [-36]); // (the bend at the Marina Green)
  // (the map's own halves turn 20 degrees and more at each crossing)
  const half = roads.edges.find((e) => e.id === 'c8704201'), whole = oneStreet(roads, 'Marina Blvd', [-1, 0]).edges.find((e) => e.id === 'c8704201');
  const sharpest = ({ points }) => { let most = 0; for (let i = 2; i < points.length; i++) { const [a, b, c] = points.slice(i - 2, i + 1), t = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]); most = Math.max(most, Math.abs(Math.atan2(Math.sin(t), Math.cos(t)))); } return most; };
  assert.ok(sharpest(half) > .3 && sharpest(whole) < .18, `${sharpest(half)} ${sharpest(whole)}`);
  assert.ok(whole.widthM > half.widthM + 5);
});

test('a street in one stays where the city has it, and other streets are not touched', () => {
  const one = straightened(oneStreet(roads, 'Marina Blvd', [-1, 0]), ['c8709201', 'c12975000', 'c19524000']), was = new Map(roads.edges.map((e) => [e.id, e]));
  for (const e of one.edges) if (e.name !== 'Marina Blvd' && e.id !== 'c19524000') assert.equal(e, was.get(e.id));
  const ends = (id) => { const { points } = one.edges.find((e) => e.id === id); return [points[0], points.at(-1)]; }, apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  assert.ok(Math.min(...ends('c8709201').flatMap((a) => ends('c12975000').map((b) => apart(a, b)))) < .02, 'the straightened streets still meet');
  assert.ok(Math.min(...ends('c12975000').flatMap((a) => ends('c19524000').map((b) => apart(a, b)))) < .02);
  assert.equal(new Set(one.edges.map((e) => e.id)).size, one.edges.length);
});

test('the left and right bends before the bridge are two corners, and a long gentle bend is none', () => {
  const corners = bends(route).filter((c) => c.a > start && c.b < finish);
  assert.deepEqual(corners.map(turned), [-36, 47, -80, 68, -23, -37, -22, 23]);
  assert.ok(!corners.some((c) => c.a > 2450 && c.b < 2750), 'the bend at Crissy Field has a radius of 80 m');
});

test('there is room for two cars and more between the rails, everywhere', () => {
  const world = railedWorld(data.world, createRails(data, route).buildings);
  for (let s = start - 40; s < finish + 100; s += 3) {
    const free = [-1, 1].map((side) => { let d = 0; for (; d < 16; d += .25) { const p = route.at(s, side * d); if (circleBlocked(world, p.x, p.z, .1)) break; } return d; });
    assert.ok(free[0] > 2 && free[1] > 2 && free[0] + free[1] > 9.5, `${free.join(' and ')} m at ${s} m`);
  }
});

test('a good driver is at the line in under two minutes, both ways, and nobody is put back', () => {
  for (const back of [false, true]) {
    game.grid(1, back); game.start(); let t = 0, put = 0;
    for (; game.phase !== 'done' && t < 200; t += DT) { game.step(game.autopilot()); put += game.events.filter((e) => e.type === 'back').length; }
    assert.ok(game.phase === 'done' && game.seconds < 120, `${back ? 'back' : 'there'}: ${game.seconds.toFixed(1)} s`);
    assert.equal(put, 0); assert.ok(game.place <= 3, `${game.place}`);
  }
});

// The long bend at Crissy Field, to metre 2,700, with a radius of 80 m: at 125 mph a car cannot stay on it, at 80 it can. (Behind it
// the street is straight, and there a held brake button is a brake.)
test('in the long bend the brake button brakes to the speed of the bend and drives on round it', () => {
  const MPH = 1 / 2.236936;
  for (const from of [2440, 2500, 2560, 2620]) {
    const it = createPhoneRace(data, { seed: 2, cars: 1 }), rows = []; let pedals = createPedals(); it.grid(2, false); it.start();
    for (let t = 0; t < 90 * HZ && it.progress.s < 2690; t++) {
      const { s } = it.progress, held = it.phase === 'race' && s > from ? 'brake' : 'gas'; // (the finger comes down at `from` and stays)
      const got = stepPedals(pedals, it.autopilot({ boost: false, lateral: 15 }).steer, new Set([held]), it.car.speed, DT, { corner: (top) => cornerAt(it.course.route, s, it.car, top) }); pedals = got.state; it.step(got.input);
      if (s > from) rows.push(Math.hypot(it.car.speed, it.car.lateral));
    }
    assert.ok(it.progress.s >= 2690, `pressed at metre ${from} it stands at metre ${it.progress.s.toFixed(0)}`);
    assert.ok(Math.min(...rows) > 55 * MPH, `pressed at metre ${from}: not slower than ${(Math.min(...rows) / MPH).toFixed(0)} mph`);
  }
});

for (const kind of Object.keys(THUMBS)) test(`a thumb of the kind "${kind}" comes to the line both ways, and stands nowhere`, () => {
  const parked = JSON.parse(fs.readFileSync(new URL('./looks/parked.json', import.meta.url))).rows;
  for (const back of [false, true]) {
    const it = createPhoneRace(data, { seed: 5, cars: 6, parked }); it.grid(5, back); const thumb = createThumb(kind, it, 5); it.start(); let still = 0, longest = 0, where = 0;
    for (let t = 0; t < 180 * HZ && it.phase !== 'done'; t++) {
      thumb.step(); if (it.phase !== 'race' || it.seconds < 5) continue;
      still = Math.hypot(it.car.speed, it.car.lateral) < 4 ? still + DT : 0; if (still > longest) { longest = still; where = it.progress.s; }
    }
    const what = `${kind}, ${back ? 'back' : 'there'}: `; assert.equal(it.phase, 'done', `${what}at metre ${it.progress.s.toFixed(0)} after three minutes`);
    assert.ok(longest < 3.5, `${what}it stood ${longest.toFixed(1)} s near metre ${where.toFixed(0)}`);
  }
});

test('the bake clears the street: a thing goes with all that hangs on it, and what only reaches over the road stays', () => {
  const box = (x, z, r, y0, y1, reach = 0) => ({ lo: [x - r, y0, z - r], hi: [x + r + reach, y1, z + r], foot: [x, z], up: y0 }), inside = (x) => x > 0 && x < 20;
  const things = [
    box(10, 0, .2, 0, 7), box(10.4, 0, .2, 6.6, 7), //                a lamp of the median, and its glass
    box(-1, 0, .2, 0, 7, 3), box(1.8, 0, .2, 6.6, 7), //              a lamp on the sidewalk with an arm over the road, and its glass
    box(-2, 30, .3, 0, 6), box(-1, 30, 3, 6, 9), //                   a palm beside the road: trunk and crown
    { lo: [9, .2, 0], hi: [11, .3, 300], foot: [10, 150], up: .2 }, // the whole median in one shape
    box(10, 60, .4, .3, 1.1), box(5, 90, .3, 2.2, 2.6), //            a shrub, and a sign that nothing carries
  ];
  const { off, long } = offTheRoad(things, inside);
  assert.deepEqual([...off].sort((a, b) => a - b), [0, 1, 7, 8]); assert.deepEqual([...long], [6]);
});
