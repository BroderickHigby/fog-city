import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createLampModels, nearestLamps, SHADOW_LAMPS, SHADOW_RANGE_M } from './street-lamp-models.js';
import { createFallingLamps } from './falling-lamps.js';
import { createLampGlare, PARKED_Y } from './lamp-glare/index.js';
import { fcUniforms } from '../src/render/materials.ts';

// A stand-in for the GLB: meshes named foot and lens, LOD0 with more triangles than LOD1.
const fakeModel = (detail) => {
  const root = new T.Group();
  const foot = new T.Mesh(new T.CylinderGeometry(.1, .12, 7, detail).translate(0, 3.5, 0), new T.MeshStandardMaterial({ name: 'lamp_cobra' }));
  foot.name = 'foot';
  const lensMat = new T.MeshStandardMaterial({ name: 'light_lamp', emissive: 0xffffff });
  lensMat.emissiveMap = new T.Texture();
  const lens = new T.Mesh(new T.PlaneGeometry(.25, .38, detail > 8 ? 4 : 1).rotateX(-Math.PI / 2).translate(0, 7, -1.8), lensMat);
  lens.name = 'lens';
  root.add(foot, lens);
  return { scene: root };
};

test('lamp models: LOD1 everywhere, LOD0 for the nearest lamps, falls and weather still work', async () => {
  const scene = new T.Scene();
  const points = Array.from({ length: 30 }, (_, i) => ({ x: i * 29, y: 0.38, z: 0, heading: 0 }));
  const batch = (material, name) => {
    const mesh = new T.InstancedMesh(new T.BoxGeometry(.2, 7, .2), material, points.length);
    const o = new T.Object3D();
    points.forEach((p, i) => { o.position.set(p.x, p.y, p.z); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); });
    mesh.name = name; scene.add(mesh); return mesh;
  };
  const glow = new T.MeshBasicMaterial({ transparent: true, opacity: 0 });
  const pole = batch(new T.MeshStandardMaterial(), 'waterfront-mast-frames');
  const head = batch(new T.MeshStandardMaterial(), 'waterfront-mast-lenses');
  const emitter = batch(glow, 'waterfront-mast-emitters');
  const pool = batch(new T.MeshBasicMaterial(), 'pool');
  const falls = createFallingLamps(points, [pole, head], [pool, emitter]);
  const requested = [];
  // the roadside's glare (lamp-glare/): its emitters' levels first, as roadside.js registers them
  const glare = createLampGlare(scene, { mast: points.length });
  glare.onLight((light) => { glow.opacity = light.emitMast; glow.visible = glow.opacity > 1e-3; });
  const models = createLampModels(scene, '/root/', { mast: { pole, head, emitter, points } }, {
    load: async (url) => { requested.push(url); return fakeModel(url.includes('_lod1') ? 6 : 32); }, glare,
  });
  glare.setWeather('dusk');
  // each render the levels follow the night uniform, which the city eases to the weather's value (dusk: 0.86)
  const night = fcUniforms.fcNight.value;
  fcUniforms.fcNight.value = 0.86;
  assert.deepEqual(await models.ready, [true]);
  assert.deepEqual(requested, ['/root/models/street/lamp-cobra.glb', '/root/models/street/lamp-cobra_lod1.glb']);
  // names, counts and the emitter material object are unchanged; geometry is the LOD1 model
  assert.equal(scene.getObjectByName('waterfront-mast-frames'), pole);
  assert.equal(pole.count, 30);
  assert.equal(emitter.material, glow);
  assert.ok(glow.map, 'emitter samples the lens emission map');
  assert.equal(pole.geometry.getAttribute('position').count, fakeModel(6).scene.children[0].geometry.getAttribute('position').count);
  const near = scene.getObjectByName('waterfront-mast-frames-near');
  const nearLens = scene.getObjectByName('waterfront-mast-lenses-near');
  assert.ok(near && nearLens);
  assert.equal(nearLens.material.emissiveIntensity, 1.0, 'dusk set before the load still lights the lens');
  const sprites = scene.getObjectByName('waterfront-lamp-glare');
  assert.ok(sprites?.isPoints && sprites.visible && sprites.material.uniforms.uLevel.value > 0.9, 'night glare sprites are on at dusk');
  assert.equal(scene.getObjectByName('waterfront-mast-glare'), undefined, 'no glare draw of its own: one for every style');
  assert.equal(scene.getObjectByName('waterfront-mast-emitters-near').material.opacity, glow.opacity, 'the near glow keeps the far one\'s level');
  // camera next to lamp 3: the nearest lamps move to LOD0 and their LOD1 copies hide
  const camera = new T.PerspectiveCamera();
  camera.position.set(3 * 29 + 4, 1.6, 6); camera.updateMatrixWorld();
  pole.onBeforeRender(null, scene, camera);
  assert.equal(near.count, points.filter(p => Math.hypot(p.x - camera.position.x, p.z - camera.position.z) < 140).length, 'lamps within 140 m');
  const hide = pole.geometry.getAttribute('lampHide');
  assert.equal(hide.array[3], 1); assert.equal(hide.array[20], 0);
  const m = new T.Matrix4(), f = new T.Matrix4();
  near.getMatrixAt(0, m); pole.getMatrixAt(3, f);
  assert.ok(m.equals(f), 'nearest slot copies lamp 3');
  glare.tick();
  const spot = sprites.geometry.getAttribute('position');
  assert.ok(Math.abs(spot.getX(3) - points[3].x) < 2.5 && spot.getY(3) > 6 && spot.getY(3) < 8, 'glare sits at the lens of lamp 3');
  // a topple rotates the far instance; the near copy follows on the next frame
  assert.ok(falls.topple({ index: 3 }, 1, 0));
  falls.update(.7);
  pole.onBeforeRender(null, scene, camera);
  glare.tick();
  near.getMatrixAt(0, m); pole.getMatrixAt(3, f);
  assert.ok(m.equals(f));
  const e = new T.Matrix4(); scene.getObjectByName('waterfront-mast-emitters-near').getMatrixAt(0, e);
  assert.equal(e.determinant(), 0, 'a fallen lamp loses its glow in the near batch too');
  assert.equal(spot.getY(3), PARKED_Y, 'and its glare sprite');
  assert.ok(spot.getY(4) > 6, 'the next lamp keeps its glare');
  falls.reset();
  // the sky lightens (as after a pick of the clear afternoon): the lamps go out with it, not at once
  fcUniforms.fcNight.value = 0.7;
  glare.tick();
  assert.ok(nearLens.material.emissiveIntensity > 0.55 && nearLens.material.emissiveIntensity < 1, 'part way');
  fcUniforms.fcNight.value = night;
  glare.setWeather('clear');
  assert.equal(nearLens.material.emissiveIntensity, 0);
  assert.equal(sprites.visible, false, 'no glare in clear daylight');
  // without a glare the controller still sets the lens levels on a weather change
  models.setWeather('dusk');
  assert.equal(nearLens.material.emissiveIntensity, 1.0);
});

