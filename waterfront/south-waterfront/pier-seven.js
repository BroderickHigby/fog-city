// Broadway fishing pier. The footprint is surveyed. The lamp and bench rhythm,
// ironwork and cross-laid planks follow Michael Rowe's view from the bay end.
import * as T from 'three';
import { Builder } from './models.js';

const heading = 53.78 * Math.PI / 180, sin = Math.sin(heading), cos = Math.cos(heading);
const anchorX = -266.15, anchorZ = -358.04;
const iron = [.025,.082,.068], timber = [.19,.135,.094];
function point(along, across, y) {
  return [anchorX + along * sin + across * cos, y, anchorZ - along * cos + across * sin];
}

function boardTexture() {
  const size = 512, data = new Uint8Array(size * size * 4);
  const wave = a => Math.sin(a * Math.PI * 2);
  // (u and v are whole 512ths, so a wave of u*7+v or u*29+v*127 is one of a short row of values: look it up.
  // A quarter of a million pixels, before the first picture.)
  const row7 = Float64Array.from({length:size*8}, (_,k) => wave(k/size));
  const row29 = Float64Array.from({length:size*156}, (_,k) => wave(k/size));
  const bend3 = Float64Array.from({length:size}, (_,x) => wave(x/size*3)*.2), bend5 = Float64Array.from({length:size}, (_,x) => wave(x/size*5)*.11);
  const long = new Float64Array(size);
  for (let y=0; y<size; y++) {
    const board = Math.floor(y/32), row = y%32, v = y / size, tint = 6*wave(board*.47);
    if (row===0) for (let x=0; x<size; x++) long[x] = wave(x/size*2+board*.31);
    const seam = row===0 ? -40 : row===1 ? -15 : 0;
    for (let x=0; x<size; x++) {
      const u = x / size;
      const grain = row*.28 + .24*long[x] + .15*row7[x*7+y];
      const nails = (x%128 < 3 && (row===6||row===25)) ? -42 : 0;
      const weather = wave(u*2+v+bend3[x]) * wave(v*2-u+bend5[x]);
      const variation = tint + 9*wave(grain) + 4*wave(grain*3) + 4*row29[x*29+y*127] + 16*weather;
      const tone = Math.round(variation+seam+nails), i=(y*size+x)*4;
      data[i]=128+tone; data[i+1]=113+tone; data[i+2]=92+tone; data[i+3]=255;
    }
  }
  const map=new T.DataTexture(data,size,size);
  map.colorSpace=T.SRGBColorSpace;
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.generateMipmaps=true;map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter;map.anisotropy=4;
  map.needsUpdate=true;
  return map;
}

export function addPierSeven(record, zone, plan, waterY, disposables) {
  const top = record.topY, polygon=record.footprint, deck=new Builder();
  plan.walkable.push({id:'pier-7',polygon,top});
  deck.polygon(polygon,top,[1,1,1]);
  const geometry=deck.geometry(), vertices=geometry.getAttribute('position'), uv=[];
  for(let i=0;i<vertices.count;i++) {
    const dx=vertices.getX(i)-anchorX, dz=vertices.getZ(i)-anchorZ;
    uv.push((dx*cos+dz*sin)/4.8,(dx*sin-dz*cos)/3.2);
  }
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geometry.computeBoundingBox();
  const map=boardTexture(), material=new T.MeshStandardMaterial({map,roughness:.91});
  const mesh=new T.Mesh(geometry,material);mesh.name='pier-7-timber-deck';mesh.receiveShadow=true;
  zone.group.add(mesh);zone.meshes.push(mesh);disposables.push(geometry,material,map);
  for(let i=0;i<polygon.length;i++) {
    const [x,z]=polygon[i],[bx,bz]=polygon[(i+1)%polygon.length];
    zone.solid.quad([x,top,z],[bx,top,bz],[bx,top-.38,bz],[x,top-.38,z],timber);
  }
  // The narrow stem widens into a fishing platform and narrows again at its nose.
  const outline=[[6,11.7],[14,6.3],[19,3.45],[111,3.45],[117,7.7],[130,7.7],[137,3.45],[246,3.45],[251,7.5],[255,12.8],[258,12.8],[262,8.0]];
  function rail(a,b) {
    const len=Math.hypot(b[0]-a[0],b[2]-a[2]), count=Math.ceil(len/.20);
    zone.metal.beam([a[0],top+1.08,a[2]],[b[0],top+1.08,b[2]],.074,.065,iron);
    zone.metal.beam([a[0],top+.12,a[2]],[b[0],top+.12,b[2]],.036,.034,iron);
    for(let i=0;i<count;i++) {
      const x=a[0]+(b[0]-a[0])*i/count,z=a[2]+(b[2]-a[2])*i/count;
      if(i%10===0) {
        zone.metal.column(x,z,top,top+1.2,.045,.038,5,iron);
        plan.colliders.push({x,z,r:.14,id:'pier-7-rail'});
      } else {
        zone.metal.quad([x-.012,top+.12,z-.012],[x+.012,top+.12,z+.012],[x+.012,top+1.08,z+.012],[x-.012,top+1.08,z-.012],iron);
      }
    }
  }
  for(const side of [-1,1]) {
    for(let i=1;i<outline.length;i++) rail(point(outline[i-1][0],side*outline[i-1][1],top),point(outline[i][0],side*outline[i][1],top));
    for(let along=13;along<241;along+=17) {
      const [x,,z]=point(along,side*3.06,top);
      const lamp=zone.metal;
      lamp.column(x,z,waterY-.35,top-.32,.24,.21,7,timber);
      lamp.column(x,z,top,top+.32,.23,.15,8,iron);
      lamp.column(x,z,top+.32,top+3.4,.125,.07,8,iron);
      lamp.column(x,z,top+3.4,top+3.51,.11,.18,6,iron);
      zone.glow.column(x,z,top+3.51,top+3.96,.15,.22,6,[.80,.81,.59]);
      for(let j=0;j<4;j++) {
        const a=j*Math.PI/2, lx=x+.156*Math.cos(a), lz=z+.156*Math.sin(a);
        lamp.column(lx,lz,top+3.5,top+3.98,.014,.014,4,iron,false);
      }
      lamp.column(x,z,top+3.96,top+4.16,.26,.045,6,iron);
      plan.colliders.push({x,z,r:.21,id:'pier-7-lamp'});
      const [bx,,bz]=point(along+4.1,side*2.79,top);
      const facing=heading-side*Math.PI/2;
      const slat=(away,y,w,h,d,color)=>zone.solid.box(bx+away*Math.sin(facing),top+y,bz-away*Math.cos(facing),w,h,d,facing,color);
      for(const away of [-.16,-.03,.10,.23]) slat(away,.45,1.86,.055,.11,timber);
      for(let i=0;i<3;i++) slat(-.22-i*.035,.56+i*.12,1.86,.09,.06,timber);
      for(const end of [-.78,.78]) {
        const sx=bx+end*Math.cos(facing),sz=bz+end*Math.sin(facing);
        zone.metal.box(sx,top,sz,.08,.47,.35,facing,iron);
        zone.metal.box(sx,top+.64,sz,.065,.045,.44,facing,iron);
        for(const away of [-.19,.16]) zone.metal.column(sx+away*Math.sin(facing),sz-away*Math.cos(facing),top+.46,top+.65,.026,.026,5,iron);
      }
      plan.colliders.push({x:bx,z:bz,r:.66,id:'pier-7-bench'});
    }
  }
  rail(point(262,-8,top),point(262,8,top));
}
