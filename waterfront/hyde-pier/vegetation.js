// Mature evergreen crowns and perennial borders visible around the cable-car
// loop. Clustered, cutout foliage keeps the gaps between branches visible.
import * as T from 'three';
import {leafLook} from '../../src/render/leaf-look.ts';
import {Builder,rgb,pointInRing} from '../marina-landmarks/geometry.js';
import {beds,parkTrees} from './turnaround-site.mjs';
import {runSteps} from '../air-perf/steps.mjs';

// Each card shows the whole leaf image, so its soft alpha edge stays and no card reads as a
// rectangle. Neighbours differ only by a mirror in u and a quarter turn of the uv order.
const CARD_UV=[[0,0],[1,0],[1,1],[0,1]];
// tree-leaves (2026-11-30): a spray in a crown takes the crown's normal (crown: [cx,cy,cz,rx,ry], centre and
// half sizes) so the crown shades as one volume, and leaves at its core and underside are darker.
function spray(batch,x,y,z,width,height,angle,tilt,tone,crown){
  const dx=Math.cos(angle)*width*.5,dz=Math.sin(angle)*width*.5;
  const sx=-Math.sin(angle)*tilt,sz=Math.cos(angle)*tilt;
  const corners=[[x-dx,y,z-dz],[x+dx,y,z+dz],[x+dx+sx,y+height,z+dz+sz],[x-dx+sx,y+height,z-dz+sz]];
  const h=Math.abs(Math.sin(x*12.9898+z*78.233+y*37.719)*43758.5453)%1,rot=Math.floor(h*4)%4,flip=h*8%1>.5;
  const uv=[0,1,2,3].map((i)=>{const [u,v]=CARD_UV[(i+rot)%4];return [flip?1-u:u,v];});
  for(const i of [0,1,2,0,2,3]){
    let t=tone;
    if(crown){
      const [cx,cy,cz,rx,ry]=crown,q=corners[i],ex=(q[0]-cx)/rx,ey=(q[1]-cy)/ry,ez=(q[2]-cz)/rx,l=Math.hypot(ex/rx,ey/ry,ez/rx)||1;
      batch.n.push(ex/rx/l,ey/ry/l,ez/rx/l);
      const r=Math.min(1,Math.hypot(ex,ey,ez));t*=(1-.26*(1-Math.min(1,Math.max(0,(r-.25)/.75))))*(1-.1*Math.min(1,Math.max(0,-ey)));
    }
    batch.p.push(...corners[i]);batch.uv.push(...uv[i]);batch.c.push(t,t,t);
  }
}
function leaves(batch,url,name){
  const map=typeof document==='undefined'?null:new T.TextureLoader().load(url);
  if(map){map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;}
  const crowned=batch.n&&batch.n.length===batch.p.length;
  // the shared leaf look (src/render/leaf-look.ts): light through the leaf, soft edges, crown normals on both faces
  const mat=leafLook(new T.MeshLambertMaterial({map,vertexColors:true,side:T.DoubleSide,alphaTest:.28}),{volume:crowned});
  mat.alphaToCoverage=true;
  const g=new T.BufferGeometry();
  for(const [key,arr,n] of [['position',batch.p,3],['uv',batch.uv,2],['color',batch.c,3]])g.setAttribute(key,new T.Float32BufferAttribute(arr,n));
  if(crowned)g.setAttribute('normal',new T.Float32BufferAttribute(batch.n,3));else g.computeVertexNormals();
  const mesh=new T.Mesh(g,mat);mesh.name=name;mesh.receiveShadow=true;return mesh;
}
export const planting=(ground)=>runSteps(plantingSteps(ground));
/** The same in steps (air-perf/steps.mjs): a crown each, the borders, a mesh each. */
export function* plantingSteps(ground){
  const group=new T.Group(),trunks=new Builder(),foliage={p:[],uv:[],c:[],n:[]},farLeaves={p:[],uv:[],c:[],n:[]},border={p:[],uv:[],c:[]};
  let seed=78061;const random=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;};
  const bark=rgb('#756451'),bark2=rgb('#867763');
  for(const [,x,z,,h] of parkTrees){
    const y=ground(x,z)+.25,r=h*(h>6?.83:.57);
    trunks.rod([x,y,z],[x+.21,y+h*.44,z-.04],h*.032,bark,9);
    for(let i=0;i<12;i++){
      const a=(i/12+.08*random())*Math.PI*2,reach=r*(.58+.35*random());
      const bx=x+Math.cos(a)*reach,bz=z+Math.sin(a)*reach,by=y+h*(.61+.18*random());
      const mid=[mix(x,bx,.48),by-h*.22,mix(z,bz,.48)];
      trunks.rod([x+.21,y+h*(.29+.17*random()),z],mid,h*.019,bark,7);
      trunks.rod(mid,[bx,by,bz],h*.009,bark2,5);
    }
    // Many small cards, not a few large ones: no card's straight edge reads from the street.
    for(let i=0;i<260;i++){
      const a=2*Math.PI*random(),v=random()*1.88-1,s=Math.sqrt(1-v*v),reach=r*s*(.62+.36*random());
      const cx=x+Math.cos(a)*reach,cz=z+Math.sin(a)*reach,cy=y+h*.69+v*h*(h>6?.32:.24);
      const w=h*(.16+.08*random()),ht=w*(.67+.31*random());
      const angle=a+.9+random(),tilt=w*(.12+.28*random()),value=.74+.25*random();
      const crown=[x,y+h*.69,z,r*1.05,h*(h>6?.36:.28)];
      spray(foliage,cx,cy-ht/2,cz,w,ht,angle,tilt,value,crown);
      if(i%3===0)spray(farLeaves,cx,cy-ht*.57,cz,w*1.18,ht*1.14,angle,tilt,value,crown);
    }
    yield;
  }
  for(const ring of beds){
    const xs=ring.map(p=>p[0]),zs=ring.map(p=>p[1]);
    for(let z=Math.min(...zs);z<Math.max(...zs);z+=.78)for(let x=Math.min(...xs);x<Math.max(...xs);x+=.83){
      const cx=x+random()*.46,cz=z+random()*.43;if(!pointInRing(cx,cz,ring))continue;
      const h=.56+.55*random(),w=1.09+.53*random(),y=ground(cx,cz)+.256;
      for(let j=0;j<3;j++)spray(border,cx,y,cz,w,h,j*Math.PI/3+random()*.67,.21,.85+.31*random());
    }
  }
  yield;
  const wood=new T.Mesh(trunks.geometry(),new T.MeshStandardMaterial({vertexColors:true,roughness:.94}));wood.castShadow=true;
  yield;
  const mag=new URL('./magnolia.webp',import.meta.url).href;
  const near=new T.Group();near.add(leaves(foliage,mag,'Evergreen foliage'));
  yield;
  near.add(leaves(border,new URL('./flower-border.webp',import.meta.url).href,'Herbaceous border'));
  yield;
  const distant=leaves(farLeaves,mag,'Evergreen crowns at a distance');
  const lod=new T.LOD();lod.position.set(-2418,11,-1279);
  near.position.copy(lod.position).multiplyScalar(-1);distant.position.copy(near.position);
  lod.addLevel(near,0);lod.addLevel(distant,245,.14);group.add(wood,lod);
  return group;
}
const mix=(a,b,t)=>a+(b-a)*t;
