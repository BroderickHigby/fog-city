import {Group} from 'three';
import {SKY_PARS,SKY_FUNCS} from '../art/sky.js';
import {agricultureKit} from './agriculture-materials.js';
import {pierNineNorth as site,pavingGrid} from './pier-nine-north-site.mjs';
import {addPierNineMasonry,addPierNineRecess,addPierNineSash,finishPierNineWing} from './pier-nine-south.js';

function glazedEntrance(kit){
  const {panel,box}=kit;
  const [l,r]=site.door,m=(l+r)/2,s=site.stepY,h=site.head,d=site.doorDepth,rail=s+2.28;
  const steel=0x343b35,edge=0x5a6359,transomDepth=site.windowDepth;
  addPierNineRecess({box},l,r,s,h,d+.15);
  box('stone',0x8a8981,l-.065,r+.065,site.grade-.025,s,-site.stepOut,d+.05);
  // Both closed leaves have a dark kick plate, narrow steel stiles and glazing.
  for(const [a,b] of [[l,m],[m,r]]){
    panel('glass',0x73857d,a,b,s+.68,rail-.06,d);
    box('metal',steel,a,b,s, s+.69,d-.045,d+.035);
    for(const u of [a+.019,b-.019])box('metal',steel,u-.019,u+.019,s,rail,d-.045,d+.035);
    box('metal',edge,a,b,s+.68,s+.703,d-.042,d+.018);
    box('metal',steel,a,b,rail-.068,rail+.012,d-.045,d+.035);
  }
  for(const u of [m-.103,m+.103]){
    box('metal',0x838981,u-.014,u+.014,s+.84,s+1.12,d-.109,d-.085);
    for(const y of [s+.85,s+1.10])box('metal',steel,u-.014,u+.014,y-.012,y+.012,d-.103,d-.035);
  }
  for(const [a,b] of [[l,l+.055],[r-.055,r]])box('metal',edge,a,b,s,rail,d-.11,d+.13);
  const lights=[rail,s+3.16,s+4.12,s+4.82,h];
  for(let i=0;i<lights.length-1;i++)panel('glass',i<2?0x71857a:0xc8d1c7,l,r,lights[i],lights[i+1],transomDepth);
  for(let i=0;i<=4;i++){
    const x=l+.027+(r-l-.054)*i/4;
    box('metal',steel,x-.018,x+.018,rail,h,transomDepth-.035,transomDepth+.024);
  }
  for(const y of lights)box('metal',steel,l,r,y-.032,y+.032,transomDepth-.045,transomDepth+.038);
  // A sealed vestibule behind the glass gives the reveals depth as the camera passes.
  const back=1.63;
  box('room',0x3e4743,l-.02,l+.018,s,h,d,back+.06);box('room',0x50564c,r-.018,r+.02,s,h,d,back+.06);
  box('room',0x535850,l,r,s-.02,s+.01,d,back+.06);box('room',0x3b413d,l,r,h-.01,h+.035,d,back+.06);
  panel('vestibule',0x70776c,l-.02,r+.02,s-.02,h+.01,back);
  box('room',0x343c36,l+.23,l+.30,s,h,back-.41,back+.02);
  // Pale, deep-set upper daylight glazing is visible in all three images. The
  // backing sits close to the glass, well forward of the darker vestibule.
  box('daylight',0xf0f3f0,l+.015,r-.015,s+4.12,h,transomDepth+.105,transomDepth+.125);
  // Small fittings on short arms. Their rounded rims and angled dark hoods
  // are legible in the 2021 view, though the images do not show emitted light.
  for(const u of [l-.46,r+.44]){
    const y=s+2.31;
    box('metal',0x52554e,u-.058,u+.058,y-.106,y+.099,-.027,.008);
    box('metal',0x61675e,u-.021,u+.021,y-.023,y+.013,-.140,-.016);
    const ring=(i,dy,radius)=>[u+radius*Math.cos(i*Math.PI/5),y+dy,-.14+radius*Math.sin(i*Math.PI/5)];
    for(let i=0;i<10;i++){
      const band=(y0,r0,y1,r1,col)=>kit.face('metal',col,[ring(i,y0,r0),ring(i+1,y0,r0),ring(i+1,y1,r1),ring(i,y1,r1)]);
      band(.117,.016,.050,.072,0x53584f);band(.050,.072,-.006,.104,0x4c524b);
      band(-.006,.104,-.028,.108,0x73766b);band(-.028,.108,-.051,.077,0x484b44);
      kit.face('metal',0x505044,[ring(i,-.051,.077),ring(i+1,-.051,.077),[u,y-.051,-.14]]);
    }
  }
}

