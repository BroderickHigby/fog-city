import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { addDavisServiceWall } from './davis-north-return.js';
import {agricultureKit} from './agriculture-materials.js';
import {masonryTextures} from '../ballpark/materials.js';
import {DAVIS_EAST as site} from './davis-east-tile.mjs';

const brick=0xd0b2a7, sheltered=0xa28179, iron=0x352f2d, rebate=0x473c35;
const groundGlass=0x94a4a1, upperGlass=0xc5d2d1;

function finishes() {
  const solid=(name,params={})=>new T.MeshStandardMaterial({name,side:T.DoubleSide,vertexColors:true,roughness:.84,...params});
  const masonry=solid('640 Davis red-brown masonry');
  const sill=solid('640 Davis stone and concrete');
  const frame=solid('640 Davis anodized sash and flashing',{roughness:.56,metalness:.36});
  const inner=solid('640 Davis shaded rooms and planting');
  const warm=solid('640 Davis occupied rooms',{emissive:0xffc995,emissiveIntensity:0});
  // Apartment curtains share a draw. Local folds and their distance from an
  // interior lamp control the light reaching each vertex after dusk.
  warm.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute float davisLamp; varying float vDavisLamp;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvDavisLamp=davisLamp;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying float vDavisLamp;')
      .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance*=vDavisLamp;');
  };
  warm.customProgramCacheKey=()=>'davis-room-lamp';
  const glass=new T.MeshPhysicalMaterial({name:'640 Davis sheltered residential glazing',color:0xe0e8e8,
    side:T.DoubleSide,vertexColors:true,transparent:true,opacity:.40,roughness:.13,metalness:.22,
    clearcoat:.42,clearcoatRoughness:.16,depthWrite:false,forceSinglePass:true});
  const textures=[], night={value:0};
  let promenade;
  if(typeof document!=='undefined' && document.createElementNS){
    [masonry.map,masonry.normalMap]=masonryTextures();
    masonry.normalScale.set(.55,.55);
    textures.push(masonry.map,masonry.normalMap);
    // The shared pressed-brick scan has yellow clay. Keep its joints and
    // lateral roughness, matching the darker red-brown face on the Davis block.
    masonry.onBeforeCompile=shader=>{
      const scanned=T.ShaderChunk.map_fragment.replace('diffuseColor *= sampledDiffuseColor;',`
        float clay=sqrt(max(0.,dot(sampledDiffuseColor.rgb,vec3(.32,.52,.16))));
        vec3 redBrick=mix(vec3(.085,.026,.022),vec3(.62,.235,.195),clamp(clay*1.40,0.,1.));
        float mortar=(1.-smoothstep(.15,.42,(sampledDiffuseColor.r-sampledDiffuseColor.b)/max(.015,sampledDiffuseColor.r)))*smoothstep(.29,.51,clay);
        diffuseColor.rgb*=mix(redBrick,vec3(.43,.35,.30),mortar*.54);
      `);
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',scanned);
    };
    masonry.customProgramCacheKey=()=>'davis-red-brown-brick';
    const loader=new T.TextureLoader();
    promenade=loader.load(new URL('./harbor-dining-reflection.webp',import.meta.url).href);
    promenade.colorSpace=T.SRGBColorSpace;
    textures.push(promenade);
    sill.map=loader.load(new URL('../marina-houses/textures/cast-stone_albedo.webp',import.meta.url).href);
    sill.normalMap=loader.load(new URL('../marina-houses/textures/cast-stone_normal.webp',import.meta.url).href);
    sill.map.colorSpace=T.SRGBColorSpace;
    for(const tx of [sill.map,sill.normalMap]){tx.wrapS=tx.wrapT=T.RepeatWrapping;tx.repeat.set(.67,.67);tx.anisotropy=roleAnisotropy('facade',6);textures.push(tx);}
    sill.normalScale.set(.39,.39);
  }
  // Distant paving, water and pier come from the existing Embarcadero probe.
  // Reflected rays cross a nearer tree row at a second distance. Its trunks and
  // irregular crowns move against that far view when the player passes either pane.
  glass.onBeforeCompile=shader=>{
    shader.uniforms.uDavisPromenade={value:promenade};
    shader.uniforms.uDavisNight=night;
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nvarying vec2 vDavisPane; attribute float davisShelter; varying float vDavisShelter;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvDavisPane=position.xy;vDavisShelter=davisShelter;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>', `
      #include <common>
      varying vec2 vDavisPane;
      varying float vDavisShelter;
      uniform sampler2D uDavisPromenade;
      uniform float uDavisNight;
      float davisHash(vec2 p) {
        vec3 q=fract(vec3(p.xyx)*.1031);
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float davisNoise(vec2 p) {
        vec2 c=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(davisHash(c),davisHash(c+vec2(1,0)),f.x),
                   mix(davisHash(c+vec2(0,1)),davisHash(c+1.),f.x),f.y);
      }
      vec3 davisTrees(vec3 distant,vec2 p) {
        float cell=floor((p.x+3.)/7.6);
        float seed=davisHash(vec2(cell,3.81));
        float x=mod(p.x+3.,7.6)-3.8+(seed-.5)*1.07;
        float h=p.y, crownY=5.1+seed*1.55;
        float bend=x-(.10+seed*.10)*max(h-.75,0.)-.23*sin(h*.77+cell);
        float stem=(1.-smoothstep(.14,.24,abs(bend)))*smoothstep(-.05,.20,h)*(1.-smoothstep(4.1,5.4,h));
        float fork=abs(abs(bend)-max(0.,h-2.25)*(.45+.16*seed));
        stem=max(stem,(1.-smoothstep(.075,.15,fork))*smoothstep(2.15,2.70,h)*(1.-smoothstep(4.5,5.6,h)));
        vec2 q=vec2(x/4.25,(h-crownY)/2.90);
        float clumps=davisNoise(p*.96+vec2(cell,0)), leaves=davisNoise(p*3.62);
        float edge=1.-dot(q,q)+.87*(clumps-.52)+.39*(leaves-.50);
        float crown=smoothstep(-.055,.095,edge)*smoothstep(.17,.39,clumps*.60+leaves*.40);
        vec3 foliage=mix(vec3(.012,.019,.013),vec3(.087,.113,.061),clumps*leaves);
        return mix(mix(distant,vec3(.046,.044,.034),stem),foliage,crown);
      }`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 eye=normalize(vViewPosition);
      vec3 outside=transformDirectionByInverseViewMatrix(reflect(-eye,normal),viewMatrix);
      float rim=pow(1.-abs(dot(eye,normal)),2.);
      float facing=dot(outside.xz,vec2(.9866,-.1631));
      vec2 slope=vec2(dot(outside.xz,vec2(.1631,.9866)),outside.y)/max(.14,facing);
      vec2 probeSlope=vec2(-slope.x/1.7,slope.y)+(vDavisPane-vec2(3.77,1.62))*vec2(-.010,.012);
      vec3 farView=texture2D(uDavisPromenade,clamp(.5+.5*probeSlope,.005,.995)).rgb;
      vec3 sky=mix(vec3(.12,.15,.13),vec3(.46,.53,.61),smoothstep(-.16,.48,outside.y));
      float onMap=1.-smoothstep(.87,1.05,max(abs(probeSlope.x),abs(probeSlope.y)));
      farView=mix(sky,farView,onMap*smoothstep(.12,.32,facing));
      vec2 grove=vDavisPane+slope*10.5;
      float lawn=(1.-smoothstep(-.92,-.12,grove.y)) * smoothstep(-5.,-2.,grove.y);
      farView=mix(farView,vec3(.070,.083,.046),lawn*.55);
      vec3 reflection=davisTrees(farView,grove);
      float light=dot(reflection,vec3(.25,.59,.16));
      reflection=mix(reflection,vec3(light),.26)*vec3(.72,.80,.77);
      // The glass is darkest under the canopy. Keep lit rooms visible after dusk.
      float shelter=vDavisShelter*(.64+.36*smoothstep(-.10,.30,outside.y));
      reflection*=1.-.91*shelter*(1.-uDavisNight);
      outgoingLight=mix(reflection*.84+vec3(.004,.007,.006),reflection*.048+outgoingLight*.08,uDavisNight);
      diffuseColor.a=mix(.43+.18*smoothstep(.02,.34,light)+.20*rim,.16+.18*rim,uDavisNight);
      #include <opaque_fragment>`);
  };
  glass.customProgramCacheKey=()=>'davis-east-promenade-glass';
  return {materials:{brick:masonry,stone:sill,frame,inner,warm,glass},textures,night};
}

