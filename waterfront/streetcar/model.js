// An original, modestly detailed double-ended streetcar in the shape of a 1940s PCC car:
// rounded "bullnose" ends with a raked three-pane windshield, a destination sign and one
// centre headlight at each end, folding doors at the front right and centre of each side
// (so the layout is the same whichever end leads), trucks, skirts and two trolley poles.
// The livery is a restrained fictional cream over green with a thin gold belt stripe.
//
// Model frame: forward is -z (the renderer sets rotation.y = -heading), right +x, up +y;
// the origin is the rail top under the car centre. Every part is in the travel frame, so a
// car that changes ends is drawn by turning the model, and the leading end always has the
// lit headlight, the lowered front pole and the raised rear pole.
//
// buildCarParts() returns plain vertex arrays per material: paint, glass, metal, lights,
// one door leaf (instanced per door) and the sign quad. No textures except the sign text.
// Each doorway is an open hole in the skin (the leaves close it); the passenger cabin behind
// the glass (floor, step wells, lining, seats, rails, riders) is cabin/ (see cabin/README.md).
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {SPEC,LAYOUT} from './layout.mjs';

// The layout is drawn for a 14 m body and stretched along the car to the real body length.
const C=SPEC.car,HW=C.width/2,LB=C.length-.30,HL=LB/2,K=LB/14,END=1.65*K,STRAIGHT=HL-END;
export {HW,HL,STRAIGHT};
export const DOOR_TOP=2.24,DOOR_BOTTOM=.42,DOOR_WIDTH=1.2*K;
/** Door openings in the travel frame: [z0, z1, side]; front right and centre on each side. */
export const DOORS=Object.freeze([[-5.30*K,-4.10*K,1],[-.62*K,.62*K,1],[-.62*K,.62*K,-1],[4.10*K,5.30*K,-1]]);
export const SIDE_WINDOWS=Object.freeze({
  1:[[-4.10*K,-.62*K,3],[.62*K,5.30*K,4]],
  [-1]:[[-5.30*K,-.62*K,4],[.62*K,4.10*K,3]],
});
export const PILLAR=.13;
export const PROFILE=[[.985,.42],[1,.70],[1,1.22],[1,1.30],[.995,1.42],[.985,2.24],[.975,2.42],[.95,2.62],[.88,2.80],[.74,2.94],[.52,3.03],[.26,3.065],[0,3.07]];
export const BANDS={skirt:.70,belt:1.22,stripe:1.30,sill:1.42,head:2.24,letter:2.42,roof:2.62};

function linear(hex){const c=new T.Color(hex);return [c.r,c.g,c.b];}
export const LIVERY=Object.freeze({
  cream:linear('#e4d8b9'),green:linear('#2e5a45'),skirt:linear('#22432f'),stripe:linear('#a6874a'),
  roof:linear('#8a8c86'),opening:linear('#151716'),black:linear('#1b1c1c'),steel:linear('#73756f'),wheel:linear('#2b2a28'),
  headlight:linear('#fff3d6'),lamp:linear('#f6ecd2'),tail:linear('#ff2a1a'),marker:linear('#ffb347'),glass:linear('#26343a'),leafGlass:linear('#4b5d63'),
});

