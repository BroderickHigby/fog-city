import * as T from 'three';
import {agricultureKit} from './agriculture-materials.js';
import {applyPierNineStoneCoating,pierNineStoneMaps} from './pier-nine-south.js';
import {SKY_PARS,SKY_FUNCS} from '../art/sky.js';
import {pierFifteenWing as site,fifteenReturn,pierFifteenApron} from './pier-fifteen-site.mjs';
import { dropGeometry } from '../../src/render/drop-geometry.ts';

const plaster=0xeeeae1,trim=0xf2eee5,frame=0x404a46;
const pavementMaps=[new URL('../deck-surfaces/marine-concrete_albedo.webp',import.meta.url),
  new URL('../deck-surfaces/marine-concrete_normal.webp',import.meta.url)];

export function pierFifteenMasonry({panel,box},site,piers,fields){
  // Two recessed panel fields separated by a full-height plaster pier. Each
  // level has its own opening pattern; no single strip crosses the glazing.
  const {length,lowerSill,lowerHead,upperSill,upperHead,cap,roof}=site,wall=.055;
  panel('stone',plaster,0,length,-.07,lowerSill,wall);
  panel('stone',plaster,0,length,lowerHead,upperSill,wall);
  panel('stone',plaster,0,length,upperHead,cap-.26,wall);
  for(const [bays,sill,head] of [[site.lower,lowerSill,lowerHead],[site.upper,upperSill,upperHead]]){
    let last=0;
    for(const [l,r] of bays){panel('stone',plaster,last,l,sill,head,wall);last=r;}
    panel('stone',plaster,last,length,sill,head,wall);
  }
  box('stone',0xc9c7bf,0,length,-.08,lowerSill-.075,-site.plinthNose,wall+.025);
  for(const [l,r] of piers){
    box('stone',trim,l,r,lowerSill-.07,cap-.93,-.012,wall+.05);
  }
  for(const [l,r] of fields){
    box('stone',0xb8b7af,l,r,upperSill-.126,upperSill-.094,-.044,wall+.04);
    box('stone',trim,l,r,upperSill-.094,upperSill-.013,-.089,wall+.04);
  }
  box('stone',0xc6c3b9,0,length,cap-1.10,cap-1.04,-.099,wall+.06);
  box('stone',trim,0,length,cap-1.04,cap-.91,-.142,wall+.065);
  box('stone',0xa9a79f,0,length,cap-.91,cap-.83,-.188,.11);
  box('stone',trim,0,length,cap-.83,cap-.67,-.244,.21);
  box('stone',plaster,0,length,cap-.67,cap-.084,-.103,.26);
  box('stone',trim,0,length,cap-.084,cap,-.14,.30);
  // Close the parapet shell against the existing horizontal municipal shed roof.
  box('stone',0xc5c0b5,0,length,roof-.065,cap-.09,.251,.315);
  box('stone',plaster,0,.045,roof-.065,cap-.08,wall,.26);
  box('stone',plaster,length-.045,length,roof-.065,cap-.08,wall,.26);
}

function pilasterReturn({face}){
  const f=fifteenReturn,point=(u,y,out)=>{
    const dx=f.north[0]-site.north[0]+f.axis[0]*u-f.axis[1]*out;
    const dz=f.north[1]-site.north[1]+f.axis[1]*u+f.axis[0]*out;
    return [dx*site.axis[0]+dz*site.axis[1],y,dx*site.axis[1]-dz*site.axis[0]];
  };
  const strip=(low,high,o0,o1,color)=>face('stone',color,[point(0,low,o0),point(f.length,low,o0),point(f.length,high,o1),point(0,high,o1)]);
  // The neighboring stock pavilion terminates at its survey roof. Finish the
  // short connector there; the wing's own closed cornice already turns the
  // corner. Extending a free-standing strip to the wing cap creates a fin.
  const c=site.roof+.016;
  strip(-.07,site.lowerSill-.075,.01,.01,0xc9c7bf);
  strip(site.lowerSill-.075,c-.078,0,0,plaster);
  strip(c-.078,c,.018,.018,trim);strip(c,c,.018,-.095,trim);
  for(const u of [0,f.length])face('stone',trim,[point(u,c-.080,-.095),point(u,c-.080,.018),point(u,c,.018),point(u,c,-.095)]);
}

