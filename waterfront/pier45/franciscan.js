// Operator frontage photographs: https://www.franciscanrestaurant.com/
// Booth and tripod reference, city Legacy Business register, application p. 16:
// https://www.sf.gov/sites/default/files/2024-11/item_3a._lbr-2016-17-070_red_and_white_fleet.pdf
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {Builder,rgb,triangulate,ringArea} from '../marina-landmarks/geometry.js';
import {RESTAURANT,BOX_OFFICE,dining,restaurantFloor,glassLift,entryCanopy,patio,ticketCabin,ticketLegs,ticketCenter,polygon} from './franciscan-site.mjs';

const windowsURL=new URL('./franciscan-windows.webp',import.meta.url).href;
const artURL=new URL('./franciscan-signs.webp',import.meta.url).href;
const colors=Object.fromEntries(Object.entries({
 white:'#dedfd5',coping:'#edece3',metal:'#bbbdb4',chrome:'#bfc4bd',shadow:'#474c4c',blue:'#637a83',
 teal:'#537e80',base:'#808783',roof:'#a8a79d',roofDark:'#797b74',rail:'#b0b6b1',
 dark:'#283639',shutter:'#616d6c',warm:'#ad9b78',red:'#ae4642',cream:'#ddddd0',
 navy:'#405a6a',wave:'#789491',pane:'#879399',sash:'#e1ded0',gold:'#b49f73'
}).map(([n,v])=>[n,rgb(v)]));
const c=colors,world=(x,h,z)=>[x-1850,h,z-1510];
function sides(ring,fn){
 const wind=Math.sign(ringArea(ring));
 for(let i=0;i<ring.length;i++){
  const [x,z]=ring[i],[x1,z1]=ring[(i+1)%ring.length],len=Math.hypot(x1-x,z1-z);
  if(len<.008)continue;
  const dx=(x1-x)/len,dz=(z1-z)/len,nx=wind*dz,nz=-wind*dx;
  fn({i,len,n:[nx,0,nz],wind,p:(s,y,out=0)=>world(x+s*dx+nx*out,y,z+s*dz+nz*out)});
 }
}
// The tall glass leans out toward the eave. Interpolate vertex mitres on each
// side so the rounded west end stays closed as the upper footprint flares.
function flaredSides(fn){
 const ring=dining,wind=Math.sign(ringArea(ring));
 const outward=(a,e)=>{
  const dx=e[0]-a[0],dz=e[1]-a[1],d=Math.hypot(dx,dz);
  return [wind*dz/d,-wind*dx/d];
 };
 const normals=ring.map((v,i)=>{
  const a=outward(ring[(i+ring.length-1)%ring.length],v),e=outward(v,ring[(i+1)%ring.length]);
  const factor=1/(1+a[0]*e[0]+a[1]*e[1]);
  return [Math.max(-1.6,Math.min(1.6,(a[0]+e[0])*factor)),Math.max(-1.6,Math.min(1.6,(a[1]+e[1])*factor))];
 });
 sides(ring,f=>{
  if(f.i>10){fn(f);return;}
  const a=normals[f.i],e=normals[(f.i+1)%ring.length];
  fn({...f,p:(s,y,off=0)=>{
   const origin=f.p(s,y,off),u=s/f.len,flare=Math.max(-.53,Math.min(.41,-.53+(y-6.24)*.15));
   origin[0]+=flare*((1-u)*a[0]+u*e[0]);origin[2]+=flare*((1-u)*a[1]+u*e[1]);return origin;
  }});
 });
}
function face(b,f,l,r,lo,hi,col,off=0){
 const p=f.p;b.quadFacing(p(l,lo,off),p(r,lo,off),p(r,hi,off),p(l,hi,off),col,f.n);
}
function slab(b,ring,lo,hi,col,cap=col){b.prism(polygon(ring),lo,hi,col,{top:cap,bottom:true});}
function top(b,ring,h,col){
 for(const t of triangulate(ring))b.triFacing(...t.map(([x,z])=>world(x,h,z)),col,[0,1,0]);
}
function edge(b,a,e,col,width,height=width){b.beam(...a,...e,width,height,col);}
function quad(data,pts,uvs){
 for(const i of [0,1,2,0,2,3]){data.pos.push(...pts[i]);data.uv.push(...uvs[i]);}
}
function strip(data,f,l,r,lo,hi,uv,offset=0){
 const [x,y,w,h]=uv,[a,e]=f.wind>0?[r,l]:[l,r],p=f.p;
 quad(data,[p(a,lo,offset),p(e,lo,offset),p(e,hi,offset),p(a,hi,offset)],[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]);
}
// Artwork atlas rectangles are in pixels, measured from its upper left.
function imageRegion(x,y,w,h){return [(x+.6)/1536,1-(y+h-.6)/1024,(w-1.2)/1536,(h-1.2)/1024];}
const wallSign=imageRegion(0,0,768,256),entryScript=imageRegion(768,0,768,256);
const fleetLabel=imageRegion(768,384,768,128),poster=imageRegion(0,768,768,256);
function glazing(block,f,l,r,lo,hi,row,step,variant=0,off=0){
 const n=Math.max(.25,(r-l)/step);
 strip(block,f,l,r,lo,hi,[variant/16,(3-row)/4+.001,n/16,.248],off);
}
function cappedRoof(b,ring,y){
 slab(b,ring,y-.20,y+.05,c.coping,c.roof);
 sides(ring,f=>{face(b,f,0,f.len,y-.29,y-.20,c.dark);face(b,f,0,f.len,y-.45,y-.29,c.coping);});
}
function taper(b,f,s){
 const a=f.p(s-.085,6.43,.18),e=f.p(s+.085,6.43,.18);
 const l=f.p(s-.275,12.39,.27),r=f.p(s+.275,12.39,.27);
 b.quadFacing(a,e,r,l,c.coping,f.n);
 const ll=f.p(s-.275,12.39,-.03),rr=f.p(s+.275,12.39,-.03);
 b.triFacing(a,l,ll,c.metal,[-f.n[2],0,f.n[0]]);b.triFacing(e,r,rr,c.metal,[f.n[2],0,-f.n[0]]);
}
function marlin(b,f,s){
 const shape=[[-.68,.02],[-.31,.17],[-.21,.48],[.11,.25],[.45,.13],[.70,.33],[.58,.04],[.73,-.06],[.33,.045],[-.04,.03],[-.32,-.05]];
 const a=f.p(s,12.97,.04);
 edge(b,a,f.p(s,13.13,.04),c.shadow,.055,.055);
 for(const [a,d,e] of triangulate(shape)){
  const p=([u,h])=>f.p(s+u,13.12+h,.04);
  b.tri(p(a),p(d),p(e),c.shadow);b.tri(p(e),p(d),p(a),c.shadow);
 }
}
function diningRoom(b,win,art,near){
 top(b,restaurantFloor,6.22,c.shadow);
 sides(restaurantFloor,f=>{
  const i=f.i;
  if(i===11 || i===12 || i===13){ // East street-side black counter and shopfront.
   face(b,f,0,f.len,1.10,3.00,c.dark);
   glazing(win,f,0,f.len,3.00,5.56,2,1.56);
   if(i===11){
    strip(art,f,0,f.len-2.35,5.56,6.31,imageRegion(0,256,512,128));
    strip(art,f,f.len-2.35,f.len,5.56,6.31,imageRegion(512,256,512,128));
   }else strip(art,f,0,f.len,5.56,6.31,imageRegion(i===12?512:1024,256,512,128));
  }else if((i>=3&&i<=10)||i>=14){
   face(b,f,0,f.len,1.10,3.01,c.blue);
   glazing(win,f,0,f.len,3.01,5.73,1,1.55,i);
   face(b,f,0,f.len,5.73,6.31,c.dark);
   if(i<11){
    // The blue shop canopy runs beneath the west bow to the lift entrance.
    const l=f.p(0,5.84,.02),r=f.p(f.len,5.84,.02),e=f.p(f.len,5.65,.84),a=f.p(0,5.65,.84);
    b.quadFacing(l,r,e,a,c.teal,[0,1,0]);
    face(b,f,0,f.len,5.47,5.65,c.teal,.84);
   }
  }else{
   face(b,f,0,f.len,1.10,3.15,c.blue);
   face(b,f,0,f.len,3.15,6.31,c.white);
   if(near && f.len>5.8){
    const s=f.len*.32;glazing(win,f,s,s+3.10,2.98,5.85,1,1.5,2,.067);
   }
  }
 });
 top(b,dining,6.32,c.shadow);
 flaredSides(f=>{
  const i=f.i;
  if(i===11){
   const streetSign=[[-.57,4.6],[15.39,5.00],[15.36,10.15],[-.45,9.73]];
   strip(art,f,0,f.len,6.32,13.24,wallSign);
   sides(streetSign,s=>{if(s.i!==2)face(b,s,0,s.len,6.31,13.53,c.white);});
   // Proud horizontal stainless cap surrounds the raised sign wall.
   sides(streetSign,s=>{
    for(const [lo,hi,color] of [[13.25,13.34,c.chrome],[13.34,13.42,c.shadow],[13.42,13.53,c.chrome],[13.53,13.60,c.shadow],[13.60,13.74,c.coping]])face(b,s,0,s.len,lo,hi,color,.047);
   });
   top(b,streetSign,13.74,c.roof);
  }else if(i===12||i===13){
   face(b,f,0,f.len,6.30,10.88,c.white);face(b,f,0,f.len,10.88,11.00,c.dark);
   face(b,f,0,f.len,11.00,11.22,c.coping);
  }else if(i===14||i===15){
   glazing(win,f,0,f.len,6.30,10.91,0,1.48,i);
  }else{
   face(b,f,0,f.len,6.20,6.74,c.dark);
   glazing(win,f,0,f.len,6.74,12.40,0,1.62,i);
   face(b,f,0,f.len,12.40,12.55,c.coping);
   if(near){
    const count=Math.max(1,Math.round(f.len/3.05));
    for(let j=0;j<count;j++){
     const s=f.len*(j+.35)/count;taper(b,f,s);
     if((i<11)&&f.len>5.7 && j%2===0)marlin(b,f,s);
    }
   }
  }
 });
 // The east sign wall and the lower terrace roof meet the dining roof at a setback.
 const roof=dining.slice(0,12).concat([[14.86,7.45],[22.9,7.72],[23.80,-4.82]]);
 cappedRoof(b,roof,12.91);
 const east=[[15.22,7.15],[23.59,7.5],[23.45,9.72],[15.28,9.22]];
 cappedRoof(b,east,11.22);
 if(near){
  for(const [x,z,sx,sz,h] of [[-10.0,-4.4,3.9,1.35,.62],[-.9,-.6,1.6,3.2,.59],[8.8,4.8,3.20,1.54,.68],[10.6,.12,.98,.92,.59],[18,4.83,1.77,1.08,.62],[-12.9,3.65,6.1,.43,.36]]){
   const box=[[x,z],[x+sx,z],[x+sx,z+sz],[x,z+sz]];
   slab(b,box,12.94,12.98+h,c.metal,c.roofDark);
  }
 }
}
function entrance(b,win,art,near){
 // The ground-level glazed lift and its canopy project toward the Embarcadero.
 sides(glassLift,f=>{
  glazing(win,f,0,f.len,2.92,5.91,3,.30,f.i);
  glazing(win,f,0,f.len,7.12,12.57,3,.30,f.i);
 });
 slab(b,glassLift,2.62,3.01,c.coping);
 // A wide, Streamline Moderne cap casts shade over the fluted-glass shaft.
 const topHat=entryCanopy.map(([x,z])=>[-3.6+(x+3.6)*.94,11.8+(z-11.8)*.96]);
 slab(b,topHat,12.42,12.61,c.white,c.white);
 sides(topHat,f=>{
  for(const [lo,hi,col] of [[12.61,12.69,c.dark],[12.69,12.76,c.chrome],[12.76,12.86,c.dark],[12.86,12.97,c.coping]])face(b,f,0,f.len,lo,hi,col);
 });top(b,topHat,12.97,c.roof);
 sides(entryCanopy,f=>{
  if(f.i===1||f.i===7)strip(art,f,0,f.len,5.86,6.71,entryScript);
  else face(b,f,0,f.len,5.86,6.71,c.white);
  for(const [lo,hi,col] of [[6.71,6.78,c.dark],[6.78,6.84,c.metal],[6.84,6.91,c.dark],[6.91,6.98,c.metal],[6.98,7.04,c.dark],[7.04,7.13,c.white]])face(b,f,0,f.len,lo,hi,col);
  if(near && f.i>=3 && f.i<=5){
   const p=f.p(f.len*.50,6.30,.023);
   const dir=Math.atan2(f.n[0],f.n[2]),across=[Math.cos(dir),-Math.sin(dir)],a=[];
   for(let i=0;i<14;i++){const theta=i/14*Math.PI*2;a.push([p[0]+across[0]*Math.cos(theta)*.235,p[1]+Math.sin(theta)*.205,p[2]+across[1]*Math.cos(theta)*.235]);}
   b.polygonFacing(a,c.teal,f.n);
  }
 });
 top(b,entryCanopy,7.13,c.roof);top(b,entryCanopy,5.86,c.white);
 if(near){
  for(const p of [[-5.32,13.55],[-2.15,13.53]]){const [x,z]=polygon([p])[0];b.cylinder(x,2.77,z,.20,10.08,c.coping,12);}
 }
}
function deck(b,win,near){
 sides(patio,f=>{
  if(f.i<=2){face(b,f,0,f.len,1.08,3.0,c.dark);glazing(win,f,0,f.len,3.0,5.58,2,1.52);face(b,f,0,f.len,5.58,6.45,c.dark);}
  else face(b,f,0,f.len,1.08,6.45,c.white);
 });top(b,patio,6.45,c.warm);
 const canopy=patio.map(([x,z])=>[23.65+(x-23.65)*1.018,.4+(z-.4)*1.025]);
 slab(b,canopy,10.53,10.68,c.warm,c.roof);
 sides(canopy,f=>face(b,f,0,f.len,10.53,10.68,c.dark,.03));
 if(near){
  for(const x of [24.1,24.9,25.7,26.5,27.3])edge(b,world(x,10.51,-2.7),world(x,10.51,4.4),c.warm,.075,.04);
 }
 sides(patio,f=>{
  if(f.i===5||f.i===6)return;
  for(const h of [6.77,7.02,7.29,7.58])edge(b,f.p(0,h),f.p(f.len,h),c.coping,near?.08:.11);
  const posts=Math.max(1,Math.ceil(f.len/2.75));
  for(let j=0;j<posts;j++)edge(b,f.p(f.len*j/posts,6.40),f.p(f.len*j/posts,7.59),c.rail,.069);
  edge(b,f.p(0,6.43),f.p(0,10.58),c.shadow,.12);
 });
 const mast=world(25.2,13.15,.05);
 edge(b,world(25.2,10.60,.05),mast,c.metal,.055,.055);
 if(near)for(const [x,z] of [patio[1],patio[3],patio[4],patio[6]])edge(b,mast,world(x,10.71,z),c.metal,.026,.026);
}
function ticketOffice(b,win,art,near){
 const p=ticketCenter,[cx,cz]=polygon([p])[0];
 sides(ticketCabin,f=>{
  face(b,f,0,f.len,1.01,2.79,c.cream);
  if(f.i===2||f.i===1)strip(art,f,0,f.len,2.79,5.31,imageRegion(0,512,1536,256));
  else if(f.i===3)strip(art,f,0,f.len,2.79,5.31,poster);
  else face(b,f,0,f.len,2.79,5.31,c.white);
 });
 const awning=ticketCabin.map(([x,z])=>[-40.91+(x+40.91)*1.16,-3.03+(z+3.03)*1.12]);
 slab(b,awning,5.32,5.69,c.cream,c.roof);slab(b,awning,5.69,5.78,c.red,c.roof);
 for(const [u,z] of ticketLegs)edge(b,world(u,1.02,z),world(p[0]+(u-p[0])*.13,13.17,p[1]+(z-p[1])*.13),c.cream,near?.25:.29);
 b.cylinder(cx,6.35,cz,3.02,.19,c.red,near?28:12);
 b.cylinder(cx,6.54,cz,3.01,.84,c.cream,near?28:12);
 const board=(l,r,z,lo,hi,uv)=>{
  const f={wind:-1,p:(s,y)=>world(p[0]+l+s,y,p[1]+z)};strip(art,f,0,r-l,lo,hi,uv);
  const back=[[p[0]+l,p[1]+z-.13],[p[0]+r,p[1]+z-.13],[p[0]+r,p[1]+z-.012],[p[0]+l,p[1]+z-.012]];
  slab(b,back,lo,hi,c.cream);
 };
 board(-1.30,1.30,.87,9.95,10.48,imageRegion(0,385,768,56));
 board(-2.08,2.08,1.13,8.79,9.66,imageRegion(0,443,768,68));
 // Artwork wraps the south face of the boat's bridge. An inset flat board
 // would be hidden behind the cylinder from the sidewalk.
 const count=near?9:5,sweep=1.66;
 for(let i=0;i<count;i++){
  const p0=i/count,p1=(i+1)/count,angle=k=>(k-.5)*sweep;
  const point=(k,y)=>world(p[0]+3.052*Math.sin(angle(k)),y,p[1]+3.052*Math.cos(angle(k)));
  const surface={wind:-1,p:(s,y)=>point(p0+(p1-p0)*s,y)};
  const [u,v,w,h]=fleetLabel;strip(art,surface,0,1,6.54,7.37,[u+p0*w,v,w/count,h]);
 }
 // The original sign is a passenger boat in three pieces above the tripod.
 function signShape(profile,z,col){
  for(const [a,e,g] of triangulate(profile)){
   const pt=([u,h])=>world(p[0]+u*.86,13.15+(h-11)*1.78,p[1]+z);
   b.tri(pt(a),pt(e),pt(g),col);b.tri(pt(g),pt(e),pt(a),col);
  }
 }
 // Profile proportions from the photographed three-deck ferry sign. The
 // dark waves and red stripe sit below two pale, stepped passenger decks.
 const blue=rgb('#43576c'),red=rgb('#aa4048'),white=rgb('#dfded2');
 if(!near){
  signShape([[-2.82,11.00],[-2.27,11.37],[-1.46,11.36],[2.74,11.39],[2.52,11.08],[1.21,11.05],[-.61,11.04],[-1.55,11.06]],0,blue);
  signShape([[-2.50,11.21],[-1.85,11.62],[1.94,11.47],[2.64,11.42],[2.49,11.24],[-.63,11.27]],.035,red);
  signShape([[-2.31,11.39],[-1.77,11.64],[-1.7,12.35],[-.83,12.58],[.22,12.31],[.46,11.96],[1.83,11.88],[2.59,11.45],[-.96,11.49]],.06,white);
  return;
 }
 signShape([[-2.82,11.00],[-2.62,11.17],[-2.35,11.23],[-1.93,11.30],[-1.35,11.23],[-.78,11.30],[-.16,11.23],[.59,11.31],[1.24,11.25],[1.89,11.32],[2.43,11.28],[2.79,11.37],[2.67,11.09],[2.36,11.00],[1.90,11.07],[1.3,11.01],[.87,11.07],[.18,10.99],[-.34,11.05],[-.91,10.97],[-1.67,11.05],[-2.26,10.95]],0,blue);
 signShape([[-2.61,11.14],[-2.24,11.42],[-1.89,11.50],[-1.69,11.58],[1.88,11.41],[2.51,11.45],[2.78,11.36],[2.35,11.17],[1.89,11.22],[1.21,11.17],[.65,11.24],[.05,11.15],[-.56,11.21],[-1.13,11.13],[-1.79,11.25],[-2.17,11.16]],.025,red);
 signShape([[-2.34,11.32],[-2.05,11.52],[-1.79,11.59],[-1.71,12.17],[-1.47,12.32],[-.95,12.42],[-.46,12.40],[-.19,12.34],[.20,12.28],[.25,12.12],[.51,12.09],[.53,11.94],[1.69,11.89],[1.94,11.84],[2.08,11.68],[2.33,11.61],[2.40,11.51],[2.64,11.44],[2.19,11.38],[1.07,11.42],[-.11,11.44],[-1.25,11.53],[-1.93,11.42]],.053,white);
 signShape([[-1.44,12.32],[-1.49,12.45],[-1.22,12.54],[-.76,12.58],[-.48,12.55],[-.43,12.41],[-.92,12.42]],.059,blue);
 {
  for(const [start,end,h] of [[-1.42,.22,12.18],[-1.59,.46,12.02],[-.09,1.87,11.78]]){
   let u=start;
   while(u<end-.11){const top=h-(u-start)*.063;
    signShape([[u,top-.08],[u+.14,top-.09],[u+.14,top],[u,top+.015]],.071,blue);u+=.198;
   }
  }
  signShape([[-1.87,11.47],[-1.48,11.74],[-.98,11.84],[-.56,11.83],[-.20,11.73],[-.10,11.61],[-.39,11.67],[-.73,11.69],[-1.17,11.63],[-1.50,11.51]],.081,red);
  signShape([[-1.41,11.71],[-1.19,11.87],[-.88,11.96],[-.53,11.97],[-.34,11.90],[-.31,11.84],[-.60,11.89],[-.95,11.86]],.083,red);
  for(let i=0;i<7;i++){const x=-2.06+i*.61;signShape([[x,11.12],[x+.19,11.17],[x+.32,11.16],[x+.46,11.14],[x+.31,11.195],[x+.20,11.202]],.084,white);}
 }
}
function staticDining(b,win,art){
 flaredSides(f=>{
  const i=f.i;
  if(i===11)strip(art,f,0,f.len,6.31,13.75,wallSign);
  else if(i===12||i===13)face(b,f,0,f.len,6.31,11.22,c.white);
  else{
   const height=i===14||i===15?10.88:12.46;
   face(b,f,0,f.len,6.27,6.74,c.dark);
   glazing(win,f,0,f.len,6.74,height,0,1.62,i);
   face(b,f,0,f.len,height,height+.44,c.coping);
  }
 });
 sides(restaurantFloor,f=>{
  if(f.i===11||f.i===12||f.i===13){
   glazing(win,f,0,f.len,3.00,5.56,2,1.56);face(b,f,0,f.len,1.10,3.0,c.dark);
   face(b,f,0,f.len,5.56,6.31,c.dark);
  }else if((f.i>=3&&f.i<=10)||f.i>=14){
   glazing(win,f,0,f.len,2.9,6.30,1,1.55,f.i);face(b,f,0,f.len,1.1,2.9,c.blue);
  }else face(b,f,0,f.len,1.10,6.31,c.white);
 });
 top(b,dining.slice(0,12).concat([[14.86,7.45],[22.9,7.72],[23.80,-4.82]]),12.95,c.roof);
 const raised=[[-.57,4.6],[15.39,5.00],[15.36,10.15],[-.45,9.73]];
 sides(raised,f=>{if(f.i!==2)face(b,f,0,f.len,11.0,13.75,c.white);});top(b,raised,13.75,c.roof);
 top(b,[[15.22,7.15],[23.59,7.5],[23.45,9.72],[15.28,9.22]],11.22,c.roof);
 sides(glassLift,f=>face(b,f,0,f.len,2.66,12.81,c.teal));top(b,glassLift,12.85,c.roof);
 sides(entryCanopy,f=>face(b,f,0,f.len,5.86,7.13,c.coping));top(b,entryCanopy,7.13,c.roof);
 sides(patio,f=>face(b,f,0,f.len,1.08,6.45,c.white));top(b,patio,6.45,c.warm);
 top(b,patio,10.68,c.roof);
 sides(patio,f=>{
  if(f.i>=5)return;
  face(b,f,0,f.len,7.48,7.59,c.white);face(b,f,0,.12,6.44,10.66,c.shadow);
 });
 edge(b,world(25.2,10.60,.05),world(25.2,13.15,.05),c.metal,.075);
}
function layer(data,url,windows){
 const geometry=new T.BufferGeometry();
 geometry.setAttribute('position',new T.Float32BufferAttribute(data.pos,3));geometry.setAttribute('uv',new T.Float32BufferAttribute(data.uv,2));geometry.computeVertexNormals();geometry.computeBoundingSphere();
 const material=new T.MeshStandardMaterial({color:windows?0x586c72:0xd5d8cc,side:T.DoubleSide,roughness:windows?.69:.87});
 const mesh=new T.Mesh(geometry,material);mesh.receiveShadow=true;
 if(typeof document!=='undefined'){
  const t=new T.TextureLoader().load(url,map=>{
   map.colorSpace=T.SRGBColorSpace;map.anisotropy=roleAnisotropy('facade',8);if(windows)map.wrapS=T.RepeatWrapping;
   material.map=map;material.color.set(0xffffff);material.needsUpdate=true;
  });material.addEventListener('dispose',()=>t.dispose());
 }
 return mesh;
}
export function addFranciscan(scene,world){
 const byId=new Map();
 for(const tile of world.tiles)for(const b of [...(tile.franciscanSources||[]),...tile.buildings]){
  if(b.id===RESTAURANT||b.id===BOX_OFFICE)byId.set(b.id,b);
 }
 const group=new T.Group();group.name='Franciscan Crab Restaurant and Red & White Fleet box office';
 const solid=new T.MeshStandardMaterial({vertexColors:true,roughness:.84});
 const levels=[true,false].map(near=>{
  const b=new Builder(),win={pos:[],uv:[]},art={pos:[],uv:[]};
  if(byId.has(RESTAURANT)){
   if(near){diningRoom(b,win,art,true);entrance(b,win,art,true);deck(b,win,true);}
   else staticDining(b,win,art);
  }
  if(byId.has(BOX_OFFICE))ticketOffice(b,win,art,near);
  const lod=new T.Group();lod.name=near?'Street detail':'Static pier profile';lod.visible=near;
  const model=new T.Mesh(b.geometry(),solid);model.castShadow=near;model.receiveShadow=true;lod.add(model);
  if(win.pos.length)lod.add(layer(win,windowsURL,true));
  if(art.pos.length)lod.add(layer(art,artURL,false));
  group.add(lod);return lod;
 });
 scene.add(group);
 function update(eye){
  const distance=(eye.x+1865)**2+(eye.y-7)**2+(eye.z+1510)**2;
  const near=distance<(levels[0].visible?290:245)**2;levels[0].visible=near;levels[1].visible=!near;
 }
 return {group,replacedBuildings:[...byId.values()],update};
}
