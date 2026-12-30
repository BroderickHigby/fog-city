import {ferryStalls} from './ferry-stalls.js';
import {createTumbleBody} from './tumble-body.js';
import walkingDogUrl from '../assets/walking-dog.glb?url'; // (waterfront/build.mjs hands over a packed copy: load-time/dog-pack.mjs)
// Drawing the promenade crowd with the game's shipped people and props. Render-only: positions
// come from crowd.mjs.
//  - Near: the Rocketbox adult crowd (public/models/crowd, MIT, assets/imports/rocketbox-crowd)
//    through the game's CrowdHumans (src/render/crowd-humans.ts): skinned bodies with idle, walk,
//    run and the dodge clips, shoes planted on the surface by HumanFeet. One draw call each,
//    at most NEAR_CAP of them.
//  - Mid and far: the humanoid vertex-animation crowd (public/models/humanoid-crowd.glb + VAT,
//    assets/blender/runtime/humanoid-vat-three.ts): one instanced draw per LOD, a body variant,
//    palette and clip phase per person, so no two walk in step.
//  - Props: leashed dogs and pigeons (dog.glb, pigeon.glb, each merged to one instanced draw)
//    and the farmers market canopies (one merged draw).
import * as T from 'three';
import {crowdPhase,figureStep,followStep,walkingGait,stepStride,standingY} from './gait.mjs';
import {createWardrobe,createWalkingLooks,streetPrint} from './wardrobe.mjs';
import {registerPrints} from './disco.mjs';
import {decodeCrowdPack} from '../load-time/crowd-pack.mjs';
import {portraitScale,shapeSilhouettes} from './silhouettes.mjs';
import {createPortraits} from './portraits.mjs';
import {createStandbyLooks} from './standby.mjs';
import {brightLook,farLook,registerFarLooks} from './far-looks.mjs';
import {createStandIns} from '../air-perf/hand-over.js';
import {warmPeople,promenadeBytes} from './warm-people.mjs';
import {readyAhead} from '../air-perf/shader-gate.js';
import {createGlances,glanceYaw} from './glances.mjs';
import {createGestures} from './gestures.mjs';
import {cheerHop,thrillWeight} from './thrills.mjs';
import {flatten} from './flatten.mjs';
import {RIDER_FILES} from '../occupants/roster.mjs';
import {CrowdHumans} from '../../src/render/crowd-humans.ts';
import {PLAYER_DODGE_FILE,MIXAMO_DODGE_FILE} from '../../src/render/player-body.ts';
import {createTileLoader} from '../../src/render/gltf-loader.ts';
import {leapDrawOffset} from '../../src/render/human-motion.ts';
import {ContactShadows} from '../../src/render/contact-shadows.ts';
import {createMarketBags} from './market-bags.js';
import {createPassengerHandoff} from '../boarding/handoff.mjs';
import {DT} from '../../src/sim/contract.ts';
import {createHumanoidVat,addVatAttributes,setVatInstance} from '../../assets/blender/runtime/humanoid-vat-three.ts';
import {eagerHail} from '../lively-fares/pace.mjs';
import {warm} from '../load-time/warm.js';
import {createRunnerBodies,addRunnerOutfits,runnerVatLook,runnerOf} from './runners/index.js';

/** Skinned bodies at once (draw calls), the passenger included. */
export const NEAR_CAP=14;
/** Near tier from this camera distance; kept until NEAR_KEEP_M (no flicker at the edge). */
export const NEAR_M=64,NEAR_KEEP_M=70;
// A busy sidewalk always has someone near: fewer skinned bodies, closer, or their bones and draws cost 5 ms a frame (Mac, 2026-12-24).
const BUSY_CAP=8,BUSY_M=32,BUSY_KEEP_M=36;
/** At the wheel from PASS_FROM (m/s) on, everybody is gone from the view in a second: fewer and closer still (the figure in their clothes stands in). */
const PASS_FROM=7,PASS_CAP=5,PASS_REACH=.72;
/** Beyond this a skinned person keeps the soft contact shadow but casts none in the sun's shadow pass. */
const CAST_M=18;
const casts=(root,on)=>{
  if(!root||root.userData.casts===on)return;
  root.userData.casts=on;root.traverse(o=>{if(o.isSkinnedMesh)o.castShadow=on;});
};
export const LOD0_M=70,FAR_M=175;
const LOD0_CAP=56,LOD1_CAP=170;

