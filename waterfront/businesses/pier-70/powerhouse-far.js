import * as T from 'three';
import {host} from './powerhouse-site.mjs';

// The baked skyline represents this very long combined hull with four corners.
// Withdraw just its two eastern columns to the connector. The west columns, their
// colour, and all other hulls stay in the original batched geometry.
export function shortenPowerhouseHull(geometry,world){
  const bounds=(geometry.boundingBox??(geometry.computeBoundingBox(),geometry.boundingBox)).clone().applyMatrix4(world);
  if(bounds.min.x>644.35||bounds.max.x<643.1||bounds.min.z>3858.5||bounds.max.z<3843.9)return null;
  const pos=geometry.getAttribute('position'),p=new T.Vector3(),inv=world.clone().invert();
  let result;
  for(let i=0;i<pos.count;i++){
    p.fromBufferAttribute(pos,i).applyMatrix4(world);
    const right=host.footprint[29],left=host.footprint[30];
    const target=Math.hypot(p.x-right[0],p.z-right[1])<.09?host.footprint[27]:
      Math.hypot(p.x-left[0],p.z-left[1])<.09?host.footprint[1]:null;
    if(!target)continue;
    result??=geometry.clone();p.x=target[0];p.z=target[1];p.applyMatrix4(inv);
    result.getAttribute('position').setXYZ(i,Math.round(p.x),Math.round(p.y),Math.round(p.z));
  }
  if(result){result.computeBoundingBox();result.computeBoundingSphere();}
  return result??null;
}