export function createDavisEastFront(edge) {
  const width=Math.hypot(edge.southFoot.x-edge.northFoot.x,edge.southFoot.z-edge.northFoot.z);
  const top=Math.min(edge.northCap.y,edge.southCap.y)-site.grade;
  const low=Math.min(edge.northFoot.y,edge.southFoot.y)-site.grade;
  const kit=agricultureKit(),{face,panel,box}=kit;
  const wall=(l,r,y0,y1,d=0,tint=brick)=>panel('brick',tint,l,r,y0,y1,d);
  const liner=(l,r,y0,y1,outer,inner,finish='brick',tint=sheltered,cover=true)=>{
    face(finish,tint,[[l,y0,outer],[l,y1,outer],[l,y1,inner],[l,y0,inner]]);
    face(finish,tint,[[r,y0,inner],[r,y1,inner],[r,y1,outer],[r,y0,outer]]);
    if(cover)face(finish,tint,[[l,y1,inner],[l,y1,outer],[r,y1,outer],[r,y1,inner]]);
    face('stone',0xb2a69b,[[l,y0,outer],[l,y0,inner],[r,y0,inner],[r,y0,outer]]);
  };
  // Seal every side between a transparent pane and its rear wall; at an
  // oblique angle the ceiling, floor or jamb is the visible room surface.
  function room(l,r,y0,y1,front,back,side,ceiling,floor,rear){
    panel('inner',rear,l,r,y0,y1,back);
    face('inner',side,[[l,y0,front],[l,y1,front],[l,y1,back],[l,y0,back]]);
    face('inner',side,[[r,y0,back],[r,y1,back],[r,y1,front],[r,y0,front]]);
    face('inner',ceiling,[[l,y1,back],[l,y1,front],[r,y1,front],[r,y1,back]]);
    face('inner',floor,[[l,y0,front],[l,y0,back],[r,y0,back],[r,y0,front]]);
  }
  function curtain(kind,tint,l,r,low,high,depth){
    const folds=7;
    for(let j=0;j<folds;j++){
      const x=l+(r-l)*j/folds, xx=l+(r-l)*(j+1)/folds;
      const d=depth+(j%2)*.069, dd=depth+((j+1)%2)*.069;
      face(kind,tint,[[x,low+.027*(j%2),d],[x,high,d],[xx,high,dd],[xx,low+.027*((j+1)%2),dd]]);
    }
  }
  function rectangle(l,r,y0,y1,depth,kind='window'){
    const trim=kind==='ground'?.055:.064;
    liner(l,r,y0,y1,0,depth+.035);
    box('frame',iron,l,l+trim,y0,y1,depth-.045,depth+.02);
    box('frame',iron,r-trim,r,y0,y1,depth-.045,depth+.02);
    box('frame',iron,l+trim,r-trim,y0,y0+trim,depth-.045,depth+.02);
    box('frame',iron,l+trim,r-trim,y1-trim,y1,depth-.045,depth+.02);
    panel('glass',kind==='ground'?groundGlass:upperGlass,l+trim,r-trim,y0+trim,y1-trim,depth);
  }
  // The photographed street-level ribbon is two closed glazed portions on
  // either side of one wide, dark square pier. The pedestrian path goes past it.
  let previous=0;
  for(const [i,[l,r]] of site.groundLights.entries()){
    wall(previous,l,low,site.groundHead,0,0x8b8473);
    wall(l,r,low,.035,0,0xa79b8d);
    rectangle(l,r,.035,site.groundHead,site.glassDepth,'ground');
    const mid=l+(r-l)*.47;
    box('frame',iron,mid-.023,mid+.023,.07,site.groundHead-.045,site.frameDepth,site.glassDepth+.015);
    box('frame',0x443f38,l+.055,r-.055,2.55,2.595,site.frameDepth+.02,site.glassDepth+.01);
    const rear=i?1.93:1.78;
    room(l,r,.03,site.groundHead+.005,site.glassDepth-.012,rear,
      i?0x544f43:0x484c41,0x78766b,0x454138,i?0x383e38:0x424138);
    // The brighter soffit edge and the narrow return behind it catch light
    // through the pane at different angles without filling the room with props.
    const inset=i?r-.51:l+.42;
    face('inner',0x706b57,[[inset,.05,rear],[inset,3.34,rear],[inset,3.34,rear-.46],[inset,.05,rear-.46]]);
    box('inner',0x6f6a5e,l+.015,r-.015,3.22,3.32,1.15,1.26);
    previous=r;
  }
  wall(previous,width,low,site.groundHead,0,0x8b8473);
  // Branches share their roots at the base of the central pier. Clusters of
  // overlapping lobed leaves vary in size and orientation along each runner.
  let seed=431;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const greens=[0x3c4730,0x455339,0x566040,0x33452f,0x55583c];
  for(let runner=0;runner<6;runner++){
    const base=3.18+runner*.147, height=2.25+random()*.95, phase=random()*7;
    let last=[base,.025,-.021];
    for(let j=1;j<=13;j++){
      const y=height*j/13, x=Math.max(3.14,Math.min(4.01,base+.050*Math.sin(y*4.2+phase)+.038*Math.sin(y*2.1+runner)));
      const z=-.025-runner*.0014;
      face('inner',0x514836,[[last[0]-.006,last[1],last[2]],[x-.005,y,z],[x+.005,y,z],[last[0]+.006,last[1],last[2]]]);
      for(let k=0;k<2;k++){
        const dir=k===0?-1:1, w=.032+.032*random(), dy=.018+.044*random();
        const ax=x+dir*w*.36, ay=y+.016*random(), zz=z-.009-random()*.009;
        const point=(u,v,bow=0)=>[T.MathUtils.clamp(ax+dir*u,3.068,4.082),ay+v,zz-bow];
        const tint=greens[Math.floor(random()*greens.length)];
        const tip=point(w*1.39,-dy),mid=point(w*.65,-dy*.28,.008);
        const top=point(w*.51,dy*.65), lower=point(w*.48,-dy*.93);
        face('inner',tint,[point(0,0),top,mid,lower]);
        face('inner',tint,[mid,top,tip,lower]);
      }
      last=[x,y,z];
    }
  }
  box('frame',0x8f8980,.02,width-.02,site.groundHead,site.groundHead+.064,-.055,.015);
  wall(0,width,site.groundHead,4.32);
  // Two low segmental arch bays seen over the recessed ground glazing.
  const arches=[[.27,3.12],[3.58,7.18]],spring=6.26,rise=.46,crown=spring+rise;
  let start=0;
  for(const [i,[l,r]] of arches.entries()){
    wall(start,l,4.32,crown);
    wall(l,r,4.32,4.56);
    const sillY=4.56,inner=.79;
    liner(l,r,sillY,spring,0,inner,'brick',sheltered,false);
    const point=(j,z)=>{const t=j/12;return[l+(r-l)*t,spring+rise*Math.sin(Math.PI*t),z];};
    for(let j=0;j<12;j++){
      const a=point(j,0),b=point(j+1,0),aa=point(j,inner),bb=point(j+1,inner);
      face('brick',brick,[a,[a[0],crown+.014,0],[b[0],crown+.014,0],b]);
      face('brick',sheltered,[a,b,bb,aa]);
    }
    // A continuous enclosed room is visible through the dark balcony aperture.
    room(l,r,sillY,crown+.025,inner-.012,1.82,0x514b41,0x6c675a,0x484239,i?0x403d37:0x383c38);
    panel('glass',0x7e9493,l+.045,r-.045,sillY+.075,crown-.02,inner+.035);
    box('frame',iron,l+.06,r-.06,sillY+.025,sillY+.085,inner,inner+.09);
    const mullion=l+(r-l)*(i?.64:.38);
    box('frame',iron,mullion-.024,mullion+.024,sillY+.05,crown-.04,inner-.025,inner+.045);
    curtain(i?'warm':'inner',i?0x82745e:0x625e50,l+.055,l+(r-l)*(i?.445:.29),sillY+.12,crown-.06,1.30);
    start=r;
  }
  wall(start,width,4.32,crown);
  wall(0,width,crown,8.32);
  // Shallow projecting conservatory window with chamfered cheeks, a sloping
  // glazed head and a returned masonry sill, following the adjacent houses.
  const bl=1.44,br=5.96,shoulder=.35,by=8.32,bh=10.38,peak=10.82,nose=-.46;
  wall(0,bl,by,peak);wall(br,width,by,peak);
  const line=[[bl,0],[bl+shoulder,nose],[br-shoulder,nose],[br,0]];
  for(let i=0;i<3;i++){
    const [x,d]=line[i],[xx,dd]=line[i+1];
    face('brick',0xb4958c,[[x,by,d],[x,by+.31,d],[xx,by+.31,dd],[xx,by,dd]]);
    face('stone',0xcfc1b2,[[x,by+.31,d-.015],[x,by+.37,d-.015],[xx,by+.37,dd-.015],[xx,by+.31,dd-.015]]);
    face('glass',upperGlass,[[x,by+.37,d],[x,bh,d],[xx,bh,dd],[xx,by+.37,dd]]);
    face('glass',0xa9bec4,[[x,bh,d],[x,peak,.015],[xx,peak,.015],[xx,bh,dd]]);
    box('frame',iron,x-.021,x+.021,by+.34,bh+.015,d-.02,d+.024);
  }
  box('frame',iron,br-.024,br+.006,by+.34,bh+.015,-.012,.034);
  for(let j=1;j<5;j++){
    const x=bl+shoulder+(br-bl-2*shoulder)*j/5;
    box('frame',iron,x-.023,x+.023,by+.35,bh+.025,nose-.022,nose+.029);
    face('frame',iron,[[x-.021,bh,nose-.01],[x-.021,peak,.012],[x+.021,peak,.012],[x+.021,bh,nose-.01]]);
  }
  box('frame',iron,bl+shoulder,br-shoulder,bh-.04,bh+.035,nose-.024,nose+.03);
  room(bl,br,by,peak,.005,1.26,0x62594a,0x716b59,0x544b3d,0x4d453a);
  curtain('warm',0x8d7d66,bl+.08,bl+1.68,by+.40,bh+.03,.69);
  face('brick',sheltered,[[bl,by,0],[br,by,0],[br-shoulder,by,nose],[bl+shoulder,by,nose]]);
  wall(0,width,peak,13.08);
  const upper=[[.91,1.78,14.61],[3.02,4.05,15.29],[5.82,6.51,14.02]];
  start=0;
  for(const [i,[l,r,head]] of upper.entries()){
    wall(start,l,13.08,15.32);rectangle(l,r,13.08,head,.24);
    wall(l,r,head,15.32);
    room(l,r,13.08,head,.238,.88,0x565146,0x77705e,0x4c483d,0x49483e);
    if(i===1)panel('warm',0x887761,l+.04,r-.04,13.12,head-.03,.86);
    curtain(i===1?'warm':'inner',i===1?0xa7967c:0x68665a,l+.03,l+(r-l)*.43,13.10,head-.015,.71);
    if(i===1)box('frame',iron,l+.045,r-.045,14.37,14.41,.20,.25);
    start=r;
  }
  wall(start,width,13.08,15.32);
  wall(0,width,15.32,top);
  // Flashing follows the measured roof ends. Keep the existing roof and its
  // adjoining wall heights where this short face meets the two other faces.
  box('brick',sheltered,.04,width-.04,top-.27,top-.12,-.025,.035);
  box('frame',0x71675d,.016,width-.016,top-.12,top-.045,-.055,.08);
  const serviceLight=edge.service ? addDavisServiceWall(kit,edge,edge.service) : null;
  const group=new T.Group(),{materials,textures,night}=finishes();
  group.name='640 Davis east residential frontage';
  group.position.set(edge.northFoot.x,site.grade,edge.northFoot.z);
  group.rotation.y=-Math.atan2(edge.southFoot.z-edge.northFoot.z,edge.southFoot.x-edge.northFoot.x);
  for(const [kind,builder] of kit.builders){
    const geo=builder.geometry(),{position,normal}=geo.attributes,uv=new Float32Array(position.count*2);
    for(let j=0;j<position.count;j++){
      const x=position.getX(j),y=position.getY(j),z=position.getZ(j),nx=normal.getX(j),nz=normal.getZ(j);
      const horizontal=Math.hypot(nx,nz);
      uv[j*2]=horizontal>.02?(x*nz-z*nx)/horizontal:x;uv[j*2+1]=horizontal>.02?y:z;
    }
    geo.setAttribute('uv',new T.BufferAttribute(uv,2));geo.computeBoundingSphere();
    if (kind==='glass' || kind==='warm') {
      const isGlass=kind==='glass', values=new Float32Array(position.count).fill(isGlass ? 0 : 1);
      const tail=isGlass ? serviceLight?.shelter : serviceLight?.lamp;
      if (tail) values.set(tail,values.length-tail.length);
      geo.setAttribute(isGlass ? 'davisShelter' : 'davisLamp',new T.BufferAttribute(values,1));
    }
    const mesh=new T.Mesh(geo,materials[kind]);
    mesh.name=materials[kind].name;mesh.castShadow=kind!=='glass';mesh.receiveShadow=true;group.add(mesh);
  }
  group.userData.setNight=value=>{night.value=T.MathUtils.clamp(value,0,1);materials.warm.emissiveIntensity=night.value*1.38;};
  group.userData.dispose=()=>{
    for(const mesh of group.children)mesh.geometry.dispose();
    for(const material of Object.values(materials))material.dispose();
    for(const texture of textures)texture.dispose();
  };
  return group;
}
