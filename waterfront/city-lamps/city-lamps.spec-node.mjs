// node --test waterfront/city-lamps/city-lamps.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { prepareWorld } from '../world.mjs';
import { createBreakableProps } from '../breakable-props.mjs';
import { circleBlockedBand, meshGroundHeight } from '../../src/sim/world.ts';
import { lampPlan } from '../night-lights/plan.mjs';
import { createLampPosts, FIXTURE_CLEAR_M, LAMP_CLEAR_M } from './posts.mjs';
import { trolleyWires } from './trolley.mjs';
import { createCityLamps, farPostGeometry, RANGE } from './index.js';
import { createWires } from './wires.js';

const read = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { world, roads } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
const ground = (x, z) => meshGroundHeight(world, x, z);
const mission = { x: -2500, y: 20, z: 3600 };
const fresh = () => { for (const l of lampPlan(roads)) { l.post = undefined; l.out = false; l.fall = null; } };
const layer = (options = {}) => { fresh(); const scene = new T.Scene(); return createCityLamps(scene, { roads, world, ground, ...options }); };

test('most of the city\'s lamps have a post', () => {
  fresh();
  const posts = createLampPosts({ roads, world });
  const share = posts.lamps.filter(posts.standing).length / posts.lamps.length;
  assert.ok(posts.lamps.length > 40000 && share > 0.7 && share < 0.95, 'share with a post ' + share);
});

test('no post stands in a building, beside another layer\'s lamp or beside another post', () => {
  fresh();
  const fixture = lampPlan(roads).find((l) => Math.hypot(l.x - mission.x, l.z - mission.z) < 200);
  const posts = createLampPosts({ roads, world, fixtures: [{ x: fixture.x + 3, z: fixture.z }] });
  const near = posts.near(mission.x, mission.z, 400);
  assert.ok(near.length > 60);
  for (const l of near) {
    const y = ground(l.x, l.z);
    assert.ok(!circleBlockedBand(world, l.x, l.z, 0.3, y + 0.3, y + 6));
    assert.ok(Math.hypot(l.x - fixture.x - 3, l.z - fixture.z) >= FIXTURE_CLEAR_M);
    assert.ok(near.every((o) => o === l || Math.hypot(l.x - o.x, l.z - o.z) >= LAMP_CLEAR_M));
  }
});

test('the posts near the camera are drawn at the lamps, with the arm over the road', () => {
  const lamps = layer();
  lamps.update(mission);
  const mesh = lamps.group.children.find((m) => m.name === 'city-lamps-far');
  const expected = createLampPosts({ roads, world }).near(mission.x, mission.z, RANGE.high.far);
  assert.equal(lamps.info().far, expected.length);
  const m = new T.Matrix4(), foot = new T.Vector3(), head = new T.Vector3();
  expected.forEach((l, i) => {
    mesh.getMatrixAt(i, m);
    foot.set(0, 0, 0).applyMatrix4(m); head.set(0, 0, -1).applyMatrix4(m).sub(foot);
    assert.ok(Math.hypot(foot.x - l.x, foot.z - l.z) < 1e-3);
    // Near the camera a post with no sidewalk stands on the ground; farther off a sidewalk is taken as given.
    const lift = foot.y - ground(l.x, l.z), near = Math.hypot(l.x - mission.x, l.z - mission.z) < 90;
    assert.ok(near ? lift > 0 && lift < 0.1 : lift > 0.1 && lift < 0.4, `${lift.toFixed(2)} m over the ground`);
    assert.ok(head.x * l.nx + head.z * l.nz < -0.99, 'the arm points to the road');
  });
  assert.ok(farPostGeometry().getAttribute('position').count / 3 <= 50);
  lamps.dispose();
});

test('a post near the camera stands on the sidewalk where there is one', () => {
  const lamps = layer({ surface: (x, z) => ground(x, z) + 0.385 }), m = new T.Matrix4();
  lamps.update(mission);
  const mesh = lamps.group.children.find((o) => o.name === 'city-lamps-far');
  let near = 0;
  createLampPosts({ roads, world }).near(mission.x, mission.z, RANGE.high.far).forEach((l, i) => {
    if (Math.hypot(l.x - mission.x, l.z - mission.z) >= 90) return;
    mesh.getMatrixAt(i, m); near++;
    assert.ok(Math.abs(m.elements[13] - ground(l.x, l.z) - 0.385) < 1e-3);
  });
  assert.ok(near > 4);
  lamps.dispose();
});

