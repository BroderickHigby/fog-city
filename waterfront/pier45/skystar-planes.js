// The operator's daylight photographs show open, forked deciduous crowns,
// mottled pale limbs, and deep individual square openings in the curbside paving.
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {Builder,rgb} from '../marina-landmarks/geometry.js';
import {skyStarTrees} from './skystar-trees.mjs';

const tau = 2*Math.PI;
const point = (x,y,z) => new T.Vector3(x,y,z);
const up = point(0,1,0);
const barkColors = ['#807863','#aaa28b','#b8b39d','#938a72','#c3bba2'].map(c=>new T.Color(c));
const leafColors = ['#d8c180','#d4d398','#bfc88c','#e2bc83','#d7cfac','#c9cf91'].map(c=>new T.Color(c));

export function planeSprayTexture() {
  if (typeof document === 'undefined') return undefined;
  const map=new T.TextureLoader().load(new URL('./skystar-plane-spray.webp',import.meta.url).href);
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
  return map;
}

export function wharfPlanePrototype(far) {
  const timber = [], leaves = [];
  let seed=63007;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  // Use the same fork skeleton for both distance tiers. Survey diameter and
  // height scale it separately in the instanced street-tree renderer.
  function limb(a,b,base,tip,thickness=6) {
    const axis=b.clone().sub(a);
    const geom=new T.CylinderGeometry(tip,base,axis.length(),far?4:thickness,far||base<.065?1:2,true);
    geom.applyQuaternion(new T.Quaternion().setFromUnitVectors(up,axis.normalize()));
    geom.translate((a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2);
    const pos=geom.getAttribute('position'), tint=[];
    for(let i=0;i<pos.count;i++) {
      const phase=pos.getY(i)*4.2+pos.getZ(i)*13+pos.getX(i)*9;
      const c=barkColors[Math.min(4,Math.floor((Math.sin(phase)*.5+.5)*5))];
      tint.push(c.r,c.g,c.b);
    }
    geom.setAttribute('color',new T.Float32BufferAttribute(tint,3));
    timber.push(geom);
  }
  const collar=point(-.01,1.22,.08),fork=point(.13,2.20,.015);
  limb(point(0,-.15,0),collar,.18,.15,11);limb(collar,fork,.15,.125,10);
  const sprays=[];
  for(let i=0;i<8;i++) {
    const az=i*2.39996+.25*random(), edge=i%3!==0;
    const reach=edge?2.5+random()*.76:.75+random()*.50;
    const top=edge?3.68+random()*.83:5.17+random()*.56;
    const start=point(.10,1.85+random()*.76,.04);
    const knee=point(Math.cos(az-.18)*reach*.31,top*.77,Math.sin(az-.18)*reach*.31);
    const knuckle=point(Math.cos(az+.08)*reach*.79,top,Math.sin(az+.08)*reach*.79);
    limb(start,knee,.105,.071);limb(knee,knuckle,.073,.045);
    const upright=point(knee.x+Math.cos(az+.72)*.58,knee.y+1.17,knee.z+Math.sin(az+.72)*.58);
    limb(knee,upright,.044,.022);
    for(const swing of [-.72,.55]){
      const tip=point(upright.x+.72*Math.cos(az+swing),upright.y+.78+random()*.56,upright.z+.72*Math.sin(az+swing));
      if(!far)limb(upright,tip,.023,.007,4);
      sprays.push(tip);
    }
    for(let j=0;j<3;j++) {
      const dir=az+(j-1)*.88, len=.62+random()*.44;
      const end=point(knuckle.x+Math.cos(dir)*len,knuckle.y+.36+random()*.64,knuckle.z+Math.sin(dir)*len);
      if(!far || j===1)limb(knuckle,end,.043,.014);
      for(let k=0;k<2;k++) {
        const da=dir+(k-.5)*1.48;
        const limbEnd=point(end.x+.44*Math.cos(da),end.y+.24+random()*.35,end.z+.44*Math.sin(da));
        if(!far)limb(end,limbEnd,.015,.004,3);
        sprays.push(limbEnd,knuckle.clone().lerp(end,.56+.28*random()));
      }
    }
  }
  for(let i=0;i<(far?72:500);i++) {
    const tip=sprays[(i*37)%sprays.length], angle=random()*tau;
    const width=(far?1.48:.92)*(.71+random()*.59);
    const leaf=new T.PlaneGeometry(width,width*(.70+.52*random()));
    leaf.rotateX((random()-.5)*1.45);leaf.rotateY(angle);
    const x=tip.x+(random()-.5)*.91,y=tip.y+(random()-.5)*.91,z=tip.z+(random()-.5)*.91;
    leaf.translate(x,y,z);
    const tint=leafColors[Math.floor(random()*leafColors.length)].clone().multiplyScalar(.95+random()*.56);
    const colors=[],normals=leaf.getAttribute('normal');
    const radial=point(x*.65,(y-4.6)*.55+.45,z*.65).normalize();
    for(let k=0;k<4;k++){
      const n=point(normals.getX(k),normals.getY(k),normals.getZ(k)).lerp(radial,.70).normalize();
      normals.setXYZ(k,n.x,n.y,n.z);colors.push(tint.r,tint.g,tint.b);
    }
    leaf.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    leaves.push(leaf);
  }
  const bark=mergeGeometries(timber), canopy=mergeGeometries(leaves);
  for(const part of [...timber,...leaves])part.dispose();
  canopy.computeBoundingBox();const size=canopy.boundingBox.getSize(new T.Vector3());
  const radialScale=7.2/Math.max(size.x,size.z), yScale=6.6/canopy.boundingBox.max.y;
  for(const g of [bark,canopy]){g.scale(radialScale,yScale,radialScale);g.computeBoundingBox();g.computeBoundingSphere();}
  return {bark,leaves:canopy};
}

export function skyStarTreeWells(ground) {
  const mesh=new Builder(), originX=-1735, originZ=-1467;
  const shade=[],uv=[];
  const rim=rgb('#aca89d'), earth=rgb('#756a54'), edge=rgb('#8d8270');
  for(const [id,x,z,,diameter] of skyStarTrees){
    const onCurb=id>=135177, angle=onCurb?-.158:.045;
    const c=Math.cos(angle),s=Math.sin(angle);
    const point=(u,v)=>{
      const wx=x+u*c-v*s, wz=z+u*s+v*c;
      return [wx-originX,ground(wx,wz)+.045,wz-originZ];
    };
    const corners=r=>[point(-r,-r),point(r,-r),point(r,r),point(-r,r)];
    const outer=corners(onCurb?.83:.65),inner=corners(onCurb?.73:.55);
    for(let i=0;i<4;i++){
      const j=(i+1)%4;
      mesh.quadFacing(outer[i],outer[j],inner[j],inner[i],i%2?rim:edge,[0,1,0]);
    }
    mesh.quadFacing(...inner,earth,[0,1,0]);
    const reach=diameter*.48;
    for(const [u,v] of [[-1,-1],[-1,1],[1,1],[-1,-1],[1,1],[1,-1]]) {
      const [sx,y,sz]=point(u*reach,v*reach);
      shade.push(sx,y+.012,sz);uv.push((1+u)*.5,(1+v)*.5);
    }
  }
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.99,polygonOffset:true,polygonOffsetFactor:-3,polygonOffsetUnits:-3});
  const out=new T.Mesh(mesh.geometry(),material);
  out.name='Jefferson plane tree pavement cutouts';out.position.set(originX,0,originZ);out.receiveShadow=true;
  // Diffuse contact under the foliage, strongest around the planted trunk.
  const pixels=new Uint8Array(64*64*4);
  for(let v=0;v<64;v++)for(let u=0;u<64;u++){
    const x=(u-31.5)/31.5,z=(v-31.5)/31.5,r=x*x+z*z,offset=(v*64+u)*4;
    pixels[offset]=pixels[offset+1]=pixels[offset+2]=255;
    const uneven=1+.11*Math.sin(x*9+z*14)*Math.cos(x*12-z*14);
    pixels[offset+3]=Math.round(255*Math.max(0,1-r)**2*(.11*uneven+.14*Math.exp(-r*19)));
  }
  const texture=new T.DataTexture(pixels,64,64);texture.magFilter=T.LinearFilter;texture.minFilter=T.LinearMipmapLinearFilter;texture.generateMipmaps=true;texture.needsUpdate=true;
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(shade,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  const shadeMesh=new T.Mesh(g,new T.MeshBasicMaterial({color:0x403b30,map:texture,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-3}));
  shadeMesh.name='Plane tree contact shadows';out.add(shadeMesh);
  return out;
}
