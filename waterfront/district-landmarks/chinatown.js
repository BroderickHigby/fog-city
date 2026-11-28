import * as T from 'three';
import {SculptureKit} from '../public-art/sculpture-kit.js';
import {BAZAARS,GRANT_HEADING} from './sites.mjs';
import californiaPhoto from './surfaces/sing-chong-california.webp';
import grantPhoto from './surfaces/sing-chong-grant.webp';
import masonryPhoto from './surfaces/sing-fat-grant.webp';
import tabletPhoto from './surfaces/dragon-gate-plaque.webp';
import sources from './surfaces/sources.json';

function photograph(url) {
  const map=new T.TextureLoader().load(url);
  map.colorSpace=T.SRGBColorSpace;
  return new T.MeshStandardMaterial({map,roughness:.85});
}
export function addDragonGateTablet(model) {
  const face=new T.Mesh(new T.PlaneGeometry(2.30,.60),photograph(tabletPhoto));
  face.position.set(0,7.571875,-.544);
  face.rotation.y=Math.PI;
  face.name='Photographed Dragon Gate inscription';
  face.userData.attribution=sources.find(s=>s.surface==='dragon-gate-plaque');
  model.add(face);
}

function pavilionRoof(kit,y,rise,radius,colors) {
  const rings=[[1,0],[1,.14],[.76,.24],[.49,rise*.38],[.13,rise]];
  const positions=[],indices=[];
  const edge=10;
  for(const [r,h] of rings) for(let side=0;side<4;side++) for(let i=0;i<edge;i++){
    const t=i*2/edge-1, a=side*Math.PI/2, x=t*radius*r,z=radius*r;
    const curl=Math.pow(Math.abs(t),3.5)*r*r*radius*.24;
    positions.push(x*Math.cos(a)+z*Math.sin(a),y+h+curl,z*Math.cos(a)-x*Math.sin(a));
  }
  for(let k=0;k<rings.length-1;k++)for(let i=0;i<4*edge;i++){
    const a=k*4*edge+i,b=k*4*edge+(i+1)%(4*edge),c=a+4*edge,d=b+4*edge;
    indices.push(a,b,c,b,d,c);
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(positions,3));g.setIndex(indices);g.computeVertexNormals();kit.add(g,colors.tile);
  for(let side=0;side<4;side++){
    const a=side*Math.PI/2,pts=[];
    for(let i=0;i<=edge;i++){
      const t=i*2/edge-1, x=t*radius,z=radius;
      pts.push([x*Math.cos(a)+z*Math.sin(a),y+.13+Math.pow(Math.abs(t),3.5)*radius*.24,z*Math.cos(a)-x*Math.sin(a)]);
    }
    kit.tube(pts,.063,colors.ridge);
  }
}

function tower(site,north) {
  const kit=new SculptureKit(), colors=north
    ? {tile:0x305050,ridge:0x807052,post:0x704738}
    : {tile:0x34584e,ridge:0xb34c34,post:0x8e3a28};
  const tiers=north ? [[.45,3.4,1.55],[3.25,2.80,1.5],[5.95,2.28,1.67]] : [[.25,3.52,1.52],[2.58,2.93,1.52],[4.85,2.35,1.46],[7.0,1.70,1.5]];
  for(const [y,r,h] of tiers){
    kit.box([0,y-.11,0],[r*1.6,.27,r*1.6],colors.post);
    pavilionRoof(kit,y,h,r,colors);
    const half=r*.52;
    for(const x of [-half,half])for(const z of [-half,half])kit.box([x,y+1.50,z],[.17,2.18,.17],colors.post);
    for(const s of [-1,1]){
      kit.box([0,y+.76,s*half],[2*half,.11,.09],colors.ridge);
      kit.box([s*half,y+.76,0],[.09,.11,2*half],colors.ridge);
    }
  }
  const last=tiers.at(-1),peak=last[0]+last[2];
  if(!north){
    kit.add(new T.CylinderGeometry(.21,.83,1.64,8),0xc59c5a,[0,peak+.80,0]);
    kit.rod([0,peak+1.5,0],[0,site.crown,0],.11,0xb37d3d,.04);
    kit.ellipsoid([0,site.crown-.26,0],[.18,.20,.18],0xc3904c);
  } else kit.rod([0,peak,0],[0,peak+.70,0],.13,colors.ridge,.04);
  return kit.finish();
}

