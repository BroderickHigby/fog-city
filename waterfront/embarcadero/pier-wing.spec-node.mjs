import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Group,Raycaster,Vector3} from 'three';
import {TileStreamer} from '../../src/render/tile-streamer.ts';
import {createSharedMaterials} from '../../src/render/materials.ts';
import {createTileLoader} from '../../src/render/gltf-loader.ts';
import {createNightMaterials} from '../../src/render/props.ts';
import {buildWorld,meshGroundHeight} from '../../src/sim/world.ts';
import {makeFoot,stepFoot} from '../../src/sim/foot.ts';
import {wing,wingPoint} from './pier-wing-site.mjs';
import {createPierWingTile} from './pier-wing-tile.mjs';
import {createPierWingFront} from './pier-wing-front.js';
import {pierWingFootWorld} from './pier-wing-foot.mjs';

const read=n=>readFileSync(new URL('../../public/tiles/sf/'+n,import.meta.url));
const tile=JSON.parse(read('manifest.json')).tiles.find(row=>row.id===wing.tile);
const survey=JSON.parse(read(wing.tile+'.collider.json'));
const toward=new Vector3(wing.axis[1],0,-wing.axis[0]);
for(const mode of ['packed','fallback'])test(mode+' cuts only edge 8 and closes every opening',async()=>{
  const layer=createPierWingTile(createPierWingFront);
  let cuts=0,faces=0;
  const bytes=read(wing.tile+'.glb');
  const streamer=new TileStreamer({parent:new Group(),materials:createSharedMaterials(),night:createNightMaterials(),
    manifest:{world:'sf',tiles:[mode==='packed'?tile:{...tile,glb:null}]},base:'/',ground:()=>3,roads:null,
    colliders:new Map([[wing.tile,survey]]),radius:100,glbRetryMs:0,
    loadGltf:()=>createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),''),
    prepareBuildingGeometry(id,geo,matrix,group){
      const index=geo.getIndex(), before=index.array.slice();
      const range=geo.userData.fcBuildings.find(([id])=>id===wing.building);
      layer.prepare('t0_0',geo,matrix,group);assert.deepEqual(index.array,before);
      layer.prepare(id,geo,matrix,group);
      const changed=[];
      for(let i=0;i<index.count;i+=3)if(index.getX(i+1)!==before[i+1]||index.getX(i+2)!==before[i+2])changed.push(i);
      assert.deepEqual(changed,[range[1]+6*wing.edge,range[1]+6*wing.edge+3]);
      cuts++;
    },
    onReady(group){
      layer.mount(group);layer.mount(group);
      const front=group.getObjectByName('Pier bulkhead southern two-bay wing');
      assert.ok(front);front.updateWorldMatrix(true,true);
      const hits=(u,y)=>new Raycaster(new Vector3(...wingPoint(u,y,2)),toward,.001,4.2).intersectObjects(front.children,false);
      for(const u of [3.65,7.6]){
        const hit=hits(u,5.6)[0];
        assert.match(hit.object.name,/door joinery/);
        assert.ok(hit.distance>2.20&&hit.distance<2.34);
      }
      for(const u of [3.7,7.7]){
        const hit=hits(u,10.36);
        assert.ok(hit[0]?.object.material.transparent);
        assert.ok(Math.abs(hit[0].distance-2-wing.windowDepth)<.012);
        assert.ok(hit.some(v=>!v.object.material.transparent && v.distance>hit[0].distance+.2));
      }
      assert.match(hits(5.9,5.3)[0].object.name,/plaster/);
      assert.match(hits(7.7,8.5)[0].object.name,/plaster/);
      layer.setNight(.85);
      assert.ok(front.getObjectByName('Bulkhead indirect upper room light').material.emissiveIntensity>1);
      for(const m of front.children)m.geometry.addEventListener('dispose',()=>faces++);
      layer.unload(group);assert.equal(front.parent,null);assert.equal(faces,front.children.length);
    }
  });
  try{
    for(let i=0;i<6000;i++){streamer.update(-318,-419,40);if(streamer.settled())break;await new Promise(r=>setTimeout(r,4));}
    assert.equal(cuts,1);assert.ok(faces>=6);
  }finally{streamer.dispose();}
});

test('walking from the promenade stops at both planted pots and both recessed door leaves',()=>{
  const world=buildWorld([survey]), foot=pierWingFootWorld(world);
  assert.notEqual(foot,world);assert.equal(pierWingFootWorld(foot),foot);
  function approach(w,u){
    const [x,,z]=wingPoint(u,0,2.2);
    let player=makeFoot(x,meshGroundHeight(w,x,z),z,Math.atan2(toward.x,-toward.z));
    for(let i=0;i<250;i++)player=stepFoot(w,player,{throttle:1,steer:0,brake:0,actions:0},[],[]);
    assert.ok(player.grounded);
    return -(player.x-wing.north[0])*wing.axis[1]+(player.z-wing.north[1])*wing.axis[0];
  }
  for(const station of wing.pots){
    assert.ok(approach(foot,station)>1.45,'player passed through the planter at station '+station);
    assert.ok(approach(world,station)<.44);
  }
  for(const station of [3.7,7.55]){
    assert.ok(Math.abs(approach(foot,station)-(.35-wing.leafDepth+.074))<.028);
    assert.ok(Math.abs(approach(world,station)-.35)<.028);
  }
});
