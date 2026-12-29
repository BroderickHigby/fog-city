// How close the guided cab and traffic follow (traffic.mjs followingSpeed): the speed a car may hold
// behind the car ahead, which cars count, and a cab that closes on slower traffic without touching it.
// node --test waterfront/traffic-following.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { followingSpeed, givesWay, backsOff, CROSSING_HORIZON_S, STANDOFF_SECONDS } from './traffic.mjs';
import { createTourPassing } from './tour-traffic.mjs';
import { planKerb } from './street-life/plan.mjs';
import { createKerbCars } from './street-life/kerb-cars.mjs';
import { makeRoute } from './route.mjs';
import { advanceCab, spawnCab, tourInput, DT } from './journey.mjs';
import { buildWorld } from '../src/sim/world.ts';
import { makeCar } from '../src/sim/car.ts';
import fs from 'node:fs';
import { prepareStreetDetail } from './world.mjs';
import { makeIntersections, drivingRule } from './intersections.mjs';

const model = { totalWidthM: 1.96, lengthM: 4.65 };
const other = (x, z, speed = 0, heading = 0) => ({ id: 'v', state: { x, z, heading, speed }, model });
const me = (speed = 12) => ({ x: 0, z: 0, heading: 0, speed }); // heading north: ahead is -z
const BUMPERS = 2.36 + model.lengthM / 2; // centre to centre with the bumpers touching

test('an empty street gives the speed asked for; a stopped car just ahead gives none', () => {
  assert.equal(followingSpeed(me(), [], 17), 17);
  assert.equal(followingSpeed(me(), [], 9), 9);
  assert.equal(followingSpeed(me(), [other(0, -(BUMPERS + 2.3))]), 0, 'inside the standing gap');
  assert.equal(followingSpeed(me(0), [other(0, -5)]), 0);
});

test('the speed allowed rises with the gap and with the leader\'s own speed, and is never over the speed asked for', () => {
  const gaps = [8, 12, 20, 30, 45, 60].map((gap) => followingSpeed(me(), [other(0, -gap)], 17));
  for (let i = 1; i < gaps.length; i++) assert.ok(gaps[i] > gaps[i - 1] || gaps[i] === 17, gaps.join(' '));
  assert.ok(gaps[1] > 0 && gaps[1] < 6 && gaps[3] > 8, gaps.join(' '));
  // Stopping from the allowed speed at 3.8 m/s² after a 0.8 s reaction ends short of the standing gap.
  for (const gap of [12, 20, 30, 45]) {
    const v = followingSpeed(me(), [other(0, -gap)], 40);
    assert.ok(v * 0.8 + v * v / (2 * 3.8) <= gap - BUMPERS - 2.4 + 1e-9, gap + ' m: ' + v);
  }
  const still = followingSpeed(me(), [other(0, -20, 0)], 17), rolling = followingSpeed(me(), [other(0, -20, 8)], 17);
  assert.ok(rolling > still + 2 && rolling <= 17);
  assert.equal(followingSpeed(me(), [other(0, -20, 8)], 5), 5);
  assert.equal(Math.min(...[other(0, -30), other(0, -12)].map((v) => followingSpeed(me(), [v]))), followingSpeed(me(), [other(0, -30), other(0, -12)]), 'the nearest car decides');
});

test('cars behind, in the next lane, far ahead or coming the other way do not slow the cab', () => {
  for (const [name, v] of Object.entries({
    behind: other(0, 12),
    'next lane': other(3.5, -12),
    'far ahead': other(0, -90),
    oncoming: other(-3.5, -30, 12, Math.PI),
    'parked across the street': other(-6, -15, 0, Math.PI / 2),
  })) assert.equal(followingSpeed(me(), [v], 17), 17, name);
  // (a quick cab looks further ahead than a slow one)
  assert.ok(followingSpeed(me(30), [other(0, -100)], 40) < 40);
});

test('a car crossing the cab\'s path slows it only while the two would meet', () => {
  // 14 m ahead, 5 m to the left, driving east across the lane at 5 m/s: it is in the lane as the cab arrives.
  const crossing = followingSpeed(me(12), [other(-5, -14, 5, Math.PI / 2)], 17);
  assert.ok(crossing < 12 && crossing > 0, String(crossing));
  assert.equal(followingSpeed(me(12), [other(5, -14, 5, Math.PI / 2)], 17), 17, 'already across and driving away');
  assert.equal(followingSpeed(me(12), [other(-40, -14, 5, Math.PI / 2)], 17), 17, 'it reaches the lane long after the cab has passed');
  assert.equal(followingSpeed(me(12), [other(-5, 14, 5, Math.PI / 2)], 17), 17, 'crossing behind');
});

