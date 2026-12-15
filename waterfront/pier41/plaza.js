// Seat axes digitised from the 2025 San Francisco 8 cm orthophoto. The tapered
// concrete bases and pale backrests are visible in the March 2026 terminal photo.
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {Builder,rgb} from '../marina-landmarks/geometry.js';
import paving from './plaza-paving.json' with {type:'json'};
import seats from './plaza-seats.json' with {type:'json'};

export function addPier41Plaza(scene,ground){
  const b=new Builder(),seat=rgb('#c1bfad'),base=rgb('#969787'),seatEdge=rgb('#a8a89b');
  const obstacles=[];
  for(const [[ax,az],[bx,bz]] of seats){
    const x=(ax+bx)/2,z=(az+bz)/2;
    const length=Math.hypot(bx-ax,bz-az),ux=(bx-ax)/length,uz=(bz-az)/length;
    const y=ground(x,z)+.226;
    const count=Math.ceil((length-.83)/.55);
    for(let i=0;i<=count;i++){
      const station=(length-.83)*(i/count-.5);
      obstacles.push({x:x+ux*station,z:z+uz*station,r:.43});
    }
    const at=(u,v,height)=>[x+ux*u-uz*v,y+height,z+uz*u+ux*v];
    for(const station of [-length*.32,length*.32]){
      const profile=[[-.23,0],[.23,0],[.34,.39],[-.34,.39]];
      b.extrude(profile,(v,h,k)=>at(station+(k-.5)*.32,v,h),base);
    }
    // Flat seat on both sides of a low wedge-shaped central back.
    const profile=[[-.46,.36],[.46,.36],[.46,.49],[.21,.50],[.125,.83],[-.125,.83],[-.21,.50],[-.46,.49]];
    b.extrude(profile,(v,h,k)=>at((k-.5)*length,v,h),seat,{sideColor:i=>i===0?base:i===1||i===7?seatEdge:seat});
  }
  const navy=rgb('#254f69'), globe=rgb('#ede6ca'),cap=rgb('#567079');
  for(const [x,z,height] of [[-1614.65,-1470.08,4.01],[-1595.43,-1487.88,4.16]]){
    const y=ground(x,z)+.226;
    b.cylinder(x,y,z,.25,.18,navy,10);b.cylinder(x,y+.18,z,.16,.60,navy,10);
    b.cylinder(x,y+.78,z,.097,height-.78,navy,10);
    for(const h of [.76,height-.1])b.cylinder(x,y+h,z,.138,.13,cap,10);
    b.ball(x,y+height+.20,z,.213,globe,1.37,2);
    b.cylinder(x,y+height+.46,z,.16,.063,cap,12);
    b.ball(x,y+height+.55,z,.055,cap,1.35,1);
    obstacles.push({x,z,r:.22});
  }
  const path=new Builder();
  for(const {ring,holes} of paving)path.drape(ring,ground,.225,[1,1,1],3.5,holes);
  const surface=path.geometry(),vertices=surface.attributes.position,uv=[];
  for(let i=0;i<vertices.count;i++)uv.push((vertices.getX(i)+1656)/4.7,(vertices.getZ(i)+1509)/4.7);
  surface.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  const pavingMat=new T.MeshStandardMaterial({roughness:.96,color:0x777773,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-3});
  if(typeof document!=='undefined')new T.TextureLoader().load(new URL('./plaza-pavement.webp',import.meta.url).href,t=>{
    t.wrapS=t.wrapT=T.RepeatWrapping;t.colorSpace=T.SRGBColorSpace;t.anisotropy=roleAnisotropy('ground',4);
    pavingMat.color.set(0xffffff);pavingMat.map=t;pavingMat.needsUpdate=true;
  });
  const plaza=new T.Mesh(surface,pavingMat);plaza.name='West Park paved plaza';plaza.receiveShadow=true;scene.add(plaza);
  const mesh=new T.Mesh(b.geometry(),new T.MeshStandardMaterial({roughness:.96,vertexColors:true}));
  mesh.name='Pier 41 stamped concrete plaza benches';mesh.castShadow=mesh.receiveShadow=true;scene.add(mesh);
  return {nearby(point){
    if(point.x< -1660||point.x> -1580||point.z< -1502||point.z> -1450)return [];
    return obstacles.filter(p=>Math.abs(point.x-p.x)<7&&Math.abs(point.z-p.z)<7);
  }};
}
