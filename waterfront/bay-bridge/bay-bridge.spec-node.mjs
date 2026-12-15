import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { correctBayBridge, westPoint, W1, EAST_TOWER, BAY_BRIDGE_LOOK, WEST_SPAN_GREY, tameSteelSheen, DECK_SHADE, deckShadeGlsl, applyDeckShade } from './bridge.js';
import { TOWER_STATIONS, TOWER, ANCHORAGE_STATION, towerLevels, lacedBar, TOWER_DETAIL } from './towers.js';
import { Builder } from '../south-waterfront/models.js';
import { RINCON_RESTAURANTS, addRinconRestaurants } from './rincon-restaurants.js';
import { filterLandmarkHulls } from '../../src/render/landmark-mask.ts';
import { SUPPRESS } from '../south-waterfront/sites.mjs';

const publicFile=path=>new URL('../../public/'+path,import.meta.url);
async function glb(path){
 const b=await fs.readFile(publicFile(path));
 return (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'')).scene;
}
async function pierRecords(){
 const records=[];
 for(const id of ['t0_1','t1_1'])records.push(...JSON.parse(await fs.readFile(publicFile('tiles/sf/'+id+'.collider.json'))).buildings);
 return records;
}
test('the imported block over Pier 26 is removed, the mid-bay anchorage is redrawn with a portal, and all deck seams have roadway',async()=>{
 const m=await glb('models/bay-bridge-west.glb');
 m.name='landmark:bay-bridge-west';
 const o=westPoint(0,0);m.position.set(...o);m.rotation.y=-40.38*Math.PI/180;m.updateMatrixWorld(true);
 const anch=m.getObjectByName('anchorages');const before=anch.geometry.index.count;
 const info=correctBayBridge(m);m.updateMatrixWorld(true);
 // The imported anchorage blocks are all gone: the one over Pier 26 for good, the mid-bay one redrawn (towers.js).
 assert.ok(before>0);assert.equal(BAY_BRIDGE_LOOK.towers,true);assert.equal(anch.geometry.index.count,0);
 assert.ok(Math.hypot(info.w1[0]-543,info.w1[2]-708)>105);
 const newMesh=m.getObjectByName('Bay Bridge approaches and tunnel');
 {
   // The mid-bay anchorage stands 88 m tall at its station, and both roadways pass through its portal.
   const top=new T.Raycaster(new T.Vector3(...westPoint(ANCHORAGE_STATION,120)),new T.Vector3(0,-1,0),0,60).intersectObject(newMesh)[0];
   assert.ok(top&&Math.abs(top.point.y-88)<0.2,'anchorage top '+top?.point.y);
   const deck=new T.Raycaster(new T.Vector3(...westPoint(ANCHORAGE_STATION,120,14)),new T.Vector3(0,-1,0),0,200).intersectObject(newMesh)[0];
   assert.ok(deck&&deck.point.y>80,'anchorage cheek');
   const a=new T.Vector3(...westPoint(ANCHORAGE_STATION-45,0)),c=new T.Vector3(...westPoint(ANCHORAGE_STATION+45,0));
   const soffit=new T.Raycaster(new T.Vector3(...westPoint(ANCHORAGE_STATION-60,20)),new T.Vector3(0,1,0),0,80).intersectObject(m,true)[0].point.y;
   for(const dy of [1.5,5,12.5,15]){
     const from=a.clone().setY(soffit+dy),dir=c.clone().setY(soffit+dy).sub(from);const len=dir.length();
     assert.equal(new T.Raycaster(from,dir.normalize(),0,len).intersectObject(newMesh).length,0,'portal blocked '+dy+' m above the soffit');
   }
 }
 const eastNear=m.getObjectByName('Bay Bridge east crossing near');
 assert.ok(info.triangles>1000&&info.triangles<75000); // the stiffening truss and floor system add about 45k
 assert.ok(Array.from(newMesh.geometry.attributes.position.array).every(Number.isFinite));
 assert.ok(Array.from(eastNear.geometry.attributes.position.array).every(Number.isFinite));
 const hit=(pos,k,y)=>new T.Raycaster(new T.Vector3(pos[0],y+2,pos[2]),new T.Vector3(0,-1,0),0,4).intersectObjects(k,true).length>0;
 for(const [station,y] of [[-2204,46],[-2202,46],[716,60],[718,60],[831,60],[833,60],[1016,60],[1018,60]]){
   assert.ok(hit(westPoint(station,y),[m],y),'open deck at station '+station);
 }
 assert.ok(hit(EAST_TOWER,[eastNear],160));assert.ok(hit([6360,3.8,-3025],[eastNear],2.2));
 const eastFar=m.getObjectByName('Bay Bridge east crossing far');
 assert.ok(hit(EAST_TOWER,[eastFar],160));assert.ok(hit([6360,3.8,-3025],[eastFar],2.2));
 assert.equal(correctBayBridge(m),null);
 assert.equal(correctBayBridge(new T.Group()),null);
});
test('the west span is grey and heavy near, a plain band far, and wears white necklace lamps at night',async()=>{
 const m=await glb('models/bay-bridge-west.glb');
 m.name='landmark:bay-bridge-west';m.position.set(...westPoint(0,0));m.rotation.y=-40.38*Math.PI/180;m.updateMatrixWorld(true);
 const info=correctBayBridge(m);
 // Cost: every mesh near (imported GLB, added batch, truss panels) under 150k; the truss far tier under 3k.
 let glbTris=0;m.traverse(n=>{if(n.isMesh&&n.parent?.type!=='LOD'&&n.name!=='Bay Bridge approaches and tunnel')glbTris+=(n.geometry.index?.count??n.geometry.attributes.position.count)/3;});
 const near=glbTris+info.triangles+info.truss.near+info.east.near+info.towers.near;
 assert.ok(near<150000,'near '+near);
 assert.ok(info.truss.near>30000&&info.truss.far>0&&info.truss.far<3000,JSON.stringify(info.truss));
 // The east crossing has its own far tier (roadbed ribbon, tower box, landing fill) under 600 triangles.
 assert.ok(info.east.near>5000&&info.east.far>0&&info.east.far<600,JSON.stringify(info.east));
 // True far total: the imported GLB and the west approaches have no far tier yet (follow-up task), so the
 // whole bridge far is still over the 3k goal. Keep it pinned so a regression shows.
 const far=glbTris+info.triangles+info.truss.far+info.east.far+info.towers.far;
 console.log('bay bridge triangles',JSON.stringify({near,far,glb:glbTris,westBatch:info.triangles,truss:info.truss,towers:info.towers,east:info.east}));
 assert.ok(far<near/3&&far<35000,'far '+far);
 const lods=[];m.traverse(n=>{if(n.isLOD&&n.name.startsWith('Bay Bridge stiffening truss'))lods.push(n);});
 assert.equal(lods.length,info.truss.segments);
 const east=m.getObjectByName('Bay Bridge east crossing');
 assert.ok(east.isLOD);assert.equal(east.levels.length,2);assert.equal(east.levels[1].distance,BAY_BRIDGE_LOOK.eastFarTier);
 // Tower outline bars from the GLB are gone; the status lights stay.
 let outline=0,status=0;m.traverse(n=>{if(!n.isMesh)return;const k=(n.geometry.index?.count??n.geometry.attributes.position.count)/3;if(n.material?.name==='light_tower_outline')outline+=k;if(n.material?.name==='light_status')status+=k;});
 assert.equal(BAY_BRIDGE_LOOK.towerOutline,false);assert.equal(outline,0);assert.ok(status>0);
 for(const l of lods){assert.equal(l.levels.length,2);assert.equal(l.levels[0].distance,0);assert.equal(l.levels[1].distance,BAY_BRIDGE_LOOK.farTier);}
 // A camera 5 m under the deck at the Embarcadero sees the panels; one 3 km away sees the band.
 const cam=new T.PerspectiveCamera(60,1,1,9000);
 const lod=lods[0],w=lod.getWorldPosition(new T.Vector3());
 cam.position.copy(w).add(new T.Vector3(0,-40,0));cam.updateMatrixWorld(true);lod.update(cam);
 assert.ok(lod.levels[0].object.visible&&!lod.levels[1].object.visible);
 cam.position.copy(w).add(new T.Vector3(3000,800,0));cam.updateMatrixWorld(true);lod.update(cam);
 assert.ok(!lod.levels[0].object.visible&&lod.levels[1].object.visible);
 // Paint: the imported steel and the added truss share a mid-dark grey (linear albedo under 0.25).
 const grey=[];m.traverse(n=>{if(n.isMesh&&n.material?.name==='paint_bridge_grey')grey.push(n.material.color);});
 assert.ok(grey.length>0);for(const c of grey)assert.ok(Math.max(c.r,c.g,c.b)<0.25);
 assert.ok(Math.max(...WEST_SPAN_GREY)<0.25);
 // Necklace: night-only white points on both cables of both suspension bridges, evenly spaced.
 const lamps=m.getObjectByName('Bay Bridge necklace lights');
 assert.equal(lamps.userData.nightLight,true);assert.equal(lamps.visible,false);
 assert.ok(lamps.material.color.r>0.85&&lamps.material.color.g>0.85&&lamps.material.color.b>0.85);
 // Lamp size scales with distance and is clamped, so far lamps never merge into a band.
 const sh={vertexShader:T.ShaderLib.points.vertexShader};lamps.material.onBeforeCompile(sh);
 assert.ok(sh.vertexShader.includes('clamp(size * 900.0 / max(1.0, -mvPosition.z), 0.35 * size, 1.7 * size)'));
 assert.ok(!/gl_PointSize = size;/.test(sh.vertexShader));
 assert.equal(info.necklace,lamps.geometry.attributes.position.count);
 assert.ok(info.necklace>300&&info.necklace<450,String(info.necklace));
 const p=lamps.geometry.attributes.position;
 for(const sign of [-1,1]){
   const st=[];for(let i=0;i<p.count;i++)if(Math.sign(p.getX(i))===sign)st.push([-p.getZ(i),p.getY(i)]);
   for(let i=1;i<st.length;i++){
     const gap=st[i][0]-st[i-1][0];
     assert.ok(Math.abs(gap-BAY_BRIDGE_LOOK.necklaceSpacing)<0.01,'gap '+gap+' at '+st[i][0]);
     assert.ok(st[i][1]>45&&st[i][1]<160,'lamp height '+st[i][1]);
   }
   assert.ok(st[0][0]<W1+20&&st.at(-1)[0]>650);
 }
});
test('the four suspension towers are drawn with stepped legs, X bracing and a pier, near and far',async()=>{
 const m=await glb('models/bay-bridge-west.glb');
 m.name='landmark:bay-bridge-west';m.position.set(...westPoint(0,0));m.rotation.y=-40.38*Math.PI/180;m.updateMatrixWorld(true);
 const info=correctBayBridge(m);m.updateMatrixWorld(true);
 assert.equal(info.towers.count,4);
 // Cost: each tower 1,000 to 3,000 triangles near, under 150 far.
 assert.ok(info.towers.near>4000&&info.towers.near<12000,'near '+info.towers.near);
 assert.ok(info.towers.far>200&&info.towers.far<600,'far '+info.towers.far);
 // The imported posts and their piers are gone; the red status lamps stay on top.
 const old=m.getObjectByName('towers');let steel=0,lamps=0;
 old.traverse(n=>{if(!n.isMesh||n.parent?.isLOD)return;const k=(n.geometry.index?.count??n.geometry.attributes.position.count)/3;if(n.material?.name==='light_status')lamps+=k;else steel+=k;});
 assert.equal(steel,0);assert.ok(lamps>0);
 const lods=[];m.traverse(n=>{if(n.isLOD&&n.name.startsWith('Bay Bridge tower'))lods.push(n);});
 assert.equal(lods.length,4);
 const cam=new T.PerspectiveCamera(60,1,1,9000);
 lods.forEach((lod,k)=>{
   // The night plan lights meshes named "towers" under the model's own root node (night-lights/plan.mjs).
   assert.equal(lod.parent.name,'bay_bridge_west');
   assert.equal(lod.levels.length,2);assert.equal(lod.levels[0].distance,0);assert.equal(lod.levels[1].distance,BAY_BRIDGE_LOOK.towerFarTier);
   for(const l of lod.levels)assert.match(l.object.name,/^towers_\d+$/);
   const near=lod.levels[0].object,far=lod.levels[1].object,station=TOWER_STATIONS[k];
   const w=lod.getWorldPosition(new T.Vector3());
   assert.ok(Math.hypot(w.x-westPoint(station,0)[0],w.z-westPoint(station,0)[2])<0.01);
   cam.position.copy(w).add(new T.Vector3(300,-60,0));cam.updateMatrixWorld(true);lod.update(cam);
   assert.ok(near.visible&&!far.visible);
   cam.position.copy(w).add(new T.Vector3(3000,800,0));cam.updateMatrixWorld(true);lod.update(cam);
   assert.ok(!near.visible&&far.visible);
   // Both tiers stand from the water to the lamps, legs outside the 20 m roadway.
   for(const mesh of [near,far]){
     const box=new T.Box3().setFromObject(mesh);
     assert.ok(box.min.y<=-1.5&&Math.abs(box.max.y-(mesh===near?TOWER.top:TOWER.top-2))<0.01,JSON.stringify(box));
   }
   // X bracing: along the bridge axis a ray meets steel at the centre of each X and passes clear 5 m to the side of it.
   const soffit=new T.Raycaster(new T.Vector3(...westPoint(station-30,20)),new T.Vector3(0,1,0),0,80).intersectObject(m,true)[0].point.y;
   const levels=towerLevels(soffit);
   assert.equal(levels.low[2],2);assert.ok(levels.high[2]>=3&&levels.high[2]<=4,'panels '+levels.high[2]);
   for(const [y0,y1,n] of [levels.high,levels.low]){
     const h=(y1-y0)/n;
     assert.ok(h>10&&h<32,'panel height '+h);
     for(let i=0;i<n;i++){
       const y=y0+(i+0.5)*h;
       const hit=side=>{const a=new T.Vector3(...westPoint(station-20,y,side)),c=new T.Vector3(...westPoint(station+20,y,side));return new T.Raycaster(a,c.clone().sub(a).normalize(),0,40).intersectObject(near).length;};
       assert.ok(hit(0)>0,'no gusset at '+y);assert.equal(hit(5),0,'bracing is not open at '+y);
     }
   }
   // The upper roadway is clear between the legs: nothing of the tower within 4.3 m above it across the lanes.
   for(const side of [-9.5,-5,0,5,9.5])for(const up of [0.5,2.2,4.3]){
     const a=new T.Vector3(...westPoint(station-20,levels.roadway+up,side)),c=new T.Vector3(...westPoint(station+20,levels.roadway+up,side));
     assert.equal(new T.Raycaster(a,c.clone().sub(a).normalize(),0,40).intersectObject(near).length,0,'roadway blocked at side '+side+', '+up+' m up');
   }
 });
});
test('both historic restaurant masses use their shipped footprints and have one visible source from near or far',async()=>{
 const records=await pierRecords(),scene=new T.Group(),{mesh,dispose}=addRinconRestaurants(scene);
 for(const ref of RINCON_RESTAURANTS){
   const b=records.find(r=>r.id===ref.id);assert.deepEqual(ref.footprint,b.footprint);assert.equal(ref.topY,b.topY);
 }
 const far=await glb('tiles/sf/f4_2.glb');far.updateMatrixWorld(true);
 const farMesh=far.getObjectByName('far'),src=farMesh.geometry;let filtered=src;
 const towerIds=SUPPRESS.filter(r=>r.kind==='phantom').map(r=>r.id);
 const hidden=[...RINCON_RESTAURANTS,...records.filter(r=>towerIds.includes(r.id))];
 assert.equal(hidden.length,4);
 for(const r of hidden){
   const next=filterLandmarkHulls(filtered,farMesh.matrixWorld,[r]);assert.ok(next,r.id);
   assert.equal((filtered.index.count-next.index.count)/3,10,r.id);
   if(filtered!==src)filtered.dispose();filtered=next;
 }
 assert.equal(filterLandmarkHulls(filtered,farMesh.matrixWorld,hidden),null);
 assert.equal(scene.children[0],mesh);
 filtered.dispose();dispose();assert.equal(scene.children.length,0);
});