test('the guided cab closes on slower traffic, settles to its speed and stops behind it when it stops, never touching', () => {
  const route = makeRoute({ edges: [{ oneway: true, lanes: 1, width: 5, points: [[0, 0], [0, -900]] }], districts: [] });
  const flat = buildWorld([]);
  let car = { ...spawnCab(flat, route, 30), speed: 16 };
  const lead = { id: 'lead', state: { ...route.at(75, route.lane(75)), speed: 7 }, model };
  let closest = Infinity;
  const drive = (seconds) => {
    for (let i = 0; i < seconds * 60; i++) {
      const pos = route.nearest(car.x, car.z);
      car = advanceCab(flat, car, tourInput(route, car, pos, null, followingSpeed(car, [lead], 16)));
      lead.state.z -= lead.state.speed * DT;
      closest = Math.min(closest, car.z - lead.state.z);
    }
  };
  drive(20);
  assert.ok(Math.abs(car.speed - 7) < 0.6, 'matched the leader: ' + car.speed);
  const cruisingGap = car.z - lead.state.z;
  assert.ok(cruisingGap > BUMPERS + 2 && cruisingGap < 25, 'following at ' + cruisingGap.toFixed(1) + ' m');
  // The leader brakes to a stop at 4 m/s².
  for (let i = 0; i < 60 * 8; i++) {
    lead.state.speed = Math.max(0, lead.state.speed - 4 * DT);
    drive(1 / 60);
  }
  assert.ok(Math.abs(car.speed) < 0.2, 'stopped: ' + car.speed);
  assert.ok(closest > BUMPERS + 0.5, 'never nearer than ' + (closest - BUMPERS).toFixed(2) + ' m bumper to bumper');
  assert.ok(car.z - lead.state.z < BUMPERS + 6, 'and it queues close behind, not a block back: ' + (car.z - lead.state.z).toFixed(1));
});

