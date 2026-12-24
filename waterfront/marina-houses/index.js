import * as T from 'three';
import { buildingRecordMap } from '../city/building-records.mjs';
import { outlineOf } from '../../src/sim/outlines.ts';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LOTS } from './lots.mjs';
import { planHouse } from './plan.mjs';
import { splitMarinaPair } from './parcels.mjs';
import { buildHouse } from './model.js';
import { addResidentialLighting, addScanStucco, residentialKit } from './window-light.js';
import { SURFACES, surfaceMaterials } from './surfaces.js';
import { finish } from './finishes.js';
import { BOULEVARD } from './boulevard-options.mjs';
import { createMarinaBoulevard } from '../marina-boulevard/index.js';
import { runSteps } from '../air-perf/steps.mjs';

// Hero houses: one complete textured GLB per lot (hero/<address>-marina.glb), built from the Marina kit parts.
// GLB frame: node "Street facade", origin at the frontage bottom-left on the wall plane at ground as seen from
// the street, X right along the wall, Y up, Z toward the street, metres. With the lot frame that is X = -u, Z = n.
// Keep each path a literal: Vite reads them statically. In Node each is only a string, so the spec still runs.
// Each house has a near file (inside HERO_NEAR metres, at most 12,000 triangles and 3 MB) and a far file
// (_lod1, 256 px maps, to the hero range). A heavier tier (hero/<address>-marina.hi.glb) is not loaded here.
const HERO_HOUSES = {
  601: [new URL('./hero/601-marina.glb', import.meta.url).href, new URL('./hero/601-marina_lod1.glb', import.meta.url).href],
  611: [new URL('./hero/611-marina.glb', import.meta.url).href, new URL('./hero/611-marina_lod1.glb', import.meta.url).href],
  619: [new URL('./hero/619-marina.glb', import.meta.url).href, new URL('./hero/619-marina_lod1.glb', import.meta.url).href],
};
const HERO_NEAR = 150;

