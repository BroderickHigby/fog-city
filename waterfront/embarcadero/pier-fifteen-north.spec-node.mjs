import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Group,Raycaster,Vector3} from 'three';
import {createTileLoader} from '../../src/render/gltf-loader.ts';
import {createSharedMaterials} from '../../src/render/materials.ts';
import {createNightMaterials} from '../../src/render/props.ts';
import {TileStreamer} from '../../src/render/tile-streamer.ts';
import {meshGroundHeight,surfaceHeight} from '../../src/sim/world.ts';
import {makeFoot,stepFoot} from '../../src/sim/foot.ts';
import {prepareWorld} from '../world.mjs';
import {createPierWingTile} from './pier-wing-tile.mjs';
import {northWing as s,northWingPoint as point,northWingRelief,cutNorthWing,northWingFootWorld,northApronFloor,northCornicePath,cornicePoint} from './pier-fifteen-north-site.mjs';
import {createPierFifteenNorthWing} from './pier-fifteen-north.js';

const read=name=>readFileSync(new URL('../../public/tiles/sf/'+name,import.meta.url));
const manifest=JSON.parse(read('manifest.json')).tiles.find(t=>t.id===s.tile),survey=JSON.parse(read(s.tile+'.collider.json'));
const inward=new Vector3(s.axis[1],0,-s.axis[0]),down=new Vector3(0,-1,0);

