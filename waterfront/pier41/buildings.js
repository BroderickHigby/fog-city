// Marine terminal facade and open central concourse: Pi.1415926535, 27 Mar 2026,
// https://commons.wikimedia.org/wiki/File:Pier_41_Marine_Terminal,_March_2026.jpg
// Blue & Gold operates its separate box office at the West Marina near gates 3/4:
// https://www.blueandgoldfleet.com/visitor-information/
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {Builder,rgb,ringArea,triangulate} from '../marina-landmarks/geometry.js';
import {TERMINAL,SERVICE,terminalPoint,ticketPoint,outline,ticketRing,boothFloor,arcadeSoffit,terminalEave,roofDeck,serviceCap,towerCap} from './building-records.mjs';

const paint=Object.fromEntries(Object.entries({
  white:'#e2e0d5',cream:'#e9e6da',frame:'#c5c1b2',trim:'#2d4055',window:'#485357',
  shade:'#536060',dark:'#3a4446',soffit:'#9a9486',foot:'#a39a88',teal:'#406975',
  yellow:'#e7c766',gold:'#dab451',blue:'#263b59',shingle:'#777572',wall:'#d7d7ca',
  edge:'#98988d',still:'#586367',glass:'#56646a',awning:'#32445b',light:'#dfdecc'
}).map(([k,v])=>[k,rgb(v)]));
const detailURL=new URL('./terminal-signs.webp',import.meta.url).href;
const bandsURL=new URL('./terminal-wall-bands.webp',import.meta.url).href;
const glazingURL=new URL('./terminal-glazing.webp',import.meta.url).href;
const roofURL=new URL('./terminal-shingle.webp',import.meta.url).href;
const base=2.92;

function worldRing(ring,point) {
  return ring.map(([x,z])=>{const [a,,b]=point(x,0,z);return [a,b];});
}
function faces(ring,fn) {
  const sign=Math.sign(ringArea(ring));
  for(let i=0;i<ring.length;i++){
    const [a,z]=ring[i],[b,v]=ring[(i+1)%ring.length],length=Math.hypot(b-a,v-z);
    if(length<.015)continue;
    const dx=(b-a)/length,dz=(v-z)/length,nx=sign*dz,nz=-sign*dx;
    fn({length,winding:sign,normal:[nx,0,nz],p:(u,h,d=0)=>[a+u*dx+d*nx,h,z+u*dz+d*nz]});
  }
}
function face(kit,f,s,e,b,t,off,col) {
  const p=f.p;
  kit.quadFacing(p(s,b,off),p(e,b,off),p(e,t,off),p(s,t,off),col,f.normal);
}
function horizontal(kit,ring,y,col,up=true) {
  for(const tri of triangulate(ring))kit.triFacing(...tri.map(([x,z])=>[x,y,z]),col,[0,up?1:-1,0]);
}
function pane(kit,glazing,f,l,r,low,high,variant) {
  const inset=.055,p=f.p;
  const a=l+inset,b=r-inset,lo=low+inset,hi=high-inset;
  face(kit,f,l,a,low,high,.048,paint.frame);
  face(kit,f,b,r,low,high,.048,paint.frame);
  face(kit,f,a,b,low,lo,.048,paint.frame);
  face(kit,f,a,b,hi,high,.048,paint.frame);
  const tile=variant%24, u=tile%6/6, v=(3-Math.floor(tile/6))/4;
  quad(glazing,[p(a,lo,.048),p(b,lo,.048),p(b,hi,.048),p(a,hi,.048)],
    [[u+.002,v+.002],[u+1/6-.002,v+.002],[u+1/6-.002,v+.248],[u+.002,v+.248]]);
}
function detailData(){return {xyz:[],uv:[]};}
function quad(data,p,uv) {
  for(const i of [0,1,2,0,2,3]){data.xyz.push(...p[i]);data.uv.push(...uv[i]);}
}
function banner(data,point,l,r,z,low,high,slot){
  const x=(slot%2)*.5,y=1-(Math.floor(slot/2)+1)*.25;
  quad(data,[point(l,low,z),point(r,low,z),point(r,high,z),point(l,high,z)],[[x,y],[x+.5,y],[x+.5,y+.25],[x,y+.25]]);
}
function orientedPrism(kit,point,l,r,back,front,bottom,top,col,cap=col){
  kit.prism(worldRing([[l,back],[r,back],[r,front],[l,front]],point),bottom,top,col,{top:cap,bottom:true});
}
function bar(kit,a,b,col,w,h=w){kit.beam(...a,...b,w,h,col);}
function frontPanel(kit,point,l,r,z,low,high,col){
  kit.panel(point(l,low,z),point(r,low,z),point(r,high,z),point(l,high,z),col);
}