test('lamp models: at a screen render the far batch draws only lamps in view, and indices still address lamps', async () => {
  const { passCullFor } = await import('../src/render/pass-cull.ts');
  const scene = new T.Scene();
  // 30 lamps along +x, 29 m apart; the camera stands at lamp 10 looking along +x.
  const points = Array.from({ length: 30 }, (_, i) => ({ x: i * 29, y: 0.38, z: 0, heading: 0 }));
  const batch = (material, name) => {
    const mesh = new T.InstancedMesh(new T.BoxGeometry(.2, 7, .2), material, points.length);
    const o = new T.Object3D();
    points.forEach((p, i) => { o.position.set(p.x, p.y, p.z); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); });
    mesh.name = name; scene.add(mesh); return mesh;
  };
  const pole = batch(new T.MeshStandardMaterial(), 'waterfront-mast-frames');
  const head = batch(new T.MeshStandardMaterial(), 'waterfront-mast-lenses');
  const emitter = batch(new T.MeshBasicMaterial({ transparent: true, opacity: 0 }), 'waterfront-mast-emitters');
  const pool = batch(new T.MeshBasicMaterial(), 'pool');
  const falls = createFallingLamps(points, [pole, head], [pool, emitter]);
  const models = createLampModels(scene, '/root/', { mast: { pole, head, emitter, points } }, { load: async (url) => fakeModel(url.includes('_lod1') ? 6 : 32) });
  assert.deepEqual(await models.ready, [true]);
  const camera = new T.PerspectiveCamera(50, 1, 0.15, 3000);
  camera.position.set(10 * 29 - 5, 1.6, 0); camera.lookAt(20 * 29, 1.6, 0); scene.add(camera);
  scene.updateMatrixWorld(true);
  const registry = passCullFor(scene);
  registry.run({ shadowMap: { enabled: false }, domElement: { height: 660 } }, scene, camera);
  const near = scene.getObjectByName('waterfront-mast-frames-near');
  // Lamps 10..29 are ahead; the ten nearest (within 140 m) draw in LOD0 when in view, the rest of those ahead in LOD1.
  assert.equal(near.count, 5, 'near lamps in view: 10..14');
  assert.equal(pole.count, 15, 'far lamps in view: 15..29');
  const x = (mesh, slot) => mesh.instanceMatrix.array[slot * 16 + 12];
  assert.equal(x(pole, 0), 15 * 29);
  // Reads and writes still address lamps by index.
  const m = new T.Matrix4();
  pole.getMatrixAt(3, m);
  assert.equal(m.elements[12], 3 * 29);
  // A toppled lamp in the far list moves on the next screen render.
  assert.ok(falls.topple({ index: 20 }, 1, 0));
  falls.update(.7);
  registry.run({ shadowMap: { enabled: false }, domElement: { height: 660 } }, scene, camera);
  const fallen = new T.Matrix4(); pole.getMatrixAt(20, fallen);
  const drawn = new T.Matrix4().fromArray(pole.instanceMatrix.array, 5 * 16);
  assert.ok(drawn.equals(fallen), 'the drawn copy of lamp 20 is its fallen pose');
  // Off (A/B pictures): every lamp outside the near batch is drawn.
  registry.disabled = true;
  registry.run({ shadowMap: { enabled: false }, domElement: { height: 660 } }, scene, camera);
  assert.equal(pole.count + near.count, 30);
});

