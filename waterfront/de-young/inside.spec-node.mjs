// The pass or fail tests of the museum's inside (EVALS.md, tests 1 to 10). Written before the building.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import { Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { FOOT, makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { ROOF_STEP_M, circleBlocked, circleBlockedBand, pointInPolygon, surfaceHeight } from '../../src/sim/world.ts';
import { createChase } from '../chase.js';
import { cameraRig, STREET_RIG } from '../interiors/camera.mjs';
import { loadRaceCity } from '../race/field-table.mjs';
import { deYoung } from './house.mjs';
import { APPROACH, DOOR, LIFT, OUTLINE, OUTLINE_UP, ROOMS, STAIR, TOUR, WINDOWS, deYoungWorld, toPlan, toWorld } from './site.mjs';

globalThis.self ??= globalThis; // (the loader asks for it; the pictures themselves are not opened in Node)
const { world: cars } = await loadRaceCity();
const feet = deYoungWorld(cars), holds = deYoung.holds(cars);
const MODEL = new URL('../../public/models/de-young-inside.glb', import.meta.url);
const model = await createTileLoader().parseAsync(new Uint8Array(readFileSync(MODEL)).buffer, '');
model.scene.updateMatrixWorld(true);

const inRoom = (r, u, v, y, slack = 0) => y > r.floor - .3 - slack && y < r.ceiling + slack && pointInPolygon(u, v, r.outline);
/** The rooms (and doorways) that hold a plan point at height y over the ground floor. */
const roomsAt = (u, v, y) => ROOMS.filter(r => inRoom(r, u, v, y));
const planOf = p => { const [u, v] = toPlan(p.x, p.z); return [u, v, p.y - DOOR.floorY]; };
/** In the outline of the building at the ground. */
const inBuilding = (u, v) => pointInPolygon(u, v, OUTLINE);
const HALLS = ROOMS.filter(r => !r.way); // (the rest are the ways between them: places to stand, not rooms)
const free = p => !circleBlockedBand(feet, p.x, p.z, FOOT.radius - .02, p.y + ROOF_STEP_M, p.y + FOOT.height);

/** Walk to each plan point in turn, as a player does: forward held, turning towards it. */
function walk(stops, { sprint = false, each = () => {} } = {}) {
  const [x, z] = toWorld(...stops[0]);
  let p = makeFoot(x, surfaceHeight(feet, x, z, 500), z, 0), ticks = 0;
  const seen = new Set();
  const input = { steer: 0, throttle: 1, brake: sprint ? 1 : 0, actions: 0 };
  for (const [u, v] of stops.slice(1)) {
    const [tx, tz] = toWorld(u, v);
    let left = 60 * 60;
    const gap = () => Math.hypot(tx - p.x, tz - p.z);
    while (gap() > .5 && --left) {
      p.heading = Math.atan2(tx - p.x, p.z - tz);
      p = stepFoot(feet, p, input, [], []);
      ticks++;
      const [a, b, h] = planOf(p);
      for (const r of roomsAt(a, b, h)) seen.add(r.id);
      each(p, a, b, h);
    }
    assert.ok(left, `stuck on the way to ${[u, v]} at ${planOf(p).map(n => n.toFixed(2))}`);
  }
  return { p, seen, ticks };
}

for (const sprint of [false, true]) test(`1. in from the path, through every room and out again, ${sprint ? 'at a sprint' : 'at a jog'}`, () => {
  const { p, seen } = walk([...APPROACH, ...TOUR, ...[...APPROACH].reverse()], { sprint, each: q => assert.ok(free(q), 'in a wall at ' + planOf(q)) });
  const missed = HALLS.filter(r => !r.byLift && !seen.has(r.id)).map(r => r.id);
  assert.deepEqual(missed, []);
  assert.ok(!inBuilding(...toPlan(p.x, p.z)), 'the walk ends in the open air');
});

