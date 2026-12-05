import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Group,Raycaster,Vector3,DoubleSide,Mesh,MeshBasicMaterial} from 'three';
import {TileStreamer} from '../../src/render/tile-streamer.ts';
import {createTileLoader} from '../../src/render/gltf-loader.ts';
import {createSharedMaterials} from '../../src/render/materials.ts';
import {createNightMaterials} from '../../src/render/props.ts';
import {circleBlockedBand,meshGroundHeight,nearbyBuildings} from '../../src/sim/world.ts';
import {makeFoot,stepFoot} from '../../src/sim/foot.ts';
import {prepareWorld} from '../world.mjs';
import {DAVIS_EAST as site,DAVIS_SERVICE as service,createDavisEastTile} from './davis-east-tile.mjs';
import {createDavisEastFront} from './davis-east-front.js';
import {davisEastFootWorld} from './davis-east-foot.mjs';

const read=name=>readFileSync(new URL('../../public/tiles/sf/'+name,import.meta.url));
const survey=JSON.parse(read(site.tile+'.collider.json')),tile=JSON.parse(read('manifest.json')).tiles.find(t=>t.id===site.tile);
const bytes=read(site.tile+'.glb'),length=Math.hypot(site.south[0]-site.north[0],site.south[1]-site.north[1]);
const ux=(site.south[0]-site.north[0])/length,uz=(site.south[1]-site.north[1])/length;
const at=(s,d,h=0)=>new Vector3(site.north[0]+ux*s-uz*d,site.grade+h,site.north[1]+uz*s+ux*d);
const along=new Vector3(-uz,0,ux);
const serviceLength=Math.hypot(service.south[0]-service.north[0],service.south[1]-service.north[1]);
const serviceX=(service.south[0]-service.north[0])/serviceLength,serviceZ=(service.south[1]-service.north[1])/serviceLength;
const serviceIn=new Vector3(-serviceZ,0,serviceX);
const serviceAt=(s,d,h=0)=>new Vector3(service.north[0]+s*serviceX-d*serviceZ,service.grade+h,service.north[1]+s*serviceZ+d*serviceX);
const serviceHit=(s,h,meshes)=>new Raycaster(serviceAt(s,-2,h),serviceIn,.01,4.55).intersectObjects(meshes,false);
const cast=(s,y,meshes)=>new Raycaster(at(s,-2,y),along,.01,4.1).intersectObjects(meshes,false);
for(const file of ['shipped GLB','collider fallback']){
  test(file+' removes exactly the surveyed wall, encloses its punched lights and cleans up',async()=>{
    const root=new Group(),adapter=createDavisEastTile(createDavisEastFront);
    let calls=0,front,cleaned=0;adapter.setNight(.7);
    const streamer=new TileStreamer({parent:root,materials:createSharedMaterials(),night:createNightMaterials(),
      manifest:{world:'sf',tiles:[file==='shipped GLB'?tile:{...tile,glb:null}]},
      base:'/',ground:()=>3,roads:null,colliders:new Map([[tile.id,survey]]),radius:100,glbRetryMs:0,
      loadGltf:()=>createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),''),
      prepareBuildingGeometry(id,geo,matrix,group){
        const indices=geo.getIndex(),before=indices.array.slice(),positions=geo.attributes.position.array.slice(),original=geo.clone();
        const [,first,count]=geo.userData.fcBuildings.find(([id])=>id===site.id);
        adapter.prepare('t-2_-1',geo,matrix,group);assert.deepEqual(indices.array,before);
        adapter.prepare(id,geo,matrix,group);
        const changed=[];
        for(let j=0;j<indices.count;j+=3){
          if([0,1,2].some(k=>indices.getX(j+k)!==before[j+k]))changed.push(j);
        }
        assert.equal(changed.length,4);
        assert.ok(changed.every(j=>j>=first&&j<first+count));
        assert.deepEqual(geo.attributes.position.array,positions);
        const material=new MeshBasicMaterial({side:DoubleSide});
        const asScene=g=>{const m=new Mesh(g,material);m.matrixAutoUpdate=false;m.matrix.copy(matrix);m.updateMatrixWorld(true);return m;};
        assert.ok(cast(3.77,2,[asScene(original)]).length>0);
        assert.equal(cast(3.77,2,[asScene(geo)]).length,0);
        assert.ok(serviceHit(4.74,1.02,[asScene(original)]).length>0);
        assert.equal(serviceHit(4.74,1.02,[asScene(geo)]).length,0);
        original.dispose();material.dispose();calls++;
      },
      onReady(group){
        adapter.mount(group);adapter.mount(group);
        front=group.getObjectByName('640 Davis east residential frontage');assert.ok(front);
        front.updateWorldMatrix(true,true);
        for(const [s,y,wanted] of [[.85,1.55,.55],[5.12,1.55,.55],[1.62,5.24,.825],[5.52,5.24,.825],[3.6,14.68,.24]]){
          const hits=cast(s,y,front.children);assert.ok(hits[0]?.object.material.transparent,'glass at station '+s);
          assert.ok(Math.abs(hits[0].distance-2-wanted)<.025);
          assert.ok(hits.slice(1).some(h=>!h.object.material.transparent&&h.distance>hits[0].distance+.07),'enclosed behind glazing');
        }
        for(const [s,y] of [[3.78,1.5],[3.24,6.62],[.55,12.4],[6.58,17.10]]){
          const first=cast(s,y,front.children)[0];assert.ok(first&&!first.object.material.transparent);
          assert.ok(first.distance<2.03&&first.distance>1.92,'solid wall at station '+s);
        }
        for (const [s,y,depth,material] of [[1.22,1.42,service.equipmentDepth,'shaded rooms'],[4.82,1.02,service.equipmentDepth,'shaded rooms'],
          [5.05,5.30,0,'masonry'],[6.57,1.44,0,'masonry'],[7.45,1.50,service.glassDepth,'glazing'],[8.43,5.66,.155,'glazing']]) {
          const hits=serviceHit(s,y,front.children);
          assert.ok(hits[0]?.object.name.includes(material),'north wall '+s+' m at '+y+' m');
          assert.ok(Math.abs(hits[0].distance-2-depth)<.03);
          if(material==='glazing') assert.ok(hits.slice(1).some(h=>!h.object.material.transparent),'enclosed north wall glazing');
        }
        for(const [station,height] of [[.171,2.966],[1.25,2.971],[2.47,2.968],[6.273,1.452]]) {
          for(const sign of [-1,1]) {
            const up = height>2.8 ? .77 : .05;
            const origin=serviceAt(station,.22,height);
            const dir=serviceIn.clone().addScaledVector(new Vector3(serviceX,0,serviceZ),.70*sign).add(new Vector3(0,up,0)).normalize();
            const hit=new Raycaster(origin,dir,.001,.45).intersectObjects(front.children.filter(m=>!m.material.transparent),false)[0];
            assert.ok(hit,'service reveal sealed at '+station+' m');
          }
        }
        const bladeDepths=Array.from({length:45},(_,i)=>serviceHit(4.53,1.76+i*.026,front.children)[0]?.distance);
        assert.ok(Math.max(...bladeDepths)-Math.min(...bladeDepths)>.080,'physical inclined intake blades');
        const warm=front.children.find(m=>m.name==='640 Davis occupied rooms').material;
        assert.ok(warm.emissiveIntensity>.5);adapter.setNight(0);assert.equal(warm.emissiveIntensity,0);
        for(const child of front.children)child.geometry.addEventListener('dispose',()=>cleaned++);
      },onUnload(group){adapter.unload(group);}
    });
    try{
      for(let j=0;j<6000;j++){streamer.update(-341,-339,40);if(streamer.settled())break;await new Promise(resolve=>setTimeout(resolve,3));}
      assert.equal(streamer.stats().ready,1);assert.equal(calls,1);
    }finally{streamer.dispose();}
    assert.equal(front.parent,null);assert.equal(cleaned,front.children.length);
  });
}

