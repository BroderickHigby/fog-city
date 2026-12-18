import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Scene } from 'three';
import { frontages } from './sites.mjs';
import { createPradoFrontages } from './index.js';
import { planHouse } from '../marina-houses/plan.mjs';

const tiles=[-2,-3].map(z=>JSON.parse(readFileSync(new URL('../../public/tiles/sf/t-9_'+z+'.collider.json',import.meta.url))));
const records=new Map(tiles.flatMap(tile=>tile.buildings.map(b=>[b.id,b])));

test('adjoining west Scott elevations use the original city lot vertices and face the Prado approach',()=>{
  const paired=frontages.filter(f=>f.address.startsWith('37'));
  const ends=paired.map(site=>{
    const lot=planHouse(records.get(site.id),81,0,site.type);assert.ok(lot.nx>.98);
    const along=([x,z])=>x*lot.ux+z*lot.uz;
    return [Math.min(...lot.shell.map(along)),Math.max(...lot.shell.map(along))];
  });
  for(let i=1;i<5;i++)assert.ok(ends[i][0]-ends[i-1][1]<.2,'attached Scott parcels');
  assert.equal(new Set(paired.map(s=>s.type)).size,7);
  assert.deepEqual(frontages.filter(s=>s.returnAngle!==undefined).map(s=>s.address),['1801 Jefferson','2000 Beach','3825 Scott']);
});

test('the normal scene replaces each surveyed volume once and culls the detail away from Scott',()=>{
  const scene=new Scene(),original=JSON.stringify(tiles),view=createPradoFrontages(scene,{tiles});
  assert.deepEqual(view.replacedIds,frontages.map(s=>s.id));
  assert.equal(original,JSON.stringify(tiles));
  assert.ok(view.info().triangles>2600);assert.ok(view.info().triangles<32000);
  assert.ok(view.info().draws<=4);
  view.update({x:-4247.8,z:-1006.1});assert.equal(view.info().visible,true);
  view.update({x:-3301,z:-950});assert.equal(view.info().visible,false);
  view.dispose();assert.equal(scene.children.length,0);
});