export function pierFifteenSash(kit,site,[l,r],upper,index,displayCase=exhibit){
  const {panel,box}=kit,w=r-l,s=upper?site.upperSill:site.lowerSill,h=upper?site.upperHead:site.lowerHead;
  const d=upper?site.upperDepth:site.lowerDepth,rear=upper?1.35:1.67;
  box('stone',0xb5b2aa,l-.045,l,s-.06,h+.03,.051,d+.135);
  box('stone',0xd1cdc4,r,r+.045,s-.06,h+.03,.051,d+.135);
  box('stone',0xa4a29b,l,r,h,h+.07,.051,d+.13);
  box('stone',0xcecac0,l-.032,r+.032,s-.09,s,upper?-.035:-site.sillNose,d+.13);
  // Lintel, reveals and sill meet the metal perimeter, then continue inside.
  for(const [a,b] of [[l-.005,l+.032],[r-.032,r+.005]])box('frame',0x515853,a,b,s,h,d-.037,d+.09);
  for(const y of [s+.024,h-.024])box('frame',frame,l,r,y-.025,y+.025,d-.04,d+.08);
  const cols=upper?3:5,rows=upper?3:5;
  panel('glass',upper?[0x828e93,0x707f85,0x929ba0][index%3]:0x99a5a5,l+.019,r-.019,s+.015,h-.015,d);
  for(let i=1;i<cols;i++){
    const u=l+w*i/cols,half=i===2?.018:.014;
    box('frame',frame,u-half,u+half,s+.018,h-.018,d-.03,d+.014);
  }
  for(let i=1;i<rows;i++){
    const y=s+(h-s)*i/rows,half=i===rows-1?.024:.017;
    box('frame',i===rows-1?0x414842:frame,l+.015,r-.015,y-half,y+half,d-.034,d+.013);
  }
  const roomColor=upper?0x45525a:[0x475353,0x4a5550,0x4e514a,0x455359,0x3b484e,0x4c4e4d][index];
  for(const [a,b] of [[l-.008,l+.02],[r-.02,r+.008]])box('room',0x565956,a,b,s,h,d+.021,rear+.045);
  box('room',0x454c4c,l,r,h-.008,h+.027,d+.021,rear+.045);
  box('room',0x646962,l,r,s-.032,s+.006,d+.021,rear+.045);
  panel('room',roomColor,l-.008,r+.008,s-.015,h+.008,rear);
  if(upper){
    // The upper windows contain separate back and side planes. A few have
    // drawn light-colored blinds behind the sash in the registered daylight view.
    const drop=[.36,.62,.27,.18,.46,.31,.58,.22][index];
    box('room',0x9fa7a6,l+.05,r-.05,h-drop,h-.04,d+.34,d+.365);
    box('room',0x798483,l+.045,r-.045,h-drop-.022,h-drop,d+.33,d+.371);
  }else displayCase(kit,l,r,s,h,index);
}

