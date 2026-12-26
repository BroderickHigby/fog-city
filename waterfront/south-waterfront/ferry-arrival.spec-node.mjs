import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {BufferGeometry, Group, Raycaster, ShaderLib, Vector3} from 'three';
import {createTileLoader} from '../../src/render/gltf-loader.ts';
import {fcUniforms} from '../../src/render/materials.ts';
import {ferryArrival} from './ferry-arrival.js';
import {floor} from './ferry-hall-plan.mjs';
import {ferryTransform} from './plan.mjs';
import doc from '../../content/landmarks.json' with {type:'json'};

const entry = doc.landmarks.find(l => l.id === 'ferry-building');
const tick = () => new Promise(resolve => setImmediate(resolve));
const site = ferryTransform();
function at(x, z) {
  const [east, south] = site.toWorld(x, z);
  return {x: east, y: 4, z: south};
}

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
  for (const name of ['tower_sandstone_shade', 'light_clock_face']) {
    const {mesh, source, hook} = materials.get(name);
    assert.equal(mesh.material, source, name);
    assert.equal(source.onBeforeCompile, hook, name);
  }
  for (const name of ['tower_sandstone', 'tower_sandstone_trim', 'clock-surround', 'tower-arcade-band', 'west_portico_ashlar', 'sandstone', 'sandstone_trim']) {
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
  terminal.updateMarket(null, at(0, -25)); // starting street
  assert.equal(hall.getObjectByName('Market arcade'), undefined);
  const hand = root.getObjectByName('clock_hour_N');
  const before = hand.quaternion.clone();
  terminal.update(480);
  assert.ok(hand.quaternion.angleTo(before) > .1);
  const preview = root.getObjectByName('landmark:ferry-building');
  assert.equal(preview.position.y, 3);
  preview.position.set(0,0,0); preview.rotation.set(0,0,0);
  root.updateMatrixWorld(true);
  const ray = new Raycaster();
  // Shoppers have a continuous floor through the crossing before the first visit.
  for (const [x,z] of [[0,6],[0,21],[0,22],[0,27],[0,32],[0,33],[0,45],[-95,27],[95,27]]) {
    ray.set(new Vector3(x,1,z),new Vector3(0,-1,0));
    assert.ok(Math.abs(ray.intersectObject(hall)[0].point.y - floor) < .001);
  }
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
  terminal.updateMarket(at(0, -8));
  const nave = hall.getObjectByName('Market arcade');
  assert.ok(nave?.visible);
  // The full model is made ready while its twin, with the hall in it, still stands there.
  terminal.dress(full);
  assertTowerDaylight(fullMaterials);
  assert.equal(terminal.stage,'preview');
  assert.ok(hall.parent && hall.parent !== full && root.children.length === 1);
  const stone = fullMaterials.get('tower_sandstone').mesh.material;
  terminal.detail(full);
  assert.equal(terminal.stage,'detail');
  assert.equal(fullMaterials.get('tower_sandstone').mesh.material, stone, 'its stone is dressed once');
  assertTowerDaylight(fullMaterials);
  assert.equal(root.children.length,0);
  assert.ok(hall && full.getObjectByName('Ferry market hall') === hall);
  assert.equal(full.getObjectByName('Market arcade'), nave);
  terminal.updateMarket(at(0, -15));
  assert.ok(nave.visible, 'keep the shops while backing away from the front door');
  terminal.updateMarket(at(0, -30));
  assert.ok(!nave.visible);
  terminal.updateMarket(at(0, 60));
  assert.ok(nave.visible, 'reuse the same shops on approach from Back Plaza');
});

// Give each yield a whole frame, independent of the speed of the test host.
function marketFrames(t) {
  let clock = 0;
  t.mock.method(performance, 'now', () => (clock += 5));
  const previous = globalThis.document, sheets = [];
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  globalThis.document = {createElement() {
    const ctx = new Proxy({}, { get: (_, key) => key === 'createLinearGradient'
      ? () => ({addColorStop() {}}) : () => {} });
    const sheet = {getContext: () => ctx};
    sheets.push(sheet);
    return sheet;
  }};
  return sheets;
}

test('only a walker prewarms the shops across frames and a shell upgrade keeps the same job', async t => {
  const root = new Group(), full = new Group();
  const terminal = ferryArrival(root, null, true, () => {}, Promise.resolve(new Group()));
  await new Promise(resolve => terminal.place(entry, () => 3, {retire: resolve}));
  const hall = root.getObjectByName('Ferry market hall');
  const sheets = marketFrames(t);
  terminal.updateMarket(null, at(0, -25)); // starting grid
  terminal.updateMarket(null, at(0, -8)); // driving
  terminal.updateMarket(at(0, -80));
  assert.equal(sheets.length, 0);
  for (let i=0;i<30;i++) terminal.updateMarket(at(0, -28));
  assert.equal(sheets.length, 1);
  assert.equal(hall.getObjectByName('Market arcade'), undefined, 'no partial stalls');
  terminal.detail(full);
  for (let i=0;i<100;i++) terminal.updateMarket(at(0, -23));
  const nave = full.getObjectByName('Market arcade');
  assert.equal(nave.parent, hall);
  assert.equal(nave.visible, false);
  assert.equal(sheets.length, 1);
  assert.equal(nave.children[0].children[2].material.map.image, sheets[0]);
  terminal.updateMarket(at(0, -8));
  assert.ok(nave.visible);
  assert.equal(full.getObjectsByProperty('name', 'Market arcade').length, 1);
});

test('a jump from Back Plaza completes a partial build and disposal frees an unfinished one', t => {
  const models = [new Group(), new Group()];
  const terminals = models.map(model => {
    const terminal = ferryArrival(new Group(), null, false, () => {});
    terminal.detail(model);
    return terminal;
  });
  const sheets = marketFrames(t);
  const disposed = t.mock.method(BufferGeometry.prototype, 'dispose');
  for (const terminal of terminals) {
    for (let i=0;i<32;i++) terminal.updateMarket(at(0, 76));
  }
  assert.equal(sheets.length, 2);
  assert.equal(disposed.mock.callCount(), 0);
  terminals[0].dispose();
  assert.ok(disposed.mock.callCount() > 0, 'detached geometry disposed');
  assert.equal(sheets[0].width, 0);
  terminals[0].updateMarket(at(0, 58));
  assert.equal(models[0].getObjectByName('Market arcade'), undefined);
  terminals[1].updateMarket(at(0, 58));
  assert.ok(models[1].getObjectByName('Market arcade').visible);
  assert.equal(sheets[1].width, 2048);
  assert.equal(sheets.length, 2, 'finish the existing atlas');
});

test('a direct arrival in either market wing works before or after the detailed model loads', () => {
  const model = new Group();
  const terminal = ferryArrival(new Group(), null, false, () => {});
  terminal.updateMarket(at(-95, 27));
  terminal.detail(model);
  const nave = model.getObjectByName('Market arcade');
  assert.ok(nave?.visible);
  terminal.updateMarket(null, at(70, -10));
  assert.ok(!nave.visible);
  terminal.updateMarket(null, at(95, 27));
  assert.ok(nave.visible, 'camera inside the hall');
  assert.equal(model.getObjectsByProperty('name', 'Market arcade').length, 1);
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
