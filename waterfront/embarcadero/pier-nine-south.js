import * as T from 'three';
import {agricultureKit} from './agriculture-materials.js';
import {pierNineSouth as site} from './pier-nine-south-site.mjs';
import { dropGeometry } from '../../src/render/drop-geometry.ts';

const cream=0xf0ebe2, trim=0xf7f2e7, shadow=0xb9b4aa;
const sash=0x4c5047, iron=0x383a34;
const maps={
  stone:[new URL('../marina-houses/textures/cast-stone_albedo.webp',import.meta.url),new URL('../marina-houses/textures/cast-stone_normal.webp',import.meta.url)],
  paving:[new URL('../deck-surfaces/marine-concrete_albedo.webp',import.meta.url),new URL('../deck-surfaces/marine-concrete_normal.webp',import.meta.url)],
  cloth:[new URL('../marina-houses/textures/canvas-plain_albedo.webp',import.meta.url),new URL('../marina-houses/textures/canvas-plain_normal.webp',import.meta.url)],
  wood:[new URL('../marina-houses/textures/trim-painted-wood_albedo.webp',import.meta.url),new URL('../marina-houses/textures/trim-painted-wood_normal.webp',import.meta.url)],
};

export function addPierNineMasonry(kit,profile=site) {
  const {panel,box}=kit, {door,windows,head,sill,length,grade}=profile;
  const roof=profile.corniceY??profile.roof, rustBase=grade+(profile.rustBase??1.38);
  const entrances=[door,...windows].sort(([a],[b])=>a-b);
  let start=0;
  for(const [l,r] of entrances){
    panel('stone',cream,start,l,-.06,head,0);
    start=r;
  }
  panel('stone',cream,start,length,-.06,head,0);
  panel('stone',cream,0,length,head,roof+.35,0);
  panel('stone',0xbfb29c,door[0],door[1],-.06,grade-.005,0);
  for(const [a,b] of windows) {
    panel('stone',cream,a,b,-.06,sill,0);
  }
  // The quoin panels terminate above the level plinth. The masonry between
  // the two large sashes is smooth in both registered views.
  for(const [l,r] of profile.pilasters) {
    box('stone',0xece6dc,l,r,-.08,rustBase,-.073,.02);
    box('stone',shadow,l,r,rustBase,roof-.95,-.037,.02);
    for(let low=rustBase;low<roof-.96;low+=.59){
      const high=Math.min(low+.565,roof-.95);
      box('stone',trim,l,r,low,high,-.073,-.032);
    }
  }
  // Profile runs the complete width and wraps back to the top of the native
  // shed roof. Its end sections are solid and independently visible on approach.
  box('stone',trim,0,length,roof-1.04,roof-.96,-.095,.018);
  box('stone',0xcbbfa9,0,length,roof-.30,roof-.22,-.142,.04);
  box('stone',shadow,0,length,roof-.23,roof-.18,-.24,.04);
  box('stone',trim,0,length,roof-.18,roof+.32,-.255,.18);
  box('stone',0xe5dbc8,0,length,roof+.32,roof+.38,-.185,.25);
  box('stone',0xc0b8a6,0,length,roof,roof+.32,.175,.25);
  if(roof>profile.roof)box('stone',cream,0,length,profile.roof-.03,roof,.025,.18);
}

export function addPierNineRecess(kit,l,r,s,h,depth) {
  const {box}=kit;
  // Solid returns extend to the lining. No cross-section opens on an oblique ray.
  box('stone',0xc4b6a0,l-.041,l,s-.035,h+.04,-.01,depth);
  box('stone',0xd5c9b1,r,r+.041,s-.035,h+.04,-.01,depth);
  box('stone',0xaaa192,l,r,h,h+.07,-.015,depth);
  box('stone',0xe5dac0,l-.04,r+.04,s-.085,s,-.044,depth);
}