test('2. the grand staircase takes under 4 s at a sprint, without a stop', () => {
  for (const ends of [[STAIR.foot, STAIR.head], [STAIR.head, STAIR.foot]]) {
    const up = ends[0] === STAIR.foot, dx = ends[1][0] - ends[0][0], dz = ends[1][1] - ends[0][1], n = Math.hypot(dx, dz);
    const [x, z] = toWorld(...ends[0]), [tx, tz] = toWorld(...ends[1]);
    const base = DOOR.floorY + (up ? STAIR.bottom : STAIR.top);
    let p = { ...makeFoot(x, base, z, Math.atan2(tx - x, z - tz)), speed: FOOT.sprint }, ticks = 0;
    while (Math.hypot(tx - p.x, tz - p.z) > .5) {
      const q = stepFoot(feet, p, { steer: 0, throttle: 1, brake: 1, actions: 0 }, [], []);
      assert.ok(Math.hypot(q.x - p.x, q.z - p.z) > .02, 'a stop on the stairs at ' + planOf(q));
      p = q;
      assert.ok(++ticks < 240, 'too slow: ' + planOf(p));
    }
    assert.ok(Math.abs(p.y - DOOR.floorY - (up ? STAIR.top : STAIR.bottom)) < .2, `ends on the right floor (run of ${n.toFixed(1)} m)`);
  }
});

test('3. 60 walkers sprint about for 40 s: the only way out is the front door', () => {
  let seed = 7;
  const random = () => (seed = Math.imul(seed ^ seed >>> 15, 2246822519) + 1013904223 >>> 0) / 4294967296;
  const door = ([u, v]) => Math.hypot(u - DOOR.at[0], v - DOOR.at[1]) < 4;
  for (let k = 0; k < 60; k++) {
    const r = HALLS[k % HALLS.length], c = r.middle, [x, z] = toWorld(...c);
    let p = makeFoot(x, DOOR.floorY + r.floor, z, random() * 7), steer = 0, was = c;
    for (let t = 0; t < 40 * 60; t++) {
      if (t % 40 === 0) steer = random() < .4 ? 0 : random() * 2 - 1;
      p = stepFoot(feet, p, { steer, throttle: 1, brake: 1, actions: 0 }, [], []);
      const [u, v, h] = planOf(p);
      if (!inBuilding(u, v) && !roomsAt(u, v, h).length) { assert.ok(door(was), `out through a wall of ${r.id} at ${was.map(n => n.toFixed(1))}`); break; }
      assert.ok(h > -.1, 'under the floor at ' + [u, v, h]);
      assert.ok(roomsAt(u, v, h).length, `between the rooms at ${[u, v, h].map(n => n.toFixed(2))}`);
      was = [u, v];
    }
  }
});

test('4. for cars the building is as solid as before', () => {
  assert.notEqual(cars, feet);
  for (const r of HALLS) { const [x, z] = toWorld(...r.middle); if (!r.byLift) assert.ok(circleBlocked(cars, x, z, 1), r.id); }
});

test('5. the camera stays in the rooms or in the open air on the whole tour', () => {
  const camera = new PerspectiveCamera(56, 16 / 9, .1, 5000), chase = createChase(camera, feet);
  let first = true, bad = [];
  walk([...APPROACH, ...TOUR, ...[...APPROACH].reverse()], { each: (p, u, v, h) => {
    cameraRig(chase.rig, STREET_RIG, holds(p.x, p.y, p.z) ? deYoung : null, 1 / 60);
    chase({ ...p, lateral: 0 }, 1 / 60, first); first = false;
    const [a, b] = toPlan(camera.position.x, camera.position.z), y = camera.position.y - DOOR.floorY;
    const open = !inBuilding(a, b) || !inBuilding(u, v);
    if (!open && !ROOMS.some(r => pointInPolygon(a, b, r.outline) && y > r.floor + .2 && y < r.ceiling - .1)) bad.push([a, b, y].map(n => +n.toFixed(1)).join(' '));
  } });
  assert.deepEqual([...new Set(bad)].slice(0, 8), []);
});

