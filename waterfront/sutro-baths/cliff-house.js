import * as T from 'three';
import { stream } from '../park-life/rig.mjs';
import { slateRoofs } from './cliff-roofs.js';
import { workshop, sign } from './craft.js';
import { windowRows, entryDoors } from './cliff-windows.js';
import { CLIFF, PORCH, X, Y, Z } from './site.mjs';

const trim=0xfff2d7, wood=0xe0cba8, shadow=0x886b4c, slate=0x2e4051,
  ridge=0x537072, bronze=0xb47b32, iron=0x243d40, stone=0x786f62;
const turns=[-1,1], quarter=Math.PI/2;

// 1896 second Cliff House. Storeys are measured from the street veranda.
// Three lower floors open towards Seal Rocks, under the wraparound balcony.
export function buildCliffHouse(root,boards,low) {
  const house=new T.Group();
  house.name='Cliff House · 1896';
  house.position.set(CLIFF.x-X,CLIFF.y-Y,CLIFF.z-Z);
  house.rotation.y=CLIFF.yaw;
  root.add(house);
  const kit=workshop(house), panes=windowRows(house,low), roofs=slateRoofs();
  const {box,beam,rod,globe,taper}=kit;
  // Hollow walls of the rooms one can walk into (../cliff-inside). They go
  // while the camera is in a room, which has walls and real panes of its own.
  const rooms=new T.Group(), shell={ kit:workshop(rooms), panes:windowRows(rooms,low) };
  rooms.name='Cliff House rooms';
  house.add(rooms);
  const w=CLIFF.halfWidth, l=CLIFF.halfLength;
  function course(x,z,a,b,y,h,c) {
    box(c,x,y,z,a*2,h,b*2);
  }
  function hollow(x,z,a,b,y,h,c) {
    for(const s of turns) {
      shell.kit.box(c,x+s*(a-.09),y,z,.18,h,b*2);
      shell.kit.box(c,x,y,z+s*(b-.09),a*2-.36,h,.18);
    }
  }
  function open(x,z,a,b,y,h,n,m,gap=0) {
    if(gap) for(const s of turns) {
      shell.kit.box(wood,x,y+h/2,z+s*(b-.05),a*2,h,.1);
      for(const t of turns) shell.kit.box(wood,x+s*(a-.05),y+h/2,z+t*(b+gap)/2,.1,h,b-gap);
    } else hollow(x,z,a,b,y+h/2,h,wood);
    for (const s of turns) {
      const face=(v,span,count)=>shell.panes.row(x+s*(a+.018),y,z+v,s*quarter,span,h,count);
      // No panes behind an entrance bay: one looks through its open door.
      if(gap) for(const t of turns) { face(t*13,16,8); face(t*(gap+5)/2,5-gap,1); }
      else face(0,2*b,m);
      shell.panes.row(x,y,z+s*(b+.018),s===1?0:Math.PI,2*a,h,n);
    }
    hollow(x,z,a+.12,b+.12,y+h-.21,.24,shadow);
    hollow(x,z,a+.22,b+.22,y+h-.08,.16,trim);
    hollow(x,z,a+.09,b+.09,y+.14,.12,trim);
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
    taper(iron,x,base+.65,z,width+.39,.15,width+.39,8,1);
    roofs.hip(x,base+.725,z,width+.35,height-.135,width+.35,8,.027);
    taper(bronze,x,base+height+.58,z,(width+.35)*.048,.13,(width+.35)*.048,8,.85);
    const r=(width+.35)*.5/Math.cos(Math.PI/8);
    for(let i=0;i<8;i++){
      const a=Math.PI*(i+.5)/4;
      beam(ridge,[x+r*Math.sin(a),base+.725,z+r*Math.cos(a)],[x+r*.027*Math.sin(a),base+height+.59,z+r*.027*Math.cos(a)],.086);
    }
    finial(x,base+height+.59,z,1.72);
  }
  function turret(x,z) {
    const width=5.1;
    shell.kit.taper(wood,x,5.5,z,width,11,width,8,1);
    for (let i=0;i<8;i++){
      const a=i*Math.PI/4;
      const dx=Math.sin(a)*(width/2+.015),dz=Math.cos(a)*(width/2+.015);
      for (let j=0;j<3;j++) shell.panes.row(x+dx,j*3.6,z+dz,a,width*Math.tan(Math.PI/8),3.58,1);
    }
    for(const y of [.3,3.54,7.12,10.75]){
      shell.kit.taper(shadow,x,y-.1,z,5.36,.25,5.36,8,1);
      shell.kit.taper(trim,x,y,z,5.55,.19,5.55,8,1);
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
      beam(slate,[edge[0]-ox,edge[1]-.17,edge[2]-oz],[x,peak[1]-.17,z],
        along?.23:depth+.3,along?depth+.3:.23);
      const tile=(p,overhang)=>[p[0]+v*face*overhang,p[1]+.119,p[2]+u*face*overhang];
      roofs.slope(tile(edge,.134),tile(edge,-depth-.12),tile(peak,-depth-.12),tile(peak,.134));
      beam(trim,tile(edge,.153),tile(peak,.153),.17);
      beam(ridge,tile(edge,.24),tile(peak,.24),.07);
    }
    // Stepped timber tympanum, recessed behind the verge.
    for(let j=0;j<8;j++) {
      const span=a*(1-j/8);
      box(j%2?wood:trim,x,y+h*(.8+j*.061),z,along?span:depth,.065*h,along?depth:span);
    }
    if(a>4) {
      // Recessed attic louvres framed in painted timber.
      const px=fx+v*face*.064,pz=fz+u*face*.064;
      const faceBox=(color,y,w,d,height)=>box(color,px,y,pz,along?w:d,height,along?d:w);
      faceBox(trim,y+h,.99,.22,1.08);
      faceBox(iron,y+h,.8,.25,.92);
      for(let i=-3;i<=3;i++) faceBox(wood,y+h+i*.111,.8,.29,.049);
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
  const deck=new T.PlaneGeometry(w*2,l*2,64,96).rotateX(-Math.PI/2);
  const {position,uv}=deck.attributes;
  // Bake the wall contact and warm lamp spill into the existing decking.
  const light=[];
  for(let i=0;i<position.count;i++) {
    const x=position.getX(i),z=position.getZ(i);
    uv.setXY(i,x/4,z/4);
    const u=Math.abs(x),v=Math.abs(z);
    const wall=Math.min(Math.max(u-12,v-21),Math.max(u-14,v-3.65),Math.hypot(u-11,v-19.58)-2.65);
    const sky=.38+.62*T.MathUtils.smoothstep(Math.min(wall,w-u+.2,l-v+.2),0,1.62);
    const glow=Math.exp(-.49*(u-16)**2)*(Math.exp(-.44*(v-3.1)**2)
      +Math.exp(-.5*(Math.min(Math.abs(v-7.5),Math.abs(v-15),Math.abs(v-25)))**2));
    light.push(sky+glow*.88,sky+glow*.49,sky+glow*.17);
  }
  deck.setAttribute('color',new T.Float32BufferAttribute(light,3));
  const surface=new T.Mesh(deck,new T.MeshStandardMaterial({map:boards,vertexColors:true,roughness:.72}));
  surface.position.y=.008;
  surface.receiveShadow=true;
  house.add(surface);
  // The street meets a stone foundation, while the galleries below the
  // veranda look out to sea. Hide only the inland ends in the masonry.
  const blocks=[0x958773,0x948672,0x9c907d,0x9e927e,0x988e7b];
  const weather=stream(1896), block=()=>blocks[Math.floor(weather()*blocks.length)];
  for(let i=0;i<25;i++) {
    const y=-.47-i*.44;
    const span=.36+((w-.08)*2/17)*(i<7?4:i<15?7:10);
    // Dark mortar shows in narrow joints. Alternating half-blocks turn
    // the bond around the corners and down the three seaward terraces.
    const reach=l+.19;
    box(stone,w+.16,y,0,.2,.442,reach*2);
    for(const side of turns) box(stone,w+.29-span/2,y,side*(l+.16),span,.442,.24);
    const step=low?3.6:1.38;
    const start=i%2?0:-step*.5;
    for(let j=0;start+j*step<reach*2;j++) {
      const a=Math.max(0,start+j*step),b=Math.min(reach*2,start+(j+1)*step);
      box(block(),w+.28,y,(a+b)/2-reach,.076,.424,b-a-.018);
    }
    for(let j=0;start+j*step<span;j++) {
      const a=Math.max(0,start+j*step),b=Math.min(span,start+(j+1)*step);
      for(const side of turns)
        box(block(),w+.31-(a+b)/2,y,side*(l+.3),b-a-.018,.424,.093);
    }
  }
  course(0,0,w+.36,l+.38,-.21,.13,wood);
  for(let i=0;i<PORCH.count;i++) {
    const x=w+(i+.5)*PORCH.tread,y=-(i+1)*PORCH.rise;
    box(stone,x,y-1.01,0,PORCH.tread,1.94,PORCH.half*2-.01);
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
  for(let i=0;i<2;i++) open(0,0,12,21,i*4,4,11,21,3.6);
  for(const s of turns) for(let j=-9;j<=9;j++) {
    if(Math.abs(j*2+.97)<3.6) continue; // behind the entrance bays
    box(trim,s*12.12,4,j*2+.97,.28,7.93,.17);
    box(shadow,s*12.24,7.71,j*2+.97,.42,.54,.22);
  }
  course(0,0,12.58,21.58,8,.27,trim);
  course(0,0,12.72,21.72,8.155,.105,iron);
  roofs.hip(0,8.2,0,25.4,6.68,43.4,4,.54);
  course(0,0,6.99,11.94,14.93,.24,ridge);
  for(const s of turns){
    for(const t of turns) turret(s*10.99,t*19.58);
    for(const z of [-15,-11,-7,7,11,15]) gable(1,s*11.2,8,z,2.14,3.36,2.52);
    for(const x of [-6.6,6.6]) gable(0,x,8,s*19.9,2.25,3.4,3.2);
    gable(0,0,8,s*19.55,6.3,4.72,4);
    gable(1,s*11.35,8,0,7.2,4.98,4.2);
    // Projecting entrance bay and carriage canopy.
    open(s*12.1,0,1.76,3.62,3.85,4.15,2,4);
    for(const t of turns) {
      shell.kit.box(iron,s*13.93,1.91,t*2.4,.16,3.8,2.5);
      shell.kit.box(iron,s*13,1.91,t*3.6,2.02,3.8,.1);
      box(ridge,s*12.98,3.44,t*4.08,1.94,.27,.86);
    }
    shell.kit.box(iron,s*13.93,3.23,0,.16,1.16,2.3);
    box(ridge,s*15.23,3.44,0,2.56,.27,9.02);
    box(iron,s*16.46,3.61,0,.26,1.16,8.62);
    sign(house,'C L I F F   H O U S E',s*16.61,3.61,0,8.38,1,s*quarter);
    for(const y of [3.08,4.14]) box(bronze,s*16.46,y,0,.36,.054,8.78);
    for(const z of [-4,4]){
      rod(bronze,s*16.5,.36,z,.176,.1);
      rod(iron,s*16.5,.18,z,.201,.32);
      rod(bronze,s*16.5,2.93,z,.178,.094);
      rod(iron,s*15.8,3.18,z*.79,.028,.4);
      rod(iron,s*16.5,1.74,z,.13,3.48);
      beam(iron,[s*16.5,2.27,z],[s*16.5,3.4,z-Math.sign(z)*1.12],.14);
      globe(null,s*15.8,2.84,z*.79,.22);
    }
  }
  // Square central observatory with a high, clipped pyramid and four pinnacles.
  open(0,0,4.98,5.35,12.25,4.13,5,5);
  open(0,0,4.86,5.2,16.38,4.11,5,5);
  course(0,0,5.41,5.69,20.52,.25,trim);
  course(0,0,5.47,5.76,20.66,.095,iron);
  roofs.hip(0,20.7,0,10.9,7.095,11.49,4,.24);
  course(0,0,1.42,1.5,27.86,.21,ridge);
  for(const s of turns) for(const t of turns) {
    const x=s*4.86,z=t*5.15;
    shell.kit.taper(wood,x,17.19,z,1.24,7.12,1.24,8,1);
    spire(x,z,20.28,1.74,3.54);
    beam(ridge,[s*5.49,20.6,t*5.77],[s*1.33,27.82,t*1.4],.15);
  }
  rod(bronze,0,30.19,0,.09,4.56);
  globe(bronze,0,32.51,0,.17);
  for(const s of turns){
    for(const z of [-24.95,-15,-7.5,7.5,15,24.95]){
      const u=s*(w-.02);
      rod(iron,u,.225,z,.122,.44);
      rod(iron,u,1.69,z,.061,3.38);
      rod(bronze,u,1.25,z,.083,.088);
      rod(bronze,u,3.24,z,.129,.19);
      globe(null,u,3.52,z,.223,.255);
      globe(iron,u,3.8,z,.11,.06);
    }
  }
  entryDoors(house,kit);
  shell.panes.finish();
  shell.kit.finish();
  panes.finish();
  roofs.finish(house,low);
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