export function addPierNineSash(kit,[a,b],index,profile=site) {
  const {box,panel}=kit;
  const s=profile.sill,h=profile.head,d=profile.windowDepth,w=b-a,room=1.42;
  addPierNineRecess(kit,a,b,s,h,d+.13);
  const bands=[s,s+(h-s)*.46,s+(h-s)*.68,s+(h-s)*.81,h];
  // The lower two ranks are pale/frosted, above a pronounced dark middle band.
  // Narrow upper lights remain divided, including the narrow warm transom.
  for(const [row,[y0,y1]] of bands.slice(1).map((v,i)=>[i,[bands[i],v]])) {
    panel('glass',(profile.sashColors??[0xc1d4c5,0x6b7f75,0xc9cdc1,0xc6c8b8])[row],a+.033,b-.033,y0+.012,y1-.012,d);
    if(row===0)box(index===0?'frost':'room',profile.lowerBacking??(index?0x8e9a81:0xa3ae99),a+.02,b-.02,y0,y1,d+.25,d+.272);
  }
  for(const u of [a+.032,a+w*.25,a+w*.5,a+w*.75,b-.032]) {
    const half=u===a+w*.5?.029:.018;
    box('metal',sash,u-half,u+half,s,h,d-.059,d+.024);
  }
  for(const y of [s+.035,(s+bands[1])*.5,...bands.slice(1,-1),h-.035]){
    const half=bands.includes(y)?.040:.023;
    box('metal',iron,a,b,y-half,y+half,d-.069,d+.026);
  }
  box('metal',0x798071,a,b,bands[2]-.062,bands[2]-.045,d-.077,d-.018);
  // The interior is an enclosure with a shallow reveal, a rear jamb and
  // off-axis light. The source does not resolve furnishings.
  box('room',0x373c35,a-.036,a+.006,s,h,d+.09,room+.06);
  box('room',0x4c5045,b-.006,b+.036,s,h,d+.09,room+.06);
  box('room',0x47493f,a,b,h-.008,h+.035,d+.09,room+.06);
  box('room',0x6d7161,a,b,s-.035,s+.008,d+.09,room+.06);
  panel(index===0?'light':'room',index===0?0x8c8979:0x434943,a-.01,b+.01,s-.01,h+.01,room);
  // A reveal at the back of the occupied bay shades one side of the
  // lining. Its silhouette shifts against the rear wall as the player moves.
  box('room',0x42453d,a+w*.66,a+w*.68,s+.3,h-.1,room-.29,room);
  if(index===0)box('room',0x555950,a+w*.13,a+w*.16,s+.38,h,room-.54,room);
}

function entryBay(kit) {
  const {box,panel,face}=kit;
  const [a,b]=site.door, mid=(a+b)/2,d=site.doorDepth,s=site.grade,h=site.head,doorTop=s+2.38;
  addPierNineRecess(kit,a,b,s,h,d+.11);
  box('wood',0x412a24,a,b,s,doorTop,d,d+.075);
  for(const [l,r] of [[a+.038,mid-.013],[mid+.013,b-.038]]) {
    box('wood',0x8a3e31,l,r,s+.023,doorTop-.019,d-.036,d);
    for(const [y0,y1] of [[s+.18,s+.80],[s+1.02,doorTop-.15]]) {
      box('wood',0x723226,l+.078,r-.078,y0,y1,d-.043,d-.031);
      box('wood',0xa24e3d,l+.089,r-.089,y0+.028,y0+.05,d-.046,d-.037);
    }
  }
  box('metal',0xbaa068,mid-.115,mid-.081,s+.94,s+1.12,d-.074,d-.018);
  box('metal',iron,a,b,doorTop-.02,doorTop+.085,d-.055,d+.11);
  const paneDepth=site.windowDepth;
  panel('glass',0x87988a,a,b,doorTop+.05,h,paneDepth);
  // The high vestibule transom is visible above the opaque canvas hood.
  // Its pool of indirect light ends behind the closed leaves and header.
  const lining=paneDepth+.54;
  panel('vestibule',0x69706b,a-.012,b+.012,doorTop,h+.01,lining);
  box('room',0x454b44,a-.012,a+.012,doorTop,h,paneDepth,lining+.012);
  box('room',0x58605a,b-.012,b+.012,doorTop,h,paneDepth,lining+.012);
  box('room',0x41463f,a,b,h-.009,h+.025,paneDepth,lining+.012);
  box('room',0x413c34,a,b,doorTop-.019,doorTop+.017,paneDepth,lining+.012);
  for(const u of [a+.036,a+(b-a)/3,a+(b-a)*2/3,b-.036])
    box('metal',sash,u-.024,u+.024,doorTop+.04,h,paneDepth-.049,paneDepth+.021);
  for(const y of [h-.035,h-.55,h-1.12,doorTop+.035])
    box('metal',iron,a,b,y-.038,y+.038,paneDepth-.051,paneDepth+.014);
  // Black three-sided entrance hood, thin steel lower rim and original
  // geometric fascia marks. Do not reproduce the tenant's lettered name.
  const l=a-.25,r=b+.25,back=-.028,front=-.83;
  const brow=s+2.86, ridge=s+3.52;
  const profile=[[back,ridge],[front,brow],[front,brow-.35],[back,brow-.35]];
  for(let i=0;i<profile.length;i++){
    const [z0,y0]=profile[i],[z1,y1]=profile[(i+1)%profile.length];
    face('cloth',i===0?0x2c2a28:0x222222,[[l,y0,z0],[r,y0,z0],[r,y1,z1],[l,y1,z1]]);
  }
  for(const u of [l,r])face('cloth',0x272728,profile.map(([z,y])=>[u,y,z]));
  box('metal',0x494b46,l,r,brow-.37,brow-.342,front-.009,back);
  const gold=0xd7cfb5;
  for(const offset of [-.28,.28]) {
    box('metal',gold,mid+offset-.14,mid+offset+.14,brow-.16,brow-.136,front-.018,front-.006);
  }
  const z=front-.019;
  face('metal',gold,[[mid-.067,brow-.151,z],[mid,brow-.071,z],[mid+.067,brow-.151,z],[mid,brow-.231,z]]);
}

