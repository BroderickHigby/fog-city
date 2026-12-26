import * as T from 'three';
import { noise2 } from '../art/noise.js';
import { stream } from '../park-life/rig.mjs';
import { CLIFF, PORCH, X, Y, Z } from './site.mjs';

// Back of the raised walk along Point Lobos Ave. Metres east of the Baths,
// keyed by world z. The forecourt slips under the lip of the sidewalk.
const street=[[1838,24.5],[1845,19],[1854,15.2],[1863,13.6],
  [1867,13.45],[1874,13.8],[1888,16.4],[1930,33.6]];
const c=Math.cos(CLIFF.yaw), s=Math.sin(CLIFF.yaw);
const toe=CLIFF.halfWidth+PORCH.count*PORCH.tread;
function curb(z) {
  const i=street.findIndex(([south])=>z<=south);
  const [a,u]=street[Math.max(0,i-1)], [b,v]=street[Math.max(1,i)];
  return u+(v-u)*(z-a)/(b-a);
}
const coast=z=>Math.max(CLIFF.x-X+(CLIFF.halfWidth-.4+(z-CLIFF.z)*s)/c,17-(z-1838)*1.16);

// Intersect the margins with a subdivision of the terrain's own 10 m
// triangles. Cut pieces stay on the same plane as both soles.
function clip(points,distance) {
  const result=[];
  for (let i=0;i<points.length;i++) {
    const a=points[i], b=points[(i+1)%points.length];
    const da=distance(...a), db=distance(...b);
    if (da>=-1e-6) result.push(a);
    if (Math.abs(da)>1e-6 && Math.abs(db)>1e-6 && da*db<0) {
      const t=da/(da-db);
      result.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]);
    }
  }
  return result;
}

function surface(root,name,ground,material,paint) {
  const xyz=[],uv=[],colors=[];
  function put([x,z]) {
    xyz.push(x,ground(x+X,z)-Y+.006,z-Z);
    paint(x,z,uv,colors);
  }
  function strip(start,end,left,right,step) {
    const inside=(x,z)=>x-left(z),outside=(x,z)=>right(z)-x;
    function piece(p) {
      const path=clip(clip(p,inside),outside);
      for(let j=2;j<path.length;j++) { put(path[0]); put(path[j-1]); put(path[j]); }
    }
    for(let z=start;z<end;z+=step) {
      const from=Math.floor(Math.min(left(z),left(z+step))), to=Math.max(right(z),right(z+step));
      for(let x=from;x<to;x+=step) {
        const p=[x+step,z], q=[x,z+step];
        piece([[x,z],q,p]);
        piece([q,[x+step,z+step],p]);
      }
    }
  }
  function finish() {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    g.setAttribute('color',new T.Float32BufferAttribute(colors,material.transparent?4:3));
    g.computeVertexNormals();
    const mesh=new T.Mesh(g,material);
    mesh.name=name;
    mesh.receiveShadow=true;
    root.add(mesh);
  }
  return {strip,finish};
}

function stone(x,z,uv,colors) {
  const dx=x+X-CLIFF.x,dz=z-CLIFF.z;
  const u=dx*c-dz*s,v=dx*s+dz*c;
  // Salt-bleached patches and dirt collecting beneath the stair and
  // masonry. Leave the middle of the promenade a little more polished.
  const stair=Math.max(u-toe,Math.abs(v)-PORCH.half);
  const margin=Math.min(curb(z)-x,x-coast(z),stair);
  const stain=.42*noise2(x*.24,z*.24)+.29*noise2(x*.59,z*.72,31);
  const tone=(1+stain)*(1-.63*Math.exp(-Math.max(0,margin)*1.58));
  colors.push(tone*1.13,tone*1.03,tone*.94);
  uv.push(u/2.14,-v/2.8);
}

// Salt grass along the two open ends. Taper the scrub back into the
// existing landscape away from the court and step down with the terrain.
function scrub(x,z,uv,colors) {
  const north=z<1903;
  const margin=north?coast(z)-x:curb(z)-x;
  const t=1+noise2(x*.45,z*.39)*.5;
  const alpha=T.MathUtils.clamp(Math.min((north?10:18)-margin,north?z-1834:1930-z)/4,0,1);
  colors.push(t*.55,t*.98,t*.88,alpha);
  uv.push(x/6,z/6);
}

function grasses(root,ground,low) {
  const r=stream(1896),xyz=[],colors=[];
  for(let i=0;i<(low?380:1250);i++) {
    const north=r()<.56;
    const z=north?1838+r()*18:1903.6+r()*21;
    const x=(north?coast(z)-.53:curb(z)-1.94)-r()**2*(north?4:11);
    const patch=noise2(x/2.5,z/3.2);
    if (patch<-.18) continue;
    const y=ground(X+x,z)-Y-.042;
    const h=.13+.23*r()+patch*.31, tip=new T.Color(i%4?0xa89f57:0xd9bf78);
    for(let j=0;j<9;j++) {
      const a=j*2.4,dx=Math.cos(a)*h,dz=Math.sin(a)*h;
      const spread=.23+.67*r(),rise=.93-.56*spread+.33*r();
      xyz.push(x+.13*dx-.06*dz,y,z-Z+.13*dz+.06*dx,
               x+.13*dx+.06*dz,y,z-Z+.13*dz-.06*dx,
               x+spread*dx+h*.3,y+rise*h,z-Z+spread*dz);
      colors.push(.04,.05,.014,.07,.08,.024,tip.r,tip.g,tip.b);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.computeVertexNormals();
  const mesh=new T.Mesh(g,new T.MeshStandardMaterial({roughness:1,vertexColors:true,side:T.DoubleSide}));
  mesh.name='Cliff House · sea grass';
  mesh.receiveShadow=true;
  root.add(mesh);
}

export function addApproach(root,ground,low) {
  const tiled=new T.MeshStandardMaterial({roughness:.79,vertexColors:true,
    polygonOffset:true,polygonOffsetFactor:0,polygonOffsetUnits:-1});
  const bank=tiled.clone();
  bank.transparent=true;
  bank.depthWrite=false;
  if (typeof document!=='undefined') {
    const loader=new T.TextureLoader();
    function tile(url,space) {
      const t=loader.load(url.href);
      t.colorSpace=space;
      t.wrapS=t.wrapT=T.RepeatWrapping;
      t.anisotropy=low?2:8;
      return t;
    }
    tiled.map=tile(new URL('../hyde-pier/cobblestones.webp',import.meta.url),T.SRGBColorSpace);
    if(!low) tiled.normalMap=tile(new URL('../hyde-pier/cobblestones-normal.webp',import.meta.url),T.NoColorSpace);
    bank.map=tile(new URL('../art/land-scrub.webp',import.meta.url),T.SRGBColorSpace);
  }
  const paving=surface(root,'Cliff House · stone approach',ground,tiled,stone);
  // (half a metre meets every edge of the 2.5 m street lattice, city-surfaces/road-bench.mjs)
  paving.strip(1838,1903,coast,curb,.5);
  paving.finish();
  const turf=surface(root,'Cliff House · bank',ground,bank,scrub);
  turf.strip(1834,1857,z=>coast(z)-10,z=>Math.min(17,coast(z)),.5);
  turf.strip(1903,1930,z=>curb(z)-18,curb,.5);
  turf.finish();
  grasses(root,ground,low);
}
