import { rgb } from '../marina-landmarks/geometry.js';
import { planHouse } from '../marina-houses/plan.mjs';
import { face, solid, panel, window, arch, bay, pitched, rails } from '../marina-houses/model.js';

function colors(site) {
  return Object.fromEntries(Object.entries({
    wall:site.wall, plinth:site.wall, trim:site.trim??'#e3d8c6', sash:'#d0c8bb', roof:'#676157',
    shadow:'#514d46', glass:'#536575', skyGlass:'#73828b', wood:'#765745', tile:'#935b48',
    slate:'#54565b', garage:site.type==='setback'?'#393a38':'#69655b', rail:'#a39b87',
  }).map(([key,value])=>[key,rgb(value)]));
}

function streetFace(lot) {
  return face(lot,[-lot.width/2,0],[lot.width/2,0]);
}

function door(kit,f,c,x,w,garage=false,light=false) {
  const a=x-w/2,b=x+w/2,h=garage?2.42:2.35;
  panel(kit.matte,f,a-.12,b+.12,.03,h+.12,c.shadow,.035);
  panel(kit.matte,f,a+.035,b-.035,.06,h-.045,light?c.trim:c.garage,.052);
  if(garage){
    for(let i=1;i<=4;i++)panel(kit.matte,f,a+.055,b-.055,h*i/5,h*i/5+.031,c.shadow,.071);
    if(light)panel(kit.glass,f,x-w*.14,x+w*.14,h*.72,h*.85,c.glass,.078);
  }else{
    panel(kit.glass,f,a+w*.15,b-w*.15,h*.56,h-.16,c.glass,.064);
    solid(kit.matte,f,a-.17,b+.17,.03,.16,0,.34,c.trim);
  }
}

// Recess the rear bulk where the sidewalk photo shows a lower front roof and a
// taller room well behind it. The surveyed side walls still meet the neighbours.
function rearVolume(kit,lot,c,distance,eave,maxHeight) {
  const station=[lot.x-lot.nx*distance,lot.z-lot.nz*distance];
  const depth=p=>(p[0]-station[0])*lot.nx+(p[1]-station[1])*lot.nz;
  const ring=[];
  for(const [i,a] of lot.shell.entries()){
    const b=lot.shell[(i+1)%lot.shell.length],da=depth(a),db=depth(b);
    if(da<=0)ring.push(a);
    if((da<=0)!==(db<=0)){const t=da/(da-db);ring.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]);}
  }
  if(ring.length>2&&maxHeight>eave+.15)kit.matte.prism(ring,lot.base+eave,lot.base+maxHeight,c.wall,{top:c.roof});
}

function livingRoomWindow(kit,f,c,x,y,w,h,round=false) {
  if(round){
    arch(kit,f,x,y,w,h,c,c.glass);
    const spring=y+h-w/2;
    for(const row of [.34,.67])panel(kit.matte,f,x-w*.48,x+w*.48,y+(spring-y)*row,y+(spring-y)*row+.035,c.sash,.106);
  }else {
    window(kit,f,x,y,w,h,c,1);
    panel(kit.matte,f,x-w*.46,x+w*.46,y+h*.74,y+h*.74+.035,c.sash,.104);
  }
}

// Narrow ridges cast separate shadows across the clay or slate roof in a street view.
function streetRoof(kit,lot,f,c,eave,rise,wide,slate=false) {
  const run=Math.min(4.1,wide*.53);
  pitched(kit,lot,f,c,eave,rise,wide,0,false,slate);
  solid(kit.matte,f,0,wide,eave-.09,eave+.015,.16,.30,slate?c.slate:c.wood);
  for(let x=.08;x<wide;x+=slate?.31:.18){
    const low=f.point(x,eave+.024,.22),high=f.point(x,eave+rise+.024,-run);
    kit.matte.beam(...low,...high,slate?.027:.076,slate?.025:.067,slate?rgb('#626469'):rgb('#a56b54'));
  }
}

function floweringEntry(kit,f) {
  const green=rgb('#465241'),flower=rgb('#8b627e');
  for(const at of [.07,.46,.94]){
    const x=f.length*at,edge=f.length*(at===.46?.030:.055);
    solid(kit.matte,f,x-edge,x+edge,.03,.27,-.07,.48,rgb('#c1bbb2'));
    for(let j=0;j<14;j++){
      const h=.26+j*.18, offset=(at===.94?-.14:.11)*Math.max(0,j-7);
      const p=f.point(x+offset,h,.23+Math.sin(j)*.06);
      kit.matte.ball(...p,.17+.049*Math.cos(j),green,1.19);
      if(j>3){
        const bloom=f.point(x+offset+.095*Math.sin(j*7),h+.05,.35);
        kit.matte.ball(...bloom,.068+.016*Math.cos(j),flower,.86);
      }
    }
  }
}

