// The signed waterfront entrance is on the short, three-bay south building
// on parcel 3715/025. The restaurant's registration points to an office farther north.
import * as THREE from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { agricultureKit as facadeKit } from './agriculture-materials.js';
import { masonryTextures } from '../ballpark/materials.js';
import { addDiningRoom } from './harbor-dining-interior.js';

const north=[131.72,261.75], south=[140.97,271.26];
const width=Math.hypot(north[0]-south[0],north[1]-south[1]);
const along=[(north[0]-south[0])/width,(north[1]-south[1])/width];
const inward=[along[1],-along[0]], ground=3.27, top=8.73-ground;
const ivory=0xf0efdf, bronze=0x704739, dark=0x342e2b, metal=0xb8baba;
const c=width/2, doorLeft=c-1.60, doorRight=c+1.60;

function signLetters({face,box}) {
  // Tall cut-metal letters on individual pins, with wedge serifs and an open G.
  const height=.55, unit=.294, advance=.405, base=2.44, depth=-.126;
  const glyphs={
    A:[[[.04,0],[.49,1],[.62,1],[.98,0],[.77,0],[.48,.82],[.13,0]],
      [[.21,.31],[.77,.31],[.77,.35],[.21,.35]]],
    N:[[[.10,0],[.10,1],[.23,1],[.87,.17],[.87,1],[.95,1],[.95,0],[.81,0],[.18,.81],[.18,0]]],
    E:[[[.12,0],[.12,1],[.94,1],[.94,.87],[.85,.95],[.33,.95],[.33,.53],[.76,.53],[.80,.60],[.80,.41],[.75,.47],[.33,.47],[.33,.05],[.87,.05],[.98,.15],[.96,0]]],
    T:[[[.03,1],[.97,1],[.97,.85],[.88,.94],[.60,.94],[.60,.04],[.73,0],[.26,0],[.39,.04],[.39,.94],[.12,.94],[.03,.85]]],
  };
  function plate(poly,x) {
    const contour=poly.map(([u,v])=>new THREE.Vector2(x+u*unit,base+v*height));
    for(const tri of THREE.ShapeUtils.triangulateShape(contour,[])){
      for(const d of [depth,depth+.044]) {
        const relief=tri.map(i=>[contour[i].x,contour[i].y,d]);
        face('letter',0xd9c5a6,relief);
      }
    }
    contour.forEach((a,i)=>{
      const b=contour[(i+1)%contour.length];
      face('metal',bronze,[[a.x,a.y,depth],[b.x,b.y,depth],[b.x,b.y,depth+.044],[a.x,a.y,depth+.044]]);
    });
  }
  for(const [index,ch] of [...'GANNET'].entries()){
    const x=c-1.20+advance*index;
    if(ch==='G'){
      const rim=[],inner=[];
      for(let j=0;j<=26;j++){
        const t=.55+5.30*j/26;
        rim.push([.52+.47*Math.cos(t),.50+.50*Math.sin(t)]);
        inner.unshift([.56+.30*Math.cos(t),.50+.45*Math.sin(t)]);
      }
      plate(rim.concat(inner),x);plate([[.54,.47],[.99,.47],[.99,.21],[.82,.17],[.82,.41],[.54,.41]],x);
    }else for(const poly of glyphs[ch]) plate(poly,x);
    if(ch==='A'||ch==='N'){
      for(const u of [.14,.88]) plate([[u-.13,0],[u+.12,0],[u+.04,.035],[u-.04,.035]],x);
    }
    box('metal',dark,x+.12,x+.145,base+.04,base+.09,depth+.042,.15);
  }
}

