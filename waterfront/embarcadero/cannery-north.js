import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {agricultureKit} from './agriculture-materials.js';
import {masonryTextures} from '../ballpark/materials.js';
import {cannery as s,canneryXY} from './cannery-north-site.mjs';

const brick=0xc78a73,red=0x9b5448,iron=0x3c4749,lintel=0x93867b;
const [shopL,shopR,shopD]=s.shop,[doorL,doorR,doorD]=s.entry,[archL,archR,archD]=s.arch;
const groundRow=[[shopL,shopR,2.65,7.06,'shop'],[7.42,8.42,4.05,7.02,'case'],[doorL,doorR,2.65,6.73,'entry'],[archL,archR,2.65,6.65,'arch'],[21.06,22.06,4.0,6.76,'case']];
const middleRow=[[1.20,2.02,8.61,12.42,'arched'],[4.04,4.87,8.61,12.42,'arched'],[7.38,10.28,8.55,12.56,'room'],[12.89,13.73,8.61,12.42,'arched'],[15.43,18.58,8.55,12.56,'room'],[21.24,22.12,8.61,12.42,'arched']];
const upperRow=[[.48,3.30,13.92,17.95,'oriel'],[4.01,6.85,14.12,17.73,'room'],[8.23,11.05,13.92,17.95,'oriel'],[12.10,14.79,14.12,17.73,'room'],[15.67,18.60,14.12,17.73,'room'],[20.13,23.02,13.92,17.95,'oriel']];
function masonryRow(k,openings,lo,hi){
  let from=0;
  for(const [a,b,low,high]of openings){
    k.panel('brick',brick,from,a,lo,hi,0);
    k.panel('brick',brick,a,b,lo,low,0);
    k.panel('brick',brick,a,b,high,hi,0);
    from=b;
  }
  k.panel('brick',brick,from,s.end,lo,hi,0);
}
function horizontal(k,mat,col,a,b,y,front,back){
  k.face(mat,col,[[a,y,front],[b,y,front],[b,y,back],[a,y,back]]);
}
function side(k,mat,col,u,low,high,front,back){
  k.face(mat,col,[[u,low,front],[u,high,front],[u,high,back],[u,low,back]]);
}
function spring(k,a,b,high,rise){
  const center=(a+b)/2,r=(b-a)/2;
  let prev;
  for(let j=0;j<=14;j++){
    const t=Math.PI*j/14,pt=[center-r*Math.cos(t),high-rise+rise*Math.sin(t)];
    if(prev){
      k.face('brick',brick,[[prev[0],prev[1],0],[pt[0],pt[1],0],[pt[0],high,0],[prev[0],high,0]]);
      k.face('brick',0xae7560,[[prev[0],prev[1],0],[pt[0],pt[1],0],[pt[0],pt[1],.38],[prev[0],prev[1],.38]]);
      const outside=v=>[v[0]+(v[0]-center)*.13/r,v[1]+(v[1]-high+rise)*.13/rise,-.015];
      k.face('brick',j%3===0?0xc18a71:0xb7836b,[[prev[0],prev[1],-.016],[pt[0],pt[1],-.016],outside(pt),outside(prev)]);
    }
    prev=pt;
  }
}
function room(k,a,b,low,high,tag,ordinal,ground){
  const street=tag==='shop'||tag==='entry'||tag==='arch',oriel=tag==='oriel';
  const front=oriel?s.orielFront:0;
  const glass=oriel?front+.11:tag==='entry'?doorD:tag==='shop'?shopD:tag==='case'?.21:.27;
  const floor=street?ground(...canneryXY((a+b)/2,0))+.013:low;
  const back=tag==='case'?.73:street?3.7:2.34;
  const top=oriel?high-.255:high,bot=oriel?low+.56:low,arched=['arch','arched'].includes(tag);
  const wide=b-a>1.4;
  if(!oriel){
    side(k,'brick',0xb37a61,a,low,high,0,.38);side(k,'brick',0xb37a61,b,low,high,0,.38);
    horizontal(k,'brick',0x976f5c,a,b,high,0,.38);
    if(!street)horizontal(k,'stone',lintel,a,b,low,-.024,.42);
    if(arched)spring(k,a,b,high,tag==='arch'?.415:.25);
    else if(tag!=='case')k.box('stone',lintel,a-.085,b+.085,high,high+.16,-.035,.17);
  }
  if(oriel){
    k.box('metal',red,a,b,low,bot,front,.20);
    k.box('metal',red,a,b,top,high,front,.15);
    for(const u of [a,b-.107])k.box('metal',red,u,u+.107,bot,top,front,.04);
    for(const u of [a+.007,b-.007]){
      side(k,'glass',0xa4b5b8,u,bot+.065,top-.065,front+.12,-.06);
      k.box('metal',0x4e5659,u-.01,u+.01,bot,bot+.10,front,0);
    }
  }
  // Every glazed opening terminates on an opaque floor, ceiling, side and rear closure.
  horizontal(k,'stone',0xad9b8c,a,b,floor,front,back+.08);
  k.panel('interior',tag==='arch'?0x50392f:0x947d67,a,b,floor-.22,high+.08,back);
  side(k,'interior',0x876b54,a,floor-.22,high+.1,.30,back+.08);
  side(k,'interior',0x786254,b,floor-.22,high+.1,.30,back+.08);
  horizontal(k,'interior',0x6a594b,a,b,high,.30,back+.08);
  if(tag==='arch'){
    const d=archD;
    k.box('interior',0x573e31,a+.028,b-.028,floor-.05,high-.045,d,d+.08);
    for(const u of [a+.065,(a+b)/2,b-.083])k.box('metal',0x614b3b,u,u+.028,floor-.03,high-.12,d-.018,d+.008);
    return;
  }
  const panels=tag==='shop'?3:tag==='entry'||(wide&&tag!=='case')?2:1;
  const light=tag==='shop'||tag==='case'||ordinal%3===1;
  for(let j=0;j<panels;j++){
    const l=a+j*(b-a)/panels,r=a+(j+1)*(b-a)/panels;
    const kick=tag==='entry'?floor+.90:street?floor+.14:bot+.035;
    k.panel('glass',oriel?0x8ea8b4:0x9ca9a7,l+.031,r-.031,kick,top-.046,glass);
    k.box('metal',tag==='entry'?0x99a2a0:iron,l,r,street?floor-.11:bot,kick,glass-.012,glass+.053);
    k.box('metal',iron,l,l+.047,street?floor-.07:bot,top,glass-.029,glass+.045);
    k.box('metal',iron,r-.047,r,street?floor-.07:bot,top,glass-.029,glass+.045);
    if(tag==='entry'||tag==='case'||oriel){
      const h=tag==='entry'?floor+2.22:tag==='case'?top-.48:bot+.55;
      k.box('metal',iron,l,r,h,h+.054,glass-.027,glass+.047);
    }
  }
  if(tag==='shop'){
    for(const u of [a-.037,b-.12])k.box('stone',0xc2c5ba,u,u+.15,floor-.19,high+.12,-.021,.32);
    k.box('stone',0xc8c8ba,a-.037,b+.038,high-.035,high+.26,-.034,.31);
  }
  if(tag==='shop'||tag==='case'){
    // The dated view has a silver-framed shop and separate glazed wall cases.
    const d=tag==='shop'?1.18:.46;
    const colors=[0xb18767,0x865e57,0x9c9584,0xbdb09c,0x80594a];
    const rows=tag==='case'?2:3;
    for(let j=0;j<rows;j++){
      const y=floor+.32+j*.51;
      k.box('interior',0x866d56,a+.07,b-.07,y-.06,y,d,Math.min(d+.45,back));
      const count=tag==='shop'?8:3;
      for(let n=0;n<count;n++){
        const u=a+.1+n*(b-a-.18)/count;
        k.box('interior',colors[(n+j)%5],u,u+(b-a-.24)/count*.65,y,y+.16+((n+j)%3)*.052,d+.028,d+.19);
      }
    }
  }
  if(tag==='entry')for(const u of [(a+b)/2-.10,(a+b)/2+.10])k.box('metal',0xb0aaa0,u-.016,u+.016,floor+.77,floor+1.21,glass-.085,glass-.052);
  // Lit and unoccupied rooms alternate. Receding partitions and blinds interrupt the warm rear walls.
  if(light){
    k.panel('warm',0xdec9ac,a+.11,b-.12,floor+.38,top-.28,back-.07);
    k.box('interior',0x706453,a+.14,a+.22,floor+.1,top-.22,back-.23,back-.12);
    if(wide)k.box('interior',0x9d8770,a+.10,b-.11,floor+.40,floor+.85,back-.32,back-.10);
  }else{
    k.panel('interior',0x6e7471,a+.10,b-.10,floor+.28,top-.14,back-.09);
    if(!street)k.box('interior',0x8e8470,a+.1,b-.1,top-.74,top-.13,back-.34,back-.18);
  }
  k.box('metal',iron,a,b,top-.055,top,glass-.02,glass+.044);
}
function frontage(k,ground){
  masonryRow(k,groundRow,2.60,8.15);masonryRow(k,middleRow,8.15,13.55);masonryRow(k,upperRow,13.55,s.roof);
  for(const row of [groundRow,middleRow,upperRow])for(const [i,[a,b,l,h,tag]]of row.entries())room(k,a,b,l,h,tag,i,ground);
  // Long belt and header courses, anchor plates and two stepped ornamental panels on the original three-storey brick pavilion.
  for(const [y,thick,project]of [[7.98,.12,.046],[8.22,.09,.029],[12.99,.10,.038],[13.24,.17,.062],[18.44,.13,.063],[18.65,.10,.052]]){
    k.box('brick',0xb78069,0,s.end,y,y+thick,-project,.055);
  }
  for(const center of [5.25,17.12]){
    const tiers=[[8.7,19.22],[6.4,19.70],[4.9,20.19],[3.74,20.62],[1.82,21.77]];
    let low=18.72;
    for(const [w,h]of tiers){
      k.box('brick',0xb7836d,center-w/2,center+w/2,low,h,-.05,.18);low=h;
    }
    k.panel('metal',0x3d3734,center-.30,center+.30,20.28,20.81,-.055);
    springSlot(k,center,20.81);
  }
  for(const y of [8.00,13.12,18.55])for(let u=.7;u<s.end-.1;u+=3.3)k.box('metal',0x584b44,u-.06,u+.06,y+.16,y+.235,-.027,.016);
}
function springSlot(k,c,y){
  const arc=[];for(let i=0;i<=12;i++){const t=Math.PI*i/12;arc.push([c-.30*Math.cos(t),y+.19*Math.sin(t),-.056]);}
  k.face('metal',0x3d3734,arc);
}
function finishes(){
  const mat=(label,extra={})=>new T.MeshStandardMaterial({name:'Cannery Jefferson '+label,roughness:.77,vertexColors:true,side:T.DoubleSide,...extra});
  const m={brick:mat('red brick and belt courses'),stone:mat('weathered lintels'),metal:mat('oriel casings and frames',{metalness:.19}),interior:mat('shop fittings'),glass:mat('recessed glazing',{transparent:true,opacity:.30,roughness:.17,metalness:.16,depthWrite:false,forceSinglePass:true}),warm:mat('occupied rooms',{emissive:0xffcd9c}),far:mat('distant warehouse')};
  const textures=[],night={value:0};
  m.brick.onBeforeCompile=shader=>{
    const mapped=T.ShaderChunk.map_fragment.replace('diffuseColor *= sampledDiffuseColor;',`
      float grain=sqrt(dot(sampledDiffuseColor.rgb,vec3(.30,.55,.15)));
      float tone=clamp((grain-.12)*2.15,0.,1.);
      float warm=(sampledDiffuseColor.r-sampledDiffuseColor.b)/max(.025,sampledDiffuseColor.r);
      float mortar=(1.-smoothstep(.11,.30,warm))*smoothstep(.39,.64,grain);
      diffuseColor.rgb*=mix(vec3(.48,.47,.44),vec3(1.11,1.06,1.),tone);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.40,.32,.27),.72*mortar);`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',mapped);
  };
  m.brick.customProgramCacheKey=()=>'cannery-weathered-clay';
  m.glass.onBeforeCompile=shader=>{
    shader.uniforms.uCanneryNight=night;
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uCanneryNight;').replace('#include <opaque_fragment>',`
      vec3 reflected=transformDirectionByInverseViewMatrix(reflect(-normalize(vViewPosition),normal),viewMatrix);
      float sky=smoothstep(-.31,.32,reflected.y);
      float glancing=pow(1.-abs(dot(normalize(vViewPosition),normal)),2.);
      vec3 daylight=mix(vec3(.035,.055,.069),vec3(.155,.27,.37),sky);
      outgoingLight=mix(outgoingLight,daylight,(.53+.21*glancing)*(1.-uCanneryNight));
      #include <opaque_fragment>`);
  };
  m.glass.customProgramCacheKey=()=>'cannery-sash-reflection';
  if(typeof document!=='undefined'&&document.createElementNS){
    const loader=new T.TextureLoader();
    [m.brick.map,m.brick.normalMap]=masonryTextures();textures.push(m.brick.map,m.brick.normalMap);m.brick.normalScale.setScalar(.44);
    // Whole literal paths: the build only bundles a new URL(..., import.meta.url) it can read as one string.
    for(const [id,urls]of [
      ['stone',[new URL('../marina-houses/textures/cast-stone_albedo.webp',import.meta.url),new URL('../marina-houses/textures/cast-stone_normal.webp',import.meta.url)]],
      ['metal',[new URL('../marina-houses/textures/steel-painted_albedo.webp',import.meta.url),new URL('../marina-houses/textures/steel-painted_normal.webp',import.meta.url)]],
      ['interior',[new URL('../marina-houses/textures/garage-wood_albedo-tint.webp',import.meta.url),new URL('../marina-houses/textures/garage-wood_normal.webp',import.meta.url)]]]){
      const maps=urls.map(url=>loader.load(url.href));
      for(const t of maps){t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=roleAnisotropy('facade',4);textures.push(t);}
      maps[0].colorSpace=T.SRGBColorSpace;[m[id].map,m[id].normalMap]=maps;m[id].normalScale.setScalar(id==='interior'?.10:.19);
    }
  }
  return {m,textures,night};
}
function assemble(k,m){
  const g=new T.Group();
  for(const [id,b]of k.builders){
    const geo=b.geometry(),p=geo.attributes.position,n=geo.attributes.normal,uv=[];
    if(['brick','stone','metal','interior'].includes(id)){
      for(let i=0;i<p.count;i++){
        const flat=Math.abs(n.getY(i))>.70;uv.push(flat?p.getX(i):p.getX(i)*n.getZ(i)-p.getZ(i)*n.getX(i),flat?p.getZ(i):p.getY(i));
      }
      geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    }
    const mesh=new T.Mesh(geo,m[id]);mesh.name=m[id].name;mesh.receiveShadow=true;g.add(mesh);
  }
  return g;
}
export function createCanneryNorth(rawGrade){
  const ground=(x,z)=>{const val=rawGrade?.(x,z);return Number.isFinite(val)?val:3.5;};
  const {m,textures,night}=finishes(),near=agricultureKit(),far=agricultureKit();frontage(near,ground);
  far.panel('far',0xa56958,0,s.end,2.60,s.roof,0);
  for(const row of [groundRow,middleRow,upperRow])for(const [a,b,l,h,tag]of row){
    const d=tag==='oriel'?s.orielFront:-.012;
    if(tag==='oriel')far.box('far',red,a,b,l,h,d,0);
    far.panel('far',tag==='oriel'?0x596a74:0x515956,a+.06,b-.06,l+.08,h-.09,d-.006);
  }
  const lod=new T.LOD(),distant=assemble(far,m);distant.visible=false;lod.name='Cannery Jefferson pavilion';
  lod.addLevel(assemble(near,m),0);lod.addLevel(distant,150,.06);lod.position.set(s.north[0],0,s.north[1]);
  lod.rotation.y=-Math.atan2(s.axis[1],s.axis[0]);lod.scale.z=-1;
  lod.userData.setNight=v=>{night.value=v;m.warm.emissiveIntensity=.015+3.6*Math.max(0,(v-.13)/.87);
    m.warm.color.setScalar(.32+.62*v);m.glass.opacity=.48-.32*v;};
  lod.userData.dispose=()=>{lod.traverse(o=>o.geometry?.dispose());Object.values(m).forEach(q=>q.dispose());textures.forEach(t=>t.dispose());};
  lod.userData.setNight(0);return lod;
}
