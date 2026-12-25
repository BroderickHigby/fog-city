// Small, original variations in the Rocketbox face mesh. Work in bind space
// so the skin weights, expressions and head turns still carry every feature.
import {FrontSide, Vector3} from 'three';
import {characterFor} from '../../src/render/crowd-humans.ts';
import {crowdMemory} from '../../src/render/crowd-avatar-compact.ts';
import {dropGeometry} from '../../src/render/drop-geometry.ts';
import {RIDER_FILES} from '../occupants/roster.mjs';

// Cheek width, cheek lift, jaw width, chin length, brow depth, nose projection,
// smile, in mm. Alternate between two profiles for each member of the cast.
const profiles = [
  [ 3, 2, -3,  1,  2,  2,  2],
  [-2, 1,  5,  4,  3, -2,  0],
  [ 2, 0,  2, -3, -1, -3,  4],
  [-1, 3, -2,  5,  2,  3,  1],
];

function portraitIndex(id) {
  const slot = characterFor(id, RIDER_FILES.length);
  const pass = Math.floor((id >>> 0) / RIDER_FILES.length);
  return (slot + 2 * (pass % 2)) % profiles.length;
}

// Smooth ellipsoidal falloff. Apply the inverse transpose of the local
// deformation to the authored normals, preserving smoothing across UV seams.
function brush(p, n, center, radius, move, gradient) {
  gradient.subVectors(p, center).divide(radius);
  const w = 1 - gradient.lengthSq();
  if (w <= 0) return;
  gradient.divide(radius).multiplyScalar(-4 * w);
  n.addScaledVector(gradient, -n.dot(move) / (1 + gradient.dot(move)));
  p.addScaledVector(move, w * w);
}

export function sculptFace(source, index, sourcePrimitives) {
  const [width,lift,jaw,chin,brow,nose,smile] = profiles[index];
  const {position,uv2} = source.attributes;
  // The face is the second roughness texel, whether or not the rig has
  // separate hair. Anchor to each mesh's nose to account for its height.
  const faceU = 1.5 / sourcePrimitives;
  const face = [];
  let tip = -1;
  for (let i=0; i<position.count; i++) {
    if (uv2.getX(i)!==faceU || position.getY(i)<1.45) continue;
    face.push(i);
    if (Math.abs(position.getX(i))<.01 && (tip<0 || position.getZ(i)<position.getZ(tip))) tip=i;
  }
  if (tip<0) return null;
  const out=source.clone(), pos=out.attributes.position, normal=out.attributes.normal;
  const origin=new Vector3(0,position.getY(tip),position.getZ(tip));
  const p=new Vector3(), n=new Vector3(), gradient=new Vector3();
  const tools=[];
  const push=(x,y,z,rx,ry,rz,dx,dy,dz)=>tools.push([new Vector3(x,y,z),new Vector3(rx,ry,rz),new Vector3(dx,dy,dz)]);
  for(const side of [-1,1]){
    push(side*47,  5, 30, 33,25,40, side*width,lift,-2);
    push(side*46,-46, 52, 42,48,55, side*jaw,0,0);
    push(side*30, 44, 24, 33,19,39, 0,1,-brow);
    push(side*23,-27, 22, 21,23,27, side*smile*.45,smile,0);
  }
  push(0,-62,25,54,36,58,0,-chin,-1);
  push(0,  6, 0,22,28,25,0,0,-nose);
  for(const i of face){
    p.fromBufferAttribute(pos,i).sub(origin).multiplyScalar(1000);
    if(p.z>115 || p.y>70 || p.y< -100)continue;
    n.fromBufferAttribute(normal,i);
    for(const [center,radius,move] of tools)brush(p,n,center,radius,move,gradient);
    p.multiplyScalar(.001).add(origin); n.normalize();
    pos.setXYZ(i,p.x,p.y,p.z);
    normal.setXYZ(i,n.x,n.y,n.z);
  }
  out.computeBoundingBox();out.computeBoundingSphere();
  return out;
}

export function createPortraits() {
  const seen=new WeakSet(), shapes=new Map();
  return {
    fit(root,id) {
      if(seen.has(root))return;
      seen.add(root);
      const index=portraitIndex(id);
      root.traverse(mesh=>{
        if(!mesh.userData.crowdCompact||!mesh.geometry?.attributes.uv2)return;
        // Back faces of overlapping cutout hair cards draw dark stripes
        // across the forehead. Match the full-size avatar's front faces.
        if(mesh.material.side!==FrontSide){
          mesh.material.side=FrontSide;
          mesh.material.needsUpdate=true;
        }
        // A face is a copy of the whole body. A phone keeps one for each character.
        if(crowdMemory().plain)return;
        const source=mesh.geometry;
        if(!shapes.has(source)){
          shapes.set(source,[]);
          // The faces go with the body they were made from.
          source.addEventListener('dispose',()=>{
            for(const shape of shapes.get(source)??[])if(shape)dropGeometry(shape);
            shapes.delete(source);
          });
        }
        const set=shapes.get(source);
        if(!(index in set))set[index]=sculptFace(source,index,mesh.userData.sourcePrimitives);
        if(set[index])mesh.geometry=set[index];
      });
    },
    dispose() {
      for(const set of shapes.values())for(const shape of set)shape?.dispose();
      shapes.clear();
    },
  };
}
