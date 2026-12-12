import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {Group, Raycaster, Vector3} from 'three';
import {createTileLoader} from '../../src/render/gltf-loader.ts';
import {ferryArrival} from './ferry-arrival.js';
import doc from '../../content/landmarks.json' with {type:'json'};

const entry = doc.landmarks.find(l => l.id === 'ferry-building');
const tick = () => new Promise(resolve => setImmediate(resolve));

test('a Ferry start draws its clock, keeps the doors open and preserves the hall through the material upgrade', async t => {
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
  const terminal = ferryArrival(root,{loadAsync: async url => {
    const bytes = await readFile(new URL(url));
    assert.ok(bytes.length < 2500000);
    return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
  }},true,()=>{});
  let retired;
  const ready = new Promise(resolve => terminal.place(entry,()=>3,{retire(id){retired=id;resolve();}}));
  await ready;
  assert.equal(retired, entry.id);
  assert.equal(terminal.stage, 'preview');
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
  const full = new Group();
  terminal.detail(full);
  assert.equal(terminal.stage,'detail');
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
