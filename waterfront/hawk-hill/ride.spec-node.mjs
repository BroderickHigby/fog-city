// Run: node --test waterfront/hawk-hill/ride.spec-node.mjs
// The Hawk Hill ride without a picture (issue 877): the line from OpenStreetMap, its heights from USGS 3DEP and the
// bridge model, and a bike ridden by the game's own step from the bridge's deck to the summit between the walls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeCar } from '../../src/sim/car.ts';
import { prepareWorld } from '../world.mjs';
import { stepCarBody, carLimits } from '../race/car-step.mjs';
import { restingSuspension, wheelSupports } from '../suspension.mjs';
import { modelHeight, toBridge, DECK } from '../heist/deck.mjs';
import { createRide } from './ride.mjs';
import { GRID, WATER, DRAWN, KIND, BIKE_LANE, LANE_MIDDLE } from './grid.mjs';

const route = JSON.parse(readFileSync(new URL('./route.json', import.meta.url), 'utf8'));
const ride = createRide(route), P = route.points;
const bin = readFileSync(new URL('../../public/hawk-hill/ground.bin', import.meta.url)), heights = new Int16Array(bin.buffer, bin.byteOffset, bin.length / 2);
const tile = (name) => JSON.parse(readFileSync(new URL(`../../public/tiles/sf/${name}`, import.meta.url), 'utf8'));
const { world } = prepareWorld(new Uint8Array(readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url))), tile('roads.json'), tile('boundary.json'));
const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const BIKE_BODY = { halfLength: 0.9, halfWidth: 0.35, bodyHeight: 1.6 };

test('the line runs unbroken from the Welcome Center over the west sidewalk to the summit', () => {
  for (let i = 1; i < P.length; i++) assert.ok(Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]) < 2.5, `a gap at point ${i}`);
  assert.ok(ride.length > 5800 && ride.length < 6600, `${(ride.length / 1000).toFixed(2)} km`);
  // the bridge is crossed on its west side (bikes on weekends and weekday evenings), all the way between the towers
  const across = P.filter((p) => { const b = toBridge(p[0], p[1]); return b.t > 0 && b.t < DECK.tower; });
  assert.ok(across.length > 500 && across.every((p) => toBridge(p[0], p[1]).c < -9), 'west sidewalk');
  assert.ok(route.enter > 0 && route.summit === P.length - 1);
});

test('on the deck the road is the bridge model\'s, and the climb is the real one', () => {
  let lanes = 0;
  for (const p of P) {
    const b = toBridge(p[0], p[1]);
    if (!(p[4] === KIND.sidewalk && b.t > DECK.south && b.t < DECK.north && Math.abs(b.c) < 13.4)) continue;
    const deck = modelHeight(b.t) - DRAWN;
    // (over the plaza's lanes, east of the west sidewalk, the way is a footbridge: OpenStreetMap way 368049578, bridge,
    //  layer 1; MacBook test 2026-12-30, the bike was in the traffic lanes at 420 m)
    if (b.c > -8.6 && b.t < -519) { lanes++; assert.ok(p[2] - deck > 5, `over the lanes at ${b.t.toFixed(0)} m the way is a footbridge (${(p[2] - deck).toFixed(1)} m up)`); continue; }
    if (p[2] - deck > .2) continue; // (the footbridge's ramp down onto the sidewalk)
    assert.ok(Math.abs(p[2] - deck) < .2, `deck at ${b.t.toFixed(0)} m`);
  }
  assert.ok(lanes > 10, `the footbridge crosses the lanes (${lanes} points)`);
  const top = P.at(-1)[2];
  // (USGS: the hill itself is about 281 m; the road ends below its top, by the old battery)
  assert.ok(top > 230 && top < 265, `the summit road is at ${top.toFixed(0)} m`);
  let steepest = 0;
  for (let i = 25; i < P.length; i++) steepest = Math.max(steepest, (P[i][2] - P[i - 25][2]) / 50);
  assert.ok(steepest < .15, `steepest 50 m: ${(steepest * 100).toFixed(1)}%`);
});

test('the ground is the size the grid says, with the sea in it', () => {
  assert.equal(heights.length, GRID.nx * GRID.nz);
  const wet = heights.filter((h) => h === WATER).length / heights.length;
  assert.ok(wet > .15 && wet < .6, `${(wet * 100).toFixed(0)}% sea`);
});

