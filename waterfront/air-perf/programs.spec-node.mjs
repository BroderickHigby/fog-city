// The GPU programs of a start: what is asked for ahead of the first picture, what waits for the menu, and what
// stays of a program once it is linked.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createLowSky } from '../low-sky.js';
import { createLateWarm, LATE_AT_ONCE } from './start-queue.js';
import { releaseProgramText } from './program-text.js';

test('the light sky gives the scene its fog before the first weather, so a program built ahead has fog too', () => {
  const scene = new T.Scene(), renderer = { toneMappingExposure: 1 };
  const sky = createLowSky(scene, renderer), fog = scene.fog;
  assert.equal(fog?.isFogExp2, true);
  sky.setWeather('clear');
  assert.equal(scene.fog, fog);
  assert.ok(fog.density > 0);
  const clear = fog.density, color = fog.color.getHex();
  sky.setWeather('fog');
  assert.equal(scene.fog, fog);
  assert.ok(fog.density > clear);
  assert.notEqual(fog.color.getHex(), color);
});

/** three's renderer as the late warm-up uses it: a program per material, linked when the test says so. */
function renderer({ parallel = true } = {}) {
  const properties = new Map(), asked = [];
  return {
    asked,
    extensions: { get: (name) => (parallel && name === 'KHR_parallel_shader_compile' ? {} : null) },
    properties: { get: (material) => { if (!properties.has(material)) properties.set(material, {}); return properties.get(material); } },
    compile(objects, camera, scene) {
      assert.equal(scene.isScene, true);
      const materials = new Set();
      objects.traverse((object) => [object.material].flat().forEach((material) => materials.add(material)));
      for (const material of materials) {
        const own = this.properties.get(material);
        if (!own.currentProgram) { own.currentProgram = { program: {}, ready: false, uniforms: 0, isReady() { return this.ready; }, getUniforms() { this.uniforms++; } }; asked.push(material); }
      }
      return materials;
    },
  };
}
function street(count) {
  const scene = new T.Scene(), meshes = [];
  for (let i = 0; i < count; i++) { const mesh = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial()); scene.add(mesh); meshes.push(mesh); }
  return { scene, meshes };
}

test('the late warm-up asks for a few programs at a time and takes each to its first use, one a frame', () => {
  const gpu = renderer(), { scene, meshes } = street(LATE_AT_ONCE + 3);
  meshes[0].visible = false; // (a hidden part too: it shows when the player comes near)
  const known = meshes[2].material;
  gpu.properties.get(known).currentProgram = { program: {}, isReady: () => true, getUniforms() { assert.fail('asked again'); } };
  const late = createLateWarm({ renderer: gpu, scene, camera: new T.PerspectiveCamera(), enabled: true });

  assert.equal(late.step(), true);
  assert.equal(gpu.asked.length, LATE_AT_ONCE);
  assert.equal(gpu.asked[0], meshes[0].material);
  assert.ok(!gpu.asked.includes(known), 'its program was there');
  assert.equal(late.step(), true);
  assert.equal(gpu.asked.length, LATE_AT_ONCE, 'no more while these link');

  const programs = gpu.asked.map((material) => gpu.properties.get(material).currentProgram);
  programs.forEach((program) => { program.ready = true; });
  for (let used = 1; used <= LATE_AT_ONCE; used++) {
    assert.equal(late.step(), true);
    assert.equal(programs.filter((program) => program.uniforms).length, used);
  }
  late.step();
  assert.equal(gpu.asked.length, LATE_AT_ONCE + 2);
  for (const material of gpu.asked) gpu.properties.get(material).currentProgram.ready = true;
  for (let i = 0; i < 2; i++) late.step();
  assert.equal(late.step(), false);
  assert.deepEqual(late.info(), { on: true, built: LATE_AT_ONCE + 2, done: true, left: 0, linking: 0 });
});

test('the late warm-up goes on when a material is let go, and does nothing where links stop the page', () => {
  const gpu = renderer(), { scene, meshes } = street(2);
  const late = createLateWarm({ renderer: gpu, scene, camera: new T.PerspectiveCamera(), enabled: true });
  late.step();
  for (const mesh of meshes) gpu.properties.get(mesh.material).currentProgram.program = undefined; // (three's destroy)
  assert.equal(late.step(), false);
  assert.equal(late.info().done, true);

  const slow = renderer({ parallel: false }), other = street(2);
  assert.equal(createLateWarm({ renderer: slow, scene: other.scene, camera: new T.PerspectiveCamera(), enabled: true }).step(), false);
  assert.equal(slow.asked.length, 0);
});

test('the text of a program goes when three deletes its two shaders', () => {
  const log = [];
  const gl = {
    attachShader: (program, shader) => log.push(['attach', program.id, shader.id]),
    detachShader: (program, shader) => log.push(['detach', program.id, shader.id]),
    shaderSource: (shader, text) => log.push(['text', shader.id, text]),
    deleteShader: (shader) => log.push(['delete', shader?.id ?? null]),
  };
  const stats = releaseProgramText(gl);
  const program = { id: 'p' }, vertex = { id: 'v' }, fragment = { id: 'f' };
  gl.attachShader(program, vertex); gl.attachShader(program, fragment);
  log.length = 0;
  gl.deleteShader(vertex); gl.deleteShader(fragment);
  // (the text first: WebGL refuses it on a deleted shader)
  assert.deepEqual(log, [['text', 'v', ''], ['detach', 'p', 'v'], ['delete', 'v'], ['text', 'f', ''], ['detach', 'p', 'f'], ['delete', 'f']]);
  log.length = 0;
  gl.deleteShader(vertex); gl.deleteShader(null); gl.deleteShader({ id: 'never attached' });
  assert.deepEqual(log, [['delete', 'v'], ['delete', null], ['delete', 'never attached']]);
  assert.equal(stats.released, 2);
});
