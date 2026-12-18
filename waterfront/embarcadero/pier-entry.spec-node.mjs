import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Group,Mesh,Raycaster,Vector3} from 'three';
import {TileStreamer} from '../../src/render/tile-streamer.ts';
import {MeshBuilder} from '../../src/render/tile-geometry.ts';
import {addBuildingCharacter,characterizeBuildings} from '../../src/render/building-character.ts';
import {createSharedMaterials} from '../../src/render/materials.ts';
import {createTileLoader} from '../../src/render/gltf-loader.ts';
import {createNightMaterials,geometryFromMeshData} from '../../src/render/props.ts';
import {buildWorld,meshGroundHeight,nearbyBuildings,pointInPolygon} from '../../src/sim/world.ts';
import {FOOT,makeFoot,stepFoot} from '../../src/sim/foot.ts';
import {prepareWorld} from '../world.mjs';
import {entry,sitePoint,wing,wingPoint} from './pier-wing-site.mjs';
import {pierEntryTileOptions} from './pier-entry-relief.mjs';
import {createPierWingTile} from './pier-wing-tile.mjs';
import {createPierWingFront} from './pier-wing-front.js';
import {createPierEntryFront} from './pier-entry-front.js';
import {pierWingFootWorld} from './pier-wing-foot.mjs';
import {pierEntryFootWorld} from './pier-entry-foot.mjs';

const read=n=>readFileSync(new URL('../../public/tiles/sf/'+n,import.meta.url));
const tile=JSON.parse(read('manifest.json')).tiles.find(row=>row.id===wing.tile);
const survey=JSON.parse(read(wing.tile+'.collider.json'));
const inward=new Vector3(entry.axis[1],0,-entry.axis[0]);
const outward=(site,player)=>-(player.x-site.north[0])*site.axis[1]+(player.z-site.north[1])*site.axis[0];
// Capture the real near-detail generator's output, including the industrial awning,
// window relief, air conditioners and ladder. Vertex order, normals and colours
// identify a triangle uniquely even when several fixtures have the same shape.
function nativeRelief(geometry,matrix,colliders){
  const buildings=characterizeBuildings(geometry,matrix,colliders);
  const host=buildings.find(b=>b.id===wing.building),neighbor=buildings.find(b=>b.id!==wing.building&&b.walls.length);
  const builder=new MeshBuilder();
  for(const b of [host,neighbor]){
    builder.beginRange(b.id);addBuildingCharacter(builder,b);builder.endRange();
  }
  return geometryFromMeshData(builder.build());
}

function fingerprints(geometry){
  const positions=geometry.getAttribute('position').array;
  const normals=geometry.getAttribute('normal').array;
  const colors=geometry.getAttribute('color').array,indices=geometry.getIndex().array;
  const triangles=new Map();
  for(let i=0;i<indices.length;i+=3){
    if(indices[i]===indices[i+1])continue;
    const vertices=Array.from(indices.subarray(i,i+3),k=>Array.from(positions.subarray(3*k,3*k+3)));
    const fields=Array.from(indices.subarray(i,i+3),k=>[
      ...positions.subarray(3*k,3*k+3),...normals.subarray(3*k,3*k+3),...colors.subarray(3*k,3*k+3),
    ]);
    const key=JSON.stringify(fields);
    if(!triangles.has(key))triangles.set(key,[]);
    triangles.get(key).push(vertices);
  }
  return triangles;
}

function verifyRelief(before,after){
  for(const [key,triangles] of after){
    const originals=before.get(key);
    assert.ok(originals&&originals.length>=triangles.length,'generic fixture appeared or changed on a neighboring wall');
    originals.splice(0,triangles.length);
  }
  let deleted=0,projecting=0;
  for(const batch of before.values())for(const triangle of batch){
    const u=triangle.reduce((sum,[x,,z])=>sum+(x-entry.north[0])*entry.axis[0]+(z-entry.north[1])*entry.axis[1],0)/3;
    const d=triangle.reduce((sum,[x,,z])=>sum+outward(entry,{x,z}),0)/3;
    assert.ok(u>=-.15&&u<=entry.length+.15&&d>=-.20&&d<=1.08,'neighbor lost its original fixture at '+[u,d]);
    deleted++;
    if(d>.42)projecting++;
  }
  assert.ok(deleted>150&&projecting>20,'expected physical awning or fire escape on the superseded entrance');
}

