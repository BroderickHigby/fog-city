import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { LOOP, TOWER, STATUE, stallLines, addCoitPlaza } from './plaza.js';

function distanceToLoop(x, z) {
  let best = Infinity;
  for (let i = 1; i < LOOP.length; i++) {
    const [ax, az] = LOOP[i - 1], [bx, bz] = LOOP[i], dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

test('parking stalls are painted on the tower side of the loop, inside the carriageway', () => {
  const lines = stallLines();
  assert.ok(lines.length >= 20, `only ${lines.length} stalls`);
  for (const [a, b] of lines) {
    for (const [x, z] of [a, b]) assert.ok(distanceToLoop(x, z) <= 5.5, 'stall line leaves the road');
    // The kerb end is nearer the tower than the lane end.
    assert.ok(Math.hypot(b[0] - TOWER[0], b[1] - TOWER[1]) < Math.hypot(a[0] - TOWER[0], a[1] - TOWER[1]));
  }
});

test('the Columbus statue stands in the plaza, off the road and clear of the tower base', () => {
  assert.ok(distanceToLoop(STATUE.x, STATUE.z) > 7);
  assert.ok(Math.hypot(STATUE.x - TOWER[0], STATUE.z - TOWER[1]) > 16);
});

test('the plaza waits for the hilltop ground before it builds', () => {
  const added = [];
  let height = 0;
  const scene = { add: (m) => added.push(m) };
  const state = addCoitPlaza(scene, () => height);
  assert.equal(state.mesh, null);
  height = 91.4;
  const ready = addCoitPlaza(scene, () => height);
  assert.ok(ready.mesh && added.includes(ready.mesh));
});

import { stalls, parkedInStalls, visitors, telescopes, SHOW_STATUE } from './plaza.js';
import { detailHeights, isTowerConcrete, DETAIL_REPEAT } from './tower-detail.js';
import crowns from './crowns.json' with { type: 'json' };

test('cars stand in about two thirds of the stalls, nose to the kerb', () => {
  const all = stalls(), parked = parkedInStalls();
  assert.ok(all.length >= 40, `only ${all.length} stalls`);
  const share = parked.length / all.length;
  assert.ok(share > .55 && share < .78, `share ${share}`);
  for (const c of parked) {
    assert.ok(distanceToLoop(c.x, c.z) < 5.5);
    // The heading points from the lane toward the kerb (the tower side).
    const fx = Math.sin(c.heading), fz = -Math.cos(c.heading);
    assert.ok((TOWER[0] - c.x) * fx + (TOWER[1] - c.z) * fz > 0);
  }
});

test('15 to 25 visitors at the parapet, in the court and on the stair; two telescopes at the parapet', () => {
  const v = visitors(() => 91);
  assert.ok(v.length >= 15 && v.length <= 25, `${v.length} visitors`);
  assert.ok(v.filter((p) => p.y !== undefined).length >= 4, 'people on the stair');
  for (const p of v) assert.ok(Math.hypot(p.x - TOWER[0], p.z - TOWER[1]) > 9, 'inside the tower');
  const t = telescopes();
  assert.equal(t.length, 2);
  for (const s of t) assert.ok(distanceToLoop(s.x, s.z) > 4.5 && distanceToLoop(s.x, s.z) < 6.5);
});

test('the statue figure is one mesh of its own; the flag hides it and keeps the plinth', () => {
  assert.equal(SHOW_STATUE, true);
  for (const show of [true, false]) {
    const added = [];
    const state = addCoitPlaza({ add: (m) => added.push(m) }, () => 91.4, { statue: show, cars: false });
    assert.ok(state.figure && state.mesh.children.includes(state.figure));
    assert.equal(state.figure.visible, show);
    assert.ok(state.mesh.geometry.attributes.position.count > 1000, 'plinth, parapet and telescopes stay');
    assert.ok(state.visitors && added.includes(state.visitors));
  }
});

function visibleCars(group, suffix) {
  return group.children.reduce((n, m) =>
    n + (m.visible && m.name.endsWith(suffix) ? m.count : 0), 0);
}

test('Coit parking streams once on approach, uses the current eye and preserves all occupants', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const calls = [];
  const part = name => new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial({name}));
  const state = addCoitPlaza(new T.Scene(), () => 91.4, {
    async loadVehicle(id) {
      calls.push(id);
      await gate;
      return new T.Group().add(part('paint'), part('glass'));
    },
    async loadVehicleFar() { return part('distant'); },
  });
  const at = d => state.update({x: TOWER[0] + d, y: 95, z: TOWER[1]});
  const count = suffix => visibleCars(state.cars, suffix);
  const stalls = parkedInStalls();
  state.update({x: 84, y: 4, z: 151});
  assert.equal(calls.length, 0);
  assert.equal(state.cars.visible, false);
  assert.equal(state.cars.children.length, 0);
  at(680);
  assert.equal(calls.length, 1, 'start before the reveal');
  at(25);
  assert.equal(state.cars.visible, false, 'no partially built batches');
  at(800);
  release();
  await state.carsReady;
  assert.equal(state.cars.visible, false, 'left while the lot was loading');
  at(680);
  assert.equal(state.cars.visible, false);
  at(600);
  assert.equal(state.cars.visible, true);
  assert.equal(count(':far'), stalls.length);
  assert.equal(count(':paint'), 0);
  at(680);
  assert.equal(state.cars.visible, true, 'no flicker inside the transition band');
  at(701);
  assert.equal(state.cars.visible, false);
  at(0);
  assert.equal(state.cars.visible, true);
  assert.equal(count(':far'), 0);
  assert.equal(count(':paint'), stalls.length);
  assert.equal(count(':rest'), stalls.length);
  assert.deepEqual(calls, [...new Set(stalls.map(c => c.model))]);
});

