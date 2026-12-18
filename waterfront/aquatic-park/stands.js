import {rgb} from '../marina-landmarks/geometry.js';
import {courtFloor,coveredSkylights,seatingBanks,serviceDrive,standGardens,standPoint,standTop,standTreads} from './stands-site.mjs';

const cream=rgb(0xe4e2d6),cap=rgb(0xd4d1c6),step=rgb(0xbbb8ae),face=rgb(0xa39f94);
const under=rgb(0x77766f),steel=rgb(0x787f7b),door=rgb(0x878980),up=[0,1,0];
const at=([x,z],y)=>[x,y,z];
const mix=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
function faceWall(b,a,c,loA,loC,hiA,hiC,col,side=1){
  const n=[(c[1]-a[1])*side,0,(a[0]-c[0])*side];
  b.quadFacing(at(a,loA),at(c,loC),at(c,hiC),at(a,hiA),col,n);
}
function parapet(kit,a,b,y0,y1,base,thick){
  const dx=b[0]-a[0],dz=b[1]-a[1],k=thick/Math.hypot(dx,dz);
  const a1=[a[0]-k*dz,a[1]+k*dx],b1=[b[0]-k*dz,b[1]+k*dx];
  faceWall(kit.matte,a,b,base,base,y0,y1,cream);
  faceWall(kit.matte,b1,a1,base,base,y1,y0,cream);
  kit.matte.quadFacing(at(a,y0),at(b,y1),at(b1,y1),at(a1,y0),cap,up);
}
function doorInCourt(detail,a,b,side){
  const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
  const p=(t,o)=>{const q=mix(a,b,t);return [q[0]+o*side*dz/len,q[1]-o*side*dx/len]};
  const base=courtFloor+.035,top=base+2.22;
  faceWall(detail.matte,p(.65,.23),p(.85,.23),base,base,top,top,under,side);
  for(const [u,v] of [[.66,.748],[.752,.84]])
    faceWall(detail.metal,p(u,.25),p(v,.25),base,base,top-.08,top-.08,door,side);
}
export function buildStands(kit,detail,ground){
  for(const bank of seatingBanks){
    for(const {ring:[a,b,c,d],lower,y,aisle,row} of standTreads.get(bank)){
      kit.matte.quadFacing(at(a,y),at(b,y),at(c,y),at(d,y),step,up);
      if(bank.name!=='West'||row!==0)faceWall(kit.matte,a,b,row===0&&!aisle?bank.floor:lower,row===0&&!aisle?bank.floor:lower,y,y,face);
      if(aisle){
        faceWall(kit.matte,a,d,lower,lower,y,y,face);
        faceWall(kit.matte,c,b,lower,lower,y,y,face);
      }
    }
    const roof=standTop(bank,bank.rows);
    // The plastered wing walls are the outer sides of the changing rooms below.
    for(const side of [0,1]){
      const n=bank.roundEnd&&side===0?14:bank.rows;
      for(let j=0;j<n;j++){
        let a=standPoint(bank,side,j/n),b=standPoint(bank,side,(j+1)/n);
        let lo=standTop(bank,bank.rows*j/n)+.4,hi=standTop(bank,bank.rows*(j+1)/n)+.4;
        if(side===1){[a,b]=[b,a];[lo,hi]=[hi,lo];}
        parapet(kit,a,b,lo,hi,bank.floor-.35,.19);
      }
    }
    for(let i=1;i<bank.rear.length;i++){
      const a=bank.rear[i-1],b=bank.rear[i];
      parapet(kit,a,b,roof+.49,roof+.49,Math.min(bank.floor,ground(...a)-.2,ground(...b)-.2),.23);
    }
    if(bank.name==='West'){
      for(let i=1;i<bank.front.length;i++){
        const a=bank.front[i-1],b=bank.front[i],base=standTop(bank,1);
        faceWall(kit.matte,a,b,bank.floor-.15,bank.floor-.15,base,base,cream);
        for(const h of [.35,.62,.91])detail.metal.rod(at(a,base+h),at(b,base+h),.03,steel,5);
        const n=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/2.6);
        for(let j=0;j<n;j++){
          const [x,z]=mix(a,b,j/n);
          detail.metal.cylinder(x,base,z,.035,.93,steel,6);
        }
      }
    }
  }
  for(const {bank,ring,y} of standGardens){
    const openings=coveredSkylights.filter(s=>s.bank===bank).map(s=>s.ring);
    // Plastered cream sides, as the parapets (it read as a bare concrete block), and a low hedge on its edge.
    kit.matte.prism(ring,Math.min(...ring.map(p=>ground(...p)))-.12,y-.035,cream,{top:false});
    for(let i=0;i<ring.length;i++){
      const a=ring[i],b=ring[(i+1)%ring.length],n=Math.floor(Math.hypot(b[0]-a[0],b[1]-a[1])/1.6);
      for(let k=0;k<n;k++){const [x,z]=mix(a,b,(k+.5)/n);detail.matte.ball(x,y+.35,z,.62,rgb(0x4f6a3a),.7,0);}
    }
    kit.b.parkTurf.drape(ring,()=>y,0,rgb(0x738351),2.8,openings);
  }
  for(const {ring,rect,half,y} of coveredSkylights){
    kit.matte.prism(ring,y-.28,y-.05,face);
    for(const a of [-1,1])for(const b of [-1,1]){
      const x0=a<0?-half+.10:.025,x1=a<0?-.025:half-.10;
      const z0=b<0?-half+.10:.025,z1=b<0?-.025:half-.10;
      detail.matte.prism(rect(x0,z0,x1,z1),y-.05,y,cap);
    }
  }
  const [a,b,c,d]=serviceDrive;
  kit.ground.quadFacing(...serviceDrive.map(p=>at(p,courtFloor)),cap,up);
  faceWall(kit.matte,d,c,courtFloor-.2,courtFloor-.2,courtFloor+4.5,courtFloor+4.5,cream);
  doorInCourt(detail,a,d,1);doorInCourt(detail,b,c,-1);
}
