import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { agricultureKit } from './agriculture-materials.js';
import { triangulate } from '../marina-landmarks/geometry.js';
import { axis, length, point, shell, entry, awnings, roofFaces, roofBreaks, roofPlant, mainY, awningY } from './battery-restaurant-site.mjs';

const timber=0x775346,frame=0x343738,base=1.70,sill=4.10,head=5.64;
const ends=[[0,2.08],[12.97,entry.a],[entry.b,16.27],[23.19,length]];
function skin(k,mat,color,ring,y){
  for(const triangle of triangulate(ring))k.face(mat,color,triangle.map(([u,d])=>[u,typeof y==='function'?y(d):y,d]));
}
function edge(k,material,color,a,b,lowA,lowB,highA,highB){
  k.face(material,color,[[a[0],lowA,a[1]],[b[0],lowB,b[1]],[b[0],highB,b[1]],[a[0],highA,a[1]]]);
}
function backRooms(k,l,r){
  const cells=Math.round((r-l)/3.2);
  for(let j=0;j<cells;j++){
    const a=l+(r-l)*j/cells,b=l+(r-l)*(j+1)/cells,m=(a+b)/2,d=2.04+(j%2)*.43;
    k.box('solid',0x4d3731,a,b,3.42,4.20,.28,d);
    const occupied=j%2===0;
    k.panel(occupied?'room':'solid',j%2?0x5c5146:0x756456,a,b,4.20,5.66,d);
    // The fixed banquette has a shallow wood rail and a framed mirror. These
    // break the backdrop behind the dining tables even when a bay is unlit.
    k.box('solid',0x594b40,a+.21,b-.21,4.38,4.44,d-.07,d);
    if(j%2===0){
      k.box('solid',0x584f46,m-.51,m+.51,4.63,5.12,d-.08,d);
      k.panel('glass',0x83918d,m-.45,m+.45,4.69,5.06,d-.086);
    }
    k.box('solid',0x755345,a,b,5.61,5.68,.30,d);
    k.box('solid',0x64473c,a,a+.07,4.18,5.64,.61,d);
    // Fixed banquette, two seats and table behind each window.
    k.box('solid',0x79483e,a+.10,b-.13,3.94,4.24,d-.48,d-.12);
    k.box('solid',0x805047,a+.10,b-.13,4.16,4.37,d-.20,d-.11);
    k.box('solid',0xb28c65,m-.49,m+.49,4.20,4.26,.92,1.51);
    k.box('solid',frame,m-.05,m+.05,3.61,4.20,1.17,1.24);
    k.box('solid',0x51443a,m-.014,m+.014,5.23,5.61,1.42,1.45);
    k.box(occupied?'room':'solid',0xc3ad8a,m-.14,m+.14,5.15,5.25,1.34,1.53);
    k.box('solid',0x77604b,m-.16,m+.16,5.24,5.28,1.32,1.55);
  }
}
function windowBank(k,l,r){
  const inset=.23,bays=Math.round((r-l)/1.83);
  k.box('cedar',timber,l,r,base,sill,0,.30);
  k.box('solid',0x836d56,l,r,sill-.035,sill+.035,-.087,inset+.025);
  k.box('solid',frame,l,r,head-.045,head+.02,-.013,inset+.02);
  backRooms(k,l,r);
  for(let j=0;j<bays;j++){
    const a=l+(r-l)*j/bays,b=l+(r-l)*(j+1)/bays;
    k.box('solid',frame,a,a+.073,sill,head,.025,inset+.04);
    k.panel('glass',j%2?0x54666a:0x596e69,a+.072,b-.031,sill+.045,head-.035,inset);
    k.box('solid',0x51483c,a+.035,b-.01,5.30,5.332,inset-.042,inset+.02);
  }
  k.box('solid',frame,r-.08,r,sill,head,.025,inset+.04);
}
function makeEntrance(k,grade){
  const {a,b,depth:d}=entry;
  k.box('cedar',0x704d3d,a,a+.10,base,5.63,0,d);
  k.box('cedar',0x704d3d,b-.10,b,base,5.63,0,d);
  k.box('solid',0x5d5348,a,b,5.58,5.66,0,d);
  const y=grade;
  // Street paving continues under the hard porch. The two closed leaves meet
  // that paving directly, with an inset metal threshold below the latch.
  k.box('solid',0x706a61,a+.10,b-.10,y-.05,y+.015,d-.11,d+.025);
  k.panel('room',0xa68d72,a+.10,b-.10,y+.31,5.52,d+1.82);
  k.box('solid',0x5b473e,a+.10,b-.10,5.50,5.58,d,d+1.83);
  k.box('cedar',0x6b4b3b,a+.10,a+.17,y,5.51,d,d+1.83);
  k.box('solid',0x655346,a+.09,b-.09,5.43,5.59,d,d+.075);
  for(let j=0;j<2;j++){
    const l=a+.20+j*(b-a-.40)/2,r=a+.20+(j+1)*(b-a-.40)/2;
    k.panel('glass',0x96a69f,l+.068,r-.068,y+.40,5.43,d-.015);
    k.box('solid',frame,l,l+.068,y,5.46,d-.025,d+.05);
    k.box('solid',frame,r-.068,r,y,5.46,d-.025,d+.05);
    k.box('solid',0x615344,l+.068,r-.068,y,y+.40,d-.025,d+.05);
    k.box('solid',frame,l,r,y+.95,y+1.00,d-.03,d+.04);
    k.box('solid',frame,l,r,y+.32,y+.39,d-.036,d);
    k.box('solid',0xc2b29a,j===0?r-.15:l+.12,j===0?r-.115:l+.155,y+.82,y+1.17,d-.10,d);
  }
}
function roundedAndRear(k){
  for(let i=0;i<shell.length-1;i++){
    const a=shell[i],b=shell[i+1];
    const roofAt=([u,d])=>u<.64?5.87:mainY(d);
    const ya=roofAt(a),yb=roofAt(b);
    if(i<=8){
      const len=Math.hypot(b[0]-a[0],b[1]-a[1]),mx=(a[0]+b[0])/2,mz=(a[1]+b[1])/2;
      const across=[(b[0]-a[0])/len,(b[1]-a[1])/len];
      const inward=[-across[1],across[0]];
      // Find the inside of each of the oblique segments against the room center.
      if((7-mx)*inward[0]+(5-mz)*inward[1]<0){inward[0]*=-1;inward[1]*=-1;}
      function p(t,f=0){return [a[0]+across[0]*t+inward[0]*f,a[1]+across[1]*t+inward[1]*f];}
      edge(k,'cedar',timber,a,b,base,base,4.06,4.06);
      edge(k,'cedar',0x63483f,a,b,5.39,5.39,ya,yb);
      edge(k,'solid',frame,a,p(.12),4.04,4.04,5.44,5.44);
      edge(k,'solid',frame,p(len-.12),b,4.04,4.04,5.44,5.44);
      edge(k,'glass',0x849d9b,p(.11,.10),p(len-.11,.10),4.06,4.06,5.41,5.41);
      if(i>2)edge(k,i===4?'room':'solid',i===4?0x80725d:0x605c52,p(.05,.93),p(len-.05,.93),3.97,3.97,5.46,5.46);
      edge(k,'solid',0x6d5748,p(0,-.035),p(len,-.035),4.04,4.04,4.105,4.105);
    }else{
      const cuts=[0,1];
      for(const [d]of roofBreaks){const t=(d-a[1])/(b[1]-a[1]);if(t>0&&t<1)cuts.push(t);}
      cuts.sort((x,y)=>x-y);
      const p=t=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
      for(let j=1;j<cuts.length;j++){const x=p(cuts[j-1]),z=p(cuts[j]);edge(k,'cedar',0x715342,x,z,base,base,roofAt(x),roofAt(z));}
    }
  }
}
function roof(k,far=false){
  for(const [i,f]of roofFaces.entries())skin(k,far?'far':(i===0||i===4?'solid':'roof'),i===0||i===4?0x88847c:0x72675b,f.polygon,f.height);
  // The pitched kitchen/dining roof finishes just south of the round flat cap.
  for(const [i,face] of roofFaces.entries()){
    if(i===0)continue;
    const points=face.polygon.filter(v=>Math.abs(v[0]-.64)<1e-5);
    if(points.length>=2)edge(k,far?'far':'cedar',0x694e40,points[0],points.at(-1),5.866,5.866,mainY(points[0][1]),mainY(points.at(-1)[1]));
  }
  if(!far)for(const [a,b,c,d,y]of roofPlant){
    k.box('solid',0x7d827d,a,b,6.16,y,c,d);
    k.box('solid',0x979894,a-.04,b+.04,y-.055,y,c-.04,d+.04);
    for(let t=a+.09;t<b-.10;t+=.18)k.panel('solid',0x4f5351,t,t+.055,6.35,y-.11,c-.005);
  }
}
function front(k,grade){
  for(const [l,r]of ends)k.box('cedar',timber,l,r,base,head+.03,0,.22);
  k.box('cedar',0x795247,0,length,head,5.99,-.048,.35);
  k.box('solid',0x9b8470,0,length,5.96,6.015,-.06,.02);
  windowBank(k,2.08,12.97);windowBank(k,16.27,23.19);makeEntrance(k,grade);
  for(const [a,b]of awnings){
    const bays=Math.ceil((b-a)/2.3);
    for(let j=0;j<bays;j++){
      const l=a+(b-a)*j/bays,r=a+(b-a)*(j+1)/bays;
      k.face('canvas',j%2?0x98514e:0x9f5451,[[l,awningY(-.02),-.02],[r,awningY(-.02),-.02],[r,awningY(-2.65),-2.65],[l,awningY(-2.65),-2.65]]);
      k.panel('canvas',0x8c4544,l,r,awningY(-2.65)-.125,awningY(-2.65),-2.65);
      k.face('solid',0x685a51,[[l,5.86,-.032],[l+.032,5.86,-.032],[l+.032,5.46,-2.63],[l,5.46,-2.63]]);
    }
    for(const u of [a,b])k.face('canvas',0x874643,[[u,5.93,-.02],[u,5.42,-2.65],[u,5.54,-2.65]]);
  }
  roof(k);roundedAndRear(k);
}
function buildMaterials(){
  const material=(name,opts={})=>new T.MeshStandardMaterial({name:'Battery restaurant '+name,side:T.DoubleSide,vertexColors:true,roughness:.81,...opts});
  const m={cedar:material('board cladding'),solid:material('roof membrane and fittings'),roof:material('weathered shingle'),canvas:material('canvas sunscreens'),glass:material('recessed glazing',{transparent:true,opacity:.20,roughness:.16,metalness:.23,depthWrite:false,forceSinglePass:true}),room:material('dining room',{emissive:0xffca92,emissiveIntensity:0}),far:material('distant shell')};
  m.room.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vRoom;').replace('#include <begin_vertex>','#include <begin_vertex>\nvRoom=position;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vRoom;').replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
      float lampOffset=abs(mod(vRoom.x-.68,3.52)-1.76);
      float spill=exp(-.74*lampOffset*lampOffset-.64*pow(vRoom.y-5.23,2.));
      totalEmissiveRadiance*=.085+.915*spill;`);
  };
  m.room.customProgramCacheKey=()=>'battery-dining-local-pendants';
  const textures=[];
  if(typeof document!=='undefined'&&document.createElementNS){
    const loader=new T.TextureLoader();
    const sets=[
      ['cedar',new URL('../marina-houses/textures/siding-cedar_albedo-tint.webp',import.meta.url),new URL('../marina-houses/textures/siding-cedar_normal.webp',import.meta.url),.36],
      ['roof',new URL('../marina-houses/textures/roof-asphalt-shingle_albedo-tint.webp',import.meta.url),new URL('../marina-houses/textures/roof-asphalt-shingle_normal.webp',import.meta.url),.60],
      ['canvas',new URL('../marina-houses/textures/canvas-plain_albedo.webp',import.meta.url),new URL('../marina-houses/textures/canvas-plain_normal.webp',import.meta.url),.15]];
    for(const [name,albedo,normal,strength]of sets){
      const pair=[albedo,normal].map(url=>loader.load(url.href));
      for(const texture of pair){texture.wrapS=texture.wrapT=T.RepeatWrapping;texture.anisotropy=roleAnisotropy('facade',4);textures.push(texture);}
      pair[0].colorSpace=T.SRGBColorSpace;[m[name].map,m[name].normalMap]=pair;m[name].normalScale.setScalar(strength);
    }
  }
  return {m,textures};
}
function assemble(k,m){
  const group=new T.Group();
  for(const [name,builder]of k.builders){
    const geo=builder.geometry(),p=geo.attributes.position,n=geo.attributes.normal,uv=[];
    if(['cedar','canvas','roof'].includes(name)){
      for(let i=0;i<p.count;i++){
        const horizontal=Math.abs(n.getY(i))>.6;
        uv.push((horizontal?p.getX(i):p.getX(i)*n.getZ(i)-p.getZ(i)*n.getX(i))*.56,(horizontal?p.getZ(i):p.getY(i))*.56);
      }
      geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    }
    const mesh=new T.Mesh(geo,m[name]);mesh.name=m[name].name;mesh.castShadow=name==='roof'||name==='cedar';mesh.receiveShadow=true;group.add(mesh);
  }
  return group;
}
export function createBatteryRestaurant(getGrade){
  const near=agricultureKit(),far=agricultureKit(),{m,textures}=buildMaterials();
  const [x,z]=point((entry.a+entry.b)/2,entry.depth);const grade=getGrade?.(x,z)??3.4;
  front(near,Number.isFinite(grade)?grade:3.4);
  let prior=shell.at(-1);
  for(const next of shell){const y=p=>p[0]<.64?5.87:mainY(p[1]);edge(far,'far',0x705345,prior,next,base,base,y(prior),y(next));prior=next;}
  roof(far,true);
  for(const [a,b]of awnings)far.panel('far',0x844b48,a,b,5.49,5.62,-2.65);
  const group=new T.LOD(),[nx,nz]=point(0,0);
  group.name='1300 Battery restaurant';group.addLevel(assemble(near,m),0);const distant=assemble(far,m);distant.visible=false;group.addLevel(distant,125,.08);
  group.position.set(nx,0,nz);group.rotation.y=-Math.atan2(axis[1],axis[0]);group.scale.z=-1;
  group.userData.setNight=value=>{m.room.emissiveIntensity=4.8*value;m.glass.opacity=.20-.11*value;};
  group.userData.dispose=()=>{group.traverse(o=>o.geometry?.dispose());Object.values(m).forEach(mat=>mat.dispose());textures.forEach(tex=>tex.dispose());};
  return group;
}