// Sun shadows: both batches receive, and a shadow-only LOD1 batch casts.
const lampRow = (scene) => {
  const points = Array.from({ length: 30 }, (_, i) => ({ x: i * 29, y: 0.38, z: 0, heading: 0 }));
  const batch = (material, name) => {
    const mesh = new T.InstancedMesh(new T.BoxGeometry(.2, 7, .2), material, points.length);
    const o = new T.Object3D();
    points.forEach((p, i) => { o.position.set(p.x, p.y, p.z); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); });
    mesh.name = name; scene.add(mesh); return mesh;
  };
  const pole = batch(new T.MeshStandardMaterial(), 'waterfront-mast-frames');
  const head = batch(new T.MeshStandardMaterial(), 'waterfront-mast-lenses');
  const emitter = batch(new T.MeshBasicMaterial({ transparent: true, opacity: 0 }), 'waterfront-mast-emitters');
  const pool = batch(new T.MeshBasicMaterial(), 'pool');
  const falls = createFallingLamps(points, [pole, head], [pool, emitter]);
  const models = createLampModels(scene, '/root/', { mast: { pole, head, emitter, points } }, { load: async (url) => fakeModel(url.includes('_lod1') ? 6 : 32) });
  return { points, pole, head, emitter, falls, models };
};

test('lamp shadows: frames and lenses receive; the caster draws LOD1 frames in the shadow pass only, with the far program', async () => {
  const scene = new T.Group();   // no screen render: the nearest lamps cast
  const { points, pole, head, falls, models } = lampRow(scene);
  assert.deepEqual(await models.ready, [true]);
  for (const name of ['waterfront-mast-frames-near', 'waterfront-mast-lenses-near']) assert.equal(scene.getObjectByName(name).receiveShadow, true, name);
  assert.equal(scene.getObjectByName('waterfront-mast-emitters-near').receiveShadow, false);
  assert.ok(pole.receiveShadow && head.receiveShadow && !pole.castShadow && !head.castShadow, 'the drawn batches receive and do not cast');
  const caster = scene.getObjectByName('waterfront-mast-shadow');
  assert.ok(caster?.isInstancedMesh && !caster.frustumCulled);
  assert.equal(caster.castShadow, false, 'holding no lamp, it stays out of the shadow pass');
  // same geometry, material and instance-colour variant as the far frames: no shader program of its own
  assert.equal(caster.geometry, pole.geometry);
  assert.equal(caster.material, pole.material);
  assert.ok(caster.instanceColor && pole.instanceColor);
  const camera = new T.PerspectiveCamera();
  camera.position.set(3 * 29 + 4, 1.6, 6); camera.updateMatrixWorld();
  pole.onBeforeRender(null, scene, camera);
  assert.equal(caster.castShadow, true);
  const within = points.filter((p) => Math.hypot(p.x - camera.position.x, p.z - camera.position.z) < SHADOW_RANGE_M).length;
  caster.onBeforeShadow(null, caster, camera, camera, caster.geometry, null, null);
  assert.equal(caster.count, within, 'the lamps within SHADOW_RANGE_M cast');
  caster.onBeforeRender(null, scene, camera, caster.geometry, caster.material, null);
  assert.equal(caster.count, 0, 'and draw nothing in any other pass');
  // a fallen lamp's shadow lies with it
  assert.ok(falls.topple({ index: 3 }, 1, 0));
  falls.update(.7);
  pole.onBeforeRender(null, scene, camera);
  const m = new T.Matrix4(), f = new T.Matrix4();
  pole.getMatrixAt(3, f);
  const slot = [...Array(within).keys()].find((p) => { caster.getMatrixAt(p, m); return m.equals(f); });
  assert.ok(slot !== undefined, 'the caster holds lamp 3 in its fallen pose');
});

