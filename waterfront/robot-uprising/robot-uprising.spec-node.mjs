import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { robotCrowd, robotMaterial } from './skin.js';
import { createPoser, gunPose, robotPose } from './pose.js';
import { createEffects } from './effects.js';
import { createGuns, MUZZLE } from './gun-models.js';
import { GUNS, pickBearing } from './guns.mjs';
import { createAim } from './aim.js';
import { createCrowdRobots } from './crowd-robots.js';
import { installLightBalance } from '../air-perf/light-balance.js';
import { LOST, createUprising, rise, step } from './uprising.mjs';

const lib = T.ShaderLib.standard;
const shaderOf = () => ({ uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader });
const parts = ['robotGlow;', 'robotMetal);', 'vec3 robotDx'];

test('the change goes into every place of the standard shader, for a near body', () => {
  const m = robotMaterial(new T.MeshStandardMaterial()), s = shaderOf();
  m.onBeforeCompile(s, null);
  assert.ok(s.vertexShader.includes('vRobot = robotTurn;'), 'the body moves its plates');
  for (const p of parts) assert.ok(s.fragmentShader.includes(p), p);
  assert.ok(s.fragmentShader.includes('mix(roughnessFactor') && s.fragmentShader.includes('mix(metalnessFactor'));
  assert.equal(s.uniforms.robotTurn, m.userData.robot);
  assert.notEqual(m.customProgramCacheKey(), new T.MeshStandardMaterial().customProgramCacheKey());
  assert.equal(robotMaterial(new T.MeshStandardMaterial()).customProgramCacheKey(), m.customProgramCacheKey(), 'one program for bodies of one kind');
});

test('the far crowd keeps its own shader line that the change hangs on, and its spare number', () => {
  const vat = readFileSync(new URL('../../assets/blender/runtime/humanoid-vat-three.ts', import.meta.url), 'utf8');
  assert.match(vat, /vec3 transformed = vatPosition;/);
  assert.match(vat, /lk\.setXYZW\(i, s\.variant, s\.palette, s\.wet, 0\)/);
  const m = new T.MeshStandardMaterial();
  m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = vatPosition;'); };
  robotCrowd(m); const s = shaderOf(); m.onBeforeCompile(s, null);
  assert.ok(s.vertexShader.includes('vRobot = vatLook.w - 2. * floor(vatLook.w * .5);'));
  for (const p of parts) assert.ok(s.fragmentShader.includes(p), p);
});

function body() {
  const root = new T.Group(), add = (parent, name, x, y, z) => { const b = new T.Bone(); b.name = 'Bip01_' + name; b.position.set(x, y, z); parent.add(b); return b; };
  const spine = add(root, 'Spine1', 0, 1.1, 0), neck = add(spine, 'Neck', 0, .4, 0), head = add(neck, 'Head', 0, .1, 0);
  for (const [s, k] of [['R', 1], ['L', -1]]) {
    add(head, s + 'Eye', .03 * k, .08, -.08);
    const up = add(spine, s + '_UpperArm', .2 * k, .3, 0), fore = add(up, s + '_Forearm', .28 * k, 0, 0), hand = add(fore, s + '_Hand', .26 * k, 0, 0);
    for (let f = 1; f < 5; f++) add(add(hand, s + '_Finger' + f, .09 * k, 0, -.04 + .02 * f), s + '_Finger' + f + '1', .03 * k, 0, 0);
  }
  root.updateMatrixWorld(true); return root;
}
const pose = (root) => { const out = []; root.traverse((o) => out.push(...o.quaternion.toArray())); return out; };

