// Pier 35's reinforced concrete apron carries all three shed aisles. The National
// Register describes pile caps, perimeter fenders and mooring bitts. Edge details
// are spaced from the NAIP aerial, with dimensions estimated at the waterline.
// https://sfport.com/files/2022-12/EmbarcaderoRegisterNominationSec7.pdf
import { rgb, ringArea } from '../marina-landmarks/geometry.js';
import { tintOf } from '../deck-surfaces/index.js';

export function addPier35Deck(kit, {ring,top}, deckTop) {
  const concrete=rgb('#a7a196'), face=rgb('#96938b'), soffit=rgb('#686965');
  const timber=rgb('#64564a'), iron=rgb('#4b4c4a'), pile=rgb('#858078');
  const slabBase=top-.54, sign=Math.sign(ringArea(ring));
  // A shared textured deck surface, when given, draws the slab top in place of the flat colour.
  kit.prism(ring,slabBase,top,face,{top:deckTop?false:concrete,bottom:true});
  deckTop?.add(ring,[],top,tintOf('#a7a196','concrete'));
  // Last two edges are the shared quay and the landward join at the bulkhead.
  for(let i=0;i<ring.length-2;i++){
    const [x,z]=ring[i],[xx,zz]=ring[i+1],dx=xx-x,dz=zz-z,len=Math.hypot(dx,dz);
    const nx=sign*dz/len,nz=-sign*dx/len;
    const at=(t,inset)=>[x+dx*t-nx*inset,z+dz*t-nz*inset];
    const a=at(0,.72),b=at(1,.72);
    kit.beam(a[0],slabBase-.30,a[1],b[0],slabBase-.30,b[1],1.30,.33,soffit);
    if(len<5)continue;
    const bays=Math.ceil(len/5.6);
    for(let k=0;k<bays;k++){
      const t=(k+.5)/bays, [px,pz]=at(t,.80);
      kit.cylinder(px,-1.2,pz,.32,slabBase+.91,pile,8);
      if(k%3===0){
        const [fx,fz]=at(t,-.22);
        kit.cylinder(fx,-1.05,fz,.29,top+.94,timber,8);
        const [mx,mz]=at(t,.76);
        kit.cylinder(mx,top,mz,.22,.39,iron,8);
        kit.cylinder(mx,top+.33,mz,.29,.08,iron,8);
      }
    }
  }
}
