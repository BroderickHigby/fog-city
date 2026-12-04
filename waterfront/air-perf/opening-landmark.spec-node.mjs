import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Group } from 'three';
import { LandmarkLayer } from '../../src/render/landmark-layer.ts';
import { ModelRegistry } from '../../src/render/model-registry.ts';
import { replaceLandmarkWorld } from '../../src/io/landmark-world.ts';
import { splitLandmarks } from '../city/landmarks.js';
import { prepareOpeningGrid } from '../sticky/opening-grid.mjs';
import { createDriveStart, footprintBounds, pendingLandmark } from './drive-start.mjs';

const read = name => JSON.parse(fs.readFileSync(new URL(name, import.meta.url)));
const roads = read('../../public/tiles/sf/roads.json');
const doc = read('../../content/landmarks.json');
const id = 'pier39-garage', garage = doc.landmarks.find(e => e.id === id);
const initial = { x:-1293.760168373044, z:-1377.68852140315 };
const grid = prepareOpeningGrid(roads, new URLSearchParams()).grid;
const [site] = splitLandmarks({landmarks:[garage]}, grid).spawn;
const tile = read('../../public/tiles/sf/t-4_-3.collider.json');
const piece = replaceLandmarkWorld([tile], 'sf').tiles[0].buildings.find(e => e.id === garage.replacesBuildingIds[0]);
const bounds = new Map([[id,footprintBounds([piece])]]);

test('normal Beach Street grid differs from the original Wharf route spawn; named views keep their own spawn', () => {
  assert.equal(grid.x, -1592.8308430528937); assert.equal(grid.z, -1356.871387005387);
  assert.ok(Math.hypot(grid.x-initial.x,grid.z-initial.z)>295);
  for (const q of ['view=wharf','sight=coit-tower','perf=1','fly=1','tune=race','opening=0']) {
    assert.equal(prepareOpeningGrid(roads,new URLSearchParams(q)).wanted,false);
  }
});

test('actual grid holds Drive until the delayed garage is attached and drawn with no nearby material holds', async () => {
  let finish; const result=new Promise(r=>{finish=r});
  const reg=new ModelRegistry({load:()=>result,clone:g=>g.clone(),fallback:()=>new Group(), available:null},{});
  const land=new LandmarkLayer({landmarks:[garage]},reg,()=>0,()=>{});
  const at={...initial}, c={}, s={};
  const street = p => pendingLandmark([site], bounds, p, id=>land.hasModel(id));
  const gate=createDriveStart({at:()=>at,camera:c,scene:s,street});
  gate.begin();gate.drawn();assert.equal(gate.ready,true,'the older spawn is clear');
  Object.assign(at,grid);gate.begin();gate.drawn();assert.equal(gate.ready,false);
  assert.equal(gate.info().reason,id);
  finish(new Group());await new Promise(resolve=>setImmediate(resolve));
  assert.ok(land.group.getObjectByName('landmark:'+id));
  gate.begin();gate.held(c,s,null,null,'visible texture');gate.drawn();assert.equal(gate.ready,false);
  gate.begin();gate.drawn();assert.equal(gate.ready,true);
});

test('the surveyed edge of a long facade is protected even outside the origin radius', () => {
  const p={x:bounds.get(id)[0]-110, z:grid.z};assert.ok(Math.hypot(site.x-p.x,site.z-p.z)>120);
  assert.equal(pendingLandmark([site],bounds,p,()=>false),id);
  assert.equal(pendingLandmark([site],bounds,initial,()=>false),null);
});
