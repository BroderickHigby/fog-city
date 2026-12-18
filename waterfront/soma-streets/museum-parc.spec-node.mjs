import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { museumId, museumVolumes, westRoofY } from './museum-site.mjs';
import { streetXZ, correctSomaCollider } from './grade.mjs';
import { addMuseumParc } from './museum-parc.js';

const tile=JSON.parse(fs.readFileSync(new URL('../../public/tiles/sf/t-1_2.collider.json',import.meta.url)));
const source=tile.buildings.find(b=>b.id===museumId);
function area(poly) {
  return Math.abs(poly.reduce((sum,[x,z],i)=>{
    const next=poly[(i+1)%poly.length];
    return sum+x*next[1]-z*next[0];
  },0))/2;
}

test('Museum Parc retains its surveyed footprint and courtyard on both roof levels',()=>{
  const corrected=correctSomaCollider(tile);
  const volumes=museumVolumes(source), sum=volumes.reduce((n,b)=>n+area(b.footprint),0);
  assert.equal(corrected.museumSource,source);
  assert.equal(volumes.length,3);
  assert.ok(Math.abs(sum-area(source.footprint))<.01);
  for(const shape of volumes)assert.ok(corrected.buildings.find(b=>b.id===shape.id));
  const parent=new T.Scene();
  assert.deepEqual(addMuseumParc(parent,{tiles:[corrected]}),[source]);
  parent.updateMatrixWorld(true);
  const lod=parent.getObjectByName('Museum Parc · 300 Third');
  for(const level of lod.levels) {
    const stone=level.object.getObjectByName('Museum Parc precast piers and bowed balconies');
    const glass=level.object.getObjectByName('Museum Parc recessed and curved apartment windows');
    assert.equal(glass.geometry.attributes.uv.count,glass.geometry.attributes.position.count);
    for(const [u,v,expected] of [[25,-24,52.7],[23,-73,westRoofY],[59,-67,westRoofY],[44,-74,null]]) {
      const [x,z]=streetXZ(u,v);
      const hit=new T.Raycaster(new T.Vector3(x,80,z),new T.Vector3(0,-1,0)).intersectObject(stone)[0];
      if(expected===null)assert.equal(hit,undefined,'courtyard must remain open');
      else assert.ok(Math.abs(hit.point.y-expected)<.025,'roof and collision elevation must agree');
    }
  }
  assert.ok(lod.levels[1].object.children[0].geometry.attributes.position.count<lod.levels[0].object.children[0].geometry.attributes.position.count*.4);
});

test('the gym canopy projects beyond the window line and the restaurant has a room behind its glass',()=>{
  const world={tiles:[correctSomaCollider(tile)]},scene=new T.Scene();
  addMuseumParc(scene,world);scene.updateMatrixWorld(true);
  const lod=scene.getObjectByName('Museum Parc · 300 Third');
  function storefrontRay(u,y) {
    const [x,z]=streetXZ(u,-6),[tx,tz]=streetXZ(u,-16);
    return new T.Raycaster(new T.Vector3(x,y,z),new T.Vector3(tx-x,0,tz-z).normalize());
  }
  for(const {object} of lod.levels) {
    const signs=object.getObjectByName('Third Street gym and restaurant signs');
    const shopGlass=object.getObjectByName('Museum Parc arcade display glass');
    const room=object.getObjectByName('Museum Parc sheltered shop interiors');
    const canopy=storefrontRay(49.7,10.86).intersectObject(signs)[0];
    assert.ok(canopy && canopy.distance>4.1 && canopy.distance<4.4);
    const ray=storefrontRay(34.22,9.23),glass=ray.intersectObject(shopGlass)[0],back=ray.intersectObject(room)[0];
    assert.ok(glass && back && back.distance-glass.distance>1.0,'space behind actual display glass');
  }
});
