// The streetcar's passenger cabin in three.js: furnishings (furnish.js, one instanced draw for
// every car) and the riders inside (aboard.mjs), drawn as the promenade's own near-tier
// Rocketbox people (public/models/crowd, Microsoft Rocketbox, MIT; assets/imports/rocketbox-crowd)
// so a rider keeps the body and clothes it wore on the platform: RIDER_FILES[characterFor(id, RIDER_FILES.length)].
//
// Each character is fetched once (the same URL the promenade fetches, so the browser cache
// serves it), compacted exactly as the promenade compacts it, posed twice in pose.mjs (seated
// on layout.mjs SEAT, and its own standing idle) and baked into two static meshes. Its colour
// atlas is reduced to at most 256 px; the normal map and the skeleton are dropped. A character
// is one InstancedMesh per pose, drawn only while someone wears it inside a car in range.
// No new asset, no new download; nothing is generated offline.
import * as T from 'three';
import {createGltfLoader} from '../../../src/render/gltf-loader.ts';
import {RIDER_FILES} from '../../occupants/roster.mjs';
import {characterFor} from '../../../src/render/crowd-humans.ts';
import {compactCrowdAvatar,onlyRead} from '../../../src/render/crowd-avatar-compact.ts';
import {HAIR_ALPHA_CUT} from '../../../src/render/player-body.ts';
import {buildCabin} from './furnish.js';
import {createAboard} from './aboard.mjs';
import {seatSteps,standRocketbox,bakeSkinned,measure} from './pose.mjs';

export {RIDER_FILES};
export const kindOf=id=>characterFor(id,RIDER_FILES.length);
/** The interior (furnishings and riders) is drawn for cars this close to the camera. */
export const CABIN_M=70,CABIN_LOW_M=40;
/** Bodies per character and pose. */
const CAP=12;
export const ATLAS_MAX=256;
const idle=()=>new Promise(r=>setTimeout(r,0));

/** Box-filter an RGBA DataTexture down to at most `max` px on its longer side. */
export function shrinkAtlas(texture,max=ATLAS_MAX){
  const img=texture.image,w=img.width,h=img.height,f=Math.max(1,Math.ceil(Math.max(w,h)/max));
  const W=Math.max(1,Math.floor(w/f)),H=Math.max(1,Math.floor(h/f)),src=img.data,out=new Uint8Array(W*H*4);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const acc=[0,0,0,0];
    for(let j=0;j<f;j++)for(let i=0;i<f;i++){const o=((y*f+j)*w+(x*f+i))*4;for(let c=0;c<4;c++)acc[c]+=src[o+c];}
    const o=(y*W+x)*4;for(let c=0;c<4;c++)out[o+c]=acc[c]/(f*f);
  }
  const t=new T.DataTexture(out,W,H,T.RGBAFormat,T.UnsignedByteType);
  t.colorSpace=texture.colorSpace;t.flipY=texture.flipY;t.wrapS=t.wrapT=T.ClampToEdgeWrapping;
  t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;t.generateMipmaps=true;t.needsUpdate=true;
  t.name='streetcar-cabin:atlas';
  return t;
}

/**
 * createCabin(group, {cars, high, assetRoot, bytes}): adds the furnishings to `group`.
 * draw(matrices): matrices[i] is car i's Matrix4 (the furnishings of every car).
 * passengers(people, cars, poses, dt, matrices, near): place the riders (see aboard.mjs).
 */