import { approachFrames, approachTraces } from './approach.mjs';
import { trimBayApproachTile } from './approach-render.js';
import { heightOnField } from '../../src/sim/world.ts';
import { roadMeshes } from '../../pipeline/lib/mesh.ts';

test('each landward deck follows its own DataSF trace and clears the Rincon hillside',async()=>{
  const roads=JSON.parse(await fs.readFile(publicFile('tiles/sf/roads.json')));
  const seam=westPoint(-2203,37),bearing=40.38*Math.PI/180,tangent=[Math.sin(bearing),-Math.cos(bearing)];
  const fields=new Map();
  const base=async(x,z)=>{
    const id='t'+Math.floor(x/500)+'_'+Math.floor(z/500);
    if(!fields.has(id))fields.set(id,JSON.parse(await fs.readFile(publicFile('tiles/sf/'+id+'.collider.json'))).ground);
    return heightOnField(fields.get(id),x,z);
  };
  const mesh=new T.Group();
  mesh.name='landmark:bay-bridge-west';
  correctBayBridge(mesh);
  mesh.updateMatrixWorld(true);
  for(const [dir,records] of Object.entries(approachTraces)){
    const frames=approachFrames(dir,seam,tangent);
    for(const [cnn,line] of records){
      const source=roads.edges.find(e=>e.id==='c'+cnn);
      assert.deepEqual(line,dir==='east'?source.points:source.points.toReversed());
      for(const [x,z] of line.filter(p=>p[0]<400)){
        assert.ok(frames.some(f=>Math.hypot(f.p[0]-x,f.p[2]-z)<.002),source.name+' displaced');
      }
    }
    const last=frames.at(-1);
    assert.ok(Math.hypot(last.p[0]-seam[0],last.p[2]-seam[2])<.001);
    assert.equal(+last.p[1].toFixed(2),dir==='east'?37:46);
    let clearance=Infinity;
    for(let i=1;i<frames.length;i++){
      const f=frames[i],prev=frames[i-1];
      assert.ok(Math.abs((f.p[1]-prev.p[1])/(f.s-prev.s))<.055,'excessive longitudinal grade');
      if(f.p[2]<1000||f.p[2]>1500)continue;
      for(const offset of [-f.half*.95,0,f.half*.95]){
        const x=f.p[0]+offset*f.rx,z=f.p[2]+offset*f.rz;
        const hits=new T.Raycaster(new T.Vector3(x,f.p[1]+.25,z),new T.Vector3(0,-1,0),0,.55).intersectObject(mesh,true);
        assert.ok(hits.length,'missing pavement above Rincon at '+[x,z]);
        const surface=hits.at(-1).point.y;
        clearance=Math.min(clearance,surface-(dir==='east'?1.25:1.75)-await base(x,z));
      }
    }
    assert.ok(clearance>5.0,dir+' minimum underside clearance '+clearance);
  }
});

