import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Group, Raycaster, ShaderLib, Vector3 } from 'three';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { writeOpeningCab } from '../load-time/cab-pack.mjs';
import { createTaxiLighting, lampWeather, setLampWeather } from './index.js';
import { fitHeadlight } from './lens.js';

// Node lacks an image decoder. Load the real meshes, materials and lamp metadata.
globalThis.self ??= globalThis;
globalThis.createImageBitmap ??= async () => ({ width: 1, height: 1, close() {} });

test('opening and full cabs expose four LED projectors through glass and glow forward', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'projectors-'));
  const previous = lampWeather.id;
  t.after(() => setLampWeather(previous));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const opening = await writeOpeningCab(dir);
  const full = new URL('../assets/cab/cab-cross-open-web.glb', import.meta.url);
  for (const file of [join(dir, opening.model), full]) {
    const bytes = await readFile(file);
    const { scene: model } = await createGltfLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
    model.updateMatrixWorld(true);
    const bulbs = model.getObjectByName('cab').userData.lampPoints.headBulbs;
    assert.equal(bulbs.length, 2);
    const meshes = model.getObjectsByProperty('isMesh', true);
    const lens = meshes.find(mesh => mesh.material.name === 'light_headlight');
    const optics = fitHeadlight(lens.material, bulbs, true);
    const shader = { ...ShaderLib.standard, uniforms: {} };
    lens.material.onBeforeCompile(shader);
    assert.equal(lens.material.userData.lensSpec.kind, 'led');
    assert.equal(shader.uniforms.uCore, optics.uCore);
    assert.deepEqual(shader.uniforms.uBulbs.value.slice(0, 2).map(v => v.toArray()), bulbs);

    const anchors = [];
    for (const [x, y, z] of bulbs) for (const side of [-1, 1]) {
      const ray = new Raycaster(new Vector3(side * x, y, -3), new Vector3(0, 0, 1));
      const [cover, dome] = ray.intersectObject(model, true);
      assert.equal(cover.object.material.name, 'glass');
      assert.ok(cover.object.material.transparent);
      assert.equal(dome.object, lens);
      assert.ok(dome.point.z > z && dome.point.z < z + .004, 'projector just behind its focal point');
      anchors.push(new Vector3(side * x, y, z - .02));
    }

    // The paths above include the paint. Omit it now to skip canvas-based fleet decals.
    for (const mesh of meshes) if (mesh.material.name === 'paint') mesh.removeFromParent();
    const body = new Group().add(model);
    const lights = createTaxiLighting({ model, body });
    const { position, lampNormal, lampLevel } = lights.glow.geometry.attributes;
    const slots = lights.info().glows.flatMap((role, i) => role === 'head' ? [i] : []);
    assert.equal(slots.length, 4);
    lights.setWeather('clear');
    lights.update({ speed: 10 }, true, 1);
    const day = slots.map(i => lampLevel.getX(i));
    lights.setWeather('dusk');
    lights.update({ speed: 10 }, false, 1);
    for (const [k, i] of slots.entries()) {
      assert.ok(i < lights.glow.geometry.drawRange.count, 'projector included in the shared glow draw');
      const point = new Vector3().fromBufferAttribute(position, i);
      const match = anchors.findIndex(anchor => anchor.distanceTo(point) < .001);
      assert.ok(match >= 0, 'one glow in front of each projector');
      anchors.splice(match, 1);
      assert.equal(lampNormal.getZ(i), -1);
      assert.ok(lampLevel.getX(i) > day[k], 'brighter at dusk even with the brakes off');
    }
  }
});