export const pierNineStoneMaps=maps.stone;
export function applyPierNineStoneCoating(material) {
  // The shared rough stone scan is naturally yellow-brown. This facade uses
  // a pale mineral coating; retain the scan's local relief and its tonal grain.
  material.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 vMasonry;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvMasonry=position.xy;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec2 vMasonry;');
    const channel=T.ShaderChunk.map_fragment.replace('diffuseColor *= sampledDiffuseColor;',`
      float stoneLuma=dot(sampledDiffuseColor.rgb,vec3(.24,.63,.13));
      vec3 ivory=mix(vec3(stoneLuma),sampledDiffuseColor.rgb,.14);
      diffuseColor.rgb*=mix(vec3(.85),1.23*ivory,.55);
      float baseShade=1.-smoothstep(3.44,3.84+.09*sin(vMasonry.x*2.1),vMasonry.y);
      diffuseColor.rgb*=1.-.14*baseShade;
      diffuseColor.a*=sampledDiffuseColor.a;
    `);
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',channel);
  };
  material.customProgramCacheKey=()=>'pier-nine-mineral-finish';
}

export function finishPierNineWing(group,builders,profile=site) {
  const textures=[];
  const mat=(name,attrs={})=>new T.MeshStandardMaterial({name,vertexColors:true,roughness:.86,side:T.DoubleSide,...attrs});
  const materials={
    stone:mat('Pier Nine cast stone'),paving:mat('Pier Nine sidewalk concrete'),wood:mat('Pier Nine oxblood painted leaves'),cloth:mat('Pier Nine charcoal canvas'),
    metal:mat('Pier Nine steel sash',{metalness:.26,roughness:.48}),room:mat('Pier Nine shadowed room'),
    glass:new T.MeshPhysicalMaterial({name:'Pier Nine green-gray industrial glass',vertexColors:true,color:0xe3e8d8,roughness:.09,metalness:.19,clearcoat:.46,
      transparent:true,opacity:.37,depthWrite:false,side:T.DoubleSide,forceSinglePass:true}),
    daylight:mat('Pier Nine pale daylight transom'),
    light:mat('Pier Nine interior jamb light',{emissive:0xffc68c,emissiveIntensity:0}),
    vestibule:mat('Pier Nine shaded vestibule lining',{emissive:0xf5d5a8,emissiveIntensity:0}),
    frost:mat('Pier Nine diffused lower sash',{emissive:0xefc698,emissiveIntensity:0}),
  };
  // A single interior practical, screened by the side jamb, lights the back
  // wall and scatters through the lower privacy glazing to different degrees.
  function patchRoomLight(material,x,y,width,height) {
    material.onBeforeCompile=shader=>{
      // (place and size are numbers beside the text: the three materials share one graphics program)
      shader.uniforms.uNineLight={value:new T.Vector4(x,y,width,height)};
      shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 vPierBay;')
        .replace('#include <begin_vertex>','#include <begin_vertex>\nvPierBay=position.xy;');
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec2 vPierBay; uniform vec4 uNineLight;')
        .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
          vec2 delta=(vPierBay-uNineLight.xy)*uNineLight.zw;
          float pool=exp(-dot(delta,delta));
          float trimShade=1.-.57*smoothstep(.38,.67,vPierBay.x-uNineLight.x);
          totalEmissiveRadiance*=(.09+1.55*pool)*trimShade;
        `);
    };
    material.customProgramCacheKey=()=>'pier-nine-room';
  }
  const lightX=profile.windows[0][0]+.58,lightY=profile.sill+2.26;
  patchRoomLight(materials.light,lightX,lightY,1.19,.68);
  patchRoomLight(materials.frost,lightX,lightY,1.02,.75);
  patchRoomLight(materials.vestibule,profile.door[0]+.65,profile.head-.69,1.13,.82);
  applyPierNineStoneCoating(materials.stone);
  if(builders.has('paving')){
    materials.paving.onBeforeCompile=shader=>{
      shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 vApron;')
        .replace('#include <begin_vertex>','#include <begin_vertex>\nvApron=position.xz;');
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec2 vApron;')
        .replace('#include <map_fragment>',`#include <map_fragment>
          vec2 grid=abs(fract(vApron/vec2(2.56,2.60)+.5)-.5)*vec2(2.56,2.60);
          float dist=min(grid.x,grid.y);
          float edge=max(.002,fwidth(dist));
          diffuseColor.rgb*=mix(.69,1.,smoothstep(.005-edge,.012+edge,dist));`);
    };
    materials.paving.customProgramCacheKey=()=>'pier-nine-scored-paving';
  }
  if(typeof document!=='undefined'&&document.createElementNS){
    const loader=new T.TextureLoader();
    for(const [name,urls] of Object.entries(maps)){
      if(!builders.has(name))continue;
      const [map,normal]=urls.map(url=>loader.load(url.href));
      for(const tex of [map,normal]){tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.anisotropy=8;textures.push(tex);}
      map.colorSpace=T.SRGBColorSpace;
      Object.assign(materials[name],{map,normalMap:normal});
      materials[name].normalScale.setScalar(name==='stone'?.38:.24);
    }
  }
  for(const [name,builder] of builders) {
    const geometry=builder.geometry();
    if(name in maps){
      const {position,normal}=geometry.attributes,uv=[];
      const scale=name==='stone'?1.18:name==='wood'?1.7:1.55;
      for(let i=0;i<position.count;i++){
        const x=position.getX(i),y=position.getY(i),z=position.getZ(i),nx=normal.getX(i),nz=normal.getZ(i),len=Math.hypot(nx,nz);
        // The forecourt follows the changing sidewalk grade. Its horizontal
        // surface retains plan coordinates even on a pronounced cross-slope.
        const horizontal=name==='paving'?Math.abs(normal.getY(i))>.55:len<=.02;
        uv.push((horizontal?x:(x*nz-z*nx)/len)*scale,(horizontal?z:y)*scale);
      }
      geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    }
    geometry.computeBoundingSphere();
    const mesh=new T.Mesh(geometry,materials[name]);mesh.name=materials[name].name;
    mesh.castShadow=name!=='glass';mesh.receiveShadow=true;group.add(mesh);
  }
  group.userData.setNight=value=>{
    const n=T.MathUtils.clamp(value,0,1);
    materials.light.emissiveIntensity=2.05*n;
    materials.frost.emissiveIntensity=1.43*n;
    materials.vestibule.emissiveIntensity=1.73*n;
    materials.glass.opacity=.37-.15*n;
  };
  group.userData.dispose=()=>{
    for(const mesh of group.children)dropGeometry(mesh.geometry);
    for(const tex of textures)tex.dispose();
    for(const material of Object.values(materials))material.dispose();
  };
  return group;
}

export function createPierNineSouth() {
  const kit=agricultureKit();
  addPierNineMasonry(kit);entryBay(kit);site.windows.forEach((span,i)=>addPierNineSash(kit,span,i));
  const group=new T.Group();
  group.name='Pier Nine south office wing';
  group.position.set(site.north[0],0,site.north[1]);
  group.rotation.y=-Math.atan2(site.axis[1],site.axis[0]);
  group.scale.z=-1;
  return finishPierNineWing(group,kit.builders);
}