function plant({box,face},x,d,height,seed) {
  const lip=.39, sides=14;
  for(let i=0;i<sides;i++){
    const a=i*2*Math.PI/sides,b=(i+1)*2*Math.PI/sides;
    const v=(t,y,r)=>[x+r*Math.cos(t),y,d+r*Math.sin(t)];
    face('room',0x8b624a,[v(a,.015,.14),v(b,.015,.14),v(b,lip,.21),v(a,lip,.21)]);
    face('room',0xa77d5e,[v(a,lip-.044,.214),v(b,lip-.044,.214),v(b,lip+.015,.214),v(a,lip+.015,.214)]);
  }
  const brown=0x5c5042, leaves=[0x39573c,0x577f45,0x819552,0x638549];
  const noise=n=>{const v=Math.sin(131.9*n+87.1*seed)*2316.14;return v-Math.floor(v);};
  function stem(a,b,r) {
    for(const [dx,dz] of [[r,0],[0,r]]) face('wood',brown,[
      [a[0]-dx,a[1],a[2]-dz],[a[0]+dx,a[1],a[2]+dz],
      [b[0]+.35*dx,b[1],b[2]+.35*dz],[b[0]-.35*dx,b[1],b[2]-.35*dz]]);
  }
  const root=[x,lip-.012,d], crown=[x+.07,height-.065,d+.044];
  stem(root,crown,.024);
  for(let i=0;i<21;i++){
    const t=(i+.5)/21, azimuth=i*2.40+.84*noise(i), radial=(.13+.26*Math.sin(t*3.02))*(.71+.29*noise(i+8));
    const base=[x+.07*t,lip+t*(height-lip-.17),d+.044*t];
    const end=[base[0]+radial*Math.cos(azimuth),base[1]+.16+.08*noise(i+9),base[2]+radial*Math.sin(azimuth)];
    stem(base,end,.010);
    for(let k=0;k<12;k++){
      const f=.12+.83*noise(i*21+k+6), a=azimuth+(k%2?1:-1)*(.45+noise(k+i));
      const p=base.map((q,j)=>q+(end[j]-q)*f);
      const tip=[p[0]+.11*Math.cos(a),p[1]+.073,p[2]+.11*Math.sin(a)];
      const mid=[(p[0]+tip[0])/2,(p[1]+tip[1])/2+.023,(p[2]+tip[2])/2];
      const w=.023+.014*noise(k*i+2),left=[mid[0]-w*Math.sin(a),mid[1]-.015,mid[2]+w*Math.cos(a)];
      const right=[mid[0]+w*Math.sin(a),mid[1]-.019,mid[2]-w*Math.cos(a)];
      face('room',leaves[(i+k)%4],[p,left,tip,mid]);
      face('room',leaves[(i+k+1)%4],[p,mid,tip,right]);
    }
  }
}

function revolvingDoor({face,panel,box}) {
  const axis=c+.71, z=.18, radius=.81, head=2.28;
  function arc(kind,color,a,b,lo,hi,r) {
    const count=Math.ceil((b-a)/.12);
    for(let i=0;i<count;i++){
      const theta=a+(b-a)*i/count, next=a+(b-a)*(i+1)/count;
      const p=(t,y)=>[axis+r*Math.sin(t),y,z-r*Math.cos(t)];
      face(kind,color,[p(theta,lo),p(theta,hi),p(next,hi),p(next,lo)]);
    }
  }
  arc('metal',bronze,-Math.PI,Math.PI,head-.105,head+.07,radius+.034);
  for(const [a,b] of [[-.5*Math.PI,-.22*Math.PI],[.22*Math.PI,.50*Math.PI], [.62*Math.PI,1.38*Math.PI]]){
    arc('glass',0xb0c7d2,a,b,.10,head-.11,radius);
    arc('metal',bronze,a,b,.02,.1,radius+.005);
    for(const t of [a,b]){
      const x=axis+Math.sin(t)*radius,d=z-Math.cos(t)*radius;
      box('metal',bronze,x-.028,x+.028,.025,head-.08,d-.027,d+.027);
    }
  }
  box('metal',bronze,axis-.036,axis+.036,.04,head,z-.035,z+.035);
  for(let i=0;i<3;i++){
    const t=.31+i*2*Math.PI/3, dx=radius*.95*Math.sin(t), dz=-radius*.95*Math.cos(t);
    function blade(kind,color,lo,hi,a=0,b=1){
      face(kind,color,[[axis+a*dx,lo,z+a*dz],[axis+a*dx,hi,z+a*dz],
        [axis+b*dx,hi,z+b*dz],[axis+b*dx,lo,z+b*dz]]);
    }
    blade('glass',0xa7bcc4,.13,head-.13);
    blade('metal',bronze,.04,.13);blade('metal',bronze,head-.14,head-.085);
    blade('metal',bronze,.84,.89);
    blade('metal',bronze,.04,head-.085,.97,1);
  }
  const left=doorLeft+.065,right=axis-radius-.08;
  for(const x of [left,right-.065]) box('metal',bronze,x,x+.065,.05,head,.235,.325);
  for(const [lo,hi] of [[.03,.23],[.86,.98],[head-.11,head]])
    box('metal',bronze,left,right,lo,hi,.235,.325);
  panel('glass',0xb3c3c9,left+.063,right-.063,.23,head-.106,.30);
  box('metal',0xba9c77,right-.14,right-.108,.87,1.23,.145,.18);
  // Brushed threshold plate follows the jamb and projects under the curved door.
  box('metal',0x8d8479,doorLeft+.015,doorRight-.015,.002,.035,-.65,.60);
  box('room',0x453d35,doorLeft+.10,doorRight-.10,.037,.046,-.58,.55);
  for(let x=doorLeft+.15;x<doorRight-.13;x+=.11)
    box('metal',0x685d4e,x,x+.013,.046,.051,-.54,.52);
}