function forecourt(kit){
  for(let i=1;i<pavingGrid.length;i++){
    const prev=pavingGrid[i-1],next=pavingGrid[i];
    for(let j=1;j<next.length;j++){
      const a=prev[j-1],b=next[j-1],c=next[j],d=prev[j];
      kit.face('paving',0xc9c4ba,[a,b,c,d]);
      const edge=(v,w)=>kit.face('paving',0xc4bfb5,[v,w,[w[0],w[1]-.035,w[2]],[v[0],v[1]-.035,v[2]]]);
      if(i===1)edge(d,a);
      if(i===pavingGrid.length-1)edge(b,c);
      if(j===next.length-1)edge(c,d);
    }
  }
}

function northFinishes(group,sky){
  const masonry=group.getObjectByName('Pier Nine cast stone').material,original=masonry.onBeforeCompile;
  masonry.onBeforeCompile=shader=>{
    original(shader);
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      float u=vMasonry.x, y=vMasonry.y;
      float damp=1.-smoothstep(3.46,3.74+.11*sin(.83*u)+.055*sin(3.9*u),y);
      float footContact=1.-smoothstep(3.50,3.56+.012*cos(2.6*u),y);
      float windows=max(smoothstep(2.80,2.88,u)*(1.-smoothstep(4.52,4.60,u)),
                        smoothstep(6.00,6.08,u)*(1.-smoothstep(7.72,7.80,u)));
      float sillRun=windows*smoothstep(4.47+.06*sin(u*8.6),4.78,y)*(1.-smoothstep(4.78,4.81,y));
      diffuseColor.rgb*=1.-vec3(.25,.28,.29)*damp-.18*footContact-.19*sillRun;`);
  };
  masonry.customProgramCacheKey=()=>'pier-nine-north-exposed-plinth';
  const glass=group.getObjectByName('Pier Nine green-gray industrial glass').material;
  glass.color.setHex(0xe2e9e9);
  const day={value:1},useSky=!!sky?.tCloud;
  glass.onBeforeCompile=shader=>{
    shader.uniforms.uNorthDay=day;if(useSky)Object.assign(shader.uniforms,sky);
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 vNorthWindow;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvNorthWindow=position.xy;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec2 vNorthWindow; uniform float uNorthDay;\n'+(useSky?SKY_PARS+SKY_FUNCS:''))
      .replace('#include <opaque_fragment>',`
        vec3 eye=normalize(vViewPosition),r=transformDirectionByInverseViewMatrix(reflect(-eye,normal),viewMatrix);
        float grazing=1.-abs(dot(normal,eye));
        ${useSky?'vec3 skyTint=fcSkyBase(r);vec4 cloud=fcHighClouds(r);skyTint=mix(skyTint,cloud.rgb,cloud.a);':
          'vec3 skyTint=mix(vec3(.38,.48,.55),vec3(.19,.34,.52),smoothstep(.04,.58,r.y));'}
        vec3 street=outgoingLight*.34;
        #ifdef USE_ENVMAP
          street=.22*getIBLRadiance(eye,normal,.12);
        #endif
        // The darker center and lighter upper transom appear in each exposure.
        // Reflection moves across these planes with the eye and the actual sky.
        float entry=step(10.6,vNorthWindow.x);
        float top=entry*smoothstep(7.73,7.84,vNorthWindow.y);
        float paleSill=(1.-entry)*(1.-smoothstep(6.57,6.75,vNorthWindow.y));
        vec3 reflection=mix(street,skyTint*vec3(.53,.59,.64),smoothstep(.04,.29,r.y));
        outgoingLight=mix(outgoingLight,mix(reflection,vec3(.69,.77,.82)+.15*reflection,top),uNorthDay*(.46+.43*grazing));
        diffuseColor.a=mix(diffuseColor.a,mix(.57+.22*grazing,.37,paleSill),uNorthDay);
        #include <opaque_fragment>`);
  };
  glass.customProgramCacheKey=()=>'pier-nine-north-sheltered-glazing-'+Number(useSky);
  const setNight=group.userData.setNight;group.userData.setNight=value=>{
    day.value=1-Math.min(1,Math.max(0,value));setNight(value);
  };
  return group;
}

export function createPierNineNorth(sky){
  const kit=agricultureKit();
  addPierNineMasonry(kit,site);
  glazedEntrance(kit);
  site.windows.forEach((span,index)=>addPierNineSash(kit,span,index,site));
  forecourt(kit);
  const group=new Group();group.name='Pier Nine north office wing';
  group.position.set(site.north[0],0,site.north[1]);group.rotation.y=-Math.atan2(site.axis[1],site.axis[0]);group.scale.z=-1;
  return northFinishes(finishPierNineWing(group,kit.builders,site),sky);
}
