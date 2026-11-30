// Three separate equipment groups on the low membrane. The footprints and
// heights come from 2023 USGS point returns cross-checked against city imagery.
import { HARBOR_OFFICE, officePlant } from './harbor-office-site.mjs';

export function addOfficeRoofPlant({box,face},width) {
  const roof = HARBOR_OFFICE.membrane;
  for (const [s1,s2,d1,d2,top] of officePlant) {
    const left = width-s2, right = width-s1, mid=(left+right)/2;
    const narrow = right-left<1.5;
    box('metal',0x676963,left,right,roof-.02,roof+.19,d1,d2);
    box('metal',0x9d9b8d,left+.055,right-.055,roof+.18,top-.11,d1+.055,d2-.055);
    box('metal',0xc0bcaf,left,right,top-.11,top,d1,d2);

    // The side grilles lie beneath the projecting lip, above the flashing.
    for (const x of [left+.044,right-.044]) {
      const dir = x<mid ? -1 : 1;
      for (let start=d1+.22;start<d2-.5;start+=1.26) {
        const end = Math.min(start+1.14,d2-.18);
        face('metal',0x505650,[[x,roof+.55,start],[x,top-.32,start],
          [x,top-.32,end],[x,roof+.55,end]]);
        for(let y=roof+.61;y<top-.32;y+=.19) {
          face('metal',0x888b80,[[x+dir*.024,y,start],[x+dir*.05,y+.048,start],
            [x+dir*.05,y+.048,end],[x+dir*.024,y,end]]);
        }
      }
    }
    const radius = narrow ? .38 : .74;
    const fans = narrow ? 1 : 3;
    for(let i=0;i<fans;i++) {
      const d=d1+(d2-d1)*(i+.5)/fans;
      for(let j=0;j<24;j++) {
        const a=j*Math.PI/12,b=(j+1)*Math.PI/12;
        const rim=(t,r)=>[mid+Math.cos(t)*r,top+.028,d+Math.sin(t)*r];
        face('metal',0x797e73,[rim(a,radius),rim(b,radius),rim(b,radius-.048),rim(a,radius-.048)]);
        face('metal',0x555c55,[[mid,top+.018,d],rim(a,radius-.045),rim(b,radius-.045)]);
      }
      for(let k=-2;k<=2;k++) {
        const offset=radius*k*.30, half=Math.sqrt(radius*radius-offset*offset)*.87;
        box('metal',0x949789,mid+offset-.015,mid+offset+.015,top+.031,top+.043,d-half,d+half);
      }
    }
  }
}
