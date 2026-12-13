import * as T from 'three';
import { workshop, sign } from './craft.js';
import { windowRows, entryDoors } from './cliff-windows.js';
import { CLIFF, PORCH, X, Y, Z } from './site.mjs';

const trim=0xfff2d7, wood=0xe0cba8, shadow=0x886b4c, slate=0x2e4051,
  ridge=0x537072, bronze=0xb47b32, iron=0x243d40, stone=0x786f62;
const turns=[-1,1], quarter=Math.PI/2;

// 1896 second Cliff House. Storeys are measured from the street veranda.
// Three lower floors open towards Seal Rocks, under the wraparound balcony.
export function buildCliffHouse(root,boards) {
  const house=new T.Group();
  house.name='Cliff House · 1896';
  house.position.set(CLIFF.x-X,CLIFF.y-Y,CLIFF.z-Z);
  house.rotation.y=CLIFF.yaw;
  root.add(house);
  const kit=workshop(house), panes=windowRows(house);
  const {box,beam,rod,globe,taper}=kit;
  const w=CLIFF.halfWidth, l=CLIFF.halfLength;
  function course(x,z,a,b,y,h,c) {
    box(c,x,y,z,a*2,h,b*2);
  }
  function floor(x,z,a,b,y,h,n,m) {
    course(x,z,a,b,y+h/2,h,wood);
    for (const s of turns) {
      panes.row(x+s*(a+.018),y,z,s*quarter,2*b,h,m);
      panes.row(x,y,z+s*(b+.018),s===1?0:Math.PI,2*a,h,n);
    }
    course(x,z,a+.12,b+.12,y+h-.21,.24,shadow);
    course(x,z,a+.22,b+.22,y+h-.08,.16,trim);
    course(x,z,a+.09,b+.09,y+.14,.12,trim);
  }
  function finial(x,y,z,size) {
    rod(bronze,x,y+size*.5,z,.047,size);
    globe(bronze,x,y+.16,z,.16);
    globe(bronze,x,y+size*.86,z,.092);
  }
  function spire(x,z,base,width,height) {
    taper(wood,x,base+.3,z,width*.97,.6,width*.97,8,1);
    taper(trim,x,base+.58,z,width+.12,.16,width+.12,8,1);
    taper(slate,x,base+height*.5+.59,z,width+.35,height,width+.35,8,.027);
    const r=(width+.35)*.5/Math.cos(Math.PI/8);
    for(let i=0;i<8;i++){
      const a=Math.PI*(i+.5)/4;
      beam(ridge,[x+r*Math.sin(a),base+.61,z+r*Math.cos(a)],[x,base+height+.6,z],.074);
    }
    finial(x,base+height+.59,z,1.72);
  }
  function turret(x,z) {
    const width=5.1;
    taper(wood,x,5.5,z,width,11,width,8,1);
    for (let i=0;i<8;i++){
      const a=i*Math.PI/4;
      const dx=Math.sin(a)*(width/2+.015),dz=Math.cos(a)*(width/2+.015);
      for (let j=0;j<3;j++) panes.row(x+dx,j*3.6,z+dz,a,width*Math.tan(Math.PI/8),3.58,1);
    }
    for(const y of [.3,3.54,7.12,10.75]){
      taper(shadow,x,y-.1,z,5.36,.25,5.36,8,1);
      taper(trim,x,y,z,5.55,.19,5.55,8,1);
    }
    spire(x,z,10.95,5.7,6.9);
  }
  // Turn a gable out from any of the four pitched faces.
  function gable(side,x,y,z,a,h,depth) {
    const along=side===0, u=along?1:0, v=1-u;
    const width=along?a:depth, length=along?depth:a;
    box(wood,x,y+h*.39,z,width,h*.78,length);
    const face=side===0?Math.sign(z):Math.sign(x);
    const fx=x+v*face*(depth/2+.03), fz=z+u*face*(depth/2+.03);
    panes.row(fx,y,fz,along?(face>0?0:Math.PI):face*quarter,a,h*.79,a>4?3:1);
    for(const s of turns) {
      const peak=[fx,y+h*1.32,fz];
      const edge=[fx+s*u*a*.64,y+h*.68,fz+s*v*a*.64];
      // The first beam spans the depth of the dormer. The outer two
      // courses make the white verge board and a fine copper drip edge.
      const ox=v*face*depth*.5, oz=u*face*depth*.5;
      beam(slate,[edge[0]-ox,edge[1],edge[2]-oz],[x,peak[1],z],
        along?.23:depth+.3,along?depth+.3:.23);
      beam(trim,edge,peak,.21);
      beam(ridge,[edge[0],edge[1]+.14,edge[2]],[fx,peak[1]+.14,fz],.09);
    }
    // Stepped timber tympanum, recessed behind the verge.
    for(let j=0;j<8;j++) {
      const span=a*(1-j/8);
      box(j%2?wood:trim,x,y+h*(.8+j*.061),z,along?span:depth,.065*h,along?depth:span);
    }
    finial(fx,y+h*1.32,fz,a*.32);
  }

  course(0,0,w,l,-15.72,11.4,stone);
  for(let i=-3;i<0;i++) floor(0,0,w-.08,l-.08,3.4*i,3.4,17,25);
  for(const s of turns) for(let i=-12;i<=12;i++)
    box(wood,s*(w+.02),-5.12,i*1.99,.28,10,.18);
  course(0,0,w+.16,l+.16,-.26,.32,shadow);
  course(0,0,w+.06,l+.25,-.11,.22,trim);
  // Share the bathhouse plank texture at the same physical scale.
  const deck=new T.PlaneGeometry(w*2,l*2).rotateX(-Math.PI/2);
  const {position,uv}=deck.attributes;
  for(let i=0;i<position.count;i++) uv.setXY(i,position.getX(i)/4,position.getZ(i)/4);
  const surface=new T.Mesh(deck,new T.MeshStandardMaterial({map:boards,roughness:.72}));
  surface.position.y=.008;
  surface.receiveShadow=true;
  house.add(surface);
  // The street meets a stone foundation, while the galleries below the
  // veranda look out to sea. Hide only the inland ends in the masonry.
  for(let i=0;i<25;i++) {
    const tint=[0x958773,0x8f836f,0xa19785,0x9e968a][i%4];
    const y=-.47-i*.44;
    box(tint,w+.19,y,0,.25,.424,l*2+.38);
    for(const side of turns) {
      const span=.36+((w-.08)*2/17)*(i<7?4:i<15?7:10);
      box(tint,w+.29-span/2,y,side*(l+.2),span,.425,.27);
    }
  }
  for(let i=0;i<PORCH.count;i++) {
    const x=w+(i+.5)*PORCH.tread,y=-(i+1)*PORCH.rise;
    box(stone,x,y-.97,0,PORCH.tread,1.94,PORCH.half*2);
    box(wood,x,y-.037,0,PORCH.tread+.018,.074,PORCH.half*2);
    if(i%3===0) for(const s of turns) rod(iron,x,y+.46,s*PORCH.half,.06,.95);
  }
  for(const s of turns) beam(iron,[w,1,s*PORCH.half],
    [w+PORCH.count*PORCH.tread,1-PORCH.count*PORCH.rise,s*PORCH.half],.11);
  // The original promenade had a continuous guard with paired piers.
  for(const s of turns) {
    for(const h of [.16,.91,1.07]){
      if(s===-1) box(trim,-w,h,0,.105,.09,l*2);
      else for(const edge of turns) box(trim,w,h,edge*(l+PORCH.half)*.5,.105,.09,l-PORCH.half);
      box(trim,0,h,s*l,w*2,.09,.105);
    }
    for(let i=-100;i<=100;i++) {
      if(s===1 && Math.abs(i*l/100)<PORCH.half) continue;
      const thick=i%10===0;
      box(thick?wood:trim,s*w,.56,i*l/100,thick?.21:.052,thick?1.22:.9,thick?.21:.052);
      if(thick) globe(trim,s*w,1.27,i*l/100,.117);
    }
    for(let i=-65;i<=65;i++) box(trim,i*w/66,.56,s*l,.06,1.07,.06);
  }
  for(let i=0;i<2;i++) floor(0,0,12,21,i*4,4,11,21);
  for(const s of turns) for(let j=-9;j<=9;j++) {
    box(trim,s*12.12,4,j*2+.97,.28,7.93,.17);
    box(shadow,s*12.24,7.71,j*2+.97,.42,.54,.22);
  }
  course(0,0,12.58,21.58,8,.27,trim);
  taper(slate,0,11.48,0,25.4,6.8,43.4,4,.54);
  course(0,0,6.99,11.94,14.93,.24,ridge);
  for(const s of turns){
    for(const t of turns) turret(s*10.99,t*19.58);
    for(const z of [-15,-11,-7,7,11,15]) gable(1,s*11.2,8,z,2.14,3.36,2.52);
    for(const x of [-6.6,6.6]) gable(0,x,8,s*19.9,2.25,3.4,3.2);
    gable(0,0,8,s*19.55,6.3,4.72,4);
    gable(1,s*11.35,8,0,7.2,4.98,4.2);
    // Projecting entrance bay and carriage canopy.
    floor(s*12.1,0,1.76,3.62,3.85,4.15,2,4);
    box(iron,s*13,1.91,0,2.02,3.8,7.3);
    box(ridge,s*14.26,3.44,0,4.5,.27,9.02);
    box(iron,s*16.46,3.61,0,.26,1.16,8.62);
    sign(house,'C L I F F   H O U S E',s*16.61,3.61,0,8.38,1,s*quarter);
    for(const z of [-4,4]){
      rod(iron,s*16.5,1.74,z,.13,3.48);
      beam(iron,[s*16.5,2.27,z],[s*16.5,3.4,z-Math.sign(z)*1.12],.14);
      globe(null,s*15.8,2.84,z*.79,.22);
    }
  }
  // Square central observatory with a high, clipped pyramid and four pinnacles.
  floor(0,0,4.98,5.35,12.25,4.13,5,5);
  floor(0,0,4.86,5.2,16.38,4.11,5,5);
  course(0,0,5.41,5.69,20.52,.25,trim);
  taper(slate,0,24.19,0,10.9,7.21,11.49,4,.24);
  course(0,0,1.42,1.5,27.86,.21,ridge);
  for(const s of turns) for(const t of turns) {
    const x=s*4.86,z=t*5.15;
    taper(wood,x,17.19,z,1.24,7.12,1.24,8,1);
    spire(x,z,20.28,1.74,3.54);
    beam(ridge,[s*5.49,20.6,t*5.77],[s*1.33,27.82,t*1.4],.15);
  }
  rod(bronze,0,30.19,0,.09,4.56);
  globe(bronze,0,32.51,0,.17);
  for(const s of turns){
    for(const z of [-24.95,-15,-7.5,7.5,15,24.95]){
      const u=s*(w-.02);
      rod(iron,u,1.69,z,.061,3.38);
      rod(bronze,u,3.24,z,.129,.19);
      globe(null,u,3.52,z,.223,.255);
      globe(iron,u,3.8,z,.11,.06);
    }
  }
  entryDoors(house,kit);
  panes.finish();
  kit.finish();
  // Swallowtail pennant streamed east by the prevailing ocean breeze.
  const cloth=new T.PlaneGeometry(3.9,1.65,18,2);
  const flag=new T.Mesh(cloth,new T.MeshStandardMaterial({side:T.DoubleSide,color:0xbb3e23,roughness:.95}));
  flag.position.set(1.95,31.48,0);
  flag.frustumCulled=false;
  house.add(flag);
  return t=>{
    const {position:p,uv}=cloth.attributes;
    for(let i=0;i<p.count;i++) {
      const u=uv.getX(i),v=uv.getY(i),wave=u*8-t*4.3;
      p.setXYZ(i,3.9*u-1.95-u*(v===.5?.96:0),1.65*(v-.5)+u*(.14*Math.sin(wave)-.22),
        u*.43*Math.cos(wave+v*.45));
    }
    p.needsUpdate=true;
    cloth.computeVertexNormals();
  };
}
