import * as T from 'three';
import {agricultureKit} from './agriculture-materials.js';
import {SKY_PARS,SKY_FUNCS} from '../art/sky.js';
import {gable as s,gablePoint,gableGround,roofY,adjacentRoofY,monitorY,roofBreaks,gableDepths,gableRoofFaces,gableCoping,shoulderCoping} from './pier-seventeen-gable-site.mjs';
import { dropGeometry } from '../../src/render/drop-geometry.ts';
const length=s.length,base=2.75,stucco=0xe4e1da,edge=0xcacbc6,metal=0x545a5b,iron=0x394145,inside=0x626564;
function pitchedEnvelope({face,panel,box}){
  const [left,right]=s.track,[openL,openR]=s.open,low=3.75;
  const staff=6.13,top=8.89,sill=7.15;
  const fill=(l,r,b,t)=>panel('stucco',stucco,l,r,b,t,0);
  const [nl,nr]=s.northDoor,[wl,wr]=s.southWindow,[dl,dr]=s.southDoor,[ul,ur]=s.upper;
  fill(0,nl,base,s.leafHead);fill(nl,nr,base,low);fill(nl,nr,staff,s.leafHead);fill(nr,left,base,s.leafHead);
  fill(left,left+.32,base,s.leafHead);fill(right-.32,right,base,s.leafHead);
  fill(right,wl,base,sill);fill(wl,wr,base,low+.41);fill(wl,wr,staff,sill);
  fill(wr,dl,base,sill);fill(dl,dr,base,low);fill(dl,dr,staff,sill);fill(dr,length,base,sill);
  fill(right,ul,sill,top);fill(ur,length,sill,top);
  const bounds=[0,1.12,left,right,ul,ur,length-3.26,length].sort((a,b)=>a-b);
  for(let j=1;j<bounds.length;j++){
    const a=bounds[j-1],b=bounds[j],mid=(a+b)/2,lo=mid>=right?top:s.leafHead;
    const spans=a<s.ridge&&b>s.ridge?[a,s.ridge,b]:[a,b];
    for(let k=1;k<spans.length;k++){
      const x=spans[k-1],X=spans[k];
      face('stucco',stucco,[[x,lo,0],[x,roofY(x,0)+.12,0],[X,roofY(X,0)+.12,0],[X,lo,0]]);
    }
  }
  for(let i=1;i<roofBreaks.length;i++){
    const l=roofBreaks[i-1],r=roofBreaks[i],y=v=>roofY(v,0),section=gableCoping;
    for(let k=0;k<section.length;k++){
      const [d,t]=section[k],[e,h]=section[(k+1)%section.length];
      face('steel',k===1||k===2?0xc6cccc:0x919897,[[l,y(l)+t,d],[r,y(r)+t,d],[r,y(r)+h,e],[l,y(l)+h,e]]);
    }
  }
  for(let k=0;k<gableCoping.length;k++){
    const j=(k+1)%gableCoping.length;
    face('steel',k===1||k===2?0xc6cccc:0x919897,[shoulderCoping(0,k),shoulderCoping(1,k),shoulderCoping(1,j),shoulderCoping(0,j)]);
  }
  for(const roof of gableRoofFaces())face('roof',roof.some(([v,y,d])=>d>=s.monitorStart&&y>roofY(v,d)+.5)?0xc3c6c2:0xa7aba9,roof);
  for(let j=1;j<gableDepths.length;j++){
    const d=gableDepths[j-1],e=gableDepths[j];
    // Behind the measured front bay the retained workshop roof rises. Close
    // its exposed thin return on the common footprint line, leaving the
    // measured gable pitch uninterrupted all the way to that line.
    if(Math.max(adjacentRoofY(d)-roofY(length,d),adjacentRoofY(e)-roofY(length,e))>.008){
      face('steel',0x8c9290,[[length,roofY(length,d),d],[length,adjacentRoofY(d),d],[length,adjacentRoofY(e),e],[length,roofY(length,e),e]]);
    }
    face('stucco',stucco,[[0,base,d],[0,roofY(0,d)+.015,d],[0,roofY(0,e)+.015,e],[0,base,e]]);
    face('steel',edge,[[0,roofY(0,d)-.11,d],[0,roofY(0,d)+.055,d],[0,roofY(0,e)+.055,e],[0,roofY(0,e)-.11,e]]);
    for(const v of s.monitor)if(d>=s.monitorStart){
      face('monitor',0x5b6364,[[v,roofY(v,d)-.015,d],[v,monitorY(v,d),d],[v,monitorY(v,e),e],[v,roofY(v,e)-.015,e]]);
      const rise=monitorY(v,d)-roofY(v,d);
      if(rise>.5)for(let x=d+.10;x<e;x+=.43){
        const X=Math.min(x+.09,e);
        face('steel',0x78807e,[[v+.014,roofY(v,x),x],[v+.014,monitorY(v,x)-.025,x],[v+.014,monitorY(v,X)-.025,X],[v+.014,roofY(v,X),X]]);
      }
    }
  }
  for(const [a,b] of [[s.monitor[0],s.ridge],[s.ridge,s.monitor[1]]]){
    const d=s.monitorStart;
    face('monitor',0xb5b8b2,[[a,roofY(a,d),d],[a,monitorY(a,d),d],[b,monitorY(b,d),d],[b,roofY(b,d),d]]);
  }
  for(let v=1.5;v<length-.4;v+=.68){
    for(let j=1;j<gableDepths.length;j++){
      const d=gableDepths[j-1],e=gableDepths[j];
      const h=v>=s.monitor[0]&&v<=s.monitor[1]&&d>=s.monitorStart?monitorY:roofY;
      if(d>=s.measuredEnd)continue;
      face('roof',0xc3c6c0,[[v,h(v,d)+.003,d],[v+.014,h(v+.014,d)+.024,d],[v+.014,h(v+.014,e)+.024,e],[v,h(v,e)+.003,e]]);
    }
  }
  // A plain welded eyebrow covers the small personnel entry to the north.
  box('steel',0xc8ccc8,1.26,4.39,6.78,6.88,-.61,.025);
  box('stucco',0xe3e1d9,1.22,4.45,6.86,7.03,-.64,.05);
  for(const v of [1.46,4.19])face('steel',metal,[[v,6.61,0],[v,6.78,0],[v,6.78,-.46]]);
}
function framedOpenings({face,panel,box}){
  const grade=s.grade,header=s.leafHead;
  function boxEntry([a,b],glazed){
    const d=s.staffDepth;
    for(const x of [a,b])face('steel',0x777b76,[[x,grade,0],[x,6.13,0],[x,6.13,d],[x,grade,d]]);
    box('steel',0x69716e,a,b,6.082,6.14,0,d);
    box('steel',0xa2a49c,a,b,grade-.014,grade+.028,-.025,d+.05);
    for(const x of [a,b-.065])box('steel',iron,x,x+.065,grade,6.12,d-.035,d+.018);
    if(glazed){
      panel('glass',0x5e737a,a+.062,b-.061,grade+.23,6.036,d);
      box('steel',iron,a+.061,b-.061,grade,grade+.23,d-.024,d+.012);
      box('steel',iron,a+.061,b-.061,6.03,6.13,d-.025,d+.02);
      panel('room',0x363f3f,a,b,grade,6.13,1.21);
      box('steel',0xacaea5,b-.16,b-.135,4.49,5.07,d-.093,d-.045);
    }else{
      box('steel',0xa5a7a1,a+.062,b-.062,grade+.028,6.05,d-.026,d+.038);
      panel('glass',0x586164,a+.22,b-.20,5.43,5.90,d-.034);
      box('steel',0x6a706a,b-.24,b-.12,4.64,4.67,d-.072,d-.035);
    }
  }
  boxEntry(s.northDoor,false);boxEntry(s.southDoor,true);
  function glazing(span,lo,hi,n,level){
    const [a,b]=span,z=.18,w=(b-a)/n;
    for(const y of [lo,hi])box('steel',0x89908a,a-.025,b+.025,y-.045,y+.042,-.036,z+.053);
    for(const x of [a,b-.047])box('steel',metal,x,x+.047,lo,hi,0,z+.038);
    for(let i=0;i<n;i++){
      const l=a+i*w,r=l+w;
      if(i)box('steel',metal,l-.036,l+.036,lo,hi,z-.048,z+.025);
      panel('glass',[0x7e9094,0x687b80,0x819093][i],l+.033,r-.032,lo+.041,hi-.045,z);
      const rear=level?1.13:1.36;
      panel('room',level?0x666b65:0x424b4a,l,r,lo,hi,rear);
      if(level&&i!==1)box('room',0x92958d,l+.04,r-.04,hi-[.35,.13,.80][i],hi-.035,.52,.536);
      if(!level){
        box('room',0x535a53,l+.06,r-.06,lo+.15,lo+.27,.53,1.23);
        box('room',0x797a6c,l+.21,l+.73,lo+.27,lo+.40,.73,1.04);
      }
    }
    for(const x of [a,b])face('room',0x74796e,[[x,lo,z],[x,hi,z],[x,hi,1.48],[x,lo,1.48]]);
    for(const y of [lo,hi])face('room',0x81857a,[[a,y,z],[b,y,z],[b,y,1.48],[a,y,1.48]]);
  }
  glazing(s.upper,7.15,8.89,3,true);glazing(s.southWindow,grade+.41,6.13,1,false);
  // Heavy sliding timber leaves flank the open center. Each has weathered
  // planks, two horizontal straps, diagonal braces, bolt ears and bottom guides.
  function leaf(l,r,i){
    const near=.048,n=15,w=(r-l)/n,col=[0x866849,0x9d7954,0x795d45,0xad845d,0x917258];
    panel('wood',0x544a3c,l,r,grade+.028,header,near+.058);
    for(let j=0;j<n;j++)box('wood',col[(j*3+Math.floor(j/4)+i)%5],l+j*w+.009,l+(j+1)*w-.009,grade+.045,header-.055,near,near+.044);
    const timber=0x856a50;
    for(const y of [grade+.16,grade+2.06,header-.21])box('wood',timber,l+.035,r-.035,y,y+.143,-.038,near+.016);
    for(const x of [l+.035,r-.162])box('wood',0x978067,x,x+.125,grade+.085,header-.09,-.034,near+.02);
    const beam=(x,y,X,Y)=>{
      const dx=X-x,dy=Y-y,n=Math.hypot(dx,dy),a=-dy/n*.064,b=dx/n*.064;
      face('wood',0xa08367,[[x+a,y+b,-.049],[X+a,Y+b,-.049],[X-a,Y-b,-.049],[x-a,y-b,-.049]]);
    };
    beam(l+.17,grade+.34,l+(r-l)*.51,grade+1.95);beam(l+(r-l)*.51,grade+1.95,r-.17,grade+.34);
    for(const x of [l+.16,r-.16])for(const y of [grade+.22,grade+2.13,header-.16])
      box('steel',0x514c41,x-.025,x+.025,y-.022,y+.022,-.062,-.036);
  }
  const [a,b]=s.track,[o,p]=s.open;
  for(const x of [a,b-.32])box('stucco',0xeeeae1,x,x+.32,base,11.34,-.38,.035);
  box('stucco',0xebeae3,a,b,11.08,11.34,-.38,.08);
  box('steel',0x929893,a+.32,b-.32,header+.13,11.08,-.226,.04);
  box('stucco',0xdcded6,a+.26,b-.26,header-.045,header+.18,-.392,.028);
  box('steel',0x515855,a+.37,b-.37,header-.103,header-.045,-.19,-.10);
  leaf(a+.33,o,0);leaf(p,b-.34,1);
  for(const [l,r] of [[o,s.portal[0]],[s.portal[1],p]]){
    box('room',0x454944,l,r,grade-.02,header-.04,.27,.53);
    box('steel',0x85877a,l+.12,l+.18,grade+.65,grade+1.15,.24,.275);
  }
  for(const x of [o,p])face('room',0x5f635a,[[x,grade,0],[x,header,0],[x,header,.28],[x,grade,.28]]);
  box('room',0x434c48,...s.portal,s.head,header,.24,.59);
  // The source shows a deep unlit opening and two square structural jambs.
  // End the playable receiving aisle at a visible industrial partition.
  const [l,r]=s.portal,back=s.receive;
  for(const x of [l,r])face('room',0x676a61,[[x,grade,.25],[x,s.head,.25],[x,s.head,back],[x,grade,back]]);
  face('room',0x80837b,[[l,s.head,.26],[r,s.head,.26],[r,s.head,back],[l,s.head,back]]);
  panel('room',0x505750,l,r,grade-.012,s.head,back);
  for(let y=grade+.25;y<s.head-.12;y+=.25)panel('room',0x444c46,l+.075,r-.075,y,y+.016,back-.013);
  for(const d of [2.95,5.9,9.0]){
    for(const x of [l,r-.075])box('steel',0x505852,x,x+.075,grade,s.head,d,d+.11);
    box('steel',0x505852,l,r,s.head-.14,s.head,d,d+.11);
  }
  for(const x of [l+.275,r-.275]){
    box('steel',0x4a4f43,x-.037,x+.037,grade+.04,grade+.78,.75,.83);
    box('room',0x9d965a,x-.042,x+.042,grade+.79,grade+.97,.743,.84);
  }
  // Two recessed work lights illuminate selected stretches of the interior.
  for(const [x,d] of [[l+1.04,3.3],[r-1.26,8.35]])box('light',0xdee5cb,x-.37,x+.37,s.head-.066,s.head-.036,d,d+.15);
}
function fittings({face,panel,box}){
  const v=s.ridge;
  box('steel',0x626964,v-1.49,v+1.49,12.82,13.69,-.27,-.20);
  for(const x of [v-1.30,v+1.30])box('steel',0x7d8075,x-.04,x+.04,12.82,13.69,-.20,-.003);
  // A painted navigation emblem identifies the pier without tenant branding.
  const stroke=(x,y,X,Y,t,color,z)=>{
    const n=Math.hypot(X-x,Y-y),a=(Y-y)*t/n,b=(x-X)*t/n;
    face('steel',color,[[x+a,y+b,z],[X+a,Y+b,z],[X-a,Y-b,z],[x-a,y-b,z]]);
  };
  const col=0xdaddce,z=-.277;
  stroke(v,12.98,v,13.55,.033,col,z);stroke(v-.21,13.38,v+.21,13.38,.029,col,z);
  for(const sign of [-1,1]){stroke(v,13.00,v+sign*.26,13.12,.034,col,z);stroke(v+sign*.26,13.12,v+sign*.33,13.24,.035,col,z);}
  // Shallow metal lamp shades have solid backs and opaque downward emitters.
  const lamp=(x,y,d,r)=>{
    box('steel',metal,x-.035,x+.035,y+.12,y+.26,d,-.01);
    for(let j=0;j<10;j++){
      const f=a=>[x+Math.cos(a)*r,y,d+Math.sin(a)*r],a=j*Math.PI/5,b=(j+1)*Math.PI/5;
      face('steel',0xc8c9bd,[f(a),[x,y+.17,d],f(b)]);
      face('light',0xe8e6d7,[f(a),f(b),[x,y-.009,d]]);
    }
  };
  for(const x of [s.track[0]+4.59,s.track[1]-4.39])lamp(x,9.05,-.41,.118);
  for(const x of [3.94,28.41])lamp(x,9.25,-.25,.126);
  const apex=roofY(v,0)+.20,y=apex+3.42;
  box('steel',0xc6c9bf,v-.04,v+.04,apex-.02,y+.08,.04,.12);
  const at=(x,t)=>[v+x,y-t*.76-x*.12,.074+.14*Math.sin(x*4.7+t*.28)];
  for(let j=0;j<13;j++)for(let i=0;i<7;i++){
    const a=i*.14,b=(i+1)*.14,t=j/13,T=(j+1)/13;
    face('flag',j<7&&i<3?0x4a5c79:j%2?0xd9dbd0:0xa95256,[at(a,t),at(b,t),at(b,T),at(a,T)]);
  }
}
function paving({face},ground){
  const depths=[-4.24,-3.0,-1.9,-1.0,0,.31,.75,2,3.6,5.9,8.8,s.receive];
  const at=(v,d)=>[v,gableGround(v,d,ground),d];
  for(let j=1;j<depths.length;j++){
    const d=depths[j-1],e=depths[j];
    for(let i=0;i<64;i++){
      const l=length*i/64,r=length*(i+1)/64;
      if(d>.32&&(r<s.portal[0]||l>s.portal[1]))continue;
      face('paving',d>=.31?0x93928a:0xbfbab0,[at(l,d),at(r,d),at(r,e),at(l,e)]);
    }
  }
}
function materials(sky){
  const mat=(name,options={})=>new T.MeshStandardMaterial({name:'Pier 17 gable '+name,side:T.DoubleSide,vertexColors:true,roughness:.82,...options});
  const all={stucco:mat('mineral render'),steel:mat('painted steelwork',{metalness:.19,roughness:.57}),wood:mat('weathered braced timber leaves',{roughness:.89}),
    roof:mat('seamed pitched roof',{metalness:.21,roughness:.68}),monitor:mat('raised monitor cladding',{metalness:.18,roughness:.71}),
    room:mat('receiving bay and offices'),light:mat('work lamps',{emissive:0xffdfb4,emissiveIntensity:0}),
    flag:mat('woven flag'),paving:mat('apron and receiving floor'),
    glass:new T.MeshPhysicalMaterial({name:'Pier 17 gable industrial glazing',vertexColors:true,side:T.DoubleSide,
      roughness:.10,metalness:.11,clearcoat:.24,transparent:true,opacity:.49,depthWrite:false,forceSinglePass:true})};
  const textures=[],night={value:0};
  function bind(shader){
    shader.uniforms.uPierGableNight=night;
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vPierGable;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvPierGable=position;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vPierGable;uniform float uPierGableNight;');
  }
  if(typeof document!=='undefined'&&document.createElementNS){
    const loader=new T.TextureLoader();
    const load=(a,b)=>[a,b].map((u,i)=>{const t=loader.load(u.href);if(i===0)t.colorSpace=T.SRGBColorSpace;
      t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=8;textures.push(t);return t;});
    const plaster=load(new URL('../marina-houses/textures/plaster-ornament_albedo.webp',import.meta.url),new URL('../marina-houses/textures/plaster-ornament_normal.webp',import.meta.url));
    const wood=load(new URL('../marina-houses/textures/garage-wood_albedo.webp',import.meta.url),new URL('../marina-houses/textures/garage-wood_normal.webp',import.meta.url));
    const metal=load(new URL('../marina-houses/textures/steel-painted_albedo.webp',import.meta.url),new URL('../marina-houses/textures/steel-painted_normal.webp',import.meta.url));
    const pave=load(new URL('../deck-surfaces/marine-concrete_albedo.webp',import.meta.url),new URL('../deck-surfaces/marine-concrete_normal.webp',import.meta.url));
    for(const [key,maps,bump] of [['stucco',plaster,.23],['steel',metal,.1],['roof',metal,.13],['wood',wood,.40],['paving',pave,.27],['monitor',metal,.19]]){
      [all[key].map,all[key].normalMap]=maps;all[key].normalScale.setScalar(bump);
    }
  }
  const gPool=`float gPool(vec3 p,vec3 c,vec3 f){vec3 q=(p-c)*f;return exp(-dot(q,q));}
    vec3 pierGLight(vec3 p){
      if(p.x>24.7&&p.y>3.9&&p.y<9.0&&p.z>.12){
        float top=step(7.12,p.y);
        float a=gPool(p,vec3(25.73,8.19,.98),vec3(.65,.82,.80));
        float b=gPool(p,vec3(28.61,8.06,1.14),vec3(.90,1.06,1.00));
        float c=gPool(p,vec3(25.99,5.42,1.08),vec3(.78,.71,.84));
        return top*(vec3(.96,.83,.65)*a+vec3(.74,.86,1.)*b)+(1.-top)*vec3(.99,.82,.62)*c;
      }
      float a=gPool(p,vec3(14.62,6.55,3.35),vec3(.56,.47,.40));
      float b=gPool(p,vec3(18.18,6.77,8.35),vec3(.72,.61,.52));
      float c=gPool(p,vec3(18.22,6.65,11.8),vec3(.46,.62,.86));
      return vec3(.94,.80,.57)*a+vec3(.63,.75,.73)*b+vec3(.13,.17,.13)*c;
    }`;
  // (the strengths are numbers beside the text, so that steel, roof and monitor share one graphics program, and wood and stucco another one)
  const lit={room:[4.10,.26],paving:[.47,.12],steel:[.48,.06]};
  for(const key of ['stucco','steel','wood','roof','paving','room','monitor']){
    const m=all[key],eaves=key==='wood'||key==='stucco';
    m.onBeforeCompile=shader=>{
      bind(shader);
      const [amount,fill]=lit[key]??[0,0];
      shader.uniforms.uGable={value:key==='wood'?new T.Vector4(.53,1.05,amount,fill):new T.Vector4(.89,.29,amount,fill)};
      if(m.map){
        const source=T.ShaderChunk.map_fragment.replace('diffuseColor *= sampledDiffuseColor;','float grain=dot(sampledDiffuseColor.rgb,vec3(.32,.49,.19));diffuseColor.rgb*=uGable.x+uGable.y*grain;');
        shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',source);
      }
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nuniform vec4 uGable;\n'+gPool);
      let expression='uGable.z>0.?pierGLight(vPierGable)*uGable.z*(vColor.rgb+uGable.w):vec3(0.)';
      if(eaves)expression=`vec3(.72,.55,.29)*.43*(
        gPool(vPierGable,vec3(12.90,8.56,-.25),vec3(.98,.90,1.5))+
        gPool(vPierGable,vec3(19.85,8.56,-.25),vec3(.98,.90,1.5))+
        gPool(vPierGable,vec3(28.41,8.64,-.25),vec3(1.22,.87,1.5)))`;
      shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance+=uPierGableNight*('+expression+');');
      if(key==='paving')shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
        vec2 f=abs(fract(vPierGable.xz/vec2(3.12,2.8)+.5)-.5)*vec2(3.12,2.8);
        float m=min(f.x,f.y),aa=max(fwidth(m),.002);
        diffuseColor.rgb*=mix(.73,1.,smoothstep(.004-aa,.012+aa,m));`);
    };
    m.customProgramCacheKey=()=>'pier17-receiving-'+(eaves?'eaves':key==='paving'?key:'lit');
  }
  const useSky=!!sky?.tCloud;
  all.glass.onBeforeCompile=shader=>{
    bind(shader);if(useSky){Object.assign(shader.uniforms,sky);shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\n'+SKY_PARS+SKY_FUNCS);}
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 eye=normalize(vViewPosition),dir=transformDirectionByInverseViewMatrix(reflect(-eye,normal),viewMatrix);
      float fres=pow(1.-abs(dot(eye,normal)),2.);
      ${useSky?'vec3 skyTint=fcSkyBase(dir);vec4 cl=fcHighClouds(dir);skyTint=mix(skyTint,cl.rgb,cl.a);':
      'vec3 skyTint=mix(vec3(.27,.34,.37),vec3(.16,.27,.40),smoothstep(0.,.65,dir.y));'}
      vec3 street=vec3(.045,.067,.074);
      #ifdef USE_ENVMAP
        street=mix(street,getIBLRadiance(eye,normal,.17),.42);
      #endif
      vec3 ref=mix(street,skyTint*vec3(.53,.64,.71),smoothstep(.015,.37,dir.y));
      outgoingLight=mix(outgoingLight*.34,ref,.67+fres*.12)*(1.-.91*uPierGableNight);
      diffuseColor.a=mix(.52+.16*fres,.17+.05*fres,uPierGableNight);
      #include <opaque_fragment>`);
  };
  all.glass.customProgramCacheKey=()=>'pier17-west-gable-glazing-'+Number(useSky);
  return {all,night,textures};
}
export function createPierSeventeenGable(sky,ground=()=>s.grade){
  const kit=agricultureKit();pitchedEnvelope(kit);framedOpenings(kit);fittings(kit);paving(kit,ground);
  const group=new T.Group(),{all,night,textures}=materials(sky);
  group.name='Pier 17 west receiving shed';group.position.set(s.north[0],0,s.north[1]);group.rotation.y=-Math.atan2(s.axis[1],s.axis[0]);group.scale.z=-1;
  for(const [key,builder]of kit.builders){
    const g=builder.geometry(),pos=g.attributes.position,n=g.attributes.normal,uv=[];
    for(let i=0;i<pos.count;i++){
      const v=pos.getX(i),d=pos.getZ(i),y=pos.getY(i),nx=n.getX(i),nz=n.getZ(i),len=Math.hypot(nx,nz);
      const [x,,z]=gablePoint(v,y,d);
      const u=(x-s.north[0])*s.axis[0]+(z-s.north[1])*s.axis[1];
      pos.setX(i,u);uv.push((len>.53?(v*nz-d*nx)/len:v)*(key==='wood'?.43:.76),(len>.53?y:d)*(key==='wood'?.37:.76));
    }
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.computeVertexNormals();g.computeBoundingSphere();
    const mesh=new T.Mesh(g,all[key]);mesh.name=mesh.material.name;mesh.receiveShadow=true;mesh.castShadow=key!=='glass';group.add(mesh);
  }
  group.userData.setNight=v=>{night.value=T.MathUtils.clamp(v,0,1);all.light.emissiveIntensity=2.86*night.value;};
  group.userData.dispose=()=>{for(const child of group.children)dropGeometry(child.geometry);for(const m of Object.values(all))m.dispose();for(const t of textures)t.dispose();};
  return group;
}
