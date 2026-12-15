// The seven-suite rotunda at Mission and The Embarcadero, from Heller Manus's
// plan and LDA's two-street photograph. Only the curved corner is in this model.
import * as THREE from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { agricultureKit as facadeGeometry } from './agriculture-materials.js';
import { masonryTextures } from '../ballpark/materials.js';

const cx=68.8, cz=203, radius=4.62, sidewalk=2.86;
const northEnd=[66.55,198.44], southEnd=[66.88,207.19];
const bearing=point=>Math.atan2(point[1]-cz,point[0]-cx);
const start=bearing(northEnd);
const span=(bearing(southEnd)-start)*radius;
const circumference=2*Math.PI*radius;
const brickTint=0xffebe7, clayEdge=0xf4d2c8, granite=0xbdaea0;
const graphite=0x3c4146, bronze=0x777068, slate=0x41454c, linen=0xd2c6ae;

// Author the wall as metres along the curve, height and depth inwards. Model
// the narrow returns to the two survey endpoints without moving either wing.
function point(s,y,d) {
  if(d===radius) return [cx,sidewalk+y,cz];
  const angle=start+s/radius;
  const correction=(end,weight)=>weight*Math.max(0,Math.hypot(end[0]-cx,end[1]-cz)-radius);
  const r=radius-d+correction(northEnd,Math.max(0,1-Math.abs(s)/1.15))+
    correction(southEnd,Math.max(0,1-Math.abs(span-s)/1.15));
  return [cx+r*Math.cos(angle),sidewalk+y,cz+r*Math.sin(angle)];
}

function finishes(bayWidth) {
  const nightMix={value:0};
  const standard=(name,settings)=>new THREE.MeshStandardMaterial({
    name,side:THREE.DoubleSide,vertexColors:true,roughness:.81,...settings,
  });
  const brick=standard('Mission corner ironspot brick');
  const stone=standard('Mission corner limestone');
  const textures=[];
  if(typeof document!=='undefined' && document.createElementNS) {
    [brick.map,brick.normalMap]=masonryTextures();
    textures.push(brick.map,brick.normalMap);
    brick.normalScale.set(.46,.46);
    // The fine ironspot courses are warm pink-brown in both published views.
    brick.onBeforeCompile=shader=>{
      const sample=THREE.ShaderChunk.map_fragment.replace('diffuseColor *= sampledDiffuseColor;',`
        float value=sqrt(dot(sampledDiffuseColor.rgb,vec3(.30,.56,.14)));
        float variation=clamp((value-.12)*2.45,0.,1.);
        diffuseColor.rgb*=mix(vec3(.205,.103,.096),vec3(.60,.345,.290),variation);
      `);
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',sample);
    };
    brick.customProgramCacheKey=()=>'mission-corner-ironspot';
    const loader=new THREE.TextureLoader();
    stone.map=loader.load(new URL('../marina-houses/textures/cast-stone_albedo.webp',import.meta.url).href);
    stone.normalMap=loader.load(new URL('../marina-houses/textures/cast-stone_normal.webp',import.meta.url).href);
    stone.map.colorSpace=THREE.SRGBColorSpace;
    for(const texture of [stone.map,stone.normalMap]) {
      texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
      texture.anisotropy=roleAnisotropy('facade',8); textures.push(texture);
    }
  }
  const materials={brick,stone,
    metal:standard('Mission corner dark aluminum',{metalness:.38,roughness:.46}),
    glass:standard('Mission corner suite glass',{transparent:true,opacity:.27,roughness:.13,
      metalness:.25,envMapIntensity:.86,depthWrite:false,forceSinglePass:true}),
    interior:standard('Mission corner furnishings'),lit:standard('Mission corner occupied rooms',
      {emissive:0xffcb91,emissiveIntensity:0}),
  };
  // Warm recessed uplights graze the actual curved masonry and piers. Using
  // their wall-space footprint keeps them attached to the joints at any angle.
  for (const kind of ['brick','metal']) {
    const material=materials[kind], previous=material.onBeforeCompile;
    material.onBeforeCompile=function(shader,renderer) {
      previous.call(this,shader,renderer);
      shader.uniforms.uHotelNight=nightMix;
      shader.vertexShader=shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 hotelWall; varying vec2 vHotelWall;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHotelWall=hotelWall;');
      shader.fragmentShader=shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vHotelWall; uniform float uHotelNight;')
        .replace('#include <opaque_fragment>', `
          float course=mod(vHotelWall.x+${bayWidth*.5},${bayWidth.toFixed(6)})-${bayWidth*.5};
          float y=vHotelWall.y;
          float rise=y>19.86?y-19.86:(y>7.31?y-7.31:y-.28);
          float spread=.085+.18*max(0.,rise);
          float light=exp(-2.8*course*course/(spread*spread))*exp(-.82*max(0.,rise));
          float strength=step(0.,rise)*step(0.,vHotelWall.x)*step(vHotelWall.x,${span.toFixed(5)});
          outgoingLight+=uHotelNight*strength*light*vec3(1.15,.53,.16);
          #include <opaque_fragment>`);
    };
    material.customProgramCacheKey=()=>'mission-corner-wash-'+kind;
  }
  materials.glass.onBeforeCompile=shader=>{
    shader.uniforms.uHotelNight=nightMix;
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uHotelNight;')
      .replace('#include <opaque_fragment>', `
        float edge=pow(1.-abs(dot(normal,normalize(vViewPosition))),2.);
        vec3 skyTint=vec3(.14,.29,.49);
        outgoingLight=mix(outgoingLight, skyTint,.30+.46*edge-.23*uHotelNight);
        diffuseColor.a=min(.72,diffuseColor.a + .24*edge);
        #include <opaque_fragment>`);
  };
  materials.glass.customProgramCacheKey=()=>'mission-corner-reflected-glass';
  materials.lit.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;');
  };
  materials.lit.customProgramCacheKey=()=>'mission-corner-room-light';
  return {materials,textures,nightMix};
}

