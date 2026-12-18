// The Giants' level plans separate View Box and View Reserve with a cross aisle.
// Empty-park photographs in MLB's 2023 ground rules show dark folding chairs,
// enclosed suites and the open concourse directly above the lower box seats.
import { rgb } from './geometry.mjs';

const WHITE = [1, 1, 1];
const DECK = rgb(0xa69d8b), NOSING = rgb(0xbfb8a4), STEEL = rgb(0x35413c);
const FRAME = rgb(0x4a504a), BLACK = rgb(0x202421), RAIL = rgb(0x9eaaa0);
const PANE = [0x34494a, 0x485955, 0x354346, 0x54645d, 0x364c53].map(rgb);
const FASCIA = [0x334e42, 0x34483f, 0x293a33, 0x783d2e, 0x26332e].map(rgb);
const CHAIR_PITCH = .51, AISLE_PERIOD = 12, FIRST_AISLE = 7.5;
const lerp = (a,b,t) => a.map((v,k)=>v+(b[k]-v)*t);
const W = (st,d,h,y0) => [st.x + st.nx*d, y0+h, st.z + st.nz*d];
const dist = (a,b) => Math.hypot(a[0]-b[0],a[2]-b[2]);
/** Slim painted handrails use three longitudinal faces; the capped ends are below pixel size. */
export function handrail(builder,a,b,diameter,color){
  const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2],h=Math.hypot(dx,dz);
  const u=h?[-dz/h,0,dx/h]:[1,0,0],len=Math.hypot(dx,dy,dz);
  const v=[dy*u[2]/len,(dz*u[0]-dx*u[2])/len,-dy*u[0]/len];
  const side=(p,k)=>p.map((coord,i)=>coord+diameter*(u[i]*Math.cos(k*2*Math.PI/3)+v[i]*Math.sin(k*2*Math.PI/3))*.5);
  for(let i=0;i<3;i++)builder.quad(side(a,i),side(a,i+1),side(b,i+1),side(b,i),color);
}
// Fit piecewise chords independently to each row. Straight base-line runs need far
// fewer faces than the tight turn behind home. Survey stations at entrances are pinned.
export function rowSamples(track, pinned = new Set(), tolerance = .10, limit = Infinity, measureAlongRow = false) {
  const indices = [0];
  for(let i=1;i<track.length-1;i++){
    const start=indices.at(-1),a=track[start],b=track[i+1];
    let split=pinned.has(i) || b.s-a.s>limit;
    for(let j=start+1;j<=i && !split;j++){
      const p=track[j];
      const t=measureAlongRow ? (p.u-a.u)/(b.u-a.u) : (p.s-a.s)/(b.s-a.s);
      split=dist(p.base,lerp(a.base,b.base,t))>tolerance || dist(p.crown,lerp(a.crown,b.crown,t))>tolerance;
    }
    if(split)indices.push(i);
  }
  indices.push(track.length-1);
  return indices;
}
const nextAisle = s => FIRST_AISLE + AISLE_PERIOD * Math.ceil((s-FIRST_AISLE)/AISLE_PERIOD);

// A corridor's width is measured along the actual, flared row, including behind home plate.
export function passages(A,B) {
  const center = nextAisle(A.s);
  if (center > B.s || A.s < 3 || B.s > 202) return null;
  const index = Math.round((center-FIRST_AISLE)/AISLE_PERIOD);
  return {center, lower: index%2===0, upper: index%2===1};
}

export function entranceCut(passage,row) {
  return passage && ((passage.lower && row>=9 && row<15) || (passage.upper && row>=205 && row<209));
}

export function passageLimits(A,B,center,width,a,b) {
  const mid=(center-A.s)/(B.s-A.s), half=width/(2*Math.max(.01,dist(a,b)));
  return [Math.max(0,mid-half), Math.min(1,mid+half)];
}

/** Mesh of alpha-cut moulded backs. Each span carries eight individually shaded chairs per
 * tile. Straight spans can cross several loft stations without moving a chair off its tread. */
export function chairs(chairMesh,stations,profiles,y0) {
  let spans=0;
  for(let k=1;k<profiles[0].length;k++){
    if(profiles[0][k][2]!=='tread')continue;
    const row=profiles[0][k][3], track=[];
    for(let i=0;i<stations.length;i++){
      const st=stations[i],[d,h]=profiles[i][k], start=profiles[i][k-1][0];
      const at=d-(d-start)*.21;
      const base=W(st,at-.055,h+.04,y0), crown=W(st,at+.095,h+.79,y0);
      const previous=track.at(-1);
      track.push({base,crown,s:st.s,u:previous? previous.u + dist(base,previous.base)/(CHAIR_PITCH*8) : row*.29});
    }
    const samples=rowSamples(track,new Set(),.19,30,true);
    for(let span=0;span<samples.length-1;span++){
      const i=samples[span],j=samples[span+1];
      const a=track[i],b=track[j],visible=[];
      let start=0;
      for(let center=nextAisle(a.s-1.55);center<b.s+1.55;center+=AISLE_PERIOD){
        const no=Math.round((center-FIRST_AISLE)/AISLE_PERIOD);
        const wider=(no%2===0 && row>=9 && row<=15 || no%2!==0 && row>=205 && row<=209);
        const [lo,hi]=passageLimits(a,b,center,wider?2.8:1.45,a.base,b.base);
        if(hi<=0 || lo>=1)continue;
        if(lo>start)visible.push([start,lo]);
        start=hi;
      }
      if(start<1)visible.push([start,1]);
      for(const [start,end] of visible){
        // Stop on a seat boundary rather than cutting the chair at the aisle.
        let u0=a.u+(b.u-a.u)*start, u1=a.u+(b.u-a.u)*end;
        if(start>0)u0=Math.ceil(u0*8)/8;
        if(end<1)u1=Math.floor(u1*8)/8;
        if(u1<=u0)continue;
        const t0=(u0-a.u)/(b.u-a.u),t1=(u1-a.u)/(b.u-a.u);
        chairMesh.quad(lerp(a.base,b.base,t0),lerp(a.crown,b.crown,t0),lerp(a.crown,b.crown,t1),lerp(a.base,b.base,t1),
          WHITE,[[u0,0],[u0,1],[u1,1],[u1,0]]);
        spans++;
      }
    }
  }
  return spans;
}

