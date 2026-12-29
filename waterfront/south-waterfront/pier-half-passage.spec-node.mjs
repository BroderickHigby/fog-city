import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DoubleSide, Group, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { TileStreamer } from '../../src/render/tile-streamer.ts';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { createNightMaterials } from '../../src/render/props.ts';
import { createSharedMaterials } from '../../src/render/materials.ts';
import { circleBlockedBand, meshGroundHeight, groundWater, pointInPolygon } from '../../src/sim/world.ts';
import { circleHitsWall, segmentCrossesWall } from '../../src/sim/boundary.ts';
import { prepareWorld } from '../world.mjs';
import { pierHalfPassageFootWorld } from './pier-half-passage-foot.mjs';
import { cutPierHalfConnector } from './pier-half-passage-tile.mjs';
import { planSouthWaterfront } from './plan.mjs';
import { PIER_HALF_PASSAGE as bay, passagePoint, passageDockStart, passageFloorY, PIER_HALF_GUARD } from './pier-half-passage-profile.mjs';

const bytes=name=>readFileSync(new URL('../../public/tiles/sf/'+name,import.meta.url));
const json=name=>JSON.parse(bytes(name));
const spec=json('manifest.json').tiles.find(t=>t.id===bay.tile);
const collider=json(spec.id+'.collider.json');

test('the pedestrian crosses the bulkhead and connector; the car, solid jambs and overhead remain blocked',()=>{
  const {world,roads}=prepareWorld(bytes('world.colliders.bin'),json('roads.json'),json('boundary.json'));
  const walking=pierHalfPassageFootWorld(world);
  const blocked=(w,s,d,low,high)=>{const [x,z]=passagePoint(s,d);return circleBlockedBand(w,x,z,.32,low,high);};
  const terrain=(x,z)=>meshGroundHeight(world,x,z);
  const tile=world.tiles.find(t=>t.tileId===bay.tile);
  const plan=planSouthWaterfront({ground:terrain,roads,waterY:0,water:(x,z)=>groundWater(world,x,z),building:id=>tile.buildings.find(b=>b.id===id)});
  const deck=plan.walkable.find(p=>p.id==='pier-one-half');
  for(const s of [bay.left+.4,bay.center,bay.right-.4]){
    for(let d=.5;d<passageDockStart(s);d+=.24){
      assert.equal(blocked(walking,s,d,2.5,4.5),false);
      assert.equal(blocked(world,s,d,2.5,4.5),true);
      assert.equal(blocked(walking,s,d,8.1,9),true);
      const [x,z]=passagePoint(s,d);
      assert.ok(Math.abs(walking.walkableGround(x,z)-passageFloorY(s,d,terrain))<1e-7);
    }
  }
  for(const s of [bay.left, bay.right, 96.333,105.076,115.634]) {
    assert.ok(blocked(walking,s,3,3,5));
    assert.ok(blocked(world,s,3,3,5));
  }
  const grade=(s,d)=>walking.walkableGround(...passagePoint(s,d));
  for(const s of [bay.left+.05,bay.center,bay.right-.05]) {
    assert.ok(Math.abs(grade(s,.001)-terrain(...passagePoint(s,0)))<.012);
    assert.equal(grade(s,-.01),undefined);
  }
  assert.equal(grade(bay.center,8.859).toFixed(2),'3.09');
  assert.ok(Math.abs(grade(bay.center,passageDockStart(bay.center)-.002)-deck.top)<.002);
  for (const s of [87.2,89.7,92.2]) {
    const start=passagePoint(s,17),end=passagePoint(s,28);
    assert.ok(segmentCrossesWall(world.walls,...start,...end));
    assert.equal(segmentCrossesWall(walking.walls,...start,...end),s!==89.7);
  }
  assert.ok(circleHitsWall(world.walls,...passagePoint(89.7,22.2),.35));
  assert.equal(circleHitsWall(walking.walls,...passagePoint(89.7,22.2),.35),false);
  for (const [s,d] of [[85.8,15.25],[87.5,18.5],[89.7,22.2],[89.7,24.5]]) {
    const [x,z]=passagePoint(s,d);
    assert.ok(pointInPolygon(x,z,deck.polygon));
    assert.equal(blocked(walking,s,d,deck.top+.5,deck.top+1.7),false);
  }
  for(let i=1;i<PIER_HALF_GUARD.length;i++){
    const [s,d]=PIER_HALF_GUARD[i].map((v,k)=>(v+PIER_HALF_GUARD[i-1][k])/2);
    assert.ok(blocked(walking,s,d,deck.top+.5,deck.top+1.7));
  }
  assert.equal(grade(85.03,25),undefined);

});

for(const native of [true,false])test((native?'GLB':'fallback')+' opens both connector skins, retaining the adjacent wall, lintel and roof',async()=>{
  const bytesGLB=bytes(spec.id+'.glb'), root=new Group();
  let checked=0;
  const streamer=new TileStreamer({
    parent:root, materials:createSharedMaterials(),night:createNightMaterials(),
    manifest:{world:'sf',tiles:[native?spec:{...spec,glb:null}]},base:'/',ground:()=>3,roads:null,
    colliders:new Map([[spec.id,collider]]),radius:100,glbRetryMs:0,
    loadGltf:()=>createTileLoader().parseAsync(bytesGLB.buffer.slice(bytesGLB.byteOffset,bytesGLB.byteOffset+bytesGLB.byteLength),''),
    prepareBuildingGeometry(id,geom,matrix){
      const before=geom.clone(), originalRange=geom.userData.fcBuildings.find(([key])=>key===bay.connector);
      before.setDrawRange(originalRange[1],originalRange[2]);
      const mat=new MeshBasicMaterial({side:DoubleSide});
      const make=g=>{const m=new Mesh(g,mat);m.matrixAutoUpdate=false;m.matrix.copy(matrix);m.updateMatrixWorld(true);return m;};
      const present=make(before), cut=make(geom);
      function hit(m,s,y){
        const [x,z]=passagePoint(s,7.8),[tx,tz]=passagePoint(s,8.8);
        return new Raycaster(new Vector3(x,y,z),new Vector3(tx-x,0,tz-z),0,10).intersectObject(m).map(v=>v.distance);
      }
      try {
        assert.ok(cutPierHalfConnector(id,geom,matrix));
        const updated=geom.userData.fcBuildings.find(([key])=>key===bay.connector);
        geom.setDrawRange(updated[1],updated[2]);
        for(const s of [bay.left+.2,bay.center,bay.right-.2]){
          assert.ok(hit(present,s,3.75).length>=2);
          assert.deepEqual(hit(cut,s,3.75),[]);
          assert.equal(hit(cut,s,8.25).length,hit(present,s,8.25).length);
        }
        for(const s of [81.2,89.1,94.1]) {
          const a=hit(cut,s,3.75),b=hit(present,s,3.75);
          assert.equal(a.length,b.length);
          a.forEach((n,i)=>assert.ok(Math.abs(n-b[i])<.02));
        }
      } finally { before.dispose();mat.dispose(); }
      checked++;
    }
  });
  try {
    for(let i=0;i<500;i++) {
      streamer.update(...passagePoint(bay.center,0),30);
      if(streamer.settled())break;
      await new Promise(resolve=>setTimeout(resolve,3));
    }
    assert.equal(checked,1);
  } finally {streamer.dispose();}
});
