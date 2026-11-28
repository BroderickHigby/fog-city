// Track geometry for the F line block in front of the Ferry Building. Pure and deterministic:
// the same roads, stops and ground give the same tracks, paths and rail heights everywhere.
//
// buildAlignment(roads, muni, ground) returns
//   tracks      physical track centre lines (two running tracks, two crossovers) for drawing
//   legs.nb     a car's path from the Ferry Building terminal to the Washington St terminal
//   legs.sb     the reverse trip; each leg ends where the other starts, facing the other way
//   railTop(a,d)  rail-top height at reference distance a and lateral offset d, used by the
//               drawn rails, the trackway slab, the car's wheels and the simulation alike
//   stops, island, poles, bumpers, blocks (interlocking), reference (the frame)
import {LAYOUT,SPEC} from './layout.mjs';

const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
/** Compass heading of a tangent (radians clockwise from north, north is -z). */
export const headingOf=(tx,tz)=>Math.atan2(tx,-tz);
const rotate=(x,z,a)=>[x*Math.cos(a)-z*Math.sin(a),x*Math.sin(a)+z*Math.cos(a)];

/**
 * A polyline with circular fillets at its interior vertices, sampled every `step` metres:
 * {x[], z[], tx[], tz[], a[], length}. Fillet tangent lengths are capped at 45 % of each
 * neighbouring segment so short jogs stay straight-ish rather than overlapping.
 */
export function filletedLine(points,radius,step=.25){
  const prims=[];
  let start=points[0];
  for(let i=1;i<points.length-1;i++){
    const [ax,az]=points[i-1],[bx,bz]=points[i],[cx,cz]=points[i+1];
    const l1=Math.hypot(bx-ax,bz-az),l2=Math.hypot(cx-bx,cz-bz);
    const ux=(bx-ax)/l1,uz=(bz-az)/l1,vx=(cx-bx)/l2,vz=(cz-bz)/l2;
    const theta=Math.atan2(ux*vz-uz*vx,ux*vx+uz*vz);
    if(Math.abs(theta)<1e-6)continue;
    const t=Math.min(radius*Math.tan(Math.abs(theta)/2),l1*.45,l2*.45),r=t/Math.tan(Math.abs(theta)/2);
    const p1=[bx-ux*t,bz-uz*t],p2=[bx+vx*t,bz+vz*t];
    prims.push({kind:'line',a:start,b:p1,length:Math.hypot(p1[0]-start[0],p1[1]-start[1])});
    const sign=Math.sign(theta),[px,pz]=rotate(ux,uz,sign*Math.PI/2);
    prims.push({kind:'arc',p1,u:[ux,uz],c:[p1[0]+px*r,p1[1]+pz*r],sign,r,length:r*Math.abs(theta)});
    start=p2;
  }
  prims.push({kind:'line',a:start,b:points.at(-1),length:Math.hypot(points.at(-1)[0]-start[0],points.at(-1)[1]-start[1])});
  const total=prims.reduce((s,p)=>s+p.length,0),n=Math.ceil(total/step)+1;
  const out={x:new Float64Array(n),z:new Float64Array(n),tx:new Float64Array(n),tz:new Float64Array(n),a:new Float64Array(n),length:total};
  let k=0,base=0;
  for(let i=0;i<n;i++){
    const a=Math.min(total,i*total/(n-1));
    while(k<prims.length-1&&a>base+prims[k].length){base+=prims[k].length;k++;}
    const p=prims[k],u=clamp(a-base,0,p.length);
    if(p.kind==='line'){
      const f=p.length?u/p.length:0,dx=p.b[0]-p.a[0],dz=p.b[1]-p.a[1],l=Math.hypot(dx,dz)||1;
      out.x[i]=p.a[0]+dx*f;out.z[i]=p.a[1]+dz*f;out.tx[i]=dx/l;out.tz[i]=dz/l;
    }else{
      const phi=p.sign*u/p.r,[rx,rz]=rotate(p.p1[0]-p.c[0],p.p1[1]-p.c[1],phi),[tx,tz]=rotate(p.u[0],p.u[1],phi);
      out.x[i]=p.c[0]+rx;out.z[i]=p.c[1]+rz;out.tx[i]=tx;out.tz[i]=tz;
    }
    out.a[i]=a;
  }
  return out;
}

