// The promenade, Fan Lot roof and children's diamond follow the 2025 SF orthophoto.
// Elevated features lean in the photo. Ground positions and deck heights are estimates.
import { rgb } from './geometry.mjs';

export const FAN_LOT = Object.freeze({
  bottleBase: [455.9, 1822.0], bottleCap: [476.85, 1829.48],
  bottleLength: 24.38, tilt: 24 * Math.PI / 180,
  glove: [477.1, 1838.7],
  promenadeRise: 10.34, mezzanineRise: 13.15,
});

const STEEL = rgb(0x284941), BEAM = rgb(0x45615b), RAIL = rgb(0x9ba9a0);
const DECK = rgb(0xb18b7b), FASCIA = rgb(0xb69580);
// Sea-green ribs, as the Commons photographs show them (the frame was drawn darker and thinner before).
const BOTTLE = rgb(0x2c7a66), GREEN_EDGE = rgb(0x58a88f), INNER = rgb(0x244b44);
const RED = rgb(0xb3272c), RED_TRIM = rgb(0xe14d43);
const LEATHER = rgb(0x996844), WELT = rgb(0x654128), LACE = rgb(0xbb9367);

const concourse = [[412.9,1812.0],[435.0,1794.1],[455.7,1815.4],[482.9,1841.2],
  [491.7,1851.4],[478.2,1865.0],[464.2,1853.0],[463.44,1851.12]];
const mezzanine = [[448.7,1824.1],[452.0,1816.2],[457.6,1811.6],
  [486.8,1838.7],[479.6,1846.3],[470.9,1841.5],[468.6,1835.4]];
const TAU = Math.PI * 2;

function slab(out, ring, y, thickness, top, side) {
  out.solid.floor(ring, y, top);
  for (let i = 0; i < ring.length; i++) {
    const [x,z] = ring[i], [xx,zz] = ring[(i+1)%ring.length];
    const a = [x,y-thickness,z], b = [xx,y-thickness,zz], c = [xx,y,zz], d = [x,y,z];
    out.solid.quad(d,c,b,a,side);
    out.solid.quad(a,b,c,d,side);
  }
}

function railing(b, a, end, floor) {
  const sections = Math.ceil(Math.hypot(end[0]-a[0],end[1]-a[1])/3.2);
  const at = (k,h) => [a[0]+(end[0]-a[0])*k/sections, floor+h, a[1]+(end[1]-a[1])*k/sections];
  for (let k=0;k<sections;k++) {
    const [x,,z]=at(k,0);
    b.box(x,z,0,.068,.068,floor,floor+1.07,STEEL,{top:false});
  }
  for(const h of [.53,1.07]) b.beam(at(0,h),at(sections,h),.07,RAIL);
}

function miniPark(out,y) {
  // The 50 ft children's field has a home-plate corner and a short curved outfield fence.
  const center=[444.0,1808.2], h=-.76, c=Math.cos(h), s=Math.sin(h);
  const p=(u,v)=>[center[0]+c*u-s*v,center[1]+s*u+c*v];
  const turf=[[-7.4,6.9],[-7.55,-3.0],[-6.6,-5.6],[-4.2,-7.2],[1,-7.6],[6.9,-7.6],[7.55,-4.7],[7.55,7.4],[-5.8,7.5]].map(a=>p(...a));
  out.solid.floor(turf,y+.022,rgb(0x45643e));
  const diamond=[[-5.7,5.4],[-5.7,-2.8],[-3.4,-4.7],[-.8,-5.65],[2.25,-5.75],[5.1,-5.4],[5.1,5.4]].map(a=>p(...a));
  out.solid.floor(diamond,y+.035,rgb(0xb5765b));
  out.solid.floor([[-4.25,4.1],[-4.25,-1.65],[1.5,-1.65],[1.5,4.1]].map(a=>p(...a)),y+.046,rgb(0x567344));
  for(const [u,v] of [[-5.25,5.05],[-5.25,-2.62],[2.4,-2.62],[2.4,5.05]]) {
    const [x,z]=p(u,v);
    out.solid.box(x,z,-h,.4,.4,y+.037,y+.065,rgb(0xf0e7d3));
  }
  for(let i=0;i<6;i++) {
    const [x,z]=turf[i],[xx,zz]=turf[i+1];
    out.solid.wall(x,z,xx,zz,y,y+.91,STEEL);out.solid.wall(xx,zz,x,z,y,y+.91,STEEL);
    out.steel.beam([x,y+.9,z],[xx,y+.9,zz],.085,RAIL);
  }
}