for(const packed of [true,false])test((packed?'packed':'fallback')+' opens only edge 14, with six raised display cases and eight upper sashes',async()=>{
  const bytes=read(s.tile+'.glb'),layer=createPierWingTile(createPierFifteenNorthWing,{planCut:cutNorthWing,deferCut:true,mountRelief:northWingRelief});
  let mounts=0;
  const stream=new TileStreamer({parent:new Group(),materials:createSharedMaterials(),night:createNightMaterials(),
    manifest:{world:'sf',tiles:[packed?manifest:{...manifest,glb:null}]},base:'/',ground:()=>s.grade,roads:null,
    colliders:new Map([[s.tile,survey]]),radius:100,glbRetryMs:0,
    loadGltf:()=>createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),''),
    prepareBuildingGeometry(id,geo,matrix,group){
      const range=geo.userData.fcBuildings?.find(([name])=>name===s.building);if(!range)return;
      const ix=geo.getIndex(),old=ix.array.slice();assert.ok(cutNorthWing(id,geo,matrix));assert.equal(cutNorthWing('t0_0',geo,matrix),null);
      layer.prepare(id,geo,matrix,group);assert.deepEqual(old,ix.array);
      group.userData.audit=()=>{
        const edits=[];for(let k=0;k<ix.count;k+=3)if(ix.getX(k+1)!==old[k+1]||ix.getX(k+2)!==old[k+2])edits.push(k);
        assert.deepEqual(edits,[range[1]+s.edge*6,range[1]+s.edge*6+3]);
      };
    },onReady(group){
      layer.mount(group);layer.mount(group);group.userData.audit();group.updateWorldMatrix(true,true);
      const wing=group.getObjectByName('Pier 15 north display wing');assert.ok(wing);
      const ray=(u,y,out,dir,obj=wing)=>new Raycaster(new Vector3(...point(u,y,out)),dir,.0001,26).intersectObject(obj,true);
      for(const [spans,low,high,depth] of [[s.lower,s.lowerSill,s.lowerHead,s.lowerDepth],[s.upper,s.upperSill,s.upperHead,s.upperDepth]]){
        for(const [a,b] of spans){
          const hits=ray(a+(b-a)*.465,low+.474*(high-low),2,inward);
          assert.match(hits[0].object.name,/museum glazing/);assert.ok(Math.abs(hits[0].distance-2-depth)<.001);
          if(spans===s.lower){assert.ok(hits.some(h=>h.object.name.includes('exhibit graphics')));assert.match(ray((a+b)/2,low-.045,2,inward)[0].object.name,/plaster/);}
        }
      }
      assert.ok(!wing.children.some(m=>m.name.includes('lettering')||m.name.includes('entrance')));
      const ring=survey.buildings.find(b=>b.id===s.building).footprint;
      for(const edge of [13,15]){
        const a=ring[edge],b=ring[edge+1],len=Math.hypot(b[0]-a[0],b[1]-a[1]),du=(b[0]-a[0])/len,dz=(b[1]-a[1])/len;
        for(const f of [.12,.39,.71,.88])for(const y of [4.02,4.54,5.21,7.26,10.63,11.32]){
          const origin=new Vector3(a[0]+f*(b[0]-a[0])-2*dz,y,a[1]+f*(b[1]-a[1])+2*du);
          const hits=new Raycaster(origin,new Vector3(dz,0,-du),0,2.012).intersectObject(wing,true);
          assert.equal(hits.length,0,'overlap on retained return '+edge+' / '+f+' / '+y);
        }
      }
      for(const u of [.38,5.12,10.02,s.length-.30]){
        assert.ok(Math.abs(ray(u,18,.04,down,group)[0].point.y-s.cap)<.01);
        assert.ok(Math.abs(ray(Math.max(1.18,u),18,-.8,down,group)[0].point.y-s.roof)<.015);
      }
      // Real miter points are shared by the west coping and both returned
      // sections. Sample the exposed underside and the roof-side flashing.
      for(const edge of [13,12]){
        const a=ring[edge],b=ring[edge+1],len=Math.hypot(b[0]-a[0],b[1]-a[1]),ax=(b[0]-a[0])/len,az=(b[1]-a[1])/len;
        const base=(f,out,y)=>new Vector3(a[0]+(b[0]-a[0])*f-az*out,y,a[1]+(b[1]-a[1])*f+ax*out);
        for(const f of edge===13?[.18,.50,.83]:[.50]){
          for(const [h,out] of [[s.cap-.98,.142],[s.cap-.73,.244],[s.cap-.37,.103],[s.cap-.045,.14]]){
            const hit=new Raycaster(base(f,1,h),new Vector3(az,0,-ax),.01,1.5).intersectObject(wing,true)[0];
            assert.ok(hit&&Math.abs(hit.distance-(1-out))<.006,'returned layer '+edge+' '+h);
          }
          const lower=new Raycaster(base(f,.213,s.roof+.061),new Vector3(0,1,0),.001,2).intersectObject(wing,true)[0];
          assert.ok(lower&&Math.abs(lower.point.y-s.cap+.83)<.006,'projecting underside');
          for(const [out,h] of [[.04,s.cap],[-.26,s.cap],[-.40,s.roof+.257-(.40-.315)*.245/.325]]){
            const hit=new Raycaster(base(f,out,17),down,.001,13).intersectObject(group,true)[0];
            assert.ok(hit&&Math.abs(hit.point.y-h)<.007,'returned roof contact '+edge+' '+out);
          }
        }
      }
      for(const join of northCornicePath.slice(1,3)){
        for(const d of [-.085,.08,.23]){
          const [u,,v]=cornicePoint(join,d,17),hit=ray(u,17,-v,down,group)[0];
          assert.ok(hit&&Math.abs(hit.point.y-s.cap)<.01,'watertight northwest miter');
        }
      }
      const terminal=northCornicePath.at(-1),[tu,,td]=cornicePoint(terminal,.12,s.cap-.35),enter=new Vector3(-s.axis[0],0,-s.axis[1]);
      const endpoint=new Vector3(...point(tu,s.cap-.35,-td)),start=endpoint.clone().addScaledVector(enter,-.43);
      const closure=new Raycaster(start,enter,.001,.65).intersectObject(wing,true)[0];
      assert.ok(closure&&Math.abs(closure.distance-.43)<.007,'closed terminal facing at stepped shed wall');
      layer.setNight(.8);assert.ok(wing.getObjectByName('Pier 15 gallery ceiling lights').material.emissiveIntensity>1.9);
      let disposed=0;for(const m of wing.children)m.geometry.addEventListener('dispose',()=>disposed++);
      const count=wing.children.length;layer.unload(group);assert.equal(disposed,count);mounts++;
    }});
  try{for(let i=0;i<6000;i++){stream.update(...s.north,40);if(stream.settled())break;await new Promise(r=>setTimeout(r,5));}assert.equal(mounts,1);}
  finally{stream.dispose();}
});

