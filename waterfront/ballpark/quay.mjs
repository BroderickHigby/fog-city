// Where the measured vertical quay replaces the interpolated ten-metre ground lattice.
// The Portwalk mesh and its separate flat wheel colliders carry all movement above this cut.
import * as T from 'three';
import { COVE_EDGE, SOUTH_SHORE } from './plan.mjs';

const left=COVE_EDGE[0][0], right=COVE_EDGE.at(-1)[0];
const zMin=Math.min(...COVE_EDGE.map(p=>p[1]))-7, zMax=Math.max(...COVE_EDGE.map(p=>p[1]))+44;
const point=new T.Vector3();
function shoreAt(line,x){
  for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i];
    if(x>=Math.min(a[0],b[0])&&x<=Math.max(a[0],b[0])&&a[0]!==b[0])return a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0]);
  }
  return null;
}
export function underBallparkQuay(x,z) {
  if(x<left||x>right||z<zMin||z>zMax)return false;
  const north=shoreAt(COVE_EDGE,x),south=shoreAt(SOUTH_SHORE,x);
  return north!==null && z>=north-5.5 && z<=north+40 && (south===null||z<south-12);
}

export function trimBallparkQuay(root) {
  let count=0;
  root.updateMatrixWorld(true);
  root.traverse(mesh=>{
    if(!mesh.isMesh||mesh.material?.name!=='fc:ground'||mesh.userData.ballparkQuayChecked)return;
    mesh.userData.ballparkQuayChecked=true;
    const g=mesh.geometry,positions=g.getAttribute('position');
    g.computeBoundingBox();
    const bounds=g.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
    if(bounds.max.x<left||bounds.min.x>right||bounds.max.z<zMin||bounds.min.z>zMax)return;
    let edited=null;const inverse=mesh.matrixWorld.clone().invert();
    for(let i=0;i<positions.count;i++){
      point.fromBufferAttribute(positions,i).applyMatrix4(mesh.matrixWorld);
      if(point.y<=-2.1||!underBallparkQuay(point.x,point.z))continue;
      if(!edited){
        edited=new T.Float32BufferAttribute(new Float32Array(positions.count*3),3);
        for(let k=0;k<positions.count;k++)edited.setXYZ(k,positions.getX(k),positions.getY(k),positions.getZ(k));
      }
      point.y=-2.1;
      point.applyMatrix4(inverse);
      edited.setXYZ(i,point.x,point.y,point.z);count++;
    }
    if(edited){g.setAttribute('position',edited);g.computeBoundingBox();g.computeBoundingSphere();}
  });
  return count;
}