function hipRoof(kit,roofs,detail){
  const p=terminalPoint,eave=terminalEave,top=roofDeck;
  // The modern ortho resolves four short pitches around a broad, flat upper
  // deck. A single narrow ridge loses most of the roof to perspective here.
  const eaves=[[.43,1.81],[45.55,1.81],[45.55,-16.04],[.43,-16.04]].map(([x,z])=>p(x,eave,z));
  const deck=[[5.12,-3.03],[40.64,-3.03],[40.64,-10.86],[5.12,-10.86]].map(([x,z])=>p(x,top,z));
  const v=[...eaves,...deck];
  const patches=[[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7],[4,5,6,7]];
  for(const [a,b,c,d] of patches){
    const corners=[v[a],v[b],v[c],v[d]];
    if(detail)quad(roofs,corners,corners.map(([x,,z])=>[(x+1638)/3.2,(z+1490)/3.2]));
    else kit.quadFacing(...corners,paint.shingle,[0,1,0]);
  }
  if(detail){
    for(let i=0;i<4;i++){
      bar(kit,eaves[i],deck[i],paint.edge,.065,.042);
      bar(kit,eaves[i],eaves[(i+1)%4],paint.frame,.19,.13);
      bar(kit,deck[i],deck[(i+1)%4],paint.edge,.062,.051);
    }
    for(const [l,r,back,front,height] of [[13.8,20.7,-8.8,-6.05,.71],[35.4,39.35,-10.7,-3.3,.35]]){
      orientedPrism(kit,p,l,r,back,front,top,top+height,paint.edge,paint.frame);
    }
    for(const [x,z,h] of [[15,-10,.33],[25,-9.58,.72],[35,-9.43,.86]]){
      const [a,,b]=p(x,0,z);kit.cylinder(a,top-.04,b,.071,h,paint.edge,6);
    }
  }
}

