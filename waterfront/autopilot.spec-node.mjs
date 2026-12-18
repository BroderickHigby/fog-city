// Autopilot to the map's waypoint (waterfront/autopilot.mjs, city-dispatch.mjs routeTo): the way it finds over the
// real streets, and a drive along it with Ride Along's self-driving, stopping for lights and traffic, that pulls up
// at the waypoint without touching anything.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createCityDispatch } from './city-dispatch.mjs';
import { prepareWorld, prepareStreetDetail } from './world.mjs';
import { spawnCab, advanceCab, tourInput, DT } from './journey.mjs';
import { makeIntersections, drivingRule } from './intersections.mjs';
import { createTraffic, followingSpeed } from './traffic.mjs';
import { stepCurb, wheelSupports, restingSuspension } from './suspension.mjs';
import { propsFromStreetDetail, propsNear } from '../src/sim/props.ts';
import { autopilotArrived, autopilotRefusal, routeError, takesWheel } from './autopilot.mjs';

const read = (f) => fs.readFileSync(new URL('../public/tiles/sf/' + f, import.meta.url));
const file = (n) => JSON.parse(read(n + '.json'));
const { route: waterfront, world, roads } = prepareWorld(read('world.colliders.bin'), file('roads'), file('boundary'));
const { furniture, markings, signs } = prepareStreetDetail({ furniture: file('street-furniture'), markings: file('street-markings'), signs: file('street-signs') });
const intersections = makeIntersections(roads, file('signals'), markings, furniture);
world.props = propsFromStreetDetail({ furniture, trees: file('street-trees'), signs });
const dispatch = createCityDispatch(roads, world);
const edges = new Map(roads.edges.map((e) => [e.id, e]));
const ferry = spawnCab(world, waterfront, 24);

test('the way to a waypoint runs from the cab along joined streets, one-way streets the right way, to a stop beside it', () => {
  for (const target of [{ x: -1500, z: -600 }, { x: -800, z: 800 }, { x: -3000, z: -1200 }]) {
    const way = dispatch.routeTo(ferry, target);
    assert(!way.error, 'no way to ' + JSON.stringify(target) + ': ' + way.error);
    const start = way.route.nearest(ferry.x, ferry.z);
    assert(start.dist < 8, 'the way starts at the cab');
    assert(way.stop.s > start.s + 100 && way.stop.s <= way.route.length);
    assert(Math.hypot(way.stop.x - target.x, way.stop.z - target.z) < 60, 'the stop is beside the waypoint');
    assert(Math.abs(way.metres - (way.stop.s - start.s)) < 1e-6);
    // Each block is joined to the next and driven the way its street allows.
    for (let i = 0; i < way.route.streets.length; i++) {
      const block = way.route.streets[i], street = edges.get(block.id);
      assert(street, 'a real street');
      const p = way.route.at(block.s + 0.1);
      const toA = Math.hypot(p.x - street.points[0][0], p.z - street.points[0][1]);
      const toB = Math.hypot(p.x - street.points.at(-1)[0], p.z - street.points.at(-1)[1]);
      if (street.oneway) assert(toA < toB, block.name + ' driven against its one-way direction');
      if (i) {
        const end = way.route.at(block.s - 0.05), begin = way.route.at(block.s + 0.05);
        assert(Math.hypot(end.x - begin.x, end.z - begin.z) < 19, 'blocks joined at ' + block.name);
      }
    }
  }
});

test('a waypoint ahead on the same block is a way of its own street alone', () => {
  const ahead = waterfront.at(waterfront.nearest(ferry.x, ferry.z).s + 60);
  const way = dispatch.routeTo(ferry, ahead);
  assert(!way.error);
  assert(way.metres > 30 && way.metres < 140, 'a short way: ' + way.metres);
});

test('no way is offered from off the streets, nor to a spot far from any', () => {
  assert.equal(dispatch.routeTo({ x: 3000, z: -3000, heading: 0, speed: 0 }, { x: -1500, z: -600 }).error, 'off-street');
  assert.equal(dispatch.routeTo(ferry, { x: 3000, z: -3000 }).error, 'no-street');
  assert.equal(routeError('off-street'), 'Drive onto a street first');
  assert.equal(routeError('no-street'), 'No drivable street there');
  assert.equal(routeError('no-way'), 'No way there by road');
});

