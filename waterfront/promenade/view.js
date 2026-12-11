import walkingDogUrl from '../assets/walking-dog.glb?url';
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
//    and the farmers market canopies (one instanced draw, no signs or names).
import * as T from 'three';
import {walkingGait,stepStride} from './gait.mjs';
import {createGlances,glanceYaw} from './glances.mjs';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {RIDER_FILES} from '../occupants/roster.mjs';
import {CrowdHumans} from '../../src/render/crowd-humans.ts';
import {createTileLoader} from '../../src/render/gltf-loader.ts';
import {leapDrawOffset} from '../../src/render/human-motion.ts';
import {ContactShadows} from '../../src/render/contact-shadows.ts';
import {createMarketBags} from './market-bags.js';
import {createPassengerHandoff} from '../boarding/handoff.mjs';
import {DT} from '../../src/sim/contract.ts';
import {createHumanoidVat,addVatAttributes,setVatInstance} from '../../assets/blender/runtime/humanoid-vat-three.ts';
import {eagerHail} from '../lively-fares/pace.mjs';
import {createRunnerBodies,addRunnerOutfits,runnerVatLook,runnerOf} from './runners/index.js';

/** Skinned bodies at once (draw calls), the passenger included. */
export const NEAR_CAP=14;
/** Near tier from this camera distance; kept until NEAR_KEEP_M (no flicker at the edge). */
export const NEAR_M=46,NEAR_KEEP_M=53;
export const LOD0_M=70,FAR_M=175;
const LOD0_CAP=56,LOD1_CAP=170;
const ADULT_SKIP=new Set(['kid_yellow','kid_blue']);
const VAT_WEIGHTS={local:3,attendee:2,engineer:2,founder:1.4,student:1.6,elder:1.1,partner:.7};

function hash(n){let h=n>>>0;h=Math.imul(h^(h>>>16),0x85ebca6b);h=Math.imul(h^(h>>>13),0xc2b2ae35);return (h^(h>>>16))>>>0;}
const unit=(n,salt)=>hash(n^salt)/4294967296;

