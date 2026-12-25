// Pass or fail for every building the player can walk into. Each house of ./houses.mjs is held to all of these;
// a new house needs no test of its own for them (walk-in-<id>.spec-node.mjs).
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { PerspectiveCamera } from 'three';
import { FOOT, makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { circleBlocked, circleBlockedBand, meshGroundHeight, ROOF_STEP_M } from '../../src/sim/world.ts';
import { createChase } from '../chase.js';
import { PACE } from '../on-foot.js';
import { cameraRig, STREET_RIG } from './camera.mjs';

const GO = { steer: 0, throttle: 1, brake: 0, actions: 0 }, DT = 1 / 60;
/** The player's own two paces (waterfront/on-foot.js): the run with no key, and the sprint with Shift. */
const RUN = { ...GO, throttle: PACE.run / FOOT.walk }, SPRINT = { ...GO, throttle: PACE.sprint / FOOT.sprint, brake: 1 };
const file = (path) => new URL('../../' + path, import.meta.url);

export function walkInEvals(test, house, { cars, feet, roads }) {
  const { id, plan, toWorld, toPlan } = house, floor = house.floor(cars), base = house.ground ?? meshGroundHeight(cars, house.at.x, house.at.z);
  const from = (u, v) => { const [x, z] = toWorld(u, v); return makeFoot(x, floor(x, z) ?? meshGroundHeight(cars, x, z), z, 0); };
  const inside = (p) => house.insideAt(...toPlan(p.x, p.z), p.y - base);
  /** Walk with the real step of the game, doors and all. */
  function walk(p, stops, doors, each = () => {}, pace = GO, close = .12) {
    for (const [u, v] of stops) {
      const [x, z] = toWorld(u, v);
      let tick = 0;
      for (; tick < 4000 && Math.hypot(x - p.x, z - p.z) > close; tick++) {
        p = { ...p, heading: Math.atan2(x - p.x, p.z - z) };
        doors?.step(DT, [p]);
        p = stepFoot(feet, p, pace, [], doors?.nearby(p) ?? [], floor);
        each(p);
      }
      assert.ok(Math.hypot(x - p.x, z - p.z) <= close + .01, `${id}: cannot reach ${[u, v]}, stands at ${toPlan(p.x, p.z).map((n) => n.toFixed(2))}`);
    }
    return p;
  }

  test(`${id}: from the street through the door, into every room and out again`, () => {
    const doors = house.createDoors(() => {}), seen = new Set();
    let was = null;
    const p = walk(from(...plan.tour[0]), plan.tour.slice(1), doors, (p) => {
      const [u, v] = toPlan(p.x, p.z);
      for (const [name, ring] of Object.entries(house.rooms)) if (p.y - base < plan.floor + 1 && house.inRoom(ring, u, v)) seen.add(name);
      if (inside(p)) assert.ok(Math.abs(p.y - floor(p.x, p.z, p.y)) < .02, `off the floor at ${[u, v]}`);
      if (was !== null) assert.ok(Math.abs(p.y - was) < .36, `a jolt of ${p.y - was} at ${[u, v]}`);
      was = p.y;
    });
    assert.deepEqual([...seen].sort(), Object.keys(house.rooms).sort(), 'every room');
    assert.ok(!inside(p), 'and back in the open');
  });

  for (const [name, pace, close] of [['run', RUN, .3], ['sprint', SPRINT, .4]]) test(`${id}: the same way at the player's ${name}, doors and all`, () => {
    const p = walk(from(...plan.tour[0]), plan.tour.slice(1), house.createDoors(() => {}), () => {}, pace, close);
    assert.ok(!house.inside(...toPlan(p.x, p.z)), 'and back in the open');
  });

  for (const [k, [name, pace]] of [['runner', GO], ['player at a run', RUN], ['player at a sprint', SPRINT]].entries()) test(`${id}: a ${name} who tries every direction leaves only through a door`, () => {
    let seed = 7 + k; // (each its own directions)
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const free = ({ x, y, z }) => !circleBlockedBand(feet, x, z, .2, y + ROOF_STEP_M, y + 1.6); // (a stop on a flight of stairs has the ground floor inside the flight)
    for (const [u, v] of plan.tour.filter((q) => house.inside(...q) && free(from(...q)))) for (let run = 0; run < 5; run++) {
      let p = from(u, v);
      for (let tick = 0; tick < 900; tick++) {
        if (tick % 90 === 0) p = { ...p, heading: random() * 6.283 };
        if (k && p.grounded) p = { ...p, speed: k === 1 ? PACE.run : PACE.sprint }; // (the player pushes on along a wall with all his pace: on-foot.js)
        p = stepFoot(feet, p, { ...pace, actions: tick % 70 < 3 ? 1 : 0 }, [], [], floor);
        const [a, b] = toPlan(p.x, p.z);
        if (!inside(p)) { assert.ok(house.doors.some((d) => house.inDoorway(d, a, b, .6)), `through a wall at ${[a, b]}`); break; }
        assert.ok(p.y < (floor(p.x, p.z, p.y) ?? base) + 1.6, `on top of something at ${[a, b, p.y - base]}`);
      }
    }
  });

  test(`${id}: cars stay outside, and no lane is changed`, () => {
    for (const [u, v] of plan.tour.filter((q) => house.inside(...q))) assert.ok(circleBlocked(cars, ...toWorld(u, v), 1), `a car could stand at ${[u, v]}`);
    assert.equal(cars.walls, feet.walls);
    let near = 0;
    for (const edge of roads.edges) for (const [x, z] of edge.points) if (house.near(x, z) && house.inside(...toPlan(x, z))) near++;
    assert.equal(near, 0);
  });

  test(`${id}: the floor lies over the ground everywhere, and each step can be climbed`, () => {
    for (let u = -house.reach; u <= house.reach; u += 1) for (let v = -house.reach; v <= house.reach; v += 1) {
      const [x, z] = toWorld(u, v);
      if (!house.inside(...toPlan(x, z))) continue; // (there and back: a point on the very edge of a room can round out of it)
      if (house.dug?.some((ring) => house.inRoom(ring, ...toPlan(x, z)))) continue; // (there the ground is cut away: ground.js)
      const gap = floor(x, z) - meshGroundHeight(cars, x, z) - .095;
      assert.ok(gap > .02, `the lawn comes ${(-gap).toFixed(2)} m through the floor at ${[u, v]}`);
    }
    for (const d of house.doors) {
      const heights = [plan.floor, ...(d.steps ?? []).map(([, h]) => h)];
      const [x, z] = house.outside(d, (d.steps?.at(-1)?.[0] ?? .3) + .3);
      heights.push((feet.walkableGround?.(x, z, base) ?? meshGroundHeight(cars, x, z)) - base);
      for (let k = 1; k < heights.length; k++) assert.ok(Math.abs(heights[k] - heights[k - 1]) < ROOF_STEP_M, `${heights}`);
    }
  });

  test(`${id}: an open door holds nobody in the corner behind it`, () => {
    for (const [k, d] of house.doors.entries()) for (const side of [-1, 1]) {
      const [x, z] = house.outside(d, -1), [bx, bz] = house.outside(d, 0), reach = d.half + .5;
      const l = Math.hypot(bx - x, bz - z), spot = [x + side * reach * (bz - z) / l, z - side * reach * (bx - x) / l], y = floor(...spot);
      if (y === null || y === undefined || !house.insideAt(...toPlan(...spot), y - base) || circleBlockedBand(feet, ...spot, .3, y + ROOF_STEP_M, y + 1.6)) continue; // (no room for a person there)
      const doors = house.createDoors(() => {}), [ox, oz] = house.outside(d, 1.5);
      let p = makeFoot(spot[0], y, spot[1], 0);
      for (let t = 0; t < 90; t++) doors.step(DT, [p]);
      for (let t = 0; t < 360 && Math.hypot(ox - p.x, oz - p.z) > .4; t++) { p = { ...p, heading: Math.atan2(ox - p.x, p.z - oz) }; doors.step(DT, [p]); p = stepFoot(feet, p, RUN, [], doors.nearby(p), floor); }
      assert.ok(Math.hypot(ox - p.x, oz - p.z) <= .4, `held at ${toPlan(p.x, p.z).map((n) => n.toFixed(2))}, door ${k}`);
    }
  });

  test(`${id}: the doors are shut in an empty street, open for a walker and shut behind them`, () => {
    const angles = house.doors.map(() => 0), doors = house.createDoors((k, a) => { angles[k] = a; });
    doors.step(DT, []);
    house.doors.forEach((d, k) => {
      if (!d.half) return;
      assert.equal(angles[k], 0);
      const [x, z] = house.outside(d, 1.2);
      for (let t = 0; t < 90; t++) doors.step(DT, [{ x, z }]);
      assert.ok(angles[k] > 1.3, 'open in a second and a half');
      for (let t = 0; t < 400; t++) doors.step(DT, []);
      assert.equal(angles[k], 0);
    });
  });

  test(`${id}: the camera stays in the house with the walker, over the floor and out of the walls`, () => {
    const camera = new PerspectiveCamera(56, 16 / 9, .1, 900), follow = createChase(camera, feet);
    let ticks = 0, lost = 0, deep = 0;
    walk(from(...plan.tour[0]), plan.tour.slice(1), house.createDoors(() => {}), (p) => {
      const indoors = inside(p);
      cameraRig(follow.rig, STREET_RIG, indoors ? house : null, DT);
      follow(p, DT, ticks === 0, .25);
      ticks++;
      deep = indoors ? deep + 1 : 0;
      if (deep < 90) return;
      const { x, y, z } = camera.position;
      if (!house.insideAt(...toPlan(x, z), p.y - base) || y < p.y + .8 || circleBlockedBand(feet, x, z, .1, y - .1, y + .1)) lost++;
    });
    assert.ok(lost / ticks < .01, `${lost} of ${ticks} pictures from a bad place`);
  });

  test(`${id}: the inside model is there, listed, small, and holds what the door needs`, () => {
    if (!house.model) return; // (made in code)
    const path = 'public/' + house.model;
    assert.ok(existsSync(file(path)), path);
    assert.ok(statSync(file(path)).size <= house.budget.bytes, `${statSync(file(path)).size} bytes`);
    assert.ok(readFileSync(file('waterfront/public-assets.txt'), 'utf8').split('\n').includes(house.model), 'waterfront/public-assets.txt');
  });
}