test('lamp shadows: at a screen render the lamps in the sun box whose shadow reaches the view cast, also from behind the camera', async () => {
  const { passCullFor } = await import('../src/render/pass-cull.ts');
  const scene = new T.Scene();
  const { pole, models } = lampRow(scene);
  assert.deepEqual(await models.ready, [true]);
  const camera = new T.PerspectiveCamera(50, 1, 0.15, 3000);
  camera.position.set(10 * 29 - 5, 1.6, 0); camera.lookAt(20 * 29, 1.6, 0); scene.add(camera);
  // a low sun behind the camera (west of it): shadows fall ahead, along +x; a 104 m box round the camera
  const sun = new T.DirectionalLight(0xffffff, 1);
  sun.castShadow = true;
  sun.position.set(camera.position.x - 300, 300, 0); sun.target.position.set(camera.position.x, 0, 0);
  Object.assign(sun.shadow.camera, { left: -52, right: 52, top: 52, bottom: -52, near: 1, far: 900 });
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun, sun.target);
  scene.updateMatrixWorld(true);
  const registry = passCullFor(scene);
  const caster = scene.getObjectByName('waterfront-mast-shadow');
  const shadowCount = () => { caster.onBeforeShadow(); return caster.count; };
  registry.run({ shadowMap: { enabled: true }, domElement: { height: 660 } }, scene, camera);
  const xs = Array.from({ length: shadowCount() }, (_, p) => caster.instanceMatrix.array[p * 16 + 12] / 29).sort((a, b) => a - b);
  assert.ok(xs.length >= 3 && xs.length <= 10, 'a few lamps in the box: ' + xs);
  assert.ok(xs.includes(9), 'lamp 9 (behind the camera, its shadow falls ahead into view) casts');
  // (the box's 104 m side across a 45 degree sun covers about 147 m of ground along x, lamps 7 to 12)
  assert.ok(xs.every((i) => i >= 6 && i <= 13), 'only lamps in the light box cast: ' + xs);
  assert.ok(pole.count > 0, 'the far batch still draws its lamps in view');
  // no shadow map (Low): nothing casts
  registry.run({ shadowMap: { enabled: false }, domElement: { height: 660 } }, scene, camera);
  assert.equal(shadowCount(), 0);
  assert.equal(caster.castShadow, false, 'and it is no shadow caster');
  // the sun's box away from the lamps: none cast
  registry.run({ shadowMap: { enabled: true }, domElement: { height: 660 } }, scene, camera);
  assert.equal(caster.castShadow, true);
  sun.position.z = sun.target.position.z = 400; sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
  registry.run({ shadowMap: { enabled: true }, domElement: { height: 660 } }, scene, camera);
  assert.equal(shadowCount(), 0);
  assert.equal(caster.castShadow, false);
});

test('nearestLamps keeps the cap nearest, in place', () => {
  const list = Int32Array.from([5, 1, 9, 3, 7]), d2 = new Float64Array(10);
  for (let i = 0; i < 10; i++) d2[i] = (i - 4) ** 2;
  assert.equal(nearestLamps(list, 5, d2, 8), 5, 'under the cap: all, untouched');
  assert.deepEqual([...list], [5, 1, 9, 3, 7]);
  assert.equal(nearestLamps(list, 5, d2, 2), 2);
  assert.deepEqual([...list.subarray(0, 2)].sort(), [3, 5]);
  assert.equal(SHADOW_LAMPS >= 30, true, 'room for a light box of lamps');
});