test('only elevated I-80 mainline triangles are removed from mixed GLB batches',async()=>{
  const {edges}=JSON.parse(await fs.readFile(publicFile('tiles/sf/roads.json')));
  const cnns=new Set(Object.values(approachTraces).flat().map(([cnn])=>'c'+cnn));
  for (const [ix,iz] of [[0,2],[-1,3],[-2,3],[-3,4]]){
    const id='t'+ix+'_'+iz,tile=await glb('tiles/sf/'+id+'.glb');
    const freeway=tile.getObjectByName('freeways'),street=tile.getObjectByName('roads').geometry.index;
    const bbox=[ix*500,iz*500,(ix+1)*500,(iz+1)*500];
    const flat={waterAt:()=>false,meshHeightAt:()=>0};
    const mainline=roadMeshes(edges.filter(e=>cnns.has(e.id)),{bbox},flat).freeways;
    const existing=freeway.geometry.index.count;
    const removed=trimBayApproachTile(id,tile);
    assert.equal(removed,mainline.indices.length/3,id+' mainline triangles');
    assert.equal(tile.getObjectByName('roads').geometry.index,street);
    assert.equal(freeway.geometry.index.count,existing-removed*3);
    assert.ok(freeway.geometry.index.count>0,id+' must keep its ramps');
    // Rebuild all other motorways and ramps from the source graph and locate each
    // triangle in the shipped GLB after trimming, allowing the asset's quantization.
    tile.updateMatrixWorld(true);
    const positions=freeway.geometry.getAttribute('position'),world=new T.Vector3();
    const actual=[];
    for(let j=0;j<freeway.geometry.index.count;j+=3){
      let x=0,z=0;
      for(let v=0;v<3;v++){
        world.fromBufferAttribute(positions,freeway.geometry.index.getX(j+v)).applyMatrix4(freeway.matrixWorld);
        x+=world.x/3;z+=world.z/3;
      }
      actual.push([x,z]);
    }
    const others=edges.filter(e=>(e.kind==='freeway'||e.kind==='ramp')&&!cnns.has(e.id));
    const retained=roadMeshes(others,{bbox},flat).freeways;
    assert.equal(retained.indices.length,actual.length*3);
    for(let j=0;j<retained.indices.length;j+=3){
      let x=0,z=0;
      for(let v=0;v<3;v++){
        const k=retained.indices[j+v]*3;x+=retained.positions[k]/3;z+=retained.positions[k+2]/3;
      }
      assert.ok(actual.some(([a,b])=>Math.hypot(a-x,b-z)<.08),'missing ramp or continuing freeway at '+[x,z]);
    }
    assert.equal(trimBayApproachTile(id,tile),0);
  }
});