test('the autopilot is refused while walking, on a fare, in a race or a run, and from a streetcar', () => {
  assert.equal(autopilotRefusal({}), null);
  assert.equal(autopilotRefusal({ walking: true }), 'Get in a car first');
  assert.equal(autopilotRefusal({ fare: true }), 'Finish the fare first');
  assert.equal(autopilotRefusal({ raceLocked: true, walking: true }), 'Not during a race');
  assert.equal(autopilotRefusal({ runActive: true }), 'Not during a challenge run');
  assert.equal(autopilotRefusal({ aboardTram: true }), 'Not from a streetcar');
});

test('any steering, throttle or brake input takes the wheel back; resting controls do not', () => {
  assert.equal(takesWheel({ throttle: 0, brake: 0, steer: 0 }), false);
  assert.equal(takesWheel({ throttle: 0.1, brake: 0.05, steer: -0.1 }), false);
  for (const input of [{ throttle: 1, brake: 0, steer: 0 }, { throttle: -1, brake: 0, steer: 0 }, { throttle: 0, brake: 1, steer: 0 }, { throttle: 0, brake: 0, steer: -0.6 }])
    assert.equal(takesWheel(input), true, JSON.stringify(input));
});

// (-1200, 300): the first way found ran down a Battery St block where the cab does not fit in its lane; that block is left
// out and the way goes round.
for (const [where, target] of [['North Beach', { x: -1500, z: -600 }], ['the Financial District', { x: -1200, z: 300 }]])
test(`the cab drives itself from the Ferry Building to a waypoint in ${where}, stopping for lights and traffic, and pulls up there`, () => {
  const { route, stop } = dispatch.routeTo(ferry, target);
  const rules = intersections.forRoute(route), state = {}, traffic = createTraffic(world, waterfront, roads, intersections);
  const flat = () => 0;
  let car = ferry, susp = restingSuspension(wheelSupports(car, flat)), arrived = false, waited = 0, t = 0;
  for (; t < 60 * 900; t++) {
    const pos = route.nearest(car.x, car.z);
    const rule = drivingRule(rules, state, intersections.controls, pos.s, car.speed, t + 1);
    const stopping = rule && rule.s < stop.s ? rule : null;
    if (stopping && Math.abs(stopping.s - pos.s) < 4 && Math.abs(car.speed) < 1) waited++;
    const input = tourInput(route, car, pos, stopping ?? stop, followingSpeed(car, traffic.vehicles));
    const fixtures = propsNear(world, car.x, car.z, 9).map((p) => ({ x: p.x, z: p.z, r: p.r, person: false }));
    const contacts = [], advanced = advanceCab(world, car, input, [...fixtures, ...traffic.nearby(car)], contacts, 0.88 * susp.traction);
    const result = stepCurb(advanced, susp, flat, DT, car);
    traffic.update(contacts, result.car, t + 1);
    car = result.car; susp = result.suspension;
    if (autopilotArrived(car, stop)) { arrived = true; break; }
  }
  const at = route.nearest(car.x, car.z);
  assert(arrived, `stopped ${Math.hypot(stop.x - car.x, stop.z - car.z).toFixed(1)} m from the waypoint stop (route ${at.s.toFixed(0)} of ${stop.s.toFixed(0)} m), hits ${car.hits}`);
  assert.equal(car.hits, 0, 'touched nothing on the way');
  assert(waited > 0, 'waited at a light or stop sign on the way');
  assert(t * DT < 600, 'got there in ' + (t * DT).toFixed(0) + ' s');
});

test('an obstruction on the starting block cannot bypass lane checks', () => {
  // A deliberately bad centreline cuts through Financial District buildings.
  // Graph connectivity alone would allow this trip.
  const street = { id: 'blocked', a: 'a', b: 'b', name: 'Test', widthM: 8,
    lanes: 2, kind: 'residential', oneway: true, points: [[-1000, 400], [-750, 400]] };
  const graph = { edges: [street] };
  const start = { x: -1000, z: 400, heading: Math.PI / 2 };
  const target = { x: -760, z: 400 };
  assert.ok(createCityDispatch(graph).routeTo(start, target).route);
  assert.equal(createCityDispatch(graph, world).routeTo(start, target).error, 'no-way');
});
