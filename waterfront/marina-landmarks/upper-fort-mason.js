// The three Upper Fort Mason landmarks named on the NPS walking tour. Footprint frames are
// derived from the DataSF footprints. The NPS frontage photographs and waysides guide the detail.
import { rgb } from './geometry.js';
import { gableRoof, hipRoof, rectFrame, sash, wallRect } from './parts.js';

export const UPPER_MASON_IDS = ['201006.0001581','201006.0013199','201006.0002172','201006.0002172-tower'];
const white = rgb(0xede8da), cream = rgb(0xe6dfc6), foot = rgb(0xaca69a), wood = rgb(0xf1ebdf);
const trim = rgb(0xdfdbcf), slate = rgb(0x465949), tile = rgb(0x97513e), door = rgb(0x5b4940);
const turf = rgb(0x687447), walk = rgb(0xc7c1b1);
function transform(origin, [ux,uz]) {
  return (s,t) => [origin[0]+s*ux-t*uz,origin[1]+s*uz+t*ux];
}
function rect(at,s0,s1,t0,t1) {
  return rectFrame({sw:at(s0,t1),se:at(s1,t1),ne:at(s1,t0),nw:at(s0,t0)});
}
function ring(f,a=0,b=0,c=f.W,d=f.L){return [f.at(a,b),f.at(c,b),f.at(c,d),f.at(a,d)];}
function groundedBody(kit, footprint, floor, wallTop, color, ground) {
  kit.matte.prism(footprint,(x,z)=>Math.min(floor-.38,ground(x,z)-.25),floor,foot,{top:false});
  kit.matte.prism(footprint,floor-.02,wallTop,color);
}
function windowRow(kit, side, from, to, count, bottom, height, width, frame = trim) {
  for(let i=0;i<count;i++){
    const c=from+(to-from)*(i+.5)/count;
    sash(kit,side,c-width/2,c+width/2,bottom,bottom+height,frame,{cols:2,rows:3,bar:.045});
    wallRect(kit.matte,side,c-width/2-.1,c+width/2+.1,bottom-.12,bottom,frame,.095);
  }
}
function hip(kit,f,eave,rise,color,over=.46){hipRoof(kit.matte,f,{a0:0,a1:f.W,b0:0,b1:f.L,eave,ridge:eave+rise,col:color,over});}
function gable(kit,f,eave,rise,wall,roof,over=.34){
  for (const b of [0,f.L]) kit.matte.extrude([[0,eave],[f.W,eave],[f.W/2,eave+rise]],(a,y,k)=>{const [x,z]=f.at(a,b-.055+k*.11);return [x,y,z];},wall);
  gableRoof(kit.matte,f,{a0:-over,a1:f.W+over,b0:-over,b1:f.L+over,eave:eave-.13,ridge:eave+rise,col:roof,thick:.18});
}
function block(kit,near,f,ground,floor,levels,wall,rise,opts={}){
  const h=levels*3.06+.52, top=floor+h;
  groundedBody(kit,ring(f),floor,top,wall,ground);
  const roof=opts.roof??slate;
  if(opts.gable) gable(kit,f,top,rise,wall,roof);
  else hip(kit,f,top+.05,rise,roof,opts.over);
  for(const [name,s] of Object.entries(f.sides)){
    if(opts.skip?.includes(name))continue;
    const n=Math.max(1,Math.floor(s.length/3.9)), margin=s.length>10?.65:.1;
    for(let l=0;l<levels;l++)windowRow(near,s,margin,s.length-margin,n,floor+1.0+3.06*l,1.53,Math.min(1.33,s.length*.6));
    wallRect(kit.matte,s,0,s.length,top-.19,top+.02,trim,.08);
    if(opts.siding)for(let y=floor+.19;y<top-.15;y+=.23)wallRect(near.matte,s,0,s.length,y,y+.022,rgb(0xd5d0c4),.023);
  }
  return top;
}
function porch(kit,near,side,s0,s1,ground,floor,{reach=2.75,posts=4,roof=slate}={}){
  const outline=[side.at(s0,0),side.at(s1,0),side.at(s1,reach),side.at(s0,reach)];
  kit.matte.prism(outline,(x,z)=>Math.min(floor-.18,ground(x,z)-.1),floor+.02,foot);
  kit.matte.prism(outline,floor+2.83,floor+3.04,wood,{top:roof});
  for(let i=0;i<posts;i++){
    const [x,z]=side.at(s0+.25+(s1-s0-.5)*i/(posts-1),reach-.2);
    near.matte.box(x,floor,z,.22,.22,2.94,0,wood);
  }
}
function headquarters(kit,near,ground){
  const at=transform([-3072.73,-1120.27],[.9664,-.257]);
  const floor=ground(...at(28,29))+.43;
  const west=rect(at,.7,30.8,0,30.4), east=rect(at,32.4,68.4,-.45,17.3), center=rect(at,26.2,37.2,0,19.7);
  block(kit,near,west,ground,floor,2,cream,3.6,{skip:['east']});
  block(kit,near,east,ground,floor,2,cream,3.65,{skip:['west']});
  block(kit,near,center,ground,floor,3,cream,2.7,{gable:true,skip:['west','east']});
  for(let l=0;l<2;l++)windowRow(near,west.sides.east,.5,10.3,2,floor+1.0+3.06*l,1.53,1.3);
  porch(kit,near,center.sides.south,1.1,9.7,ground,floor,{reach:2.8,posts:5});
  wallRect(near.metal,center.sides.south,4.05,6.94,floor,floor+2.6,door,.085);
  kit.b.parkTurf.drape([at(33,24.4),at(54.8,22),at(64,20.9),at(64.6,27.6),at(34,29.2)],ground,.09,turf,2.2);
  kit.ground.drape([at(33,21.9),at(34,21.8),at(35.6,29.4),at(34.3,29.5)],ground,.155,walk,1.4);
  for(const s of [42,59]){
    const attic=rect(at,s-1.8,s+1.8,9.5,13.2);
    const atticFloor=floor+8.08;
    groundedBody(kit,ring(attic),atticFloor,atticFloor+1.45,cream,()=>atticFloor-.22);
    gable(kit,attic,atticFloor+1.45,.92,cream,slate,.17);
    windowRow(near,attic.sides.south,0,attic.W,1,atticFloor+.32,.82,.97);
  }
  return {name:'Building 201',floor};
}
function chapel(kit,near,ground){
  const f=rectFrame({sw:[-2973.55,-1134.56],se:[-2962.63,-1138.9],ne:[-2971.55,-1162.31],nw:[-2982.54,-1158.12]});
  const floor=ground(...f.at(f.W/2,0))+.8, eave=floor+6.75;
  groundedBody(kit,ring(f),floor,eave,white,ground);
  gable(kit,f,eave,2.05,white,tile,.22);
  for(const side of [f.sides.west,f.sides.east])windowRow(near,side,1.2,side.length-1.2,5,floor+2.2,2.75,.78,wood);
  const s=f.sides.south, a=f.W/2, arch=floor+2.75;
  const archPoints=[[a-1.1,floor],[a+1.1,floor],...Array.from({length:11},(_,i)=>[a+Math.cos(i*Math.PI/10)*1.1,arch+Math.sin(i*Math.PI/10)*1.1])];
  near.matte.polygonFacing(archPoints.map(([u,y])=>{const [x,z]=s.at(u,.065);return [x,y,z];}),door,s.out);
  wallRect(near.matte,s,a-.74,a+.74,floor,floor+2.42,wood,.082);
  for(const pos of [1.95,f.W-1.95])sash(near,s,pos-.29,pos+.29,floor+2.1,floor+3.55,wood,{cols:2,rows:4,bar:.035});
  near.matte.polygonFacing(Array.from({length:16},(_,i)=>{const t=i*Math.PI/8; const [x,z]=s.at(a+Math.cos(t)*.39,.09); return [x,eave+.86+Math.sin(t)*.39,z];}),foot,s.out);
  const porchRoof=rectFrame({sw:s.at(a-1.69,1.5),se:s.at(a+1.69,1.5),ne:s.at(a+1.69,-.05),nw:s.at(a-1.69,-.05)});
  gable(kit,porchRoof,floor+3.5,.63,white,tile,.13);
  for(let i=0;i<5;i++){
    const step=[s.at(a-1.6,i*.31),s.at(a+1.6,i*.31),s.at(a+1.6,(i+1)*.31),s.at(a-1.6,(i+1)*.31)];
    const y=floor-i*.15;
    kit.matte.prism(step,(x,z)=>Math.min(y-.14,ground(x,z)-.12),y,foot);
  }
  for(const [l,r] of [[.31,a-1.72],[a+1.72,f.W-.31]]){
    kit.b.parkTurf.drape([s.at(l,.12),s.at(r,.12),s.at(r,1.5),s.at(l,1.75)],ground,.08,turf,1.2);
  }
  const tower=rectFrame({sw:f.at(-.35,19.9),se:f.at(3.03,19.9),nw:f.at(-.35,23.35),ne:f.at(3.03,23.35)});
  groundedBody(kit,ring(tower),floor,floor+11.38,white,ground);
  hip(kit,tower,floor+11.41,.76,tile,.33);
  for(const side of Object.values(tower.sides))windowRow(near,side,0,side.length,2,floor+9.9,1.1,.52,white);
  return {name:'Fort Mason Chapel',floor};
}
function residence(kit,near,ground){
  const at=transform([-2915.98,-1185.98],[.7354,.6775]);
  const floor=ground(...at(36,-3))+.36;
  const main=rect(at,24.2,48.9,-22.9,-4), west=rect(at,7.9,24.25,-18.9,2.3), east=rect(at,48.85,60.5,-24.7,-10.9);
  block(kit,near,main,ground,floor,2,white,1.55,{over:.78,siding:true,skip:['east','west']});
  block(kit,near,west,ground,floor,1,white,1.12,{siding:true,skip:['east']});
  block(kit,near,east,ground,floor,1,white,1.12,{siding:true,skip:['west']});
  const rear=rect(at,32.9,43.9,-29.0,-22.8);
  block(kit,near,rear,ground,floor,1,white,1.03,{siding:true,skip:['south']});
  const s=main.sides.south;
  porch(kit,near,s,3.1,21.1,ground,floor,{reach:3.2,posts:6});
  wallRect(near.matte,s,10.9,13.7,floor,floor+2.65,door,.09);
  kit.b.parkTurf.drape([at(23.9,1.35),at(34.7,.25),at(34.7,3.35),at(24.4,4.85)],ground,.075,turf,1.3);
  kit.b.parkTurf.drape([at(39.4,1.0),at(53.6,-1.65),at(54.0,2.8),at(40.7,4.9)],ground,.075,turf,1.4);
  for(const t of [4.47,10.41,15.2,19.0])wallRect(near.matte,s,t-.11,t+.11,floor,floor+1.5,rgb(0x575047),.15);
  return {name:'General’s Residence',floor};
}
export function buildUpperFortMason(kit,near,{ground}){
  return [headquarters(kit,near,ground),chapel(kit,near,ground),residence(kit,near,ground)];
}