function hash(n){let h=n>>>0;h=Math.imul(h^(h>>>16),0x85ebca6b);h=Math.imul(h^(h>>>13),0xc2b2ae35);return (h^(h>>>16))>>>0;}
const unit=(n,salt)=>hash(n^salt)/4294967296;

function activityFor(w,tick,speed,look){
  if(w.dodge||w.fall||w.jog||speed>=2.4)return null;
  if(w.thrill&&speed<.2)return {activity:'wait'};
  if(w.hailSince!==undefined&&!w.onFare&&!w.dodge&&speed<.2&&w.hailActive)return {activity:'hail',t:(tick-w.hailSince)*DT};
  if(w.attention&&tick>=w.attention.start&&tick<w.attention.end)return {activity:'lookAround'};
  if((w.state==='waiting'||w.state==='hailing')&&w.hailTick!==undefined){
    return {activity:'hail',t:(tick-w.hailTick)*DT};
  }
  if(speed>.2){
    const gait=walkingGait(look,speed);
    // Keep some of the walking clips that came with each character.
    return w.id%4===0?null:{activity:gait};
  }
  if(w.chat)return {activity:'chat'};
  if(w.mode==='talk')return {activity:'wait'};
  if(w.lookOut||w.phase==='rest'||w.mode==='pause'||w.activity==='watching')return {activity:'lookAround'};
  return {activity:'wait'};
}

// Download the small shared walking models while the main thread builds the streets.
// Individual skinned bodies still wait for the actual opening camera.
// `after`: a promise (the first race's picture stands: main.js). The dog and the detailed far body's animation are then asked for behind it,
// { later } stands in their places, and nobody waits: that street has no dog, and its near people wear the light far body for a moment.
export function loadPromenadeAssets(assetRoot, walks, { after = null } = {}) {
  const url = path => assetRoot + path;
  const loader=createTileLoader();
  const meta = fetch(url('models/humanoid-vat.json')).then(r=>r.json()).then(shapeSilhouettes);
  async function animation(i) {
    if (walks?.[i]) {
      const bytes = await walks[i];
      if (bytes) {
        const lod = (await meta).models.adult.lods[i];
        try { return decodeCrowdPack(new Uint8Array(bytes), lod).buffer; }
        catch { /* A mismatched layout can still load the original texture. */ }
      }
    }
    const response = await fetch(url('models/humanoid-vat-adult-lod' + i + '.bin'));
    if (!response.ok) throw Error('Walking animation returned ' + response.status);
    return response.arrayBuffer();
  }
  const behind = load => after ? {later:after.then(load)} : load();
  return Promise.all([
    meta, behind(()=>animation(0)), animation(1),
    loader.loadAsync(url('models/humanoid-crowd.glb')),
    behind(()=>loader.loadAsync(walkingDogUrl).catch(()=>null)),
    loader.loadAsync(url('models/pigeon.glb')).catch(()=>null),
  ]);
}

