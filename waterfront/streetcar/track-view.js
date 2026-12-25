// The drawn track: one merged mesh for the concrete trackway slab, the flangeway grooves and
// rail heads of every track (two running tracks and two crossovers), the bumpers and the
// Washington St boarding island; one merged mesh for the overhead line (bracket-arm poles
// west of the southbound track, hangers and the contact wires). Two draw calls in all.
//
// Every height comes from alignment.railTop(a, d), the same function the simulation uses
// for the cars' wheels, so the cars stand on the rails that are drawn.
import * as T from 'three';
import {LAYOUT,SPEC} from './layout.mjs';
import {pathAt} from './alignment.mjs';
import {spendLists} from '../spent-lists.mjs';

// The rail head is steel, no lighter than the paving beside it: a pale one reads as a painted line.
const COLORS={slab:'#80796b',slabSide:'#67655f',groove:'#252422',rail:'#6f6c67',bumper:'#4a4c4b',stripe:'#d8b23a',island:'#aaa69b',edge:'#e0c25a',pole:'#356787',wire:'#222423'};
const lin=hex=>{const c=new T.Color(hex);return [c.r,c.g,c.b];};
const RGB=Object.fromEntries(Object.entries(COLORS).map(([k,v])=>[k,lin(v)]));
/** Linear vertex colours, exported so tests can find the drawn rail heads. */
export const TRACK_RGB=RGB;

class Buffer{
  constructor(){this.p=[];this.c=[];}
  tri(a,b,c,col){for(const v of [a,b,c]){this.p.push(v[0],v[1],v[2]);this.c.push(col[0],col[1],col[2]);}}
  quad(a,b,c,d,col){this.tri(a,b,c,col);this.tri(a,c,d,col);}
  /** A strip between two offset curves sampled at the same stations. */
  strip(left,right,col){for(let i=1;i<left.length;i++)this.quad(left[i-1],right[i-1],right[i],left[i],col);}
  geometry(){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.p,3));
    g.setAttribute('color',new T.Float32BufferAttribute(this.c,3));
    if(this.lane)g.setAttribute('uv',new T.BufferAttribute(this.lane,2));
    g.computeVertexNormals();g.computeBoundingSphere();spendLists(this,'p','c');return g;
  }
}

/** Points along a frame range at lateral offset d(a), heights from railTop plus a lift. */
function frameLine(al,a0,a1,d,lift,step=1){
  const out=[],n=Math.max(1,Math.ceil((a1-a0)/step));
  for(let i=0;i<=n;i++){
    const a=a0+(a1-a0)*i/n,dd=typeof d==='function'?d(a):d,p=al.frameWorld(a,dd);
    out.push([p.x,al.railTop(a,dd)+lift,p.z]);
  }
  return out;
}
/** Points beside a track path, `offset` to its right, every `step` metres. */
function besideTrack(al,path,offset,lift,step=.75){
  const out=[],n=Math.max(1,Math.ceil(path.length/step));
  for(let i=0;i<=n;i++){
    const q=pathAt(path,path.length*i/n),x=q.x-q.tz*offset,z=q.z+q.tx*offset;
    const local=al.frameLocal(x,z,q.a);
    out.push([x,al.railTop(local.a,local.d)+lift,z]);
  }
  return out;
}

