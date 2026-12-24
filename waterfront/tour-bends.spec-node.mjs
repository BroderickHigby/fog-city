// Ride Along's driver (journey.mjs tourInput) slows for a slight bend as well as for a corner, so it stays
// in its lane and clear of the parked row. Before, a bend under 0.2 rad over 11 m set no speed limit at all:
// the cab took it at the free cruise of 23.8 m/s (main.js pedestrianSpeedLimit), ran wide and struck the first
// curb-parked car past the bend. (2026-12-14 playthrough bots, Ride along from Lincoln Boulevard: Ralston Ave at
// x -7225, z -614, a 0.16 rad bend, 19 m/s into a parked SUV; Kobbe Ave at x -6733, z -302, 20 m/s. $8 each.)
// LC_ALL=C node --test waterfront/tour-bends.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRoute } from './route.mjs';
import { spawnCab, advanceCab, tourInput, besideParkedRow, DT } from './journey.mjs';
import { planKerb } from './street-life/plan.mjs';
import { createKerbCars } from './street-life/kerb-cars.mjs';
import { buildWorld } from '../src/sim/world.ts';

const flat = buildWorld([]);
const CRUISE = 26.8; // (Ride Along's free cruise: main.js pedestrianSpeedLimit(car, people, 26.8))

/** Two blocks of an 11 m two-way residential street north from the origin, with a bend of `bend` rad (left) at the node between them. */
function bentStreet(bend, widthM = 11) {
  const kink = [0, -300], far = [kink[0] - Math.sin(bend) * 300, kink[1] - Math.cos(bend) * 300];
  const e1 = { id: 'e1', a: 'n1', b: 'n2', name: 'Test St', kind: 'residential', widthM, lanes: 2, oneway: false, points: [[0, 0], kink] };
  const e2 = { id: 'e2', a: 'n2', b: 'n3', name: 'Test St', kind: 'residential', widthM, lanes: 2, oneway: false, points: [kink, far] };
  const roads = { nodes: [], edges: [e1, e2] };
  const route = makeRoute({ edges: [{ ...e1, width: widthM }, { ...e2, width: widthM }], districts: [] });
  const { cars } = planKerb([-350, -700, 250, 100], { roads, rules: new Map(), degree: new Map([['n1', 1], ['n2', 2], ['n3', 1]]), ground: () => 0 });
  return { route, cars };
}

/** The guided cab from the start to past the bend at the free cruise: the curb-parked cars it touched and the most it went right of its lane. */
function drive(route, cars) {
  const kerb = createKerbCars();
  const circles = (c) => {
    const fx = Math.sin(c.angle), fz = Math.cos(c.angle), along = c.half - c.r, body = kerb.body(c);
    return [-along, 0, along].map((a) => ({ x: c.x + fx * a, z: c.z + fz * a, r: c.r, person: false, body }));
  };
  let car = { ...spawnCab(flat, route, 20) }, wide = 0, slowest = Infinity, end = 0;
  const touched = new Set();
  for (let t = 0; t < 60 * 40; t++) {
    const pos = route.nearest(car.x, car.z);
    end = pos.s;
    if (pos.s > 420) break;
    if (pos.s > 250) { wide = Math.max(wide, pos.d - route.lane(pos.s)); slowest = Math.min(slowest, car.speed); }
    const input = tourInput(route, car, pos, null, CRUISE, route.lane(pos.s));
    const contacts = [];
    car = advanceCab(flat, car, input, cars.filter((c) => Math.abs(c.z - car.z) < 14 && Math.abs(c.x - car.x) < 14).flatMap(circles), contacts);
    for (const k of contacts) touched.add(k.key);
    kerb.hit(contacts);
  }
  return { touched: touched.size, wide, speed: car.speed, slowest, end };
}

for (const bend of [0.08, 0.12, 0.16, 0.19, 0.3]) {
  test(`the guided cab takes a ${bend} rad bend of a parked street in its lane at the free cruise`, () => {
    const { route, cars } = bentStreet(bend);
    assert(cars.length > 20, 'the street has its parked rows');
    const r = drive(route, cars);
    // (a cab that stops short of the bend touches nothing: it must have come through it)
    assert(r.end > 420, `the cab stopped ${r.end.toFixed(0)} m along, short of 420 m past the bend`);
    assert.equal(r.touched, 0, `it struck ${r.touched} parked car(s), ${r.wide.toFixed(2)} m right of its lane at most`);
    assert(r.wide < 0.6, `${r.wide.toFixed(2)} m right of its lane`);
  });
}

test('in the middle lane of an arterial the guided cab keeps its speed through a slight bend', () => {
  // The slight-bend limit is for a lane beside the parked row. With it on every street, the cab slowed from 23 m/s
  // to 15.6 m/s for each 0.08 rad bend of the Embarcadero (three lanes one way, 14.7 m: 3.5 m to spare each side),
  // and suspension-ride.spec-node.mjs "route B ... at 50 mph" failed.
  const kink = [0, -300], far = [-Math.sin(0.08) * 300, -300 - Math.cos(0.08) * 300];
  const edge = (id, points) => ({ id, name: 'Test Blvd', width: 14.7, lanes: 3, oneway: true, points });
  const route = makeRoute({ edges: [edge('a1', [[0, 0], kink]), edge('a2', [kink, far])], districts: [] });
  assert.equal(besideParkedRow(route, 300, route.lane(300)), false, 'the middle lane has room');
  assert.equal(besideParkedRow(route, 300, 3.5), true, 'the curb lane is beside the row');
  const r = drive(route, []);
  assert(r.slowest > 22, `it slowed to ${r.slowest.toFixed(1)} m/s`);
  // (0.71 m at 60 mph, with 3.5 m to spare)
  assert(Math.abs(r.wide) < 0.8, `${r.wide.toFixed(2)} m right of its lane`);
  // The 11 m street of the tests above: the lane is beside the row, and the cab slows.
  const street = bentStreet(0.08);
  assert.equal(besideParkedRow(street.route, 300, street.route.lane(300)), true);
  assert(drive(street.route, street.cars).slowest < 17);
});
