import { northPointGable, northPointBalconies, northPointShutters } from '../prado-frontages/north-point-model.js';
import { rgb } from '../marina-landmarks/geometry.js';
import { planHouse } from '../marina-houses/plan.mjs';
import { face, solid, panel, window, arch, bay, pitched, rails } from '../marina-houses/model.js';

const finishes = site => Object.fromEntries(Object.entries({
  wall:site.wall, trim:site.trim, inset:site.inset ?? site.wall,
  base:site.base ?? site.wall, sash:'#e4ddd1', skyGlass:'#91a4aa', glass:'#657682',
  roof:'#756d65', wood:'#76584c', tile:'#9c6754', shadow:'#615d58', garage:'#c1b6a6',
  rail:site.rail ?? '#a49c8f',
}).map(([name,color])=>[name,rgb(color)]));

function opening(kit,f,x,w,c,entry=false) {
  const a=x-w/2,b=x+w/2,h=entry?2.6:2.31;
  solid(kit.matte,f,a-.10,b+.10,.01,h+.13,0,.095,c.trim);
  panel(kit.matte,f,a,b,.03,h,c.shadow,.10);
  panel(kit.matte,f,a+.06,b-.06,.07,h-.065,entry?c.wood:c.garage,.114);
  if(entry) {
    window(kit,f,x,.82,w*.69,1.52,c,2,.121);
    solid(kit.matte,f,a-.06,b+.06,.02,.12,.09,.40,c.trim);
  } else {
    for(let j=1;j<6;j++)panel(kit.matte,f,a+.06,b-.06,h*j/6,h*j/6+.024,c.shadow,.123);
  }
}

function fireEscape(kit,f,x,y,w,floors,step,c) {
  const bar=(x0,y0,d0,x1,y1,d1,thickness=.037)=>
    kit.metal.beam(...f.point(x0,y0,d0),...f.point(x1,y1,d1),thickness,thickness,c.rail);
  for(let row=0;row<floors;row++) {
    const floor=y+row*step,a=x-w/2,b=x+w/2;
    for(const end of [a,b]){
      bar(end,floor,.055,end,floor,.78,.065);
      bar(end,floor-.43,.09,end,floor,.71);
      bar(end,floor+.82,.07,end,floor+.82,.78);
    }
    bar(a,floor,.77,b,floor,.77,.075);
    bar(a,floor+.82,.77,b,floor+.82,.77);
    for(let j=0;j<=8;j++){
      const at=a+w*j/8;
      bar(at,floor,.13,at,floor,.75);
      bar(at,floor,.77,at,floor+.82,.77,.028);
    }
    if(row>0){
      const low=floor-step;
      for(const d of [.27,.60])bar(a+.08,low,d,b-.10,floor,d);
      for(let j=1;j<=9;j++){
        const along=a+.08+(w-.18)*j/10,h=low+step*j/10;
        bar(along,h,.25,along,h,.62);
      }
    }
  }
}

function rosette(kit,f,x,y,r,c,d) {
  const point=(angle,radius,depth)=>f.point(x+radius*Math.cos(angle),y+radius*Math.sin(angle),depth);
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6,b=a+Math.PI/6;
    kit.matte.quadFacing(point(a,r,d),point(b,r,d),point(b,r*.71,d+.025),point(a,r*.71,d+.025),c.trim,f.normal);
    kit.matte.triFacing(f.point(x,y,d+.03),point(a,r*.59,d+.03),point(b,r*.59,d+.03),c.inset,f.normal);
  }
}

function decoPier(shell,kit,lot,f,c,x,w,bottom,eave,step) {
  const a=x-w/2,b=x+w/2,depth=Math.min(1.06,lot.projection*.82);
  solid(shell.matte,f,a,b,bottom-.14,eave+.22,.012,depth,c.trim);
  solid(shell.matte,f,a+.15,b-.15,bottom+.05,eave+.10,depth,depth+.09,c.inset);
  for(const at of [a+.18,b-.18])solid(kit.matte,f,at-.095,at+.095,bottom+.08,eave-.06,depth+.09,depth+.18,c.trim);
  for(let j=0;j<lot.floors;j++){
    const y=bottom+j*step+.35;
    window(kit,f,x,y,w*.71,step*.67,c,3,depth+.12);
    panel(kit.matte,f,a+w*.18,b-w*.18,y-.24,y-.13,c.trim,depth+.13);
  }
  solid(shell.matte,f,a-.10,b+.10,eave-.08,eave+.065,depth-.13,depth+.22,c.inset);
  solid(shell.matte,f,a+.14,b-.14,eave+.06,eave+.29,depth-.42,depth+.14,c.trim);
}

