// The mixed far-city mesh contains both roofs and the 100 m terrain. The
// lattice tag prevents projecting the park photograph onto buildings.
import * as T from 'three';
import overview from './overview.webp?url';
export function markParkTerrain(geometry,matrix,onLattice){
  const p=geometry.getAttribute('position'),v=new T.Vector3(),marks=new Uint8Array(p.count);
  for(let i=0;i<p.count;i++){
    v.fromBufferAttribute(p,i).applyMatrix4(matrix);
    if(v.x>=-10500&&v.x<=-5100&&v.z>=2100&&v.z<=3700&&onLattice(v.x,v.y,v.z))marks[i]=1;
  }
  geometry.setAttribute('parkTerrain',new T.BufferAttribute(marks,1));
}
export function projectParkOverview(material){
  if(!material?.isMeshStandardMaterial)return;
  const prev=material.onBeforeCompile, key=material.customProgramCacheKey();
  const texture=new T.TextureLoader().load(overview);texture.colorSpace=T.SRGBColorSpace;
  material.onBeforeCompile=function(s,r){
    prev.call(this,s,r);
    s.uniforms.parkOverview={value:texture};
    s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nattribute float parkTerrain; varying float parkLand;').replace('#include <begin_vertex>','#include <begin_vertex>\nparkLand=parkTerrain;');
    s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nuniform sampler2D parkOverview; varying float parkLand;').replace('#include <color_fragment>',`#include <color_fragment>
      if(parkLand>.99){
        vec2 uv=(vFarWorld.xz-vec2(-10320.,2300.))/vec2(5100.,1200.);
        if(all(greaterThanEqual(uv,vec2(0.)))&&all(lessThanEqual(uv,vec2(1.)))){
          vec4 photo=texture2D(parkOverview,vec2(uv.x,1.-uv.y));
          diffuseColor.rgb=mix(diffuseColor.rgb,photo.rgb,photo.a);
        }
      }`);
  };
  material.customProgramCacheKey=()=>key+'-park-v1';
  material.addEventListener('dispose',()=>texture.dispose());
}