export class Mesh{
  constructor(){this.p=[];this.n=[];this.c=[];}
  vertex(p,n,c){this.p.push(p[0],p[1],p[2]);this.n.push(n[0],n[1],n[2]);this.c.push(c[0],c[1],c[2]);}
  /** Quad a-b-c-d (counter-clockwise seen from outside) with per-vertex normals. */
  quad(a,b,c,d,color,na,nb,nc,nd){
    const n=na??faceNormal(a,b,c);
    this.vertex(a,na??n,color);this.vertex(b,nb??n,color);this.vertex(c,nc??n,color);
    this.vertex(a,na??n,color);this.vertex(c,nc??n,color);this.vertex(d,nd??n,color);
  }
  box(cx,cy,cz,sx,sy,sz,color){
    const x0=cx-sx/2,x1=cx+sx/2,y0=cy-sy/2,y1=cy+sy/2,z0=cz-sz/2,z1=cz+sz/2;
    this.quad([x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1],color);
    this.quad([x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[x1,y1,z0],color);
    this.quad([x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[x1,y1,z1],color);
    this.quad([x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0],color);
    this.quad([x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[x0,y1,z0],color);
    this.quad([x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1],color);
  }
  /** Cylinder between two points, `sides` facets, capped. */
  cylinder(a,b,r,sides,color,caps=true){
    const ax=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],l=Math.hypot(...ax),u=ax.map(v=>v/l);
    const ref=Math.abs(u[1])<.9?[0,1,0]:[1,0,0],v=norm(cross(u,ref)),w=cross(u,v);
    const ring=(o,k)=>{const t=2*Math.PI*k/sides,cs=Math.cos(t),sn=Math.sin(t);return [o[0]+r*(v[0]*cs+w[0]*sn),o[1]+r*(v[1]*cs+w[1]*sn),o[2]+r*(v[2]*cs+w[2]*sn)];};
    const nrm=k=>{const t=2*Math.PI*k/sides;return [v[0]*Math.cos(t)+w[0]*Math.sin(t),v[1]*Math.cos(t)+w[1]*Math.sin(t),v[2]*Math.cos(t)+w[2]*Math.sin(t)];};
    for(let k=0;k<sides;k++){
      this.quad(ring(a,k),ring(a,k+1),ring(b,k+1),ring(b,k),color,nrm(k),nrm(k+1),nrm(k+1),nrm(k));
      if(caps){
        const nb=u,na=u.map(x=>-x);
        this.vertex(b,nb,color);this.vertex(ring(b,k),nb,color);this.vertex(ring(b,k+1),nb,color);
        this.vertex(a,na,color);this.vertex(ring(a,k+1),na,color);this.vertex(ring(a,k),na,color);
      }
    }
  }
  geometry(){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.p,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(this.n,3));
    g.setAttribute('color',new T.Float32BufferAttribute(this.c,3));
    g.computeBoundingSphere();return g;
  }
  get triangles(){return this.p.length/9;}
}
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>{const l=Math.hypot(...a)||1;return a.map(v=>v/l);};
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const faceNormal=(a,b,c)=>norm(cross(sub(b,a),sub(c,a)));

// Plan taper of the ends and the windshield rake.
export const endFraction=z=>Math.max(0,(Math.abs(z)-STRAIGHT)/END);
export const widthFactor=z=>1-.42*endFraction(z)**2.3;
const rake=(y,t)=>.30*Math.max(0,Math.min(1,(y-BANDS.sill)/1.65))**1.2*t**3;
export function bodyPoint(z,j,side){
  const [u,y]=PROFILE[j],t=endFraction(z);
  return [side*u*HW*widthFactor(z),y,z-Math.sign(z)*rake(y,t)];
}

/** Station positions: window, pillar and door edges on both sides, plus the end tapers. */
export function stations(){
  const zs=new Set([-HL,HL,-STRAIGHT,STRAIGHT]);
  for(const [z0,z1] of DOORS){zs.add(z0);zs.add(z1);}
  for(const side of [1,-1])for(const [z0,z1,n] of SIDE_WINDOWS[side]){
    const w=(z1-z0-(n+1)*PILLAR)/n;
    for(let k=0;k<n;k++){const a=z0+PILLAR+k*(w+PILLAR);zs.add(+a.toFixed(4));zs.add(+(a+w).toFixed(4));}
  }
  for(const t of [.12,.25,.38,.50,.56,.66,.76,.85,.92,.97])for(const s of [-1,1])zs.add(s*(STRAIGHT+t*END));
  for(let z=-STRAIGHT;z<STRAIGHT;z+=.9*K)zs.add(+z.toFixed(4));
  return [...zs].sort((a,b)=>a-b);
}
/** True inside a door opening (z between its jambs, below the door head). */
export const inDoorway=(zc,yc,side)=>yc<DOOR_TOP&&DOORS.some(([a,b,s])=>s===side&&zc>a&&zc<b);
export function sideColor(zc,yc,side){
  // A doorway is a real opening: no skin (the leaves close it; cabin/ draws its sill, steps and jambs).
  if(inDoorway(zc,yc,side))return null;
  if(yc<BANDS.skirt)return LIVERY.skirt;
  if(yc<BANDS.belt)return LIVERY.green;
  if(yc<BANDS.stripe)return LIVERY.stripe;
  if(yc<BANDS.sill)return LIVERY.cream;
  if(yc<BANDS.head){
    const t=endFraction(zc);
    if(t>0)return t>.50&&t<.56?LIVERY.cream:'glass';
    for(const [z0,z1,n] of SIDE_WINDOWS[side]){
      if(zc<z0||zc>z1)continue;
      const w=(z1-z0-(n+1)*PILLAR)/n,u=zc-z0;
      for(let k=0;k<n;k++){const a=PILLAR+k*(w+PILLAR);if(u>a&&u<a+w)return 'glass';}
    }
    return LIVERY.cream;
  }
  if(yc<BANDS.roof)return LIVERY.cream;
  return LIVERY.roof;
}

export function buildCarParts(){
  const paint=new Mesh(),glass=new Mesh(),metal=new Mesh(),lights=new Mesh();
  const zs=stations(),M=PROFILE.length;
  // Smooth normals from the grid (central differences across stations and profile points).
  for(const side of [1,-1]){
    const grid=zs.map(z=>PROFILE.map((_,j)=>bodyPoint(z,j,side)));
    const normal=(i,j)=>{
      const i0=Math.max(0,i-1),i1=Math.min(zs.length-1,i+1),j0=Math.max(0,j-1),j1=Math.min(M-1,j+1);
      const du=sub(grid[i1][j],grid[i0][j]),dv=sub(grid[i][j1],grid[i][j0]);
      let n=norm(cross(dv,du));
      if(side<0)n=n.map(v=>-v);
      return n;
    };
    for(let i=0;i<zs.length-1;i++)for(let j=0;j<M-1;j++){
      const a=grid[i][j],b=grid[i+1][j],c=grid[i+1][j+1],d=grid[i][j+1];
      const zc=(zs[i]+zs[i+1])/2,yc=(PROFILE[j][1]+PROFILE[j+1][1])/2,color=sideColor(zc,yc,side);
      if(color===null)continue;
      const target=color==='glass'?glass:paint,col=color==='glass'?LIVERY.glass:color;
      const ns=[normal(i,j),normal(i+1,j),normal(i+1,j+1),normal(i,j+1)];
      // Wound so the face normal points out of the body on both sides.
      if(side>0)target.quad(b,a,d,c,col,ns[1],ns[0],ns[3],ns[2]);
      else target.quad(a,b,c,d,col,ns[0],ns[1],ns[2],ns[3]);
    }
  }
  // End faces: horizontal strips between the two sides' last profile ring.
  for(const end of [-1,1]){
    const z=end*HL;
    for(let j=0;j<M-1;j++){
      const r0=bodyPoint(z,j,1),r1=bodyPoint(z,j+1,1),l0=bodyPoint(z,j,-1),l1=bodyPoint(z,j+1,-1);
      const yc=(PROFILE[j][1]+PROFILE[j+1][1])/2;
      let color=yc<BANDS.skirt?LIVERY.skirt:yc<BANDS.belt?LIVERY.green:yc<BANDS.stripe?LIVERY.stripe:yc<BANDS.sill?LIVERY.cream:yc<BANDS.head?'glass':yc<BANDS.roof?LIVERY.cream:LIVERY.roof;
      const target=color==='glass'?glass:paint,col=color==='glass'?LIVERY.glass:color;
      if(end<0)target.quad(r0,l0,l1,r1,col);else target.quad(l0,r0,r1,l1,col);
    }
    // Centre windshield mullions, anticlimber, headlight or tail lights, number box.
    const ze=end*(HL+.002);
    for(const x of [-.42,.42])paint.box(x,(BANDS.sill+BANDS.head)/2,end*(HL-rake(1.83,1)+.01),.07,BANDS.head-BANDS.sill,.04,LIVERY.cream);
    metal.box(0,.60,end*(HL+.07),1.55,.16,.18,LIVERY.steel);
    metal.box(0,.47,end*(HL-.05),1.30,.12,.22,LIVERY.black);
    // Lights: front (z<0) headlight; rear (z>0) tail lights. Markers on both ends.
    if(end<0)lights.cylinder([0,1.0,ze],[0,1.0,ze-.06],.13,14,LIVERY.headlight);
    else for(const x of [-.46,.46])lights.cylinder([x,.98,ze],[x,.98,ze+.04],.07,10,LIVERY.tail);
    for(const x of [-.58,.58])lights.cylinder([x,2.62,end*(HL-rake(2.62,1)+.005)],[x,2.62,end*(HL-rake(2.62,1)+.045)],.04,8,end<0?LIVERY.marker:LIVERY.tail);
  }
  // Cabin lamps: two strips on the roof lining over the aisle (unlit material, so they glow).
  for(const x of [-.30,.30])lights.box(x,3.012,0,.09,.022,10.4,LIVERY.lamp);
  // Roof: ventilator strip and pole bases; underbody plate.
  paint.box(0,3.10,0,.62,.08,8.6*K,LIVERY.roof);
  metal.box(0,.43,0,C.width-.12,.02,LB-1.0,LIVERY.black);
  // Trucks: wheels on the rail centres, outside frames, bolsters; equipment between trucks.
  const R=C.wheelDiameter/2,G=SPEC.gauge/2;
  for(const zt of [-C.truckCentres/2,C.truckCentres/2]){
    for(const dz of [-C.wheelbase/2,C.wheelbase/2])for(const x of [-G,G]){
      metal.cylinder([x-.05,R,zt+dz],[x+.05,R,zt+dz],R,16,LIVERY.wheel);
      metal.cylinder([x-(x>0?-.055:.055),R,zt+dz],[x+(x>0?.075:-.075),R,zt+dz],R*.42,10,LIVERY.steel);
    }
    for(const x of [-.93,.93])metal.box(x,.42,zt,.10,.26,C.wheelbase+.55,LIVERY.black);
    metal.box(0,.50,zt,1.95,.18,.40,LIVERY.black);
    metal.box(0,.40,zt,.55,.32,.85,LIVERY.black);
  }
  metal.box(0,.55,0,1.7,.26,3.6*K,LIVERY.black);
  // Trolley poles: the rear raised to the wire, the front lowered along the roof.
  const roof=3.12,wireRise=LAYOUT.poles.wire-roof;
  for(const end of [-1,1]){
    const zb=end*5.55*K;
    metal.box(0,roof+.06,zb,.42,.12,.55,LIVERY.black);
    if(end>0){
      const len=4.7,rise=wireRise-.18,run=Math.sqrt(len*len-rise*rise);
      metal.cylinder([0,roof+.16,zb],[0,roof+.16+rise,zb+run],.035,6,LIVERY.black);
      metal.box(0,roof+.16+rise+.03,zb+run,.08,.08,.32,LIVERY.steel);
    }else{
      metal.cylinder([0,roof+.16,zb],[0,roof+.22,zb+4.6],.035,6,LIVERY.black);
      metal.box(0,roof+.12,zb+4.5,.12,.10,.10,LIVERY.black);
    }
  }
  // Destination sign quad (unit plane, placed per end by index.js) and one door leaf.
  return {paint,glass,metal,lights,door:doorLeaf(),signZ:HL-rake(2.40,1)+.012,signY:2.40,signSize:[1.30,.26]};
}

/** One folding door leaf, hinge at the local origin, extending 0.6 m along +z. */
function doorLeaf(){
  const m=new Mesh(),w=DOOR_WIDTH/2,t=.035;
  const bands=[[DOOR_BOTTOM,BANDS.belt,LIVERY.green],[BANDS.belt,BANDS.stripe,LIVERY.stripe],[BANDS.stripe,1.48,LIVERY.cream],[1.48,2.14,LIVERY.leafGlass],[2.14,DOOR_TOP,LIVERY.cream]];
  for(const [y0,y1,col] of bands)m.box(0,(y0+y1)/2,w/2+.01,t,y1-y0,w-.02,col);
  m.box(0,(DOOR_BOTTOM+DOOR_TOP)/2,w-.02,t+.01,DOOR_TOP-DOOR_BOTTOM,.04,LIVERY.cream);
  return m;
}

/** A canvas texture for a roller destination sign: route letter and destination. */
export function signTexture(route,destination){
  const canvas=document.createElement('canvas');canvas.width=512;canvas.height=96;
  const g=canvas.getContext('2d');
  g.fillStyle='#0d0d0c';g.fillRect(0,0,512,96);
  g.fillStyle='#f4ead2';g.textBaseline='middle';
  g.font='bold 64px Helvetica, Arial, sans-serif';g.textAlign='center';g.fillText(route,52,50);
  g.fillRect(100,14,3,68);
  g.font='bold 42px Helvetica, Arial, sans-serif';g.textAlign='left';
  const text=destination.toUpperCase();let size=42;
  while(g.measureText(text).width>384&&size>22){size-=2;g.font=`bold ${size}px Helvetica, Arial, sans-serif`;}
  g.fillText(text,118,50);
  const tex=new T.CanvasTexture(canvas);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=roleAnisotropy('prop',4);return tex;
}