function menuAndNumber({face,box}) {
  const rightPier=(doorRight+width-4.23)/2;
  // The address is mounted to the white pier. The hinged menu stands just to
  // the left of the door, outside the revolving sweep.
  face('number',0xffffff,[[rightPier-.15,1.72,-.009],[rightPier-.15,1.91,-.009],
    [rightPier+.15,1.91,-.009],[rightPier+.15,1.72,-.009]]);
  const x=doorLeft-.74, d=-.80;
  for(const offset of [-.19,.19]){
    box('metal',dark,x+offset-.013,x+offset+.013,-.04,1.04,d-.021,d+.021);
    face('metal',bronze,[[x+offset-.02,-.04,d+.31],[x+offset+.02,-.04,d+.31],
      [x+offset+.014,.89,d+.012],[x+offset-.014,.89,d+.012]]);
  }
  box('metal',dark,x-.247,x+.247,.34,1.041,d-.027,d+.009);
  face('menu',0xffffff,[[x-.222,.37,d-.032],[x-.222,1.012,d-.032],
    [x+.222,1.012,d-.032],[x+.222,.37,d-.032]]);
}

function printTexture(isMenu) {
  const canvas=document.createElement('canvas');
  canvas.width=isMenu?384:256;canvas.height=isMenu?560:144;
  const ctx=canvas.getContext('2d');
  if(isMenu){
    ctx.fillStyle='#e7e0ce';ctx.fillRect(0,0,384,560);ctx.fillStyle='#33342d';
    ctx.textAlign='center';ctx.font='38px Georgia';ctx.fillText('GANNET',192,70);
    ctx.font='15px Georgia';ctx.fillText('WATERFRONT DINING',192,106);
    ctx.fillRect(55,133,274,2);ctx.font='22px Georgia';
    ['From the water','Grilled oysters','Dungeness crab','Roasted black cod','From the hearth','Wood-fired vegetables'].forEach((v,i)=>ctx.fillText(v,192,190+i*49));
  } else {
    ctx.clearRect(0,0,256,144);ctx.fillStyle='#262726';ctx.font='bold 107px Georgia';
    ctx.textAlign='center';ctx.fillText('132',128,114);
  }
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=roleAnisotropy('sign',4);
  return texture;
}

