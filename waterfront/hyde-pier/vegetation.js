// Mature evergreen crowns and perennial borders visible around the cable-car
// loop. Clustered, cutout foliage keeps the gaps between branches visible.
import * as T from 'three';
import {Builder,rgb,pointInRing} from '../marina-landmarks/geometry.js';
import {beds,parkTrees} from './turnaround-site.mjs';

function spray(batch,x,y,z,width,height,angle,tilt,tone){
  const dx=Math.cos(angle)*width*.5,dz=Math.sin(angle)*width*.5;
  const sx=-Math.sin(angle)*tilt,sz=Math.cos(angle)*tilt;
  const corners=[[x-dx,y,z-dz],[x+dx,y,z+dz],[x+dx+sx,y+height,z+dz+sz],[x-dx+sx,y+height,z-dz+sz]];
  const uv=[[0,0],[1,0],[1,1],[0,1]];
  for(const i of [0,1,2,0,2,3]){
    batch.p.push(...corners[i]);batch.uv.push(...uv[i]);batch.c.push(tone,tone,tone);
  }
}
function leaves(batch,url,name){
  const map=typeof document==='undefined'?null:new T.TextureLoader().load(url);
  if(map){map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;}
  const mat=new T.MeshLambertMaterial({map,vertexColors:true,side:T.DoubleSide,alphaTest:.28});
  mat.alphaToCoverage=true;
  const g=new T.BufferGeometry();
  for(const [key,arr,n] of [['position',batch.p,3],['uv',batch.uv,2],['color',batch.c,3]])g.setAttribute(key,new T.Float32BufferAttribute(arr,n));
  g.computeVertexNormals();const mesh=new T.Mesh(g,mat);mesh.name=name;mesh.receiveShadow=true;return mesh;
}
export function planting(ground){
  const group=new T.Group(),trunks=new Builder(),foliage={p:[],uv:[],c:[]},farLeaves={p:[],uv:[],c:[]},border={p:[],uv:[],c:[]};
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
    for(let i=0;i<146;i++){
      const a=2*Math.PI*random(),v=random()*1.88-1,s=Math.sqrt(1-v*v),reach=r*s*(.62+.36*random());
      const cx=x+Math.cos(a)*reach,cz=z+Math.sin(a)*reach,cy=y+h*.69+v*h*(h>6?.32:.24);
      const w=h*(.25+.116*random()),ht=w*(.67+.31*random());
      const angle=a+.9+random(),tilt=w*(.12+.28*random()),value=.74+.25*random();
      spray(foliage,cx,cy-ht/2,cz,w,ht,angle,tilt,value);
      if(i%3===0)spray(farLeaves,cx,cy-ht*.57,cz,w*1.18,ht*1.14,angle,tilt,value);
    }
  }
  for(const ring of beds){
    const xs=ring.map(p=>p[0]),zs=ring.map(p=>p[1]);
    for(let z=Math.min(...zs);z<Math.max(...zs);z+=.78)for(let x=Math.min(...xs);x<Math.max(...xs);x+=.83){
      const cx=x+random()*.46,cz=z+random()*.43;if(!pointInRing(cx,cz,ring))continue;
      const h=.56+.55*random(),w=1.09+.53*random(),y=ground(cx,cz)+.256;
      for(let j=0;j<3;j++)spray(border,cx,y,cz,w,h,j*Math.PI/3+random()*.67,.21,.85+.31*random());
    }
  }
  const wood=new T.Mesh(trunks.geometry(),new T.MeshStandardMaterial({vertexColors:true,roughness:.94}));wood.castShadow=true;
  const mag=new URL('./magnolia.webp',import.meta.url).href;
  const near=new T.Group();near.add(leaves(foliage,mag,'Evergreen foliage'),leaves(border,new URL('./flower-border.webp',import.meta.url).href,'Herbaceous border'));
  const distant=leaves(farLeaves,mag,'Evergreen crowns at a distance');
  const lod=new T.LOD();lod.position.set(-2418,11,-1279);
  near.position.copy(lod.position).multiplyScalar(-1);distant.position.copy(near.position);
  lod.addLevel(near,0);lod.addLevel(distant,245,.14);group.add(wood,lod);
  return group;
}
const mix=(a,b,t)=>a+(b-a)*t;
