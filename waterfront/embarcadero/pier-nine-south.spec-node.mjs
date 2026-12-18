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
import {pierNineSouth as s,southPoint,planPierNineSouthCut,mountPierNineRelief,pierNineSouthFootWorld} from './pier-nine-south-site.mjs';
import {createPierNineSouth} from './pier-nine-south.js';

const read=name=>readFileSync(new URL('../../public/tiles/sf/'+name,import.meta.url));
const tile=JSON.parse(read('manifest.json')).tiles.find(t=>t.id===s.tile);
const survey=JSON.parse(read(s.tile+'.collider.json'));
const inward=new Vector3(s.axis[1],0,-s.axis[0]);
for(const mode of ['packed','fallback'])test(mode+' owns exactly the two registered source wall triangles',async()=>{
  const layer=createPierWingTile(createPierNineSouth,{planCut:planPierNineSouthCut,deferCut:true,mountRelief:mountPierNineRelief});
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
      assert.equal(planPierNineSouthCut('t0_0',geo,matrix),null);
      assert.ok(planPierNineSouthCut(id,geo,matrix),'registered wall absent in '+mode);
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
      const front=group.getObjectByName('Pier Nine south office wing');assert.ok(front);group.userData.inspectPierNine();
      assert.equal(group.children.filter(c=>c===front).length,1);front.updateWorldMatrix(true,true);
      const cast=(u,y)=>new Raycaster(new Vector3(...southPoint(u,y,2.5)),inward,.001,5).intersectObjects(front.children,false);
      assert.match(cast(2.02,s.grade+1.2)[0].object.name,/painted leaves/);
      assert.match(cast(2.02,s.grade+2.64)[0].object.name,/canvas/);
      const transom=cast(s.door[0]+.48,s.head-.33);
      assert.match(transom[0].object.name,/glass/);
      assert.ok(transom.some(h=>h.object.name==='Pier Nine shaded vestibule lining'&&h.distance>transom[0].distance+.45));
      for(const [a,b] of s.windows){
        for(const y of [s.sill+.24,s.head-.37]){
          const hits=cast(a+(b-a)*.13,y);
          assert.match(hits[0].object.name,/glass/);
          assert.ok(Math.abs(hits[0].distance-2.5-s.windowDepth)<.008);
          assert.ok(hits.some(h=>!h.object.material.transparent&&h.distance>hits[0].distance+.10));
        }
      }
      for(const u of [.2,4.31,12.8])assert.match(cast(u,4.42)[0].object.name,/stone/);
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
  const footWorld=pierNineSouthFootWorld(world);
  assert.notEqual(world,footWorld);assert.equal(footWorld,pierNineSouthFootWorld(footWorld));
  function approach(u){
    const [x,,z]=southPoint(u,0,1.9);
    let p=makeFoot(x,meshGroundHeight(footWorld,x,z),z,Math.atan2(inward.x,-inward.z));
    for(let i=0;i<270;i++)p=stepFoot(footWorld,p,{throttle:1,steer:0,brake:0,actions:0},[],[]);
    return -(p.x-s.north[0])*s.axis[1]+(p.z-s.north[1])*s.axis[0];
  }
  for(const [u,out] of [[2.33,.35-s.doorDepth+.046],[4.3,.423],[7.2,.394],[10.9,.394],[13.1,.423]])
    assert.ok(Math.abs(approach(u)-out)<.026,'station '+u+' contact '+approach(u));
});
