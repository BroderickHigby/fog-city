// The coarse and detailed images use the same north-up registration. The park
// footprint is baked into alpha, so the surrounding streets and houses keep
// their own materials. Sampling at the terrain's 10 m nodes prevents floating
// paths along the park's slopes.
import * as T from 'three';
import {createGroves} from './groves.js';
import {createValleyGardens} from './valley.js';
import {createMusicConcourse} from '../ggp-concourse/index.js';
import {createParkGroundMaterial,groundTextures,GROUND_FILES} from '../ggp-ground/ground-material.js';
import {groundPieces,lose,metresTo,parkStands,tellGround} from '../ggp-ground/dressed.mjs';
import {setParkGround} from '../ggp-ground/kerbs.js';
import {parkWalkMaterials} from '../ggp-ground/walk-material.js';
const imageUrls=import.meta.glob('./*.webp',{eager:true,import:'default',query:'?url'});

function groundGrid(bounds,ground,lift) {
  const [x0,z0,x1,z1]=bounds, nx=(x1-x0)/10, nz=(z1-z0)/10;
  const geo=new T.PlaneGeometry(x1-x0,z1-z0,nx,nz);
  geo.rotateX(-Math.PI/2);geo.translate((x0+x1)/2,0,(z0+z1)/2);
  const p=geo.getAttribute('position');
  for (let i=0;i<p.count;i++)p.setY(i,ground(p.getX(i),p.getZ(i))+lift);
  geo.computeVertexNormals();geo.computeBoundingSphere();return geo;
}

export function createGoldenGatePark(scene,ground,renderer,clearTreeSite) {
  const loader=new T.TextureLoader(), anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  const patches=groundPieces();
  const concourse=createMusicConcourse(scene,ground,renderer);
  const parkGround=setParkGround(scene,ground,()=>parkWalkMaterials(renderer));
  const groves=createGroves(scene,ground,clearTreeSite,{low:new URLSearchParams(globalThis.location?.search??'').get('quality')==='low'});
  let gardens;
  const urlOf=(p,key)=>imageUrls['./'+p.id+(key==='far'?'-far':'')+'.webp'];
  tellGround(patches,GROUND_FILES,urlOf);
  function request(p,key){
    const slot=key==='far'?'farTexture':'nearTexture';
    if(p[slot])return;
    p[slot]=loader.load(urlOf(p,key),texture=>{
      texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=anisotropy;
      texture.userData.ready=true;
    },undefined,()=>{p[slot]=null;lose(p,key);});
  }
  let lastX=Infinity,lastY=Infinity,lastZ=Infinity,lastUpdate=-Infinity;
  return {update(eye){
    const now=performance.now();
    if(now-lastUpdate<240 && Math.hypot(eye.x-lastX,eye.z-lastZ,eye.y-lastY)<30)return;
    lastUpdate=now;lastX=eye.x;lastZ=eye.z;lastY=eye.y;
    groves.update(eye);concourse.update(eye);parkGround.update(eye);
    for(const p of patches){
      const d=metresTo(p.bounds,eye);
      if(d>(p.detail?680:1150)){if(p.mesh)p.mesh.visible=false;continue;}
      if(!p.detail){request(p,'far');groundTextures(renderer);} // (all of them at once, not one after the other)
      if(d<(p.detail?680:1050))request(p,'near');
      const texture=(p.nearTexture?.userData.ready && (d<1350||p.detail))?p.nearTexture:p.farTexture;
      if(!texture?.userData.ready)continue;
      if(!p.mesh){
        // the drawn lawn, the park's paths and the graded aerial (waterfront/ggp-ground/ground-material.js)
        const mat=createParkGroundMaterial(renderer,{map:texture,polygonOffsetFactor:p.detail?-3:-1,name:'ggp-ground '+p.id});
        p.mesh=new T.Mesh(groundGrid(p.bounds,ground,p.detail?.095:.075),mat);p.mesh.name='Golden Gate Park '+p.id;p.mesh.receiveShadow=true;p.mesh.userData.sharper=p.detail===true;scene.add(p.mesh);
      }
      p.mesh.visible=true;p.mesh.material.map=texture;
    }
    const distance=Math.hypot(eye.x+5852,eye.z-2582,eye.y-76);
    if(!gardens&&distance<300){gardens=createValleyGardens(ground);scene.add(gardens);}
    if(gardens)gardens.visible=distance<350;
  },
  /** Does the park near this eye wear its lawns and paths? The loading photo waits for it (../main.js worldReady). */
  stands:eye=>parkStands(eye,patches,()=>groundTextures(renderer))};
}
