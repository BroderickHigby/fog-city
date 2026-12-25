import * as THREE from 'three';
import { cafe, coffeeRoom, roomCoordinates } from './site.mjs';

// Keep the original surface everywhere outside the four walls. The native
// ten-metre terrain triangles cross the room diagonally. Lowering their corner
// vertices would also lower Folsom's sidewalk and the adjoining tree pits.
export function openCoffeeFloor(geometry, matrixWorld) {
  openFloor(geometry, matrixWorld, roomCoordinates, [
    p => p.u - cafe.from, p => cafe.to - p.u,
    p => p.d - coffeeRoom.back, p => coffeeRoom.front - p.d,
  ]);
}

/** Take the ground out of a convex outline: `coordinates(x, z)` gives {u, d}, each of `boundaries` is above 0 inside. */
export function openFloor(geometry, matrixWorld, coordinates, boundaries) {
  const position = geometry.getAttribute('position');
  const world = new THREE.Vector3();
  const vertices = Array.from({length:position.count}, (_,index) => {
    world.fromBufferAttribute(position,index).applyMatrix4(matrixWorld);
    return {...coordinates(world.x,world.z),index};
  });
  const cuts = [], indices = [];
  function crossing(a,b,t) {
    const v = {u:a.u+(b.u-a.u)*t, d:a.d+(b.d-a.d)*t, index:position.count+cuts.length};
    cuts.push({a:a.index,b:b.index,t});
    return v;
  }
  function split(polygon, distance) {
    const inside = [], outside = [];
    let prev = polygon.at(-1), a = distance(prev);
    for(const current of polygon) {
      const b = distance(current);
      if(a*b<0) {
        const cut = crossing(prev,current,a/(a-b));
        inside.push(cut);outside.push(cut);
      }
      if(b>=0)inside.push(current);
      if(b<=0)outside.push(current);
      prev=current;a=b;
    }
    return {inside,outside};
  }
  function append(polygon) {
    for(let i=1;i+1<polygon.length;i++) {
      const a=polygon[0],b=polygon[i],c=polygon[i+1];
      if(Math.abs((b.u-a.u)*(c.d-a.d)-(b.d-a.d)*(c.u-a.u))>1e-9)
        indices.push(a.index,b.index,c.index);
    }
  }

  const original=geometry.getIndex();
  const count=original?.count ?? position.count;
  for(let i=0;i<count;i+=3) {
    let triangle=[0,1,2].map(j=>vertices[original ? original.getX(i+j) : i+j]);
    if(boundaries.some(bound=>triangle.every(p=>bound(p)<=0))) {
      indices.push(...triangle.map(p=>p.index));
      continue;
    }
    for(const bound of boundaries) {
      if(!triangle.length)break;
      const {inside,outside}=split(triangle,bound);
      append(outside);triangle=inside;
    }
  }
  if(indices.length===count && !cuts.length)return;
  // Interpolate vertex colour, UV and normals from the same two original
  // endpoints. Float copies preserve both quantised GLB data and conformed Y.
  for(const [name,attribute] of Object.entries(geometry.attributes)) {
    const size=attribute.itemSize, out=new Float32Array((attribute.count+cuts.length)*size);
    for(let i=0;i<attribute.count;i++)
      for(let j=0;j<size;j++)out[i*size+j]=attribute.getComponent(i,j);
    for(let i=0;i<cuts.length;i++) {
      const {a,b,t}=cuts[i];
      for(let j=0;j<size;j++)out[(attribute.count+i)*size+j]=THREE.MathUtils.lerp(out[a*size+j],out[b*size+j],t);
    }
    geometry.setAttribute(name,new THREE.BufferAttribute(out,size));
  }
  geometry.setIndex(indices);
  geometry.setDrawRange(0,indices.length);
  geometry.computeBoundingBox();geometry.computeBoundingSphere();
}