function activityFor(w,tick,speed,look){
  if(w.dodge||w.jog||speed>=2.4)return null;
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

/** Merge a multi-material GLB model into one vertex-coloured geometry, keeping its one morph target. */
function flatten(root,targetCount=1,opts={}){
  const parts=[];
  root.updateMatrixWorld(true);
  root.traverse(o=>{
    if(!o.isMesh)return;
    const relative=o.geometry.morphTargetsRelative||!o.geometry.morphAttributes.position?.length;
    let g=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone();
    // glTF morph targets are offsets; toNonIndexed drops that flag, and an absolute reading shrinks the model.
    g.morphTargetsRelative=relative;
    g.applyMatrix4(o.matrixWorld);
    for(const k of Object.keys(g.attributes))if(k!=='position'&&k!=='normal'&&!(opts.uv&&k==='uv'))g.deleteAttribute(k);
    const n=g.attributes.position.count,c=new Float32Array(n*3),col=o.material.color??new T.Color(1,1,1);
    // Dog coats: a 0/1 mask so the per-instance coat tint leaves the collar, nose, eyes and leash alone.
    if(opts.tintPrefix)g.setAttribute('tint',new T.BufferAttribute(new Float32Array(n).fill(o.material.name.startsWith(opts.tintPrefix)?1:0),1));
    if(opts.uv&&!g.attributes.uv)g.setAttribute('uv',new T.BufferAttribute(new Float32Array(n*2).fill(.03),2));
    for(let i=0;i<n;i++){c[i*3]=col.r;c[i*3+1]=col.g;c[i*3+2]=col.b;}
    g.setAttribute('color',new T.BufferAttribute(c,3));
    // A part without the morph (the dog's leash) gets a zero one, so every part merges.
    for(const k of Object.keys(g.morphAttributes))if(k!=='position')delete g.morphAttributes[k];
    const targets=g.morphAttributes.position??[];
    while(targets.length<targetCount)targets.push(new T.BufferAttribute(new Float32Array(n*3),3));
    g.morphAttributes.position=targets;
    parts.push(g);
  });
  const merged=mergeGeometries(parts,false);merged.morphTargetsRelative=true;
  return merged;
}

/** A farmers market canopy: white canopy and valance, four legs, a cloth-covered table of crates. */
function marketStall(){
  const parts=[],add=(geo,color,x,y,z,ry=0)=>{const g=geo.toNonIndexed();g.rotateY(ry);g.translate(x,y,z);
    const n=g.attributes.position.count,c=new Float32Array(n*3),col=new T.Color(color);
    for(let i=0;i<n;i++){c[i*3]=col.r;c[i*3+1]=col.g;c[i*3+2]=col.b;}
    g.setAttribute('color',new T.BufferAttribute(c,3));for(const k of Object.keys(g.attributes))if(!['position','normal','color'].includes(k))g.deleteAttribute(k);parts.push(g);};
  const canvas='#eeeae0',frame='#8d8f8e';
  add(new T.ConeGeometry(2.12,.42,4,1,true),canvas,0,2.62,0,Math.PI/4);
  for(const [x,z,ry] of [[0,-1.5,0],[0,1.5,0],[-1.5,0,Math.PI/2],[1.5,0,Math.PI/2]])add(new T.BoxGeometry(3,.24,.02),canvas,x,2.3,z,ry);
  for(const x of [-1.45,1.45])for(const z of [-1.45,1.45])add(new T.CylinderGeometry(.025,.025,2.4,6),frame,x,1.2,z);
  // The open side faces -Z (toward the strip); the table sits just inside it.
  add(new T.BoxGeometry(2.5,.72,.78),'#3c5a46',0,.36,-.85);
  const produce=['#c3462f','#e08a2a','#6f9b3a','#d9b23c','#4f7d2c','#8b2f3c'];
  for(let i=0;i<6;i++){add(new T.BoxGeometry(.36,.16,.3),'#a07a4f',-1.0+i*.4,.8,-.85);add(new T.BoxGeometry(.32,.07,.26),produce[i],-1.0+i*.4,.9,-.85);}
  add(new T.BoxGeometry(.5,.45,.4),'#a07a4f',.9,.22,.3);add(new T.BoxGeometry(.5,.45,.4),'#a07a4f',.35,.22,.45);
  return mergeGeometries(parts,false);
}

export async function createPromenadeView(scene,state,{assetRoot='/',low=false,initialFocus}={}){
  const group=new T.Group();group.name='promenade';scene.add(group);
  const nearCap=low?7:NEAR_CAP,nearM=low?30:NEAR_M,nearKeep=low?36:NEAR_KEEP_M;
  const bags=createMarketBags(group,nearCap);
  const url=(p)=>assetRoot+p;
  const bytes=async(p)=>{const r=await fetch(url(p));if(!r.ok)throw Error(p+' '+r.status);return new Uint8Array(await r.arrayBuffer());};
  const loader=createTileLoader();
  const [meta,bin0,bin1,crowdGlb,dogGlb,pigeonGlb]=await Promise.all([
    fetch(url('models/humanoid-vat.json')).then(r=>r.json()),
    fetch(url('models/humanoid-vat-adult-lod0.bin')).then(r=>r.arrayBuffer()),
    fetch(url('models/humanoid-vat-adult-lod1.bin')).then(r=>r.arrayBuffer()),
    loader.loadAsync(url('models/humanoid-crowd.glb')),
    loader.loadAsync(walkingDogUrl).catch(()=>null),
    loader.loadAsync(url('models/pigeon.glb')).catch(()=>null),
  ]);
  // ---- skinned near tier (loads in the background; VAT stands in until a body is ready)
  // Focused starts warm nearby bodies below. With no focus, preload the full rider roster.
  const humans=initialFocus
    ? new CrowdHumans(bytes,!low,RIDER_FILES,{activities:true,stream:true})
    : new CrowdHumans(bytes,!low,RIDER_FILES,{activities:true});
  humans.group.name='promenade:humans';group.add(humans.group);
  // The fare's skinned pose across the walker/rider switch at the cab (waterfront/boarding).
  const passengerHandoff=createPassengerHandoff();group.userData.passengerHandoff=passengerHandoff;
  let base=0,absoluteFloor;const surface=state.surface;
  humans.setSupportHeight((x,_y,z)=>absoluteFloor??surface(x,z,base));
  // Joggers: their own skinned bodies in running clothes (runners/index.js), same support and budget.
  const runners=createRunnerBodies(bytes,!low,state.people);group.add(runners.group);
  runners.setSupportHeight((x,_y,z)=>absoluteFloor??surface(x,z,base));
  const warmRange=nearKeep+40;
  const warmBody=w=>(w.jog?runners:humans).preload(w.id);
  if(initialFocus)for(const w of state.people){
    if(Math.hypot(w.x-initialFocus.x,w.z-initialFocus.z)<warmRange)warmBody(w);
  }

  // ---- soft contact shadows (the waterfront has no shadow map): one instanced draw for everyone near
  const shadows=new ContactShadows(LOD0_CAP+NEAR_CAP+16);shadows.mesh.name='promenade:shadows';group.add(shadows.mesh);

  // ---- VAT mid/far tiers
  addRunnerOutfits(meta);
  const vats=['0','1'].map((lod,i)=>{
    const vat=createHumanoidVat(meta,'adult',lod,i?bin1:bin0);
    const geo=crowdGlb.scene.getObjectByName('adult_lod'+lod).geometry;
    const mesh=new T.InstancedMesh(geo,vat.material,i?LOD1_CAP:LOD0_CAP);
    addVatAttributes(mesh);mesh.count=0;mesh.frustumCulled=false;mesh.name='promenade:vat-lod'+lod;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);group.add(mesh);
    return {vat,mesh,lod};
  });
  const vat=vats[0].vat,walk=vat.clipIndex('walk'),idle=vat.clipIndex('idle'),talk=vat.clipIndex('talk');
  const walkMps=vat.clips[walk].speedMps??1.341,walkDuration=vat.clips[walk].durationS??1;
  const variants=meta.variants.map((v,i)=>({...v,i})).filter(v=>!v.child);
  const hairs=Object.keys(meta.palette.hair),outfits=Object.keys(meta.palette.outfits).filter(o=>!ADULT_SKIP.has(o)&&!o.startsWith("runner_"));
  const looks=new Map();
  function lookOf(w){
    let l=looks.get(w.id);if(l)return l;
    const seed=w.look??hash(w.id);
    let variant;
    if(w.jog)variant=variants.find(v=>v.id==='runner')??variants[0];
    else{const pool=variants.filter(v=>VAT_WEIGHTS[v.id]);const total=pool.reduce((n,v)=>n+VAT_WEIGHTS[v.id],0);
      let r=unit(seed,1)*total;variant=pool.find(v=>(r-=VAT_WEIGHTS[v.id])<=0)??pool[0];}
    const vo=(variant.outfits??[]).filter(o=>!ADULT_SKIP.has(o)&&!o.startsWith("runner_")),outfit=(vo.length?vo:outfits)[Math.floor(unit(seed,2)*(vo.length||outfits.length))];
    const vh=variant.hair??hairs,hair=vh[Math.floor(unit(seed,3)*vh.length)];
    const skin=Math.floor(unit(seed,4)*meta.palette.skinTones.length);
    const [h0,h1]=variant.heightScale??[.96,1.04];
    l={variant:variant.i,palette:vat.palette.rowOf(outfit,hair,skin),height:h0+(h1-h0)*unit(seed,5),phase:unit(seed,6)*4};
    if(w.jog)Object.assign(l,runnerVatLook(vat,w));
    looks.set(w.id,l);return l;
  }

  // ---- props
  const propMat=new T.MeshStandardMaterial({vertexColors:true,roughness:.82});
  const tents=state.tents;
  const stall=new T.InstancedMesh(marketStall(),propMat,Math.max(1,tents.length));stall.name='promenade:market';
  const o3=new T.Object3D();
  tents.forEach((t,i)=>{o3.position.set(t.x,surface(t.x,t.z,0),t.z);o3.rotation.set(0,-t.heading,0);o3.scale.setScalar(1);o3.updateMatrix();stall.setMatrixAt(i,o3.matrix);
    stall.setColorAt(i,new T.Color().setScalar(.9+.1*unit(i,7)));});
  stall.count=tents.length;stall.computeBoundingSphere();group.add(stall);

  const dogWalkers=state.people.filter(w=>w.dog);
  const strides=dogWalkers.map(w=>({phase:(w.id*.37)%1,x:NaN,z:NaN,weight:0}));
  const dogPose=new T.Mesh();
  dogPose.morphTargetInfluences=new Array(8).fill(0);
  let dogs=null;
  const dogRoot=dogGlb?.scene.getObjectByName('dog'),dogStride=dogRoot?.userData.strideM??.62;
  if(dogGlb&&dogWalkers.length){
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
    dogs=new T.InstancedMesh(geo,dogMaterial,dogWalkers.length);
    // Two or three coats from the file's root extra (sRGB hex list); one white tint when the extra is absent.
    const tints=String(dogRoot?.userData.coatTints??'ffffff').split(',').map(hex=>new T.Color('#'+hex));
    dogWalkers.forEach((w,i)=>dogs.setColorAt(i,tints[w.id%tints.length]));
    if(dogs.instanceColor)dogs.instanceColor.needsUpdate=true;
    dogs.name='promenade:dogs';dogs.frustumCulled=false;group.add(dogs);
  }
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

  // ---- per frame
  const glances=createGlances();
  let time=0,hornAt=-Infinity;
  const seen=new Set(),nearNow=new Set(),offset={x:0,z:0},frustum=new T.Frustum(),pv=new T.Matrix4(),sphere=new T.Sphere(new T.Vector3(),1.3);
  const stats={near:0,lod0:0,lod1:0,nearDraws:0,peopleDraws:0,propDraws:0,visible:0};
  let lastPeople=[],lastLookSweep=0;
  function render(car,dt,camera,otherPeople=[]){
    glances.begin();
    time+=dt;
    for(const v of vats)v.vat.uniforms.vatTime.value=time;
    const cx=camera?camera.position.x:car.x,cz=camera?camera.position.z:car.z;
    if(camera){camera.updateMatrixWorld();pv.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);frustum.setFromProjectionMatrix(pv);}
    const list=[];
    const people=state.people,pas=state.passenger;
    const consider=(w)=>{
      const dx=w.x-cx,dz=w.z-cz,d=Math.hypot(dx,dz);if(d>FAR_M)return;
      if(d<warmRange)warmBody(w);
      const y=(w.y??surface(w.x,w.z,w.base))+(w.dodge?.hop??0);
      let inView=true;
      if(camera){sphere.center.set(w.x,y+.9,w.z);inView=frustum.intersectsSphere(sphere);}
      else inView=(dx*Math.sin(car.heading)-dz*Math.cos(car.heading))>-8;
      if(!inView&&d>6)return;
      list.push({w,d,y});
    };
    for(const w of people)if(!w.onFare&&Math.abs(w.x-cx)<FAR_M&&Math.abs(w.z-cz)<FAR_M)consider(w);
    for(const w of otherPeople)if(w.visible!==false)consider(w);
    if(time-lastLookSweep>8){
      // The residents persist. Fares and streetcar riders arrive and leave.
      const transient=new Set(otherPeople.map(w=>w.id));
      if(pas)transient.add(pas.id);
      for(const id of looks.keys())if(id>=state.people.length&&!transient.has(id))looks.delete(id);
      lastLookSweep=time;
    }
    if(pas?.visible)consider(pas);
    list.sort((a,b)=>(a.w===pas?-1:b.w===pas?1:0)||a.d-b.d||a.w.id-b.w.id);
    lastPeople=list;
    humans.begin(dt,nearCap);runners.begin(dt,nearCap);shadows.begin();bags.begin();
    nearNow.clear();
    const lod0=vats[0].mesh,lod1=vats[1].mesh;let n0=0,n1=0;
    for(const item of list){
      const {w,d}=item;let {y}=item;
      leapDrawOffset(w.dodge,0,offset);
      const x=w.x+offset.x,z=w.z+offset.z;
      const speed=w.dodge?Math.hypot(w.dodge.vx,w.dodge.vz):w.groundSpeed??w.v??0;
      // A ground escape is ordinary locomotion. The player's authored dodge
      // sequence starts a run even at walking speed and holds it while braking.
      const pose=w.dodge?.phase==='dive'&&!w.dodge.leap?null:w.dodge;
      const wasNear=seen.has(w.id);
      if(nearNow.size<nearCap&&(d<nearM||wasNear&&d<nearKeep||w===pas&&d<nearKeep+10)){
        base=w.base??0;absoluteFloor=w.y;
        // A body drawn for the first time starts its cycle at its own phase, not in step with the rest.
        const step=wasNear?dt:dt+lookOf(w).phase*.3;
        item.activity=activityFor(w,state.tick,speed,lookOf(w));
        if(state.lively&&w===pas)item.activity=eagerHail(item.activity); // (lively fares: the fare's rider waves hard)
        const rigId=w.id;
        if(w.jog?runners.add(rigId,x,y,z,w.heading,runners.drawSpeed(w,speed),step,pose):humans.add(rigId,x,y,z,w.heading,speed,step,pose,item.activity)){
          nearNow.add(w.id);shadows.add(x,y,z,w.heading,.62,.5);
          if(!w.jog&&w!==pas){
            const root=humans.rootOf(rigId);
            if(root)glances.apply(root,glanceYaw(w,-root.rotation.y,car,time-hornAt,y),dt,wasNear);
          }
          if(w.tote)bags.add(w,humans.rootOf(rigId));
          if(w===pas)passengerHandoff.walker(w.id,humans.rootOf(rigId),dt);
          continue;
        }
      }
      const look=lookOf(w),mesh=d<LOD0_M&&n0<LOD0_CAP?lod0:n1<LOD1_CAP?lod1:null;
      if(!mesh)continue;
      const i=mesh===lod0?n0++:n1++;
      o3.position.set(x,y,z);o3.rotation.set(0,-w.heading,0);o3.scale.setScalar(look.height);o3.updateMatrix();mesh.setMatrixAt(i,o3.matrix);
      if(mesh===lod0)shadows.add(x,y,z,w.heading,.6,.48);
      const moving=speed>.2;
      const clip=moving?walk:w.chat?talk:idle;
      const startTime=moving?time-stepStride(look,w.jog&&speed>=1.85?speed*.6:speed,dt,walkMps,walkDuration):-look.phase;
      setVatInstance(mesh,i,{clip,startTime,rate:1,variant:look.variant,palette:look.palette,wet:0});
    }
    humans.end();runners.end();bags.end();
    seen.clear();for(const id of nearNow)seen.add(id);
    lod0.count=n0;lod1.count=n1;lod0.visible=n0>0;lod1.visible=n1>0;
    lod0.instanceMatrix.needsUpdate=lod1.instanceMatrix.needsUpdate=true;
    // Dogs: at the walker's right hand, the leash's loop in it; a trot that follows the walk.
    if(dogs){
      dogWalkers.forEach((w,i)=>{
        const h=w.heading,fx=Math.sin(h),fz=-Math.cos(h),rx=-fz,rz=fx,x=w.x+rx*.57+fx*.62,z=w.z+rz*.57+fz*.62;
        const dy=surface(x,z,w.base??0);if(Math.hypot(x-cx,z-cz)<LOD0_M)shadows.add(x,dy,z,h,.32,.72);
        o3.position.set(x,dy,z);o3.rotation.set(0,-h,0);o3.scale.setScalar(1);o3.updateMatrix();dogs.setMatrixAt(i,o3.matrix);
        const gait=strides[i], distance=Math.hypot(x-gait.x,z-gait.z);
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
        dogs.setMorphAt(i,dogPose);
      });
      dogs.instanceMatrix.needsUpdate=true;if(dogs.morphTexture)dogs.morphTexture.needsUpdate=true;
      dogs.visible=dogWalkers.some(w=>Math.hypot(w.x-cx,w.z-cz)<FAR_M);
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
    stall.visible=tents.some(t=>Math.hypot(t.x-cx,t.z-cz)<FAR_M+60);
    stats.near=humans.drawn+runners.drawn;stats.lod0=n0;stats.lod1=n1;stats.nearDraws=humans.drawCalls+runners.drawCalls;stats.visible=list.length;
    stats.peopleDraws=humans.drawCalls+runners.drawCalls+(n0>0)+(n1>0)+(shadows.mesh.visible?1:0);
    stats.runners=runners.drawn;stats.loadedRunners=runners.loaded;
    stats.propDraws=(stall.visible?1:0)+(dogs?.visible?1:0)+(pigeons?.visible?1:0);
    stats.loadedBodies=humans.loaded;
    stats.totes=bags.count;
  }
  function dispose(){
    humans.dispose();runners.dispose();shadows.dispose();bags.dispose();
    for(const v of vats){v.vat.dispose();v.mesh.dispose();}
    for(const m of [stall,dogs,pigeons])if(m){m.geometry.dispose();m.dispose();}
    propMat.dispose();dogs?.material.dispose();pigeons?.material.dispose();
    crowdGlb.scene.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose?.();}});
    group.removeFromParent();
  }
  function visiblePeople(){
    return {...stats,activitiesReady:humans.activitiesReady,closest:lastPeople.slice(0,24).map(({w,d,y,activity})=>({
      id:w.id,role:w.role??(w===state.passenger?'fare':w.dog?'dog walker':w.jog?'jogger':'walker'),
      activity:w.activity??w.phase??w.state??w.mode,x:w.x,y,z:w.z,heading:w.heading,speed:w.groundSpeed??w.v,
      distance:d,skinned:seen.has(w.id),gesture:activity?.activity,runnerOutfit:w.jog?runnerOf(w).id:undefined,
    }))};
  }
  return {group,render,stats,dispose,visiblePeople,horn(){if(time-hornAt>4.5)hornAt=time;}};
}