// The six lower windows contain hanging graphic panels behind the steel sashes.
// Distinct abstract optics and wave diagrams recall their observed colours and
// dimensions. Mounts, panel edges and backing stay visible in the oblique views.
function exhibit({box,panel,face},l,r,s,h,index){
  const w=r-l,mid=(l+r)/2,low=s+[.40,.27,.49,.40,.38,.27][index],hi=h-[.38,.26,.49,.33,.33,.35][index];
  const cx=mid+w*[-.035,.018,-.035,.025,-.04,.030][index],half=w*[.35,.38,.35,.35,.33,.36][index];
  const d=[1.22,.74,1.30,1.18,.83,1.36][index];
  const bg=[0x284c4d,0x398452,0x384147,0x33596c,0x364b71,0x534f54][index];
  const accents=[0x70a89f,0xa7c793,0xc4a469,0x74afc0,0xaeb9d0,0xc4b6a6];
  const accent=accents[index],center=low+.52*(hi-low);
  // Green and indigo sheets hang freely; the darker cases use low plinths and
  // separate physical objects in front of their coloured interpretation boards.
  const hanging=index===1||index===4;
  box('display',bg,cx-half,cx+half,low,hi,d,d+.035);
  if(hanging){
    box('frame',0x616960,cx-half-.015,cx+half+.015,hi,hi+.022,d-.008,d+.041);
    for(const x of [cx-half*.76,cx+half*.76])box('frame',0x656962,x-.006,x+.006,hi+.022,h,d+.012,d+.026);
  }else{
    box('room',0x798077,l+.13,r-.11,s+.055,s+.25,.49,1.42);
    box('room',0x394842,cx-.045,cx+.045,s+.25,low+.02,d+.023,d+.095);
  }
  function stroke(x0,y0,x1,y1,width,color,z=d-.012,z1=z){
    const dx=x1-x0,dy=y1-y0,n=Math.hypot(dx,dy),a=width*dy/n,b=-width*dx/n;
    face('display',color,[[x0+a,y0+b,z],[x1+a,y1+b,z1],[x1-a,y1-b,z1],[x0-a,y0-b,z]]);
  }
  function arch(rx,ry,from,to,z,width,col,offset=0){
    for(let i=0;i<40;i++){
      const a=from+(to-from)*i/40,b=from+(to-from)*(i+1)/40;
      stroke(cx+rx*Math.cos(a),center+offset+ry*Math.sin(a),cx+rx*Math.cos(b),center+offset+ry*Math.sin(b),width,col,z,z);
    }
  }
  if(index===0){
    // An offset optical rotor and twelve coloured blades in a shallow round drum.
    const x=cx+.04,y=center+.09,z=.80,rad=half*.68;
    for(let i=0;i<12;i++){
      const a=2*Math.PI*i/12,b=a+.29;
      face('display',i%2?accent:0x4b7b76,[[x+.09*Math.cos(a),y+.09*Math.sin(a),z-.012],[x+rad*Math.cos(b),y+rad*Math.sin(b),z+.006],[x+rad*Math.cos(a),y+rad*Math.sin(a),z]]);
    }
    box('frame',0x59655f,x-.022,x+.022,s+.25,y,z+.025,z+.058);
  }else if(index===1){
    for(let j=0;j<5;j++){
      const x=cx-half*.75,y=hi-.32-j*.17;
      panel('display',accent,x,x+half*[1.39,1.05,1.26,.72,1.11][j],y,y+.035,d-.008);
      panel('display',0x719977,x,x+half*(.64+.12*(j%2)),y-.052,y-.039,d-.008);
    }
    for(let i=0;i<17;i++){
      const u=i/17,v=(i+1)/17;
      stroke(cx+half*(1.47*u-.72),low+.30+.13*Math.sin(5*u),cx+half*(1.47*v-.72),low+.30+.13*Math.sin(5*v),.015,accent);
    }
  }else if(index===2){
    // Freestanding graduated arcs have separate front/back edges and supports.
    for(let j=0;j<3;j++){
      const rad=half*(.48+.16*j),z=.67+.105*j;
      arch(rad,rad*1.22,-.12,Math.PI+.12,z,.028,accent,-.06);
      arch(rad,rad*1.22,-.12,Math.PI+.12,z+.036,.027,0x887957,-.06);
      for(const u of [cx-rad,cx+rad])box('frame',0x646459,u-.014,u+.014,s+.24,center-.08,z,z+.04);
    }
  }else if(index===3){
    // Two depth-separated wave cutouts on the pale blue display's support rails.
    for(let j=0;j<3;j++)for(let i=0;i<25;i++){
      const u=i/25,v=(i+1)/25,x=t=>cx+(t-.5)*half*1.58,y=t=>center+.17*Math.sin(2*Math.PI*(1.15*t+.17*j))+.17*j-.18;
      stroke(x(u),y(u),x(v),y(v),.022, j===1?0x9fbfc0:accent,.68+.12*j);
    }
    for(const x of [cx-half*.72,cx+half*.72])box('frame',0x687573,x-.016,x+.016,s+.25,center+.21,.74,.80);
  }else if(index===4){
    const xs=[-.68,-.24,.05,.18,.64,.40,-.16],ys=[.43,.12,.28,-.10,.04,-.39,-.28];
    for(let i=1;i<xs.length;i++)stroke(cx+xs[i-1]*half,center+ys[i-1],cx+xs[i]*half,center+ys[i],.012,accent);
    for(let i=0;i<xs.length;i++)box('display',0xd1d3c9,cx+xs[i]*half-.027,cx+xs[i]*half+.027,center+ys[i]-.027,center+ys[i]+.027,d-.021,d-.011);
  }else{
    // Translucent-looking folded optics on a low mount: three separate facets
    // overlap differently along the moving sidewalk camera's line of sight.
    for(let i=0;i<3;i++){
      const u=cx+(i-1)*half*.42,y=center+.12*(i===1?1:-1),z=.62+.19*i;
      face('display',[0x8c918d,0xb7adb4,0x797f8d][i],[[u-.24,y-.22,z+.075],[u-.07,y+.27,z-.04],[u+.18,y+.19,z+.028],[u+.25,y-.15,z+.11]]);
      stroke(u-.24,y-.22,u+.18,y+.19,.012,0xc9c2bb,z+.07,z+.015);
      box('frame',0x686963,u-.011,u+.011,s+.25,y-.17,z+.028,z+.062);
    }
  }
  for(let j=0;j<2;j++)panel('display',0x9fa69b,cx-half*.72,cx+half*(.40-.14*j),low+.10+j*.05,low+.112+j*.05,d-.009);
  if([1,3,5].includes(index)){
    // Light-coloured side linings and a lower ledge pick up the ceiling practical
    // at a range of depths. The slanted rear edge is visible beside the graphic.
    for(const sign of [-1,1]){
      const at=sign<0?l:r,edge=at-sign*.035,back=at-sign*.20;
      face('room',sign<0?0x8a8982:0xaaa69a,[[edge,s+.07,.34],[back,s+.11,1.48],[back,h-.09,1.48],[edge,h-.09,.34]]);
    }
    box('room',0xb1a999,l+.09,r-.09,s+.12,s+.175,.43,1.44);
    const x=cx-half*.45,top=h-.08;
    box('frame',0x444a46,x-.23,x+.23,top-.075,top,.76,.94);
    box('fixture',0xe4d6bb,x-.20,x+.20,top-.083,top-.076,.785,.916);
  }
}