function bottle(out, floor) {
  const { bottleBase:[x,z], bottleCap, tilt, bottleLength:length }=FAN_LOT;
  const dx=bottleCap[0]-x,dz=bottleCap[1]-z, dist=Math.hypot(dx,dz), tx=dx/dist,tz=dz/dist;
  const cs=Math.cos(tilt),sn=Math.sin(tilt);
  // Axial distance and distance from the axis along two perpendicular section axes.
  const pos=(along,side,up)=>[x+tx*(along*cs-up*sn)-tz*side,
    floor+3.75+along*sn+up*cs,z+tz*(along*cs-up*sn)+tx*side];
  const profile=[[0,3.83],[.55,4.02],[3.4,3.45],[6.15,3.65],[8.65,4.21],[10,4.25],
    [13.45,4.02],[15.9,3.52],[18.25,2.3],[20,1.56],[22.7,1.25],[23.7,1.27],[length,1.52]];
  const vertex=(t,rad,ang)=>pos(t,rad*Math.cos(ang),rad*Math.sin(ang));
  const sideCount=24;
  function skin(builder,t0,r0,t1,r1,tint) {
    for(let j=0;j<sideCount;j++){
      const a=TAU*j/sideCount,b=TAU*(j+1)/sideCount;
      builder.quad(vertex(t0,r0,a),vertex(t1,r1,a),vertex(t1,r1,b),vertex(t0,r0,b),tint);
    }
  }
  for(const [i,[t,r]] of profile.entries()){
    // Radial webs are open to daylight. Their depth is quite visible on the real structure.
    const wide=i===profile.length-1?.3:.16;
    const deep=Math.min(.55,r*.32);
    skin(out.steel,t-wide,r,t+wide,r,GREEN_EDGE);
    skin(out.steel,t+wide,r,t+wide,r-deep,BOTTLE);
    skin(out.steel,t-wide,r-deep,t-wide,r,BOTTLE);
  }
  // Sixteen longitudinal ribs: a radial plate with an outer flange. With the rings they make the open cells.
  for(let side=0;side<16;side++) {
    const angle=TAU*side/16;
    for(let i=0;i<profile.length-1;i++){
      const [t,r]=profile[i],[t1,r1]=profile[i+1];
      const d0=Math.min(.5,r*.3), d1=Math.min(.5,r1*.3), w0=.11/r, w1=.11/r1;
      const a=vertex(t,r,angle),b=vertex(t1,r1,angle),c=vertex(t1,r1-d1,angle),d=vertex(t,r-d0,angle);
      out.steel.quad(a,b,c,d,BOTTLE);out.steel.quad(d,c,b,a,BOTTLE);
      const e=vertex(t,r+.01,angle-w0),f=vertex(t1,r1+.01,angle-w1),g=vertex(t1,r1+.01,angle+w1),h=vertex(t,r+.01,angle+w0);
      out.steel.quad(e,f,g,h,GREEN_EDGE);out.steel.quad(h,g,f,e,GREEN_EDGE);
    }
  }
  // Wraparound fascia fitted in 2025. Its red face and returns read from both sidelines.
  skin(out.solid,8.65,4.24,10,4.28,RED);
  skin(out.solid,10,4.28,13.45,4.06,RED);
  skin(out.solid,8.65,4.26,8.72,4.27,RED_TRIM);
  skin(out.solid,13.35,4.08,13.45,4.07,RED_TRIM);
  // The four cylindrical slide exits can be seen inside the open heel. Their ends are open.
  for (const [side,up] of [[-1.3,-1.42],[.12,-1.7],[1.48,-1.27],[-.55,.1]]) {
    const path=[[-.55,side,up],[3.7,side,up+.12],[8.4,side*.84,up*.7],[13.2,side*.76,up*.57]];
    for(let k=0;k<path.length-1;k++){
      const [t,u,v]=path[k],[tt,uu,vv]=path[k+1];
      for(let j=0;j<9;j++) {
        const a=TAU*j/9,b=TAU*(j+1)/9,r=.63;
        const P=(s,x,z,h)=>pos(s,x+r*Math.cos(h),z+r*Math.sin(h));
        out.solid.quad(P(t,u,v,a),P(tt,uu,vv,a),P(tt,uu,vv,b),P(t,u,v,b),INNER);
      }
    }
  }
  for(const [t,halfWidth] of [[2.5,2.3],[13.1,2.3]]) for(const sign of [-1,1]) {
    const a=pos(t,sign*halfWidth,-1.45);
    out.steel.beam([a[0],floor,a[2]],a,.26,STEEL);
    const brace=pos(t-1.75,sign*halfWidth,-1.55);
    out.steel.beam([a[0],floor+.48,a[2]],brace,.2,STEEL);
  }
}

