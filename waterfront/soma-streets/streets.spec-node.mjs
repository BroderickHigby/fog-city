import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { heightOnField } from '../../src/sim/world.ts';
import { drapePavement } from '../../src/render/pavement-drape.ts';
import { wheelSupports } from '../suspension.mjs';
import { correctSomaCollider, streetXZ, stairSurface, stairs, zones } from './grade.mjs';
import { correctSomaTile } from './frontages.js';

const assets=new URL('../../public/tiles/sf/',import.meta.url);
const read=id=>JSON.parse(fs.readFileSync(new URL(id+'.collider.json',assets)));
const original=new Map([...zones].map(id=>[id,read(id)]));
const tiles=new Map([...original].map(([id,tile])=>[id,correctSomaCollider(tile)]));
const field=(x,z)=>tiles.get('t'+Math.floor(x/500)+'_'+Math.floor(z/500)).ground;
const surface=(x,z)=>heightOnField(field(x,z),x,z);
const at=(u,v)=>surface(...streetXZ(u,v));

test('both SoMa streets carry the cab through the intersection across every lane',()=>{
  for(const [third,start,end,half] of [[true,-140,117,7.35],[false,-125,130,5.7]]) {
    const heading=Math.atan2(46.63,-47.59)+(third?0:Math.PI/2);
    for(let t=start;t<=end;t+=1.5) {
      const road=d=>third?[t,d]:[d,t];
      assert.ok(Math.abs(at(...road(-half))-at(...road(half)))<.10);
      for(let lane=-half+1;lane<=half-.6;lane+=2.5){
        const [x,z]=streetXZ(...road(lane));
        const w=wheelSupports({x,z,heading},surface);
        assert.ok(Math.max(Math.abs(w[0]-w[1]),Math.abs(w[2]-w[3]))<.055,'a parcel or loading ramp lifted one side of the taxi');
      }
    }
  }
  assert.ok(at(0,138)-at(0,0)>4.88,'Folsom must climb towards Hawthorne');
  assert.ok(at(-90,0)-at(-90,-17)>4.6,'the loading ramp stays below the sidewalk');
  for(const v of [18,22,26,30])assert.ok(Math.abs(at(stairs.u,v)-stairSurface(v))<.19);
  for(const tile of tiles.values())assert.equal(correctSomaCollider(tile),tile);
});

test('both tile seams, the Bay Bridge approach, steep hills and nonstreet interiors keep their grades',()=>{
  const left=tiles.get('t-2_2').ground,right=tiles.get('t-1_2').ground;
  for(let z=1000;z<=1500;z+=2.5)assert.ok(Math.abs(heightOnField(left,-500,z)-heightOnField(right,-500,z))<.001);
  for(const [x,z] of [[-750,1180],[-400,1040],[-290,1380],[-430,1420],[-389,1313]]) {
    const old=original.get('t'+Math.floor(x/500)+'_'+Math.floor(z/500)).ground;
    assert.ok(Math.abs(heightOnField(old,x,z)-surface(x,z))<.0001);
  }
  for(const id of ['t0_2','t-5_-1']){const tile=read(id);assert.equal(correctSomaCollider(tile),tile);}
});

test('shipped road and ground meshes, walking surface and four restored solids agree',async()=>{
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const down=new T.Vector3(0,-1,0),ray=new T.Raycaster();
  let solids=0;
  for(const [id,tile] of tiles) {
    const data=fs.readFileSync(new URL(id+'.glb',assets));
    const {scene}=await loader.parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'');
    correctSomaTile(id,scene,tiles);scene.updateMatrixWorld(true);
    const road=scene.getObjectByName('roads'), ground=scene.getObjectByName('ground');
    const patched=drapePavement(road.geometry,road.matrixWorld,[...tiles.values()].map(t=>t.ground));
    if(patched)road.geometry=patched;
    const frontage=scene.getObjectByName('Third and Folsom street-level frontages');
    assert.ok(frontage);
    const panes=scene.getObjectByName('311 Third display and door glass');
    const signs=scene.getObjectByName('311 Third fascia and projecting sign');
    if(id==='t-1_2'){
      assert.ok(panes?.material.transparent && panes.material.opacity<.5);
      assert.equal(signs.geometry.getAttribute('uv').count,18);
      // A pedestrian can pass below the lightbox where it extends over the pavement.
      const pos=signs.geometry.getAttribute('position');
      for(let i=6;i<pos.count;i++){
        const p=new T.Vector3().fromBufferAttribute(pos,i).applyMatrix4(signs.matrixWorld);
        assert.ok(p.y-surface(p.x,p.z)>2.75);
      }
    }else assert.ok(!panes && !signs);

    solids+=tile.buildings.filter(b=>b.id.startsWith('soma-square-')||b.id.startsWith('moscone-')).length;
    for(const [u,v] of [[-27,-3],[-62,2],[-101,-3],[71,3],[2,80],[-1,-102]]) {
      const [x,z]=streetXZ(u,v);if(field(x,z)!==tile.ground)continue;
      ray.set(new T.Vector3(x,50,z),down);
      const dirt=ray.intersectObject(ground,false)[0], asphalt=ray.intersectObject(road,false)[0];
      assert.ok(dirt&&asphalt,'missing terrain or asphalt at '+[x,z]);
      assert.ok(Math.abs(dirt.point.y-surface(x,z))<.015);
      assert.ok(asphalt.point.y-surface(x,z)>=-.015 && asphalt.point.y-surface(x,z)<.23);
    }
  }
  assert.equal(solids,4,'each rendered podium has exactly one building collider');
});
