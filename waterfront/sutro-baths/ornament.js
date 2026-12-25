import * as T from 'three';
import { painted } from './craft.js';

const green=0x637a5c, ivory=0xd9cba8, bronze=0xa9793c;
export function decorate(root,k) {
  const {box,rod,beam,globe}=k;
  // A clock over the north end, between the iron ribs of the gable.
  const clock=painted(512,512,c=>{
    c.translate(256,256);
    c.fillStyle='#f1e4bb';c.beginPath();c.arc(0,0,256,0,Math.PI*2);c.fill();
    c.fillStyle='#273a35';c.textAlign='center';c.textBaseline='middle';c.font='bold 37px Georgia, serif';
    for(let i=0;i<60;i++) {
      c.fillRect(-2,-242,4,i%5?10:19);
      if(i%5===0)c.fillText(String(i/5||12),0,-194);
      c.rotate(Math.PI/30);
    }
    for (const a of [-1,.96]) {
      c.save();c.rotate(a);
      c.fillRect(-6,-(a<0?127:161),12,a<0?162:196);c.restore();
    }
    c.beginPath();c.arc(0,0,13,0,Math.PI*2);c.fill();
  });
  const face=new T.Mesh(new T.CircleGeometry(1.46,48),new T.MeshStandardMaterial({map:clock,emissiveMap:clock,emissive:0xffffff,emissiveIntensity:.4,roughness:.5}));
  face.position.set(-.5,12.6,-54.28);root.add(face);
  const frame=new T.Mesh(new T.TorusGeometry(1.53,.12,8,48),new T.MeshStandardMaterial({color:bronze}));
  frame.position.copy(face.position); root.add(frame);
  const ringGeometry=new T.TorusGeometry(.43,.09,8,24);
  const ringPaint=new T.MeshStandardMaterial({color:0xbc4626});
  for(const s of [-1,1]) {
    const x=-.5+s*7.43;
    rod(green,x,7.03,-54.64,.26,14.06);
    for (const h of [1,7.64,10.8]) rod(bronze,x,h,-54.64,.36,.24);
    beam(green,[x,10.8,-54.63],[-.5+s*1.74,12.88,-54.63],.17);
    for(const z of [-39,-19,1,21,41]) {
      const ring=new T.Mesh(ringGeometry,ringPaint);
      ring.rotation.y=Math.PI/2;
      ring.position.set(s<0?-36.65:10.1,1.19,z);
      if(s>0) {
        ring.position.y=.75;
        // Rings hang on tank rails, clear of the transverse promenades.
        ring.position.z=Math.round((z+45)/16)*16-45;
      }
      root.add(ring);
    }
  }
  // Timber valance, slender clerestory columns and the covered balcony.
  box(green,22,12.3,0,.32,.4,110);
  box(bronze,21.82,12.42,0,.09,.09,110);
  for(let z=-55;z<=55;z+=10) {
    beam(green,[22,12.38,z],[22,14,z],.16);
    beam(green,[22,12.38,z],[25.7,14,z],.15);
  }
  for(let z=-50;z<=50;z+=10) {
    box(0x573825,23.66,3.21,z,2.81,.14,.15);
    box(0x573825,23.66,7.31,z,2.81,.14,.15);
    for(const y of [0,4.1]) {
      box(bronze,24.55,y+1.28,z,1.19,.08,.09);
      globe(null,23.98,y+1.53,z,.157,.25);
    }
  }
  // Tall arched fanlight above the doorway. Brass lintel, radial bars and
  // globe lamps bracket the return to Point Lobos.
  for (const z of [54.76,55.24]) {
    for(let i=0;i<16;i++) {
      const arc=t=>[20+Math.cos(t*Math.PI/16)*2.86,8+Math.sin(t*Math.PI/16)*2.86,z];
      beam(ivory,arc(i),arc(i+1),.16);
      if(i%2===0)beam(bronze,[20,8,z],arc(i),.08);
    }
    box(ivory,20,8,z,5.9,.18,.2);
    for (const x of [17.1,22.9]) {
      rod(ivory,x,4,z,.155,8);
      globe(null,x,4.78,z,.31);
    }
  }
}
