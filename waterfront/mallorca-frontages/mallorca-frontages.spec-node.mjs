import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Scene } from 'three';
import { createPradoFrontages } from '../prado-frontages/index.js';
import { sites } from './sites.mjs';

const tile=JSON.parse(readFileSync(new URL('../../public/tiles/sf/t-8_-2.collider.json',import.meta.url)));
const survey=new Map(tile.buildings.map(b=>[b.id,b]));
test('each modeled Mallorca or Alhambra address retains its surveyed parcel and collision volume',()=>{
  assert.equal(new Set(sites.map(s=>s.parcel)).size,sites.length);
  assert.deepEqual(sites.filter(s=>s.side!==undefined).map(s=>s.address),
    ['180 Mallorca Way','165 Mallorca Way','201 Mallorca Way','90 Alhambra Street']);
  for(const site of sites)assert.equal(survey.get(site.id).meta.parcel,site.parcel);
  const neighborhood={...tile,buildings:sites.map(s=>survey.get(s.id))};
  const scene=new Scene(),original=JSON.stringify(tile),block=createPradoFrontages(scene,{tiles:[neighborhood]});
  assert.deepEqual(block.replacedIds,sites.map(s=>s.id));
  assert.equal(JSON.stringify(tile),original);
  assert.equal(block.info().draws,4);
  assert.ok(block.info().triangles>15000&&block.info().triangles<40000);
  scene.traverse(m=>{if(m.geometry)assert.ok(m.geometry.attributes.position.array.every(Number.isFinite));});
  block.update({x:-3915.1,z:-789.4});assert.equal(block.info().visible,true);
  block.update({x:-4515,z:-789});assert.equal(block.info().visible,false);
  block.dispose();assert.equal(scene.children.length,0);
});