for(const mode of ['packed','fallback'])test(mode+' combines both surveyed fronts once and cuts only three edges',async()=>{
  const south=createPierWingTile(createPierWingFront),north=createPierWingTile(createPierEntryFront,pierEntryTileOptions);
  const bytes=read(wing.tile+'.glb');
  let results=0,stock,baseline,verifyShell;
  const streamer=new TileStreamer({parent:new Group(),materials:createSharedMaterials(),night:createNightMaterials(),
    manifest:{world:'sf',tiles:[mode==='packed'?tile:{...tile,glb:null}]},base:'/',ground:()=>3,roads:null,
    colliders:new Map([[wing.tile,survey]]),radius:100,glbRetryMs:0,
    loadGltf:()=>createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),''),
    prepareBuildingGeometry(id,geo,matrix,group,detailSources){
      const index=geo.getIndex(),before=index.array.slice();
      const range=geo.userData.fcBuildings.find(([id])=>id===wing.building);
      south.prepare(id,geo,matrix,group);
      baseline=nativeRelief(geo,matrix,detailSources);
      north.prepare(id,geo,matrix,group);
      stock=nativeRelief(geo,matrix,detailSources);
      assert.deepEqual(stock.index.array,baseline.index.array,'pre-cut rank selection changed');
      assert.deepEqual(stock.attributes.position.array,baseline.attributes.position.array);
      verifyShell=()=>{
        const changed=[];
        for(let i=0;i<index.count;i+=3)if(index.getX(i+1)!==before[i+1]||index.getX(i+2)!==before[i+2])changed.push(i);
        assert.deepEqual(changed,[6,7,8].flatMap(j=>[range[1]+6*j,range[1]+6*j+3]));
      };
    },
    onReady(group){
      for(const layer of [north,south,north,south])layer.mount(group);
      verifyShell();
      const before=fingerprints(baseline),baseIndex=stock.index.array.slice();
      const pooled=new Mesh(stock);pooled.name='building-character-details';
      const ownerRange=stock.userData.fcBuildings.find(([id])=>id===wing.building);
      group.parent.add(pooled);
      verifyRelief(before,fingerprints(stock));
      assert.deepEqual(stock.index.array.slice(ownerRange[1]+ownerRange[2]),baseIndex.slice(ownerRange[1]+ownerRange[2]));
      assert.deepEqual(stock.userData.fcBuildings,baseline.userData.fcBuildings,'native draw ranges');
      const firstVersion=stock.index.version;
      group.parent.add(pooled);assert.equal(stock.index.version,firstVersion,'already masked this geometry');
      const away=baseline.clone();away.userData.fcBuildings=[['other-parcel',0,away.index.count]];
      pooled.geometry=away;group.parent.add(pooled);
      assert.deepEqual(stock.index.array,baseIndex,'old pooled index restored on replacement');
      assert.deepEqual(away.index.array,baseIndex,'no change on a different street');
      pooled.geometry=stock;group.parent.add(pooled);
      const front=group.getObjectByName('Pier bulkhead canopy and north wing');
      assert.equal(group.children.filter(c=>c.name===front.name).length,1);
      front.updateWorldMatrix(true,true);
      const hit=(u,y)=>new Raycaster(new Vector3(...sitePoint(entry,u,y,2)),inward,.001,4.5).intersectObjects(front.children,false);
      for(const [u,y,match] of [[3.72,5.66,/door joinery/],[7.36,5.66,/door joinery/],
        [13.91,5.55,/door joinery/],[17.84,5.1,/door glass/],[16.09,5.08,/plaster/],
        [13.85,9.41,/canvas/],[20.13,4.63,/paper/],[3.69,10.31,/clerestory glass/]]){
        assert.match(hit(u,y)[0].object.name,match);
      }
      const canvas=hit(16.55,8.08)[0];assert.ok(Math.abs(canvas.distance-(2-1.13))<.08);
      const cornice=hit(8.32,14.0)[0];assert.ok(cornice.distance<1.6);
      north.setNight(.9);assert.ok(front.getObjectByName('Bulkhead lantern glass').material.emissiveIntensity>1);
      north.unload(group);south.unload(group);assert.equal(front.parent,null);
      assert.deepEqual(stock.index.array,baseIndex,'unload restores original indices');
      group.parent.add(pooled);assert.deepEqual(stock.index.array,baseIndex,'listener removed on unload');
      pooled.removeFromParent();stock.dispose();away.dispose();baseline.dispose();pooled.material.dispose();results++;
    }
  });
  try{
    for(let i=0;i<6000;i++){streamer.update(-328,-433,40);if(streamer.settled())break;await new Promise(r=>setTimeout(r,4));}
    assert.equal(results,1);
  }finally{streamer.dispose();}
});