test('a part that is shot off draws in to its joint, with no blank gap: its end glows there, and the next frame the bone is whole', () => {
  const root = body(), crowd = createCrowdRobots(), ends = [], eyes = [], arms = [];
  const r = { id: 3, x: 0, y: 0, z: 0, v: 0, heading: 0, morph: 1, phase: 'hunt', t: 0, drop: 0, lost: LOST.armR | LOST.head, fired: 0, body: { open: .8, charge: 0, recoil: 0 } };
  crowd.attach({ robots: new Map([[3, r]]) }, { beginEyes() {}, eye: (...a) => eyes.push(a), arm: (...a) => arms.push(a), stump: (at, dir, id, part) => ends.push({ part, at: at.clone() }) });
  crowd.begin(1 / 60); crowd.near(root, r); root.updateMatrixWorld(true);
  const at = (name) => new T.Vector3().setFromMatrixPosition(root.getObjectByName('Bip01_' + name).matrixWorld);
  assert.ok(at('R_Hand').distanceTo(at('R_UpperArm')) < .01); assert.ok(at('Head').distanceTo(at('Neck')) < .01); assert.ok(at('L_Hand').distanceTo(at('L_UpperArm')) > .4, 'the other arm stays');
  assert.deepEqual(ends.map((e) => e.part), ['head', 'armR']); assert.ok(ends[1].at.distanceTo(at('R_UpperArm')) < .01);
  assert.equal(eyes.length, 0); assert.equal(arms.length, 0, 'no gun without its arm');
  r.lost = 0; crowd.begin(1 / 60); root.updateMatrixWorld(true); assert.ok(at('R_Hand').distanceTo(at('R_UpperArm')) > .4);
  const look = new T.InstancedBufferAttribute(new Float32Array(4), 4), g = new T.BufferGeometry(); g.setAttribute('vatLook', look);
  r.lost = LOST.legL | LOST.chest; crowd.far({ geometry: g }, 0, r, 0, 0, 0, 1);
  assert.equal(Math.floor(look.getW(0) / 2), r.lost); assert.equal(look.getW(0) % 2, 1);
});

test('only the part that was hit flies; the last hit throws the rest and leaves what lies there', () => {
  let n = 0; const fx = createEffects(new T.Scene(), () => (n = (n * 16807 + 11) % 2147483647) / 2147483647), r = { id: 1, x: 0, y: 0, z: 0, heading: 0, drop: 0, lost: 0 };
  const count = () => { fx.frame(1 / 60); return fx.group.children.filter((c) => /plates|limbs/.test(c.name)).reduce((a, c) => a + c.count, 0); };
  r.lost = LOST.armR; fx.tear(r, 'armR', 1, 0); assert.equal(count(), 2);
  r.lost |= LOST.head; fx.tear(r, 'head', 1, 0); assert.equal(count(), 4);
  for (let i = 0; i < 90; i++) fx.frame(1 / 60);
  fx.broke(r, 1, 0); assert.equal(count(), 18);
  fx.gather(r, .5); for (let i = 0; i < 40; i++) fx.frame(1 / 60); fx.whole(r); assert.equal(count(), 0); fx.dispose();
});

test('the gun arm points where the player aims, and every bone goes back before the next clip', () => {
  const root = body(), was = pose(root), poser = createPoser(), aim = new T.Vector3(.6, .1, -.8).normalize();
  const hand = gunPose(poser, root, aim, 0, true, 1); root.updateMatrixWorld(true);
  const shoulder = new T.Vector3().setFromMatrixPosition(root.getObjectByName('Bip01_R_UpperArm').matrixWorld), at = new T.Vector3().setFromMatrixPosition(hand.matrixWorld);
  assert.ok(at.sub(shoulder).normalize().angleTo(aim) < .25);
  poser.begin(); pose(root).forEach((v, i) => assert.ok(Math.abs(v - was[i]) < 1e-9));
  robotPose(poser, root, { id: 3, heading: 0, morph: 1, phase: 'hunt', t: 0 }, 2); assert.notDeepEqual(pose(root), was);
  poser.begin(); pose(root).forEach((v, i) => assert.ok(Math.abs(v - was[i]) < 1e-9));
});

test('a broken robot flies apart, comes to rest and is gone when it is whole again', () => {
  const scene = new T.Scene(), fx = createEffects(scene, () => .4), r = { id: 1, x: 2, y: 0, z: 3, heading: 0 };
  // (a light more or less makes three.js build every shader again: the one light here takes a place that light-balance.js counts)
  const lights = []; scene.traverse((o) => { if (o.isLight) lights.push(o.name); }); assert.deepEqual(lights, ['uprising:boom-light']);
  const renderer = { render() {} }, balance = installLightBalance({ renderer, scene, budget: 3 }), lamp = scene.getObjectByName('uprising:boom-light');
  lamp.visible = true; renderer.render(scene, new T.PerspectiveCamera()); assert.equal(balance.lit, 1); assert.equal(balance.standIns, 2, 'the count stays the same'); lamp.visible = false;
  fx.broke(r, 4, 0); fx.frame(1 / 60); assert.equal(fx.info().wrecks, 1); assert.ok(fx.group.visible);
  for (let i = 0; i < 240; i++) fx.frame(1 / 60);
  fx.gather(r, 1); for (let i = 0; i < 60; i++) fx.frame(1 / 60);
  fx.whole(r); assert.equal(fx.info().wrecks, 0);
  for (let i = 0; i < 15 * 60; i++) fx.frame(1 / 60); // (the burnt patch on the street is the last to go)
  assert.equal(fx.group.visible, false, 'nothing is drawn once all is quiet');
});