/** Reference frame point at distance a (linear between samples). */
export function framePoint(ref,a){
  const n=ref.a.length,f=clamp(a/ref.length,0,1)*(n-1),i=Math.min(n-2,Math.floor(f)),t=f-i;
  const tx=ref.tx[i]+(ref.tx[i+1]-ref.tx[i])*t,tz=ref.tz[i]+(ref.tz[i+1]-ref.tz[i])*t,l=Math.hypot(tx,tz)||1;
  return {x:ref.x[i]+(ref.x[i+1]-ref.x[i])*t,z:ref.z[i]+(ref.z[i+1]-ref.z[i])*t,tx:tx/l,tz:tz/l};
}
/** World point at (a, d): d is positive to the right of the reference direction. */
export function frameWorld(ref,a,d){
  const p=framePoint(ref,a);
  return {x:p.x-p.tz*d,z:p.z+p.tx*d,tx:p.tx,tz:p.tz};
}
/** (a, d) of a world point, searching near a hint (or the whole line). */
export function frameLocal(ref,x,z,hint){
  const n=ref.a.length,step=ref.length/(n-1);
  let lo=0,hi=n-1;
  if(hint!==undefined){lo=Math.max(0,Math.floor((hint-30)/step));hi=Math.min(n-1,Math.ceil((hint+30)/step));}
  let best=Infinity,bi=lo;
  for(let i=lo;i<=hi;i+=4){const d=(ref.x[i]-x)**2+(ref.z[i]-z)**2;if(d<best){best=d;bi=i;}}
  let a=ref.a[bi];
  for(let it=0;it<4;it++){
    const p=framePoint(ref,a);
    a=clamp(a+(x-p.x)*p.tx+(z-p.z)*p.tz,0,ref.length);
  }
  const p=framePoint(ref,a);
  return {a,d:(x-p.x)*-p.tz+(z-p.z)*p.tx};
}

/** Lateral offset of a crossover at fraction t (0 at its south end on nb, 1 at its north end on sb). */
export function crossoverOffset(t){
  const f=clamp(t,0,1);
  return LAYOUT.nb+(LAYOUT.sb-LAYOUT.nb)*(1-Math.cos(Math.PI*f))/2;
}

/**
 * A path along the frame from a0 to a1 (either direction) with offset d(a), resampled by its
 * own arc length: {x,z,tx,tz,a,d,s,length} arrays. Tangents are central differences of the
 * drawn curve, so S-curves turn the car exactly as the rails do.
 */
export function framePath(ref,a0,a1,offset,step=.25){
  const dir=Math.sign(a1-a0),n=Math.ceil(Math.abs(a1-a0)/step)+1;
  const x=new Float64Array(n),z=new Float64Array(n),as=new Float64Array(n),ds=new Float64Array(n),s=new Float64Array(n);
  for(let i=0;i<n;i++){
    const a=a0+(a1-a0)*i/(n-1),d=offset(a),p=frameWorld(ref,a,d);
    x[i]=p.x;z[i]=p.z;as[i]=a;ds[i]=d;
    if(i)s[i]=s[i-1]+Math.hypot(x[i]-x[i-1],z[i]-z[i-1]);
  }
  const tx=new Float64Array(n),tz=new Float64Array(n);
  for(let i=0;i<n;i++){
    const i0=Math.max(0,i-1),i1=Math.min(n-1,i+1),dx=x[i1]-x[i0],dz=z[i1]-z[i0],l=Math.hypot(dx,dz)||1;
    tx[i]=dx/l;tz[i]=dz/l;
  }
  return {x,z,tx,tz,a:as,d:ds,s,length:s[n-1],dir};
}
function index(path,s){
  const n=path.s.length;
  if(s<=0)return [0,0];
  if(s>=path.length)return [n-2,1];
  let lo=0,hi=n-1;
  while(hi-lo>1){const m=(lo+hi)>>1;if(path.s[m]<=s)lo=m;else hi=m;}
  const seg=path.s[hi]-path.s[lo];
  return [lo,seg>0?(s-path.s[lo])/seg:0];
}
/** Point on a path at arc length s (clamped): position, unit tangent, heading, frame (a, d). */
export function pathAt(path,s){
  const [i,t]=index(path,s),j=i+1;
  const tx=path.tx[i]+(path.tx[j]-path.tx[i])*t,tz=path.tz[i]+(path.tz[j]-path.tz[i])*t,l=Math.hypot(tx,tz)||1;
  return {x:path.x[i]+(path.x[j]-path.x[i])*t,z:path.z[i]+(path.z[j]-path.z[i])*t,tx:tx/l,tz:tz/l,heading:headingOf(tx/l,tz/l),
    a:path.a[i]+(path.a[j]-path.a[i])*t,d:path.d[i]+(path.d[j]-path.d[i])*t,s:clamp(s,0,path.length)};
}
/** Arc length on a path where its frame distance first reaches a. */
export function pathS(path,a){
  const n=path.a.length;
  for(let i=1;i<n;i++){
    const a0=path.a[i-1],a1=path.a[i];
    if((a-a0)*(a-a1)<=0){const f=a1===a0?0:(a-a0)/(a1-a0);return path.s[i-1]+(path.s[i]-path.s[i-1])*f;}
  }
  return path.dir*(a-path.a[0])<0?0:path.length;
}

