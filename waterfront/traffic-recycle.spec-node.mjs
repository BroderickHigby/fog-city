// Traffic that reaches the end of its street parks there; unseen, it starts its street again, so the
// city does not fill up with cars standing in the road with nowhere left to go (owner, 2026-12-03:
// "random cars in the middle of the road everywhere that aren't moving").
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareStreetDetail, prepareWorld } from './world.mjs';
import { makeIntersections } from './intersections.mjs';
import { createTraffic, ACTIVE_RANGE } from './traffic.mjs';

const read = (f) => fs.readFileSync(new URL('../public/tiles/sf/' + f, import.meta.url));
const { route, world, roads } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
const file = (n) => JSON.parse(read(n + '.json'));
const { furniture, markings } = prepareStreetDetail({ furniture: file('street-furniture'), markings: file('street-markings'), signs: file('street-signs') });
const intersections = makeIntersections(roads, file('signals'), markings, furniture);

test('every traffic car keeps driving its street over four minutes: none stands still for half a minute', () => {
  const traffic = createTraffic(world, route, roads, intersections);
  const far = { x: 1e6, z: 1e6 }, still = new Map();
  let longest = 0, worst = null;
  for (let tick = 1; tick <= 60 * 240; tick++) {
    for (const v of traffic.vehicles) v.active = true;
    traffic.update([], far, tick);
    for (const v of traffic.vehicles) {
      const n = Math.abs(v.state.speed) < 0.3 ? (still.get(v.id) ?? 0) + 1 : 0;
      still.set(v.id, n);
      if (n > longest) { longest = n; worst = v.id; }
    }
  }
  assert(longest < 60 * 30, `${worst} stood still ${(longest / 60).toFixed(0)} s`);
});

test('a parked car the player can see stays parked; it restarts only once out of sight', () => {
  const traffic = createTraffic(world, route, roads, intersections);
  const v = traffic.vehicles.find((x) => x.kind === 'neighborhood');
  const stop = v.path.length - 17, p = v.path.at(stop, v.path.lane(stop));
  Object.assign(v, { state: { ...v.state, x: p.x, z: p.z, heading: p.heading, speed: 0 }, parked: 60, active: true });
  const watcher = { x: p.x + 40, z: p.z };
  traffic.update([], watcher, 1);
  assert(Math.hypot(v.state.x - p.x, v.state.z - p.z) < 3, 'a car in view must not vanish');
  const away = { x: p.x + 5000, z: p.z + 5000 };
  traffic.update([], away, 2);
  const s = v.path.nearest(v.state.x, v.state.z).s;
  assert(Math.abs(s - v.start) < 3 && v.state.speed > 5, 'restarted at its street start, at speed');
  assert(ACTIVE_RANGE >= 310, 'simulated as far as traffic is drawn (traffic-view.js)');
});

test('a car the player drove away from before it had stood long still restarts its street', () => {
  const traffic = createTraffic(world, route, roads, intersections);
  const v = traffic.vehicles.find((x) => x.kind === 'neighborhood');
  const stop = v.path.length - 17, p = v.path.at(stop, v.path.lane(stop));
  Object.assign(v, { state: { ...v.state, x: p.x, z: p.z, heading: p.heading, speed: 0 }, parked: 5 });
  const away = { x: p.x + 5000, z: p.z + 5000 };
  for (let tick = 1; tick <= 60 * 20; tick++) { traffic.nearby(away); traffic.update([], away, tick); }
  assert.equal(v.active, false);
  const s = v.path.nearest(v.state.x, v.state.z).s;
  assert(Math.abs(s - v.start) < 3, 'restarted at its street start');
});
