// The streetcar's passenger cabin furnishings as one vertex-coloured mesh in the car frame:
// the inside of the body shell (wainscot, wall and roof lining, end walls), the floor, a step
// well at each doorway (sill nosing, one intermediate tread), the door jambs and headers,
// thirty-six transverse seats in pairs, vertical grab rails, two ceiling rails and an operator's
// partition and console at each end. One draw call for every car (index.js instances it).
//
// The lining re-uses the body's own grid (model.js bodyPoint and stations) with the winding
// reversed, so it lies on the skin: from outside the skin is drawn, from inside the lining,
// and a face is never drawn twice from one side (no z-fighting). Glass and doorways stay open.
import * as T from 'three';
import {Mesh,PROFILE,BANDS,DOORS,DOOR_TOP,HW,HL,bodyPoint,stations,sideColor,widthFactor} from '../model.js';
import {FLOOR,STEPS,SEAT,SEATS,PLACE_X,OPERATOR_Z} from './layout.mjs';

const lin=hex=>{const c=new T.Color(hex);return [c.r,c.g,c.b];};
export const CABIN_COLORS=Object.freeze({
  wainscot:lin('#5a4634'),wall:lin('#d6ccb2'),ceiling:lin('#e6e0cf'),floor:lin('#3b3a35'),tread:lin('#55554f'),
  nosing:lin('#c7a441'),jamb:lin('#cfc5aa'),cushion:lin('#41594a'),seatBack:lin('#38503f'),frame:lin('#2a2b29'),
  rail:lin('#b9bbb5'),lamp:lin('#fff4dc'),panel:lin('#4e5a52'),console:lin('#2f3330'),
});
const C=CABIN_COLORS;
/** Vertical grab rails meet the ceiling rails at this height (car frame). */
export const RAIL_Y=FLOOR+1.85;

/** Box with orthonormal axes ax, ay, az (az = ax x ay) and sizes along them. */
function obox(m,c,ax,ay,az,sx,sy,sz,color){
  const p=(i,j,k)=>[0,1,2].map(n=>c[n]+(i-.5)*sx*ax[n]+(j-.5)*sy*ay[n]+(k-.5)*sz*az[n]);
  m.quad(p(0,0,1),p(1,0,1),p(1,1,1),p(0,1,1),color);
  m.quad(p(1,0,0),p(0,0,0),p(0,1,0),p(1,1,0),color);
  m.quad(p(1,0,1),p(1,0,0),p(1,1,0),p(1,1,1),color);
  m.quad(p(0,0,0),p(0,0,1),p(0,1,1),p(0,1,0),color);
  m.quad(p(0,1,1),p(1,1,1),p(1,1,0),p(0,1,0),color);
  m.quad(p(0,0,0),p(1,0,0),p(1,0,1),p(0,0,1),color);
}
const boxAt=(m,x0,x1,y0,y1,z0,z1,color)=>m.box((x0+x1)/2,(y0+y1)/2,(z0+z1)/2,Math.abs(x1-x0),Math.abs(y1-y0),Math.abs(z1-z0),color);

function liningColor(yc){return yc<BANDS.sill?C.wainscot:yc<BANDS.roof?C.wall:C.ceiling;}

/** The inside of the shell, from the floor up: side walls, roof and the two end walls. */
function lining(m){
  const zs=stations(),M=PROFILE.length;
  // A profile point, clipped to the floor (the shell below the floor is under the car).
  const at=(z,j,side)=>{
    const [,y]=PROFILE[j];
    if(y>=FLOOR||j===M-1)return bodyPoint(z,j,side);
    const [,y1]=PROFILE[j+1],a=bodyPoint(z,j,side),b=bodyPoint(z,j+1,side),t=(FLOOR-y)/(y1-y);
    return [a[0]+(b[0]-a[0])*t,FLOOR,a[2]+(b[2]-a[2])*t];
  };
  for(const side of [1,-1]){
    for(let i=0;i<zs.length-1;i++)for(let j=0;j<M-1;j++){
      if(PROFILE[j+1][1]<=FLOOR)continue;
      const zc=(zs[i]+zs[i+1])/2,yc=(Math.max(FLOOR,PROFILE[j][1])+PROFILE[j+1][1])/2,ext=sideColor(zc,yc,side);
      if(ext===null||ext==='glass')continue;
      const a=at(zs[i],j,side),b=at(zs[i+1],j,side),c=at(zs[i+1],j+1,side),d=at(zs[i],j+1,side);
      // Inward: the reverse of model.js's outward winding.
      if(side>0)m.quad(a,b,c,d,liningColor(yc));else m.quad(b,a,d,c,liningColor(yc));
    }
  }
  for(const end of [-1,1]){
    const z=end*HL;
    for(let j=0;j<M-1;j++){
      if(PROFILE[j+1][1]<=FLOOR)continue;
      const yc=(Math.max(FLOOR,PROFILE[j][1])+PROFILE[j+1][1])/2;
      if(yc>=BANDS.sill&&yc<BANDS.head)continue;   // the windshield
      const r0=at(z,j,1),r1=at(z,j+1,1),l0=at(z,j,-1),l1=at(z,j+1,-1);
      if(end<0)m.quad(l0,r0,r1,l1,liningColor(yc));else m.quad(r0,l0,l1,r1,liningColor(yc));
    }
  }
}

