// Broadway fishing pier. The footprint is surveyed. The lamp and bench rhythm,
// ironwork and cross-laid planks follow Michael Rowe's view from the bay end.
import { createDeckTop, tintOf } from '../deck-surfaces/index.js';
import { PICKET_HALF } from './pier-finish.mjs';

const heading = 53.78 * Math.PI / 180, sin = Math.sin(heading), cos = Math.cos(heading);
const anchorX = -266.15, anchorZ = -358.04;
const iron = [.025,.082,.068], timber = [.19,.135,.094];
/** Linear mean of the generated board texture the deck had before the scanned set (sRGB hex). */
export const DECK_MEAN = '#7f705c';
function point(along, across, y) {
  return [anchorX + along * sin + across * cos, y, anchorZ - along * cos + across * sin];
}

/**
 * `parts` (optional): {rails, pickets, piles} lists that get the vertex ranges [start, end) of the
 * railing bars, the pickets and the lamp piles in zone.metal (pier-finish.mjs part codes).
 */
export function addPierSeven(record, zone, plan, waterY, disposables, parts = null) {
  const top = record.topY, polygon=record.footprint, deck=createDeckTop('timber');
  plan.walkable.push({id:'pier-7',polygon,top});
  // The shared scanned timber set (../deck-surfaces): grain, board joints, normal and roughness,
  // in the program Fisherman's Wharf's timber decks already use. The boards cross the pier; the
  // tint keeps the old generated deck's mean colour.
  deck.add(polygon,[],top,tintOf(DECK_MEAN,'timber'),[sin,-cos]);
  const mesh=deck.mesh('pier-7-timber-deck');
  if(mesh) {
    mesh.geometry.computeBoundingBox();
    zone.group.add(mesh);zone.meshes.push(mesh);disposables.push(mesh.geometry,mesh.material);
  }
  for(let i=0;i<polygon.length;i++) {
    const [x,z]=polygon[i],[bx,bz]=polygon[(i+1)%polygon.length];
    zone.solid.quad([x,top,z],[bx,top,bz],[bx,top-.38,bz],[x,top-.38,z],timber);
  }
  // The narrow stem widens into a fishing platform and narrows again at its nose.
  const outline=[[6,11.7],[14,6.3],[19,3.45],[111,3.45],[117,7.7],[130,7.7],[137,3.45],[246,3.45],[251,7.5],[255,12.8],[258,12.8],[262,8.0]];
  const at=()=>zone.metal.p.length/3;
  const mark=(list,start)=>{ if(parts && at()>start) parts[list].push([start,at()]); };
  // Bars and posts first, then the pickets, so each lands in one vertex range.
  function rail(a,b) {
    const len=Math.hypot(b[0]-a[0],b[2]-a[2]), count=Math.ceil(len/.20), h=PICKET_HALF;
    const along=(i)=>[a[0]+(b[0]-a[0])*i/count,a[2]+(b[2]-a[2])*i/count];
    let start=at();
    zone.metal.beam([a[0],top+1.08,a[2]],[b[0],top+1.08,b[2]],.074,.065,iron);
    zone.metal.beam([a[0],top+.12,a[2]],[b[0],top+.12,b[2]],.036,.034,iron);
    for(let i=0;i<count;i+=10) {
      const [x,z]=along(i);
      zone.metal.column(x,z,top,top+1.2,.045,.038,5,iron);
      plan.colliders.push({x,z,r:.14,id:'pier-7-rail'});
    }
    mark('rails',start);
    start=at();
    for(let i=0;i<count;i++) {
      if(i%10===0) continue;
      const [x,z]=along(i);
      zone.metal.quad([x-h,top+.12,z-h],[x+h,top+.12,z+h],[x+h,top+1.08,z+h],[x-h,top+1.08,z-h],iron);
    }
    mark('pickets',start);
  }
  for(const side of [-1,1]) {
    for(let i=1;i<outline.length;i++) rail(point(outline[i-1][0],side*outline[i-1][1],top),point(outline[i][0],side*outline[i][1],top));
    for(let along=13;along<241;along+=17) {
      const [x,,z]=point(along,side*3.06,top);
      const lamp=zone.metal;
      const pileStart=at();
      lamp.column(x,z,waterY-.35,top-.32,.24,.21,7,timber);
      mark('piles',pileStart);
      lamp.column(x,z,top,top+.32,.23,.15,8,iron);
      lamp.column(x,z,top+.32,top+3.4,.125,.07,8,iron);
      lamp.column(x,z,top+3.4,top+3.51,.11,.18,6,iron);
      zone.glow.column(x,z,top+3.51,top+3.96,.15,.22,6,[.80,.81,.59]);
      for(let j=0;j<4;j++) {
        const a=j*Math.PI/2, lx=x+.156*Math.cos(a), lz=z+.156*Math.sin(a);
        lamp.column(lx,lz,top+3.5,top+3.98,.014,.014,4,iron,false);
      }
      lamp.column(x,z,top+3.96,top+4.16,.26,.045,6,iron);
      plan.colliders.push({x,z,r:.21,id:'pier-7-lamp'});
      const [bx,,bz]=point(along+4.1,side*2.79,top);
      const facing=heading-side*Math.PI/2;
      const slat=(away,y,w,h,d,color)=>zone.solid.box(bx+away*Math.sin(facing),top+y,bz-away*Math.cos(facing),w,h,d,facing,color);
      for(const away of [-.16,-.03,.10,.23]) slat(away,.45,1.86,.055,.11,timber);
      for(let i=0;i<3;i++) slat(-.22-i*.035,.56+i*.12,1.86,.09,.06,timber);
      for(const end of [-.78,.78]) {
        const sx=bx+end*Math.cos(facing),sz=bz+end*Math.sin(facing);
        zone.metal.box(sx,top,sz,.08,.47,.35,facing,iron);
        zone.metal.box(sx,top+.64,sz,.065,.045,.44,facing,iron);
        for(const away of [-.19,.16]) zone.metal.column(sx+away*Math.sin(facing),sz-away*Math.cos(facing),top+.46,top+.65,.026,.026,5,iron);
      }
      plan.colliders.push({x:bx,z:bz,r:.66,id:'pier-7-bench'});
    }
  }
  rail(point(262,-8,top),point(262,8,top));
}
