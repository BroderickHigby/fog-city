import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { BODY, SCUFF, addScuff, createScuffs, followCar, hitBetween, touchPoint } from './scuffs.mjs';
import { SCUFFS, scuffUniforms, streetShine } from './street-shine.js';
import { BITS, createBits } from './bits-view.js';
import { DUST, createDust, dustOf, emitDust } from './dust.mjs';
import { TYRE_SMOKE, createSmoke } from '../race/tyre-smoke.mjs';
import { BLUR_CARS, BLUR_FROM, BLUR_FULL, blurShare, setSpeedState, speedState } from '../look/speed-state.mjs';

const car = (over) => ({ x: 0, z: 0, heading: 0, speed: 0, lateral: 0, sinceContact: 0, impactSpeed: 0, ...over });

test('a head-on stop marks the nose, a shove from the right marks the right side, whatever the heading', () => {
  for (const heading of [0, 1.1, Math.PI, -2.4]) {
    const nose = hitBetween(car({ heading, speed: 14 }), car({ heading, speed: 1, impactSpeed: 13 }));
    assert.ok(Math.abs(nose.x) < 1e-6 && Math.abs(nose.z + BODY.hl) < 1e-6, `nose at heading ${heading}`);
    // (pushed to its own left: the thing it met is on its right)
    const right = hitBetween(car({ heading, speed: 9, lateral: 3 }), car({ heading, speed: 9, lateral: -1, impactSpeed: 4 }));
    assert.ok(Math.abs(right.x - BODY.hw) < 1e-6 && right.side === 1, `right side at heading ${heading}`);
    const tail = hitBetween(car({ heading, speed: -5 }), car({ heading, speed: 0, impactSpeed: 5 }));
    assert.ok(Math.abs(tail.z - BODY.hl) < 1e-6, `tail at heading ${heading}`);
  }
});

test('no hit without a contact this tick, a real speed, or a push', () => {
  assert.equal(hitBetween(null, car({ impactSpeed: 5 })), null);
  assert.equal(hitBetween(car({ speed: 9 }), car({ speed: 1, sinceContact: 3, impactSpeed: 8 })), null);
  assert.equal(hitBetween(car({ speed: 9 }), car({ speed: 8.6, impactSpeed: .4 })), null);
  assert.equal(touchPoint(0, 0, 0), null);
});

test('marks: a light touch leaves none, a second hit deepens the first, the oldest goes, a moved car is clean', () => {
  const s = createScuffs(3);
  assert.equal(addScuff(s, { x: 0, z: -2, speed: SCUFF.from - .1 }), false);
  addScuff(s, { x: 0, z: -2, speed: 3 });
  const first = s.list[0].w;
  addScuff(s, { x: .2, z: -2.1, speed: 3 });
  assert.equal(s.list.length, 1);
  assert.ok(s.list[0].w > first);
  for (const z of [-1, 0, 1]) addScuff(s, { x: .96, z, speed: 20 });
  assert.deepEqual(s.list.map((k) => k.z), [-1, 0, 1]);
  for (const k of s.list) assert.ok(k.w <= 1 && k.y >= BODY.low && k.y <= BODY.high);
  followCar(s, { x: 0, z: 0 });
  assert.equal(followCar(s, { x: .5, z: 0 }), false);
  assert.equal(s.list.length, 3);
  assert.equal(followCar(s, { x: 80, z: 0 }), true);
  assert.equal(s.list.length, 0);
});

// (what three.js hands to onBeforeCompile)
const physical = () => ({ uniforms: {}, vertexShader: T.ShaderLib.physical.vertexShader, fragmentShader: T.ShaderLib.physical.fragmentShader });

