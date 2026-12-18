import * as T from 'three';
import { Builder, rgb } from '../marina-landmarks/geometry.js';
import { vehicleFamily } from '../family-models.js';
import { DECK, deckProfile } from './course.mjs';

const graphite = rgb('#465562'), edge = rgb('#f9ab33'), dark = rgb('#26333c'),
  tread = rgb('#808d94'), white = rgb('#ffe7b6'), red = rgb('#ea4835');

function deckMesh(truck) {
  const b = new Builder(), half = DECK.width / 2;
  const point = (along, across, dy = 0) => [across, deckProfile(along, truck.groundGrade).height + dy, -along];
  function strip(a, c, left, right, dy, color) {
    b.quadFacing(point(a,left,dy),point(a,right,dy),point(c,right,dy),point(c,left,dy),color,[0,1,0]);
  }
  for (let i = 0; i < 40; i++) {
    const a = i * DECK.length / 40, c = (i+1) * DECK.length / 40;
    strip(a,c,-half,half,0,graphite);
    for (const side of [-1,1]) {
      const x = side * half;
      b.quadFacing(point(a,x),point(c,x),point(c,x,-.14),point(a,x,-.14),dark,[side,0,0]);
      strip(a,c,x-side*.13,x,.012,i%4<2 ? edge : dark);
      strip(a,a+.025,side*.48,side*1.30,.018,tread);
    }
  }
  for (const along of [1.75,4.8,7.85]) {
    for(const side of [-1,1]) {
      b.quadFacing(point(along-.4,side*.62,.024),point(along-.12,side*.62,.024),
        point(along+.40,0,.024),point(along+.12,0,.024),white,[0,1,0]);
    }
  }
  for(const side of [-1,1]) {
    const x = side * 1.22;
    for(const [a,c] of [[2.9,4.6],[4.6,6.4]]) {
      b.rod([x,.44,-a],point(c,x,-.16),.07,dark);
      b.rod([x,.44,-c],point(a,x,-.16),.065,tread);
    }
    b.beam(x,.48,-2.7,x,.48,-6.4,.15,.15,dark);
    b.beam(x,point(4.5,0,-.21)[1],-4.5,x,point(DECK.length,0,-.21)[1],-DECK.length,.12,.13,dark);
    // The rear bogie belongs to the bed, behind the towing cab.
    b.rod([side*1.06,.45,-3.55],[side*1.43,.45,-3.55],.43,rgb('#24292d'),16);
    for (const [outer,inner,x,col] of [[.43,.21,side*1.434,rgb('#292d30')],[.21,0,side*1.446,tread]]) {
      const rim = (r,theta) => [x,.45+r*Math.cos(theta),-3.55+r*Math.sin(theta)];
      for(let k=0;k<16;k++) {
        const a=k*Math.PI/8, c=(k+1)*Math.PI/8;
        b.quadFacing(rim(outer,a),rim(outer,c),rim(inner,c),rim(inner,a),col,[side,0,0]);
      }
    }
    for(const a of [1.8,4.2,6.6,8.9]) {
      b.box(side*(half+.014),point(a,0,-.105)[1],-a,.17,.045,.058,0,a<2?red:edge);
    }
  }
  const material = new T.MeshStandardMaterial({vertexColors:true,roughness:.66,metalness:.36});
  const mesh = new T.Mesh(b.geometry(),material);
  mesh.name = 'steel deck with wheel tracks and approach chevrons';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export async function createRampTrucks(scene, trucks) {
  const model = await vehicleFamily('short-pickup');
  const roots = trucks.map((truck,index) => {
    const group = new T.Group();
    group.name = truck.name;
    // The prepared parking surface is drawn 16 cm above the sampled terrain.
    group.position.set(truck.x,truck.y+.162,truck.z);
    group.rotation.y = -truck.heading;
    group.add(deckMesh(truck));
    const cab = model.clone(true);
    cab.position.set(0,truck.groundGrade * 7.7,-7.7);
    cab.scale.multiplyScalar(1.12);
    cab.traverse(part => {
      if(!part.isMesh)return;
      if(part.material.name==='paint'){
        part.material=part.material.clone();
        part.material.color.set(index ? '#386d78' : '#d88830');
      }
      part.castShadow = true;
      part.receiveShadow = true;
    });
    group.add(cab);
    scene.add(group);
    return group;
  });
  return viewer => {
    for (const root of roots) root.visible = Math.abs(root.position.x-viewer.x)<240 && Math.abs(root.position.z-viewer.z)<240;
  };
}