test('ferry-bridge-look: the X members are laced (two flanges, V lacing, tie plates), cheap and inside the old bar', () => {
  assert.ok(TOWER_DETAIL.laced && TOWER_DETAIL.seams);
  const b = new Builder();
  const at = (t, y, s) => [t, y, s];
  const n = lacedBar(b, at, -10.25, 90, 10.25, 120, TOWER.braceWidth, TOWER.braceDepth, [0.2, 0.2, 0.2]);
  assert.ok(n > 40 && n < 140, 'triangles ' + n);
  const p = b.p;
  let minT = Infinity, maxT = -Infinity;
  for (let i = 0; i < p.length; i += 3) { minT = Math.min(minT, p[i]); maxT = Math.max(maxT, p[i]); }
  assert.ok(maxT - minT <= TOWER.braceDepth * 1.03 + 1e-6, 'depth ' + (maxT - minT));
  // open between the flanges: the member's centre line at mid-length, off a lacing leg, is not covered by a flange
  // (the flanges sit within 0.2 w of the edges)
  const mid = [0, 105];
  let hits = 0;
  for (let i = 0; i < p.length; i += 9) {
    const ys = [p[i + 1], p[i + 4], p[i + 7]], ss = [p[i + 2], p[i + 5], p[i + 8]];
    if (Math.min(...ys) < mid[1] - 0.05 && Math.max(...ys) > mid[1] + 0.05 && Math.min(...ss) < mid[0] - 0.05 && Math.max(...ss) > mid[0] + 0.05 && Math.max(...ss) - Math.min(...ss) < 1) hits++;
  }
  assert.ok(hits <= 4, 'centre covered by ' + hits);
});