test('the paint patch finds its places in this three.js, and keeps a patch made before it', () => {
  const plain = new T.MeshPhysicalMaterial({ clearcoat: 1 });
  let earlier = 0;
  plain.onBeforeCompile = () => { earlier++; };
  plain.customProgramCacheKey = () => 'mine';
  assert.equal(streetShine(plain), plain);
  const shader = physical();
  plain.onBeforeCompile(shader, null);
  assert.equal(earlier, 1);
  assert.match(plain.customProgramCacheKey(), /^mine\|street-shine/);
  assert.match(shader.fragmentShader, /return fcStreet\( envMapColor\.rgb/, 'the environment lookup is finished by the street');
  assert.doesNotMatch(shader.fragmentShader, /fcScuff/, 'traffic paint carries no marks');
  assert.ok(shader.uniforms.fcNight && shader.uniforms.fcShine);
  const patched = plain.onBeforeCompile;
  streetShine(plain);
  assert.equal(plain.onBeforeCompile, patched, 'a second call changes nothing');
});

test('the player paint also takes the marks: colour, roughness and clear coat', () => {
  const paint = new T.MeshPhysicalMaterial({ clearcoat: 1 }), marks = scuffUniforms();
  streetShine(paint, marks);
  const shader = physical();
  paint.onBeforeCompile(shader, null);
  assert.equal(shader.uniforms.fcScuff, marks.fcScuff);
  assert.equal(marks.fcScuff.value.length, SCUFFS);
  for (const part of [/fcScuffAt = max/, /roughnessFactor = mix\(roughnessFactor, 0\.75, fcScuffAt\)/, /material\.clearcoat \*=/]) assert.match(shader.fragmentShader, part);
  assert.notEqual(paint.customProgramCacheKey(), streetShine(new T.MeshPhysicalMaterial()).customProgramCacheKey());
});

test('one car can have its own street light, and the other cars keep the shared one', () => {
  const uniform = (look) => {
    const m = streetShine(new T.MeshPhysicalMaterial({ clearcoat: 1 }), null, look), shader = physical();
    m.onBeforeCompile(shader, null);
    return [shader.uniforms.fcShine, m.customProgramCacheKey()];
  };
  const [own, ownKey] = uniform([6.5, .5, 3.4, .92]), [shared, key] = uniform();
  assert.deepEqual(own.value.toArray(), [6.5, .5, 3.4, .92]);
  assert.notEqual(shared, own);
  assert.equal(uniform()[0], shared);
  assert.equal(ownKey, key, 'both use one shader program');
});

test('flying bits: none for a light touch, never over the pool, all gone and hidden after their life', () => {
  const bits = createBits(null);
  assert.equal(bits.burst(0, 0, 0, BITS.from - .1, [0, 0], [1, 0]), 0);
  for (let i = 0; i < 9; i++) bits.burst(0, 0, 0, 20, [5, 0], [1, 0]);
  assert.equal(bits.info().live, BITS.count);
  let lowest = Infinity;
  const m = new T.Matrix4();
  for (let t = 0; t < BITS.life[1] + .1; t += 1 / 60) {
    bits.update(1 / 60, () => 3);
    for (let i = 0; i < bits.mesh.count; i++) { bits.mesh.getMatrixAt(i, m); lowest = Math.min(lowest, m.elements[13]); }
  }
  assert.ok(lowest >= 3, 'none falls through the road');
  assert.equal(bits.info().live, 0);
  bits.update(1 / 60);
  assert.equal(bits.mesh.visible, false);
});

test('speed blur: none in town, none on a held clock, the same smear at any frame rate', () => {
  assert.equal(blurShare({ dt: 1 / 60, speed: BLUR_FROM - 1 }), 0);
  assert.equal(blurShare({ dt: 0, speed: 40 }), 0);
  assert.equal(blurShare({ dt: .5, speed: 40 }), 0);
  const at60 = blurShare({ dt: 1 / 60, speed: BLUR_FULL }) / 60, at70 = blurShare({ dt: 1 / 70, speed: BLUR_FULL }) / 70;
  assert.ok(Math.abs(at60 - at70) < 1e-9);
  assert.ok(blurShare({ dt: 1 / 60, speed: 22, boost: 1 }) > blurShare({ dt: 1 / 60, speed: 22 }));
});

test('speed blur keeps the player and the nearest rivals sharp', () => {
  const rivals = [90, 40, 10, 30, 20, 50].map((x) => ({ x, z: 0 }));
  setSpeedState(1 / 60, { x: 0, z: 0, speed: 30, lateral: 0 }, [null, ...rivals]);
  assert.equal(speedState.cars.length, BLUR_CARS);
  assert.deepEqual(speedState.cars.map((c) => c.x), [0, 10, 20, 30, 40]);
  setSpeedState(1 / 60, null, rivals);
  assert.deepEqual([speedState.speed, speedState.cars.length], [0, 0]);
});

const patch = (over) => ({ x: 0, z: 0, vx: 0, vz: -15, load: 1, slip: 0, surface: 'sand', ...over });

test('dust: sand more than turf, a slide more than a roll; none on pavement, marsh, wet ground, in the air or at a walk', () => {
  assert.ok(dustOf(patch()) > dustOf(patch({ surface: 'meadow' })));
  assert.ok(dustOf(patch({ slip: 5 })) > dustOf(patch()));
  for (const none of [{ surface: 'pavement' }, { surface: 'wetland' }, { load: 0 }, { vz: -2 }]) assert.equal(dustOf(patch(none)), 0);
  assert.equal(dustOf(patch(), DUST.wetStop), 0);
});

test('dust goes into the smoke sim behind the tire, in the ground\'s colour, within the smoke\'s own cap', () => {
  const sim = createSmoke(), state = createDust(), sand = {};
  const four = [0, 1, 2, 3].map((x) => patch({ x, slip: 5 }));
  assert.ok(emitDust(sim, state, four, { tints: { sand }, ground: () => 7, dt: .1 }) > 0);
  for (const p of sim.list) assert.ok(p.z > 0 && p.floor === 7 && p.tint === sand && p.owner === 'player');
  for (let i = 0; i < 400; i++) emitDust(sim, state, four, { dt: .1 });
  assert.ok(sim.list.length <= TYRE_SMOKE.caps.player);
  assert.equal(emitDust(sim, state, four.map((p) => ({ ...p, surface: 'pavement' }))), 0);
});
