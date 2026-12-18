import {Group,MathUtils} from 'three';
import {agricultureKit} from './agriculture-materials.js';
import {finishPierNineWing} from './pier-nine-south.js';
import {pier19 as s,sidePlan,sideDoor,sideGlass,side19,roof19,paving19,returnGrade,apronOuter,apronBack,local19,P19} from './pier-nineteen-south-site.mjs';

const wall=0xd8d8d0,frame=0xe3e1d8,joint=0xa2a69e,iron=0x48514b;
const frontMap=(u,y,q)=>[u,y,s.face+q];
const sideMap=(t,y,q)=>{const [u,d]=sidePlan(t,q);return [u,y,d];};

// Use the same painted joinery and measured sill profile on both faces of
// this short corner office. Directions are relative to each surveyed face.
function oriented(kit,map){
  const face=(key,color,points)=>kit.face(key,color,points.map(p=>map(...p)));
  function quad(key,color,a,b,c,d){face(key,color,[a,b,c,d]);}
  function panel(key,color,l,r,y,h,q){
    if(r>l&&h>y)quad(key,color,[l,y,q],[l,h,q],[r,h,q],[r,y,q]);
  }
  function box(key,color,l,r,y,h,q,k){
    if(r<=l||h<=y)return;
    panel(key,color,l,r,y,h,q);panel(key,color,l,r,y,h,k);
    for(const v of [l,r])quad(key,color,[v,y,q],[v,y,k],[v,h,k],[v,h,q]);
    for(const v of [y,h])quad(key,color,[l,v,q],[r,v,q],[r,v,k],[l,v,k]);
  }
  return {face,quad,panel,box};
}
function bank(k,open,door,which){
  const {box,quad,panel}=k,[a,b]=open,w=b-a,low=door?s.grade:s.sill,high=s.head;
  const glassDepth=door?.37:.34,back=1.75;
  for(const u of [a,b])quad('stone',0xbec0b7,[u,low,-.012],[u,high,-.012],[u,high,glassDepth+.11],[u,low,glassDepth+.11]);
  quad('stone',0xa9ada4,[a,high,-.012],[b,high,-.012],[b,high,glassDepth+.10],[a,high,glassDepth+.10]);
  quad('stone',0xd0cfc2,[a,low-.018,-.10],[a,low+.01,glassDepth+.09],[b,low+.01,glassDepth+.09],[b,low-.018,-.10]);
  for(const u of [a-.055,b])box('stone',frame,u,u+.055,low,high+.058,-.036,.008);
  box('stone',frame,a-.055,b+.055,high,high+.065,-.037,.012);
  if(!door)box('stone',0xc8c8bd,a-.045,b+.045,low-.093,low-.015,-.13,.018);
  const base=door?s.rail:low;
  // Side reveals, deep enclosed soffit and return of the service room.
  for(const u of [a,b])quad('room',0x444946,[u,base,glassDepth],[u,high,glassDepth],[u,high,back],[u,base,back]);
  for(const y of [base,high])quad('room',y===base?0x70716a:0x323733,[a,y,glassDepth],[b,y,glassDepth],[b,y,back],[a,y,back]);
  panel('light',which===1?0x596161:which===2?0x414b48:0x3a4140,a,b,base,high,back);
  // Deeper vertical frames and a narrow ledge show through the panes.
  box('room',0x363c37,a+w*.72,a+w*.72+.048,base,high,1.12,1.18);
  box('room',0x494c44,a,b,base+.73,base+.775,1.25,1.47);
  const cols=4,rows=door?5:7;
  const paneColors=[0x80928d,0x748782,0x627774,0x94a19a,0x6c807f,0x7d8c84,0x89948a,0x637772];
  for(let i=0;i<cols;i++)for(let j=0;j<rows;j++){
    const left=a+w*i/cols,right=a+w*(i+1)/cols,lo=base+(high-base)*j/rows,hi=base+(high-base)*(j+1)/rows;
    panel('glass',paneColors[(i*3+j*5+which*2)%paneColors.length],left,right,lo,hi,glassDepth);
  }
  for(let i=0;i<=cols;i++){
    const u=a+w*i/cols,half=i===0||i===cols?.036:i===2?.019:.012;
    box('metal',iron,u-half,u+half,base,high,glassDepth-.043,glassDepth+.018);
  }
  for(let j=0;j<=rows;j++){
    const y=base+(high-base)*j/rows;
    const half=j===0||j===rows?.042:j===2||j===rows-1?.027:.014;
    box('metal',j===2?0x566057:iron,a,b,y-half,y+half,glassDepth-.051,glassDepth+.022);
  }
  // The central pivoted vent has its own inset steel frame and latch.
  const y0=base+2*(high-base)/rows,y1=base+(rows-1)*(high-base)/rows;
  for(const u of [a+w*.25+.015,b-w*.25-.015])box('metal',0x626b5e,u-.011,u+.011,y0,y1,glassDepth-.058,glassDepth-.038);
  box('metal',0x727b69,a+w*.49,a+w*.54,y0+.041,y0+.063,glassDepth-.087,glassDepth-.047);
  if(!door)return;
  const mid=(a+b)/2,q=s.leaf,green=[0x72786a,0x596254];
  for(const [i,l,r] of [[0,a,mid-.009],[1,mid+.009,b]]){
    box('wood',green[i],l,r,low-.014,s.rail-.025,q-.035,q+.035);
    for(const [bottom,top] of [[low+.13,low+1.04],[low+1.14,s.rail-.14]]){
      panel('wood',i===0?0x697264:0x515a4f,l+.097,r-.095,bottom,top,q-.036);
      for(const u of [l+.075,r-.094])box('wood',0x7a8071,u,u+.020,bottom-.025,top+.024,q-.058,q-.037);
      for(const h of [bottom-.023,top])box('wood',0x646d60,l+.075,r-.075,h,h+.022,q-.057,q-.037);
    }
    box('metal',0x474a3e,i?l+.09:r-.14,i?l+.125:r-.105,low+.94,low+1.13,q-.074,q-.04);
    box('metal',0x797969,i?l+.10:r-.18,i?l+.20:r-.115,low+1.075,low+1.103,q-.115,q-.067);
  }
}
function elevation(k,start,end,door,windows,pilasters){
  const apertures=[door,...windows].sort((a,b)=>a[0]-b[0]);
  let last=start;
  for(const [l,r] of apertures){
    if(l>last)k.panel('stone',wall,last,l,1.54,s.head,0);
    if(l!==door[0])k.panel('stone',wall,l,r,1.54,s.sill,0);
    last=r;
  }
  k.panel('stone',wall,last,end,1.54,s.head,0);
  k.panel('stone',wall,start,end,s.head,11.40,0);
  // The smooth infill has fine warm grey ashlar joints. Quoins project with
  // deeper channel joints, and both ends carry a continuous raised plinth.
  for(const [l,r] of [[start,door[0]],[door[1],end]]){
    k.box('stone',0xc1c3ba,l,r,1.56,s.grade+.63,-.119,.007);
    k.box('stone',0xd8d9ce,l,r,s.grade+.63,s.grade+.69,-.139,.007);
    k.box('stone',0xd0d1c8,l,r,s.grade+.69,s.sill-.024,-.073,.004);
    k.box('stone',frame,l,r,s.sill-.035,s.sill+.018,-.083,.005);
  }
  for(const [l,r] of pilasters){
    k.box('stone',joint,l,r,s.sill+.017,11.12,-.043,.006);
    for(let h=s.sill+.04;h<11.11;h+=.573)k.box('stone',0xdadbd4,l,r,h,Math.min(h+.526,11.12),-.094,-.042);
  }
  for(let y=s.sill+.56,n=0;y<11.12;y+=.573,n++){
    let intervals=[[start,end]];
    if(y<=s.head)for(const [a,b] of apertures){
      intervals=intervals.flatMap(([l,r])=>[[l,Math.min(r,a-.059)],[Math.max(l,b+.059),r]].filter(([l,r])=>r>l));
    }
    for(const [l,r] of intervals){
      k.panel('stone',0xbfc2b9,l,r,y,y+.009,-.003);
      for(let u=start+.65+1.22*(n%2);u<end;u+=2.49)if(u>l&&u<r)k.panel('stone',0xc8cbc2,u,u+.008,y+.01,y+.562,-.003);
    }
  }
}
function cornice(kit){
  const profile=[[.07,10.91],[-.07,10.91],[-.07,11.02],[-.19,11.055],[-.19,11.14],[-.27,11.19],[-.29,11.36],[-.61,11.58],[-.61,11.75],[-.46,11.75],[-.46,11.99],[-.245,11.99],[-.245,12.23],[-.196,s.cap],[.30,s.cap],[.32,12.23],[.32,11.55],[.47,11.57]];
  function p(q,y,i){
    if(i===0)return [s.start,y,s.face+q];
    if(i===1)return [s.end-q+s.cornerDrift*q,y,s.face+q];
    const d=s.run;return [side19(d)-q,y,d];
  }
  for(let i=0;i+1<profile.length;i++){
    const [a,y]=profile[i],[b,h]=profile[i+1],col=[0xc6c7bd,0xdedfd6,0xa8ada4,0xc6c8bd,0xdadad0,0xc7c7be,0xb9bdb3,0xe5e4d9,0xc6c8bc,0xe0e0d6,0xd2d2c9,0xdadbd2,0xe4e5db,0xcdd0c6,0xb4b8b1,0x959a92,0x92968c][i];
    for(let j=0;j<2;j++)kit.face('stone',col,[p(a,y,j),p(a,y,j+1),p(b,h,j+1),p(b,h,j)]);
  }
  for(let j=0;j<2;j++){
    const edge=(q,i)=>{const v=p(q,0,i);v[1]=roof19(v[2])+.009;return v;};
    kit.face('room',0x959a8f,[p(.47,11.57,j),p(.47,11.57,j+1),edge(.65,j+1),edge(.65,j)]);
  }
  for(const j of [0,2])kit.face('stone',wall,profile.map(([q,y])=>p(q,y,j)));
}
function envelope(kit,ground){
  const front=oriented(kit,frontMap),side=oriented(kit,sideMap);
  elevation(front,s.start,s.end,s.door,s.windows,s.pilasters);
  elevation(side,0,s.run-s.face,sideDoor,[sideGlass],[[0,1.03],[s.run-s.face-1.10,s.run-s.face]]);
  bank(front,s.door,true,0);s.windows.forEach((span,i)=>bank(front,span,false,i+1));
  bank(side,sideDoor,true,3);bank(side,sideGlass,false,4);
  cornice(kit);
  const {face,panel}=kit;
  // Join the low roof to original inland warehouse at its first measured
  // change of slope. The secondary jog behind the return keeps its old skin.
  for(let i=0;i<8;i++){
    const a=s.face+(s.run-s.face)*i/8,b=s.face+(s.run-s.face)*(i+1)/8;
    face('room',i%2?0x898e86:0x8c9089,[[s.start,roof19(a),a],[side19(a),roof19(a),a],[side19(b),roof19(b),b],[s.start,roof19(b),b]]);
    if(b>0){const a0=Math.max(0,a);face('room',0x8a9088,[[0,roof19(a0),a0],[s.start,roof19(a0),a0],[s.start,roof19(b),b],[0,roof19(b),b]]);}
  }
  panel('room',0x97998d,0,local19(-535.54,-745.16)[0],roof19(s.run),s.roof,s.run);
  panel('stone',0xc9cbc2,local19(-535.54,-745.16)[0],side19(s.run),2.78,roof19(s.run),s.run);
  face('room',0xa0a39a,[[0,roof19(0),0],[0,s.roof,0],[0,s.roof,s.run],[0,roof19(s.run),s.run]]);
  // A narrow plain connection carries the original neighboring wall up to
  // the measured start of the independent southern office.
  panel('stone',0xd6d6cd,0,s.start,2.68,s.roof,0);
  face('stone',0xd3d3c9,[[s.start,2.70,s.face],[s.start,s.roof,s.face],[s.start,s.roof,.004],[s.start,2.70,.004]]);
  face('stone',0xb8bcb1,[[0,s.roof,0],[s.start,s.roof,0],[s.start,s.roof,2.40],[0,s.roof,2.40]]);
  panel('room',0xacafa5,0,s.start,roof19(2.4),s.roof,2.40);
  face('stone',0xcbd0c5,[[s.start,roof19(0),0],[s.start,s.roof,0],[s.start,s.roof,2.40],[s.start,roof19(2.40),2.40]]);
  const ds=[-4.35,-3.3,-2.05,-1.16,s.face],us=[0,1.18,2.82,4.52,6.31,8.57,10.79,13.28,s.end-.99,s.end];
  for(let i=1;i<us.length;i++)for(let j=1;j<ds.length;j++){
    const points=[[us[i-1],ds[j-1]],[us[i],ds[j-1]],[us[i],ds[j]],[us[i-1],ds[j]]];
    face('paving',0xbbbbb0,points.map(([u,d])=>[u,paving19(u,d,ground),d]));
  }
  const out=[apronOuter,-11.6,-10.8,-10,-9.2,-8.4,-7.6,-6.8,-5.9,-5.1,-4.9,-4.65,-4.22,-3.79,-3.36,-3.03,-2.76,-2,-1,0];
  const pave=(t,q)=>{const [u,d]=sidePlan(t,q);return [u,returnGrade(t,q,ground),d];};
  const rows=q=>[-4.35,-3.5,-2.7,-1.75,s.face,.35,1.32,2.25,3.20,4.10,5.1,6.09,7,7.76,8.63,9.32,10,
    ...[.25,.5,.75,1].map(f=>10+(apronBack(q)-10)*f)].map(d=>d-s.face);
  for(let i=1;i<out.length;i++){
    const q=out[i-1],r=out[i],a=rows(q),b=rows(r);
    for(let j=1;j<a.length;j++)face('paving',0xbdbeb1,[pave(a[j-1],q),pave(a[j],q),pave(b[j],r),pave(b[j-1],r)]);
    if(q< -3.03){
      const left=pave(a.at(-1),q),right=pave(b.at(-1),r);
      const toe=([u,y,d])=>{const [x,,z]=P19(u,0,d);return [u,Math.min(y-.012,ground(x,z)-.019),d];};
      face('stone',0x9eaa9e,[left,right,toe(right),toe(left)]);
    }
  }
  face('paving',0xc4c4b7,[pave(sideDoor[0],0),pave(sideDoor[1],0),pave(sideDoor[1],s.leaf),pave(sideDoor[0],s.leaf)]);
  const [a,b]=s.door;
  face('paving',0xb0b1a6,[[a,s.grade,s.face],[b,s.grade,s.face],[b,s.grade,s.face+s.leaf],[a,s.grade,s.face+s.leaf]]);
}
function finishes(group){
  const get=name=>group.getObjectByName(name).material;
  const plaster=get('Pier Nine cast stone'),coat=plaster.onBeforeCompile;
  plaster.onBeforeCompile=shader=>{
    coat(shader);
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      float v=vMasonry.x, y=vMasonry.y;
      float runoff=.56+.23*sin(v*4.3)+.11*cos(v*17.4)+.09*cos(v*33.);
      float foot=1.-smoothstep(3.59,3.82+.16*runoff,y);
      float belts=smoothstep(4.54,4.74,y)*(1.-smoothstep(4.77,4.88,y));
      diffuseColor.rgb*=1.-vec3(.23,.24,.26)*foot-.068*runoff*belts;`);
  };
  plaster.customProgramCacheKey=()=>'pier19-wing-salt-stucco';
  const leaves=get('Pier Nine oxblood painted leaves');
  leaves.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vLeaf;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvLeaf=position;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vLeaf;')
      .replace('#include <map_fragment>',`#include <map_fragment>
        vec2 p=vec2(vLeaf.x+.78*vLeaf.z,vLeaf.y);
        float erosion=sin(14.7*p.x+4.1*sin(13.2*p.y))+sin(11.9*p.y-2.2*p.x)+.7*cos(36.3*p.x+22.8*p.y);
        float chipped=smoothstep(1.48,2.02,erosion)*(.4+.6*(1.-smoothstep(3.66,5.80,p.y)));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.13,.128,.100),.61*chipped);`);
  };
  leaves.customProgramCacheKey=()=>'pier19-leaf-patina';
  const night={value:0},glass=get('Pier Nine green-gray industrial glass'),room=get('Pier Nine interior jamb light');
  glass.onBeforeCompile=shader=>{
    shader.uniforms.uWingNight=night;
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nuniform float uWingNight;')
      .replace('#include <opaque_fragment>',`
        vec3 eye=normalize(vViewPosition),r=transformDirectionByInverseViewMatrix(reflect(-eye,normal),viewMatrix);
        float fres=pow(1.-abs(dot(normal,eye)),1.4);
        vec3 reflected=mix(vec3(.03,.049,.047),vec3(.16,.23,.28),smoothstep(.02,.45,r.y));
        #ifdef USE_ENVMAP
          reflected=mix(reflected,getIBLRadiance(eye,normal,.18)*.50,.47);
        #endif
        outgoingLight=mix(.12*outgoingLight,reflected*(.57+.59*fres)*vColor.rgb*2.,.86)*(1.-.84*uWingNight);
        diffuseColor.a=mix(.61+.23*fres,.10+.17*fres,uWingNight);
        #include <opaque_fragment>`);
  };
  glass.customProgramCacheKey=()=>'pier19-sash-reflections';
  room.onBeforeCompile=shader=>{
    shader.uniforms.uWingNight=night;
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vWingRoom;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvWingRoom=position;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vWingRoom; uniform float uWingNight;')
      .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
        vec2 p=vWingRoom.xy;
        vec2 a=(p-vec2(9.45,6.70))*vec2(.81,.67),b=(p-vec2(11.75,7.49))*vec2(.95,.68);
        vec2 c=(p-vec2(3.86,7.89))*vec2(1.56,.92);
        float front=1.-smoothstep(1.15,1.21,vWingRoom.z);
        float side=exp(-.37*pow(vWingRoom.z-6.02,2.)-.65*pow(p.y-7.0,2.));
        vec3 pools=front*(vec3(1.0,.76,.48)*exp(-dot(a,a))+vec3(.47,.65,.71)*exp(-dot(b,b))+.21*vec3(.67,.71,.62)*exp(-dot(c,c)))+
          (1.-front)*vec3(.53,.58,.42)*side;
        totalEmissiveRadiance=3.65*uWingNight*pools;`);
  };
  room.customProgramCacheKey=()=>'pier19-bulkhead-night-rooms';
  const sharedNight=group.userData.setNight;
  group.userData.setNight=n=>{night.value=MathUtils.clamp(n,0,1);sharedNight(n);};
  for(const mesh of group.children){
    const renamed={'Pier Nine cast stone':'Pier 19 mineral-coated rusticated masonry','Pier Nine sidewalk concrete':'Pier 19 scored sidewalk',
      'Pier Nine oxblood painted leaves':'Pier 19 weathered green door leaves','Pier Nine steel sash':'Pier 19 rolled steel sash',
      'Pier Nine green-gray industrial glass':'Pier 19 industrial glazing','Pier Nine interior jamb light':'Pier 19 service room light',
      'Pier Nine shadowed room':'Pier 19 membrane and interior lining'};
    mesh.name=mesh.material.name=renamed[mesh.name]??mesh.name;
  }
  return group;
}
export function createPierNineteenSouth(ground=()=>s.grade){
  const kit=agricultureKit(),group=new Group();
  envelope(kit,ground);
  group.name='Pier 19 south bulkhead office';group.position.set(s.north[0],0,s.north[1]);
  group.rotation.y=-Math.atan2(s.axis[1],s.axis[0]);group.scale.z=-1;
  return finishes(finishPierNineWing(group,kit.builders,s));
}