// A frontage runs from the photograph's left edge to its right edge. Distance along
// the street also positions its shop bays on the local, sloping sidewalk.
function face(parent,kit,a,b,roof,ground,material,style,offset=.17) {
  const dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz),ux=dx/length,uz=dz/length;
  const nx=-uz,nz=ux;
  const base=ground((a[0]+b[0])/2,(a[1]+b[1])/2)+3.82;
  const panel=new T.PlaneGeometry(length,roof-base);
  const m=new T.Mesh(panel,material),yaw=Math.atan2(nx,nz);
  m.rotation.y=yaw;
  m.position.set((a[0]+b[0])/2+nx*offset,(base+roof)/2,(a[1]+b[1])/2+nz*offset);
  parent.add(m);
  const place=(t,h,projection)=>[a[0]+t*dx+nx*projection,h,a[1]+t*dz+nz*projection];
  kit.box(place(.5,roof+.08,.16),[length,.32,.45],style.trim,[0,yaw,0]);
  const count=Math.max(1,Math.round(length/3.25)),pitch=length/count;
  for(let i=0;i<count;i++){
    const u=(i+.5)/count,p=place(u,0,.22),g=ground(p[0],p[2]),h=base-g;
    if(h>.7){
      kit.box(place(u,g+h*.48,.22),[pitch-.28,h*.92,.14],style.window,[0,yaw,0]);
      kit.box(place(u,g+h*.49,.33),[.09,h*.94,.07],style.trim,[0,yaw,0]);
      kit.box(place(u,g+h*.76,.33),[pitch-.25,.09,.07],style.trim,[0,yaw,0]);
    }
    kit.box(place(u,base+.02,.61),[pitch+.015,.16,.99],style.awning,[-.09,yaw,0]);
    kit.box(place(u,base-.21,1.06),[pitch+.015,.40,.09],style.awning,[0,yaw,0]);
  }
}

export function addBazaars(parent,ground,records,vertexMaterial) {
  const meshes=[];
  for(const site of BAZAARS) {
    const north=site.site==='sing-chong',record=records.find(b=>b.id===site.id);
    if(!record)continue;
    const group=new T.Group();group.name=north?'Sing Chong Building':'Sing Fat Building';parent.add(group);
    const k=new SculptureKit(),style={wall:north?0xd0ab75:0xad8468,trim:north?0x725c49:0x6a7056,window:0x353a37,awning:north?0x994739:0xa3393c};
    const poly=record.footprint,shape=new T.Shape(poly.map(([x,z])=>new T.Vector2(x,-z)));
    const body=new T.ExtrudeGeometry(shape,{depth:site.roof-23,bevelEnabled:false,curveSegments:1});
    k.add(body,style.wall,[0,23,0],[-Math.PI/2,0,0]);
    if(north){
      face(group,k,poly[7],poly[8],site.roof,ground,photograph(californiaPhoto),style);
      face(group,k,poly[8],poly[9],site.roof,ground,photograph(grantPhoto),style);
    } else {
      const masonry=photograph(masonryPhoto);
      face(group,k,poly[1],poly[2],site.roof,ground,masonry,style);
      face(group,k,poly[2],poly[3],site.roof,ground,masonry,style);
      face(group,k,poly[4],poly[5],site.roof,ground,masonry,style);
      face(group,k,poly[7],poly[0],site.roof,ground,masonry,style);
    }
    const walls=new T.Mesh(k.finish(),vertexMaterial);walls.name='Masonry and storefronts';group.add(walls);
    const crown=new T.Mesh(tower(site,north),vertexMaterial);crown.name='Corner rooftop pavilion';
    crown.position.set(site.x,site.roof,site.z);crown.rotation.y=GRANT_HEADING;group.add(crown);
    group.userData.attribution=sources.filter(s=>s.site===site.site);
    meshes.push(group);
  }
  return meshes;
}