function cornerTree(kit,f,x) {
  const p=f.point(x,0,2.32),bark=rgb('#786756');
  kit.matte.cylinder(p[0],p[1],p[2],.115,2.7,bark,7);
  const leaves=['#475940','#516547','#586b48','#485e40'].map(rgb);
  for(let j=0;j<14;j++){
    const a=2.40*j,r=Math.sqrt(j/14)*1.12;
    const cx=p[0]+Math.cos(a)*r,cz=p[2]+Math.sin(a)*r,cy=p[1]+3.04+.46*Math.cos(j*1.43);
    kit.matte.ball(cx,cy,cz,.68+.12*Math.cos(j*2),leaves[j%4],.84);
  }
}

function house(shell,kit,lot,site,c) {
  const f=streetFace(lot),w=f.length,eave=Math.min(site.eave,lot.height-.25),floor=2.75;
  const board=site.type==='setback',gable=site.type==='pediment',crenel=site.type==='crenel';
  // The surveyed west-side garages and recessed stairs are beneath the living room.
  shell.matte.prism(lot.shell,lot.base,lot.base+eave,c.wall,{top:c.roof});
  const rearEave=board?Math.min(lot.height,8.1):site.type==='recess'?Math.min(lot.height,9.1):eave+.25;
  rearVolume(shell,lot,c,board?2.45:9.5,eave,rearEave);
  door(kit,f,c,w*.68,Math.min(3.05,w*.41),true);
  const entry=w*.20;
  if(!board)arch(kit,f,entry,.08,Math.min(1.7,w*.23),2.60,c,c.shadow);
  door(kit,f,c,entry,1.08);
  const bw=w*site.bay,offset=(w-bw)/2,projection=Math.min(lot.projection,board?.36:.81);
  const bayTop=board?eave-.55:eave;
  solid(kit.matte,f,offset,offset+bw,floor,bayTop,-.025,projection,c.wall);
  solid(kit.matte,f,offset+.10,offset+bw-.10,floor-.13,floor,-.015,projection-.025,c.trim);
  const front=face(lot,[offset-w/2,projection],[offset+bw-w/2,projection]);
  const spacing=bw/site.windows, windowHeight=board?2.12:1.85, y=floor+.48;
  for(let i=0;i<site.windows;i++){
    const x=spacing*(i+.5),width=spacing*(site.type==='recess'?.80:.74);
    livingRoomWindow(kit,front,c,x,y,width,windowHeight,['arches','pediment'].includes(site.type));
    if(board){
      // The pointed mouldings are above rectangular sashes.
      for(const s of [-1,1]){
        const a=front.point(x+s*spacing*.44,y+windowHeight,.13),b=front.point(x,y+windowHeight+.31,.13);
        kit.matte.beam(...a,...b,.075,.065,c.trim);
      }
    }else if(['arches','panelled','crenel'].includes(site.type)){
      const h=bayTop-.43, ornament=site.type==='arches';
      if(ornament){const p=front.point(x,h,.085);kit.matte.ball(...p,.092,c.trim,.88);}
      else{panel(kit.matte,front,x-.115,x+.115,h-.11,h+.11,c.trim,.055);}
    }
  }
  // Trim ends independently at each party wall. The narrow recess comes from the
  // return on the next lot's projecting bay, without cutting through the row.
  for(const edge of [0,w-.083])solid(kit.matte,f,edge,edge+.083,.08,eave,-.02,.08,c.trim);
  const tileRise=board?.47:gable?1.68:1.22;
  streetRoof(kit,lot,f,c,eave,tileRise,w,gable);
  if(gable){
    const rise=Math.min(1.57,bw*.31);
    pitched(kit,lot,front,c,eave,rise,bw,0,true,true);
    for(const edge of [0,bw]){
      const a=front.point(edge,eave,.30),b=front.point(bw*.5,eave+rise,.30);
      kit.matte.beam(...a,...b,.11,.105,c.slate);
    }
    floweringEntry(kit,f);
  }else if(board){
    const back=face(lot,[-w/2,-2.43],[w/2,-2.43]),attic=rearEave;
    for(const [center,width] of [[.20,.13],[.48,.30],[.76,.14]])window(kit,back,w*center,eave+.31,w*width,.73,c,1);
    streetRoof(kit,lot,back,c,attic,1.18,w);
    // Chimney on the south end of the raised roof.
    solid(kit.matte,back,w*.90,w*.99,eave,attic+1.25,-1.12,-.58,c.wall);
  }else if(crenel){
    for(let j=0;j<=4;j++){
      const x=bw*j/4;solid(kit.matte,front,Math.max(0,x-.12),Math.min(bw,x+.12),eave-.02,eave+.34,-.13,.075,c.wall);
    }
  }else if(site.type==='arches'||site.type==='hip'){
    streetRoof(kit,lot,front,c,bayTop,.78,bw);
  }
  if(site.type==='recess'){
    // A small second-storey opening is visible above the oriel in the assessor view.
    const back=face(lot,[-w/2,-9.48],[w/2,-9.48]);
    window(kit,back,w*.56,eave+.55,2.35,1.33,c,3);
  }
}