function finishes() {
  const standard=(name,p={})=>new THREE.MeshStandardMaterial({name:'Harbor dining '+name,side:THREE.DoubleSide,
    vertexColors:true,roughness:.78,...p});
  const materials={
    brick:standard('white painted brick'),stone:standard('reconstituted stone'),room:standard('dining room'),
    wood:standard('oiled walnut'),metal:standard('architectural metal',{roughness:.36,metalness:.40}),
    letter:standard('aged brass letters',{roughness:.39,metalness:.44}),
    shade:standard('linen and opal glass',{emissive:0xffe0b5,emissiveIntensity:.18,roughness:.83}),
    glass:new THREE.MeshPhysicalMaterial({name:'Harbor dining plate glass',side:THREE.DoubleSide,vertexColors:true,
      transparent:true,depthWrite:false,forceSinglePass:true,opacity:.22,roughness:.075,metalness:.20,
      clearcoat:1,clearcoatRoughness:.08,envMapIntensity:1.26}),
    crystal:standard('table glass',{metalness:.28,roughness:.12}),
    glow:standard('lamps',{emissive:0xffb77b,emissiveIntensity:.2}),
  };
  if(typeof document!=='undefined' && document.createElementNS){
    const brick=materials.brick;
    [brick.map,brick.normalMap]=masonryTextures();
    brick.normalScale.set(.38,.38);
    const stone=materials.stone,loader=new THREE.TextureLoader();
    stone.map=loader.load(new URL('../marina-houses/textures/cast-stone_albedo.webp',import.meta.url).href);
    stone.normalMap=loader.load(new URL('../marina-houses/textures/cast-stone_normal.webp',import.meta.url).href);
    stone.map.colorSpace=THREE.SRGBColorSpace;
    for(const texture of [stone.map,stone.normalMap]){
      texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
      texture.repeat.set(.64,.64);
      texture.anisotropy=roleAnisotropy('facade',8);
    }
    stone.normalScale.set(.38,.38);
    brick.onBeforeCompile=s=>{
      const sample=THREE.ShaderChunk.map_fragment.replace('diffuseColor *= sampledDiffuseColor;',`
        float grain=sqrt(dot(sampledDiffuseColor.rgb,vec3(.3,.56,.14)));
        diffuseColor.rgb*=mix(vec3(.805,.814,.820),vec3(1.02,1.015,.99),smoothstep(.12,.57,grain));`);
      s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',sample);
    };
    brick.customProgramCacheKey=()=>'harbor-dining-painted-working-brick';
  }
  materials.wood.onBeforeCompile=s=>{
    s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 vBoard;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvBoard=uv;');
    s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nvarying vec2 vBoard;')
      .replace('#include <color_fragment>',`#include <color_fragment>
        float grain=sin(vBoard.y*51.+1.8*sin(vBoard.x*1.8)+.6*sin(vBoard.y*9.));
        diffuseColor.rgb*=1.+.062*grain*(1.-smoothstep(.006,.038,fwidth(vBoard.y)));`);
  };
  materials.wood.customProgramCacheKey=()=>'harbor-dining-oiled-walnut';
  const night={value:0};
  // A single local probe looks straight across the Embarcadero from this door.
  // Reproject the reflected viewing ray. The panorama and the real room then
  // slide past each other as the player walks or looks into the revolving door.
  const probe=typeof document!=='undefined' && document.createElementNS
    ? new THREE.TextureLoader().load(new URL('./harbor-dining-reflection.webp',import.meta.url).href)
    : null;
  if(probe) probe.colorSpace=THREE.SRGBColorSpace;
  materials.glass.onBeforeCompile=shader=>{
    shader.uniforms.uDiningNight=night;
    shader.uniforms.uGlassProbe={value:probe};
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nattribute vec3 diningLocal; varying vec2 vGlassSection;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvGlassSection=diningLocal.xy;');
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nuniform float uDiningNight; uniform sampler2D uGlassProbe; varying vec2 vGlassSection;')
      .replace('#include <opaque_fragment>', `
        vec3 viewRay=normalize(vViewPosition);
        float grazing=pow(1.-abs(dot(normal,viewRay)),2.);
        vec3 reflected=transformDirectionByInverseViewMatrix(reflect(-viewRay,normal),viewMatrix);
        float front=dot(reflected.xz,vec2(.716838,-.697240));
        vec2 slope=vec2(dot(reflected.xz,vec2(.697240,.716838))/1.70,reflected.y)/max(.01,front);
        vec2 uv=.5+.5*slope;
        float onMap=smoothstep(.01,.10,front)*(1.-smoothstep(.85,1.,max(abs(slope.x),abs(slope.y))));
        vec3 street=texture2D(uGlassProbe,clamp(uv,.001,.999)).rgb;
        vec3 environment=outgoingLight;
        #ifdef USE_ENVMAP
          environment=.72*getIBLRadiance(viewRay,normal,.075);
        #endif
        vec3 reflection=mix(environment,street*.83,onMap);
        float transom=smoothstep(2.27,2.54,vGlassSection.y);
        float isDoor=1.-smoothstep(1.50,1.62,abs(vGlassSection.x-6.6333));
        // At eye level the door is substantially clearer than the display glass.
        // The sky and upper transom show a stronger reflection than shaded paving.
        float sky=smoothstep(.15,.64,dot(reflection,vec3(.22,.70,.08)));
        float dayAlpha=mix(.18,.065,isDoor)+transom*.14+sky*(.14+.24*transom)+grazing*.35;
        outgoingLight=mix(reflection,environment,uDiningNight);
        diffuseColor.a=mix(min(.78,dayAlpha),.07+.14*grazing,uDiningNight);
        #include <opaque_fragment>`);
  };
  materials.glass.customProgramCacheKey=()=>'harbor-dining-local-reflection';
  for(const name of ['room','wood','stone','brick','metal']){
    const mat=materials[name], prior=mat.onBeforeCompile;
    mat.onBeforeCompile=function(shader,renderer){
      prior.call(this,shader,renderer);shader.uniforms.uDiningNight=night;
      shader.vertexShader=shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 diningLocal; varying vec3 vDiningPosition;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDiningPosition=diningLocal;');
      shader.fragmentShader=shader.fragmentShader
        .replace('#include <common>','#include <common>\nvarying vec3 vDiningPosition; uniform float uDiningNight;')
        .replace('#include <opaque_fragment>', `
          vec3 p=vDiningPosition;
          float lampDistance=min(abs(p.x-${((4.23+doorLeft)/2).toFixed(3)}),
            abs(p.x-${((doorRight+width-4.23)/2).toFixed(3)}));
          float heightFromLamp=abs(p.y-2.39);
          float beamWidth=.17+.22*heightFromLamp;
          float wash=exp(-lampDistance*lampDistance/(beamWidth*beamWidth))*exp(-1.15*heightFromLamp);
          vec2 diningOffset=p.xz-vec2(2.5,2.0);
          float diningPool=exp(-dot(diningOffset*diningOffset,vec2(.22,.32)));
          vec2 barOffset=p.xz-vec2(9.8,3.7);
          float barPool=exp(-dot(barOffset*barOffset,vec2(.15,.25)));
          float inside=smoothstep(.45,1.20,p.z);
          vec3 warm=vec3(1.24,.89,.60);
          outgoingLight+=inside*vColor.rgb*(.055+uDiningNight*(.22+1.9*diningPool+2.9*barPool))*warm;
          outgoingLight+=(1.-inside)*uDiningNight*wash*vec3(1.26,.82,.48);
          #include <opaque_fragment>`);
    };
    mat.customProgramCacheKey=()=>'harbor-dining-night-'+name;
  }
  materials.letter.emissive.setHex(0xf6e4c9);
  materials.letter.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>','#include <common>\nattribute vec3 diningLocal; varying vec3 vLetter;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvLetter=diningLocal;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vLetter;')
      .replace('#include <color_fragment>',`#include <color_fragment>
        float patina=smoothstep(.04,.82,sin(vLetter.x*15.+vLetter.y*11.)*.52+sin(vLetter.y*29.)*.28);
        diffuseColor.rgb*=mix(vec3(.92,.84,.70),vec3(.33,.66,.61),patina);`);
  };
  materials.letter.customProgramCacheKey=()=>'harbor-dining-patina';
  materials.letter.emissiveIntensity=0;
  for(const name of ['number','menu']){
    const map=typeof document!=='undefined' && document.createElementNS?printTexture(name==='menu'):null;
    materials[name]=standard(name,{map,alphaTest:name==='number'?.5:0});
  }
  return {materials,night,probe};
}

