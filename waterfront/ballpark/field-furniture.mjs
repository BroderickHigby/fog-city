import { rgb } from './geometry.mjs';
import { FIELD, toWorld } from './plan.mjs';

// Roof strips along the two field edges, read from the 2025 city aerial.
export const DUGOUTS = Object.freeze([
  { a:[330.6,1881.0], b:[348.1,1865.1], toward:1 },
  { a:[330.3,1922.0], b:[349.9,1934.0], toward:-1 },
]);
const GREEN=rgb(0x263e35), DARK=rgb(0x172920), WOOD=rgb(0x9a7050);
const FRAME=rgb(0x61736f), TOP=rgb(0x3c443f), BAG=rgb(0xe2dccc);

function dugout(out,detail,y,{a,b,toward}) {
  const len=Math.hypot(b[0]-a[0],b[1]-a[1]),dx=(b[0]-a[0])/len,dz=(b[1]-a[1])/len;
  const pt=(t,s,h)=>[a[0]+dx*t-toward*dz*s,y+h,a[1]+dz*t+toward*dx*s];
  const wall=(builder,s0,s1,depth,lo,hi,col)=>{
    const A=pt(s0,depth,lo), B=pt(s1,depth,lo), C=pt(s1,depth,hi), D=pt(s0,depth,hi);
    builder.quad(A,B,C,D,col);builder.quad(D,C,B,A,col);
  };
  const section=(builder,start,end,depth,width,lo,hi,tint)=>{
    const [x,,z]=pt((start+end)/2,depth,(lo+hi)/2);
    builder.box(x,z,Math.atan2(dx,-dz),end-start,width,y+lo,y+hi,tint,{bottom:true});
  };
  section(out.solid,0,len,.05,3.35,1.83,2.16,TOP);
  section(out.steel,0,len,1.74,.2,1.77,2.08,GREEN);
  wall(out.solid,0,len,-1.6,.01,1.85,DARK);
  section(out.solid,.45,len-.45,-.64,.62,.36,.53,WOOD);
  wall(out.solid,.45,len-.45,-.88,.5,1.08,WOOD);
  for(const t of [.09,len*.34,len*.67,len-.09]){
    out.steel.beam(pt(t,1.53,0),pt(t,1.53,1.83),.08,FRAME);
    out.steel.beam(pt(t,-1.56,1.79),pt(t,1.62,1.79),.13,GREEN);
  }
  // Low padded field railing leaves the ends open for steps onto the dirt.
  section(out.solid,2.35,len-2.35,2.04,.19,.79,.91,GREEN);
  for(let t=2.5;t<len-1.85;t+=2.3) detail.steel.beam(pt(t,2.04,0),pt(t,2.04,.82),.059,FRAME);
  for(const t of [4.1,len*.52,len-4.1]){
    const [x,,z]=pt(t,-.8,0);
    out.solid.cylinder(x,z,.3,.29,y+.55,y+1.12,10,rgb(0xb85e38));
    out.solid.cylinder(x,z,.31,.31,y+1.1,y+1.15,10,BAG);
  }
}

export function fieldFurniture(out,detail,y) {
  for(const spec of DUGOUTS)dugout(out,detail,y,spec);
  const d=FIELD.basePathM/Math.SQRT2;
  for(const [u,v] of [[d,d],[2*d,0],[d,-d]]) {
    const [x,z]=toWorld(u,v);
    out.solid.box(x,z,.857,.457,.457,y+.01,y+.077,BAG);
  }
  // The mound is about ten inches above field level. Its dirt remains continuous with the photocorrected field.
  const [mx,mz]=toWorld(FIELD.moundM-.46,0);
  const rings=[[FIELD.moundCircleM,.012],[2.21,.095],[1.64,.19],[1.04,.246],[.55,.254]];
  const faces=24, col=rgb(0xaa7959);
  function p(j,r,h) {return [mx+r*Math.cos(j*2*Math.PI/faces),y+h,mz+r*Math.sin(j*2*Math.PI/faces)];}
  for(let i=0;i<rings.length-1;i++)for(let j=0;j<faces;j++)
    out.solid.quad(p(j,...rings[i]),p(j,...rings[i+1]),p(j+1,...rings[i+1]),p(j+1,...rings[i]),col);
  for(let j=0;j<faces;j++)out.solid.tri(p(j,...rings.at(-1)),[mx,y+.254,mz],p(j+1,...rings.at(-1)),col);
  const [x,z]=toWorld(FIELD.moundM,0);
  out.solid.box(x,z,1.5,.152,.610,y+.252,y+.272,BAG);
}
