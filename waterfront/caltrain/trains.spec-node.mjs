import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CAR_M, CARS, ROUTES, joinWays, measured, timetable, carGeometry, createCaltrainTrains } from './trains.js';
import { createCaltrainYard } from './view.js';

// Caltrain trains at 4th and King (issue: Caltrain trains parked and coming and going).

test('both main-line routes join end to end, from the buffer stops by 4th St out past 16th St', () => {
  for (const ids of Object.values(ROUTES)) {
    const line = joinWays(ids), path = measured(line);
    assert.ok(Math.hypot(line[0][0] + 110, line[0][1] - 2117) < 15, 'starts at the head house buffers');
    assert.ok(line.at(-1)[1] > 3000, 'runs out past 16th St');
    assert.ok(path.length > 1100 && path.length < 1400, `${path.length} m`);
  }
});

test('a running train comes in, stands at the platform, leaves and is away a while', () => {
  const t = timetable(1500, { dwell: 150, away: 90 });
  const noses = Array.from({ length: Math.ceil(t.period) }, (_, s) => t.nose(s));
  assert.equal(noses[0], 1500, 'starts the cycle down the line');
  const standing = noses.filter(n => n === 6).length;
  assert.ok(standing >= 149 && standing <= 152, `${standing} s at the platform`);
  const away = noses.filter(n => n === null).length;
  assert.ok(away >= 89 && away <= 92, `${away} s away`);
  // No jumps: at most top speed (17 m/s) between whole seconds while it is in sight.
  for (let s = 1; s < noses.length; s++) if (noses[s] !== null && noses[s - 1] !== null) assert.ok(Math.abs(noses[s] - noses[s - 1]) <= 17.01, `jump at ${s} s`);
});

test('all the trains cost two draw calls: one cab-car mesh and one car mesh', () => {
  const scene = new THREE.Scene();
  const trains = createCaltrainTrains(scene, { ground: () => 3 });
  const meshes = [];
  scene.traverse(o => { if (o.isMesh) meshes.push(o); });
  assert.equal(meshes.length, 2);
  assert.ok(meshes.every(m => m.isInstancedMesh && m.material === meshes[0].material));
  const n = Object.keys(ROUTES).length + 4;
  assert.equal(trains.cabs.count, 2 * n);
  assert.equal(trains.middles.count, (CARS - 2) * n);
  // A car is a few hundred triangles, not thousands.
  for (const cab of [true, false]) {
    const tris = carGeometry(cab).index ? carGeometry(cab).index.count / 3 : carGeometry(cab).attributes.position.count / 3;
    assert.ok(tris < 600, `${tris} triangles a car`);
  }
});

test('parked trains stand on their tracks at the station; running ones move with the clock', () => {
  const scene = new THREE.Scene();
  const trains = createCaltrainTrains(scene, { ground: () => 3 });
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  const at = (mesh, i) => { mesh.getMatrixAt(i, m); m.decompose(p, q, s); return { x: p.x, y: p.y, z: p.z, scale: Math.hypot(m.elements[0], m.elements[1], m.elements[2]) }; };
  const routes = Object.keys(ROUTES).length;
  for (let k = routes; k < routes + 4; k++) {
    const car = at(trains.cabs, 2 * k);
    assert.ok(Math.abs(car.scale - 1) < 1e-6);
    assert.ok(car.x < 0 && car.x > -560 && car.z > 2090 && car.z < 2600, `parked train ${k} at ${car.x}, ${car.z}`);
    assert.ok(Math.abs(car.y - 3.26) < .01, 'on the rail head');
    // Its cars are one car length apart.
    const last = at(trains.cabs, 2 * k + 1);
    const span = Math.hypot(last.x - car.x, last.z - car.z);
    assert.ok(span > (CARS - 1) * CAR_M - 8 && span < (CARS - 1) * CAR_M + 1, `${span} m from cab to cab`);
  }
  // At the start of its cycle train 0 is coming in; 150 s later it is at the platform; some time it is away.
  const t0 = trains.timetables[0];
  assert.ok(trains.noseAt(0, 0) > 1000);
  const standing = Array.from({ length: 600 }, (_, s) => trains.noseAt(0, s)).filter(n => n === 6).length;
  assert.ok(standing > 100);
  const away = Array.from({ length: Math.ceil(t0.period) }, (_, s) => s).find(s => trains.noseAt(0, s) === null);
  trains.update(away);
  assert.equal(at(trains.cabs, 0).scale, 0, 'hidden while away');
  trains.update(0);
  assert.ok(Math.abs(at(trains.cabs, 0).scale - 1) < 1e-6);
  // The two running trains are half a cycle apart, so one is usually in sight.
  assert.notEqual(trains.noseAt(0, 0), trains.noseAt(1, 0));
});

test('the trains come with the yard and are hidden and still when nobody is near', () => {
  const scene = new THREE.Scene();
  const lazy = createCaltrainYard(scene, { ground: () => 3, drawnHeight: () => 3, roads: { roads: [] } });
  assert.equal(lazy.trains(), null);
  assert.equal(lazy.update({ x: -150, z: 2200 }, 10), true);
  const trains = lazy.trains();
  assert.ok(trains && trains.group.visible);
  lazy.update({ x: 3000, z: -3000 }, 20);
  assert.equal(trains.group.visible, false);
  lazy.update({ x: -150, z: 2200 }, 30);
  assert.equal(trains.group.visible, true);
});
