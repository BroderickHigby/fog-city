import * as T from 'three';
import { POOLS } from './site.mjs';
import { painted } from './craft.js';
import { scriptSign } from './signs.js';
import { wet } from './weathering.js';

const oak=0x7d4a35, brass=0x7f4a35, white=0xe2dac6, green=0x637a5c;

function floorboards(root) {
  const boards=painted(1024,1024,(c,w,h)=>{
    // Grain and staggered butt joints on a repeatable 4 x 4 m piece of decking.
    let seed=231;
    const random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    for(let y=0;y<h;y+=64) {
      c.fillStyle='#392621'; c.fillRect(0,y,w,64);
      c.fillStyle='hsl(26,38%,'+(39+random()*14)+'%)'; c.fillRect(0,y+1,w,61);
      const join=Math.floor(random()*w);
      for(let i=0;i<84;i++){
        c.fillStyle=i%2?'#ffd59915':'#411e0c1a';
        c.fillRect(random()*w-250, y+random()*61, 60+random()*740,random()*3);
      }
      c.fillStyle='#4a291f';c.fillRect(join,y,3,63);
      for(const dx of [-9,9]) for(const dy of [9,52]) c.fillRect(join+dx,y+dy,4,4);
      c.fillStyle='#ffdfa171'; c.fillRect(0,y+1,w,2);
    }
  });
  boards.wrapS=boards.wrapT=T.RepeatWrapping;
  const geometry=new T.BufferGeometry(), xyz=[],uv=[],color=[],idx=[];
  function plank(x0,z0,x1,z1) {
    const n=xyz.length/3;
    // Contact shade at the rim and under the spectator gallery.
    const xs=[x0,x0+.35,x1-.35,x1], zs=[z0,z0+.35,z1-.35,z1];
    for(const [j,z] of zs.entries()) for(const [i,x] of xs.entries()) {
      xyz.push(x,0,z);uv.push(x/4,z/4);
      const ao=(i===0||j===0||i===3||j===3?.52:1)*(x>20?.52:1);
      color.push(ao,ao,ao);
      const a=n+j*4+i;
      if(i<3 && j<3) idx.push(a,a+4,a+1,a+1,a+4,a+5);
    }
  }
  plank(-37,-55,24,-51);plank(-37,-51,-34,44);plank(-14,-51,-9,44);
  for(const [a,,b,z] of POOLS.slice(1,-1)) plank(a,z,b,z+3);
  plank(-9,42,10,44);plank(10,-51,24,44);plank(-37,44,24,55);
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setAttribute('color',new T.Float32BufferAttribute(color,3));
  geometry.setIndex(idx);
  geometry.computeVertexNormals();
  const floor = new T.Mesh(geometry,wet(new T.MeshStandardMaterial({map:boards,color:0xb8a89c,vertexColors:true,roughness:.68})));
  floor.receiveShadow=true;
  root.add(floor);
  return boards;
}

function rim(k,x0,z0,x1,z1) {
  const {beam,rod,globe,pipe}=k;
  const length=Math.hypot(x1-x0,z1-z0),n=Math.ceil(length/2.8);
  for (const [y,width,color] of [[-.54,.95,0x7d8a72],[-.18,.15,oak],[-.038,.105,white]]) {
    beam(color,[x0,y,z0],[x1,y,z1],x0===x1&&y<0?.14:width,z0===z1&&y<0?.14:width);
  }
  for (const [y,r,color] of [[.48,.019,white],[.71,.019,white],[.94,.034,brass]]) pipe(color,[x0,y,z0],[x1,y,z1],r);
  for(let i=0;i<n;i++) {
    const x=x0+(x1-x0)*i/n,z=z0+(z1-z0)*i/n;
    rod(white,x,.46,z,.032,.98);rod(green,x,.05,z,.075,.1);
    globe(brass,x,.98,z,.056);
  }
}

// Chutes follow the historic side profile, with a radiused run-out above
// the water. Ladder, curved side rails and structure stay over the basin.
function slide(root,k,x,z,dir) {
  const {beam,box,rod}=k;
  const path = new T.CatmullRomCurve3([[0,5.35],[.9,5.27],[2,4.27],[4.7,.69],[5.65,.04],[7,-.13]]
    .map(([u,y])=>new T.Vector3(x+u*dir,y,z)));
  const pts=path.getPoints(30);
  const v=[],idx=[];
  for (const [i,p] of pts.entries()) {
    for(const dz of [-.74,.74]) v.push(p.x,p.y,p.z+dz);
    if (i===0) continue;
    const n=2*i;idx.push(n-2,n-1,n,n,n-1,n+1);
    for(const s of [-1,1]) {
      const a=pts[i-1], sideZ=z+s*.75;
      beam(oak,[a.x,a.y+.08,sideZ],[p.x,p.y+.08,sideZ],.25,.105);
      beam(brass,[a.x,a.y+.21,sideZ],[p.x,p.y+.21,sideZ],.06,.1);
    }
  }
  const surface=new T.BufferGeometry();
  surface.setAttribute('position',new T.Float32BufferAttribute(v,3));surface.setIndex(idx);surface.computeVertexNormals();
  root.add(new T.Mesh(surface,new T.MeshStandardMaterial({color:0x647d5c,metalness:.1,roughness:.3,side:T.DoubleSide})));
  box(oak,x-.58*dir,5.24,z,1.32,.2,1.87);
  for(const side of [-1,1]) {
    const at=z+.8*side;
    for(const dx of [-1,0]) rod(green,x+dx*dir,2.69,at,.082,6.7);
    beam(brass,[x-1.18*dir,6.1,at],[x+.47*dir,6.1,at],.1);
    beam(oak,[x,4.9,at],[x+2.68*dir,-.4,at],.17);
    beam(green,[x-1.15*dir,5.4,at],[x-2.4*dir,-.39,at],.11);
  }
  for(let j=0;j<18;j++) box(oak,x-(2.3-j*.068)*dir,.29*j+.11,z,.42,.11,1.59);
}

export function buildDeck(root,k) {
  const boards=floorboards(root);
  for(const [i,[a,b,c,d]] of POOLS.entries()) {
    rim(k,a,b,c,b);rim(k,c,b,c,d);rim(k,c,d,a,d);rim(k,a,d,a,b);
    for(const offset of [-.4,.4]) {
      const z=d-1.7+offset;
      k.rod(brass,c-.45,.02,z,.045,1.86);
      k.beam(brass,[c-.45,.94,z],[c,.94,z],.08);
    }
    if(i) {
      const centre=(a+c)/2;
      k.box(green,centre,.58,d,2,.58,.1);
      scriptSign(root,'Bath No. '+(i+1),centre,.58,d+.06,1.98,.53);
    }
  }
  slide(root,k,7,34,-1);slide(root,k,-30,-31,1);
  slide(root,k,7,-44,-1);
  return boards;
}