/**
 * Smoothed rail-top heights over the block, on a grid aligned to the frame. The drawn
 * ground is averaged over a 7 m by 3 m window, so rails stay straight across small mesh
 * facets but follow every real grade. Returns railTop(a, d).
 */
function railSurface(ref,ground){
  const A0=LAYOUT.south-12,A1=LAYOUT.north+12,D0=-22,D1=-7,step=1;
  const na=Math.round((A1-A0)/step)+1,nd=Math.round((D1-D0)/step)+1,raw=new Float64Array(na*nd);
  for(let i=0;i<na;i++)for(let j=0;j<nd;j++){const p=frameWorld(ref,A0+i*step,D0+j*step);raw[i*nd+j]=ground(p.x,p.z);}
  const smooth=new Float64Array(na*nd);
  for(let i=0;i<na;i++)for(let j=0;j<nd;j++){
    let sum=0,count=0;
    for(let di=-3;di<=3;di++)for(let dj=-1;dj<=1;dj++){
      const ii=clamp(i+di,0,na-1),jj=clamp(j+dj,0,nd-1);sum+=raw[ii*nd+jj];count++;
    }
    smooth[i*nd+j]=sum/count;
  }
  return function railTop(a,d){
    const fi=clamp((a-A0)/step,0,na-1.000001),fj=clamp((d-D0)/step,0,nd-1.000001);
    const i=Math.floor(fi),j=Math.floor(fj),u=fi-i,v=fj-j;
    const h=smooth[i*nd+j]*(1-u)*(1-v)+smooth[(i+1)*nd+j]*u*(1-v)+smooth[i*nd+j+1]*(1-u)*v+smooth[(i+1)*nd+j+1]*u*v;
    return h+SPEC.railLift;
  };
}

/**
 * The edge's centreline up to its last vertex within 10 m past `end`, then straight on for
 * 20 m. The DataSF line turns 40 degrees into the Washington St node after a = 397; that jog
 * belongs to the junction, not to the median, so it must not bend the tracks.
 */
export function referencePoints(points,end){
  const out=[points[0]];let length=0;
  for(let i=1;i<points.length;i++){
    length+=Math.hypot(points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]);
    if(length>end+10)break;
    out.push(points[i]);
  }
  const [ax,az]=out.at(-2),[bx,bz]=out.at(-1),l=Math.hypot(bx-ax,bz-az);
  out.push([bx+(bx-ax)/l*20,bz+(bz-az)/l*20]);
  return out;
}

/** Distance along the frame of an SFMTA stop, and its lateral offset. */
function stopFrame(ref,muni,id){
  const stop=muni?.stops?.find(s=>s.id===id);
  if(!stop)return null;
  const {a,d}=frameLocal(ref,stop.x,stop.z);
  return {id,a,d,x:stop.x,z:stop.z,on:stop.on,at:stop.at,routes:stop.routes};
}

