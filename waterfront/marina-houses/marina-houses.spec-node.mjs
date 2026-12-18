import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import * as T from 'three';
import { restoreMarinaHouseTiles, splitMarinaPair } from './parcels.mjs';
import { ringArea } from '../marina-landmarks/geometry.js';
import { ELEVATIONS } from './elevations.mjs';
import { LOTS } from './lots.mjs';
import { planHouse } from './plan.mjs';
import { createMarinaHouses } from './index.js';
import { createPradoFrontages } from '../prado-frontages/index.js';

const directory=new URL('../../public/tiles/sf/',import.meta.url);
const originalTiles=readdirSync(directory).filter(file=>/^t-(7|8|9|10)_-[23]\.collider\.json$/.test(file))
  .map(file=>JSON.parse(readFileSync(new URL(file,directory))));
const tiles=restoreMarinaHouseTiles(originalTiles);
const records=new Map(tiles.flatMap(tile=>tile.buildings.map(b=>[b.id,b])));
const shared=records.get('201006.0035372');
for(const record of splitMarinaPair(shared))records.set(record.id,record);

test('the missing parcel gets a single collision shape and the two adjoining addresses retain their survey hull',()=>{
  assert.equal(restoreMarinaHouseTiles(tiles).flatMap(t=>t.buildings.filter(b=>b.id==='marina-159')).length,1);
  const split=splitMarinaPair(shared);
  assert.ok(Math.abs(split.reduce((sum,r)=>sum+Math.abs(ringArea(r.footprint)),0)-Math.abs(ringArea(shared.footprint)))<.001);
});

test('every planned boulevard frontage has a surveyed residential footprint and a usable street wall',()=>{
  assert.equal(new Set(LOTS.map(lot=>lot[0])).size,LOTS.length);
  assert.ok(LOTS.length>=95);
  for(const [id,addr,theta,style] of LOTS){
    const b=records.get(id);assert.match(b.meta.use,/Residential/);
    const p=planHouse(b,theta,addr,style);
    assert.ok(p.width>=3 && p.width<32,id+' street wall width');
    assert.ok(p.shell.length>=3 && p.projection>=.9 && p.projection<3.3);
    for(const [x,z] of p.shell)assert.ok((x-p.x)*p.nx+(z-p.z)*p.nz<.001);
    assert.ok(p.nz<-.45,id+' wall points toward the boulevard');
  }
});

test('photographed east and west houses retain individual elevations',()=>{
  const styles=new Map(LOTS.map(([,n,,style])=>[n,style]));
  for(const [addr,style] of [[145,'tudor'],[151,'turret'],[155,'classical'],[369,'timber'],[455,'tudor'],
    [465,'gabled'],[601,'loggia'],[611,'gabled'],[655,'arched'],[699,'loggia']]) assert.equal(styles.get(addr),style);
  assert.ok(new Set(styles.values()).size>=10);
  assert.ok(Object.keys(ELEVATIONS).length>=86);
  for(const [address,[profile]] of Object.entries(ELEVATIONS))assert.equal(styles.get(Number(address)),profile,address);
});

test('street geometry builds in the normal scene, culls along either approach, and hides only its own stock volumes',()=>{
  const scene=new T.Scene(), houses=createMarinaHouses(scene,{tiles});
  const expected=LOTS.filter(([id])=>id!=='marina-711').flatMap(([id])=>records.has(id+'-tower')?[id,id+'-tower']:[id]);
  assert.deepEqual(houses.replacedIds,expected);
  assert.equal(houses.info().homes,LOTS.length);
  // Pass 3 (marina-blvd-3, owner: "highest-definition Marina Boulevard") raises the row's cap from 65,000.
  // The fine tier draws inside BOULEVARD.fineRange only; the tiers that draw to 465 m stay under 80,000.
  assert.ok(houses.info().triangles>22000 && houses.info().triangles<190000);
  assert.ok(houses.info().triangles-houses.info().fineTriangles<80000);
  for(const camera of [{x:-3605,z:-1110},{x:-4510,z:-1100}]){
    houses.update(camera);
    assert.ok(houses.info().visibleDetails>1 && houses.info().visibleDetails<houses.info().blocks);
  }
  houses.update({x:0,z:0});assert.equal(houses.info().visibleDetails,0);
  houses.dispose();assert.equal(scene.children.length,0);
});

test('both authored residential blocks light some whole windows at night and restore daytime glazing', () => {
  for (const build of [createMarinaHouses, createPradoFrontages]) {
    const scene = new T.Scene(), houses = build(scene, {tiles}), bits = new Set();
    let glass;
    scene.traverse(mesh => {
      const occupancy = mesh.geometry?.getAttribute('roomOccupied');
      if (!occupancy) return;
      glass = mesh.material;
      assert.equal(occupancy.count, mesh.geometry.getAttribute('position').count);
      for (const value of occupancy.array) bits.add(value);
    });
    assert.deepEqual([...bits].sort(), [0,1]);
    const shader = {...T.ShaderLib.standard, uniforms:{}};
    glass.onBeforeCompile(shader);
    houses.setWeather('night');
    assert.equal(shader.uniforms.roomGlow.value, 1);
    houses.setWeather('morning');
    assert.equal(shader.uniforms.roomGlow.value, 0);
    houses.dispose();
  }
});