export async function createPromenadeView(scene,state,{assetRoot='/',low=false,initialFocus,assets,knocks=null,robots=null}={}){
  const group=new T.Group();group.name='promenade';scene.add(group);
  const busy=!low&&state.people.some(w=>w.busy),nearCap=low?7:busy?BUSY_CAP:NEAR_CAP,nearM=low?43:busy?BUSY_M:NEAR_M,nearKeep=low?49:busy?BUSY_KEEP_M:NEAR_KEEP_M;
  const bags=createMarketBags(group,nearCap);
  const url=(p)=>assetRoot+p;
  const load=async(p)=>{const r=await fetch(url(p));if(!r.ok)throw Error(p+' '+r.status);return new Uint8Array(await r.arrayBuffer());};
  const bytes=promenadeBytes(load);
  // ---- skinned near tier (loads in the background; VAT stands in until a body is ready)
  // Focused starts warm nearby bodies below. With no focus, preload the full rider roster.
  const humans=initialFocus
    ? new CrowdHumans(bytes,!low,RIDER_FILES,{activities:true,stream:true})
    : new CrowdHumans(bytes,!low,RIDER_FILES,{activities:true});
  const first=initialFocus?warmPeople(state,initialFocus,humans,nearM):[];
  if(first.length){
    bytes(PLAYER_DODGE_FILE);
    bytes(MIXAMO_DODGE_FILE);
  }
  const [meta,bin0,bin1,crowdGlb,dogGlb,pigeonGlb]=await (assets ?? loadPromenadeAssets(assetRoot))
    .catch(error=>{humans.dispose();throw error;});
  humans.group.name='promenade:humans';group.add(humans.group);
  // The fare's skinned pose across the walker/rider switch at the cab (waterfront/boarding).
  const passengerHandoff=createPassengerHandoff();group.userData.passengerHandoff=passengerHandoff;
  let base=0,absoluteFloor;const surface=state.surface;
  humans.setSupportHeight((x,_y,z)=>absoluteFloor??surface(x,z,base));
  // Joggers: their own skinned bodies in running clothes (runners/index.js), same support and budget.
  const runners=createRunnerBodies(bytes,!low,state.people);group.add(runners.group);
  runners.setSupportHeight((x,_y,z)=>absoluteFloor??surface(x,z,base));
  const warmRange=low?76:93; // Normal chase range. Only zoomed-in views extend this.
  const warmBody=w=>(w.jog?runners:humans).preload(w.id);
  if(initialFocus)for(const w of state.people){
    if(Math.hypot(w.x-initialFocus.x,w.z-initialFocus.z)<warmRange)warmBody(w);
  }

  // ---- soft contact shadows (the waterfront has no shadow map): one instanced draw for everyone near
  const shadows=new ContactShadows(LOD0_CAP+NEAR_CAP+40);shadows.mesh.name='promenade:shadows';group.add(shadows.mesh);

  // ---- VAT mid/far tiers
  let gone=false;
  addRunnerOutfits(meta);
  registerPrints(meta);
  registerFarLooks(meta);
  const standby=createStandbyLooks(meta,first);
  function tier(lod,bin,cap){
    const vat=createHumanoidVat(meta,'adult',lod,bin);
    robots?.farMaterial(vat.material); // (robot-uprising/: the far crowd's one material knows both looks)
    const geo=crowdGlb.scene.getObjectByName('adult_lod'+lod).geometry;
    const mesh=new T.InstancedMesh(geo,vat.material,cap);
    addVatAttributes(mesh);mesh.count=0;mesh.frustumCulled=false;mesh.name='promenade:vat-lod'+lod;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    return {vat,mesh};
  }
  // [the light body, the detailed one]: both read the same clips, variants and palette rows (they come from meta).
  const vats=[tier('1',bin1,LOD1_CAP)];
  const addTier=t=>{group.add(t.mesh);vats[1]=t;};
  group.add(vats[0].mesh);
  if(bin0?.later)void bin0.later.then(async bin=>{
    if(gone)return;
    const t=tier('0',bin,LOD0_CAP);
    await warm(t.mesh); // (its program is the light body's)
    if(gone){t.vat.dispose();t.mesh.dispose();}else addTier(t);
  }).catch(error=>console.warn('Detailed walkers unavailable',error));
  else addTier(tier('0',bin0,LOD0_CAP));
  const vat=vats[0].vat,walk=vat.clipIndex('walk'),idle=vat.clipIndex('idle'),talk=vat.clipIndex('talk');
  const walkMps=vat.clips[walk].speedMps??1.287,walkDuration=vat.clips[walk].durationS??1;
  const variants=meta.variants.map((v,i)=>({...v,i})).filter(v=>!v.child);
  const hairs=Object.keys(meta.palette.hair),walkingLook=createWalkingLooks(variants);
  const runner=variants.find(v=>v.id==='runner');
  // Solo strip walkers can hail and board a cab. Keep their rider outfits.
  const canDress=w=>w.dog||w.leader>=0||w.mate>=0||state.tracks[w.track]?.kind==='plaza'||
    w.role==='neighborhood resident'||w.role==='market shopper'||w.role==='market vendor'||w.role==='crosswalk';
  const looks=new Map();
  function lookOf(w){
    let l=looks.get(w.id);if(l)return l;
    const seed=w.look??hash(w.id);
    const {variant,outfit}=w.jog&&runner?{variant:runner,outfit:runner.outfits[0]}:walkingLook(w.id,unit(seed,1));
    const vh=variant.hair??hairs,hair=vh[Math.floor(unit(seed,3)*vh.length)];
    const skin=Math.floor(unit(seed,4)*meta.palette.skinTones.length);
    const [h0,h1]=variant.heightScale??[.96,1.04];
    l={variant:variant.i,palette:vat.palette.rowOf(outfit,hair,skin),height:h0+(h1-h0)*unit(seed,5),phase:crowdPhase(w.id,unit(seed,6))};
    if(w.jog)Object.assign(l,runnerVatLook(vat,w));
    else {
      const print=canDress(w)&&streetPrint(w.id);
      if(print){
        // (the shirt is a print of its own; the skin and the height are the real body's)
        const own=farLook(vat,w.id,false);
        l.palette=vat.palette.rowOf(print.name,'dark_brown',own?.skin??skin);
        l.variant=vat.variantIndex('local');l.height=own?.height??l.height;
      }else Object.assign(l,low?brightLook(vat,w.id,{...l,outfit,hair,skin}):farLook(vat,w.id,canDress(w)),standby(vat,w.id));
    }
    looks.set(w.id,l);return l;
  }

  // ---- props
  const tents=state.tents;
  const market=ferryStalls(tents,surface,knocks),stall=market.mesh;
  group.add(stall);
  const o3=new T.Object3D();
  const dogWalkers=state.people.filter(w=>w.dog);
  const strides=dogWalkers.map(w=>({phase:(w.id*.37)%1,x:NaN,z:NaN,weight:0}));
  const dogPose=new T.Mesh();
  dogPose.morphTargetInfluences=new Array(8).fill(0);
  let dogs=null,tints=null,dogStride=.62;
  function makeDogs(dogGlb){
    if(!dogGlb||!dogWalkers.length)return null;
    const dogRoot=dogGlb.scene.getObjectByName('dog');dogStride=dogRoot?.userData.strideM??.62;
    // A textured dog file (walking-dog.lod0.glb) brings coat maps; the flat file has none and keeps today's look.
    let coat=null;dogGlb.scene.traverse(o=>{if(o.isMesh&&o.material.map&&o.material.name.startsWith('dog_coat'))coat=o.material;});
    const geo=flatten(dogGlb.scene,8,{tintPrefix:'dog_coat',uv:!!coat});
    const dogMaterial=new T.MeshStandardMaterial(coat
      ?{vertexColors:true,roughness:1,map:coat.map,normalMap:coat.normalMap,roughnessMap:coat.roughnessMap,aoMap:coat.aoMap}
      :{vertexColors:true,roughness:.85});
    dogMaterial.onBeforeCompile=shader=>{
      shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute float tint;')
        .replace('#include <color_vertex>','#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\nvColor.xyz=color.xyz*mix(vec3(1.),instanceColor.xyz,tint);\n#endif');
    };
    const mesh=new T.InstancedMesh(geo,dogMaterial,dogWalkers.length);
    // Two or three coats from the file's root extra (sRGB hex list); one white tint when the extra is absent.
    tints=String(dogRoot?.userData.coatTints??'ffffff').split(',').map(hex=>new T.Color('#'+hex));
    dogWalkers.forEach((w,i)=>mesh.setColorAt(i,tints[w.id%tints.length]));
    if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
    mesh.setMorphAt(0,dogPose); // (its walk is a texture from here on: a program made before the first frame is the one that draws)
    mesh.name='promenade:dogs';mesh.frustumCulled=false;
    return mesh;
  }
  const letDogsOut=mesh=>{dogs=mesh;if(mesh)group.add(mesh);};
  // (a dog that comes during the drive has its program made before it is drawn: load-time/warm.js)
  if(dogGlb?.later)void dogGlb.later.then(makeDogs).then(warm).then(mesh=>{if(gone){mesh?.geometry.dispose();mesh?.material.dispose();}else letDogsOut(mesh);})
    .catch(error=>console.warn('Dogs unavailable',error));
  else letDogsOut(makeDogs(dogGlb));
  const flock=[];
  for(const f of state.pigeons)for(let i=0;i<f.count;i++){
    const a=unit(i*31+f.s|0,8)*Math.PI*2,r=.4+1.6*Math.sqrt(unit(i*31+f.s|0,9));
    flock.push({hx:f.x+Math.cos(a)*r,hz:f.z+Math.sin(a)*r,x:0,z:0,h:unit(i+f.s|0,10)*6.28,hop:0,peck:unit(i,11)*3,seed:i*977+f.s|0});
  }
  for(const p of flock){p.x=p.hx;p.z=p.hz;}
  let pigeons=null;
  if(pigeonGlb&&flock.length){
    pigeons=new T.InstancedMesh(flatten(pigeonGlb.scene),new T.MeshStandardMaterial({vertexColors:true,roughness:.7}),flock.length);
    pigeons.name='promenade:pigeons';pigeons.frustumCulled=false;group.add(pigeons);
  }
  const morph=new T.Mesh();morph.morphTargetInfluences=[0];

  // The phones of people who film a car (thrills.mjs): wide, a dark slab with a lit screen toward its owner.
  const phones=new T.InstancedMesh(new T.BoxGeometry(.155,.076,.009),[0,0,0,0,1,0].map(lit=>new T.MeshStandardMaterial(lit?{color:0x9fb6c8,emissive:0x5a7890,roughness:.3}:{color:0x17181b,roughness:.45})),nearCap);
  phones.name='promenade:phones';phones.frustumCulled=false;phones.count=0;group.add(phones);
  const phoneAt=new T.Matrix4();

  // ---- per frame
  const gestures=createGestures(),glances=createGlances(),wardrobe=createWardrobe(),portraits=createPortraits();
  let time=0,hornAt=-Infinity,reach=1;
  const seen=new Set(),nearNow=new Set(),offset={x:0,z:0},frustum=new T.Frustum(),pv=new T.Matrix4(),sphere=new T.Sphere(new T.Vector3(),1.3);
  const standsIn=createStandIns(undefined, { unseen: true });
  const stats={near:0,lod0:0,lod1:0,nearDraws:0,peopleDraws:0,propDraws:0,visible:0,rehearsed:0};
  let lastPeople=[],lastLookSweep=0;
  const fallers=new Map();
  // The people round the cab get their bodies and clothes while the menu looks elsewhere, one a frame, hidden. The first
  // frame of a drive made them all (40 ms) and waited for their programs (70 ms; Mac, 2026-12-24).
  function rehearse(car,otherPeople){
    const near=[];
    for(const people of [state.people,otherPeople])for(const w of people){
      if(w.onFare||w.visible===false)continue;
      const d=Math.hypot(w.x-car.x,w.z-car.z);if(d<nearM)near.push({w,d});
    }
    near.sort((a,b)=>a.d-b.d||a.w.id-b.w.id);
    let made=false;
    for(const {w} of near.slice(0,nearCap)){
      const bodies=w.jog?runners:humans;
      if(made&&!bodies.rootOf(w.id))continue;
      if(!bodies.prepare(w.id))continue;
      made=true;stats.rehearsed++;
      const root=bodies.rootOf(w.id);
      if(!w.jog){portraits.fit(root,w.id);if(canDress(w))wardrobe.dress(root,w.id);}
      readyAhead(root);
    }
  }
  function render(car,dt,camera,otherPeople=[],player=null,rehearsing=false){
    robots?.begin(dt);gestures.begin();glances.begin();
    let films=0;
    time+=dt;
    for(const v of vats)v.vat.uniforms.vatTime.value=time;
    const cx=camera?camera.position.x:car.x,cz=camera?camera.position.z:car.z;
    const passing=busy&&!player&&Math.abs(car.speed??0)>PASS_FROM;
    reach+=Math.max(-dt,Math.min(dt,(passing?PASS_REACH:1)-reach)); // (little by little: nobody changes in front of the player)
    const zoom=portraitScale(camera)*reach,bodyCap=passing?PASS_CAP:nearCap;
    if(camera){camera.updateMatrixWorld();pv.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);frustum.setFromProjectionMatrix(pv);}
    const list=[];
    const people=state.people,pas=state.passenger;
    const reachOf=(o)=>o.w.robot?o.d*.4:o.d; // (a robot that sprints needs a body that can run: it goes before others who stand nearer)
    const consider=(w)=>{
      const dx=w.x-cx,dz=w.z-cz,d=Math.hypot(dx,dz);if(d>FAR_M)return;
      if(d<warmRange)warmBody(w);
      const y=(w.y!==undefined&&!w.fall&&w.sunk===undefined&&d<LOD0_M?standingY(w.y,surface(w.x,w.z,w.base)):w.y??surface(w.x,w.z,w.base))+(w.dodge?.hop??0)+(w.thrill?cheerHop(w,state.tick):0);
      let inView=true;
      if(camera){sphere.center.set(w.x,y+.9,w.z);inView=frustum.intersectsSphere(sphere);}
      else inView=(dx*Math.sin(car.heading)-dz*Math.cos(car.heading))>-8;
      if(!inView&&d>6)return;
      if(d>=warmRange&&d<warmRange*zoom)warmBody(w);
      list.push({w,d,y});
    };
    for(const w of people)if(!w.onFare&&Math.abs(w.x-cx)<FAR_M&&Math.abs(w.z-cz)<FAR_M&&!robots?.has(w.id))consider(w);
    for(const w of otherPeople)if(w.visible!==false&&!robots?.has(w.id))consider(w);
    if(robots)for(const r of robots.list())if(r.body.visible)consider(r.body);
    if(time-lastLookSweep>8){
      // The residents persist. Fares and streetcar riders arrive and leave.
      const transient=new Set(otherPeople.map(w=>w.id));
      if(pas)transient.add(pas.id);
      for(const id of looks.keys())if(id>=state.people.length&&!transient.has(id))looks.delete(id);
      lastLookSweep=time;
    }
    if(pas?.visible)consider(pas);
    list.sort((a,b)=>(a.w===pas?-1:b.w===pas?1:0)||(b.w.fall?.points?1:0)-(a.w.fall?.points?1:0)||reachOf(a)-reachOf(b)||a.w.id-b.w.id);
    lastPeople=list;
    humans.begin(dt,nearCap);runners.begin(dt,nearCap);shadows.begin();bags.begin();
    nearNow.clear();
    const lod1=vats[0].mesh,lod0=vats[1]?.mesh;let n0=0,n1=0,close=0;
    for(const item of list){
      const {w,d}=item;let {y}=item;
      leapDrawOffset(w.dodge,0,offset);
      const x=w.x+offset.x,z=w.z+offset.z;
      const speed=w.dodge?Math.hypot(w.dodge.vx,w.dodge.vz):w.groundSpeed??w.v??0;
      // A ground escape is ordinary locomotion. The player's authored dodge
      // sequence starts a run even at walking speed and holds it while braking.
      const pose=w.dodge?.phase==='dive'&&!w.dodge.leap?null:w.dodge;
      const wasNear=seen.has(w.id);let isNear=false;
      if((nearNow.size<bodyCap||wasNear&&nearNow.size<nearCap)&&(w.fall?.points&&d<nearKeep+40||d<nearM*zoom||wasNear&&d<nearKeep*zoom||w===pas&&d<nearKeep+10)){
        base=w.base??0;absoluteFloor=w.y;
        // A body drawn for the first time starts its cycle at its own phase, not in step with the rest.
        // (somebody who walks goes on with the step of the distant figure)
        const from=!wasNear&&speed>.2&&!w.robot&&!w.jog?figureStep(lookOf(w),walkDuration):null;
        let step=wasNear||from!==null?dt:dt+lookOf(w).phase*.3;if(w.robot)step=robots.pace(w.robot,step);
        item.activity=activityFor(w,state.tick,speed,lookOf(w));
        if(state.lively&&w===pas)item.activity=eagerHail(item.activity); // (lively fares: the fare's rider waves hard)
        const rigId=w.id;
        const falling=w.fall?.points??null;fallers.get(rigId)?.restore();
        if(isNear=w.jog?runners.add(rigId,x,y,z,w.heading,runners.drawSpeed(w,speed),step,pose):humans.add(rigId,x,y,z,w.heading,w.robot?.away?-speed:speed,step,pose,item.activity,from)){
          nearNow.add(w.id);shadows.add(x,y+(w.sunk??0),z,w.heading,.62,.5);
          if(!low)casts((w.jog?runners:humans).rootOf(rigId),d<CAST_M*zoom);
          if(falling){
            // In the air, on the ground or getting up: the skeleton follows the fourteen joints of the tumble.
            if(!fallers.has(rigId))fallers.set(rigId,createTumbleBody());
            fallers.get(rigId).pose((w.jog?runners:humans).rootOf(rigId),w);
            continue;
          }
          if(fallers.has(rigId))fallers.delete(rigId);
          if(!w.jog&&w!==pas){
            const root=humans.rootOf(rigId);
            if(root){
              portraits.fit(root,rigId);
              if(canDress(w))wardrobe.dress(root,rigId);
              if(!w.robot)glances.apply(root,glanceYaw(w,-root.rotation.y,car,time-hornAt,y,player),dt,wasNear);
              if(w.thrill&&!w.robot&&gestures.apply(root,w.thrill.kind,thrillWeight(w,state.tick),-root.rotation.y,time,w.id%6,phoneAt)){phones.setMatrixAt(films++,phoneAt);}
            }
          }
          if(w.robot)robots.near((w.jog?runners:humans).rootOf(rigId),w.robot);
          if(w.tote)bags.add(w,humans.rootOf(rigId));
          if(w===pas)passengerHandoff.walker(w.id,humans.rootOf(rigId),dt);
          // (the far body stays until this one can be drawn: else the person is gone for that long)
          const root=(w.jog?runners:humans).rootOf(rigId);
          if(w.robot||!root||!standsIn(root))continue;
        }
      }
      const isClose=d<LOD0_M&&close<LOD0_CAP;
      const look=lookOf(w),mesh=isClose&&lod0?lod0:n1<LOD1_CAP?lod1:null;
      if(!mesh)continue;
      const i=mesh===lod1?n1++:n0++;
      o3.position.set(x,y,z);o3.rotation.set(0,-w.heading,0);o3.scale.setScalar(look.height);o3.updateMatrix();mesh.setMatrixAt(i,o3.matrix);
      if(isClose){close++;if(!isNear)shadows.add(x,y+(w.sunk??0),z,w.heading,.6,.48);}
      const moving=speed>.2;
      const clip=moving?walk:w.chat?talk:idle;
      const bodyStep=moving&&!w.jog&&(isNear||wasNear)?humans.stepOf(w.id):null;
      if(bodyStep!==null)followStep(look,bodyStep,walkDuration);
      const startTime=moving?time-stepStride(look,w.jog&&speed>=1.85?speed*.6:speed,bodyStep!==null&&isNear?0:dt,walkMps,walkDuration):-look.phase;
      setVatInstance(mesh,i,{clip,startTime,rate:1,variant:look.variant,palette:look.palette,wet:0});
      if(w.robot)robots.far(mesh,i,w.robot,x,y,z,look.height);
    }
    if(rehearsing)rehearse(car,otherPeople);
    humans.end();runners.end();bags.end();
    phones.count=films;phones.visible=films>0;if(films)phones.instanceMatrix.needsUpdate=true;
    for(const [id,body] of fallers)if(!nearNow.has(id)){body.restore();fallers.delete(id);}
    seen.clear();for(const id of nearNow)seen.add(id);
    for(const [mesh,n] of [[lod0,n0],[lod1,n1]])if(mesh){mesh.count=n;mesh.visible=n>0;mesh.instanceMatrix.needsUpdate=true;}
    // Dogs: at the walker's right hand, the leash's loop in it; a trot that follows the walk.
    if(dogs){
      let n=0;
      dogWalkers.forEach((w,k)=>{
        if(Math.abs(w.x-cx)>FAR_M||Math.abs(w.z-cz)>FAR_M)return;
        const i=n++,h=w.heading,fx=Math.sin(h),fz=-Math.cos(h),rx=-fz,rz=fx,x=w.x+rx*.57+fx*.62,z=w.z+rz*.57+fz*.62;
        const dy=surface(x,z,w.base??0);if(Math.hypot(x-cx,z-cz)<LOD0_M)shadows.add(x,dy,z,h,.32,.72);
        o3.position.set(x,dy,z);o3.rotation.set(0,-h,0);o3.scale.setScalar(1);o3.updateMatrix();dogs.setMatrixAt(i,o3.matrix);
        const gait=strides[k], distance=Math.hypot(x-gait.x,z-gait.z);
        gait.x=x; gait.z=z;
        if(Number.isFinite(distance)&&distance<.5)gait.phase=(gait.phase+distance/dogStride)%1;
        const elapsed=Math.max(0,Math.min(.12,time-(gait.time??time)));
        gait.time=time;
        gait.weight+=((w.v>.08?1:0)-gait.weight)*-Math.expm1(-elapsed*10);
        const sample=gait.phase*8, key=Math.floor(sample), mix=sample-key;
        const weights=dogPose.morphTargetInfluences;
        weights.fill(0);
        weights[key]=gait.weight*(1-mix);
        weights[(key+1)%8]=gait.weight*mix;
        dogs.setMorphAt(i,dogPose);dogs.setColorAt(i,tints[w.id%tints.length]);
      });
      dogs.count=n;if(dogs.instanceColor)dogs.instanceColor.needsUpdate=true;
      dogs.instanceMatrix.needsUpdate=true;if(dogs.morphTexture)dogs.morphTexture.needsUpdate=true;
      dogs.visible=n>0;
    }
    if(pigeons){
      const pcells=list.filter(it=>it.d<60);
      flock.forEach((p,i)=>{
        // Peck about; step off from anyone (or the cab) closer than a metre and a half, then drift home.
        let away=null;
        for(const it of pcells){const dx=p.x-it.w.x,dz=p.z-it.w.z;if(dx*dx+dz*dz<2.2){away={dx,dz};break;}}
        if(!away&&Math.hypot(p.x-car.x,p.z-car.z)<3)away={dx:p.x-car.x,dz:p.z-car.z};
        if(away&&p.hop<=0){const l=Math.hypot(away.dx,away.dz)||1;p.tx=p.x+away.dx/l*1.1;p.tz=p.z+away.dz/l*1.1;p.hop=.35;p.h=Math.atan2(away.dx,-away.dz);}
        if(p.hop>0){p.hop-=dt;const k=Math.min(1,dt/.35*1.4);p.x+=(p.tx-p.x)*k;p.z+=(p.tz-p.z)*k;}
        else if(Math.hypot(p.hx-p.x,p.hz-p.z)>.05){p.x+=(p.hx-p.x)*Math.min(1,dt*.15);p.z+=(p.hz-p.z)*Math.min(1,dt*.15);}
        const lift=p.hop>0?Math.sin(Math.max(0,p.hop)/.35*Math.PI)*.12:0;
        o3.position.set(p.x,surface(p.x,p.z,0)+lift,p.z);o3.rotation.set(0,-p.h,0);o3.scale.setScalar(1);o3.updateMatrix();pigeons.setMatrixAt(i,o3.matrix);
        p.peck-=dt;if(p.peck<-.25)p.peck=.6+3*unit(p.seed+Math.floor(time),12);
        morph.morphTargetInfluences[0]=p.hop>0?0:p.peck<0?1:0;pigeons.setMorphAt(i,morph);
      });
      pigeons.instanceMatrix.needsUpdate=true;if(pigeons.morphTexture)pigeons.morphTexture.needsUpdate=true;
      pigeons.visible=flock.some(p=>Math.hypot(p.x-cx,p.z-cz)<FAR_M);
    }
    shadows.end();
    market.update();
    stall.visible=tents.some(t=>Math.hypot(t.x-cx,t.z-cz)<FAR_M+60);
    stats.near=humans.drawn+runners.drawn;stats.lod0=n0;stats.lod1=n1;stats.nearDraws=humans.drawCalls+runners.drawCalls;stats.visible=list.length;
    stats.peopleDraws=humans.drawCalls+runners.drawCalls+(n0>0)+(n1>0)+(shadows.mesh.visible?1:0);
    stats.runners=runners.drawn;stats.loadedRunners=runners.loaded;
    stats.propDraws=(stall.visible?1:0)+(dogs?.visible?1:0)+(pigeons?.visible?1:0);
    stats.loadedBodies=humans.loaded;
    stats.totes=bags.count;
  }
  function dispose(){
    gone=true;
    wardrobe.dispose();portraits.dispose();humans.dispose();runners.dispose();shadows.dispose();bags.dispose();
    for(const v of vats){v.vat.dispose();v.mesh.dispose();}
    for(const m of [dogs,pigeons])if(m){m.geometry.dispose();m.dispose();}
    market.dispose();phones.geometry.dispose();phones.material.forEach(m=>m.dispose());phones.dispose();
    dogs?.material.dispose();pigeons?.material.dispose();
    crowdGlb.scene.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose?.();}});
    group.removeFromParent();
  }
  function visiblePeople(){
    return {...stats,activitiesReady:humans.activitiesReady,closest:lastPeople.slice(0,24).map(({w,d,y,activity})=>({
      id:w.id,customer:w.customer,role:w.role??(w===state.passenger?'fare':w.dog?'dog walker':w.jog?'jogger':'walker'),
      activity:w.thrill?.kind??w.activity??w.phase??w.state??w.mode,x:w.x,y,z:w.z,heading:w.heading,speed:w.groundSpeed??w.v,
      print:!w.jog&&w!==state.passenger&&canDress(w)?streetPrint(w.id)?.name:undefined,
      distance:d,skinned:seen.has(w.id),gesture:activity?.activity,runnerOutfit:w.jog?runnerOf(w).id:undefined,
    }))};
  }
  return {group,render,stats,dispose,bodyGroups:()=>[...humans.group.children,...runners.group.children],visiblePeople,horn(){if(time-hornAt>4.5)hornAt=time;}};
}
