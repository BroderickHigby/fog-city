import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Box3, Vector3} from 'three';
import {createTileLoader} from '../../../src/render/gltf-loader.ts';
import {cutStreetSpans} from '../../../src/render/street-spans.ts';
import {AvatarGround} from '../../../src/render/avatar-ground.ts';
import {stepFoot} from '../../../src/sim/foot.ts';
import {meshGroundHeight,pointInPolygon} from '../../../src/sim/world.ts';
import {solidAt} from '../../promenade/places.mjs';
import {prepareWorld} from '../../world.mjs';
import {buildPowerhouse} from './powerhouse.js';
import {shortenPowerhouseHull} from './powerhouse-far.js';
import {host,tileId,eastId,splitPowerhouse,sitePoint,westRing,footprint,depth,
  width,heading,ridgeY,streetBays} from './powerhouse-site.mjs';

const data=file=>readFileSync(new URL('../../../public/tiles/sf/'+file,import.meta.url));
const json=file=>JSON.parse(data(file));
const raw=json(tileId+'.collider.json');
const cuts=[],tile=splitPowerhouse(raw,cuts);
const world=prepareWorld(data('world.colliders.bin'),json('roads.json'),json('boundary.json')).world;
const scene=buildPowerhouse();
const area=ring=>Math.abs(ring.reduce((sum,[x,z],i)=>{
  const [nx,nz]=ring[(i+1)%ring.length];return sum+x*nz-z*nx;
},0))/2;
async function mesh(file,name){
  const bytes=data(file),gltf=await createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
  gltf.scene.updateMatrixWorld(true);return gltf.scene.getObjectByName(name);
}

test('the packed and streamed worlds retain the 590 parcel, walls and doorway after separating 580',()=>{
  const packed=world.tiles.find(t=>t.tileId===tileId);
  const original=raw.buildings.find(b=>b.id===host.id);
  for(const t of [tile,packed]){
    const west=t.buildings.find(b=>b.id===host.id),east=t.buildings.find(b=>b.id===eastId);
    assert.equal(west.topY,original.topY);
    assert.equal(west.footprint.length,27);
    assert.ok(pointInPolygon(556.997,3860.662,west.footprint));
    assert.ok(!pointInPolygon(624.862,3858.391,west.footprint));
    assert.ok(pointInPolygon(624.862,3858.391,east.footprint));
    assert.equal(east.topY,ridgeY);
    assert.equal(splitPowerhouse(t),t);
    // Only the overhang on the east building is released from wall collision.
    assert.ok(Math.abs(area(west.footprint)+area(footprint)-area(original.footprint))<.05);
    assert.ok(Math.abs(area(east.footprint)-width*depth)<6);
    assert.ok(east.footprint.some(p=>p[0]===west.footprint[0][0]&&p[1]===west.footprint[0][1]));
  }
  assert.deepEqual(tile.buildings.filter(b=>![eastId,host.id].includes(b.id)),raw.buildings.filter(b=>b.id!==host.id));
  assert.deepEqual(cuts[0].colliders[0].footprint,westRing);
  const unrelated={...raw,tileId:'t2_7'};assert.equal(splitPowerhouse(unrelated),unrelated);
  const future={...raw,buildings:[{...original,footprint:original.footprint.slice(2)}]};
  assert.equal(splitPowerhouse(future),future);
  assert.equal(solidAt(world,547.75,3871.65),false);
  assert.equal(solidAt(world,650,3822),false);
  assert.equal(solidAt(world,643,3814),true);
});

test('both long elevations have five recessed arches and the exterior reaches the Port ridge height',()=>{
  const bounds=new Box3().setFromObject(scene);
  assert.ok(Math.abs(bounds.max.y-ridgeY)<.09);
  assert.equal(streetBays.length,5);
  const glass=scene.children.find(n=>n.material.transparent);
  assert.ok(glass);
  const pos=glass.geometry.attributes.position,points=[];
  for(let i=0;i<pos.count;i++)points.push([pos.getX(i),pos.getY(i),pos.getZ(i)]);
  for(const side of [-1,1])for(const x of streetBays){
    assert.ok(points.some(([px,y,pz])=>Math.abs(px-x)<.1&&y>10&&Math.abs(pz-side*(depth/2-.21))<.02));
  }
  assert.ok(solidAt(world,...sitePoint(0,depth/2-.1)));
  assert.ok(!solidAt(world,...sitePoint(3,depth/2+.7)));
});

test('walking from the street climbs the actual entrance treads and stops at the closed doorway',()=>{
  const stairs=scene.getObjectByName('580 entrance stair treads'),floors=new AvatarGround();
  floors.addSurface(eastId,[stairs]);
  const support=(x,z,y)=>floors.surfaceAt(x,y,z)??null;
  const [x,z]=sitePoint(0,depth/2+4);
  let f={x,z,y:meshGroundHeight(world,x,z),heading:-heading,speed:0,vy:0,grounded:true,dodge:null,sprint:false};
  const tops=new Set();
  for(let i=0;i<200;i++){
    f=stepFoot(world,f,{throttle:.52,brake:0,steer:0,actions:0},[],[],support);
    const level=support(f.x,f.z,f.y);if(level!==null)tops.add(Math.round(level*100));
  }
  assert.deepEqual([...tops],[639,655,671,687,703,719,735]);
  assert.ok(Math.abs(f.y-7.35)<.012);
  assert.ok(!solidAt(world,f.x,f.z,.16));
  assert.ok(Math.hypot(f.x-sitePoint(0,depth/2)[0],f.z-sitePoint(0,depth/2)[1])<.55);
});

test('native GLBs only replace the targeted near building range and two far corner columns',async()=>{
  const near=await mesh(tileId+'.glb','buildings'),geo=near.geometry;
  geo.userData.fcBuildings=near.userData.buildings;
  const old=geo.index.array.slice(),[,offset,count]=geo.userData.fcBuildings.find(r=>r[0]===host.id);
  const west=cutStreetSpans(geo,near.matrixWorld,cuts);
  assert.deepEqual(geo.index.array.slice(0,offset),old.slice(0,offset));
  assert.deepEqual(geo.index.array.slice(offset+count),old.slice(offset+count));
  assert.equal(new Set(geo.index.array.slice(offset,offset+count)).size,1);
  assert.equal(west.userData.fcBuildings[0][0],host.id);
  assert.ok(west.boundingBox.max.x<604);
  const far=await mesh('f4_3.glb','far'),adjusted=shortenPowerhouseHull(far.geometry,far.matrixWorld);
  assert.ok(adjusted);
  const a=far.geometry.attributes.position,b=adjusted.attributes.position,v=new Vector3(),q=new Vector3();
  const moved=[];
  for(let i=0;i<a.count;i++){
    v.fromBufferAttribute(a,i).applyMatrix4(far.matrixWorld);q.fromBufferAttribute(b,i).applyMatrix4(far.matrixWorld);
    if(v.equals(q))continue;
    assert.equal(v.y,q.y);
    const at=[29,30].find(j=>Math.hypot(v.x-host.footprint[j][0],v.z-host.footprint[j][1])<.09);
    assert.ok(at);moved.push(at);
  }
  assert.deepEqual([...new Set(moved)].sort(),[29,30]);
});