// Average coincident normals on the continuous sculpted leather pieces. The steel and
// stitched seams share the builder, so keep their hard profiles outside this vertex range.
function softenLeather(builder, start) {
  const groups = new Map();
  for (let i=start;i<builder.p.length;i+=3) {
    const key = builder.p.slice(i,i+3).map(v=>Math.round(v*1000)).join(',');
    let group=groups.get(key);
    if (!group) { group={indices:[],normal:[0,0,0]}; groups.set(key,group); }
    group.indices.push(i);
    for(let k=0;k<3;k++) group.normal[k]+=builder.n[i+k];
  }
  for (const {indices,normal} of groups.values()) {
    const length=Math.hypot(...normal)||1;
    for(const i of indices) for(let k=0;k<3;k++)builder.n[i+k]=normal[k]/length;
  }
}

function glove(out,floor) {
  const leatherStart=out.solid.p.length;
  const [x,z]=FAN_LOT.glove;
  // Front opens toward the lower bowl. Local u runs from thumb to little finger.
  const p=(u,y,d)=>[x+.29*u-.957*d, floor+y, z+.957*u+.29*d];
  const edge=[[-2.9,.15,-.24],[-3.72,.74,.1],[-4.48,2.0,.86],[-4.7,3.8,1.6],
    [-4.47,4.3,1.52],[-3.72,4.28,.92],[-2.76,3.36,.61],[-2.35,5.49,.33],
    [-1.6,5.48,-.22],[-.3,5.25,-.46],[1.15,5.08,-.51],[2.77,4.85,-.41],
    [4.21,5.52,.36],[4.66,4.17,1.0],[4.22,2.22,1.03],[3.36,.74,.46],[2.63,.16,-.24],[.1,-.02,-.42]];
  const patch=(rad,i,back)=>{
    const [u,h,d]=edge[i];
    return p(u*rad,3.12+(h-3.12)*rad,back ? -1.45+.81*rad+d*rad*.45 : -.8+(d+.8)*rad*rad);
  };
  for(let side=0;side<2;side++)for(let i=0;i<edge.length;i++){
    const next=(i+1)%edge.length;
    const radii=[.08,.38,.7,1];
    for(let j=1;j<radii.length;j++){
      const a=patch(radii[j-1],i,side),b=patch(radii[j],i,side),c=patch(radii[j],next,side),d=patch(radii[j-1],next,side);
      if(side) out.solid.quad(a,b,c,d,LEATHER); else out.solid.quad(d,c,b,a,LEATHER);
    }
    const center=p(0,3.12,side?-1.45:-.8);
    const a=patch(.08,i,side),b=patch(.08,next,side);
    if(side)out.solid.tri(center,a,b,LEATHER);else out.solid.tri(center,b,a,LEATHER);
    if(!side)out.solid.quad(patch(1,i,0),patch(1,next,0),patch(1,next,1),patch(1,i,1),WELT);
  }
  // Rounded leather stalls curl over the top rim, leaving narrow, deep gaps between fingers.
  function finger(base,tip,rad,tint){
    const rings=[],sections=10;
    for(const [t,s] of [[0,.68],[.27,1],[.65,1],[.88,.88],[.975,.45],[1,.07]]){
      const cx=base[0]+(tip[0]-base[0])*t,cy=base[1]+(tip[1]-base[1])*t;
      const d=base[2]+(tip[2]-base[2])*t+.38*t*t;
      rings.push(Array.from({length:sections},(_,j)=>p(cx+rad*s*Math.cos(j*TAU/sections),cy,d+.74*rad*s*Math.sin(j*TAU/sections))));
    }
    const tipCenter = p(tip[0],tip[1]+.015,tip[2]+.38);
    for(let j=0;j<sections;j++)out.solid.tri(rings.at(-1)[j],tipCenter,rings.at(-1)[(j+1)%sections],tint);
    for(let n=0;n<rings.length-1;n++)for(let j=0;j<sections;j++){
      const k=(j+1)%sections;
      out.solid.quad(rings[n][j],rings[n+1][j],rings[n+1][k],rings[n][k],tint);
    }
  }
  finger([-3.37,1.18,.38],[-4.32,4.71,1.46],.8,rgb(0xad7f57));
  finger([-.52,3.74,-.66],[-.87,7.85,.06],.91,rgb(0x97623d));
  finger([1.18,3.27,-.77],[1.06,7.58,.33],.99,rgb(0x9f6943));
  finger([2.89,2.72,-.54],[3.22,6.93,.84],1.04,rgb(0xa5754f));
  softenLeather(out.solid,leatherStart);
  // Three softly raised pad seams follow the turn from the palm into the leather stalls.
  const rolls=[
    [[-.82,4.32,.035],[-1.0,5.17,.28],[-1.09,6.04,.49],[-1.14,6.82,.69]],
    [[.90,3.91,-.10],[.86,4.84,.13],[.83,5.74,.49],[.77,6.47,.76]],
    [[2.72,3.52,.19],[2.83,4.46,.59],[2.96,5.28,.93],[2.98,5.95,1.23]],
  ];
  for(const seam of rolls)for(let k=1;k<seam.length;k++)
    out.solid.beam(p(...seam[k-1]),p(...seam[k]),.065,WELT);
  // Slung leather web from the thumb to the first stall; three strips with a through gap.
  for(let i=0;i<3;i++){
    const web=[[-3.91+i*.17,4.81+i*.45,1.36],[-2.88,5.35+i*.49,.5],[-1.42,5.94+i*.5,.16]];
    for(let j=0;j<2;j++)out.solid.beam(p(...web[j]),p(...web[j+1]),.32,WELT,.5);
  }
  for(const [u,h,d] of [[-3.98,3.78,1.8],[-.88,7.15,.75],[1.05,6.91,1.05],[3.16,6.2,1.53]]){
    for(let j=0;j<3;j++)out.solid.beam(p(u-.47+j*.34,h+.13,d),p(u-.28+j*.34,h-.14,d+.06),.095,LACE);
  }
  for(let i=0;i<2;i++){
    const seam=[[-2.62,2.52,.41],[-1.66,1.6,-.26],[.0,1.14,-.28],[1.78,1.36,.01],[3.42,2.64,.72]];
    for(let j=1;j<seam.length;j++){
      const a=seam[j-1],b=seam[j];out.solid.beam(p(a[0],a[1]+i*.18,a[2]),p(b[0],b[1]+i*.18,b[2]),.07,WELT);
    }
  }
}

