import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createLampModels } from './street-lamp-models.js';
import { createFallingLamps } from './falling-lamps.js';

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
  const models = createLampModels(scene, '/root/', { mast: { pole, head, emitter, points } }, {
    load: async (url) => { requested.push(url); return fakeModel(url.includes('_lod1') ? 6 : 32); },
  });
  models.setWeather('dusk');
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
  const glare = scene.getObjectByName('waterfront-mast-glare');
  assert.ok(glare?.isPoints && glare.visible && glare.material.opacity > 0, 'night glare sprites are on at dusk');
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
  const spot = glare.geometry.getAttribute('position');
  assert.ok(Math.abs(spot.getX(3) - points[3].x) < 2.5 && spot.getY(3) > 6 && spot.getY(3) < 8, 'glare sits at the lens of lamp 3');
  // a topple rotates the far instance; the near copy follows on the next frame
  assert.ok(falls.topple({ index: 3 }, 1, 0));
  falls.update(.7);
  pole.onBeforeRender(null, scene, camera);
  near.getMatrixAt(0, m); pole.getMatrixAt(3, f);
  assert.ok(m.equals(f));
  const e = new T.Matrix4(); scene.getObjectByName('waterfront-mast-emitters-near').getMatrixAt(0, e);
  assert.equal(e.determinant(), 0, 'a fallen lamp loses its glow in the near batch too');
  assert.ok(spot.getY(3) < -1000, 'and its glare sprite');
  assert.ok(spot.getY(4) > 6, 'the next lamp keeps its glare');
  falls.reset();
  models.setWeather('clear');
  assert.equal(nearLens.material.emissiveIntensity, 0);
  assert.equal(glare.visible, false, 'no glare in clear daylight');
});