// Both storeys are opaque, mipmapped wall strips. The window glass, frames and
// paint occupy one plane at one depth, including in oblique views across the bay.
function wallStrip(data,f,bottom,top,count,start,upper){
  const u=start/16,end=u+count/16, v=upper?.5:0;
  const [l,r]=f.winding>0?[f.length,0]:[0,f.length];
  quad(data,[f.p(l,bottom),f.p(r,bottom),f.p(r,top),f.p(l,top)],
    [[u,v+.001],[end,v+.001],[end,v+.499],[u,v+.499]]);
}
function terminal(kit,signs,roofs,bands,detail){
  for(const [index,ring] of outline.shops.entries()){
    const poly=worldRing(ring,terminalPoint);
    horizontal(kit,poly,arcadeSoffit,paint.edge);
    faces(poly,f=>{
      if(detail && f.length>=2){
        wallStrip(bands,f,1.45,arcadeSoffit,Math.max(1,Math.floor(f.length/2.42)),index*5,false);
      }else face(kit,f,0,f.length,1.45,arcadeSoffit,0,paint.white);
    });
  }
  const upper=worldRing(outline.upper,terminalPoint);
  horizontal(kit,upper,arcadeSoffit,paint.soffit,false);
  faces(upper,f=>{
    if(f.length<1.5){
      face(kit,f,0,f.length,arcadeSoffit,terminalEave,0,paint.white);
      return;
    }
    if(detail){
      wallStrip(bands,f,arcadeSoffit,terminalEave,Math.max(1,Math.round(f.length/1.73)),0,true);
      return;
    }
    // Far geometry partitions the wall vertically, avoiding depth overlap.
    face(kit,f,0,f.length,arcadeSoffit,7.99,0,paint.white);
    face(kit,f,0,f.length,7.99,8.15,0,paint.trim);
    face(kit,f,0,f.length,8.15,10.22,0,paint.window);
    face(kit,f,0,f.length,10.22,terminalEave,0,paint.white);
  });
  hipRoof(kit,roofs,detail);
  const p=terminalPoint;
  const tower=worldRing(outline.tower,p);
  kit.prism(tower,base,towerCap,paint.white,{top:paint.trim});
  if(detail){
    faces(tower,f=>{
      face(kit,f,0,f.length,towerCap-.23,towerCap-.02,.042,paint.trim);
      for(let y=7.4;y<towerCap-.3;y+=.26)face(kit,f,0,f.length,y,y+.013,.014,paint.frame);
    });
    banner(signs,p,31.54,36.55,3.435,8.72,towerCap-.24,0);
    banner(signs,p,.58,6.55,.108,6.82,8.61,1);
    banner(signs,p,8.97,14.36,.109,7.03,7.94,3);
    // A thin canopy covers the bank of former ticket windows at the west end.
    orientedPrism(kit,p,.52,13.48,-.02,1.66,5.32,5.48,paint.trim);
    orientedPrism(kit,p,13.48,31.2,-.02,.46,5.38,5.54,paint.trim);
    for(const x of [1.09,2.96,4.79]){
      frontPanel(kit,p,x,x+.68,.101,3.89,4.88,paint.trim);
      frontPanel(kit,p,x+.08,x+.60,.11,4.04,4.79,paint.cream);
    }
    for(let x=1.15;x<12.9;x+=2.43){
      orientedPrism(kit,p,x-.089,x+.089,1.36,1.53,base,5.32,paint.frame);
    }
    for(const [l,r] of [[.55,6.57],[20.35,31.88],[39.43,44.9]]){
      frontPanel(kit,p,l,r,.098,6.03,6.29,paint.trim);
    }
  }
}
function fasciaArtwork(data,f,s,e,low,high,offset,slot){
  const u=(slot%2)*.5,v=1-(Math.floor(slot/2)+1)*.25;
  const [l,r]=f.winding>0?[e,s]:[s,e];
  quad(data,[f.p(l,low,offset),f.p(r,low,offset),f.p(r,high,offset),f.p(l,high,offset)],
    [[u,v],[u+.5,v],[u+.5,v+.25],[u,v+.25]]);
}
function restaurant(kit,signs,glazing,detail){
  const ring=worldRing(outline.restaurant,terminalPoint);
  horizontal(kit,ring,8.32,paint.edge);
  faces(ring,f=>{
    face(kit,f,0,f.length,base,6.13,.0,paint.cream);
    face(kit,f,0,f.length,6.13,8.32,.035,paint.dark);
    if(f.length<8.8||f.length>9.4||!detail)return;
    fasciaArtwork(signs,f,.0,f.length,6.14,8.31,.046,4);
    const width=f.length/6;
    for(let j=0;j<6;j++)pane(kit,glazing,f,j*width+.075,(j+1)*width-.075,base+.68,6.04,j+3);
    for(let j=1;j<18;j+=2){
      const left=f.length*(j-.19)/18,right=f.length*(j+.19)/18;
      face(kit,f,left,right,8.22,8.27,.060,paint.cream);
    }
  });
}
function service(kit,b,signs,detail) {
  const poly=b.footprint;kit.prism(poly,2.12,serviceCap,paint.wall,{top:paint.teal});
  faces(poly,f=>{
    face(kit,f,0,f.length,5.64,serviceCap,.027,paint.teal);
    if(f.length>.33)face(kit,f,.14,f.length-.14,serviceCap-.10,serviceCap,.036,paint.edge);
    face(kit,f,0,f.length,5.50,5.67,.026,paint.trim);
    if(detail&&f.length>4.7){
      fasciaArtwork(signs,f,.08,f.length-.08,2.96,5.48,.056,5);
      face(kit,f,f.length*.28,f.length*.70,6.01,serviceCap-.26,.035,paint.frame);
    }
  });
}