// The centre-field end exposes the shadowed lower concourse below the Fan Lot deck.
function promenadeBays(out,a,b,y0,floor) {
  const len=Math.hypot(b[0]-a[0],b[1]-a[1]), dx=(b[0]-a[0])/len,dz=(b[1]-a[1])/len;
  const bays=Math.max(2,Math.round(len/4.5));
  const p=(s,h,recess=0)=>[a[0]+dx*s-dz*recess,h,a[1]+dz*s+dx*recess];
  const panel=(start,end,base,top,recess,tint)=>{
    const A=p(start,base,recess),B=p(end,base,recess),C=p(end,top,recess),D=p(start,top,recess);
    out.solid.quad(D,C,B,A,tint);out.solid.quad(A,B,C,D,tint);
  };
  panel(0,len,y0-.32,y0+1.14,0,STEEL);
  panel(0,len,floor-2.1,floor-.45,0,BEAM);
  panel(0,len,y0+.98,floor-1.9,1.0,rgb(0x273732));
  for(let j=0;j<=bays;j++) {
    const s=len*j/bays, [x,,z]=p(s,y0,.19);
    out.steel.box(x,z,Math.atan2(dx,-dz),.36,.58,y0+.90,floor-1.85,STEEL);
  }
  for(const h of [y0+3.67,floor-2.25])
    out.steel.beam(p(0,h,.12),p(len,h,.12),.12,BEAM);
}

