import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Group,Raycaster,Vector3} from 'three';
import {createTileLoader} from '../../src/render/gltf-loader.ts';
import {createSharedMaterials} from '../../src/render/materials.ts';
import {createNightMaterials} from '../../src/render/props.ts';
import {TileStreamer} from '../../src/render/tile-streamer.ts';
import {meshGroundHeight} from '../../src/sim/world.ts';
import {prepareWorld} from '../world.mjs';
import {makeFoot,stepFoot} from '../../src/sim/foot.ts';
import {createPierWingTile} from './pier-wing-tile.mjs';
import {pierNineNorth as s,northPoint,planPierNineNorthCut,mountPierNineNorthRelief,pierNineNorthFootWorld,northFloor} from './pier-nine-north-site.mjs';
import {createPierNineNorth} from './pier-nine-north.js';
import {pierNineSouthFootWorld} from './pier-nine-south-site.mjs';
const read=name=>readFileSync(new URL('../../public/tiles/sf/'+name,import.meta.url));
const tile=JSON.parse(read('manifest.json')).tiles.find(t=>t.id===s.tile);
const survey=JSON.parse(read(s.tile+'.collider.json'));
const inward=new Vector3(s.axis[1],0,-s.axis[0]);
for(const mode of ['packed','fallback'])test(mode+' owns exactly the two registered source wall triangles',async()=>{
  const layer=createPierWingTile(createPierNineNorth,{planCut:planPierNineNorthCut,deferCut:true,mountRelief:mountPierNineNorthRelief});
  let prepared=0,mounted=0;
  const bytes=read(s.tile+'.glb');
  const streamer=new TileStreamer({
    parent:new Group(),materials:createSharedMaterials(),night:createNightMaterials(),
    manifest:{world:'sf',tiles:[mode==='packed'?tile:{...tile,glb:null}]},base:'/',ground:()=>3.4,roads:null,
    colliders:new Map([[s.tile,survey]]),radius:100,glbRetryMs:0,
    loadGltf:()=>createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),''),
    prepareBuildingGeometry(id,geo,matrix,group){
      const index=geo.getIndex(), before=index.array.slice();
      const range=geo.userData.fcBuildings?.find(([id])=>id===s.building);
      if(!range)return;
      assert.equal(planPierNineNorthCut('t0_0',geo,matrix),null);
      assert.ok(planPierNineNorthCut(id,geo,matrix),'registered wall absent in '+mode);
      layer.prepare(id,geo,matrix,group);
      assert.deepEqual(index.array,before);
      group.userData.inspectPierNine=()=>{
        const changed=[];for(let k=0;k<index.count;k+=3)
          if(before[k+1]!==index.getX(k+1)||before[k+2]!==index.getX(k+2))changed.push(k);
        assert.deepEqual(changed,[range[1]+s.edge*6,range[1]+s.edge*6+3]);
      };
      prepared++;
    },
    onReady(group){
      layer.setNight(.5);layer.mount(group);layer.mount(group);
      const front=group.getObjectByName('Pier Nine north office wing');assert.ok(front);group.userData.inspectPierNine();
      assert.equal(group.children.filter(c=>c===front).length,1);front.updateWorldMatrix(true,true);
      const cast=(u,y)=>new Raycaster(new Vector3(...northPoint(u,y,2.5)),inward,.001,5).intersectObjects(front.children,false);
      const leaf=cast(11.61,s.stepY+1.32);
      assert.match(leaf[0].object.name,/glass/);
      assert.ok(leaf.some(h=>h.object.name==='Pier Nine shaded vestibule lining'&&h.distance>leaf[0].distance+.8));
      for(const u of [10.74,13.44])assert.match(cast(u,s.stepY+2.31)[0].object.name,/steel/);
      assert.match(cast(11.97,s.stepY+.32)[0].object.name,/steel/);
      assert.match(cast(11.61,s.stepY-.03)[0].object.name,/stone/);
      for(const [u,out] of [[1,.61],[3.89,1.30],[7.22,4.10],[12,4.83],[12.1,.35]]){
        const origin=new Vector3(...northPoint(u,10,out));
        const floor=new Raycaster(origin,new Vector3(0,-1,0),.01,10).intersectObjects(front.children,false)[0];
        assert.ok(Math.abs(floor.point.y-northFloor(origin.x,origin.z))<.002);
      }
      for(const [a,b] of s.windows){
        for(const y of [s.sill+.24,s.head-.37]){
          const hits=cast(a+(b-a)*.13,y);
          assert.match(hits[0].object.name,/glass/);
          assert.ok(Math.abs(hits[0].distance-2.5-s.windowDepth)<.008);
          assert.ok(hits.some(h=>!h.object.material.transparent&&h.distance>hits[0].distance+.10));
        }
      }
      for(const u of [.2,5.4,9.45])assert.match(cast(u,4.42)[0].object.name,/stone/);
      const light=front.getObjectByName('Pier Nine interior jamb light').material;
      const vestibule=front.getObjectByName('Pier Nine shaded vestibule lining').material;
      assert.ok(light.emissiveIntensity>0&&vestibule.emissiveIntensity>0);
      layer.setNight(0);assert.equal(light.emissiveIntensity,0);assert.equal(vestibule.emissiveIntensity,0);
      let releases=0;for(const m of front.children)m.geometry.addEventListener('dispose',()=>releases++);
      layer.unload(group);assert.equal(front.parent,null);assert.equal(releases,front.children.length);mounted++;
    },
  });
  try{
    for(let i=0;i<6000;i++){streamer.update(...s.north,40);if(streamer.settled())break;await new Promise(r=>setTimeout(r,5));}
    assert.equal(prepared,1);assert.equal(mounted,1);
  }finally{streamer.dispose();}
});
test('the sidewalk walker meets the recessed entry leaf, piers and solid window plinth',()=>{
  const {world}=prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));
  const footWorld=pierNineNorthFootWorld(world);
  assert.notEqual(world,footWorld);assert.equal(footWorld,pierNineNorthFootWorld(footWorld));
  function approach(u){
    const [x,,z]=northPoint(u,0,1.9);
    let p=makeFoot(x,meshGroundHeight(footWorld,x,z),z,Math.atan2(inward.x,-inward.z));
    for(let i=0;i<270;i++)p=stepFoot(footWorld,p,{throttle:1,steer:0,brake:0,actions:0},[],[]);
    return -(p.x-s.north[0])*s.axis[1]+(p.z-s.north[1])*s.axis[0];
  }
  for(const [u,out] of [[11.58,.35-s.doorDepth+.045],[9.45,.423],[3.70,.394],[6.9,.394],[.9,.423],[12.10,.35-s.doorDepth+.109]]){
    assert.ok(Math.abs(approach(u)-out)<.027,'station '+u+' contact '+approach(u));
  }
  const northFirst=pierNineSouthFootWorld(footWorld),southFirst=pierNineNorthFootWorld(pierNineSouthFootWorld(world));
  const primary=f=>[...f.cells.values()].flat().find(b=>b.id===s.building).footprint;
  assert.deepEqual(primary(northFirst),primary(southFirst));
  assert.ok(primary(northFirst).length>primary(footWorld).length);
});
test('sloped concrete retains its plan texture density and joins the native grade at both returns',()=>{
  const front=createPierNineNorth();
  try{
    const geo=front.getObjectByName('Pier Nine sidewalk concrete').geometry;
    const {position,normal,uv}=geo.attributes;
    let matched=0;
    for(let i=0;i<position.count;i++){
      if(Math.abs(normal.getY(i))<.55)continue;
      assert.ok(Math.abs(uv.getX(i)-position.getX(i)*1.55)<.00001);
      assert.ok(Math.abs(uv.getY(i)-position.getZ(i)*1.55)<.00001);
      matched++;
    }
    assert.ok(matched>=120);
    for(const [u,out,expected] of [[.0001,.78,3.365],[14.307,1.3,2.824]]){
      const [x,,z]=northPoint(u,0,out);
      assert.ok(Math.abs(northFloor(x,z)-expected)<.02);
    }
  }finally{front.userData.dispose();}
});