function apartmentFace(shell,kit,lot,site,c,isSide) {
  const w=lot.width,f=face(lot,[-w/2,0],[w/2,0]),bottom=3.15,eave=lot.height-.48;
  const step=(eave-bottom-.26)/lot.floors,n=Math.max(1,Math.min(site.bays??6, Math.round(w/(site.type==='modern'?4.3:6.4))));
  const pitch=w/n;
  solid(shell.matte,f,0,w,.08,bottom-.09,-.025,.045,c.base);
  solid(shell.matte,f,0,w,bottom-.16,bottom+.075,-.04,.20,c.trim);
  if(site.base==='#935d47'){
    for(let h=.2;h<bottom-.18;h+=.25)panel(kit.matte,f,0,w,h,h+.020,c.wood,.057);
  }
  const garages=Math.max(1,Math.floor((w-(isSide?1:3))/4.0)),openingPitch=(isSide?w:w*.78)/garages;
  if(site.type==='deco'){
    opening(kit,f,w*(isSide?.71:.35),Math.min(2.85,w*.28),c);
    for(const t of (isSide?[.17,.42,.90]:[.14,.65])){
      window(kit,f,w*t,1.55,.79,.56,c,1,.055);
      const p=f.point(w*t,0,.49);
      kit.matte.ball(p[0],p[1]+.57,p[2],.32,rgb('#536146'),1.63,1);
    }
  }else for(let j=0;j<garages;j++)opening(kit,f,(j+.50)*openingPitch,Math.min(3.18,openingPitch*.75),c);
  if(!isSide)opening(kit,f,w*.885,Math.min(w*.16,1.55),c,true);
  for(let j=0;j<n;j++){
    const x=(j+.50)*pitch;
    if(site.type==='deco'){
      decoPier(shell,kit,lot,f,c,x,pitch*.71,bottom,eave,step);
      if(j<n-1)for(let row=0;row<lot.floors;row++)
        window(kit,f,(j+1)*pitch,bottom+row*step+.46,pitch*.20,step*.60,c,2);
      for(const t of [.10,.90])rosette(kit,f,j*pitch+pitch*t,eave-.30,Math.min(.20,pitch*.043),c,.12);
    } else if(site.type==='modern'){
      for(let row=0;row<lot.floors;row++)
        window(kit,f,x,bottom+row*step+.32,pitch*.81,step*.72,{...c,sash:c.trim},3);
      solid(shell.matte,f,j*pitch+.02,j*pitch+.21,bottom-.07,eave+.1,-.01,.31,c.trim);
    } else {
      const width=pitch*.59,depth=Math.min(.9,lot.projection*.72),low=bottom+.04,top=eave-.34;
      bay(kit,lot,f,c,x,width,depth,low,top,false,3);
      // Three rows of small panes and molded spandrels on the projecting sash.
      const bevel=Math.min(width*.22,.90),flat=width-2*bevel-.25;
      const dy=(top-low)/lot.floors;
      for(let row=0;row<lot.floors;row++){
        const y=low+row*dy+.30;
        for(const t of [.33,.64])
          panel(kit.matte,f,x-flat*.48,x+flat*.48,y+dy*.68*t,y+dy*.68*t+.044,c.sash,depth+.105);
        if(row>0)rosette(kit,f,x,y-.41,Math.min(flat*.1,.14),c,depth+.055);
      }
      if(j<n-1){
        const between=(j+1)*pitch;
        for(let row=0;row<lot.floors;row++)window(kit,f,between,bottom+row*step+.42,pitch*.28,step*.65,c,2);
        if(site.escapes&&(j%2===0 || n===3)) fireEscape(kit,f,between,bottom+.18,Math.min(2.1,pitch*.31),lot.floors,step,c);
      }
    }
  }
  for(const [low,high,depth] of [[eave-.26,eave-.16,.22],[eave-.12,eave+.12,site.type==='modern'?.59:.39],[eave+.12,eave+.25,.26]])
    solid(shell.matte,f,0,w,low,high,-.28,depth,c.trim,c.roof);
  if(site.tiled){
    pitched(shell,lot,f,c,eave+.16,.33,w,0);
    for(let u=.20;u<w-.10;u+=.42)solid(kit.matte,f,u-.055,u+.055,eave-.31,eave-.15,.15,.29,c.trim);
  }
}