export function createCabin(group,{cars,high=true,assetRoot='/',bytes=null,renderer=null}={}){
  const load=bytes??(async p=>{const r=await fetch(assetRoot+p);if(!r.ok)throw Error(p+' '+r.status);return new Uint8Array(await r.arrayBuffer());});
  const cabinMesh=buildCabin();
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.78,metalness:.04,emissive:new T.Color('#fff1d6'),emissiveIntensity:0});
  const furnish=new T.InstancedMesh(cabinMesh.geometry(),material,cars);
  furnish.name='streetcar-cabin';furnish.frustumCulled=false;furnish.receiveShadow=high;furnish.castShadow=false;
  furnish.instanceMatrix.setUsage(T.DynamicDrawUsage);furnish.count=0;group.add(furnish);

  const aboard=createAboard();
  // Characters: null (not asked for), a promise (loading) or {seated, standing, material, bytes}.
  const kinds=RIDER_FILES.map(()=>null);
  let queue=Promise.resolve(),disposed=false,loadMs=0,textureBytes=0,failed=0;
  function ensure(k){
    if(kinds[k])return;
    kinds[k]='loading';
    // One character at a time, so a burst of riders never stacks several parses into one frame.
    queue=queue.then(async()=>{
      if(disposed)return;
      const t0=performance.now();
      // The longest synchronous step (main thread), for info(): the worst hitch a first load adds.
      let longest=0;
      const step=f=>{const t=performance.now(),r=f();longest=Math.max(longest,performance.now()-t);return r;};
      try{
        const data=await load(RIDER_FILES[k]);
        await idle();
        const gltf=await createGltfLoader().register(onlyRead).parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'');
        await idle();
        const root=gltf.scene,skinned=await compactCrowdAvatar(root,{alphaTest:HAIR_ALPHA_CUT});
        const clip=gltf.animations.find(a=>a.name==='idle');
        if(clip){const mixer=new T.AnimationMixer(root);mixer.clipAction(clip).play();mixer.update(0);mixer.stopAllAction();mixer.uncacheRoot(root);}
        // Each stage yields to the frame loop, so a first load is several short tasks, not one hitch.
        await idle();
        const standMeasures=step(()=>standRocketbox(root));
        const standingGeo=step(()=>bakeSkinned(skinned));
        await idle();
        // (the pose solver reads every vertex some twenty times: one reading a task)
        const seating=seatSteps(root);
        let seat;
        while(!(seat=step(()=>seating.next())).done)await idle();
        const {measures}=seat.value;
        await idle();
        const seatedGeo=step(()=>bakeSkinned(skinned));
        await idle();
        const src=skinned.material;
        const map=src.map?step(()=>shrinkAtlas(src.map)):null;
        const mat=new T.MeshStandardMaterial({name:'streetcar-cabin:rider',map,roughness:.82,metalness:0,alphaTest:HAIR_ALPHA_CUT,
          color:src.color?.clone()??new T.Color(1,1,1)});
        if(renderer&&map)renderer.initTexture(map);
        for(const t of [src.map,src.normalMap,src.roughnessMap])t?.dispose();
        src.dispose();skinned.geometry.dispose();skinned.skeleton.dispose();
        const make=(geo,name)=>{const m=new T.InstancedMesh(geo,mat,CAP);m.name=name;m.frustumCulled=false;m.count=0;m.visible=false;
          m.castShadow=false;m.receiveShadow=high;m.instanceMatrix.setUsage(T.DynamicDrawUsage);group.add(m);return m;};
        if(disposed){standingGeo.dispose();seatedGeo.dispose();map?.dispose();mat.dispose();return;}
        kinds[k]={seated:make(seatedGeo,'streetcar-cabin:seated:'+k),standing:make(standingGeo,'streetcar-cabin:standing:'+k),material:mat,
          file:RIDER_FILES[k],measures:{seated:measures,standing:standMeasures},
          triangles:{seated:(seatedGeo.index?seatedGeo.index.count:seatedGeo.attributes.position.count)/3,standing:(standingGeo.index?standingGeo.index.count:standingGeo.attributes.position.count)/3},
          ms:performance.now()-t0,longestStepMs:+longest.toFixed(1)};
        textureBytes+=map?map.image.width*map.image.height*4*4/3:0;
        loadMs+=performance.now()-t0;
      }catch(error){failed++;console.warn('Streetcar rider unavailable',RIDER_FILES[k],error);kinds[k]='failed';}
    });
  }

  const local=new T.Matrix4(),world=new T.Matrix4(),q=new T.Quaternion(),pos=new T.Vector3(),one=new T.Vector3(1,1,1),up=new T.Vector3(0,1,0);
  let last=[],culled=0,counts={seated:0,standing:0,drawn:0};
  // The furnishings (about 5k triangles a car, one draw for all) are drawn whenever the cars are:
  // without them a far car's windows would show straight through an empty shell, and the
  // interior would pop in at the range edge. Only the riders are range-culled.
  function draw(matrices){
    let n=0;
    matrices.forEach(m=>furnish.setMatrixAt(n++,m));
    furnish.count=n;furnish.visible=n>0;furnish.instanceMatrix.needsUpdate=true;
  }
  /**
   * people: publishRiders() output. cars: streetcar state.cars. poses: carPose() per car.
   * matrices/near: as draw(). Riders in cars out of range are tracked but not drawn.
   */
  function passengers(people,cars,poses,dt,matrices,near){
    const bodies=aboard.update(people,cars,poses,dt);
    const fill=kinds.map(k=>k&&typeof k==='object'?{seated:0,standing:0}:null);
    culled=0;counts={seated:0,standing:0,drawn:0};
    for(const b of bodies){
      const k=kindOf(b.id);
      // The doorway (car null) belongs to the nearest car: draw it when any car is in range.
      const inRange=b.car===null?near.some(Boolean):near[b.car];
      if(!inRange){culled++;continue;}
      ensure(k);
      const kind=kinds[k];
      if(!fill[k])continue;
      const mesh=kind[b.pose],slot=fill[k][b.pose];
      if(slot>=CAP)continue;
      q.setFromAxisAngle(up,b.yaw);pos.set(b.x,b.y,b.z);local.compose(pos,q,one);
      if(b.car===null)mesh.setMatrixAt(slot,local);
      else mesh.setMatrixAt(slot,world.multiplyMatrices(matrices[b.car],local));
      fill[k][b.pose]++;counts[b.pose]++;counts.drawn++;
    }
    kinds.forEach((kind,k)=>{
      if(!kind||typeof kind!=='object')return;
      for(const p of ['seated','standing']){const m=kind[p],c=fill[k]?.[p]??0;m.count=c;m.visible=c>0;m.instanceMatrix.needsUpdate=true;}
    });
    last=bodies;
  }
  function hide(){
    furnish.visible=false;furnish.count=0;
    for(const kind of kinds)if(kind&&typeof kind==='object')for(const p of ['seated','standing']){kind[p].visible=false;kind[p].count=0;}
  }
  function info(){
    const loaded=kinds.filter(k=>k&&typeof k==='object');
    let draws=furnish.visible?1:0,triangles=furnish.visible?furnish.count*cabinMesh.triangles:0;
    for(const kind of loaded)for(const p of ['seated','standing'])if(kind[p].visible){draws++;triangles+=kind[p].count*kind.triangles[p];}
    return {...aboard.stats,...counts,draws,triangles,culled,furnishTriangles:cabinMesh.triangles,
      loaded:loaded.map(k=>k.file),loading:kinds.filter(k=>k==='loading').length,failed,loadMs:+loadMs.toFixed(1),textureBytes:Math.round(textureBytes),
      geometryBytes:loaded.reduce((s,k)=>s+['seated','standing'].reduce((t,p)=>t+Object.values(k[p].geometry.attributes).reduce((u,a)=>u+a.array.byteLength,0)+(k[p].geometry.index?.array.byteLength??0),0),0),
      measures:Object.fromEntries(loaded.map(k=>[k.file,k.measures])),
      longestStepMs:loaded.reduce((m,k)=>Math.max(m,k.longestStepMs),0),
      bodies:last.map(b=>({id:b.id,pose:b.pose,car:b.car,kind:kindOf(b.id),seat:b.seat??null,x:+b.x.toFixed(3),y:+b.y.toFixed(3),z:+b.z.toFixed(3)}))};
  }
  function setNight(on){material.emissiveIntensity=on?.10:0;}
  function reset(){aboard.reset();hide();}
  function dispose(){
    disposed=true;
    furnish.geometry.dispose();material.dispose();
    for(const kind of kinds)if(kind&&typeof kind==='object'){kind.seated.geometry.dispose();kind.standing.geometry.dispose();kind.material.map?.dispose();kind.material.dispose();}
  }
  return {furnish,draw,passengers,hide,info,setNight,reset,dispose,aboard,kinds,measure};
}