test('with the model in, the near posts take it and cast shadows; low quality draws a shorter range', async () => {
  const geometry = new T.BoxGeometry(), material = new T.MeshStandardMaterial();
  const lamps = layer({ model: Promise.resolve([{ name: 'foot', geometry, material }, { name: 'lens', geometry, material }]) });
  await Promise.resolve(); await Promise.resolve();
  lamps.update(mission);
  const { near, far, model } = lamps.info();
  assert.ok(model && near > 4 && far > near);
  assert.ok(lamps.group.children.find((m) => m.name === 'city-lamps-foot').castShadow);
  lamps.dispose();
  const low = layer({ low: true, shadows: false });
  low.update(mission);
  assert.ok(low.info().far < near + far);
  low.dispose();
});

test('a broken post falls and its light goes out; a new shift stands it up again', () => {
  const lamps = layer(), lit = [];
  lamps.lights({ relight: (list) => lit.push(list.length) });
  lamps.update(mission);
  const [prop] = lamps.obstacles(mission, 200), l = prop.lamp;
  const props = createBreakableProps(lamps), slow = { x: l.x, z: l.z, speed: 3, lateral: 0 };
  assert.ok(!props.obstacle(prop, slow).body, 'a wall to a slow cab');
  assert.ok(props.obstacle(prop, { ...slow, speed: 12 }).body);
  props.update([{ key: prop.id, speed: 12, nx: -1, nz: 0 }]);
  assert.equal(props.obstacle(prop, slow), null, 'no obstacle once it is down');
  assert.ok(l.out);
  for (let i = 0; i < 120; i++) lamps.step(1 / 60);
  lamps.update(mission);
  const mesh = lamps.group.children.find((m) => m.name === 'city-lamps-far'), m = new T.Matrix4(), top = new T.Vector3();
  let down = 0;
  for (let i = 0; i < lamps.info().far; i++) { mesh.getMatrixAt(i, m); if (top.set(0, 1, 0).transformDirection(m).y < 0.1) down++; }
  assert.equal(down, 1);
  assert.equal(lamps.info().fallen, 1);
  props.reset();
  assert.ok(!l.out && lamps.info().fallen === 0 && lit.length === 2);
  lamps.dispose();
});

test('the wires have the shape of a wire before the first one hangs', () => {
  // (without corners three.js makes a graphics program of another kind, and nobody ever draws with it)
  const { mesh } = createWires(900);
  assert.ok(mesh.geometry.attributes.position?.count > 0);
  assert.equal(mesh.visible, false);
});

test('the Sunset has wooden poles on one side of a street, with wires that clear the road and reach the houses', () => {
  const districts = JSON.parse(read('districts.json')), eye = { x: -8700, y: 40, z: 3600 };
  const lamps = layer({ districts });
  for (let i = 0; i < 60; i++) lamps.update(eye);
  const { wood, far, wires } = lamps.info();
  assert.ok(wood > 10 && far > 10, `wood ${wood}, metal ${far}`);
  assert.ok(wires > wood * 5, 'wires ' + wires);
  const { wireA, wireB, wireSag } = lamps.group.children.find((m) => m.name === 'city-lamps-wires').geometry.attributes;
  for (let i = 0; i < wires; i++) {
    const x = (wireA.getX(i) + wireB.getX(i)) / 2, z = (wireA.getZ(i) + wireB.getZ(i)) / 2;
    const y = (wireA.getY(i) + wireB.getY(i)) / 2 - wireSag.getX(i);
    assert.ok(y - ground(x, z) > 4, `wire ${i} hangs ${y - ground(x, z)} m over the ground`);
  }
  lamps.dispose();
  const phone = layer({ districts, low: true });
  phone.update(eye);
  assert.ok(!phone.group.children.some((m) => /wood|wires/.test(m.name)), 'none on a phone');
  phone.dispose();
});

