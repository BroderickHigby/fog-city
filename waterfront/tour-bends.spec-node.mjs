// Ride Along's driver (journey.mjs tourInput) slows for a slight bend as well as for a corner, so it stays
// in its lane and clear of the parked row. Before, a bend under 0.2 rad over 11 m set no speed limit at all:
// the cab took it at the free cruise of 23.8 m/s (main.js pedestrianSpeedLimit), ran wide and struck the first
// curb-parked car past the bend. (2026-12-14 playthrough bots, Ride along from Lincoln Boulevard: Ralston Ave at
// x -7225, z -614, a 0.16 rad bend, 19 m/s into a parked SUV; Kobbe Ave at x -6733, z -302, 20 m/s. $8 each.)
// LC_ALL=C node --test waterfront/tour-bends.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRoute } from './route.mjs';
import { spawnCab, advanceCab, tourInput, DT } from './journey.mjs';
import { planKerb } from './street-life/plan.mjs';
import { createKerbCars } from './street-life/kerb-cars.mjs';
import { buildWorld } from '../src/sim/world.ts';

const flat = buildWorld([]);
const CRUISE = 23.8; // (Ride Along's free cruise: main.js pedestrianSpeedLimit(car, people, 23.8))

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
  let car = { ...spawnCab(flat, route, 20) }, wide = 0;
  const touched = new Set();
  for (let t = 0; t < 60 * 40; t++) {
    const pos = route.nearest(car.x, car.z);
    if (pos.s > 420) break;
    if (pos.s > 250) wide = Math.max(wide, pos.d - route.lane(pos.s));
    const input = tourInput(route, car, pos, null, CRUISE, route.lane(pos.s));
    const contacts = [];
    car = advanceCab(flat, car, input, cars.filter((c) => Math.abs(c.z - car.z) < 14 && Math.abs(c.x - car.x) < 14).flatMap(circles), contacts);
    for (const k of contacts) touched.add(k.key);
    kerb.hit(contacts);
  }
  return { touched: touched.size, wide, speed: car.speed };
}

for (const bend of [0.08, 0.12, 0.16, 0.19, 0.3]) {
  test(`the guided cab takes a ${bend} rad bend of a parked street in its lane at the free cruise`, () => {
    const { route, cars } = bentStreet(bend);
    assert(cars.length > 20, 'the street has its parked rows');
    const r = drive(route, cars);
    assert.equal(r.touched, 0, `it struck ${r.touched} parked car(s), ${r.wide.toFixed(2)} m right of its lane at most`);
    assert(r.wide < 0.6, `${r.wide.toFixed(2)} m right of its lane`);
  });
}
