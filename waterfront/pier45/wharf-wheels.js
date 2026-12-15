// Centres and axes from San Francisco's 2025 8 cm orthophoto. The March 2026
// Jefferson/Taylor photograph shows both landmarks on the same street sightline.
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {Builder,rgb} from '../marina-landmarks/geometry.js';
import {observationWheel,wheelMaterials} from './skystar-wheel.js';

export const SIGN = {x:-1937.98,z:-1423.65,heading:-Math.atan2(.565,.825)};
// The center is registered to the loading platform; the upper rim is displaced in the orthophoto.
export const WHEEL = {x:-1740.4,z:-1472.4,heading:-.037};
const silver=rgb('#aeb6ba');
const tau=2*Math.PI;

function finish(builder,group,name) {
  const obj=new T.Mesh(builder.geometry(),new T.MeshStandardMaterial({vertexColors:true,roughness:.77}));
  obj.name=name;obj.receiveShadow=obj.castShadow=true;group.add(obj);
  return obj;
}
function texture(material,url) {
  if(material.transparent)material.visible=false;
  if(typeof document==='undefined')return;
  new T.TextureLoader().load(url,t=>{
    t.colorSpace=T.SRGBColorSpace;t.anisotropy=roleAnisotropy('prop',8);
    material.map=t;material.visible=true;material.needsUpdate=true;
  });
}
function place(scene,site,ground) {
  const group=new T.Group();
  group.position.set(site.x,ground(site.x,site.z)+.14,site.z);
  group.rotation.y=site.heading;scene.add(group);return group;
}
function crabSign(group,near) {
  group.name='Fisherman’s Wharf crab wheel';
  const b=new Builder(),iron=rgb('#58625d'),bronze=rgb('#68574a'),rope=rgb('#776856'),wood=rgb('#584c40');
  for(const [x,z,h] of [[-.28,0,7.92],[.09,-.15,8.48],[.29,.10,7.56]])b.cylinder(x,0,z,.24,h,wood,12);
  b.cylinder(0,.09,0,.54,7.29,rope,24);
  // Model only the coarse rope courses. The post is a fraction of a pixel from the bay.
  for(let y=.13;near&&y<7.39;y+=.128)b.cylinder(0,y,0,.55,.052,bronze,20);
  const center=5.18;const at=(a,r,z)=>[Math.cos(a)*r,center+Math.sin(a)*r,z];
  const D=64;
  for(const z of [-.65,.65]){
    const depth=z>0?1:-1;
    for(let i=0;i<D;i++){
      const a=i*tau/D,c=(i+1)*tau/D;
      b.quadFacing(at(a,2.05,z),at(c,2.05,z),at(c,2.24,z),at(a,2.24,z),iron,[0,0,depth]);
      b.quadFacing(at(a,2.24,z),at(c,2.24,z),at(c,2.24,z-.10*depth),at(a,2.24,z-.10*depth),silver,[Math.cos(a),Math.sin(a),0]);
    }
    for(let i=0;i<12;i++){
      const a=i*tau/12;b.rod(at(a,1.75,z),at(a,2.45,z),.065,bronze,8);
      b.rod(at(a,2.44,z),at(a,2.65,z),.078,wood,8);
    }
  }
  finish(b,group,'Spoked double helm and rope-wrapped pilings');
  const mat=new T.MeshStandardMaterial({color:0xffffff,roughness:.88});
  texture(mat,new URL('./crab-sign.webp',import.meta.url).href);
  const disk=new T.CircleGeometry(1.79,64);
  for(const dir of [-1,1]){
    const m=new T.Mesh(disk,mat);m.position.set(0,center,dir*.734);
    m.rotation.y=dir===1?0:Math.PI;group.add(m);
  }
}
export function addWharfWheels(scene,ground) {
  const sign=place(scene,SIGN,ground),wheel=place(scene,WHEEL,ground);
  const materials=wheelMaterials();
  function levels(parent,build,range){
    const close=new T.Group(),far=new T.Group();parent.add(close,far);
    const nearModel=build(close,true),farModel=build(far,false);far.visible=false;
    return (eye,lit)=>{
      const detailed=parent.position.distanceTo(eye)<range*(close.visible?1.12:1);
      close.visible=detailed;far.visible=!detailed;
      nearModel?.setLit(lit);farModel?.setLit(lit);
    };
  }
  const updateSign=levels(sign,crabSign,160);
  const updateRide=levels(wheel,(level,near)=>observationWheel(level,near,materials),275);
  const signPost={x:SIGN.x,z:SIGN.z,r:.54};
  return {sign,wheel,update(eye,night=0){
    materials.lights.opacity=T.MathUtils.clamp(night,0,1);
    updateSign(eye);updateRide(eye,night>.005);
  },nearby(point){
    return Math.abs(point.x-SIGN.x)<7&&Math.abs(point.z-SIGN.z)<7?[signPost]:[];
  }};
}
