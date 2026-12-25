// Same geometry for every mullion, baluster and lamp. World-space coordinates
// stay out of the instance buffers to retain fine detail this far west.
import * as T from 'three';
import { aged, frosted } from './weathering.js';

const up = new T.Vector3(0, 1, 0);
// `old` gives paint and metal the dirt, salt runs and rust of a hall by the sea.
export function workshop(root, old = false) {
  const paint = new T.MeshStandardMaterial({ roughness: .73 });
  const metal = new T.MeshStandardMaterial({ roughness: .39, metalness: .45 });
  const bulb = new T.MeshBasicMaterial({ color: 0xffedcb, toneMapped: false });
  frosted(bulb);
  if (old) { aged(paint); aged(metal); }
  const boxGeo = new T.BoxGeometry(), postGeo = new T.CylinderGeometry(1, 1, 1, 10);
  const globeGeo = new T.SphereGeometry(1, 12, 9), lampGeo = new T.SphereGeometry(1, 28, 18), smallLampGeo = new T.SphereGeometry(1, 24, 10);
  const batches = new Map();
  const dummy = new T.Object3D();
  function part(geo, mat, color, x,y,z, w,h,d, axis) {
    if (!batches.has(mat)) batches.set(mat, new Map());
    const set = batches.get(mat);
    if (!set.has(geo)) set.set(geo, []);
    dummy.position.set(x,y,z);
    dummy.scale.set(w,h,d);
    if (axis) dummy.quaternion.setFromUnitVectors(up,axis);
    else dummy.quaternion.identity();
    dummy.updateMatrix();
    set.get(geo).push([dummy.matrix.clone(),color]);
  }
  const box = (color,x,y,z,w,h,d) => part(boxGeo,paint,color,x,y,z,w,h,d);
  const rod = (color,x,y,z,r,h) => part(postGeo,metal,color,x,y,z,r,h,r);
  const globe = (color,x,y,z,r,h=r) => part(color ? globeGeo : r>.28 ? lampGeo : smallLampGeo,color ? metal : bulb,color ?? 0xffffff,x,y,z,r,h,r);
  // Small square iron: rivets and bars too thin to be worth a shadow.
  const stud = (color,x,y,z,w,h,d) => part(boxGeo,metal,color,x,y,z,w,h,d);
  // Round bar from a to b, for handrails, ropes and tie rods.
  function pipe(color,a,b,r) {
    const v = new T.Vector3().fromArray(b).sub(new T.Vector3().fromArray(a));
    const len = v.length();
    part(postGeo,metal,color,(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2,r,len,r,v.normalize());
  }
  function beam(color,a,b,width,depth=width) {
    const v = new T.Vector3().fromArray(b).sub(new T.Vector3().fromArray(a));
    const len = v.length();
    part(boxGeo,paint,color,(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2,width,len,depth,v.normalize());
  }
  const profiles = new Map();
  // Regular polygon measured across the flats, e.g. a hip roof or octagon.
  function taper(color,x,y,z,w,h,d,sides,ratio) {
    const key = sides + '/' + ratio;
    if (!profiles.has(key)) {
      const angle=Math.PI/sides, radius=.5/Math.cos(angle);
      profiles.set(key,new T.CylinderGeometry(radius*ratio,radius,1,sides,1,false,angle));
    }
    part(profiles.get(key),paint,color,x,y,z,w,h,d);
  }
  function finish() {
    for (const [mat, geometries] of batches) for (const [geo, parts] of geometries) {
      const mesh = new T.InstancedMesh(geo,mat,parts.length);
      parts.forEach(([m,c],i) => { mesh.setMatrixAt(i,m); mesh.setColorAt(i,new T.Color(c)); });
      mesh.receiveShadow = mat !== bulb;
      mesh.castShadow = mat === paint;
      root.add(mesh);
    }
    batches.clear();
  }
  return {box,rod,globe,beam,taper,stud,pipe,finish};
}

export function painted(width,height,draw) {
  const canvas = document.createElement('canvas');
  canvas.width=width; canvas.height=height;
  draw(canvas.getContext('2d'),width,height);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  texture.anisotropy=4;
  return texture;
}