test('walkers climb the two level stoop, meet four leaves and two new pots, and keep the accepted southern contacts',()=>{
  const world=buildWorld([survey]),accepted=pierWingFootWorld(world),foot=pierEntryFootWorld(accepted);
  assert.notEqual(foot,accepted);assert.equal(pierEntryFootWorld(foot),foot);
  function approach(w,site,u){
    const [x,,z]=sitePoint(site,u,0,2.42);
    let player=makeFoot(x,meshGroundHeight(w,x,z),z,Math.atan2(site.axis[1],site.axis[0]));
    let max=-Infinity;
    for(let i=0;i<250;i++){
      player=stepFoot(w,player,{throttle:1,steer:0,brake:0,actions:0},[],[]);
      max=Math.max(max,player.y);
    }
    assert.ok(player.grounded);
    return {out:outward(site,player),height:player.y,max};
  }
  for(const u of entry.pots)assert.ok(approach(foot,entry,u).out>1.45);
  for(const u of [3.72,7.40])assert.ok(Math.abs(approach(foot,entry,u).out-(.35-wing.leafDepth+.074))<.04);
  for(const [u,depth] of [[14.2,entry.portDepth-.025],[17.8,entry.portDepth]]){
    const result=approach(foot,entry,u);
    assert.ok(Math.abs(result.out-(.35-depth))<.06,'portal at '+u+' stops at '+result.out);
    assert.ok(Math.abs(result.height-entry.landingY)<.08,'stoop supports feet at '+result.height);
  }
  for(const u of [3.7,7.7,...wing.pots])assert.deepEqual(approach(foot,wing,u),approach(accepted,wing,u));
  const [x,,z]=wingPoint(wing.pots[0],0,wing.potOut);
  const overlap=nearbyBuildings(foot,x,z,.30).filter(b=>(b.id.includes('planter')||b.id.includes('entrance-pot'))&&pointInPolygon(x,z,b.footprint));
  assert.equal(new Set(overlap.map(b=>b.id)).size,1);
});


test('packed walk input keeps full radius against each visible rim for 80 held ticks',()=>{
  const {world}=prepareWorld(read('world.colliders.bin'),JSON.parse(read('roads.json')),JSON.parse(read('boundary.json')));
  const foot=pierEntryFootWorld(pierWingFootWorld(world));
  for(const u of entry.pots){
    const [x,,z]=sitePoint(entry,u,0,3);
    let walker=makeFoot(x,meshGroundHeight(world,x,z),z,Math.atan2(inward.x,-inward.z));
    const held=[];
    for(let tick=0;tick<240;tick++){
      walker=stepFoot(foot,walker,{throttle:1,steer:0,brake:0,actions:0},[],[]);
      if(tick>=160)held.push(outward(entry,walker)-(entry.potOut+entry.potHalf+.032));
    }
    assert.ok(Math.min(...held)>=FOOT.radius-.001,'walked into planter at '+u);
    assert.ok(Math.max(...held)-Math.min(...held)<.001,'oscillating against planter at '+u);
    assert.ok(Math.abs(Math.max(...held)-FOOT.radius)<.001);
  }
});
