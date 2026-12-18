// The city orthophoto fixes the waterline at the concrete seawall. The ten-metre
// ground and hundred-metre skyline mesh both otherwise fill the water beside the
// wharf. The deck, rock armour and piles are separate meshes above the bay.
import {driveShore,eastShore,storeShore} from './west-bluff-site.mjs';

const east=[-6654,eastShore[0][1]];
const edge=[...driveShore.slice(0,3).reverse(),...storeShore.slice(0,-1).reverse(),...eastShore.toReversed(),east];
const west=edge[0][0],north=-1568,south=east[1];
const segments=edge.slice(1).map(([x,z],i)=>{
  const [x0,z0]=edge[i];
  return {x0,z0,x,slope:(z-z0)/(x-x0)};
});

export function wharfOpenWater(x,z) {
  if(x<=west||x>=east[0]||z<=north||z>=south)return false;
  const seg=segments.find(s=>x<=s.x);
  return z<seg.z0+(x-seg.x0)*seg.slope;
}

const f=x=>x.toFixed(6);
const threshold=segments.reduceRight((next,s)=>
  `(p.x<=${f(s.x)}?${f(s.z0)}+(p.x-(${f(s.x0)}))*(${f(s.slope)}):${next})`,f(south));

export function openWharfWater(material) {
  const previous=material.onBeforeCompile,key=material.customProgramCacheKey;
  material.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer);
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 torpedoTerrainXZ;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\ntorpedoTerrainXZ=(modelMatrix*vec4(transformed,1.)).xz;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec2 torpedoTerrainXZ;')
      .replace('#include <clipping_planes_fragment>',`#include <clipping_planes_fragment>
        {
          vec2 p=torpedoTerrainXZ;
          if(p.x>${f(west)} && p.x<${f(east[0])} && p.y>${f(north)} && p.y<${f(south)} && p.y<${threshold})discard;
        }`);
  };
  material.customProgramCacheKey=()=>key.call(material)+'|torpedo-wharf-water';
}