/** Model the open end, side cheeks and guard rails of a vomitory cut through a run of rows. */
export function entrance(out,A,B,profileA,profileB,y0,center,first,last) {
  const row = (p,n) => p.find(t=>t[2]==='tread' && t[3]===n);
  const footA=row(profileA,first-1), footB=row(profileB,first-1);
  const rimA=row(profileA,last-1), rimB=row(profileB,last-1);
  const at=(P,Q,h,lateral)=>{
    const a=W(A,P[0],h,y0),b=W(B,Q[0],h,y0);
    return lerp(a,b,(center-A.s)/(B.s-A.s)+lateral/dist(a,b));
  };
  const front=(h,side)=>at(footA,footB,h,side);
  const back=(h,side)=>at(rimA,rimB,h,side);
  const lo=footA[1]-.01, hi=rimA[1]+.03, w=1.38;
  out.solid.quad(front(lo,-w),back(lo,-w),back(lo,w),front(lo,w),DECK);
  out.solid.quad(back(lo,-w),back(hi,-w),back(hi,w),back(lo,w),BLACK);
  const lip=(h,side)=>{ const p=back(h,side);return [p[0]-A.nx*.04,p[1],p[2]-A.nz*.04]; };
  out.solid.quad(lip(hi-.19,-w),lip(hi,-w),lip(hi,w),lip(hi-.19,w),NOSING);
  for(const side of [-1,1]){
    const a=front(lo-.02,side*w), b=back(lo-.02,side*w), c=back(hi+.48,side*w), d=front(lo+.55,side*w);
    out.solid.quad(...(side===-1?[a,b,c,d]:[d,c,b,a]),DECK);
    const f=front(lo+.82,side*w),g=back(hi+.82,side*w);
    handrail(out.steel,f,g,.066,RAIL);
    handrail(out.steel,front(lo+.46,side*w),f,.052,STEEL);
    handrail(out.steel,back(hi+.41,side*w),g,.052,STEEL);
  }
  handrail(out.steel,back(hi+.82,-w),back(hi+.82,w),.063,RAIL);
}

/** Mullioned suite glazing, open lower concourse, and the press box above the plate. */
export function galleryBay(out,A,B,pa,pb,y0,index) {
  const ix=pa.findIndex(p=>p[2]==='glass'), dark=pa.findIndex(p=>p[2]==='dark');
  const h=pa[ix][1], base=pa[ix-1][1], mid=(A.s+B.s)/2;
  const point=(t,offset,height,at=ix)=>lerp(W(A,pa[at][0]+offset,height,y0),W(B,pb[at][0]+offset,height,y0),t);
  const face=(mat,t0,t1,d0,d1,y1,y2,c,at=ix)=>mat.quad(point(t0,d0,y1,at),point(t0,d1,y2,at),point(t1,d1,y2,at),point(t1,d0,y1,at),c);
  // Each suite bay has two panes recessed under a cantilever, a shared mullion and a sill.
  for(let w=0;w<2;w++){
    face(out.glass,w/2,(w+1)/2,-.13,-.36,base+.38,h-.35,PANE[(index*3+w)%PANE.length]);
    face(out.steel,w/2,w/2+.035,-.19,-.41,base+.34,h-.29,FRAME);
  }
  face(out.solid,0,1,-.20,-.20,base-.02,base+.38,STEEL);
  face(out.steel,0,1,-.38,-.38,h-.38,h-.15,BLACK);
  face(out.steel,0,1,-.23,-.23,base+.26,base+.40,NOSING);
  const gLow=pa[dark-1][1],gHigh=pa[dark][1];
  if(mid>84 && mid<129){
    // Promenade-level Bob Stevens Press Box behind home plate, below the club-level broadcasts.
    face(out.glass,.02,.96,-1.15,-1.65,gLow+.77,gHigh-.30,PANE[(index+2)%PANE.length],dark);
    face(out.solid,0,1,-1.21,-1.21,gLow-.02,gLow+.80,DECK,dark);
    face(out.steel,.47,.50,-1.21,-1.69,gLow+.70,gHigh-.24,STEEL,dark);
  } else {
    face(out.solid,.02,.90,-.11,-.11,gLow+.53,gHigh-.40,index%4===1?rgb(0x605c4e):rgb(0x363b34),dark);
    face(out.solid,.11,.44,-.15,-.15,gLow+.04,gLow+2.23,BLACK,dark);
    if(index%2===0)face(out.solid,.30,.68,-.20,-.20,gHigh-.67,gHigh-.60,rgb(0xd5bc8e),dark);
  }
  if(index%2===0){
    const f=point(.03,-3.0,gLow,dark);
    out.solid.box(f[0],f[2],Math.atan2(A.nx,-A.nz),.43,.56,f[1],y0+gHigh,DECK);
  }
  const upper=pa.findLastIndex(p=>p[2]==='steel');
  face(out.steel,.025,.975,-.04,-.04,pa[upper][1]-.88,pa[upper][1]-.20,FASCIA[Math.floor(index/3)%FASCIA.length],upper);
}