export function buildFanLot(out,detail,y0) {
  const floor=y0+FAN_LOT.promenadeRise, upper=y0+FAN_LOT.mezzanineRise;
  slab(out,concourse,floor,.48,rgb(0xa99b92),FASCIA);
  slab(out,mezzanine,upper,.36,DECK,BEAM);
  for(const [x,z] of mezzanine) out.steel.box(x,z,.78,.33,.33,floor,upper-.32,STEEL);
  // The concourse is a building podium behind the bleachers. Its shaded side enclosure
  // prevents the deck and the attractions above it appearing suspended over the field-level lot.
  for(let i=0;i<concourse.length;i++) {
    const [x,z]=concourse[i],[xx,zz]=concourse[(i+1)%concourse.length];
    if (i===4 || i===5) promenadeBays(out,[x,z],[xx,zz],y0,floor);
    else {
      out.solid.wall(x,z,xx,zz,y0-.32,floor-.45,BEAM);
      out.solid.wall(xx,zz,x,z,y0-.32,floor-.45,BEAM);
    }
    if(i!==concourse.length-1)railing(detail.steel,[x,z],[xx,zz],floor);
  }
  for(let i=0;i<mezzanine.length;i++){
    const a=mezzanine[i], b=mezzanine[(i+1)%mezzanine.length], len=Math.hypot(b[0]-a[0],b[1]-a[1]);
    const pt=(t,h)=>[a[0]+(b[0]-a[0])*t,h,a[1]+(b[1]-a[1])*t];
    const bays=Math.ceil(len/6.5);
    for(let j=0;j<bays;j++){
      out.steel.beam(pt(j/bays,floor),pt(j/bays,upper-.3),.21,STEEL);
      out.steel.beam(pt(j/bays,upper-.9),pt((j+1)/bays,upper-.9),.18,STEEL);
      out.steel.beam(pt(j/bays,upper-.9),pt((j+.5)/bays,upper-.32),.18,STEEL);
    }
    if(i!==5)railing(detail.steel,a,b,upper);
  }
  // Stair from the lower promenade to the cutout at the front of the mezzanine.
  const dx=.73,dz=.684,steps=16,run=.3;
  const stair=(s,w,h)=>[469.7+dx*s-dz*w,h,1838.1+dz*s+dx*w];
  for(let i=0;i<steps;i++){
    const s=(i-steps)*run,top=floor+(upper-floor)*(i+1)/steps;
    const a=stair(s,-1.12,top),b=stair(s,1.12,top),c=stair(s+run,1.12,top),d=stair(s+run,-1.12,top);
    out.solid.quad(a,b,c,d,FASCIA);
    out.solid.quad(b,a,stair(s,-1.12,top-(upper-floor)/steps),stair(s,1.12,top-(upper-floor)/steps),BEAM);
  }
  for(const w of [-1.15,1.15])out.steel.beam(stair(-steps*run,w,floor+.94),stair(0,w,upper+.94),.075,RAIL);
  miniPark(out,floor);bottle(out,upper);glove(out,upper);
  return {glove:{x:FAN_LOT.glove[0],z:FAN_LOT.glove[1]},fanLot:{floor,upper}};
}