test('walkers meet the raised stone base and sill, with roof support at the drawn cornice',()=>{
  const {world}=prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));
  const foot=northWingFootWorld(world);assert.notEqual(foot,world);assert.equal(northWingFootWorld(foot),foot);
  for(const [u,nose] of [[.76,s.plinthNose],[2.88,s.sillNose],[6,s.sillNose],[10.34,s.plinthNose],[15.0,s.sillNose],[17.56,s.sillNose]]){
    const [x,,z]=point(u,0,2.2);let f=makeFoot(x,meshGroundHeight(foot,x,z),z,Math.atan2(inward.x,-inward.z));
    for(let i=0;i<240;i++)f=stepFoot(foot,f,{throttle:1,steer:0,brake:0,actions:0},[],[]);
    const out=-(f.x-s.north[0])*s.axis[1]+(f.z-s.north[1])*s.axis[0];assert.ok(Math.abs(out-.35-nose)<.015);
  }
  const spots=[[3,.05,s.cap],[9,-.14,s.cap],[14,-.8,s.roof],[16,-1.5,s.roof]].map(([u,d,y])=>point(u,y,d));
  const ring=survey.buildings.find(b=>b.id===s.building).footprint;
  for(const edge of [13,12]){
    const a=ring[edge],b=ring[edge+1],len=Math.hypot(b[0]-a[0],b[1]-a[1]),ax=(b[0]-a[0])/len,az=(b[1]-a[1])/len;
    for(const f of edge===13?[.22,.50,.78]:[.50])for(const [out,y] of [[-.06,s.cap],[.20,s.cap-.67],[-.42,s.roof+.257-(.42-.315)*.245/.325]]){
      spots.push([a[0]+(b[0]-a[0])*f-az*out,y,a[1]+(b[1]-a[1])*f+ax*out]);
    }
  }
  for(const [x,y,z] of spots){
    // The outer molding and the fall on the flashing are narrower than
    // the walker radius. Verify the actual support at their sample points,
    // then check where a falling body can stand after it clears the coping.
    assert.ok(Math.abs(surfaceHeight(foot,x,z,y)-y)<.025);
    let f=makeFoot(x,y+1.2,z,0);
    for(let i=0;i<200;i++)f=stepFoot(foot,f,{throttle:0,steer:0,brake:0,actions:0},[],[]);
    assert.ok(f.grounded);
    if(y===s.cap||y===s.roof)assert.ok(Math.abs(f.y-y)<.025);
    else{
      assert.ok(Math.hypot(f.x-x,f.z-z)<.72);
      assert.ok(Math.abs(f.y-surfaceHeight(foot,f.x,f.z,f.y))<.025);
    }
  }
});

test('the forecourt meets the surveyed ends and sidewalk with matching walking heights',()=>{
  const ground=(x,z)=>3.13+(x+453)*.014+(z+610)*.008,wing=createPierFifteenNorthWing(null,ground);
  wing.updateWorldMatrix(true,true);const floor=wing.getObjectByName('Pier 15 museum forecourt concrete');
  try{for(const u of [.10,.72,3.2,9.78,16.9,18.72])for(const out of [.14,1.1,2.21,4.51]){
    const eye=new Vector3(...point(u,9,out)),hit=new Raycaster(eye,down,.01,9).intersectObject(floor)[0];
    assert.ok(hit);assert.ok(Math.abs(hit.point.y-northApronFloor(eye.x,eye.z,ground))<.035);
  }}finally{wing.userData.dispose();}
});