test('ferry-bridge-look: the Bay Lights wash only the suspenders; the main cables are their own mesh; the steel sheen is tamed', async () => {
  const m = await glb('models/bay-bridge-west.glb');
  m.name = 'landmark:bay-bridge-west'; m.updateMatrixWorld(true);
  const info = correctBayBridge(m);
  assert.ok(BAY_BRIDGE_LOOK.hangerLights && info.cableSplit.length >= 1 && info.cableSplit.every((c) => c.split));
  const hangers = m.getObjectByName('cables'), run = m.getObjectByName('main_cables');
  assert.ok(hangers && run && run.isMesh && run.parent === hangers.parent);
  const tallOnly = (mesh) => { const p = mesh.geometry.attributes.position, idx = mesh.geometry.index; let bad = 0;
    for (let i = 0; i < idx.count; i += 3) { const v = [0, 1, 2].map((k) => idx.getX(i + k)); const zs = v.map((k) => p.getZ(k)), ys = v.map((k) => p.getY(k));
      if (!(Math.max(...zs) - Math.min(...zs) < 0.6 && Math.max(...ys) - Math.min(...ys) > 1)) bad++; } return bad; };
  assert.equal(tallOnly(hangers), 0);
  assert.ok(run.geometry.index.count / 3 > 1000);
  // necklace lamps still found on the main cables
  assert.ok(info.necklace > 300, 'necklace ' + info.necklace);
  // the steel reflection share is patched in after the image-based light
  const mat = new T.MeshStandardMaterial(); tameSteelSheen(mat, 0.35);
  const shader = { fragmentShader: '#include <lights_fragment_maps>\n', vertexShader: '', uniforms: {} };
  mat.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /radiance \*= 0\.350;/);
  assert.match(mat.customProgramCacheKey(), /bb-steel-env/);
});

