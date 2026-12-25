import * as T from 'three';
import {createPalaceGrove} from './grove.js';
import {createLagoonEdge} from './lagoon-edge.js';
import {createLagoonLife} from './lagoon-life.js';
import site from './site.json' with {type:'json'};
import {createRoadDepth} from '../street-fixes/road-depth.mjs';
import groundUrl from './landscape.webp?url';
import roofUrl from './exhibition-roof.webp?url';

export const exhibitionBuildings = [site.hall,site.hallTower];
export const lagoonLevel = 1.65;
const rings = [site.shore, ...site.islands];
const shoreBox = [-4849,-972,-4688,-704];

function inRing(x,z,ring) {
  let inside=false;
  for (let i=0,j=ring.length-1;i<ring.length;j=i++) {
    const [a,b]=ring[i], [c,d]=ring[j];
    if ((b>z)!==(d>z) && x < a+(c-a)*(z-b)/(d-b)) inside=!inside;
  }
  return inside;
}

function shoreDistance(x,z) {
  let squared=Infinity;
  for(const ring of rings) {
    for(let i=0,j=ring.length-1;i<ring.length;j=i++) {
      const [a,b]=ring[i], [c,d]=ring[j], dx=c-a,dz=d-b;
      const t=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz)));
      squared=Math.min(squared,(x-a-t*dx)**2+(z-b-t*dz)**2);
    }
  }
  return Math.sqrt(squared);
}

function inShoreBox(x,z) {return x>=shoreBox[0] && x<=shoreBox[2] && z>=shoreBox[1] && z<=shoreBox[3];}

// Lower the coarse survey triangles under the mapped waterline. The park surface
// above them restores the rising bank and the island independently of the 10 m grid.
export function palaceBasinGrade(x,z,y) {
  if(!inShoreBox(x,z) || !Number.isFinite(y)) return y;
  const water=inRing(x,z,site.shore) && !site.islands.some(r=>inRing(x,z,r));
  const weight=water?1:1-T.MathUtils.smoothstep(shoreDistance(x,z),5,10);
  return T.MathUtils.lerp(y,Math.min(y,lagoonLevel-.8),weight);
}

function shapeOf(ring){return new T.Shape(ring.map(([x,z])=>new T.Vector2(x,-z)));}
function uvFromWorld(geometry,bounds) {
  const pos=geometry.attributes.position,uv=geometry.attributes.uv;
  for(let i=0;i<pos.count;i++) uv.setXY(i,(pos.getX(i)-bounds[0])/(bounds[2]-bounds[0]),1-(pos.getZ(i)-bounds[1])/(bounds[3]-bounds[1]));
}

export function lagoonMesh(material) {
  const shape=shapeOf(site.shore);
  for(const ring of site.islands) shape.holes.push(shapeOf(ring));
  const geo=new T.ShapeGeometry(shape);
  geo.rotateX(-Math.PI/2);geo.translate(0,lagoonLevel,0);
  const mesh=new T.Mesh(geo,material);
  mesh.name='palace-lagoon';return mesh;
}

function parkHeight(x,z,ground) {
  const base=ground(x,z)+.13;
  if(!inShoreBox(x,z))return base;
  const distance=shoreDistance(x,z);
  const top=lagoonLevel+.15+Math.min(1.32,distance*.18);
  return distance<10 ? Math.max(base,T.MathUtils.lerp(top,base,T.MathUtils.smoothstep(distance,3,10))):base;
}

function gardenSurface(group,ground,texture,roadDepth) {
  const [x0,z0,x1,z1]=site.bounds;
  const geo=new T.PlaneGeometry(x1-x0,z1-z0,Math.ceil((x1-x0)/3),Math.ceil((z1-z0)/3));
  geo.rotateX(-Math.PI/2);geo.translate((x1+x0)/2,0,(z1+z0)/2);
  const pos=geo.attributes.position;
  for(let i=0;i<pos.count;i++)pos.setY(i,parkHeight(pos.getX(i),pos.getZ(i),ground));
  geo.computeVertexNormals();
  const material=new T.MeshStandardMaterial({map:texture,alphaTest:.40,roughness:.95,polygonOffset:true,polygonOffsetFactor:-1});
  if(roadDepth) {
    // The picture's streets lie a few metres beside the game's: its lawns crossed Lyon Street and seven more. None is drawn inside a curb line.
    const depth=new Float32Array(pos.count);
    for(let i=0;i<pos.count;i++)depth[i]=roadDepth(pos.getX(i),pos.getZ(i));
    geo.setAttribute('roadDepth',new T.BufferAttribute(depth,1));
    material.onBeforeCompile=shader=>{
      shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute float roadDepth;varying float vRoadDepth;')
        .replace('#include <begin_vertex>','#include <begin_vertex>\nvRoadDepth=roadDepth;');
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying float vRoadDepth;')
        .replace('#include <clipping_planes_fragment>','#include <clipping_planes_fragment>\nif(vRoadDepth>-.1)discard;');
    };
    material.customProgramCacheKey=()=>'palace-lawn-off-road';
  }
  const mesh=new T.Mesh(geo,material);
  mesh.name='Palace lawns and lagoon promenade';mesh.receiveShadow=true;group.add(mesh);
}