test('a bike rides from the deck to the summit between the walls, and is put back on the road', () => {
  const walls = ride.world(world), road = { wheels: Array(4).fill('pavement'), wheelDrag: null, drag: 0, grip: 1, soft: 0 }, level = () => 0;
  for (const push of [0, .6]) { // (steady hands, and hands that pull it into the wall now and then)
    const p0 = ride.point((route.enter + 3) * 2);
    let car = { ...makeCar(p0.x, p0.z, p0.heading, p0.y), speed: 8 }, springs = restingSuspension(wheelSupports(car, level)), t = 0, far = 0;
    for (; t < 1500 && far < ride.length - 6; t += 1 / 60) {
      const here = ride.at(car.x, car.z, car.y), goal = ride.point(here.s + 9);
      far = Math.max(far, here.s);
      const off = turn(Math.atan2(goal.x - car.x, car.z - goal.z) - car.heading), pull = Math.floor(t) % 11 < 2 ? push : 0;
      const input = { throttle: car.speed > 11 ? 0 : 1, steer: Math.max(-1, Math.min(1, off * 2.5 + pull)), brake: car.speed > 13 ? .5 : 0, actions: 0 };
      const limits = carLimits(car, springs, road.wheels, 0, { manual: true });
      ({ car, suspension: springs } = stepCarBody({ world: walls, car, input, contacts: [], suspension: springs, dimensions: BIKE_BODY, limits, roadFeel: road, tireHeight: level, dt: 1 / 60, player: true, rideSurface: ride.rideSurface(car) }));
      assert.ok(ride.on(car), `it stays on the road (at ${here.s.toFixed(0)} m, ${here.d.toFixed(2)} m off its middle, ${car.y.toFixed(1)} m up, road ${here.y.toFixed(1)} m)`);
    }
    assert.ok(far >= ride.length - 6, `it reached the summit (${far.toFixed(0)} of ${ride.length.toFixed(0)} m in ${t.toFixed(0)} s)`);
  }
  for (const s of [500, 2000, 3300, 5000, ride.length - 20]) {
    const p = ride.point(s), back = ride.back({ x: p.x + 1, z: p.z, y: p.y });
    assert.ok(ride.on(back), `put back on the road at ${s} m`);
  }
});

test('a rider nobody steers rides the whole way on the ride\'s own line, slow and fast (a trainer hands off)', () => {
  // (MacBook test 2026-12-30: with nobody steering, the bike hit the kerb on the first curve and stayed there)
  const walls = ride.world(world), road = { wheels: Array(4).fill('pavement'), wheelDrag: null, drag: 0, grip: 1, soft: 0 }, level = () => 0;
  for (const top of [4, 8, 12]) { // m/s: about 9, 18 and 27 mph, past the speeds a rider holds on the climb
    const p0 = ride.point((route.enter + 3) * 2);
    let car = { ...makeCar(p0.x, p0.z, p0.heading, p0.y), speed: top }, springs = restingSuspension(wheelSupports(car, level)), t = 0, far = 0, stuck = 0, worst = 0;
    // (in the bike lane, from 20 m into it to McCullough Rd: the bike's middle at least 0.25 m inside each of its lines;
    //  MacBook test 2026-12-30, up to 2.4 m off the line in the bends at 3200-4700 m)
    const [lf, lt] = ride.lane, laneOut = { left: 0, right: 0, at: null };
    for (; t < 2400 && far < ride.length - 6; t += 1 / 60) {
      const here = ride.at(car.x, car.z, car.y);
      far = Math.max(far, here.s);
      worst = Math.max(worst, Math.abs(here.d) - here.half);
      if (here.s > lf * 2 + 20 && here.s < lt * 2) {
        const inner = here.half - LANE_MIDDLE - BIKE_LANE.width / 2 + 0.25, outer = here.half - BIKE_LANE.edge - 0.25;
        if (inner - here.d > laneOut.left) Object.assign(laneOut, { left: inner - here.d, at: here.s });
        if (here.d - outer > laneOut.right) Object.assign(laneOut, { right: here.d - outer, at: here.s });
      }
      stuck = car.speed < 0.5 ? stuck + 1 / 60 : 0;
      assert.ok(stuck < 3, `it never stops (stopped at ${here.s.toFixed(0)} m at ${top} m/s)`);
      const input = { throttle: car.speed > top ? 0 : 1, steer: ride.steer(car), brake: car.speed > top + 2 ? .5 : 0, actions: 0 };
      const limits = carLimits(car, springs, road.wheels, 0, { manual: true });
      ({ car, suspension: springs } = stepCarBody({ world: walls, car, input, contacts: [], suspension: springs, dimensions: BIKE_BODY, limits, roadFeel: road, tireHeight: level, dt: 1 / 60, player: true, rideSurface: ride.rideSurface(car) }));
    }
    assert.ok(far >= ride.length - 6, `at ${top} m/s it reached the summit (${far.toFixed(0)} of ${ride.length.toFixed(0)} m)`);
    assert.ok(worst < 0.1, `at ${top} m/s it kept on the road (${worst.toFixed(2)} m past an edge at most)`);
    // (the lane climbs: 4 and 8 m/s, 9 and 18 mph, cover a rider on it, as the MacBook measured 11 to 16 mph on the climb
    //  at 200 and 320 W; 27 mph into the 9 m hairpin at 3320 m is past what any rider holds there)
    if (top <= 8) assert.ok(laneOut.left <= 0 && laneOut.right <= 0, `at ${top} m/s it kept in the bike lane (out by ${laneOut.left.toFixed(2)} m on the left, ${laneOut.right.toFixed(2)} m on the right, worst at ${laneOut.at?.toFixed(0)} m)`);
  }
});

