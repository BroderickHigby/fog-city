import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import figureUrl from './sculptures.glb?url';
import planterUrl from './planter.webp?url';
import reliefA from './relief-0.webp?url';
import reliefB from './relief-1.webp?url';
import { weatherPalace } from './weathering.js';

const pylons=[[-28.4,-31.6],[-66.1,-10.9],[-80.8,23.5],[-106.8,23.5],[30.6,-28.1],[68.3,-2.3],[76,34],[103.6,36.3]];

// Coordinates in the Blender model (X along the colonnade, +Y toward the lagoon).
function pose(x,y,z,turn,width,height=width,depth=width) {
  const object=new T.Object3D();
  object.position.set(x,z,-y);object.rotation.y=turn;object.scale.set(width,height,depth);object.updateMatrix();return object.matrix;
}
function instances(geometry,material,poses,name,group) {
  const mesh=new T.InstancedMesh(geometry,material,poses.length);
  poses.forEach((m,i)=>mesh.setMatrixAt(i,m));mesh.computeBoundingSphere();mesh.name=name;mesh.receiveShadow=true;group.add(mesh);
}

const north=[[-28.4,-31.6],[-49,-23.3],[-66.1,-10.9],[-79.4,10],[-80.8,23.5],[-106.8,23.5]];
const south=[[30.6,-28.1],[52.3,-17],[68.3,-2.3],[76.3,18.1],[76,34],[103.6,36.3]];

function addCorinthianOrder(group,prototype) {
  const pink=[],cream=[];
  function place(list,x,y,z,r,h,a=0){list.push(pose(x,y,z,a,r*1.13,h/20,r*1.13));}
  for(let i=0;i<8;i++){
    const a=Math.PI/8+i*Math.PI/4,c=Math.cos(a),s=Math.sin(a);
    for(const j of [-1,1])place(pink,23*c-s*j*1.9,23*s+c*j*1.9,3.8,1.16,22.5,a);
    place(cream,18.35*c,18.35*s,.15,1.03,26.15,a);
  }
  for(const wing of [north,south])wing.forEach(([x,y],i)=>{
    const next=wing[i+1]??wing[i-1],a=Math.atan2(next[1]-y,next[0]-x),c=Math.cos(a),s=Math.sin(a);
    for(const j of [-1,1]){
      const px=x-s*j*1.65,py=y+c*j*1.65;place(cream,px,py,.2,.94,18.6,a);
      if([0,2,4,5].includes(i))place(cream,px+2.1*c,py+2.1*s,.2,.88,18.6,a);
    }
  });
  for(const [x,y] of [[-104.9,6.9],[103.7,19.6]])for(const j of [-1,1])for(const k of [-1,1])place(cream,x+j*2,y+k*1.8,.2,.72,18.6);
  const stone=new T.MeshStandardMaterial({color:0xd2b998,roughness:.92});
  const clay=new T.MeshStandardMaterial({color:0xb98572,roughness:.93});
  prototype.traverse(part=>{
    if(!part.isMesh)return;
    if(part.material.name==='Shaft'){
      instances(part.geometry,clay,pink,'Rotunda fluted pink shafts',group);
      instances(part.geometry,stone,cream,'Colonnade fluted stone shafts',group);
    }else instances(part.geometry,stone,[...pink,...cream],'Acanthus capitals and Attic bases',group);
  });
}

export async function addPalaceFigures(model,isDisposed) {
  const loader=createGltfLoader();
  const figures=await loader.loadAsync(figureUrl);
  if(isDisposed()){figures.scene.traverse(o=>o.geometry?.dispose());return;}
  const group=new T.Group();group.name='Panama-Pacific Palace sculptures';
  const stone=new T.MeshStandardMaterial({color:0xc4a173,roughness:.94});
  const planter=new T.TextureLoader().load(planterUrl);planter.colorSpace=T.SRGBColorSpace;planter.anisotropy=roleAnisotropy('facade',4);
  const weeping=[],panels=[],piers=[],friezes=[[],[]];
  for(const [x,y] of pylons) {
    // On opposing planter faces a pair stands on the deepened entablature (21.6 m) and rests
    // their forearms on the 24.9 m lip, clear of the box so the whole figure reads from the lagoon.
    for(const side of [-1,1]) for(const edge of [-1,1]) {
      const facing=side<0?Math.PI:0;
      weeping.push(pose(x+edge*1.95,y+side*3.0,21.3,facing+(side*edge*.3),4.6,4.4,4.6));
    }
    for(let i=0;i<4;i++){
      const a=Math.PI*i/2,dx=Math.sin(a),dy=-Math.cos(a);
      panels.push(pose(x+dx*2.50,y+dy*2.412,22.97,a,i%2?4.25:4.57,3.48,1));
    }
  }
  for(let i=0;i<8;i++){
    const a=Math.PI/8+i*Math.PI/4;
    const theta=i*Math.PI/4, radius=23.5*Math.cos(Math.PI/8)+.045;
    friezes[i%2].push(pose(Math.cos(theta)*radius,Math.sin(theta)*radius,31.69,theta+Math.PI/2,12.20,5.55,1));
    piers.push(pose(Math.cos(a)*24.22,Math.sin(a)*24.22,28.80,a+Math.PI/2,5.60));
  }
  instances(figures.scene.getObjectByName('PierFigure').geometry,stone,piers,'Rotunda pier sculptures',group);
  instances(figures.scene.getObjectByName('WeepingWoman').geometry,stone,weeping,'Ellerhusen weeping women',group);
  instances(new T.PlaneGeometry(1,1),new T.MeshStandardMaterial({map:planter,roughness:.92}),panels,'Photographed planter carvings',group);
  [reliefA,reliefB].forEach((url,i)=>{
    const texture=new T.TextureLoader().load(url);texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=roleAnisotropy('facade',8);
    instances(new T.PlaneGeometry(1,1),new T.MeshStandardMaterial({map:texture,roughness:.91}),friezes[i],'Rotunda sculptural relief',group);
  });
  // The Corinthian order is drawn once, in palace-of-fine-arts.glb (instancing order.glb over it z-fought).
  model.add(group);
  weatherPalace(group);
  return group;
}