export function buildAlignment(roads,muni,ground){
  const edge=roads.edges.find(e=>e.id===LAYOUT.edge);
  if(!edge)throw Error('Streetcar reference edge '+LAYOUT.edge+' is missing from roads.json');
  const ref=filletedLine(referencePoints(edge.points,LAYOUT.north),LAYOUT.fillet);
  const {south,north,nb,sb,crossoverLength:L}=LAYOUT,{south:xs,north:xn}=LAYOUT.crossovers;
  const railTop=railSurface(ref,ground);
  const constant=d=>()=>d;
  const diagonal=x0=>a=>crossoverOffset((a-x0)/L);
  const tracks=[
    {id:'nb',kind:'running',path:framePath(ref,south,north,constant(nb))},
    {id:'sb',kind:'running',path:framePath(ref,south,north,constant(sb))},
    {id:'crossover-south',kind:'crossover',path:framePath(ref,xs,xs+L,diagonal(xs))},
    {id:'crossover-north',kind:'crossover',path:framePath(ref,xn,xn+L,diagonal(xn))},
  ];
  // Leg paths run bumper to bumper over the tracks the car actually uses.
  const nbOffset=a=>a<xn?nb:a>xn+L?sb:crossoverOffset((a-xn)/L);
  const sbOffset=a=>a>xs+L?sb:a<xs?nb:crossoverOffset((a-xs)/L);
  const legs={};
  const ts=LAYOUT.terminals;
  for(const [id,a0,a1,offset,startA,endA,crossA,next] of [
    ['nb',south,north,nbOffset,ts.south.a,ts.north.a,[xn,xn+L],'sb'],
    ['sb',north,south,sbOffset,ts.north.a,ts.south.a,[xs+L,xs],'nb'],
  ]){
    const path=framePath(ref,a0,a1,offset);
    legs[id]={id,next,path,s0:pathS(path,startA),s1:pathS(path,endA),crossover:[pathS(path,crossA[0]),pathS(path,crossA[1])],
      start:id==='nb'?ts.south:ts.north,end:id==='nb'?ts.north:ts.south,destination:id==='nb'?ts.north.name:ts.south.name};
  }
  // Interlocking: a car may enter its terminal crossover only while no other car is using it
  // (see service.mjs). The diagonal stays a car width plus 0.36 m clear of the track it
  // leaves for its first `foul` metres (8 of 32), then fouls it.
  const foul=L*Math.acos(2*(SPEC.car.width+.36)/(nb-sb)-1)/Math.PI;
  const blocks={
    north:{entry:{leg:'nb',s:pathS(legs.nb.path,xn)-.5},clear:{leg:'sb',a:xn+foul-1}},
    south:{entry:{leg:'sb',s:pathS(legs.sb.path,xs+L)-.5},clear:{leg:'nb',a:xs+L-foul+1}},
  };
  const stops={
    south:{...ts.south,source:ts.south.stops.map(id=>stopFrame(ref,muni,id)).filter(Boolean)},
    north:{...ts.north,source:ts.north.stops.map(id=>stopFrame(ref,muni,id)).filter(Boolean)},
  };
  const P=LAYOUT.poles,poles=[];
  for(const a of P.at){
    const inIsland=a>LAYOUT.island.a0-1&&a<LAYOUT.island.a1+1;
    const d=inIsland?LAYOUT.island.outer-.45:P.offset;
    const p=frameWorld(ref,a,d);
    poles.push({a,d,x:p.x,z:p.z,y:railTop(a,d)-SPEC.railLift,heading:headingOf(p.tx,p.tz)});
  }
  const bumpers=[];
  for(const [a,d,dir] of [[south,nb,-1],[south,sb,-1],[north,nb,1],[north,sb,1]]){
    const p=frameWorld(ref,a,d);bumpers.push({a,d,x:p.x,z:p.z,dir,heading:headingOf(p.tx*dir,p.tz*dir),y:railTop(a,d)});
  }
  // Fixed obstacles for the cab: the overhead poles and the bumpers (two circles each).
  const fixtures=[...poles.map(p=>({x:p.x,z:p.z,r:.16,person:false})),
    ...bumpers.flatMap(b=>{const rx=Math.cos(b.heading),rz=Math.sin(b.heading);return [-.55,.55].map(o=>({x:b.x+rx*o,z:b.z+rz*o,r:.5,person:false}));})];
  return {ref,tracks,legs,blocks,stops,island:LAYOUT.island,poles,bumpers,fixtures,railTop,edge:edge.id,
    frameWorld:(a,d)=>frameWorld(ref,a,d),frameLocal:(x,z,hint)=>frameLocal(ref,x,z,hint)};
}