// The bridge material's onBeforeCompile loads the concrete scan through an <img>; node has none.
function withImageStub(run) {
  const had = 'document' in globalThis, before = globalThis.document;
  if (!had) globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
  try { return run(); } finally { if (!had) delete globalThis.document; else globalThis.document = before; }
}
const physicalShader = () => ({ vertexShader: T.ShaderLib.physical.vertexShader, fragmentShader: T.ShaderLib.physical.fragmentShader, uniforms: T.UniformsUtils.clone(T.ShaderLib.physical.uniforms) });

test('landmarks-east: the deck shades what lies under it past the sun shadow map, in the one bridge program', async () => {
  const m = await glb('models/bay-bridge-west.glb');
  m.name = 'landmark:bay-bridge-west'; m.position.set(...westPoint(0, 0)); m.rotation.y = -40.38 * Math.PI / 180; m.updateMatrixWorld(true);
  correctBayBridge(m);
  const material = m.getObjectByName('Bay Bridge approaches and tunnel').material;
  // Truss, towers, east crossing and the west batch still share one material, so one program.
  const kinds = new Set();
  m.traverse((n) => { if (n.isMesh && n.material === material) kinds.add(n.name.replace(/[ _]\d+.*$/, '').replace(/ (near|far)$/, '')); });
  assert.deepEqual([...kinds].sort(), ['Bay Bridge approaches and tunnel', 'Bay Bridge east crossing', 'Bay Bridge stiffening truss', 'towers']);
  assert.equal(material.customProgramCacheKey(), 'wf:bay-bridge-weathered:v1|deck-shade:v1:bb-steel-env:' + BAY_BRIDGE_LOOK.steelEnv);

  const shader = physicalShader(), before = Object.keys(shader.uniforms);
  withImageStub(() => material.onBeforeCompile(shader, {}));
  const v = shader.vertexShader, f = shader.fragmentShader;
  // No uniform beyond the weathering's concrete scan: the frame and the soffit table are constants.
  assert.deepEqual(Object.keys(shader.uniforms).filter((k) => !before.includes(k)), ['bbScan']);
  const declared = (src) => (src.match(/^\s*uniform\s/gm) ?? []).length;
  assert.equal(declared(v), declared(T.ShaderLib.physical.vertexShader));
  assert.equal(declared(f), declared(T.ShaderLib.physical.fragmentShader) + 1);
  // The soffit varying: a constant-bound loop over the table, filled after the world position.
  assert.match(v, /const float BB_SOFFIT\[ 59 \] = float\[ 59 \]\(/);
  assert.match(v, /for \( int i = 0; i < 58; i \+\+ \)/);
  assert.ok(v.indexOf('vBbSoffit = bbSoffitAt(') > v.indexOf('vBbWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;'));
  // The table follows the GLB's own deck: 36 m at the SF end, crowns of 58 m mid-span, 48 m at the island.
  const table = v.match(/float\[ 59 \]\( ([^)]*) \)/)[1].split(', ').map(Number);
  assert.equal(table.length, DECK_SHADE.count);
  for (const [t, y] of [[-2200, 36.0], [-1450, 58.0], [-750, 52.0], [0, 58.0], [700, 48.0]]) {
    const got = table[Math.round((t - DECK_SHADE.table0) / DECK_SHADE.step)];
    assert.ok(Math.abs(got - y) < 0.6, `soffit ${got} at station ${t}`);
  }
  // The sun line sits in the directional-light loop after its colour is read, gated to levels with sun shadows.
  assert.ok(!f.includes('#include <lights_fragment_begin>') && f.includes('getHemisphereLightIrradiance'));
  assert.match(f, /getDirectionalLightInfo\( directionalLight, directLight \);\s*#ifdef USE_SHADOWMAP\s*directLight\.color \*= bbDeckSun\( directLight\.direction \);\s*#endif/);
  assert.equal(f.split('bbDeckSun( directLight.direction )').length, 2);
  // The sky block follows the image-based light and scales all three indirect terms, also gated.
  const sky = f.slice(f.indexOf('#include <lights_fragment_maps>'));
  assert.match(sky, /^#include <lights_fragment_maps>[\s\S]*?#ifdef USE_SHADOWMAP\s*\{\s*float bbSky = bbDeckSky\( geometryNormal \);\s*irradiance \*= bbSky;\s*iblIrradiance \*= bbSky;\s*radiance \*= bbSky;/);
  // Declarations come after the weathering's varyings (vBbWorld is used in them) and before main.
  assert.ok(f.indexOf('varying vec3 vBbWorld;') < f.indexOf('float bbDeckSun(') && f.indexOf('float bbDeckSun(') < f.indexOf('void main()'));
  // WebKit-safe: no discard, the only derivative is fwidth of the world position, every division has a floor.
  assert.ok(!/discard/.test(f));
  const fns = f.slice(f.indexOf('float bbSlabSun('), f.indexOf('void main()'));
  assert.deepEqual(fns.match(/fwidth\([^)]*\)/g), ['fwidth( vBbWorld )']);
  assert.ok(/float up = step\( 0\.02, L\.y \);\s*L\.y = max\( L\.y, 0\.02 \);/.test(fns) && /max\( above, 0\.05 \)/.test(fns));
  // A missing anchor leaves the shader as it was.
  const plain = { vertexShader: 'void main() {}', fragmentShader: 'void main() {}' };
  assert.equal(applyDeckShade(plain, deckShadeGlsl(table), T.ShaderChunk.lights_fragment_begin), false);
  assert.equal(plain.vertexShader, 'void main() {}');
  assert.throws(() => deckShadeGlsl(table.slice(1)));
});