export function* marinaHousesSteps(scene, world, {quality='high',onLot=null}={}) {
  const lookup=buildingRecordMap(world.tiles, ['201006.0035372', ...LOTS.flatMap(([id]) => [id, id+'-tower'])]);
  const shared=lookup.get('201006.0035372');
  if(shared)for(const record of splitMarinaPair(shared))lookup.set(record.id,record);
  const root=new T.Group();root.name='Marina Boulevard houses';scene.add(root);
  const materials={
    matte:new T.MeshStandardMaterial({vertexColors:true,roughness:.86,envMapIntensity:.38}),
    glass:new T.MeshStandardMaterial({vertexColors:true,roughness:.26,metalness:.13,envMapIntensity:.98,emissive:'#586b77',emissiveIntensity:.13}),
    metal:new T.MeshStandardMaterial({vertexColors:true,roughness:.47,metalness:.5}),
    ...surfaceMaterials(),
  };
  // Pass 3: the row's glass mirrors the open sky over the Green (a wider, smoother reflection lobe).
  if(BOULEVARD.fine)Object.assign(materials.glass,{roughness:.13,metalness:.5,envMapIntensity:1.2});
  const setWeather = addResidentialLighting(materials.glass);
  // Sky and lawn bounce on the north-facing plaster and trim (BOULEVARD.skyFill): one uniform for the row.
  const skyFill={value:BOULEVARD.fine?BOULEVARD.skyFill.clear:0};
  function addSkyFill(material){
    const before=material.onBeforeCompile,key=material.customProgramCacheKey();
    material.onBeforeCompile=(shader,renderer)=>{
      before?.call(material,shader,renderer);
      shader.uniforms.houseSkyFill=skyFill;
      shader.fragmentShader='uniform float houseSkyFill;\n'+shader.fragmentShader.replace('#include <lights_fragment_end>',
        '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse += diffuseColor.rgb * houseSkyFill;');
    };
    material.customProgramCacheKey=()=>key+':sky-fill';
  }
  // North-facing painted stucco and the clay trim share the same rough surface.
  // Use world metres so narrow and wide houses have the same grain size.
  materials.matte.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 housePoint;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nhousePoint=(modelMatrix*vec4(transformed,1.)).xyz;');
    shader.fragmentShader='varying vec3 housePoint;\n'+shader.fragmentShader.replace('#include <color_fragment>',
      `#include <color_fragment>
       vec3 cell = floor(housePoint * 36.0);
       float grain = fract(sin(dot(cell,vec3(37.2,71.8,53.7))) * 31871.43);
       float visibleGrain = 1.0-smoothstep(.01,.065,length(fwidth(housePoint)));
       diffuseColor.rgb *= 1.0+(grain-.5)*.11*visibleGrain;`);
  };
  // The scanned plaster grain goes over the procedural grain on every kit house (see window-light.js).
  addScanStucco(materials.matte);
  if(BOULEVARD.fine)for(const key of ['matte','trim'])if(materials[key])addSkyFill(materials[key]);
  const groups=new Map(),replacedIds=[],profiles={},lots=[];
  // Every building of the tiles round the row, by its first corner.
  const nearTiles=new Map(world.tiles.map(tile=>[tile.tileId,tile])),starts=new Map();
  const startsIn=id=>{
    if(!starts.has(id))starts.set(id,(nearTiles.get(id)?.buildings??[]).map(b=>({b,at:outlineOf(b)[0]})));
    return starts.get(id);
  };
  for (const [id,number,angle,style] of LOTS) {
    yield;
    const b=lookup.get(id);
    if (!b) continue;
    const lot=planHouse(b,angle,number,style);
    if (!Number.isFinite(lot.width)||lot.width<1.9||lot.height<3.7) continue;
    // A hero lot keeps its procedural house in a batch of its own: it is the far version and the fallback
    // until (or unless) the GLB loads.
    const heroUrl=HERO_HOUSES[number];
    const block=heroUrl?'hero-'+number:Math.floor(lot.x/96);
    if(!groups.has(block)){
      const group={x:0,z:0,count:0,shell:residentialKit(materials),detail:residentialKit(materials),fine:BOULEVARD.fine?residentialKit(materials):null,hero:heroUrl&&{urls:heroUrl,lot,model:null,far:null},footing:heroUrl&&residentialKit(materials)};
      // The fine tier (pass 3): model.js reaches it through the shell and detail kits.
      group.shell.fine=group.detail.fine=group.fine;
      groups.set(block,group);
    }
    const g=groups.get(block);g.x+=lot.x;g.z+=lot.z;g.count++;
    const tileX=Math.floor(lot.x/500),tileZ=Math.floor(lot.z/500);
    const neighbours=[];
    for(let ix=tileX-1;ix<=tileX+1;ix++)for(let iz=tileZ-1;iz<=tileZ+1;iz++){
      for(const {b:n,at} of startsIn('t'+ix+'_'+iz))
        if(Math.abs(at[0]-lot.x)<70 && Math.abs(at[1]-lot.z)<70)neighbours.push(n);
    }
    buildHouse(g.shell,g.detail,lot,neighbours);
    lots.push(lot);onLot?.(lot);
    // A hero GLB hides the shell and with it the shell's footing (model.js). The hero keeps its own footing,
    // so no slot opens under its walls where the sidewalk is below the lot's base (marina-blvd-2 check).
    if(g.footing)g.footing.matte.prism(lot.shell,lot.base-1.2,lot.base+.005,finish(lot).plinth,{top:false});
    if(id!=='marina-711')replacedIds.push(id);
    if(lookup.has(id+'-tower'))replacedIds.push(id+'-tower');
    profiles[style]=(profiles[style]||0)+1;
  }
  starts.clear();
  let triangles=0,draws=0,homes=0,fineTriangles=0;
  const batches=[];
  for(const [block,g] of groups) {
    const shell=new T.Group(),detail=new T.Group();
    shell.name='Marina house shells '+block;detail.name='Marina street walls '+block;
    triangles+=yield* g.shell.buildSteps(shell,shell.name,{shadows:quality!=='low'});
    // Kit.build casts shadows from matte, metal and glass only; the textured roofs and doors are shell too.
    for(const mesh of shell.children)if(mesh.name.split(':').pop() in SURFACES)mesh.castShadow=quality!=='low';
    triangles+=yield* g.detail.buildSteps(detail,detail.name,{shadows:false});
    draws+=shell.children.length+detail.children.length;homes+=g.count;
    shell.visible=false;detail.visible=false;root.add(shell,detail);
    let fine=null;
    if(g.fine){
      fine=new T.Group();fine.name='Marina fine detail '+block;
      const count=yield* g.fine.buildSteps(fine,fine.name,{shadows:false});
      triangles+=count;fineTriangles+=count;draws+=fine.children.length;
      fine.visible=false;root.add(fine);
    }
    let footing=null;
    if(g.footing){
      footing=new T.Group();footing.name='Marina hero footing '+block;
      triangles+=yield* g.footing.buildSteps(footing,footing.name,{shadows:false});draws+=footing.children.length;
      footing.visible=false;root.add(footing);
    }
    batches.push({x:g.x/g.count,z:g.z/g.count,shell,detail,fine,hero:g.hero||null,footing});
  }
  // Load the hero GLBs in the browser only (Node has no fetch for file URLs and no renderer).
  const heroMaterials=new Set(),heroTextures=new Map(),heroRange=quality==='low'?520:1400;
  let disposed=false,night=false,heroes=0;
  function lightHero(material){
    if(material.name==='light_room_lit')material.emissiveIntensity=night?2.6:0;
    else if(material.name==='light_lantern')material.emissiveIntensity=night?2.4:.3;
  }
  // The three houses use the same texture sets. Keep one GPU copy of each image: textures are matched by
  // their glTF name and size, and a duplicate is dropped before it is ever uploaded.
  function shareTextures(material){
    for(const key of ['map','normalMap','roughnessMap','metalnessMap','emissiveMap','aoMap']){
      const texture=material[key];
      if(!texture||!texture.name||key==='aoMap')continue;
      const id=texture.name+':'+(texture.image?.width||0)+':'+texture.colorSpace+':'+texture.channel;
      const kept=heroTextures.get(id);
      if(kept&&kept!==texture){texture.dispose();material[key]=kept;}
      else{heroTextures.set(id,texture);texture.anisotropy=8;}
    }
  }
  function placeHero(batch,gltf,slot){
    const {lot}=batch.hero;
    const model=gltf.scene;model.name='Marina hero house '+lot.address+(slot==='far'?' far':'');
    model.position.set(lot.x+lot.ux*lot.width/2,lot.base,lot.z+lot.uz*lot.width/2);
    model.rotation.y=Math.atan2(lot.uz,-lot.ux);
    model.traverse(mesh=>{
      if(!mesh.isMesh)return;
      const material=mesh.material,name=material.name;
      mesh.receiveShadow=true;
      // Recessed and flat surfaces cast no shadow that can be seen, so they stay out of the shadow pass.
      mesh.castShadow=quality!=='low'&&slot==='model'&&!/^(glass|decal|light|matte_(void|soil|apron|tile_deco|garage|wood_door))/.test(name);
      if(heroMaterials.has(material))return;
      heroMaterials.add(material);
      shareTextures(material);
      if(name==='glass_pane')material.envMapIntensity=1.5;
      lightHero(material);
    });
    model.visible=false;root.add(model);batch.hero[slot]=model;lastX=Infinity;
    if(slot==='model')heroes++;
  }
  function requestHero(batch,slot){
    const hero=batch.hero, flag=slot==='far'?'requestedFar':'requestedNear';
    if(hero[flag]||disposed||typeof document==='undefined')return;
    hero[flag]=true;
    const {urls,lot}=hero,loader=new GLTFLoader();
    const fail=error=>console.warn('Marina hero house '+lot.address+' did not load; the procedural house stays.',error);
    loader.load(urls[slot==='far'?1:0],gltf=>{if(!disposed)placeHero(batch,gltf,slot);},undefined,fail);
  }
  yield;
  // Marina Boulevard itself (pass 3): front gardens, the median, lane paint and the kites over the Green live
  // in ../marina-boulevard and ride on this module's update, weather and dispose calls (no hook of their own).
  const boulevard=BOULEVARD.fine&&typeof document!=='undefined'?createMarinaBoulevard(scene,world,{lots,quality}):null;
  let lastX=Infinity,lastZ=Infinity,visibleDetails=0,visibleFine=0;
  function update(viewer){
    boulevard?.update(viewer);
    if(Math.hypot(viewer.x-lastX,viewer.z-lastZ)<7)return;
    lastX=viewer.x;lastZ=viewer.z;visibleDetails=0;visibleFine=0;
    for(const b of batches){
      const d=Math.hypot(b.x-lastX,b.z-lastZ);
      // Fetch each tier on approach, before its existing display distance.
      if(b.hero){
        if(d<HERO_NEAR+200)requestHero(b,'model');
        if(d<heroRange+240)requestHero(b,'far');
      }
      b.shell.visible=d<3200;
      b.detail.visible=d<(quality==='low'?325:465);
      if(b.fine){b.fine.visible=quality!=='low'&&d<BOULEVARD.fineRange&&!b.hero;if(b.fine.visible)visibleFine++;}
      if(b.hero?.model||b.hero?.far){
        // A GLB replaces both procedural batches: the full house inside HERO_NEAR, the light one to the hero
        // range. Until a file has loaded the other one stands in. Beyond the range only the plain shell shows.
        const {model,far}=b.hero,inRange=d<heroRange,close=d<HERO_NEAR;
        const shown=inRange?(close?(model||far):(far||model)):null;
        if(model)model.visible=shown===model;
        if(far)far.visible=shown===far;
        b.detail.visible=false;b.shell.visible=b.shell.visible&&!shown;
        if(b.footing)b.footing.visible=Boolean(shown);
        if(shown)visibleDetails++;
      }else if(b.detail.visible)visibleDetails++;
    }
  }
  function dispose(){
    disposed=true;boulevard?.dispose();
    root.traverse(m=>m.geometry?.dispose());root.removeFromParent();
    for(const material of Object.values(materials))material.dispose();
    for(const material of heroMaterials){
      for(const value of Object.values(material))if(value?.isTexture)value.dispose();
      material.dispose();
    }
  }
  function setHouseWeather(id){
    setWeather(id,BOULEVARD.fine?BOULEVARD.roomGlow[id]:undefined);night=id==='night'||id==='blue-hour';
    skyFill.value=BOULEVARD.fine?(BOULEVARD.skyFill[id]??BOULEVARD.skyFill.clear):0;
    // By day the panes mirror the bright sky over the Green; at night the rooms' own glow must lead.
    if(BOULEVARD.fine)materials.glass.emissiveIntensity=BOULEVARD.skyGlass[id]??BOULEVARD.skyGlass.clear;
    boulevard?.setWeather(id);
    for(const material of heroMaterials)lightHero(material);
  }
  return {replacedIds,update,dispose,setWeather:setHouseWeather,info:()=>({homes,profiles,triangles,fineTriangles,draws,visibleDetails,visibleFine,blocks:batches.length,heroes,boulevard:boulevard?.info()??null})};
}
/** createMarinaHouses, all its steps at once. */
export function createMarinaHouses(...args) { return runSteps(marinaHousesSteps(...args)); }
