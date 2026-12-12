import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {Group, Raycaster, ShaderLib, Vector3} from 'three';
import {createTileLoader} from '../../src/render/gltf-loader.ts';
import {fcUniforms} from '../../src/render/materials.ts';
import {ferryArrival} from './ferry-arrival.js';
import doc from '../../content/landmarks.json' with {type:'json'};

const entry = doc.landmarks.find(l => l.id === 'ferry-building');
const tick = () => new Promise(resolve => setImmediate(resolve));

// Keep references to the shared GLB materials before the instance is furnished.
function materialsBefore(scene) {
  const materials = new Map();
  scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    const source = mesh.material;
    materials.set(source.name, {mesh, source, hook:source.onBeforeCompile});
  });
  return materials;
}

function assertTowerDaylight(materials) {
  for (const name of ['tower_sandstone_shade', 'sandstone', 'sandstone_trim', 'light_clock_face']) {
    const {mesh, source, hook} = materials.get(name);
    assert.equal(mesh.material, source, name);
    assert.equal(source.onBeforeCompile, hook, name);
  }
  for (const name of ['tower_sandstone', 'tower_sandstone_trim', 'clock-surround', 'tower-arcade-band']) {
    const {mesh, source, hook} = materials.get(name);
    assert.equal(source.onBeforeCompile, hook, name);
    assert.notEqual(mesh.material, source, name);
    assert.equal(mesh.material.map, source.map, name);
    assert.notEqual(mesh.material.customProgramCacheKey(), source.customProgramCacheKey(), name);
    const shader = {...ShaderLib.standard, uniforms:{}};
    mesh.material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.fcNight, fcUniforms.fcNight, name);
    assert.match(shader.fragmentShader, /void main.*\bfcNight\b/s, name);
  }
}

test('a Ferry start preserves clock movement, daylight, open doors and the hall through the material upgrade', async t => {
  const previous = {self:globalThis.self, createImageBitmap:globalThis.createImageBitmap};
  globalThis.self = globalThis;
  globalThis.createImageBitmap = async () => ({width:1,height:1});
  t.after(() => {
    for (const [k,v] of Object.entries(previous)) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  });
  const root = new Group();
  const loader = createTileLoader();
  const parse = bytes => loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
  let previewMaterials;
  const terminal = ferryArrival(root,{loadAsync: async url => {
    const bytes = await readFile(new URL(url));
    assert.ok(bytes.length < 2500000);
    const gltf = await parse(bytes);
    previewMaterials = materialsBefore(gltf.scene);
    return gltf;
  }},true,()=>{});
  let retired;
  const ready = new Promise(resolve => terminal.place(entry,()=>3,{retire(id){retired=id;resolve();}}));
  await ready;
  assert.equal(retired, entry.id);
  assert.equal(terminal.stage, 'preview');
  assertTowerDaylight(previewMaterials);
  const hall = root.getObjectByName('Ferry market hall');
  const hand = root.getObjectByName('clock_hour_N');
  const before = hand.quaternion.clone();
  terminal.update(480);
  assert.ok(hand.quaternion.angleTo(before) > .1);
  const preview = root.getObjectByName('landmark:ferry-building');
  assert.equal(preview.position.y, 3);
  preview.position.set(0,0,0); preview.rotation.set(0,0,0);
  root.updateMatrixWorld(true);
  const ray = new Raycaster();
  // Both entrances should see through the crossing, with a solid bay on each side.
  for (const [z, direction, door] of [[-5,1,1.68],[57,-1,50.81]]) {
    ray.set(new Vector3(0,1.7,z),new Vector3(0,0,direction));
    assert.equal(ray.intersectObject(root).length, 0, 'clear passage from z=' + z);
    for (const x of [-2,2]) {
      ray.set(new Vector3(x,1.7,z),new Vector3(0,0,direction));
      const hit = ray.intersectObject(root)[0];
      assert.ok(hit && Math.abs(hit.point.z - door) < .4, 'intact door flank at x=' + x + ', z=' + door);
    }
  }
  // The southern gable must cover the old belt course and rise above the parapet.
  for (const y of [2, 6.94, 11, 13.4, 16.7]) {
    ray.set(new Vector3(-112,y,27),new Vector3(1,0,0));
    assert.equal(ray.intersectObject(root)[0]?.object.name, 'Ferry Building · south fanlight');
  }
  const detail = await readFile(new URL('../../public/models/ferry-building.glb',import.meta.url));
  const {scene:full} = await parse(detail);
  const fullMaterials = materialsBefore(full);
  terminal.detail(full);
  assert.equal(terminal.stage,'detail');
  assertTowerDaylight(fullMaterials);
  assert.equal(root.children.length,0);
  assert.ok(hall && full.getObjectByName('Ferry market hall') === hall);
});

test('a late preview cannot hide the detailed model or resurrect a disposed city', async () => {
  for (const action of ['detail','dispose']) {
    const root = new Group();
    const terminal = ferryArrival(root,{loadAsync:async()=>({scene:new Group()})},true,()=>{});
    terminal.place(entry,()=>0,{retire(){assert.fail('late preview attached');}});
    terminal[action](new Group());
    await tick();
    assert.equal(root.children.length,0);
    assert.notEqual(terminal.stage,'preview');
  }
  const remote = ferryArrival(new Group(),{loadAsync(){assert.fail('distant spawn requested preview');}},false,()=>{});
  remote.detail(new Group());
  assert.equal(remote.stage,'detail');
});