function rowHouseFace(shell,kit,lot,site,c) {
  const w=lot.width,f=face(lot,[-w/2,0],[w/2,0]),base=2.69;
  if(site.type==='north-point-gable')return northPointGable(shell,kit,lot,f,c);
  if(site.type==='north-point-balconies')return northPointBalconies(shell,kit,lot,f,c);
  if(site.type==='north-point-shutters')return northPointShutters(shell,kit,lot,f,c);
  const eave=lot.height-(site.tiled?.78:.35),step=(eave-base)/lot.floors;
  opening(kit,f,w*.34,Math.min(3.25,w*.51),c);
  opening(kit,f,w*.81,Math.min(1.25,w*.15),c,true);
  solid(shell.matte,f,0,w,eave-.16,eave+.09,-.10,.26,c.trim);
  if(site.tiled)pitched(shell,lot,f,c,eave+.08,site.type==='gabled-balconies'?1.52:.65,w+.10,-.05,site.type==='gable'||site.type==='gabled-balconies');
  else if(site.type==='stepped')
    for(let j=0;j<3;j++)solid(shell.matte,f,w*(.08+j*.095),w*(.92-j*.095),eave+j*.19,eave+.20+j*.19,-.44,.16,c.trim,c.roof);
  solid(shell.matte,f,0,w,base-.12,base+.055,-.04,.12,c.trim);
  for(let j=0;j<lot.floors;j++){
    const y=base+j*step+.30,h=step*.60;
    if(site.type==='gable'){
      bay(kit,lot,f,c,w*.50,w*.70,.80,base+.06,eave-.17,false,3);
      break;
    }
    if(site.type==='gabled-balconies'){
      window(kit,f,w*.48,y,w*.68,h,c,3);
      rails(kit,f,w*.11,w*.86,y-.12,.66,c);
      continue;
    }
    const arches=site.type==='four-arches'||site.type==='arcade'||site.type==='balcony'||(site.type==='shutters'&&j===0);
    const count=site.type==='four-arches'?4:site.type==='paired'?2:site.type==='balcony'?(j===0?2:4):3;
    for(let i=0;i<count;i++){
      const center=w*(i+.5)/count,wide=w/count*(site.type==='paired'?.78:.63);
      if(arches)arch(kit,f,center,y,Math.min(wide,h*1.4),h,c,c.glass);
      else window(kit,f,center,y,wide,h,c,site.type==='paired'?3:2);
      if(site.type==='shutters'&&j===1)
        for(const sign of [-1,1]){const shutter=center+sign*(wide*.5+.14);panel(kit.matte,f,shutter-.115,shutter+.115,y,y+h,c.wood,.083);}
      if(site.type==='balcony'&&j===0)rails(kit,f,center-wide*.55,center+wide*.55,y-.12,.52,c);
    }
  }
  if(site.curbTree){
    const p=f.point(w*.65,0,2.05);
    kit.matte.cylinder(p[0],p[1],p[2],.13,2.51,rgb('#776555'),8);
    for(let i=0;i<24;i++){
      const ang=i*2.39996,r=Math.sqrt((i+.4)/24)*1.63;
      kit.matte.ball(p[0]+Math.cos(ang)*r,p[1]+3.35+.42*Math.cos(i*1.13),
        p[2]+Math.sin(ang)*r,.78+.075*Math.sin(i*2),rgb(i%3?'#4c6044':'#67794e'),.94,1);
    }
  }
}

export function buildMallorcaHouse(shell, detail, building, site) {
  const plan=(footprint,angle)=>({...planHouse({...building,footprint},angle,0,site.type),floors:site.floors});
  let first=plan(building.footprint,site.angle),second;
  if(site.side!==undefined){
    second=plan(first.shell,site.side);
    // Match the main wall's ends to the clipped return, including acute street corners.
    first=plan(plan(building.footprint,site.side).shell,site.angle);
  }
  if([first,second].filter(Boolean).some(l=>!Number.isFinite(l.width)||l.width<2.5||l.height<3.1))return false;
  const c=finishes(site),apartment=['deco','oriel','modern'].includes(site.type);
  const height=first.height-(site.type==='north-point-gable'?1.5:apartment?.39:site.tiled?.76:.27);
  shell.matte.prism(second?.shell??first.shell,first.base,first.base+height,c.wall,{top:c.roof});
  if(apartment){
    apartmentFace(shell,detail,first,site,c,false);
    if(second)apartmentFace(shell,detail,second,site,c,true);
  } else rowHouseFace(shell,detail,first,site,c);
  return true;
}