function ticketOffice(kit,signs,detail){
  const p=ticketPoint,h=boothFloor;
  const ring=worldRing(ticketRing,p);
  kit.prism(ring,h-.15,h+3.67,paint.yellow,{top:paint.shingle});
  faces(ring,f=>{
    face(kit,f,0,f.length,h,h+.19,.018,paint.blue);
    face(kit,f,0,f.length,h+3.49,h+3.69,.028,paint.blue);
    if(detail)for(let y=h+.26;y<h+3.45;y+=.275)face(kit,f,0,f.length,y,y+.016,.009,paint.gold);
  });
  // The center gable projects above the two low square ticket bays.
  for(const z of [-2.04,2.04])kit.triFacing(p(-1.38,h+3.48,z),p(1.38,h+3.48,z),p(0,h+5.32,z),paint.yellow,[0,0,Math.sign(z)]);
  for(const x of [-1.38,1.38]){
    kit.quadFacing(p(x,h+3.56,2.09),p(x,h+3.56,-2.09),p(0,h+5.36,-2.09),p(0,h+5.36,2.09),paint.shingle,[0,1,0]);
    if(detail)bar(kit,p(x,h+3.56,2.11),p(0,h+5.36,2.11),paint.blue,.18,.17);
  }
  if(!detail)return;
  for(const x of [-3.57,-1.32,1.32,3.57])orientedPrism(kit,p,x-.061,x+.061,1.96,2.043,h,h+3.51,paint.blue);
  for(const x of [-2.43,0,2.43]){
    const w=x===0?1.72:1.56;
    frontPanel(kit,p,x-w/2-.09,x+w/2+.09,2.054,h+.68,h+2.70,paint.blue);
    frontPanel(kit,p,x-w/2,x+w/2,2.066,h+.77,h+2.61,paint.window);
    bar(kit,p(x-w*.55,h+.76,2.15),p(x+w*.55,h+.76,2.15),paint.cream,.24,.08);
    bar(kit,p(x,h+1.96,2.08),p(x,h+2.61,2.08),paint.frame,.049,.049);
    if(x!==0){
      const a=x+.12;
      frontPanel(kit,p,a-.29,a+.29,2.079,h+.92,h+1.68,paint.cream);
      for(let j=0;j<3;j++)frontPanel(kit,p,a-.21,a+.21,2.089,h+1.31+j*.095,h+1.33+j*.095,paint.teal);
    }
    for(let j=0;j<24;j++){
      const l=x-w*.61+j*w*1.22/24,r=l+w*1.22/24;
      const a=p(l,h+2.92,2.05),b=p(r,h+2.92,2.05),c=p(r,h+2.57,2.48),d=p(l,h+2.57,2.48);
      kit.panel(a,b,c,d,j%4===0?paint.light:paint.awning);
    }
  }
  for(let j=0;j<6;j++){
    const half=.63-j*.088;
    frontPanel(kit,p,-half,half,2.079,h+4.17+j*.093,h+4.20+j*.093,paint.foot);
  }
  for(const x of [-3.62,-1.39,1.39,3.62])orientedPrism(kit,p,x-.053,x+.053,1.96,2.05,h+3.65,h+3.87,paint.blue);
  banner(signs,p,-1.04,1.04,2.076,h+2.88,h+4.11,2);
}
function mapped(data,url,repeat){
  if(!data.xyz.length)return null;
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(data.xyz,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(data.uv,2));
  g.computeVertexNormals();g.computeBoundingSphere();
  const m=new T.MeshStandardMaterial({side:T.DoubleSide,color:repeat?0x706f6c:0xf6eee0,roughness:.94});
  const mesh=new T.Mesh(g,m);mesh.receiveShadow=true;mesh.visible=repeat;
  if(typeof document!=='undefined'&&document.createElementNS){
    const texture=new T.TextureLoader().load(url,t=>{
      t.colorSpace=T.SRGBColorSpace;t.anisotropy=roleAnisotropy('facade',8);
      if(repeat)t.wrapS=T.RepeatWrapping;
      if(repeat&&url!==bandsURL)t.wrapT=T.RepeatWrapping;
      m.map=t;m.color.set(0xffffff);m.needsUpdate=true;mesh.visible=true;
    });
    m.addEventListener('dispose',()=>texture.dispose());
  }
  return mesh;
}

export function addPier41Buildings(scene,world){
  let main,small;
  for(const tile of world.tiles){
    if(tile.pier41TerminalSource)main=tile.pier41TerminalSource;
    if(tile.pier41ServiceSource)small=tile.pier41ServiceSource;
    for(const b of tile.buildings){
      if(b.id===TERMINAL)main=b;
      if(b.id===SERVICE)small=b;
    }
  }
  const group=new T.Group();group.name='Pier 41 Marine Terminal and West Marina tickets';
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.87});
  const levels=[true,false].map(detail=>{
    const kit=new Builder(),signs=detailData(),roofs=detailData(),glazing=detailData(),bands=detailData();
    if(main){terminal(kit,signs,roofs,bands,detail);restaurant(kit,signs,glazing,detail);ticketOffice(kit,signs,detail);}
    if(small)service(kit,small,signs,detail);
    const lod=new T.Group();lod.visible=detail;lod.name=detail?'Near ferry buildings':'Distant ferry buildings';
    const building=new T.Mesh(kit.geometry(),material);building.castShadow=detail;building.receiveShadow=true;
    lod.add(building);
    if(detail)for(const mesh of [mapped(signs,detailURL,false),mapped(roofs,roofURL,true),mapped(glazing,glazingURL,false),mapped(bands,bandsURL,true)])if(mesh)lod.add(mesh);
    group.add(lod);return lod;
  });
  scene.add(group);
  function update(eye){
    const d=(eye.x+1576)**2+(eye.z+1487)**2+(eye.y-7)**2,near=d<(levels[0].visible?515:450)**2;
    levels[0].visible=near;levels[1].visible=!near;
  }
  return {group,replacedBuildings:[main,small].filter(Boolean),update};
}
