// node --test waterfront/car-finish/fireball.spec-node.mjs
// The explosion's fire (fireball.js): the bay crash and the rocket blasts. No plain ball: one drawn volume for a blast.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Scene } from 'three';
import { createFireballs, FIREBALL, swell } from './fireball.js';
import { blastPlace, createWaterCrashView } from '../water-crash-view.js';

const DT = 1 / 60;
const shown = (scene) => { const list = []; scene.traverseVisible((o) => { if (o.isMesh || o.isPoints) list.push(o); }); return list; };

test('a fireball swells fast, rises, cools from bright fire to smoke and is gone at the end of its time', () => {
  const at = (k) => swell(k * 2, 4, 2);
  assert.ok(at(.12).radius > .6 * at(1).radius, 'most of its size in the first quarter second');
  let last = at(0);
  for (let i = 1; i <= 100; i++) {
    const now = at(i / 100);
    assert.ok(now.radius >= last.radius && now.height >= last.height && now.heat <= last.heat && now.left <= last.left, String(i));
    assert.ok(Math.abs(now.left - last.left) < .06, 'no jump in how much is left');
    last = now;
  }
  assert.ok(at(.05).heat > .8 && at(.8).heat < .15);
  assert.ok(at(.4).left > .95 && at(1).left === 0);
});

test('the drawn square holds the whole fireball at every age', () => {
  for (let i = 0; i <= 40; i++) {
    const s = swell(i / 20, 4, 2), top = s.height + s.radius * FIREBALL.reach;
    assert.ok(s.top >= top - 1e-9 && s.side >= s.radius * FIREBALL.reach);
    assert.ok(s.bound >= Math.hypot(s.side, s.top / 2) - 1e-9);
  }
});

test('one draw for each blast, nothing at rest, and the oldest blast gives way when the pool is full', () => {
  const scene = new Scene(), balls = createFireballs({ scene, count: 2 });
  assert.equal(shown(scene).length, 0);
  balls.burst({ x: 1, y: 2, z: 3, size: 4 });
  balls.frame(DT);
  assert.equal(shown(scene).length, 1);
  balls.burst({ x: 9, y: 2, z: 3, size: 2 }); balls.frame(DT);
  balls.burst({ x: 20, y: 2, z: 3, size: 4 }); balls.frame(DT);
  assert.deepEqual(shown(scene).map((m) => m.position.x).sort((a, b) => a - b), [9, 20]);
  for (let i = 0; i < 60 * FIREBALL.span + 2; i++) balls.frame(DT);
  assert.equal(shown(scene).length, 0);
  balls.dispose();
  assert.equal(scene.children.length, 0);
});

test('the bay crash: at most three draws, no plain ball, darker water spray at night, gone after its 2 s', () => {
  const scene = new Scene(), draw = createWaterCrashView(scene), event = { hit: { x: 5, y: 0, z: 6 }, id: 1 };
  draw({ event: null, age: 0 });
  assert.equal(shown(scene).length, 0);
  scene.environmentIntensity = .34;
  draw({ event, age: .4 });
  const seen = shown(scene);
  assert.ok(seen.length > 0 && seen.length <= 3, String(seen.length));
  for (const m of seen) { assert.ok(m.material.isShaderMaterial, m.name); assert.ok(!/Icosahedron|Sphere/.test(m.geometry.type)); }
  const day = seen[0].material.uniforms.uDay.value;
  scene.environmentIntensity = .16;
  draw({ event, age: .5 });
  assert.ok(seen[0].material.uniforms.uDay.value < day);
  draw({ event, age: 1.98 });
  assert.equal(shown(scene).length, 0);
  draw({ event: null, age: 0 });
  assert.equal(shown(scene).length, 0);
});

test('the rocket blasts use the same fire and keep no plain ball', () => {
  const text = readFileSync(new URL('../race/rockets/view.js', import.meta.url), 'utf8');
  assert.match(text, /createFireballs\(/);
  assert.doesNotMatch(text, /IcosahedronGeometry/);
});

test('each pixel has the depth of the first fire on its ray, so a wall in front of the fire hides it', () => {
  const scene = new Scene(), balls = createFireballs({ scene, count: 1 });
  const { fragmentShader, depthTest } = scene.children[0].material;
  assert.ok(depthTest);
  assert.match(fragmentShader, /gl_FragDepth = /);
  assert.match(fragmentShader, /front = s;/);
  balls.dispose();
});

test('from the driver\'s seat the bay explosion stands ahead of the car, never round the eye', () => {
  const hit = { x: 100, y: 0, z: -50, heading: 0, direction: 1 }, far = (p, eye) => Math.hypot(p.x - eye.x, p.z - eye.z);
  // (the biggest the blast gets, sideways: water-crash-view.js BLAST)
  let side = 0;
  for (let i = 0; i <= 30; i++) side = Math.max(side, swell(i / 20, 4.4, 1.5, 1).side);
  for (const eye of [{ x: 100, y: 2, z: -47.5 }, { x: 101, y: 2, z: -46 }, { x: 100, y: 2, z: -50 }]) {
    const at = blastPlace(hit, eye);
    assert.ok(far(at, eye) > side + 2, `${far(at, eye)} m from the eye, the blast reaches ${side}`);
    assert.ok(at.z < eye.z, 'on the side of the crash');
  }
  const chase = { x: 100, y: 3, z: -41 };
  assert.deepEqual(blastPlace(hit, chase), { x: 100, y: 0, z: -50 }, 'from outside it stands where the car hit the water');
  // (it stays where it is when the camera moves during the crash)
  const scene = new Scene(), draw = createWaterCrashView(scene), event = { hit, id: 1 };
  draw({ event, age: .1 }, { x: 100, y: 2, z: -47.5 });
  const z = scene.children[0].position.z;
  draw({ event, age: .3 }, { x: 100, y: 2, z: -44 });
  assert.equal(scene.children[0].position.z, z);
});