// North and south wings of the present-day exposition hall share one curved footprint.
function gallery(group,roofMap) {
  const {footprint,baseY,topY}=site.hall,xyz=[],col=[];
  const normal=new T.Vector3(), color=new T.Color();
  function quad(a,b,c,d,tint) {
    color.set(tint);
    for(const pt of [a,d,b,d,c,b]){xyz.push(...pt);col.push(color.r,color.g,color.b);}
  }
  const gRoof=new T.ShapeGeometry(shapeOf(footprint));gRoof.rotateX(-Math.PI/2);gRoof.translate(0,topY,0);
  uvFromWorld(gRoof,site.roofBounds);
  group.add(new T.Mesh(gRoof,new T.MeshStandardMaterial({map:roofMap,color:0xc4c2be,roughness:.93})));
  footprint.forEach(([x,z],i)=>{
    const [ex,ez]=footprint[(i+1)%footprint.length], dx=ex-x,dz=ez-z,L=Math.hypot(dx,dz);
    if(L<.01)return;
    normal.set(-dz/L,0,dx/L);
    // Choose the outside of this surveyed loop.
    if(inRing((x+ex)/2+normal.x*.14,(z+ez)/2+normal.z*.14,footprint))normal.negate();
    const p=(t,h,d=0)=>[x+dx*t+normal.x*d,h,z+dz*t+normal.z*d];
    const rect=(a,b,low,high,depth,tint)=>quad(p(a,low,depth),p(b,low,depth),p(b,high,depth),p(a,high,depth),tint);
    rect(0,1,baseY-.45,topY+.5,0,0xbba991);
    rect(0,1,topY-1.45,topY-.95,.06,0xcfbfa6);rect(0,1,topY-.35,topY+.51,.16,0xdacbb2);
    if(L<5)return;
    const count=Math.max(1,Math.round(L/7));
    for(let j=0;j<count;j++) {
      const t=(j+.5)/count,w=Math.min(.34/count,2.3/L);
      rect(t-w,t+w,baseY+2,topY-3.0,.04,0x857e6f);
      rect(t-w+.20/L,t+w-.20/L,baseY+2.28,topY-3.27,.065,0xa89c87);
      rect(t-.125/L,t+.125/L,baseY+2.30,topY-3.27,.08,0xb8aa94);
      rect(t-w,t+w,topY-5.37,topY-5.12,.081,0xc5b79f);
      rect(j/count,(j+.09)/count,baseY-.15,topY-1.38,.23,0xc6b69c);
    }
  });
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));g.setAttribute('color',new T.Float32BufferAttribute(col,3));g.computeVertexNormals();
  const wall=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness:.95,side:T.DoubleSide}));wall.name='Palace exhibition hall';wall.receiveShadow=true;group.add(wall);
}

function bank(group) {
  // Individual pale stones follow the mapped shore, leaving the island wooded.
  const poses=[],pose=new T.Object3D();let seed=1915;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  for(const ring of rings) for(let i=0;i<ring.length;i++) {
    const [x,z]=ring[i],[a,b]=ring[(i+1)%ring.length],length=Math.hypot(a-x,b-z);
    const count=Math.max(1,Math.round(length/.93));
    for(let j=0;j<count;j++){const t=(j+random()*.6)/count;pose.position.set(x+(a-x)*t,lagoonLevel+.1+random()*.07,z+(b-z)*t);pose.rotation.set(random()*.5,random()*6,.22*random());pose.scale.set(.4+.42*random(),.20+.24*random(),.36+.33*random());pose.updateMatrix();poses.push(pose.matrix.clone());}
  }
  const mesh=new T.InstancedMesh(new T.DodecahedronGeometry(1),new T.MeshStandardMaterial({roughness:.96}),poses.length);
  poses.forEach((p,i)=>{mesh.setMatrixAt(i,p);mesh.setColorAt(i,new T.Color().setRGB(.25+random()*.14,.24+random()*.12,.20+random()*.12));});
  mesh.name='Lagoon stone edge';mesh.receiveShadow=true;mesh.computeBoundingSphere();group.add(mesh);
}

export function createPalaceGrounds(ground,roads=null) {
  const roadDepth=roads&&createRoadDepth(roads,{box:site.bounds});
  const group=new T.Group(), loader=new T.TextureLoader();
  const load=url=>{const map=loader.load(url);map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;return map;};
  group.name='Palace of Fine Arts grounds';
  gardenSurface(group,ground,load(groundUrl),roadDepth);bank(group);
  group.add(createLagoonEdge((x,z)=>parkHeight(x,z,ground)));
  group.add(createLagoonLife());
  const grove=createPalaceGrove((x,z)=>parkHeight(x,z,ground),roadDepth);group.add(grove.root);
  group.userData.grove=grove;
  return group;
}


export function createExhibitionHall() {
  const group=new T.Group();group.name='Palace exhibition gallery';
  const roof=new T.TextureLoader().load(roofUrl);roof.colorSpace=T.SRGBColorSpace;roof.anisotropy=4;
  gallery(group,roof);return group;
}
