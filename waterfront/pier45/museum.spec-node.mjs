import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as T from 'three';
import { segmentCrossesWall } from '../../src/sim/boundary.ts';
import { stepFoot } from '../../src/sim/foot.ts';
import { prepareWorld } from '../world.mjs';
import { wharfHeight } from '../fishermans-wharf/sites.mjs';
import { addPier45Museum, museumFootHeight, museumFootObstacles, museumFootWorld } from './museum.js';

const hinge = [-2070.125, -1647.375],
  head = [-2061.75, -1657.625];

test('the public museum ramp crosses the waterfront barrier on foot while vehicles retain the original quay', () => {
  const dir = new URL('../../public/tiles/sf/', import.meta.url);
  const file = (name) => readFileSync(new URL(name, dir));
  const json = (name) => JSON.parse(file(name));
  const { world } = prepareWorld(file(json('manifest.json').worldColliders), json('roads.json'), json('boundary.json'));
  const pedestrians = museumFootWorld(world);
  assert.equal(segmentCrossesWall(world.walls, ...hinge, ...head), true);
  assert.equal(segmentCrossesWall(pedestrians.walls, ...hinge, ...head), false);
  // The same shore segment still forms a barrier just outside the ramp.
  assert.equal(segmentCrossesWall(pedestrians.walls, hinge[0] + 2, hinge[1] + 2, head[0] + 2, head[1] + 2), true);
  assert.equal(museumFootHeight(-2054.5, -1650.2), null); // raised solid sail
  assert.equal(museumFootHeight(-2056, -1663), null); // open water beside hull
  const support = (x, z) => museumFootHeight(x, z) ?? wharfHeight(x, z);
  let state = {
    x: hinge[0] - 0.75,
    z: hinge[1] + 0.85,
    y: 1.55,
    heading: 0,
    speed: 0,
    sprint: false,
    vy: 0,
    grounded: true,
    dodge: null,
  };
  const corner = [-2061.31, -1658.14],
    side = [-2063.95, -1660.36],
    aft = [-2070.48, -1664.46];
  for (const [x, z] of [head, corner, side, aft, side, corner, head, hinge]) {
    state.heading = Math.atan2(x - state.x, state.z - z);
    for (let i = 0; i < 500 && Math.hypot(state.x - x, state.z - z) > 0.08; i++) {
      const boxes = museumFootObstacles(state).map((o) => ({ ...o.body.box, x: o.x, z: o.z }));
      state = stepFoot(pedestrians, state, { throttle: 0.8, steer: 0, brake: 0, actions: 0 }, boxes, [], support);
      assert.equal(state.grounded, true);
    }
    assert.ok(Math.hypot(state.x - x, state.z - z) < 0.09);
  }
  assert.ok(Math.abs(state.y - 1.55) < 0.02);
});

test('the museum keeps its silhouette through the distance switch and uses a single combined mesh at each range', () => {
  const ship = addPier45Museum(new T.Scene(), 0),
    eye = new T.PerspectiveCamera();
  assert.equal(ship.levels.length, 3);
  for (const [distance, expected] of [
    [40, 0],
    [295, 1],
    [277, 1],
    [245, 0],
    [3100, 2],
  ]) {
    eye.position.set(ship.position.x + distance, ship.position.y, ship.position.z);
    eye.updateMatrixWorld();
    ship.updateMatrixWorld();
    ship.update(eye);
    assert.equal(ship.getCurrentLevel(), expected);
  }
  for (const level of ship.levels.slice(0, 2)) {
    assert.equal(level.object.isMesh, true);
    const g = level.object.geometry;
    g.computeBoundingBox();
    assert.ok(g.boundingBox.max.z - g.boundingBox.min.z > 95);
    assert.ok(g.boundingBox.max.y > 13 && g.boundingBox.max.y < 14);
    assert.ok(g.attributes.uv.array.every(Number.isFinite));
  }
});
