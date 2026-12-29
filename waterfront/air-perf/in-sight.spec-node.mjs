import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { buildWorld } from '../../src/sim/world.ts';
import { createSight, tops } from './in-sight.mjs';
import { isMissed } from './look-around.js';
import { phase } from './ready.js';

/** Flat ground at 0 of 2 by 2 km, and houses: [x0, z0, x1, z1, height]. */
const town = (houses) => buildWorld([{ schemaVersion: 1, tileId: 'town', origin: [0, 0], groundY: 0, boundsMin: [-1000, 0, -1000], boundsMax: [1000, 200, 1000],
  ground: { x0: -1000, z0: -1000, cellSizeM: 50, nx: 41, nz: 41, heights: new Array(41 * 41).fill(0) },
  buildings: houses.map(([x0, z0, x1, z1, topY], i) => ({ id: 'house-' + i, baseY: 0, topY, footprint: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] })) }]);
const camera = (x = 0, y = 3) => { const c = new T.PerspectiveCamera(56, 1.6, .15, 14000); c.position.set(x, y, 0); c.updateMatrixWorld(); return c; };
const house = (x, z, w, h, l = w) => { const m = new T.Mesh(new T.BoxGeometry(w, h, l), new T.MeshBasicMaterial()); m.position.set(x, h / 2, z); m.updateMatrixWorld(); m.geometry.computeBoundingSphere(); return m; };

test('a row of houses hides what stands behind it, and not what is higher or beside it', () => {
  const world = town([[-40, -80, 40, -60, 15]]), sees = createSight(world), eye = camera();
  assert.equal(sees(house(0, -200, 20, 12), eye), false);
  assert.equal(sees(house(0, -200, 20, 90), eye), true, 'a tower over the roofs');
  assert.equal(sees(house(0, -50, 20, 12), eye), true, 'in front of them');
  assert.equal(sees(house(170, -230, 20, 12), eye), true, 'past their end');
});

test('the walls of a thing do not hide the thing', () => {
  const world = town([[-10, -120, 10, -100, 12]]), sees = createSight(world);
  assert.equal(sees(house(0, -110, 20, 12), camera()), true);
});

test('one shape that reaches far to both sides counts when any part of it can be seen', () => {
  const world = town([[-40, -80, 40, -60, 15]]), sees = createSight(world), eye = camera();
  const row = new T.InstancedMesh(new T.BoxGeometry(4, 6, 4), new T.MeshBasicMaterial(), 3), hidden = new T.InstancedMesh(row.geometry, row.material, 3);
  for (const [i, x] of [-20, 0, 180].entries()) row.setMatrixAt(i, new T.Matrix4().makeTranslation(x, 3, -230));
  for (const [i, x] of [-20, 0, 20].entries()) hidden.setMatrixAt(i, new T.Matrix4().makeTranslation(x, 3, -230));
  assert.equal(sees(row, eye), true);
  assert.equal(sees(hidden, eye), false);
});

test('the answer is asked anew once the camera stands somewhere else', () => {
  const world = town([[-40, -80, 40, -60, 15]]), sees = createSight(world), shed = house(0, -200, 20, 12);
  assert.equal(sees(shed, camera(0)), false);
  assert.equal(sees(shed, camera(1)), false);
  assert.equal(sees(shed, camera(0, 80)), true);
});

test('places outside of the picture or too far away do not count, and a shape without numbers says so', () => {
  const eye = camera();
  assert.equal(tops(house(0, 100, 20, 12), eye).length, 0, 'behind the camera');
  assert.equal(tops(house(0, -300, 20, 12), eye, 200).length, 0);
  assert.ok(tops(house(0, -300, 20, 12), eye).length > 0);
  const gone = house(0, -100, 20, 12); gone.geometry = new T.BufferGeometry();
  assert.equal(tops(gone, eye), null);
  assert.equal(createSight(town([]))(gone, eye), true);
});

test('what houses hide is not missed, unless it is close or a landmark of the start', () => {
  const world = town([[-40, -80, 40, -60, 15]]), eye = camera(), shed = house(0, -200, 20, 12), near = house(0, -45, 20, 12), was = { ...phase };
  try {
    phase.inSight = createSight(world);
    phase.landmarks = (id) => ({ tower: true, hall: false })[id];
    assert.equal(isMissed(shed, eye), false);
    assert.equal(isMissed(near, eye), true);
    const named = (name, m) => { const g = new T.Group(); g.name = name; g.add(m); return m; };
    assert.equal(isMissed(named('landmark:tower', house(0, -200, 20, 12)), eye), true, 'the start shows it');
    assert.equal(isMissed(named('landmark-light:hall', house(0, -200, 20, 90)), eye), false, 'the start does not show it');
    assert.equal(isMissed(named('landmark:fort', house(0, -900, 90, 300)), eye), true, 'none of the list, over the roofs');
    assert.equal(isMissed(named('landmark:fort', house(0, -900, 90, 20)), eye), false, 'none of the list, hidden');
  } finally { delete phase.inSight; delete phase.landmarks; Object.assign(phase, was); }
});