test('6. from the middle of every room there is no hole to see', () => {
  const ray = new Raycaster(), meshes = [];
  model.scene.traverse(o => { if (o.isMesh) meshes.push(o); });
  for (const r of HALLS) for (const eye of [1.7, 2.6]) for (let i = 0; i < 300; i++) {
    const y = 1 - 2 * (i + .5) / 300, a = i * 2.399963, s = Math.sqrt(1 - y * y);
    const dir = new Vector3(Math.cos(a) * s, y, Math.sin(a) * s);
    ray.set(new Vector3(r.middle[0], r.floor + eye, r.middle[1]), dir);
    const hit = ray.intersectObjects(meshes, false)[0];
    const win = WINDOWS.some(w => through(ray.ray.origin, dir, w, hit?.distance ?? Infinity));
    assert.ok(hit || win, `${r.id}: a hole towards ${dir.toArray().map(n => n.toFixed(2))}`);
    if (!hit || win) continue;
    // The first surface on the line must show its front: a back side is not drawn and reads as a hole.
    const both = backs(meshes, ray)[0];
    assert.ok(both.distance > hit.distance - .02, `${r.id}: the back of ${both.object.material.name} towards ${dir.toArray().map(n => n.toFixed(2))}`);
  }
});
/** Does the line go through window `w` ({ from, to, bottom, top } in the plan) before `far`? */
function through(o, d, w, far) {
  const ex = w.to[0] - w.from[0], ez = w.to[1] - w.from[1], den = d.x * ez - d.z * ex;
  if (Math.abs(den) < 1e-9) return false;
  const wx = w.from[0] - o.x, wz = w.from[1] - o.z, t = (wx * ez - wz * ex) / den, s = (wx * d.z - wz * d.x) / den, y = o.y + d.y * t;
  return t > 0 && t < far && s > -.01 && s < 1.01 && y > w.bottom - .01 && y < w.top + .01;
}
function backs(meshes, ray) {
  const doubled = meshes.map(m => { const c = new Mesh(m.geometry, new MeshBasicMaterial({ side: 2, name: m.material.name })); c.matrixWorld.copy(m.matrixWorld); return c; });
  return ray.intersectObjects(doubled, false);
}

test('7. nothing of the inside shows on the outside of the copper', () => {
  const p = new Vector3();
  model.scene.traverse(o => {
    if (!o.isMesh) return;
    const at = o.geometry.getAttribute('position');
    for (let i = 0; i < at.count; i++) {
      p.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld);
      if (p.y > 14.5) continue; // (the tower: its own outline, checked by the lift test's floor)
      // (the upper floor hangs over the porch)
      assert.ok(pointInPolygon(p.x, p.z, p.y < 5.6 ? OUTLINE : OUTLINE_UP), `${o.material.name} at ${p.toArray().map(n => n.toFixed(2))}`);
    }
  });
});

test('8. the lift reaches the observation floor and comes back, and the view is open on four sides', () => {
  const [low, high] = [LIFT.stops[0], LIFT.stops.at(-1)];
  assert.ok(high.floor > 35);
  for (const s of LIFT.stops) {
    const [x, z] = toWorld(...s.at), y = DOOR.floorY + s.floor;
    assert.ok(Math.abs(surfaceHeight(feet, x, z, y) - y) < .02, s.name + ' has a floor');
    assert.ok(free({ x, y, z }), s.name + ' is clear');
    assert.ok(roomsAt(...s.at, s.floor + .1).length, s.name + ' is in a room');
  }
  assert.notDeepEqual(low.floor, high.floor);
  const deck = ROOMS.find(r => r.byLift), sides = new Set();
  for (const w of WINDOWS) if (w.bottom >= deck.floor) { const a = Math.atan2(w.to[1] + w.from[1] - 2 * deck.middle[1], w.to[0] + w.from[0] - 2 * deck.middle[0]); sides.add(Math.round(a / (Math.PI / 2)) & 3); }
  assert.equal(sides.size, 4);
  // Its walls hold: no walker falls from the tower.
  for (let a = 0; a < 6.28; a += .2) {
    const [x, z] = toWorld(...deck.middle);
    let p = makeFoot(x, DOOR.floorY + deck.floor, z, a);
    for (let t = 0; t < 600; t++) p = stepFoot(feet, p, { steer: 0, throttle: 1, brake: 1, actions: 0 }, [], []);
    assert.ok(Math.abs(p.y - DOOR.floorY - deck.floor) < .02);
  }
});

test('9. at most 4 MB, 70,000 triangles and 12 draw calls', () => {
  assert.ok(statSync(MODEL).size <= 4e6, statSync(MODEL).size + ' bytes');
  let triangles = 0, draws = 0;
  model.scene.traverse(o => { if (o.isMesh) { draws++; triangles += (o.geometry.index ?? o.geometry.getAttribute('position')).count / 3; } });
  assert.ok(triangles <= 70000, triangles + ' triangles');
  assert.ok(draws <= 12, draws + ' draws');
});

test('10. at least 24 pictures hang in the museum, each with its source and license', () => {
  const list = readFileSync(new URL('./ART.md', import.meta.url), 'utf8').split('\n').filter(l => /^\| \d+ \|/.test(l));
  const hung = model.scene.userData.pictures ?? model.scene.children[0].userData.pictures;
  assert.ok(hung.length >= 24);
  assert.equal(list.length, hung.length);
  for (const [i, title] of hung.entries()) { assert.ok(list[i].includes(title), title); assert.match(list[i], /own work|public domain|CC0/i); }
});
