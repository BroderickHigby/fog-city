import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {Builder,rgb} from '../marina-landmarks/geometry.js';

export function drawBridgeGates(scene,gates) {
  const concrete=new Builder(), boards=new T.Group();
  const canvas=document.createElement('canvas');
  canvas.width=768;canvas.height=192;
  const c=canvas.getContext('2d');
  c.fillStyle='#eeeadd';c.fillRect(0,0,768,192);
  c.fillStyle='#d56325';
  for(let x=-100;x<860;x+=90){
    c.beginPath();c.moveTo(x,192);c.lineTo(x+41,192);c.lineTo(x+144,0);c.lineTo(x+103,0);c.fill();
  }
  c.fillStyle='#f3efe5';c.fillRect(108,23,552,141);
  c.strokeStyle='#343535';c.lineWidth=4;c.strokeRect(114,29,540,129);
  c.fillStyle='#292c2b';c.textAlign='center';c.font='bold 71px Arial';c.fillText('ROAD CLOSED',384,120);
  const signMap=new T.CanvasTexture(canvas);signMap.colorSpace=T.SRGBColorSpace;signMap.anisotropy=roleAnisotropy('sign',4);
  const sign=new T.MeshStandardMaterial({map:signMap,roughness:.76,side:T.DoubleSide});
  const steel=rgb('#575c59');
  for(const gate of gates){
    const {at,ground,half,rx,rz}=gate;
    const xyz=(u,v,h)=>{const [x,z]=at(u,v);return [x,ground(u)+h,z];};
    const bays=Math.ceil(half*2/3.1);
    for(let i=0;i<bays;i++){
      const a=-half+i*2*half/bays+.012,b=-half+(i+1)*2*half/bays-.012;
      const profile=[[-.36,-.13],[-.36,.18],[-.15,.54],[-.12,.92],[.12,.92],[.15,.54],[.36,.18],[.36,-.13]];
      const tint=rgb(['#aaa69b','#b8b3a6','#b3aea2'][i%3]);
      for(let j=1;j<profile.length;j++){
        const [v,h]=profile[j-1],[w,k]=profile[j];
        concrete.quad(xyz(a,v,h),xyz(b,v,h),xyz(b,w,k),xyz(a,w,k),tint);
      }
      for(const u of [a,b]) for(let j=1;j<profile.length-1;j++)
        concrete.tri(xyz(u,...profile[0]),xyz(u,...profile[j]),xyz(u,...profile[j+1]),tint);
    }
    for(const u of [-.6,.6])concrete.beam(...xyz(u,0,.85),...xyz(u,0,1.74),.055,.055,steel);
    const plate=new T.Mesh(new T.PlaneGeometry(2.05,.51),sign);
    const [x,z]=at(0,-.04);
    plate.position.set(x,ground(0)+1.52,z);plate.rotation.y=Math.atan2(rz,-rx);
    boards.add(plate);
  }
  const mesh=new T.Mesh(concrete.geometry(),new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.96}));
  mesh.name='Bridge approach concrete barriers';mesh.receiveShadow=true;mesh.castShadow=true;
  boards.name='Bridge closure signs';scene.add(mesh,boards);
}