test('every gun has a model and a muzzle in front of the hand', () => {
  const guns = createGuns();
  for (const g of GUNS) { guns.show(g.id); assert.ok(guns.group.visible && MUZZLE[g.id][2] < 0); }
  guns.show(null); assert.equal(guns.group.visible, false);
});

test('a driver means the nearest robot in front, not one behind or behind a wall', () => {
  const robots = [{ id: 1, x: 0, z: 6 }, { id: 2, x: 3, z: -14 }, { id: 3, x: -2, z: -25 }], o = { x: 0, z: 0 };
  assert.equal(pickBearing(robots, o, 0, { cone: 1 }).robot.id, 2);
  assert.equal(pickBearing(robots, o, 0, { cone: 1, clear: (r) => r.id !== 2 }).robot.id, 3);
  assert.equal(pickBearing(robots, o, Math.PI / 2, { cone: .2 }), null);
});

test('the mouse and the stick turn the sight only while a gun is out', () => {
  const on = {}, canvas = { ownerDocument: { addEventListener: (k, f) => { on[k] = f; }, removeEventListener() {}, pointerLockElement: null } };
  let armed = false; const a = createAim(canvas, { armed: () => armed, playing: () => true });
  on.pointermove({ movementX: 100, movementY: 0 }); assert.equal(a.aim.yaw, 0);
  armed = true; on.pointermove({ movementX: 100, movementY: -50 }); assert.ok(a.aim.yaw > 0 && a.aim.pitch > 0);
  on.pointerdown({ button: 0, target: canvas }); assert.ok(a.aim.button); on.pointerup({ button: 0 }); assert.ok(!a.aim.button);
  const yaw = a.aim.yaw; a.step(.1, { axes: [0, 0, 1, 0] }); assert.ok(a.aim.yaw > yaw && a.aim.pad);
});

test('the crowd draws a robot in its own clothes with metal over them, and gives the clothes back', () => {
  const crowd = createCrowdRobots(), state = createUprising(1), own = new T.MeshStandardMaterial(), mesh = new T.Mesh(new T.BoxGeometry(), own), root = body(); root.add(mesh);
  crowd.attach(state, null);
  assert.equal(crowd.has(5), false); crowd.begin(.016);
  const p = { id: 5, x: 0, y: 0, z: -4, heading: 0, visible: true }; rise(state);
  for (let i = 0; i < 90; i++) step(state, 1 / 60, { player: { x: 0, y: 0, z: 0 }, car: null, people: () => [p], ground: () => 0, solid: () => false });
  assert.ok(crowd.has(5)); crowd.begin(.016); const [r] = crowd.list(); crowd.near(root, r);
  assert.notEqual(mesh.material, own); assert.equal(mesh.material.userData.robot.value, r.morph);
  crowd.begin(.016); assert.equal(mesh.material, own);
  assert.deepEqual(p, { id: 5, x: 0, y: 0, z: -4, heading: 0, visible: true }, "the person's own record is untouched");
});

test('losing focus releases the trigger and disposing the sight removes its blur handler', (t) => {
  const windowEvents = new EventTarget(), doc = new EventTarget();
  globalThis.addEventListener = windowEvents.addEventListener.bind(windowEvents);
  globalThis.removeEventListener = windowEvents.removeEventListener.bind(windowEvents);
  t.after(() => { delete globalThis.addEventListener; delete globalThis.removeEventListener; });
  const sight = createAim({ownerDocument:doc}, {armed: () => true, playing: () => true});
  sight.aim.button = true;
  windowEvents.dispatchEvent(new Event('blur'));
  assert.equal(sight.aim.button, false);
  sight.dispose();
  sight.aim.button = true;
  windowEvents.dispatchEvent(new Event('blur'));
  assert.equal(sight.aim.button, true);
});