function escape(kit,f,c,at,base,step) {
  const w=f.length, x=w*at;
  for(let i=0;i<3;i++){
    const y=base+i*step;rails(kit,f,x-1.06,x+1.06,y,.66,c);
    if(i===2)continue;
    const from=f.point(x-.83,y+.10,.68),to=f.point(x+.67,y+step,.68);
    for(const d of [-.19,.19]){
      const a=f.point(x-.83+d,y+.10,.68),b=f.point(x+.67+d,y+step,.68);
      kit.metal.beam(...a,...b,.060,.060,c.rail);
    }
    for(let j=1;j<12;j++){const t=j/12,u=x-.83+1.50*t,h=from[1]+(to[1]-from[1])*t-f.point(0,0)[1];
      solid(kit.metal,f,u-.23,u+.23,h,h+.038,.65,.72,c.rail);}
  }
}

function apartmentWall(kit,lot,c,site,street) {
  const f=streetFace(lot),w=f.length,base=3.03,roof=lot.height,step=(roof-base-.55)/3;
  solid(kit.matte,f,0,w,0,base-.05,-.03,.003,c.plinth);
  solid(kit.matte,f,0,w,roof-.26,roof-.01,-.15,.22,c.trim,c.roof);
  const arcade=site.type==='arcades';
  if(arcade){
    const ends=[.13,.87],bw=Math.min(w*.21,4.60);
    for(const a of ends){
      solid(kit.matte,f,w*a-bw/2,w*a+bw/2,base,roof,-.03,.65,c.wall);
      const box=face(lot,[w*a-bw/2-w/2,.65],[w*a+bw/2-w/2,.65]);
      window(kit,box,bw*.5,base+.42,bw*.82,step*.62,c,3);
      window(kit,box,bw*.5,base+step+.44,bw*.81,step*.60,c,3);
      rails(kit,box,.22,bw-.22,base+step+.35,.19,c);
      for(const [x,span] of [[.19,.13],[.50,.30],[.81,.13]])arch(kit,box,bw*x,base+step*2+.31,bw*span,step*.68,c,c.glass);
      pitched(kit,lot,box,c,roof-.06,.55,bw,0,true);
    }
    for(let j=0;j<3;j++)for(const a of [.33,.45,.55,.67])window(kit,f,w*a,base+step*j+.43,Math.min(1.55,w*.055),step*.61,c,2);
    for(const a of [.17,.52,.85])window(kit,f,w*a,.91,.70,1.00,c,1);
    if(street)escape(kit,f,c,.50,base+.12,step);
    pitched(kit,lot,f,c,roof-.04,.55,w,0);
    return;
  }
  const wide=w>19,centres=wide?[.11,.31,.70,.90]:[.19,.81],bayWidth=Math.min(3.3,w*(wide?.15:.235));
  for(const a of centres){
    bay(kit,{...lot,floors:3},f,c,w*a,bayWidth,Math.min(.78,lot.projection),base,roof-.64,false,2);
    if(site.address==='2000 Beach')pitched(kit,lot,f,c,roof-.70,.60,bayWidth,w*a-bayWidth/2,true);
  }
  for(const a of wide?[.21,.42,.53,.60,.80]:[.48]){
    for(let i=0;i<3;i++)window(kit,f,w*a,base+step*i+.46,Math.min(1.33,w*.065),step*.58,c,1);
  }
  const count=wide?6:3;
  if(street&&site.address==='1801 Jefferson')cornerTree(kit,f,w*.83);
  for(let i=0;i<count;i++){
    const at=(i+.55)/count;
    if(wide&&i===2){arch(kit,f,w*at,.08,2.12,3.40,c,c.shadow);door(kit,f,c,w*at,1.26);continue;}
    door(kit,f,c,w*at,Math.min(2.75,w/count*.77),true,true);
  }
  if(street||wide)escape(kit,f,c,wide?.53:.48,base+.14,step);
  for(let x=.27;x<w-.15;x+=.53){
    solid(kit.matte,f,x-.12,x+.12,roof-.48,roof-.23,-.03,.21,c.trim);
    panel(kit.matte,f,x-.09,x+.09,roof-.50,roof-.45,rgb('#a99c86'),.12);
  }
}

export function buildFrontage(shell,kit,building,site) {
  // +81° runs south along Scott, with the street elevation normal pointing east.
  const lot=planHouse(building,81,0,site.type);
  if(!Number.isFinite(lot.width)||lot.width<2)return false;
  const c=colors(site);
  if(site.returnAngle===undefined)house(shell,kit,lot,site,c);
  else{
    const side=planHouse({...building,footprint:lot.shell},site.returnAngle,0,site.type);
    if(!Number.isFinite(side.width)||side.width<2)return false;
    shell.matte.prism(side.shell,lot.base,lot.top,c.wall,{top:c.roof});
    apartmentWall(kit,lot,c,site,true);apartmentWall(kit,side,c,site,false);
  }
  return true;
}