test('the road ends in a wall at the summit, and nothing stands across it at the deck where the riders come on', () => {
  const walls = ride.world(world), road = { wheels: Array(4).fill('pavement'), wheelDrag: null, drag: 0, grip: 1, soft: 0 }, level = () => 0;
  const ride1 = (s0, seconds) => {
    const p0 = ride.point(s0);
    let car = { ...makeCar(p0.x, p0.z, p0.heading, p0.y), speed: 10 }, springs = restingSuspension(wheelSupports(car, level));
    for (let t = 0; t < seconds; t += 1 / 60) {
      const limits = carLimits(car, springs, road.wheels, 0, { manual: true });
      ({ car, suspension: springs } = stepCarBody({ world: walls, car, input: { throttle: 1, steer: 0, brake: 0, actions: 0 }, contacts: [], suspension: springs, dimensions: BIKE_BODY, limits, roadFeel: road, tireHeight: level, dt: 1 / 60, player: true, rideSurface: ride.rideSurface(car) }));
    }
    return car;
  };
  const held = ride1(ride.length - 15, 6);
  assert.ok(ride.on(held), 'held at the summit');
  // (and its front wheel, a metre ahead of its middle, still on the road and not on the grass past its end: MacBook ride)
  const front = { x: held.x + Math.sin(held.heading) * 1.0, z: held.z - Math.cos(held.heading) * 1.0, y: held.y };
  const fs = ride.at(front.x, front.z, front.y).s;
  assert.ok(fs < ride.length - 0.3, `the front wheel stops ${(ride.length - fs).toFixed(2)} m short of the road's end`);
  // (straight ahead from 4 m before the deck's start: the first wall it meets is not across the way)
  const car = ride1((route.enter - 2) * 2, 2);
  assert.ok(ride.at(car.x, car.z, car.y).s > route.enter * 2 + 8, 'it rolls on onto the deck');
});

test('the top of Hawk Hill: the people stand off the road, the crowd faces it, and the guardrail runs are whole', async () => {
  const { summitPeople, TOP } = await import('./summit.js');
  const { fillRuns } = await import('./view.js');
  const route = JSON.parse(readFileSync(new URL('./route.json', import.meta.url), 'utf8'));
  const ride = createRide(route);
  const people = summitPeople(route, TOP.benches.map(([x, z]) => ({ x, z, y: 246, yaw: 0 })));
  assert.ok(people.filter((p) => p.kind === 'cheer').length >= 6, 'a crowd at the finish');
  assert.ok(['sit', 'eat', 'talk'].every((k) => people.some((p) => p.kind === k)), 'riders sitting, eating and talking');
  for (const p of people) {
    // (the nearest of the road's points, every 2 m: past the road's end the ride's own `at` reads along its last piece)
    let off = Infinity, i = 0;
    route.points.forEach((q, k) => { const d = Math.hypot(q[0] - p.x, q[1] - p.z); if (d < off) { off = d; i = k; } });
    assert.ok(off > route.points[i][3] / 2 + .5, `${p.kind} ${p.k} stands off the road (${off.toFixed(2)} m from its middle)`);
    const at = { i };
    if (p.kind === 'cheer') {
      // facing the road: the way they face points back toward the road's middle
      const P = route.points[at.i], fx = Math.sin(p.h), fz = -Math.cos(p.h);
      assert.ok((P[0] - p.x) * fx + (P[1] - p.z) * fz > 0, `cheer ${p.k} faces the road`);
    }
  }
  assert.deepEqual([...fillRuns(Uint8Array.from([1, 1, 0, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1, 1]), 2, 4)], [1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
});