export function buildTrackGeometry(al,ground){
  const b=new Buffer(),top=-(SPEC.railLift-SPEC.slabLift);
  const {south,north}=LAYOUT;
  // Slab: from just under the northbound median curb to past the southbound outer rail.
  const east=SPEC.slabEast,west=LAYOUT.sb-1.62;
  const eastLine=frameLine(al,south,north,east,top),westLine=frameLine(al,south,north,west,top);
  b.strip(westLine,eastLine,RGB.slab);
  const paved=b.p.length/3;
  // Slab sides and ends down to the drawn ground.
  const down=pts=>pts.map(([x,,z])=>[x,ground(x,z)-.06,z]);
  b.strip(down(eastLine),eastLine,RGB.slabSide);
  b.strip(westLine,down(westLine),RGB.slabSide);
  for(const [line,flip] of [[[westLine[0],eastLine[0]],true],[[westLine.at(-1),eastLine.at(-1)],false]]){
    const [w,e]=line,[wd,ed]=down([w,e]);
    if(flip)b.quad(wd,ed,e,w,RGB.slabSide);else b.quad(ed,wd,w,e,RGB.slabSide);
  }
  // Rails: a dark flangeway groove inside each rail head.
  const G=SPEC.gauge/2;
  for(const track of al.tracks){
    for(const side of [-1,1]){
      const head=side*G,inner=side*(G-.04);
      b.strip(besideTrack(al,track.path,inner-side*.045,top+.002),besideTrack(al,track.path,inner,top+.002),RGB.groove);
      const h0=besideTrack(al,track.path,head-.036,.003),h1=besideTrack(al,track.path,head+.036,.003);
      b.strip(h0,h1,RGB.rail);
    }
  }
  // Bumpers: a concrete block with a yellow face at each track end.
  for(const bumper of al.bumpers){
    const sx=Math.sin(bumper.heading),cz=-Math.cos(bumper.heading),rx=-cz,rz=sx;
    const at=(f,r,y)=>[bumper.x+sx*f+rx*r,bumper.y+y,bumper.z+cz*f+rz*r];
    const box=(f0,f1,r0,r1,y0,y1,face,col)=>{
      b.quad(at(f0,r0,y0),at(f0,r1,y0),at(f0,r1,y1),at(f0,r0,y1),face);
      b.quad(at(f1,r1,y0),at(f1,r0,y0),at(f1,r0,y1),at(f1,r1,y1),col);
      b.quad(at(f0,r1,y0),at(f1,r1,y0),at(f1,r1,y1),at(f0,r1,y1),col);
      b.quad(at(f1,r0,y0),at(f0,r0,y0),at(f0,r0,y1),at(f1,r0,y1),col);
      b.quad(at(f0,r0,y1),at(f0,r1,y1),at(f1,r1,y1),at(f1,r0,y1),col);
    };
    box(-.25,.35,-1.0,1.0,-.01,.95,RGB.stripe,RGB.bumper);
  }
  // Washington St boarding island: curb height, with a yellow edge strip at the track.
  const I=LAYOUT.island,lift=top+I.height;
  const iEdge=frameLine(al,I.a0,I.a1,I.inner,lift),iInner=frameLine(al,I.a0,I.a1,I.inner-.6,lift),iOuter=frameLine(al,I.a0,I.a1,I.outer,lift);
  b.strip(iInner,iEdge,RGB.edge);
  b.strip(iOuter,iInner,RGB.island);
  const slabBase=pts=>pts.map(([x,,z])=>{const l=al.frameLocal(x,z);return [x,al.railTop(l.a,l.d)+top-.01,z];});
  b.strip(slabBase(iEdge),iEdge,RGB.slabSide);
  b.strip(iOuter,down(iOuter),RGB.slabSide);
  for(const [i,flip] of [[0,false],[iEdge.length-1,true]]){
    const e=iEdge[i],o=iOuter[i],[ed]=slabBase([e]),[od]=down([o]);
    if(flip)b.quad(ed,od,o,e,RGB.slabSide);else b.quad(od,ed,e,o,RGB.slabSide);
  }
  // Where the paving stones lie: meters across and along the trackway, zero on every other part.
  b.lane=new Float32Array(b.p.length/3*2);
  const run=(north-south)/(westLine.length-1);
  for(let v=0;v<paved;v++){
    const step=Math.floor(v/6),[d,i]=[[west,0],[east,0],[east,1],[west,0],[east,1],[west,1]][v%6];
    b.lane[v*2]=d;b.lane[v*2+1]=south+(step+i)*run;
  }
  return b;
}

/** Bracket-arm poles, hangers and contact wires over every track. */
export function buildOverheadGeometry(al){
  const b=new Buffer(),P=LAYOUT.poles;
  const tube=(a,c,r,col,sides=4)=>{
    const ax=[c[0]-a[0],c[1]-a[1],c[2]-a[2]],l=Math.hypot(...ax),u=ax.map(v=>v/l);
    const ref=Math.abs(u[1])<.9?[0,1,0]:[1,0,0];
    const v=[u[1]*ref[2]-u[2]*ref[1],u[2]*ref[0]-u[0]*ref[2],u[0]*ref[1]-u[1]*ref[0]],vl=Math.hypot(...v);
    const vv=v.map(x=>x/vl),w=[u[1]*vv[2]-u[2]*vv[1],u[2]*vv[0]-u[0]*vv[2],u[0]*vv[1]-u[1]*vv[0]];
    const ring=(o,k)=>{const t=2*Math.PI*k/sides;return [0,1,2].map(i=>o[i]+r*(vv[i]*Math.cos(t)+w[i]*Math.sin(t)));};
    for(let k=0;k<sides;k++)b.quad(ring(a,k),ring(a,k+1),ring(c,k+1),ring(c,k),col);
  };
  for(const pole of al.poles){
    const base=[pole.x,pole.y,pole.z],topY=pole.y+P.arm+.35;
    tube(base,[pole.x,topY,pole.z],.13,RGB.pole,8);
    // The arm reaches east over both tracks; hangers drop to each wire.
    const reach=LAYOUT.nb+.65-pole.d,end=al.frameWorld(pole.a,pole.d+reach);
    const armY=pole.y+P.arm;
    tube([pole.x,armY,pole.z],[end.x,armY,end.z],.05,RGB.pole,6);
    tube([pole.x,armY+.5,pole.z],[end.x+(pole.x-end.x)*.55,armY,end.z+(pole.z-end.z)*.55],.022,RGB.pole,4);
    for(const d of [LAYOUT.nb,LAYOUT.sb]){
      const h=al.frameWorld(pole.a,d),y=al.railTop(pole.a,d)+P.wire;
      tube([h.x,armY,h.z],[h.x,y,h.z],.012,RGB.wire,4);
    }
  }
  for(const track of al.tracks){
    const path=track.path,n=Math.max(1,Math.ceil(path.length/2.5));
    let prev=null;
    for(let i=0;i<=n;i++){
      const q=pathAt(path,path.length*i/n),p=[q.x,al.railTop(q.a,q.d)+P.wire,q.z];
      if(prev)tube(prev,p,.012,RGB.wire,3);
      prev=p;
    }
  }
  return b;
}
