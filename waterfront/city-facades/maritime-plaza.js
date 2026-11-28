import * as THREE from 'three';
import { glazeMaritime } from './maritime-glazing.js';

// Survey footprint 201006.0000747 at 300 Clay. Dead.rabbit's south elevation
// and SOM's N37 oblique show two bays on the ends, four on the long walls,
// four braced tiers and a separate louvered crown. SOM specifies an 18 in
// gap to the curtain wall. The grade, roof and corner coordinates are from SF.
export const maritimeTile = 't-1_-1';
const corners = [[-501.08,25.77],[-462.93,19.12],[-474.86,-53.05],[-512.95,-47.23]];
const sill = 12.2, roof = 124.59, topBrace = 117.4;
const glass = 0x354450, steel = 0x393733;

function elevation(start, end, bays) {
  const [dx,dz]=[end[0]-start[0],end[1]-start[1]];
  const width=Math.hypot(dx,dz);
  const toWorld=new THREE.Matrix4().makeRotationY(-Math.atan2(dz,dx));
  toWorld.setPosition(start[0],0,start[1]);
  const members=[];
  const instance=new THREE.Object3D();
  function member(x,y,depth,length,height,thick,color,angle=0,curtainWidth=0) {
    instance.position.set(x,y,depth);
    instance.rotation.z=angle;
    instance.scale.set(length,height,thick);
    instance.updateMatrix();
    members.push({matrix:instance.matrix.clone().premultiply(toWorld),color,curtainWidth});
  }
  member(width/2,(sill+topBrace)/2,.30,width,topBrace-sill,.14,glass,0,width);
  member(width/2,(topBrace+roof)/2,.22,width,roof-topBrace,.14,steel);
  for(let i=0;i<=2*bays;i++) {
    const x=THREE.MathUtils.lerp(.36,width-.36,i/(2*bays));
    member(x,(sill+roof)/2,.96,i%2===0?.78:.47,roof-sill,.48,steel);
  }
  const bay=(width-.72)/bays,rise=(topBrace-sill)/4;
  for(let band=0;band<=4;band++) {
    const y=sill+band*rise;
    member(width/2,y,.96,width,.83,.48,steel);
    if(band===4)break;
    for(let i=0;i<bays;i++) {
      const center=.36+(i+.5)*bay;
      for(const sign of [-1,1])
        member(center,y+rise/2,.94,Math.hypot(bay,rise),.92,.43,steel,sign*Math.atan2(rise,bay));
    }
  }
  for(let y=topBrace+.55;y<roof-.55;y+=.52)member(width/2,y,.40,width,.16,.19,steel);
  member(width/2,roof-.32,.96,width,.64,.48,steel);
  return members;
}

export function maritimeTower() {
  const parts=corners.flatMap((p,i)=>elevation(p,corners[(i+1)%4],i%2===0?2:4));
  const material=new THREE.MeshStandardMaterial({roughness:.74,metalness:.12});
  glazeMaritime(material);
  const geometry=new THREE.BoxGeometry();
  geometry.setAttribute('curtainWidth',new THREE.InstancedBufferAttribute(Float32Array.from(parts,part=>part.curtainWidth),1));
  const mesh=new THREE.InstancedMesh(geometry,material,parts.length);
  const color=new THREE.Color();
  parts.forEach(({matrix,color:tint},i)=>{
    mesh.setMatrixAt(i,matrix);
    mesh.setColorAt(i,color.setHex(tint));
  });
  mesh.name='One Maritime Plaza · exterior frame';
  mesh.computeBoundingSphere();
  return mesh;
}