test('zooming straight down over Coit streams and tiers cars by height above the hilltop', async () => {
  const hill = 91.4;
  const part = name => new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial({name}));
  const state = addCoitPlaza(new T.Scene(), () => hill, {
    loadVehicle: async () => new T.Group().add(part('paint'), part('glass')),
    loadVehicleFar: async () => part('distant'),
  });
  const above = height => state.update({x: TOWER[0], y: hill + height, z: TOWER[1]});
  const total = parkedInStalls().length;
  above(701);
  assert.equal(state.carsReady, null, 'no loading high overhead');
  above(680);
  assert.ok(state.carsReady, 'prewarm relative to the hilltop');
  above(701);
  await state.carsReady;
  above(680);
  assert.equal(state.cars.visible, false);
  above(650);
  assert.equal(state.cars.visible, true);
  assert.equal(visibleCars(state.cars, ':far'), total);
  above(701);
  assert.equal(state.cars.visible, false, 'zooming away hides the lot');
  above(0);
  assert.equal(state.cars.visible, true);
  assert.equal(visibleCars(state.cars, ':paint'), total);
  above(120);
  assert.equal(visibleCars(state.cars, ':far'), total);
  state.update({x: TOWER[0], z: TOWER[1]});
  assert.equal(visibleCars(state.cars, ':paint'), total, 'a missing eye height preserves horizontal distance');
});

test('a direct Coit visit still gets full cars without a separate distance model', async () => {
  const state = addCoitPlaza(new T.Scene(), () => 91.4, {
    loadVehicle: async () => new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial({name: 'paint'})),
  });
  const eye = {x: TOWER[0], y: 92, z: TOWER[1]};
  state.update(eye);
  await state.carsReady;
  state.update(eye);
  assert.ok(state.cars.visible);
  const bodies = state.cars.children.filter(m => m.name.endsWith(':paint'));
  assert.equal(bodies.reduce((n, m) => n + m.count, 0), parkedInStalls().length);
  assert.ok(!state.cars.children.some(m => m.name.endsWith(':far')));
});

test('Pioneer Park round the tower is conifers (cypress and pine)', () => {
  assert.deepEqual(crowns.forms, ['conifer', 'conifer']);
});

test('the close-up concrete detail tiles once per flute and holds grain, pits and cracks', () => {
  assert.equal(DETAIL_REPEAT[0], 24);
  const h = detailHeights();
  const mean = h.reduce((a, b) => a + b, 0) / h.length;
  assert.ok(mean > .4 && mean < .6, `mean ${mean}`);
  assert.ok(Math.min(...h) < .25, 'no dark pits or cracks');
  assert.ok(isTowerConcrete({ map: { name: 'coit-board-formed-concrete' } }));
  assert.ok(!isTowerConcrete({ map: { name: 'city-hall-stone' } }));
});


test('Coit Tower far tier: wanted past 700 m, kept to 650 m, never at 650 m or nearer', async () => {
  const { wantFar, FAR_FROM_M, FAR_TO_M } = await import('./far.mjs');
  assert.ok(FAR_FROM_M < 800 && FAR_TO_M < FAR_FROM_M);
  assert.equal(wantFar(false, 800), true);
  assert.equal(wantFar(false, 690), false);
  assert.equal(wantFar(true, 690), true);
  assert.equal(wantFar(true, 640), false);
});

test('the far tier swaps the landmark for its light model by distance', async () => {
  const added = [];
  const root = { name: 'landmark:coit-tower', visible: true, position: { x: -1070, y: 80, z: -769 } };
  const scene = { add: (m) => added.push(m), getObjectByName: (n) => (n === root.name ? root : null) };
  const state = addCoitPlaza(scene, () => 0);
  state.update({ x: -1070, y: 120, z: -400 });
  assert.equal(root.visible, true, 'near: the full model');
  assert.equal(state.far.useFar, false);
  state.far.far = { visible: false }; state.far.deps = { night: { value: 0 }, lightIntensity: () => 0 }; // (a loaded far tier)
  state.update({ x: -1070, y: 400, z: 30 });
  assert.equal(state.far.useFar, true);
  assert.equal(root.visible, false); assert.equal(state.far.far.visible, true);
});