test('only the walker enters the two ground recesses and meets real glass and metal',()=>{
  const {world}=prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));
  const foot=davisEastFootWorld(world);assert.equal(foot.tiles,world.tiles);assert.equal(davisEastFootWorld(foot),foot);
  function stop(active,s,reverse){
    const p=at(s,-1.48);let w=makeFoot(p.x,meshGroundHeight(world,p.x,p.z),p.z,Math.atan2(along.x,-along.z)+(reverse?Math.PI:0));
    for(let j=0;j<300;j++)w=stepFoot(active,w,{throttle:reverse?-1:1,steer:0,brake:0,actions:0},[],[]);
    assert.ok(w.grounded);return (w.x-site.north[0])*(-uz)+(w.z-site.north[1])*ux;
  }
  const raw=nearbyBuildings(world,...site.north,.8).find(b=>b.id===site.id);
  for(const rev of [false,true]){
    for(const [l,r] of site.groundLights){
      assert.ok(Math.abs(stop(foot,l+(r-l)*.22,rev)-(site.glassDepth-.35))<.025);
      assert.ok(Math.abs(stop(foot,l+(r-l)*.47,rev)-(site.frameDepth-.35))<.025);
    }
    assert.ok(Math.abs(stop(foot,3.76,rev)-stop(world,3.76,rev))<.006);
  }
  for(const s of [.85,5.1]){
    const v=at(s,.1);assert.equal(circleBlockedBand(world,v.x,v.z,.18,site.grade+.5,site.grade+1.7),true);
  }
  assert.equal(nearbyBuildings(world,...site.north,.8).find(b=>b.id===site.id),raw);
});

test('walkers stop at the north steel panels, solid brick pier and recessed glass return',()=>{
  const {world}=prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));
  const foot=davisEastFootWorld(world);
  for(const [s,depth] of [[1.22,service.equipmentDepth],[4.78,service.bladeNose],[6.55,0],[7.4,service.glassDepth]]) {
    const p=serviceAt(s,-1.5), h=meshGroundHeight(world,p.x,p.z);
    let walker=makeFoot(p.x,h,p.z,Math.atan2(serviceIn.x,-serviceIn.z));
    for(let j=0;j<220;j++)walker=stepFoot(foot,walker,{throttle:1,steer:0,brake:0,actions:0},[],[]);
    assert.ok(walker.grounded);
    const intrusion=(walker.x-service.north[0])*serviceIn.x+(walker.z-service.north[1])*serviceIn.z;
    assert.ok(Math.abs(intrusion-(depth-.35))<.032,'solid contact at station '+s+' depth '+intrusion);
  }
});