// Scott St and Beach St, the first Ride Along fare from the Marina start (2026-12-04): Beach St jogs 19 m
// along Scott St, with stop signs at the north end of the jog only. The cab drives south down Scott St.
const read = (f) => fs.readFileSync(new URL('../public/tiles/sf/' + f, import.meta.url));
const roads = JSON.parse(read('roads.json'));
const file = (n) => JSON.parse(read(n + '.json'));
const { furniture, markings } = prepareStreetDetail({ furniture: file('street-furniture'), markings: file('street-markings'), signs: file('street-signs') });
const intersections = makeIntersections(roads, file('signals'), markings, furniture);
const edge = (id, reverse = false) => {
  const e = roads.edges.find((e) => e.id === id);
  return { id, name: e.name, width: e.widthM, lanes: e.lanes, oneway: e.oneway, points: reverse ? e.points.slice().reverse() : e.points };
};
const streets = (...edges) => makeRoute({ edges, districts: [] });
const cabRoute = streets(edge('c11722000', true), edge('c11721000', true), edge('c11720000', true));
const flat = buildWorld([]);
// Do two bodies (centre, heading, half length, half width) overlap?
const outline = (p, halfLength, halfWidth) => {
  const s = Math.sin(p.heading), c = Math.cos(p.heading);
  return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [p.x + s * halfLength * a + c * halfWidth * b, p.z - c * halfLength * a + s * halfWidth * b]);
};
const touching = (A, B) => ![A, B].some((P) => P.some(([x1, z1], i) => {
  const [x2, z2] = P[(i + 1) % 4], n = [z1 - z2, x2 - x1];
  const a = A.map(([x, z]) => x * n[0] + z * n[1]), b = B.map(([x, z]) => x * n[0] + z * n[1]);
  return Math.max(...a) < Math.min(...b) || Math.max(...b) < Math.min(...a);
}));
test('Ride Along clears the parked row when traffic slows it turning left from Prado onto Scott', () => {
  const route = streets(edge('c10727000'), edge('c11722000', true), edge('c11721000', true), edge('c11720000', true));
  const signs = intersections.forRoute(route), degree = new Map(), rules = new Map();
  for (const e of roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  for (const r of file('parking').rules) {
    const k = r.edge + '/' + r.side;
    if (!rules.has(k)) rules.set(k, new Set());
    rules.get(k).add(r.kind);
  }
  const { cars } = planKerb([-4500, -1000, -4000, -500], { roads, rules, degree, ground: () => 0, level: 1 });
  const near = (p, r) => cars.filter(c => Math.hypot(c.x - p.x, c.z - p.z) <= r);
  const row = near({ x: -4261.9, z: -995.8 }, 8);
  assert.ok(row.some(c => c.id === 'c11722000L:8'), 'the first parked car after the turn is present');
  const kerb = createKerbCars();
  const bodies = row.flatMap(c => {
    const along = c.half - c.r, body = kerb.body(c);
    return [-along, 0, along].map(a => ({
      x: c.x + Math.sin(c.angle) * a, z: c.z + Math.cos(c.angle) * a, r: c.r, person: false, body,
    }));
  });
  // Change when the lane ahead clears. The driver must finish the turn even if it had to slow down.
  for (const until of [82, 84, 84.5, 85, 86, 88]) {
    const passing = createTourPassing(near), rule = {}, contacts = [];
    let car = spawnCab(flat, route, 20);
    for (let t = 0; t < 60 * 30; t++) {
      const pos = route.nearest(car.x, car.z);
      if (pos.s > 110) break;
      const stop = drivingRule(signs, rule, intersections.controls, pos.s, car.speed, t);
      const lane = passing.update(route, pos, car, [], [], [], stop, DT);
      const cruise = pos.s > 82 && pos.s < until ? 2 : 26.8;
      car = advanceCab(flat, car, tourInput(route, car, pos, stop, cruise, lane), bodies, contacts);
    }
    assert.deepEqual(contacts, [], 'parked car touched when the lane cleared at ' + until);
    assert.ok(route.nearest(car.x, car.z).s > 110, 'drove past both parked cars');
  }
});

const cabAtItsLine = () => {
  const rules = intersections.forRoute(cabRoute), s = rules[0].s - 0.3;
  return { rules, rule: {}, car: { ...makeCar(0, 0, 0), ...cabRoute.at(s, cabRoute.lane(s)), speed: 0 } };
};
const stepCab = (cab, vehicles, t) => {
  const pos = cabRoute.nearest(cab.car.x, cab.car.z), lane = cabRoute.lane(pos.s);
  const stop = drivingRule(cab.rules, cab.rule, intersections.controls, pos.s, cab.car.speed, t);
  cab.car = advanceCab(flat, cab.car, tourInput(cabRoute, cab.car, pos, stop, followingSpeed(cab.car, vehicles, 17, { route: cabRoute, pos, lane }), lane));
};
// A traffic car on `path`, driven as traffic drives (traffic.mjs update): its signs, the player's car in
// front of it, and backing off from a standoff with it.
const trafficCar = (path, s = 20) => ({ id: 'traffic-46', model, path, cruise: 10, s, rules: intersections.forRoute(path), rule: {},
  state: { ...makeCar(0, 0, 0), ...path.at(s, path.lane(s)), speed: 10 } });
const stepCar = (v, player, t, hold = false) => {
  const pos = v.path.nearest(v.state.x, v.state.z);
  v.s = pos.s;
  if (pos.s > v.path.length - 20) { v.state = { ...v.state, speed: 0 }; return; }
  const stop = hold ? v.rules[0] : drivingRule(v.rules, v.rule, intersections.controls, pos.s, v.state.speed, t);
  let inputs = tourInput(v.path, v.state, pos, stop, v.cruise);
  const backing = backsOff(v, v.state, player, DT);
  if (backing === 'back') inputs = { throttle: v.state.speed > -1.2 ? -0.35 : 0, brake: v.state.speed > 0.3 ? 0.95 : 0, steer: 0, actions: 0 };
  else if (backing || givesWay(v.state, player)) inputs = { ...inputs, throttle: 0, brake: 0.95 };
  v.state = advanceCab(flat, v.state, inputs);
};
const touches = (cab, v) => touching(outline(cab.car, 2.36, 0.98), outline(v.state, model.lengthM / 2, model.totalWidthM / 2));

test('the guided cab pulling away from a stop sign holds short of a car standing askew across its lane, then drives on without touching it', () => {
  // A car coming west along Beach St turns right onto Scott St and stops for its sign at the far end of the
  // jog still part-way round, its tail across the southbound lane. The cab has just stopped at its own sign
  // at that junction and pulls away. It used to drive through the standing car's tail at 13 m/s.
  const carPath = streets(edge('c2855000'), edge('c11721000'), edge('c2856000'));
  const v = trafficCar(carPath, 40);
  assert.deepEqual([v.rules.map((r) => r.kind + ' ' + r.node), intersections.forRoute(cabRoute).map((r) => r.kind + ' ' + r.node)], [['stop n26995000'], ['stop n26995000']]);
  // (It stands where a car used to come to rest when it swung wide round the corner, before tourInput looked
  // ahead along the lane: a car knocked askew there, or one the player leaves there, stands the same way.)
  v.state = { ...v.state, x: -4246.96, z: -924.29, heading: 0.981, speed: 0, steer: 0.48 };
  v.s = carPath.nearest(v.state.x, v.state.z).s;
  const skew = Math.abs(Math.sin(v.state.heading - cabRoute.at(cabRoute.nearest(v.state.x, v.state.z).s).heading));
  assert.ok(Math.abs(v.state.speed) < 0.2 && skew > 0.6, `standing askew: ${v.state.speed.toFixed(2)} m/s, sin ${skew.toFixed(2)}`);
  // The cab at its own line, its stop made: it pulls away while the car stands another 8 s, then the car goes on.
  const cab = cabAtItsLine();
  let touched = null;
  for (let t = 0; t < 60 * 24; t++) {
    stepCar(v, cab.car, t, t < 60 * 8);
    stepCab(cab, [v], t);
    if (!touched && touches(cab, v)) touched = `at ${cabRoute.nearest(cab.car.x, cab.car.z).s.toFixed(1)} m, ${cab.car.speed.toFixed(1)} m/s, ${(t / 60).toFixed(2)} s`;
  }
  assert.equal(touched, null, 'the cab touched the car');
  const past = cabRoute.nearest(cab.car.x, cab.car.z).s;
  assert.ok(past > 110, 'and it drove on once the car had gone: ' + past.toFixed(1) + ' m');
});

test('at the Beach St jog the guided cab never touches a car coming off Beach St, whenever it comes', () => {
  // Westbound along Beach St onto Scott St, right (to the far end of the jog) or left (south, into the cab's
  // lane ahead of it or beside it), and eastbound from the far end across the cab's way: the cab pulls
  // away from its sign every half second of the car's coming. (A car turning left in beside the cab ran
  // into its side; a car swinging wide round the right turn stood facing it in its lane.)
  const ways = {
    'turning right': streets(edge('c2855000'), edge('c11721000'), edge('c2856000')),
    'turning left': streets(edge('c2855000'), edge('c11720000', true)),
    'from the far end': streets(edge('c2856000', true), edge('c11721000', true), edge('c11720000', true)),
  };
  const touched = [];
  for (const [name, path] of Object.entries(ways)) {
    for (let start = 0; start <= 6; start += 0.5) {
      const v = trafficCar(path), cab = cabAtItsLine();
      for (let t = 0; t < 60 * 16; t++) {
        stepCar(v, cab.car, t);
        if (t >= start * 60) stepCab(cab, [v], t);
        if (touches(cab, v)) { touched.push(`${name}, the cab away at ${start} s: ${(t / 60).toFixed(2)} s, ${cab.car.speed.toFixed(1)} m/s`); break; }
      }
    }
  }
  assert.deepEqual(touched, []);
});

test('in the Beach St jog the guided cab drives on round the corner before a car still seconds off along Beach St gets there, and never touches it', () => {
  // (2026-12-04, the first Ride Along fare from the Marina start: held a few metres short of the jog's south
  // end, where Beach St from Pierce St comes in, the cab then stood for each car coming along Beach St 60 to
  // 120 m off until it had gone by, for up to 25 s: the crossing check took a car any time off as about to
  // cross the line of a cab standing that close to the corner.) The cab stands 7 m short of the corner and
  // pulls away; a car comes along Pierce St and Beach St and turns into Scott St behind it, from 30 to 160 m off.
  const corner = cabRoute.streets[2].s;
  const carPath = streets(edge('c10449000'), edge('c2854000'), edge('c2855000'), edge('c11720000', true));
  const turn = carPath.streets[3].s;
  const waited = [], touched = [];
  for (let away = 30; away <= 160; away += 10) {
    const v = trafficCar(carPath, turn - away), s0 = corner - 7;
    const cab = { rules: intersections.forRoute(cabRoute), rule: {}, car: { ...makeCar(0, 0, 0), ...cabRoute.at(s0, cabRoute.lane(s0)), speed: 0 } };
    let round = null, there = null;
    for (let t = 0; t < 60 * 30; t++) {
      stepCar(v, cab.car, t);
      stepCab(cab, [v], t);
      if (touches(cab, v)) { touched.push(`${away} m off: ${(t / 60).toFixed(2)} s, ${cab.car.speed.toFixed(1)} m/s`); break; }
      if (round === null && cabRoute.nearest(cab.car.x, cab.car.z).s > corner + 12) round = t / 60;
      if (there === null && v.s > turn - 12) there = t / 60;
    }
    // (a cab that never got round the corner waited for good; null < 4 would pass it below)
    if (round === null) { waited.push(`${away} m off: never round the corner`); continue; }
    // (a car more than CROSSING_HORIZON_S off is no reason to stand: the cab is round first)
    if (there >= CROSSING_HORIZON_S && !(round < Math.min(4, there))) waited.push(`${away} m off: round the corner at ${round?.toFixed(1)} s, the car there at ${there.toFixed(1)} s`);
  }
  assert.deepEqual(touched, []);
  assert.deepEqual(waited, []);
});

test('a car turning right out of Beach St into the jog keeps to its own half of Scott St, and the guided cab standing at its line is soon on its way', () => {
  // (2026-12-04, the first Ride Along fare from the Marina start: 6 of 241 start timings never finished. The car
  // began its turn late, swung a lane wide into the southbound lane and stood there nose to nose with the
  // cab at the jog's north end, a car queued close behind it so it could not back off.)
  const carPath = streets(edge('c10449000'), edge('c2854000'), edge('c2855000'), edge('c11721000'), edge('c11722000'));
  const turn = carPath.streets[3].s, jogEnd = carPath.streets[4].s;
  const wide = [], stood = [], touched = [];
  for (const cruise of [8.5, 10, 11.5]) {
    const v = { ...trafficCar(carPath, turn - 120), cruise };
    let least = Infinity;
    for (let t = 0; t < 60 * 30 && v.s < jogEnd + 20; t++) {
      stepCar(v, { x: 0, z: 0, heading: 0, speed: 0 }, t);
      const pos = carPath.nearest(v.state.x, v.state.z);
      if (pos.s > turn && pos.s < jogEnd) least = Math.min(least, pos.d);
    }
    // (its lane's middle is 1.75 m right of the street's: its body stays clear of the cab's lane's middle)
    if (!(least > 0.8)) wide.push(`at ${cruise} m/s: ${least.toFixed(2)} m right of the middle`);
  }
  // The cab stands at its own sign at the north end of the jog and pulls away as the car comes round.
  for (let start = 0; start <= 6; start += 0.5) {
    const v = trafficCar(carPath, turn - 60), cab = cabAtItsLine();
    let standing = 0, longest = 0;
    for (let t = 0; t < 60 * 30; t++) {
      stepCar(v, cab.car, t);
      if (t >= start * 60) {
        stepCab(cab, [v], t);
        standing = Math.abs(cab.car.speed) < 0.3 && cabRoute.nearest(cab.car.x, cab.car.z).s < cabRoute.streets[2].s ? standing + DT : 0;
        longest = Math.max(longest, standing);
      }
      if (touches(cab, v)) { touched.push(`the cab away at ${start} s: ${(t / 60).toFixed(2)} s`); break; }
    }
    const past = cabRoute.nearest(cab.car.x, cab.car.z).s;
    if (longest > 5 || past < 110) stood.push(`the cab away at ${start} s: stood ${longest.toFixed(1)} s, at ${past.toFixed(0)} m`);
  }
  assert.deepEqual(wide, [], 'swung wide');
  assert.deepEqual(touched, []);
  assert.deepEqual(stood, []);
});

test('a traffic car standing nose to nose, or nose to side, with the standing player\'s car in its way backs off; one behind it in its lane waits', () => {
  // (Marina Blvd at Avila St and Prado St at Scott St, 2026-12-04: the car gave way to the guided cab, the cab
  // stood short of the car, and neither ever moved.) The car stands heading north on its street; the player's
  // car stands just ahead of it in its lane, facing it, across it, or headed its way (the head of its queue).
  const path = makeRoute({ edges: [{ oneway: true, lanes: 1, width: 5, points: [[0, 100], [0, -300]] }], districts: [] });
  const backs = (heading, ahead = 6) => {
    const c = { ...path.at(100, path.lane(100)), speed: 0 }, v = { path, state: c };
    const player = { ...path.at(100 + ahead, path.lane(100 + ahead)), heading, speed: 0 };
    for (let t = 0; t < 60 * (STANDOFF_SECONDS + 1); t++) if (backsOff(v, c, player, DT) === 'back') return t / 60;
    return null;
  };
  const after = { 'nose to nose': backs(Math.PI), 'across it': backs(Math.PI / 2, 4.2), 'askew, facing it': backs(Math.PI * 0.8) };
  for (const [name, t] of Object.entries(after)) assert.ok(t > STANDOFF_SECONDS - 0.1 && t < STANDOFF_SECONDS + 0.1, `${name}: ${t}`);
  assert.equal(backs(0), null, 'the head of its queue');
  assert.equal(backs(0.3), null, 'the head of its queue, a little askew');
});
