// The coarse and detailed images use the same north-up registration. The park
// footprint is baked into alpha, so the surrounding streets and houses keep
// their own materials. Sampling at the terrain's 10 m nodes prevents floating
// paths along the park's slopes.
import * as T from 'three';
import {createGroves} from './groves.js';
import turfDetail from '../landscape/turf-detail.webp?url';
import {createValleyGardens} from './valley.js';
const imageUrls=import.meta.glob('./*.webp',{eager:true,import:'default',query:'?url'});

function groundGrid(bounds,ground,lift) {
  const [x0,z0,x1,z1]=bounds, nx=(x1-x0)/10, nz=(z1-z0)/10;
  const geo=new T.PlaneGeometry(x1-x0,z1-z0,nx,nz);
  geo.rotateX(-Math.PI/2);geo.translate((x0+x1)/2,0,(z0+z1)/2);
  const p=geo.getAttribute('position');
  for (let i=0;i<p.count;i++)p.setY(i,ground(p.getX(i),p.getZ(i))+lift);
  geo.computeVertexNormals();geo.computeBoundingSphere();return geo;
}

export function createGoldenGatePark(scene,ground,renderer) {
  const loader=new T.TextureLoader(), anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  const patches=Array.from({length:5},(_,i)=>({id:'park'+i,bounds:[-10320+1020*i,2300,-9300+1020*i,3500]}));
  patches.push({id:'valley',bounds:[-5970,2470,-5700,2670],detail:true});
  const groves=createGroves(scene,ground);
  let gardens,detail;
  function addGrain(mat) {
    if(!detail){detail=loader.load(turfDetail);detail.wrapS=detail.wrapT=T.RepeatWrapping;detail.anisotropy=anisotropy;}
    mat.onBeforeCompile=s=>{
      s.uniforms.parkGrain={value:detail};
      s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 parkXZ;').replace('#include <begin_vertex>','#include <begin_vertex>\nparkXZ=position.xz;');
      s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nvarying vec2 parkXZ; uniform sampler2D parkGrain;').replace('#include <map_fragment>',`#include <map_fragment>
        float grass = smoothstep(.008,.065,diffuseColor.g-min(diffuseColor.r,diffuseColor.b));
        float grain = texture2D(parkGrain,parkXZ*.87).b;
        float fine = 1.-smoothstep(.02,.7,max(length(dFdx(parkXZ)),length(dFdy(parkXZ))));
        diffuseColor.rgb *= mix(vec3(1.),vec3(.88,1.02,.78),grass);
        diffuseColor.rgb *= 1.+fine*(grain-.52)*mix(.17,.74,grass);`);
    };
    mat.customProgramCacheKey=()=>'park-grain-v1';
  }
  function request(p,key){
    const slot=key==='far'?'farTexture':'nearTexture';
    if(p[slot])return;
    const url=imageUrls['./'+p.id+(key==='far'?'-far':'')+'.webp'];
    p[slot]=loader.load(url,texture=>{
      texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=anisotropy;
      texture.userData.ready=true;
    },undefined,()=>{p[slot]=null;});
  }
  let lastX=Infinity,lastY=Infinity,lastZ=Infinity,lastUpdate=-Infinity;
  return {update(eye){
    const now=performance.now();
    if(now-lastUpdate<240 && Math.hypot(eye.x-lastX,eye.z-lastZ,eye.y-lastY)<30)return;
    lastUpdate=now;lastX=eye.x;lastZ=eye.z;lastY=eye.y;
    groves.update(eye);
    for(const p of patches){
      const [x0,z0,x1,z1]=p.bounds, d=Math.hypot(Math.max(x0-eye.x,eye.x-x1,0),Math.max(z0-eye.z,eye.z-z1,0),Math.max(0,eye.y-150));
      if(d>(p.detail?680:1150)){if(p.mesh)p.mesh.visible=false;continue;}
      if(!p.detail)request(p,'far');
      if(d<(p.detail?680:1050))request(p,'near');
      const texture=(p.nearTexture?.userData.ready && (d<1350||p.detail))?p.nearTexture:p.farTexture;
      if(!texture?.userData.ready)continue;
      if(!p.mesh){
        const mat=new T.MeshStandardMaterial({map:texture,roughness:1,alphaTest:.18,polygonOffset:true,polygonOffsetFactor:p.detail?-3:-1,polygonOffsetUnits:-1});
        addGrain(mat);
        p.mesh=new T.Mesh(groundGrid(p.bounds,ground,p.detail?.095:.075),mat);p.mesh.name='Golden Gate Park '+p.id;p.mesh.receiveShadow=true;scene.add(p.mesh);
      }
      p.mesh.visible=true;p.mesh.material.map=texture;
    }
    const distance=Math.hypot(eye.x+5852,eye.z-2582,eye.y-76);
    if(!gardens&&distance<300){gardens=createValleyGardens(ground);scene.add(gardens);}
    if(gardens)gardens.visible=distance<350;
  }};
}