/** Floor half width at z (the ends taper in plan). */
const floorHalf=z=>HW*widthFactor(z)-.01;
/** The step well's inner edge (the floor stops here): two treads of STEPS.depth. */
const WELL_IN=HW-2*STEPS.depth;

function floor(m){
  const zs=stations().filter(z=>Math.abs(z)<HL-.02),y=FLOOR;
  for(let i=0;i<zs.length-1;i++){
    const za=zs[i],zb=zs[i+1],zc=(za+zb)/2;
    const cut=side=>DOORS.some(([a,b,s])=>s===side&&zc>a&&zc<b);
    const xa=[cut(-1)?-WELL_IN:-floorHalf(za),cut(1)?WELL_IN:floorHalf(za)],xb=[cut(-1)?-WELL_IN:-floorHalf(zb),cut(1)?WELL_IN:floorHalf(zb)];
    m.quad([xa[0],y,za],[xb[0],y,zb],[xb[1],y,zb],[xa[1],y,za],C.floor,[0,1,0],[0,1,0],[0,1,0],[0,1,0]);
  }
}

/** Sill, tread and risers, the well's sides, the jambs and the header of one doorway. */
function doorway(m,[z0,z1,side]){
  const s=side,o=HW-.015,mid=HW-STEPS.depth,low=STEPS.sill+.03,up=(STEPS.sill+.03+FLOOR)/2;
  const X=(a,b)=>[s*a,s*b];
  // Lower tread (on the underbody plate's level) with its yellow nosing at the sill.
  boxAt(m,...X(mid,o-.035),STEPS.sill-.04,low,z0+.004,z1-.004,C.tread);
  boxAt(m,...X(o-.035,o),STEPS.sill-.04,low,z0+.004,z1-.004,C.nosing);
  // Upper tread and its nosing; the riser to the floor is a quad at the well's inner edge.
  boxAt(m,...X(WELL_IN,mid-.035),low,up,z0+.004,z1-.004,C.tread);
  boxAt(m,...X(mid-.035,mid),low,up,z0+.004,z1-.004,C.nosing);
  const n=[s,0,0];
  if(s>0)m.quad([WELL_IN,up,z1],[WELL_IN,up,z0],[WELL_IN,FLOOR,z0],[WELL_IN,FLOOR,z1],C.tread,n,n,n,n);
  else m.quad([-WELL_IN,up,z0],[-WELL_IN,up,z1],[-WELL_IN,FLOOR,z1],[-WELL_IN,FLOOR,z0],C.tread,n,n,n,n);
  // The well's sides (facing into the well), from below the lower tread to the floor.
  const sideWall=(z,dir)=>{
    // It stops at the jamb (HW - 0.09): the jamb's own face continues the plane to the skin.
    const j=HW-.09,a=[s*WELL_IN,STEPS.sill-.04,z],b=[s*j,STEPS.sill-.04,z],c=[s*j,FLOOR,z],d=[s*WELL_IN,FLOOR,z],nn=[0,0,dir];
    if(dir*s>0)m.quad(a,b,c,d,C.jamb,nn,nn,nn,nn);else m.quad(b,a,d,c,C.jamb,nn,nn,nn,nn);
  };
  sideWall(z0,1);sideWall(z1,-1);
  // Jambs (inside the skin, so only their faces into the opening show) and the header.
  boxAt(m,...X(HW-.09,HW-.012),STEPS.sill-.04,DOOR_TOP+.02,z0-.035,z0,C.jamb);
  boxAt(m,...X(HW-.09,HW-.012),STEPS.sill-.04,DOOR_TOP+.02,z1,z1+.035,C.jamb);
  boxAt(m,...X(HW-.09,HW-.012),DOOR_TOP,DOOR_TOP+.07,z0,z1,C.jamb);
  // Two grab rails just inside the doorway, clear of the folded leaves.
  for(const z of [z0+.16,z1-.16])m.cylinder([s*(WELL_IN-.05),FLOOR,z],[s*(WELL_IN-.05),RAIL_Y-.15,z],.017,6,C.rail,false);
}