export function createHarborDiningFront() {
  const kit=facadeKit(),{face,panel,box,builders}=kit;
  const units=[[1.04,4.23],[doorLeft,doorRight],[width-4.23,width-1.04]];
  let left=0;
  for(const [l,r] of units){
    box('brick',ivory,left,l,-.24,3.57,0,.43);
    left=r;
  }
  box('brick',ivory,left,width,-.24,3.57,0,.43);
  box('brick',ivory,0,width,3.57,top,0,.43);
  for(const [y,h,d] of [[3.60,.073,-.07],[4.93,.09,-.078],[5.05,.15,-.112],[5.30,.10,-.17],[top-.063,.063,-.20]])
    box('stone',0xefecdf,0,width,y,y+h,d,.20);
  for(const [l,r] of [units[0],units[2]]){
    box('stone',0x66504a,l,r,-.20,.58,.024,.33);
    box('metal',0xc3c3bb,l-.025,r+.025,.56,.616,-.055,.34);
    const sill=.607, transom=2.87;
    for(const x of [l,r-.042]) box('metal',metal,x,x+.042,sill,3.575,.13,.24);
    box('metal',metal,l,r,transom-.03,transom+.027,.13,.24);
    panel('glass',0xb7ccd8,l+.035,r-.035,sill,transom-.025,.221);
    for(let side=0;side<2;side++){
      const a=l+.038+(r-l-.076)*side/2, b=a+(r-l-.076)/2;
      box('metal',0x676966,a,b,transom+.029,3.57,.25,.32);
      for(let j=0;j<9;j++){
        const y=transom+.053+j*.073;
        face('metal',0xc3c2b8,[[a,y-.012,.108],[a,y+.031,.239],[b,y+.031,.239],[b,y-.012,.108]]);
      }
    }
    box('metal',metal,(l+r)/2-.022,(l+r)/2+.022,transom+.02,3.57,.11,.23);
  }
  box('metal',bronze,doorLeft,doorRight,2.22,2.36,.07,.43);
  panel('glass',0xb8d0de,doorLeft+.045,doorRight-.045,2.35,3.57,.259);
  for(const x of [doorLeft,doorRight-.048])
    box('metal',metal,x,x+.048,2.30,3.57,.16,.31);
  box('metal',0x34373a,doorLeft+.055,doorRight-.055,2.33,2.435,-.19,.26);
  revolvingDoor(kit);signLetters(kit);
  for(const x of [(units[0][1]+doorLeft)/2,(doorRight+units[2][0])/2]){
    box('metal',dark,x-.06,x+.06,1.99,2.77,-.084,-.019);
    box('glow',0xf1c59c,x-.046,x+.046,2.04,2.72,-.124,-.08);
    for(const dx of [-.060,-.027,.027,.060])
      box('metal',dark,x+dx-.011,x+dx+.011,2.01,2.75,-.143,-.102);
    for(const y of [1.99,2.71]) box('metal',dark,x-.079,x+.079,y,y+.069,-.146,-.042);
  }
  plant(kit,doorLeft-.39,-.28,1.14,2);plant(kit,doorRight+.42,-.24,1.24,3);
  menuAndNumber(kit);addDiningRoom(kit,width);
  const {materials,night,probe}=finishes(), group=new THREE.Group();
  group.name='Harbor dining · waterfront entrance';
  for(const [name,builder] of builders){
    const geometry=builder.geometry(), pos=geometry.attributes.position, normals=geometry.attributes.normal;
    const uv=new Float32Array(pos.count*2), local=new Float32Array(pos.array);
    geometry.computeBoundingBox();const bounds=geometry.boundingBox;
    for(let i=0;i<pos.count;i++){
      const x=pos.getX(i),y=pos.getY(i),d=pos.getZ(i);
      uv[2*i]=Math.abs(normals.getX(i))>.65?d:x;
      uv[2*i+1]=Math.abs(normals.getY(i))>.65?d:y;
      if(name==='menu' || name==='number'){
        uv[2*i]=(x-bounds.min.x)/(bounds.max.x-bounds.min.x);
        uv[2*i+1]=(y-bounds.min.y)/(bounds.max.y-bounds.min.y);
      }
      pos.setXYZ(i,south[0]+along[0]*x+inward[0]*d,ground+y,south[1]+along[1]*x+inward[1]*d);
    }
    geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));
    geometry.setAttribute('diningLocal',new THREE.BufferAttribute(local,3));
    geometry.computeVertexNormals();geometry.computeBoundingBox();geometry.computeBoundingSphere();
    const mesh=new THREE.Mesh(geometry,materials[name]);mesh.name=materials[name].name;
    mesh.castShadow=!materials[name].transparent;mesh.receiveShadow=true;group.add(mesh);
  }
  group.userData.setNight=value=>{
    night.value=Number(value);materials.glow.emissiveIntensity=.22+2.16*value;
    materials.letter.emissiveIntensity=.16+.49*value;
    materials.shade.emissiveIntensity=.055+1.35*value;
  };
  group.userData.dispose=()=>{
    for(const mesh of group.children) mesh.geometry.dispose();
    probe?.dispose();
    materials.menu.map?.dispose();materials.number.map?.dispose();
    for(const material of [materials.brick,materials.stone]){
      material.map?.dispose();material.normalMap?.dispose();
    }
    Object.values(materials).forEach(material=>material.dispose());
  };
  return group;
}
