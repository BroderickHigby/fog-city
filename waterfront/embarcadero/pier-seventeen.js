import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {agricultureKit} from './agriculture-materials.js';
import {SKY_PARS,SKY_FUNCS} from '../art/sky.js';
import {pier17 as s,drift,sideAt,metalRoof,canopyRoof,bayDepths,pier17Ground} from './pier-seventeen-site.mjs';

const dark=0x514f49,seam=0x353736,steel=0x384044,trim=0x70736e,black=0x282e31;
function envelope({face,panel,box}){
  const bottom=2.65,A=s.darkStart,B=s.darkEnd,[l,r]=s.lower,[dl,dr]=s.door,[ul,ur]=s.upper;
  const h=(v,d=0)=>metalRoof(v,d);
  function strip(a,b,lo,hi){panel('clad',dark,a,b,lo,hi,0);}
  // The narrow light-colored shoulder belongs to the older shed. The charcoal
  // material starts at the aerial junction, a little south of the recorded corner.
  face('pale',0xdcdad0,[[0,bottom,0],[0,h(0),0],[A,h(A),0],[A,bottom,0]]);
  strip(A,l,bottom,s.upperSill);strip(l,r,bottom,s.lowerSill);strip(l,r,s.lowerHead,s.upperSill);
  strip(r,dl,bottom,s.upperSill);strip(dl,dr,s.doorHead,s.upperSill);strip(dr,B,bottom,s.upperSill);
  strip(A,ul,s.upperSill,s.upperHead);strip(ur,B,s.upperSill,s.upperHead);
  face('clad',dark,[[A,s.upperHead,0],[A,h(A),0],[B,h(B),0],[B,s.upperHead,0]]);
  // Folded aluminum cap with an actual drip, crown and rear hem.
  const profile=[[-.042,-.023],[-.042,.136],[.19,.136],[.19,.024],[.14,.024],[.14,.053],[.006,.053],[.006,-.023]];
  for(let j=0;j<profile.length;j++){
    const [d,y]=profile[j],[e,z]=profile[(j+1)%profile.length];
    face('metal',j===1?0x6c7070:seam,[[A,h(A)+y,d],[B,h(B)+y,d],[B,h(B)+z,e],[A,h(A)+z,e]]);
  }
  for(const v of [A,B])face('metal',seam,profile.map(([d,y])=>[v,h(v)+y,d]));
  const band=(v)=>[(v>l&&v<r)?[bottom,s.lowerSill]:null,(v>dl&&v<dr)?[s.doorHead,s.upperSill]:null];
  for(let v=A+1.24;v<B-.12;v+=1.31){
    const [under,over]=band(v);
    if(under){panel('metal',seam,v,v+.013,under[0],under[1],-.006);panel('metal',seam,v,v+.013,s.lowerHead,s.upperSill,-.006);}
    else if(over)panel('metal',seam,v,v+.013,over[0],over[1],-.006);
    else panel('metal',seam,v,v+.013,bottom,s.upperSill,-.006);
    panel('metal',seam,v,v+.013,(v>=ul&&v<=ur)?s.upperHead:s.upperSill,h(v)-.015,-.006);
  }
  for(let i=1;i<bayDepths.length;i++){
    const d=bayDepths[i-1],e=bayDepths[i],a=sideAt(d),b=sideAt(e);
    face('clad',0x565652,[[a,bottom,d],[a,h(a,d),d],[b,h(b,e),e],[b,bottom,e]]);
    const rails=[0,A,3.5,5.5,7.5,9.5,11.5,13.5,a];
    for(let j=1;j<rails.length;j++){
      const x=rails[j-1],z=rails[j],end=j===rails.length-1?b:z;
      face('roof',z===A?0xb9b9b3:0x787e7e,[[x,h(x,d),d],[x,h(x,e),e],[end,h(end,e),e],[z,h(z,d),d]]);
    }
    const crown=(v,depth,off=0)=>[v,canopyRoof(v)+off,depth],C=s.canopyEnd;
    face('roof',0xbec1ba,[crown(a,d),crown(b,e),crown(C,e),crown(C,d)]);
    face('metal',0xa9aca5,[crown(a,d,-.18),crown(C,d,-.18),crown(C,e,-.18),crown(b,e,-.18)]);
    face('metal',0x82867e,[crown(C,d,-.20),crown(C,d,.03),crown(C,e,.03),crown(C,e,-.20)]);
  }
  for(const d of [0,s.run]){
    const a=sideAt(d),C=s.canopyEnd;
    face('metal',0xbeC1b9,[[a,canopyRoof(a)-.19,d],[a,canopyRoof(a)+.012,d],[C,canopyRoof(C)+.012,d],[C,canopyRoof(C)-.19,d]]);
  }
  // Shallow standing seams and lap lines follow the metal roof back to its
  // first surveyed structural bay. The roof on the rest of the shed is shared.
  for(let v=A+.31;v<B-.10;v+=.63)for(let i=1;i<bayDepths.length;i++){
    const d=bayDepths[i-1],e=bayDepths[i];
    face('roof',0x9a9e9a,[[v,h(v,d)+.003,d],[v+.013,h(v,d)+.029,d],[v+.013,h(v,e)+.029,e],[v,h(v,e)+.003,e]]);
  }
  // First cantilever beam and thin steel stays over the open plaza route.
  for(const d of [.20,s.run-.23]){
    const a=sideAt(d),b=s.canopyEnd-.045;
    for(const t of [-.052,.052])face('metal',0x626a69,[[a,canopyRoof(a)-.27,d+t],[a,canopyRoof(a)-.17,d+t],[b,canopyRoof(b)-.17,d+t],[b,canopyRoof(b)-.27,d+t]]);
    face('metal',0x646c6a,[[a,canopyRoof(a)-.27,d-.052],[b,canopyRoof(b)-.27,d-.052],[b,canopyRoof(b)-.27,d+.052],[a,canopyRoof(a)-.27,d+.052]]);
    const p=[a+.012,metalRoof(a,d)-.14,d],q=[b-.14,canopyRoof(b)+.06,d],radius=.022;
    for(let i=0;i<6;i++){
      const at=(x,j)=>[x[0],x[1]+radius*Math.cos(j*Math.PI/3),x[2]+radius*Math.sin(j*Math.PI/3)];
      face('metal',0x6e7471,[at(p,i),at(p,i+1),at(q,i+1),at(q,i)]);
    }
  }
  for(const d of [0,2.4,4.8,7.2,9.6]){
    const v=sideAt(d);
    face('metal',seam,[[v+.009,bottom,d],[v+.009,canopyRoof(v)-.18,d],[sideAt(d+.018)+.009,canopyRoof(v)-.18,d+.018],[sideAt(d+.018)+.009,bottom,d+.018]]);
  }
  // A small hooded light on the south pier appears in all three photographs.
  box('metal',0x393b38,B-1.00,B-.69,7.69,7.99,-.165,-.012);
  box('lamp',0xd7d3ba,B-.966,B-.725,7.707,7.897,-.174,-.164);
}
function openings({face,panel,box}){
  function reveal(l,r,low,high,depth){
    face('metal',steel,[[l,low,0],[l,high,0],[l,high,depth],[l,low,depth]]);
    face('metal',steel,[[r,low,depth],[r,high,depth],[r,high,0],[r,low,0]]);
    box('metal',trim,l,r,low-.035,low+.035,-.048,depth+.06);
    box('metal',black,l,r,high-.042,high+.033,-.024,depth+.06);
  }
  function bank(span,sill,head,n,upper){
    const [l,r]=span,w=(r-l)/n,d=upper?.115:.22;
    reveal(l,r,sill,head,d);
    for(let i=0;i<n;i++){
      const x=l+w*i,X=x+w,g=upper?.019:.044;
      box('metal',upper?0x7c827e:0x707574,x-g*.3,x+g,sill,head,d-.043,d+.03);
      if(i===n-1)box('metal',trim,X-g,X,sill,head,d-.043,d+.03);
      panel('glass',upper?[0x71828e,0x9aa6a9,0x7f929c,0x9babb0][i%4]:0x73868c,x+g,X-g*.3,sill+.036,head-.04,d);
      if(upper){
        const drop=[.16,.86,1,.48,.29,.17,.90,.81,1,.86,.53,.36,.64,.76][i];
        if(drop>.3)box('room',i<6?0x737c77:0x9aa3a2,x+.036,X-.027,head-(head-sill)*drop,head-.055,.39,.405);
      }else{
        // Two window blinds are partially lowered. The left display stays dark.
        if(i>0){
          const high=head-.14,low=head-[0,.73,.66][i];
          box('room',0x8a9e9b,x+.057,X-.057,low,high,.43,.454);
          for(let yy=low+.035;yy<high;yy+=.069)panel('room',0x7c918f,x+.062,X-.062,yy,yy+.008,.428);
        }
        const back=1.61+i*.075;
        panel('room',i===1?0x4c554f:0x3d4646,x,X,sill,head,back);
        box('room',0x4e5350,x+.12,X-.09,sill+.28,sill+.37,.82,1.47);
        for(const a of [x+.21,X-.21])box('room',black,a-.023,a+.023,sill,sill+.28,.88,1.40);
        if(i===1||i===2)box('room',i===1?0x696b62:0x565e59,x+.26,X-.31,sill+.37,sill+.56,.98,1.30);
      }
    }
    if(upper)panel('room',0x56605f,l,r,sill,head,1.14);
    // The sill, jamb and head return into an interior with real depth. Nothing
    // behind either bank is a printed façade or a continuation of the sky.
    for(const x of [l,r])face('room',0x626866,[[x,sill,d],[x,head,d],[x,head,2.0],[x,sill,2.0]]);
    for(const y of [sill,head])face('room',0x70716b,[[l,y,d],[r,y,d],[r,y,2],[l,y,2]]);
  }
  bank(s.lower,s.lowerSill,s.lowerHead,3,false);
  bank(s.upper,s.upperSill,s.upperHead,14,true);
  const [a,b]=s.door,base=s.grade,top=s.doorHead,z=s.leaf,m=(a+b)/2;
  for(const x of [a,b]){
    box('clad',0x696762,x-.10,x+.075,base-.07,top+.15,-.145,.027);
    face('metal',0x3a3a36,[[x,base,0],[x,top,0],[x,top,z],[x,base,z]]);
  }
  box('clad',0x777369,a-.1,b+.076,top-.015,top+.15,-.145,.044);
  face('metal',0x55554e,[[a,top,0],[b,top,0],[b,top,z],[a,top,z]]);
  box('metal',0x767974,a,b,base-.033,base+.018,-.03,z+.03);
  for(const [l,r] of [[a,m],[m,b]]){
    box('metal',black,l,l+.066,base,top,z-.056,z+.007);
    box('metal',black,r-.055,r,base,top,z-.056,z+.007);
    for(const y of [base+.07,top-.078])box('metal',black,l,r,y-.063,y+.032,z-.056,z+.007);
    panel('glass',0x3c4c53,l+.066,r-.055,base+.106,top-.109,z-.005);
    const knob=l===a?r-.151:l+.151;
    box('metal',0x9a9b92,knob-.014,knob+.014,base+.67,base+1.30,z-.115,z-.076);
    for(const y of [base+.69,base+1.28])box('metal',0x797d74,knob-.014,knob+.014,y-.014,y+.014,z-.08,z-.03);
  }
  panel('room',0x2f373a,a,b,base,top,1.69);
  box('room',0x63645d,a+.13,a+.23,base,top,.89,1.62);
  // Small service fitting on the masonry, clear of the door and canopy route.
  box('metal',0x6c6963,b+.83,b+1.03,4.38,4.61,-.09,.012);
}
function apron({face},ground){
  // Terrace grade comes from the same terrain query used by the foot and cab.
  const rows=[-4.40,-3.45,-2.58,-1.54,-.63,0,.66,1.55,3.15,4.63,6.30,8,9.92,11.2,s.run];
  const grid=rows.flatMap((d,i)=>i?[.25,.50,.75,1].map(f=>rows[i-1]+f*(d-rows[i-1])):[d]);
  for(let k=1;k<grid.length;k++){
    const d=grid[k-1],e=grid[k];
    const p=(v,f)=>[v,pier17Ground(v,f,ground),f];
    for(let i=0;i<60;i++){
      const a=s.canopyEnd*i/60,b=s.canopyEnd*(i+1)/60;
      // Extended inboard underneath the passage and closed door threshold.
      if(d>0&&b<s.door[0]||d>.66&&b<s.darkEnd)continue;
      face('paving',0xc1bbb0,[p(a,d),p(b,d),p(b,e),p(a,e)]);
    }
  }
}
function finishes(sky){
  const standard=(name,options={})=>new T.MeshStandardMaterial({name:'Pier 17 '+name,side:T.DoubleSide,vertexColors:true,roughness:.78,...options});
  const materials={
    clad:standard('charcoal folded cladding',{metalness:.17,roughness:.68}),
    pale:standard('pale shed shoulder'),metal:standard('steel sash, brackets and flashing',{metalness:.29,roughness:.48}),
    roof:standard('standing-seam roof',{metalness:.20,roughness:.69}),paving:standard('forecourt concrete'),
    room:standard('workroom interior and roller blinds'),lamp:standard('external hooded fixture',{emissive:0xffdeb0,emissiveIntensity:0}),
    glass:new T.MeshPhysicalMaterial({name:'Pier 17 blue-grey workshop glass',side:T.DoubleSide,vertexColors:true,
      roughness:.11,metalness:.11,clearcoat:.36,transparent:true,opacity:.54,depthWrite:false,forceSinglePass:true}),
  },night={value:0},textures=[];
  if(typeof document!=='undefined'&&document.createElementNS){
    const loader=new T.TextureLoader();
    const steel=new URL('../marina-houses/textures/steel-painted_normal.webp',import.meta.url);
    const concrete=new URL('../deck-surfaces/marine-concrete_normal.webp',import.meta.url);
    const tin=loader.load(steel.href),cement=loader.load(concrete.href);
    const paint=loader.load(new URL('../marina-houses/textures/steel-painted_albedo.webp',import.meta.url).href);
    const stone=loader.load(new URL('../deck-surfaces/marine-concrete_albedo.webp',import.meta.url).href);
    for(const t of [paint,stone])t.colorSpace=T.SRGBColorSpace;
    for(const t of [tin,cement,paint,stone]){t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=roleAnisotropy(t===tin||t===paint?'facade':'ground',6);textures.push(t);}
    for(const mat of [materials.roof,materials.clad,materials.pale,materials.paving]){
      const metal=mat===materials.roof||mat===materials.clad;
      mat.normalMap=metal?tin:cement;mat.normalScale.setScalar(metal?.14:.25);mat.map=metal?paint:stone;
      mat.onBeforeCompile=shader=>{
        const grain=T.ShaderChunk.map_fragment.replace('diffuseColor *= sampledDiffuseColor;',
          'float patina=dot(sampledDiffuseColor.rgb,vec3(.30,.51,.19)); diffuseColor.rgb*=clamp(.87+.39*patina,.86,1.18);');
        shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',grain);
      };
      mat.customProgramCacheKey=()=>'pier17-scanned-finish';
    }
  }
  const loc=(shader)=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vWorkshop;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvWorkshop=position;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vWorkshop; uniform float uWorkshopNight;');
    shader.uniforms.uWorkshopNight=night;
  };
  materials.room.onBeforeCompile=shader=>{
    loc(shader);
    shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
      vec3 p=vWorkshop,light=vec3(0.);
      if(p.y>4.8&&p.y<7.15&&p.x<8.14){
        vec2 a=(p.xy-vec2(5.36,6.36))*vec2(.85,.74),b=(p.xy-vec2(7.47,6.1))*vec2(1.11,.82);
        light=vec3(1.0,.77,.54)*exp(-dot(a,a))*step(4.65,p.x)+vec3(.66,.81,.88)*exp(-dot(b,b))*step(6.4,p.x);
      }else if(p.y>7.31){
        vec2 a=(p.xy-vec2(6.32,7.98))*vec2(.66,.92),b=(p.xy-vec2(11.64,8.07))*vec2(1.02,.97);
        light=vec3(.91,.79,.63)*exp(-dot(a,a))+vec3(.55,.70,.74)*exp(-dot(b,b));
      }else if(p.x>9.25&&p.x<11.82){
        vec2 q=(p.xy-vec2(10.98,5.59))*vec2(1.35,.89);light=vec3(.48,.52,.45)*exp(-dot(q,q));
      }
      totalEmissiveRadiance+=uWorkshopNight*light*3.75*(vColor.rgb+.23);
    `);
  };
  materials.room.customProgramCacheKey=()=>'pier17-occupied-workroom';
  const useSky=!!sky?.tCloud;
  materials.glass.onBeforeCompile=shader=>{
    loc(shader);if(useSky)Object.assign(shader.uniforms,sky);
    if(useSky)shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\n'+SKY_PARS+SKY_FUNCS);
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 eye=normalize(vViewPosition),dir=transformDirectionByInverseViewMatrix(reflect(-eye,normal),viewMatrix);
      float fres=pow(1.-abs(dot(eye,normal)),2.);
      ${useSky?'vec3 skyTint=fcSkyBase(dir);vec4 p17Cloud=fcHighClouds(dir);skyTint=mix(skyTint,p17Cloud.rgb,p17Cloud.a);':
        'vec3 skyTint=mix(vec3(.39,.45,.49),vec3(.17,.31,.44),smoothstep(0.,.64,dir.y));'}
      float upper=smoothstep(7.29,7.34,vWorkshop.y),door=step(9.22,vWorkshop.x)*(1.-upper);
      vec3 street=vec3(.055,.094,.103);
      #ifdef USE_ENVMAP
        street=mix(street,getIBLRadiance(eye,normal,.14),.45);
      #endif
      vec3 reflectance=mix(street,skyTint*vec3(.58,.74,.84),smoothstep(-.09,.34,dir.y));
      outgoingLight=mix(outgoingLight*.39,reflectance,.68+fres*.16)*(1.-uWorkshopNight*.90)*(1.-.43*door);
      diffuseColor.a=mix(.54+.17*upper+.10*fres,.15+.045*fres,uWorkshopNight);
      #include <opaque_fragment>`);
  };
  materials.glass.customProgramCacheKey=()=>'pier17-glass-'+Number(useSky);
  return {materials,night,textures};
}
export function createPierSeventeen(sky,ground=()=>s.grade){
  const kit=agricultureKit();envelope(kit);openings(kit);apron(kit,ground);
  const group=new T.Group(),{materials,night,textures}=finishes(sky);
  group.name='Pier 17 street workshop';group.position.set(...[s.north[0],0,s.north[1]]);
  group.rotation.y=-Math.atan2(s.axis[1],s.axis[0]);group.scale.z=-1;
  for(const [key,builder] of kit.builders){
    const geo=builder.geometry(),pos=geo.attributes.position,normal=geo.attributes.normal,uv=[];
    for(let k=0;k<pos.count;k++){
      const v=pos.getX(k),y=pos.getY(k),d=pos.getZ(k),nx=normal.getX(k),nz=normal.getZ(k),len=Math.hypot(nx,nz);
      uv.push((len>.50?(v*nz-d*nx)/len:v)*.72,(len>.50?y:d)*.72);pos.setX(k,v+drift*d);
    }
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.computeVertexNormals();geo.computeBoundingSphere();
    const mesh=new T.Mesh(geo,materials[key]);mesh.name=mesh.material.name;mesh.castShadow=key!=='glass';mesh.receiveShadow=true;group.add(mesh);
  }
  group.userData.setNight=n=>{night.value=T.MathUtils.clamp(n,0,1);materials.lamp.emissiveIntensity=2.85*night.value;};
  group.userData.dispose=()=>{for(const m of group.children)m.geometry.dispose();for(const m of Object.values(materials))m.dispose();for(const t of textures)t.dispose();};
  return group;
}