export function createHotelCornerFront() {
  const group=new THREE.Group(); group.name='1 Hotel Mission corner rotunda';
  const {builders,face,panel,box}=facadeGeometry();
  // Chord the masonry, parapet and lintels independently of window width.
  // For the smaller panes the flat glazing is set back from the curved jambs.
  function arcPanel(kind,color,l,r,b,t,d=0) {
    const count=Math.ceil((r-l)/.33);
    for(let i=0;i<count;i++)
      panel(kind,color,l+(r-l)*i/count,l+(r-l)*(i+1)/count,b,t,d);
  }
  function ledge(kind,color,l,r,y,dOuter,dInner,slope=0) {
    const count=Math.ceil((r-l)/.33);
    for(let i=0;i<count;i++){
      const a=l+(r-l)*i/count,z=l+(r-l)*(i+1)/count;
      face(kind,color,[[a,y,dOuter],[a,y+slope,dInner],[z,y+slope,dInner],[z,y,dOuter]]);
    }
  }
  function suite(l,r,b,t,bay,level) {
    const mid=(l+r)/2, back=1.8, pattern=(bay*3+Math.floor(b*1.7))%7;
    const occupied=pattern===0 || pattern===2 || pattern===5;
    face('interior',0x705e52,[[l,b,.22],[r,b,.22],[r,b,back],[l,b,back]]);
    face('interior',0x9b8f7d,[[l,t,.22],[l,t,back],[r,t,back],[r,t,.22]]);
    for(const x of [l,r])
      face('interior',0x968570,[[x,b,.22],[x,t,.22],[x,t,back],[x,b,back]]);
    panel(occupied?'lit':'interior',occupied?0xd9ba8d:0x786e62,l,r,b,t,back);
    const drawn=[.07,.47,.18,.79,.12,.24,.57][pattern]*(r-l);
    const curtain=pattern%2===0?l:r-drawn;
    const pleats=Math.max(2,Math.ceil(drawn/.10));
    for(let i=0;i<pleats;i++){
      const x=curtain+drawn*i/pleats, end=x+drawn/pleats;
      face('interior',pattern%2===0?0xbcab96:0xaba798,
        [[x,b+.04,.47],[x,t-.04,.47],[end,t-.04,.50],[end,b+.04,.50]]);
    }
    if(level===1 || pattern===3 || pattern===6) return;
    if(pattern%3===0){
      box('interior',0x746457,mid-.50,mid+.42,b+.58,b+.74,.99,1.52);
      box('interior',0xab9985,mid-.50,mid+.42,b+.74,b+1.02,1.31,1.54);
    }else if(pattern%3===1){
      panel('interior',0x6b6053,mid-.43,mid+.26,b+.78,b+1.48,back-.025);
      panel('interior',0xb1a386,mid-.38,mid+.21,b+.83,b+1.43,back-.04);
    }else{
      const x=pattern===2?l+.20:r-.34;
      box('interior',0x716052,x-.10,x+.32,b+.07,b+.64,1.04,1.48);
      box('metal',bronze,x+.07,x+.10,b+.64,b+.90,1.23,1.27);
      box(occupied?'lit':'interior',linen,x-.03,x+.22,b+.90,b+1.09,1.13,1.37);
    }
  }

  function lounge() {
    // One continuous space inside the rotunda. The curved banquette, timber
    // screen, pendants and planters can be seen through more than one window.
    const floor=.24, ceiling=3.12;
    ledge('interior',0x847261,0,span,floor,.15,radius);
    ledge('interior',0xd6c6ad,0,span,ceiling,.15,radius);
    for(const [y,color] of [[floor,0x847261],[ceiling,0xd6c6ad]])
      face('interior',color,[[0,y,.15],[span,y,.15],[0,y,radius]]);
    // The turret joins occupied hotel floors along this chord. The decorative
    // central screen alone leaves sight lines from the sidewalk out the far side.
    const north=point(0,0,.12), south=point(span,0,.12);
    function backPoint(t,y,offset=0) {
      const x=north[0]+(south[0]-north[0])*t+offset;
      const z=north[2]+(south[2]-north[2])*t;
      const angle=Math.atan2(z-cz,x-cx);
      const s=((angle-start+2*Math.PI)%(2*Math.PI))*radius;
      const surface=point(s,0,0);
      return [s,y,Math.hypot(surface[0]-cx,surface[2]-cz)-Math.hypot(x-cx,z-cz)];
    }
    function backPanel(kind,color,lo,hi,b,t,offset) {
      face(kind,color,[backPoint(lo,b,offset),backPoint(lo,t,offset),
        backPoint(hi,t,offset),backPoint(hi,b,offset)]);
    }
    backPanel('interior',0xb9a583,-.03,1.03,-.24,ceiling+.12,0);
    backPanel('interior',0x725c44,-.03,1.03,floor,1.10,.018);
    backPanel('interior',0x9f8059,-.03,1.03,1.08,1.14,.045);
    for(const side of [0,span])
      face('interior',0x927c60,[[side,-.24,-.01],[side,ceiling+.12,-.01],
        [side,ceiling+.12,.40],[side,-.24,.40]]);
    // Four upholstered panels with narrow brass reveals behind the long seat.
    for(const t of [.08,.25,.62,.79]){
      backPanel('interior',0x735d43,t,t+.127,1.25,2.53,.05);
      backPanel('interior',0xb69a72,t+.006,t+.121,1.30,2.48,.06);
      for(const y of [1.53,1.77,2.01,2.25])
        backPanel('interior',0x988162,t+.006,t+.121,y,y+.014,.065);
    }
    arcPanel('interior',0x886e53,0,span,floor,ceiling,3.38);
    for(let x=.07;x<span;x+=.27) box('interior',0x635343,x,x+.036,floor,ceiling,3.28,3.36);
    const benches=[[.66,4.99],[8.65,12.63],[15.24,span-.44]];
    for(const [left,right] of benches){
      arcPanel('interior',0x514738,left,right,floor,.61,1.32);
      ledge('interior',0x999278,left,right,.69,1.30,1.94);
      arcPanel('interior',0x817b5f,left,right,.65,1.02,1.92);
      ledge('interior',0xb7ab85,left,right,1.02,1.91,2.05);
    }
    for(const x of [2.15,5.72,9.92,16.15]){
      box('metal',bronze,x-.04,x+.04,floor,.72,.96,1.07);
      box('interior',0x9f8162,x-.44,x+.40,.72,.78,.77,1.25);
    }
    for(const x of [3.75,8.5,13.5,17.45]){
      box('metal',graphite,x-.012,x+.012,2.31,ceiling,1.39,1.42);
      box('metal',bronze,x-.21,x+.21,2.26,2.34,1.17,1.62);
      box('metal',0x695a4c,x-.017,x+.017,2.26,ceiling,1.385,1.415);
      box('lit',0xffe3ae,x-.17,x+.17,2.21,2.27,1.20,1.59);
      arcPanel('lit',0xb49166,x-1.3,x+1.3,1.32,2.27,3.255);
    }
    // Round café tables. The elliptical arcs here become circles in world
    // space after the tapered room is wrapped around the survey footprint.
    for(const x of [2.15,6.35,10.4,15.3]){
      const top=[], base=[], d=1.00;
      for(let i=0;i<20;i++){
        const a=i*Math.PI/10, dx=Math.cos(a), dz=Math.sin(a);
        top.push([x+dx*.42*radius/(radius-d),.87,d+dz*.42]);
        base.push([x+dx*.23*radius/(radius-d),floor+.045,d+dz*.23]);
      }
      face('interior',0xb79770,top);
      for(let i=0;i<20;i++){
        const l=top[i],r=top[(i+1)%20];
        face('interior',0x846a48,[l,r,[r[0],.828,r[2]],[l[0],.828,l[2]]]);
      }
      face('metal',bronze,base);
      box('metal',bronze,x-.045,x+.045,floor+.03,.84,d-.045,d+.045);
    }
    for(const x of [1.0,7.45,14.2]){
      box('interior',0x836e57,x-.21,x+.21,floor,.72,.67,1.09);
      for(let j=0;j<35;j++){
        const angle=j*2.40, height=1.08+.20*Math.sin(j*1.4);
        const dx=.36*Math.sin(angle), dz=.32*Math.cos(angle);
        face('interior',j%3?0x576f43:0x879166,[[x,.68,.88],
          [x+dx*.72-.046,height-.05,.88+dz*.74],[x+dx*1.22,height+.02,.88+dz*1.22],[x+dx*.72+.038,height-.085,.88+dz*.71]]);
      }
    }
  }
  function aperture(l,r,b,t,bay,level) {
    const frame=.063, depth=level===0?.33:.245, s=.035;
    for(const x of [l,r]) face('brick',clayEdge,[[x,b,0],[x,t,0],[x,t,depth],[x,b,depth]]);
    ledge('metal',bronze,l,r,b,-.022,depth);
    ledge('metal',graphite,l,r,t,0,depth);
    for(const x of [l,r-frame]) box('metal',graphite,x,x+frame,b,t,depth-.065,depth);
    for(const y of [b,t-frame]) box('metal',graphite,l+frame,r-frame,y,y+frame,depth-.065,depth);
    panel('glass',level===5?0x92a9b9:0xb2c1c7,l+frame,r-frame,b+frame,t-frame,depth+.012);
    if(level!==1) {
      const mullion=(l+r)/2+(level===0?.15:0);
      box('metal',graphite,mullion-s,mullion+s,b+frame,t-frame,depth-.047,depth+.012);
      const rail=level===0?2.16:t-.36;
      box('metal',graphite,l+frame,r-frame,rail-.029,rail+.029,depth-.043,depth+.006);
    }
    if(level>0) suite(l,r,b,t,bay,level);
  }
  const bays=8, bayWidth=span/bays, cap=26.36;
  lounge();
  for(let i=0;i<bays;i++) {
    const lo=i*bayWidth, hi=(i+1)*bayWidth, mid=(lo+hi)/2;
    const rows=[
      [.23,3.12,1.58,0],[4.94,6.44,1.47,1],
      [7.68,10.50,1.70,2],[10.75,12.46,1.70,3],
      [13.32,15.44,1.70,2],[15.71,18.72,1.70,3],
      [19.82,21.51,2.05,4],[21.74,24.81,2.05,5],
    ];
    let y=-.36;
    for(const [b,t,width,level] of rows) {
      const crown=b>19, l=mid-width/2,r=mid+width/2;
      const mat=crown?'metal':'brick', color=crown?slate:brickTint;
      const spandrel=level===3 || level===5;
      if(y<0){
        arcPanel('stone',granite,lo,hi,y,.22);
        arcPanel(mat,color,lo,hi,.22,b);
      } else if(level===4){
        arcPanel('brick',brickTint,lo,hi,y,b);
      } else arcPanel(mat,color,lo,hi,y,b);
      if(spandrel) arcPanel('metal',graphite,l,r,y,b,-.013);
      arcPanel(mat,color,lo,l,b,t);arcPanel(mat,color,r,hi,b,t);
      aperture(l,r,b,t,i,level);y=t;
    }
    // The dark crown carries individual cantilevered sun visors. Air is
    // visible between blades and above the props when looking up from the curb.
    const l=mid-1.02,r=mid+1.02;
    for(const x of [l+.07,r-.07]) {
      face('metal',bronze,[[x,24.28,.01],[x,24.38,.01],[x,25.32,-.97],[x,25.22,-.97]]);
      face('metal',graphite,[[x,24.80,.01],[x,24.88,.01],[x,25.32,-.97],[x,25.26,-.97]]);
    }
    for(let blade=0;blade<10;blade++) {
      const d=-1.03+.105*blade;
      ledge('metal',0x555b64,l,r,24.84-d*.49,d,d+.083,-.04);
    }
    arcPanel('metal',graphite,l,r,25.30,25.36,-1.05);
    arcPanel('metal',slate,lo,hi,24.81,25.87,.12);
    for(const y of [.28,7.31,19.86]){
      box('metal',bronze,lo-.045,lo+.045,y-.07,y,-.06,-.01);
      ledge('lit',0xffdf99,lo-.038,lo+.038,y,-.06,-.012);
    }
  }
  // Thin pale rim with a projecting soffit; each independent visor breaks
  // its silhouette. The warm upward wash falls across the brick below.
  for(const y of [4.09,7.23,12.91,19.26])
    arcPanel('brick',0xe3bdb0,0,span,y,y+.035,-.015);
  ledge('interior',0xe0d5bc,0,circumference,25.86,-.23,.16,.05);
  arcPanel('interior',0xf0e7d3,0,circumference,25.86,cap,-.23);
  arcPanel('metal',0x918b80,0,circumference,cap-.015,cap+.027,-.247);
  const roofSegments=96;
  for(let i=0;i<roofSegments;i++)
    face('metal',slate,[[circumference*i/roofSegments,cap+.027,-.247],
      [0,cap-.036,radius],[circumference*(i+1)/roofSegments,cap+.027,-.247]]);
  // Behind the roof of the surveyed podium the crown is visible in reverse.
  arcPanel('metal',slate,span,circumference,19.81,25.87);
  for(const s of [0,span]) {
    face('brick',clayEdge,[[s,-.33,0],[s,19.81,0],[s,19.81,1.42],[s,-.33,1.42]]);
    face('metal',slate,[[s,19.81,0],[s,25.87,0],[s,25.87,.65],[s,19.81,.65]]);
  }
  const {materials,textures,nightMix}=finishes(bayWidth);
  for(const [name,builder] of builders) {
    const geo=builder.geometry(), pos=geo.getAttribute('position'), uv=new Float32Array(pos.count*2);
    const norm=geo.getAttribute('normal');
    const wall=new Float32Array(pos.count*2);
    for(let i=0;i<pos.count;i++) {
      const s=pos.getX(i),y=pos.getY(i),d=pos.getZ(i);
      wall[i*2]=s;wall[i*2+1]=y;
      uv[i*2]=Math.abs(norm.getX(i))>.6?d:s;
      uv[i*2+1]=Math.abs(norm.getY(i))>.6?d:y;
      pos.setXYZ(i,...point(s,y,d));
    }
    geo.setAttribute('hotelWall',new THREE.BufferAttribute(wall,2));
    geo.setAttribute('uv',new THREE.BufferAttribute(uv,2));
    geo.computeVertexNormals();geo.computeBoundingSphere();
    const mesh=new THREE.Mesh(geo,materials[name]);mesh.name=materials[name].name;
    mesh.castShadow=name!=='glass';mesh.receiveShadow=true;group.add(mesh);
  }
  group.userData.setNight=night=>{nightMix.value=Number(night);materials.lit.emissiveIntensity=night*2.0;};
  group.userData.dispose=()=>{
    for(const mesh of group.children) mesh.geometry.dispose();
    for(const mat of Object.values(materials)) mat.dispose();
    for(const tex of textures) tex.dispose();
  };
  return group;
}
