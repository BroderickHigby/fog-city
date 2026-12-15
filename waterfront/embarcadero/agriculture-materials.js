import * as THREE from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { Builder, rgb } from '../marina-landmarks/geometry.js';
import { masonryTextures } from '../ballpark/materials.js';
import { AGRICULTURE } from './agriculture-site.mjs';

// Collect all surfaces of a finish into one draw, including the rooms behind the glass.
export function agricultureKit() {
  const builders = new Map();
  function face(finish, color, vertices) {
    if (!builders.has(finish)) builders.set(finish, new Builder());
    const builder = builders.get(finish), tint = rgb(color);
    for (let i=1; i<vertices.length-1; i++) builder.tri(vertices[0], vertices[i], vertices[i+1], tint);
  }
  function panel(mat, col, a, b, low, high, d) {
    if (a < b && low < high) face(mat, col, [[a,low,d],[a,high,d],[b,high,d],[b,low,d]]);
  }
  function box(mat, col, a, b, low, high, d0, d1) {
    if (a >= b || low >= high) return;
    const near = Math.min(d0,d1), far = Math.max(d0,d1);
    panel(mat,col,a,b,low,high,near);
    face(mat,col,[[a,low,far],[b,low,far],[b,high,far],[a,high,far]]);
    face(mat,col,[[a,low,near],[a,low,far],[a,high,far],[a,high,near]]);
    face(mat,col,[[b,low,far],[b,low,near],[b,high,near],[b,high,far]]);
    face(mat,col,[[a,high,near],[a,high,far],[b,high,far],[b,high,near]]);
    face(mat,col,[[a,low,far],[a,low,near],[b,low,near],[b,low,far]]);
  }
  return {builders, face, panel, box};
}

function makeFinishes() {
  const standard=(name,params={}) => new THREE.MeshStandardMaterial({
    name, vertexColors:true, roughness:.85, side:THREE.DoubleSide, ...params,
  });
  const brick=standard('Agriculture red pressed brick'), stone=standard('Agriculture granite and ochre cast stone');
  const metal=standard('Agriculture cast iron and copper', {metalness:.39, roughness:.54});
  const roof=standard('Agriculture barrel clay pantiles', {roughness:.80});
  // The original pantiles overlap across each slope. Register each tile course to
  // its eave, then average out the lap at distances where it becomes subpixel.
  roof.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRoofPosition;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoofPosition=position.xz;');
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRoofPosition;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float along = min(vRoofPosition.x+.38, ${(AGRICULTURE.length+.38).toFixed(4)}-vRoofPosition.x);
        float across = min(vRoofPosition.y+.40, 16.40-vRoofPosition.y);
        bool endSlope = along / 8.32 < across / 8.40;
        vec2 courses = endSlope ? vec2(vRoofPosition.y/.265,along/.39)
                                : vec2(vRoofPosition.x/.265,across/.39);
        float band = max(fwidth(courses.y),.003);
        float joint = 1.-smoothstep(.035-band,.035+band,abs(fract(courses.y+.5)-.5));
        float age = fract(sin(dot(floor(courses),vec2(12.9898,78.233)))*43758.5);
        float coverage = 1.-smoothstep(.35,1.25,max(fwidth(courses.x),band));
        diffuseColor.rgb *= mix(.96,.93+.10*age-.18*joint,coverage);
      `);
  };
  roof.customProgramCacheKey=()=>'agriculture-pantile-laps';
  const glass=standard('Agriculture window glass', {transparent:true, opacity:.24, roughness:.16, metalness:.22,
    envMapIntensity:.79, depthWrite:false, forceSinglePass:true});
  const lit=standard('Agriculture room lighting', {emissive:0xffcf9f, emissiveIntensity:0});
  const textures=[];
  if (typeof document !== 'undefined' && document.createElementNS) {
    [brick.map,brick.normalMap]=masonryTextures();
    textures.push(brick.map,brick.normalMap);
    brick.normalScale.set(.48,.48);
    // This elevation has light mortar and long red pressed bricks. Preserve
    // the physical scan's joints and variation, adjusting it to that clay.
    brick.onBeforeCompile=shader=>{
      const sampled=THREE.ShaderChunk.map_fragment.replace('diffuseColor *= sampledDiffuseColor;', `
        float clay = sqrt(dot(sampledDiffuseColor.rgb, vec3(.32,.52,.16)));
        float variation = clamp((clay-.13)*2.7,0.,1.);
        vec3 pressedBrick = mix(vec3(.14,.053,.038),vec3(.44,.22,.15),variation);
        float redCast = (sampledDiffuseColor.r-sampledDiffuseColor.b)/max(.015,sampledDiffuseColor.r);
        float mortar = (1.-smoothstep(.10,.35,redCast))*smoothstep(.29,.51,clay);
        diffuseColor.rgb *= mix(pressedBrick,vec3(.61,.53,.44),mortar);
      `);
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',sampled);
    };
    brick.customProgramCacheKey=()=>'agriculture-pressed-brick';
    const loader=new THREE.TextureLoader();
    stone.map=loader.load(new URL('../marina-houses/textures/cast-stone_albedo.webp',import.meta.url).href);
    stone.normalMap=loader.load(new URL('../marina-houses/textures/cast-stone_normal.webp',import.meta.url).href);
    stone.map.colorSpace=THREE.SRGBColorSpace;
    for(const tex of [stone.map,stone.normalMap]){
      tex.wrapS=tex.wrapT=THREE.RepeatWrapping;tex.anisotropy=roleAnisotropy('facade',8);textures.push(tex);
    }
    stone.normalScale.set(.48,.48);
  }
  return {textures,materials:{brick,stone,metal,roof,glass,lit,
    wood:standard('Agriculture painted wood sash'),interior:standard('Agriculture interior joinery')}};
}

export function finishAgriculture(group,builders) {
  const {materials,textures}=makeFinishes();
  for (const [name,builder] of builders) {
    const geo=builder.geometry(), mat=materials[name];
    if (mat.map) {
      const {position,normal}=geo.attributes, uv=new Float32Array(position.count*2);
      for(let i=0;i<position.count;i++){
        const x=position.getX(i), y=position.getY(i), z=position.getZ(i), nx=normal.getX(i), nz=normal.getZ(i);
        const horizontal=Math.hypot(nx,nz);
        uv[2*i]=horizontal>.02?(x*nz-z*nx)/horizontal:x;
        uv[2*i+1]=horizontal>.02?y:z;
      }
      geo.setAttribute('uv',new THREE.BufferAttribute(uv,2));
    }
    geo.computeBoundingBox();
    const mesh=new THREE.Mesh(geo,mat);
    mesh.name=mat.name; mesh.castShadow=!mat.transparent;mesh.receiveShadow=true;
    group.add(mesh);
  }
  group.userData.setNight=value=>{materials.lit.emissiveIntensity=2.65*value;};
  group.userData.dispose=()=>{
    for (const mesh of group.children) mesh.geometry.dispose();
    for (const mat of Object.values(materials)) mat.dispose();
    for (const tex of textures) tex.dispose();
  };
}
