import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRoute } from './route.mjs';
import { createTourPassing } from './tour-traffic.mjs';
import { advanceCab, guidedCurb, spawnCab, tourInput, DT } from './journey.mjs';
import { curbMergeBlocked, followingSpeed } from './traffic.mjs';
import { buildWorld } from '../src/sim/world.ts';

const street = { oneway: true, lanes: 3, width: 12, points: [[0, 0], [0, -620]] };
const routeOf = (...edges) => makeRoute({edges, districts: []});
const vehicle = (id, pos, speed) => ({id, state: {...pos, speed}, model: {totalWidthM: 1.96, lengthM: 4.65}});

test('the cab passes a moving car with clearance and merges back under normal wheel and brake control', () => {
  const route = routeOf(street), flat = buildWorld([]), passing = createTourPassing();
  let car = {...spawnCab(flat, route, 30), speed: 16};
  let minGap = Infinity, merged = false;
  const lead = vehicle('slow car', route.at(60), 7);
  for (let t = 0; t < 1000; t++) {
    const pos = route.nearest(car.x, car.z);
    const lane = passing.update(route, pos, car, [lead], [], [], null, DT);
    const input = tourInput(route, car, pos, null, followingSpeed(car, [lead], 23.8), lane);
    car = advanceCab(flat, car, input);
    lead.state.z -= lead.state.speed * DT;
    if (Math.abs(car.z - lead.state.z) < 5) minGap = Math.min(minGap, Math.abs(car.x - lead.state.x));
    if (passing.info().completed && Math.abs(car.x) < .35 && car.z < lead.state.z - 10) merged = true;
  }
  assert(Number.isFinite(minGap) && minGap > 2.5, 'centre-to-centre lateral clearance: '+minGap);
  assert(merged);
  assert.equal(passing.info().completed, 1);
});

test('stays in lane for crossing pedestrians, merging traffic, a narrowing, oncoming lanes and near pickups', () => {
  function firstDecision(edges, setup = () => ({})) {
    const route = routeOf(...edges), home = route.lane(30), car = {...route.at(30, home), speed: 13};
    const {people = [], neighbors = [], parked = [], stop = null} = setup(route);
    const passing = createTourPassing(), lead = vehicle('slow car', route.at(54, home), 6);
    passing.update(route, route.nearest(car.x, car.z), car, [lead, ...neighbors], parked, people, stop, DT);
    return passing.info();
  }
  assert.equal(firstDecision([street], r => ({people:[{...r.at(50, -2.5), heading:Math.PI / 2, v:1.6}]})).vehicle, null);
  assert.equal(firstDecision([street], r => ({neighbors: [vehicle('closing fast',r.at(15, -3.5),24)], parked:[vehicle('parked',r.at(53, 3.5),0)]})).vehicle, null);
  assert.equal(firstDecision([{...street, points:[[0,0],[0,-68]]},{...street, lanes:1, width:5, points:[[0,-68],[0,-250]]}]).vehicle,null);
  assert.equal(firstDecision([{...street, lanes:2, oneway:false}]).vehicle, null);
  assert.equal(firstDecision([street],r=>({stop:r.at(65)})).vehicle, null);
  assert.equal(firstDecision([{...street, lanes:4, oneway:false, width:14}]).vehicle, 'slow car');
});

test('a guided fare has a straight approach and departure on the correct curb', () => {
  const route = routeOf({...street, points:[[0,0],[0,-70],[240,-70]]});
  assert(guidedCurb(route, route.at(47,4)));
  assert(!guidedCurb(route, route.at(63,4)));
  assert(!guidedCurb(route, route.at(45,-4)));
  const wrong = route.at(45,4);
  wrong.heading += Math.PI;
  assert(!guidedCurb(route, wrong));
});

test('a cab pulling away from a curb yields to a queued or closing car in the travel lane', () => {
  const route = routeOf({...street, oneway:false, lanes:4, width:18});
  const curb = route.at(120,6.4), lane = route.lane(curb.s);
  const car = {...curb, heading:curb.heading + .58, speed:0};
  const pos = route.nearest(car.x,car.z);
  const light = {...route.at(125,lane), kind:'signal'};
  const blocked = (traffic,stop=light) => curbMergeBlocked(route,pos,car,lane,stop,traffic);
  assert(blocked([vehicle('queue',route.at(124,lane),0)]));
  assert(blocked([vehicle('approaching',route.at(98,lane),12)]));
  assert.equal(blocked([vehicle('clear ahead',route.at(136,lane),8)]),false);
  assert.equal(blocked([vehicle('other lane',route.at(124,lane+3.5),0)]),false);
  assert.equal(blocked([vehicle('queue',route.at(124,lane),0)],curb),false);
});