/** One pair of seats (the places at one z on one side), in the car frame. */
function seatPair(m,side,z,facing){
  const f=facing,xs=PLACE_X.map(x=>side*x),xc=(xs[0]+xs[1])/2,w=SEAT.width*2-.02;
  // Seat frame (sitter faces -z) -> car: z_car = z - f*... (facing -1 keeps +z toward the back).
  const Z=zs=>z-f*zs;
  const r=SEAT.backRecline,cy=FLOOR+SEAT.cushionY;
  boxAt(m,xc-w/2,xc+w/2,cy-.10,cy,Z(0),Z(SEAT.depth),C.cushion);
  const h=(SEAT.backTop-SEAT.cushionY)/Math.cos(r),t=SEAT.backThick;
  // The back leans away from the sitter as it rises; (x, ay, az) is right-handed for either facing.
  const c=Math.cos(r),sn=Math.sin(r),ay=[0,c,-f*sn],az=[0,f*sn,c];
  obox(m,[xc,cy+h/2*c-t/2*sn,Z(SEAT.depth+h/2*sn+t/2*c)],[1,0,0],ay,az,w,h,t,C.seatBack);
  // Pedestal and the wall bracket; a grab handle on the aisle corner of the back.
  boxAt(m,xc-.04+side*.12,xc+.04+side*.12,FLOOR,cy-.10,Z(SEAT.depth*.45)-.03,Z(SEAT.depth*.45)+.03,C.frame);
  boxAt(m,xc-w/2,xc+w/2,cy-.16,cy-.10,Z(.05),Z(SEAT.depth-.02),C.frame);
  const ya=FLOOR+SEAT.backTop+.03,za=Z(SEAT.depth+t/2+(SEAT.backTop-SEAT.cushionY)*Math.tan(r));
  m.cylinder([xs[1]-side*.03,ya,za],[xs[1]+side*.17,ya,za],.016,6,C.rail,true);
}

function seats(m){
  const pairs=new Map();
  for(const s of SEATS){const k=Math.sign(s.x)+':'+s.z;if(!pairs.has(k))pairs.set(k,s);}
  for(const s of pairs.values())seatPair(m,Math.sign(s.x),s.z,s.facing);
  // Vertical rails at the aisle edge between every second row, both sides.
  const rows=[...pairs.values()].sort((a,b)=>a.z-b.z);
  rows.forEach((s,i)=>{
    if(i%2)return;
    const x=Math.sign(s.x)*(PLACE_X[1]-SEAT.width/2-.02),z=s.z-s.facing*(SEAT.depth+SEAT.backThick+.05);
    m.cylinder([x,FLOOR,z],[x,RAIL_Y,z],.018,6,C.rail,false);
  });
  // Ceiling rails along the aisle.
  for(const side of [1,-1])m.cylinder([side*.40,RAIL_Y,-OPERATOR_Z+.1],[side*.40,RAIL_Y,OPERATOR_Z-.1],.017,6,C.rail,true);
  // The lamp strips over the aisle are model.js `lights` (an unlit material, so they glow).
}

/** Each end: a partition on the operator's (left) side, with a rail over it, and the console. */
function operatorEnds(m){
  for(const end of [-1,1]){
    const z=end*OPERATOR_Z,x0=-(HW-.03),x1=-.34;
    boxAt(m,x0,x1,FLOOR,FLOOR+1.12,z-.02,z+.02,C.panel);
    m.cylinder([x1,FLOOR,z],[x1,RAIL_Y,z],.02,6,C.rail,true);
    // The console sits on the left, facing the end; it turns with the car like everything else.
    const zc=end*(OPERATOR_Z+.75),half=floorHalf(zc);
    boxAt(m,-half+.06,-.30,FLOOR,FLOOR+.95,zc-.22,zc+.22,C.console);
  }
}

/** Build the cabin furnishings; returns a model.js Mesh (geometry() for three.js). */
export function buildCabin(){
  const m=new Mesh();
  lining(m);floor(m);
  for(const d of DOORS)doorway(m,d);
  seats(m);operatorEnds(m);
  return m;
}
export {WELL_IN,floorHalf};
