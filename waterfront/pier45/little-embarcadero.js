import * as T from 'three';
import {Builder,rgb} from '../marina-landmarks/geometry.js';
import {walkOutline,pergolas,curbPlanters} from './little-embarcadero-site.mjs';
import {runSteps} from '../air-perf/steps.mjs';

// Parallel to the seawall. The first and last pergola are 78 m apart.
const originX=-1743,originZ=-1495,angle=.042;
const c=Math.cos(angle),s=Math.sin(angle);
function local(x,z){return [(x-originX)*c+(z-originZ)*s,-(x-originX)*s+(z-originZ)*c];}
const wood=['#875a39','#936342','#996741','#835334','#a27148'].map(rgb);
const timberColors=new Set(wood);
const iron=rgb('#445351'),teal=rgb('#4d999e'),metal=rgb('#91968d');
const concrete=rgb('#c1b9a8'),cap=rgb('#b3aa95'),joints=rgb('#898579');
const surfaceY=u=>3.45+.00035*u;
const plant=['#536942','#6c8051','#7d9066','#496444','#84946b'].map(rgb);
function mesh(b,name,mat){const m=new T.Mesh(b.geometry(),mat);m.name=name;m.castShadow=m.receiveShadow=true;return m;}


// Project each triangle onto its dominant face. Wood grain follows the long axis
// of the upright or lintel, so the same texture works on all four pergola faces.
function textured(builder,name,source,grain=false) {
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:grain?.84:.94});
  const result=mesh(builder,name,mat),vertices=result.geometry.getAttribute('position');
  const uv=[];
  for(let i=0;i<vertices.count;i+=3){
    const p=[0,1,2].map(k=>[vertices.getX(i+k),vertices.getY(i+k),vertices.getZ(i+k)]);
    const ab=p[1].map((v,k)=>v-p[0][k]),ac=p[2].map((v,k)=>v-p[0][k]);
    const normal=[ab[1]*ac[2]-ab[2]*ac[1],ab[2]*ac[0]-ab[0]*ac[2],ab[0]*ac[1]-ab[1]*ac[0]].map(Math.abs);
    const longestNormal=normal.indexOf(Math.max(...normal));
    let axes=[0,1,2].filter(k=>k!==longestNormal);
    const extent=k=>Math.max(...p.map(v=>v[k]))-Math.min(...p.map(v=>v[k]));
    if(grain && extent(axes[0])<extent(axes[1]))axes.reverse();
    for(const v of p)uv.push(v[axes[0]]/(grain?2.1:2.65),v[axes[1]]/(grain?.57:2.65));
  }
  result.geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  if(typeof document!=='undefined')new T.TextureLoader().load(source.href,texture=>{
    texture.colorSpace=T.SRGBColorSpace;texture.wrapS=texture.wrapT=T.RepeatWrapping;
    texture.anisotropy=8;mat.map=texture;mat.needsUpdate=true;
    mat.addEventListener('dispose',()=>texture.dispose());
  });
  return result;
}