function paving(kit){
  for(let i=1;i<pierFifteenApron.length;i++){
    const prev=pierFifteenApron[i-1],next=pierFifteenApron[i];
    for(let j=1;j<next.length;j++)kit.face('paving',0xcbc8be,[prev[j-1],next[j-1],next[j],prev[j]]);
  }
}

function makeMaterials(sky,caseLighting){
  const standard=(name,opts={})=>new T.MeshStandardMaterial({name,vertexColors:true,side:T.DoubleSide,roughness:.84,...opts});
  const stone=standard('Pier 15 mineral plaster and cornice'),frame=standard('Pier 15 industrial steel sash',{roughness:.42,metalness:.28});
  const room=standard('Pier 15 gallery interior'),paving=standard('Pier 15 museum forecourt concrete');
  const display=standard('Pier 15 hanging exhibit graphics',{roughness:.74,emissive:0xffe3bf,emissiveIntensity:0});
  const glass=new T.MeshPhysicalMaterial({name:'Pier 15 museum glazing',vertexColors:true,roughness:.105,metalness:.17,clearcoat:.43,
    transparent:true,opacity:.41,depthWrite:false,side:T.DoubleSide,forceSinglePass:true});
  const fixture=standard('Pier 15 gallery ceiling lights',{emissive:0xffe4be,emissiveIntensity:0});
  const night={value:0},textures=[];
  applyPierNineStoneCoating(stone);
  const coating=stone.onBeforeCompile;
  stone.onBeforeCompile=shader=>{
    coating(shader);
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      float u=vMasonry.x,y=vMasonry.y;
      float damp=1.-smoothstep(3.40,3.77+.09*sin(u*1.72)+.055*cos(u*4.16),y);
      float shadow=1.-smoothstep(3.45,3.60+.018*cos(u*3.5),y);
      float edging=smoothstep(4.56,4.65,y)*(1.-smoothstep(4.65,4.70,y));
      diffuseColor.rgb*=1.-vec3(.23,.25,.26)*damp-.12*shadow-.10*edging;`);
  };
  stone.customProgramCacheKey=()=>'pier-fifteen-skirt';
  const useSky=!!sky?.tCloud;
  glass.onBeforeCompile=shader=>{
    if(useSky)Object.assign(shader.uniforms,sky);shader.uniforms.uFifteenNight=night;
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying float vSashY;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvSashY=position.y;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nuniform float uFifteenNight;varying float vSashY;\n'+(useSky?SKY_PARS+SKY_FUNCS:''))
      .replace('#include <opaque_fragment>',`
        vec3 eye=normalize(vViewPosition);
        vec3 reflected=transformDirectionByInverseViewMatrix(reflect(-eye,normal),viewMatrix);
        ${useSky?'vec3 skyTint=fcSkyBase(reflected);vec4 cloud=fcHighClouds(reflected);skyTint=mix(skyTint,cloud.rgb,cloud.a);':
          'vec3 skyTint=mix(vec3(.35,.43,.50),vec3(.14,.28,.46),smoothstep(.02,.58,reflected.y));'}
        vec3 street=outgoingLight*.44;
        #ifdef USE_ENVMAP
          street=.27*getIBLRadiance(eye,normal,.12);
        #endif
        float angle=1.-abs(dot(normal,eye)),upper=step(8.9,vSashY);
        vec3 reflectedCity=mix(street,skyTint*vec3(.51,.60,.67),smoothstep(.04,.30,reflected.y));
        outgoingLight=mix(outgoingLight,reflectedCity,.54+.29*angle)*(1.-.69*uFifteenNight);
        diffuseColor.a=mix(.34+.16*upper+.34*angle,.13+.12*angle,uFifteenNight);
        #include <opaque_fragment>`);
  };
  glass.customProgramCacheKey=()=>'pier-fifteen-daylight-'+Number(useSky);
  // Three ceiling fixtures serve alternate cases. A shared field sends their
  // light onto the backing, return walls and mounts as well as the printed ink.
  // The unlit displays retain their nighttime silhouettes against the glass.
  const pools=caseLighting??`
    float pool15(vec3 point,vec3 source,vec3 scales){
      vec3 p=(point-source)*scales;
      return exp(-dot(p,p));
    }
    vec3 gallery15(vec3 p){
      if(p.y<4.58 || p.y>7.54 || p.z<.06)return vec3(0.);
      float green=pool15(p,vec3(3.54,6.77,.90),vec3(.74,.64,.55))*step(2.79,p.x)*(1.-step(4.76,p.x));
      float blue=pool15(p,vec3(10.42,6.52,1.01),vec3(.77,.64,.57))*step(9.79,p.x)*(1.-step(11.71,p.x));
      float violet=pool15(p,vec3(15.53,6.48,.99),vec3(.79,.63,.58))*step(14.74,p.x)*(1.-step(16.75,p.x));
      return vec3(1.,.88,.64)*green+vec3(.78,.88,1.)*blue+vec3(1.,.73,.53)*violet;
    }`;
  // (amount and fill are numbers beside the text: the cases, their contents and the frames share one graphics program)
  function illuminate(material,amount,fill,key=''){
    const previous=material.onBeforeCompile;
    material.onBeforeCompile=shader=>{
      previous.call(material,shader);
      shader.uniforms.uMuseumLights=night;
      shader.uniforms.uCaseLight={value:new T.Vector2(amount,fill)};
      shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vGalleryPoint;')
        .replace('#include <begin_vertex>','#include <begin_vertex>\nvGalleryPoint=position;');
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nuniform float uMuseumLights; uniform vec2 uCaseLight; varying vec3 vGalleryPoint;\n'+pools)
        .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
          totalEmissiveRadiance=gallery15(vGalleryPoint)*uMuseumLights*uCaseLight.x*(vColor.rgb+uCaseLight.y);`);
    };
    material.customProgramCacheKey=()=>'pier-fifteen-lit'+key+(caseLighting?'-north':'');
  }
  illuminate(display,4.35,.058);
  illuminate(room,5.45,.172);
  illuminate(frame,.95,.086);
  illuminate(stone,1.35,.075,'-reveals'); // (it has the damp skirt too)
  paving.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 vPaving;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvPaving=position.xz;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec2 vPaving;')
      .replace('#include <map_fragment>',`#include <map_fragment>
        vec2 grid=abs(fract(vPaving/vec2(2.52,2.59)+.5)-.5)*vec2(2.52,2.59);
        float dist=min(grid.x,grid.y),edge=max(.002,fwidth(dist));
        diffuseColor.rgb*=mix(.72,1.,smoothstep(.006-edge,.012+edge,dist));`);
  };
  paving.customProgramCacheKey=()=>'pier-fifteen-paving';
  if(typeof document!=='undefined'&&document.createElementNS){
    const loader=new T.TextureLoader();
    for(const [mat,maps,relief] of [[stone,pierNineStoneMaps,.36],[paving,pavementMaps,.32]]){
      [mat.map,mat.normalMap]=maps.map(url=>loader.load(url.href));
      for(const tex of [mat.map,mat.normalMap]){tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.anisotropy=8;textures.push(tex);}
      mat.map.colorSpace=T.SRGBColorSpace;mat.normalScale.setScalar(relief);
    }
  }
  return {stone,frame,room,paving,display,fixture,glass,textures,night};
}

export function createPierFifteenWing(sky){
  const kit=agricultureKit();
  pierFifteenMasonry(kit,site,[[0,.19],[7.65,9.40],[17.14,site.length]],[[.18,7.68],[9.37,17.17]]);
  pilasterReturn(kit);
  site.lower.forEach((span,i)=>pierFifteenSash(kit,site,span,false,i));
  site.upper.forEach((span,i)=>pierFifteenSash(kit,site,span,true,i));
  paving(kit);
  return finishPierFifteenWing(kit,site,sky,'Pier 15 museum display wing');
}

export function finishPierFifteenWing(kit,site,sky,name,caseLighting){
  const group=new T.Group(),mats=makeMaterials(sky,caseLighting);group.name=name;
  group.position.set(site.north[0],0,site.north[1]);group.rotation.y=-Math.atan2(site.axis[1],site.axis[0]);group.scale.z=-1;
  for(const [name,builder] of kit.builders){
    const geo=builder.geometry();
    if(name==='paving'||name==='stone'){
      const {position,normal}=geo.attributes,uv=[];
      for(let i=0;i<position.count;i++){
        const x=position.getX(i),y=position.getY(i),z=position.getZ(i),nx=normal.getX(i),nz=normal.getZ(i),horizontal=Math.abs(normal.getY(i))>.6;
        const len=Math.hypot(nx,nz),scale=name==='paving'?1.45:1.18;
        uv.push((horizontal?x:(x*nz-z*nx)/len)*scale,(horizontal?z:y)*scale);
      }
      geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    }
    geo.computeBoundingSphere();const mesh=new T.Mesh(geo,mats[name]);
    mesh.name=mesh.material.name;mesh.receiveShadow=true;mesh.castShadow=name!=='glass';group.add(mesh);
  }
  group.userData.setNight=value=>{mats.night.value=T.MathUtils.clamp(value,0,1);mats.display.emissiveIntensity=2.2*mats.night.value;mats.fixture.emissiveIntensity=2.8*mats.night.value;};
  group.userData.dispose=()=>{
    for(const child of group.children){dropGeometry(child.geometry);child.material.dispose();}
    for(const tex of mats.textures)tex.dispose();
  };
  return group;
}