test('trolley wires hang over Castro and 18th, clear of a bus, and not over a street with no line', () => {
  fresh();
  const posts = createLampPosts({ roads, world });
  const trolley = trolleyWires({ roads, world, ground, near: posts.near });
  const castro = trolley.wires(-3636, 3895, 150);
  assert.ok(castro.length > 60, 'wires ' + castro.length);
  for (const [ax, ay, az, bx, by, bz, sag] of castro) {
    assert.ok([ax, ay, az, bx, by, bz].every(Number.isFinite));
    assert.ok((ay + by) / 2 - sag - ground((ax + bx) / 2, (az + bz) / 2) > 4.6);
  }
  assert.equal(trolley.wires(-9565, 4704, 150).length, 0);
});

test('Grant Avenue has dragon lamps and strings of lanterns that clear a truck', () => {
  const lamps = layer({ districts: JSON.parse(read('districts.json')) });
  lamps.update({ x: -1090, y: 35, z: 260 });
  const lanterns = lamps.group.children.find((m) => m.name === 'city-lamps-lanterns');
  assert.ok(lamps.info().dragon >= 6, 'dragon lamps ' + lamps.info().dragon);
  assert.ok(lanterns.visible && lanterns.count > 100, 'lanterns ' + lanterns.count);
  const m = new T.Matrix4(), p = new T.Vector3();
  for (let i = 0; i < lanterns.count; i++) {
    lanterns.getMatrixAt(i, m); p.setFromMatrixPosition(m);
    assert.ok(p.y - 1 - ground(p.x, p.z) > 4.3, `lantern ${i} at ${p.y - 1 - ground(p.x, p.z)} m`);
  }
  lamps.update({ x: -4000, y: 35, z: 260 });
  assert.ok(!lanterns.visible);
  lamps.dispose();
});

test('the 22 Fillmore contact pairs turn back at Marina on a suspended loop', () => {
  fresh();
  const edge = roads.edges.find((e) => e.id === 'c5573000');
  const posts = createLampPosts({ roads, world });
  const [x, z] = edge.points.at(-1);
  const poles = posts.near(x, z, 60);
  const trolley = trolleyWires({ roads, world, ground, near: posts.near });
  const wires = trolley.wires(x, z, 24);
  const contacts = wires.filter((w) => w[7] === 0.011);
  const key = (p) => p.slice(0, 3).map((v) => v.toFixed(3)).join(',');
  const links = new Map();
  for (const wire of contacts) {
    const a = key(wire), b = key(wire.slice(3));
    for (const [from, to] of [[a, b], [b, a]]) {
      if (!links.has(from)) links.set(from, []);
      links.get(from).push(to);
    }
  }
  const [sx, sz] = edge.points[0];
  const approach = contacts.filter((w) => Math.hypot(w[0] - sx, w[2] - sz) < 3 && Math.hypot(w[3] - x, w[5] - z) < 3);
  assert.equal(approach.length, 4);
  const starts = approach.map(key);
  // The four original contacts must go on past the tip and return on the opposite side.
  for (const [i, start] of starts.entries()) {
    let prev = null, end = start;
    const seen = new Set();
    while (!seen.has(end)) {
      seen.add(end);
      const next = links.get(end).filter((p) => p !== prev);
      if (!next.length) break;
      assert.equal(next.length, 1, 'no fork or crossed conductors');
      [prev, end] = [end, next[0]];
    }
    assert.equal(end, starts[3 - i], 'returns on the corresponding opposite wire');
  }
  // Both exact in-game curb lamps carry the hanger. A fallen lamp drops its stay until reset.
  const anchors = poles.filter((p) => (roads.edges[p.edge].id === 'c5572201' && p.i === 2)
    || (roads.edges[p.edge].id === 'c8704101' && p.i === 5));
  assert.equal(anchors.length, 2);
  const hanger = wires.find((w) => w[7] === 0.009 && w[6] === 0);
  assert.ok(hanger, 'suspension droppers over the arc');
  const stays = (set) => set.filter((w) => key(w) === key(hanger.slice(3)));
  const held = stays(wires);
  assert.equal(held.length, 2);
  for (const pole of anchors) assert.ok(held.some((w) =>
    w[3] === pole.x && w[5] === pole.z && Math.abs(w[4] - ground(pole.x, pole.z) - 6.6) < 0.001));
  anchors[0].fall = {};
  try {
    const remaining = stays(trolley.wires(x, z, 24));
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0][3], anchors[1].x);
  } finally { anchors[0].fall = null; }
  assert.deepEqual(stays(trolley.wires(x, z, 24)), held);
});