export const addLittleEmbarcadero=(...given)=>runSteps(littleEmbarcaderoSteps(...given));
/** The same in steps (air-perf/steps.mjs): the wharf is built after the loading photo (wharf/index.js). */
export function* littleEmbarcaderoSteps(scene) {
  const group=new T.Group(),b=new Builder(),timber=new Builder(),deck=new Builder(),fine=new Builder(),obstacles=[];
  group.name='Fisherman’s Wharf public promenade';group.position.set(originX,0,originZ);group.rotation.y=-angle;
  const ring=walkOutline.map(([x,z])=>local(x,z));
  const standard=()=>new T.MeshStandardMaterial({vertexColors:true,roughness:.81});
  function circle(u,v,r){obstacles.push({x:originX+u*c-v*s,z:originZ+u*s+v*c,r});}
  function block(u,v,w,depth,h,y,color){(timberColors.has(color)?timber:b).box(u,y,v,depth,w,h,0,color);}
  function line(builder,u,v,x,z,y,r,col){builder.rod([u,y,v],[x,y,z],r,col,6);}
  // The concrete slab caps the sloped DEM and joins the public pavement at the curb.
  deck.drape(ring,(u,v)=>surfaceY(u),.012,concrete,4);
  for(let i=0;i<ring.length;i++){
    const [u,v]=ring[i],[x,z]=ring[(i+1)%ring.length],top=surfaceY(u)+.012,top2=surfaceY(x)+.012;
    const north=i===1;
    const low=north?-.5:2.91;
    deck.quadFacing([u,top,v],[x,top2,z],[x,low,z],[u,low,v],cap,[z-v,0,u-x]);
  }
  const northStart=ring[1], northEnd=ring[2];
  const railLength=northEnd[0]-northStart[0], count=Math.ceil(railLength/2.35);
  const railV=u=>northStart[1]+(northEnd[1]-northStart[1])*(u-northStart[0])/railLength+.10;
  for(let i=0;i<=count;i++){
    const u=northStart[0]+railLength*i/count,v=railV(u),y=surfaceY(u),next=u+railLength/count;
    block(u,v,.10,.12,1.08,y,iron);
    if(i===count)break;
    timber.beam(u,y+1.07,v,next,surfaceY(next)+1.07,railV(next),.14,.08,wood[0]);
    b.beam(u,y+.13,v,next,surfaceY(next)+.13,railV(next),.055,.06,iron);
    for(let h=.25;h<1.04;h+=.13)line(fine,u,v,next,railV(next),y+h,.009,metal);
    for(let k=0;k<4;k++)circle(u+k*(next-u)/4,v,.32);
    if(i%12===11)yield;
  }
  yield;
  // Slab joints cross the pedestrian path, including the usable route behind the shelters.
  for(let u=northStart[0]+1;u<33;u+=3.02){
    const v=railV(u);
    deck.quadFacing([u,surfaceY(u)+.015,v+.1],[u+.019,surfaceY(u)+.015,v+.1],
      [u+.019,surfaceY(u)+.015,v+8.60],[u,surfaceY(u)+.015,v+8.60],joints,[0,1,0]);
  }
  function chair(u,v,y,orientation,col) {
    const a=Math.cos(orientation),q=Math.sin(orientation);
    const pt=(x,h,z)=>[u+x*a-z*q,y+h,v+x*q+z*a];
    for(const side of [-1,1]){
      const k=side*.35;
      b.rod(pt(k,.05,-.40),pt(k,.45,-.26),.025,col,5);
      b.rod(pt(k,.05,.40),pt(k,.44,.18),.025,col,5);
      b.rod(pt(k,.45,.19),pt(k,.90,.37),.026,col,5);
    }
    // Narrow slats leave daylight through the colored metal seats and reclined backs.
    for(let i=0;i<11;i++){
      const x=-.32+i*.064;
      fine.rod(pt(x,.43,-.35),pt(x,.41,.16),.022,col,5);
      fine.rod(pt(x,.41,.16),pt(x,.88,.37),.023,col,5);
    }
    b.rod(pt(-.36,.88,.37),pt(.36,.88,.37),.033,col,6);
    circle(u,v,.35);
  }
  function bench(u,v,y){
    for(const sign of [-1,1]){
      const x=u+sign*.97;
      block(x,v,.09,.61,.41,y,iron);
      b.rod([x,y+.39,v+.21],[x,y+.82,v+.29],.046,iron,6);
      circle(x,v,.38);
    }
    for(let i=0;i<4;i++)block(u,v-.23+i*.135,2.67,.106,.054,y+.42,metal);
    for(let i=0;i<3;i++)block(u,v+.25+i*.027,2.67,.045,.085,y+.56+i*.119,metal);
    circle(u,v,.37);
  }
  for(const [i,[x,z]] of pergolas.entries()){
    const [u,v]=local(x,z),y=surfaceY(u),hw=1.53,hd=1.66,h=3.02;
    for(const sign of [-1,1]){
      block(u,v+sign*hd,hw*2+.17,.17,.19,y+h,wood[1]);
      block(u+sign*hw,v,.17,hd*2+.17,.19,y+h,wood[2]);
      for(const end of [-1,1]){
        const X=u+sign*hw,Z=v+end*hd;
        block(X,Z,.15,.15,h,y,wood[(i+2)%wood.length]);
        block(X,Z,.19,.19,.30,y,teal);block(X,Z,.165,.165,.10,y+.81,teal);
        block(X,Z,.183,.183,.28,y+h-.09,teal);
        block(X-sign*.15,Z,.43,.183,.20,y+h-.008,teal);
        timber.beam(X,y+h-.65,Z,X-sign*.61,y+h,Z,.095,.096,wood[0]);
        timber.beam(X,y+h-.65,Z,X,y+h,Z-end*.61,.095,.096,wood[1]);
        circle(X,Z,.17);
      }
    }
    chair(u-.86,v-.39,y,.94,rgb(i%2?'#729ca7':'#d06a48'));
    chair(u+.85,v+.45,y,4.0,rgb(i%2?'#d57d3e':'#50889a'));
    b.cylinder(u,y+.03,v,.07,.41,metal,8);b.cylinder(u,y+.44,v,.37,.045,teal,14);
    if(i+1<pergolas.length){
      const [u2,v2]=local(...pergolas[i+1]);
      for(const t of [.37,.70]){const U=u+(u2-u)*t,V=v+(v2-v)*t;bench(U,V,y);}
    }
    yield;
  }
  for(const [i,[x,z]] of curbPlanters.entries()){
    const [u,v]=local(x,z),y=surfaceY(u),w=1.38;
    block(u,v,w,w,.65,y,rgb('#7b6147'));
    for(let j=0;j<10;j++){
      const shift=(j-4.5)*w/10,col=wood[(i+3*j)%wood.length];
      for(const k of [-1,1]){
        block(u+shift,v+k*w/2,w/10-.011,.026,.63,y+.02,col);
        block(u+k*w/2,v+shift,.026,w/10-.011,.63,y+.02,col);
      }
    }
    for(let j=0;j<19;j++){
      const a=j*2.4+i*.79,r=.60*Math.sqrt(j/19);
      b.ball(u+r*Math.cos(a),y+.69+.18*(1-r),v+r*Math.sin(a),.16+.065*(j%3),plant[(i+j)%plant.length],.71,0);
      const top=y+.83+.12*Math.sin(a);
      fine.rod([u+r*Math.cos(a),top-.09,v+r*Math.sin(a)],[u+(r+.045)*Math.cos(a),top+.11,v+(r+.045)*Math.sin(a)],.017,plant[(i+j+1)%plant.length],4);
    }
    circle(u,v,.71);
    yield;
  }
  // Four cast-metal gooseneck luminaires stand in the curbside planter line.
  for(const [x,z] of [[-1793.3,-1493.7],[-1766.4,-1492.5],[-1740.4,-1491.4],[-1714.1,-1490.3]]){
    const [u,v]=local(x,z),y=surfaceY(u);
    b.cylinder(u,y,v,.14,.35,iron,10);b.cylinder(u,y+.33,v,.077,3.99,iron,10);
    let prev=[u,y+4.32,v];
    for(let i=1;i<=12;i++){const a=Math.PI*i/12,pt=[u+.48*(1-Math.cos(a)),y+4.32+.57*Math.sin(a),v];b.rod(prev,pt,.036,iron,6);prev=pt;}
    b.cylinder(u+.96,y+4.20,v,.28,.07,iron,12);b.ball(u+.96,y+4.18,v,.14,rgb('#e2dac2'),.80,1);
    circle(u,v,.15);
  }
  const floor=textured(deck,'Concrete public walkway and seawall',new URL('./promenade-aggregate.webp',import.meta.url));floor.castShadow=false;
  yield;
  group.add(floor,textured(timber,'Pergola timber and planter boards',new URL('./promenade-wood.webp',import.meta.url),true));
  yield;
  group.add(mesh(b,'Timber pergolas, quayside benches and planted boxes',standard()));
  yield;
  const slats=mesh(fine,'Perforated seats and cable-backed guardrail',standard());group.add(slats);
  scene.add(group);
  return {group,update(eye){slats.visible=(eye.x-originX)**2+(eye.z-originZ)**2+(eye.y-4)**2<185**2;},
    nearby(p){if(p.x< -1806||p.x> -1682||p.z< -1508||p.z> -1478)return [];
      return obstacles.filter(o=>Math.abs(o.x-p.x)<7&&Math.abs(o.z-p.z)<7);}};
}
