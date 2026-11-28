// Park-grown trees have wider crowns than pollarded street trees. Three irregular
// lobes per sampled canopy position, sharing one mesh per 400 m patch, keep
// groves legible outside the street-detail streamer's range.
import * as T from 'three';
import samples from './trees.json' with {type:'json'};
function crownGeometry(detail){
  const geometry=new T.IcosahedronGeometry(1,detail), p=geometry.getAttribute('position'), shades=[];
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const variation=.95+.10*Math.sin(x*9+z*13)*Math.cos(y*11);
    p.setXYZ(i,x*variation,y*(.96+.04*Math.sin(18*z)),z*variation);
    const s=.83+.16*y+.06*Math.sin(x*17+y*7);shades.push(s,s,s);
  }
  geometry.setAttribute('color',new T.Float32BufferAttribute(shades,3));return geometry;
}
export function createGroves(scene,ground){
  const groups=new Map(),crown=crownGeometry(1),distantCrown=crownGeometry(0),trunk=new T.CylinderGeometry(.65,1,1,5,1,true);
  const leafMat=new T.MeshStandardMaterial({roughness:1,vertexColors:true}),bark=new T.MeshStandardMaterial({color:0x806d58,roughness:1});
  // Sun flecks use a small fixed world-space texture. Its mipmaps average away
  // as the foliage becomes too small on screen, keeping the skyline steady.
  const side=64,bytes=new Uint8Array(side*side);let seed=27;
  for(let i=0;i<bytes.length;i++){seed=(Math.imul(1664525,seed)+1013904223)>>>0;bytes[i]=seed>>>24;}
  const grain=new T.DataTexture(bytes,side,side,T.RedFormat);
  grain.wrapS=grain.wrapT=T.RepeatWrapping;grain.generateMipmaps=true;grain.minFilter=T.LinearMipmapLinearFilter;grain.magFilter=T.LinearFilter;grain.needsUpdate=true;
  leafMat.onBeforeCompile=(s)=>{
    s.uniforms.leafNoise={value:grain};
    s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 leafSite;').replace('#include <begin_vertex>','#include <begin_vertex>\nleafSite=(instanceMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nuniform sampler2D leafNoise; varying vec3 leafSite;').replace('#include <color_fragment>',`#include <color_fragment>
      vec2 uv=(leafSite.xz+vec2(.46,.67)*leafSite.y);
      diffuseColor.rgb *= .68+.45*texture2D(leafNoise,uv*.11).r+.21*texture2D(leafNoise,uv*.029).r;`);
  };
  for(const tree of samples){
    const [,x,z,type]=tree;if(type===2)continue;
    const ix=Math.floor(x/400),iz=Math.floor(z/400),id=ix+','+iz;
    if(!groups.has(id))groups.set(id,{x:ix*400+200,z:iz*400+200,trees:[]});
    groups.get(id).trees.push(tree);
  }
  const o=new T.Object3D(),c=new T.Color(),palette=[0x4b6346,0x536948,0x3e5947,0x566849,0x4c6354,0x536d52];
  function build(tile,detailed){
    const g=new T.Group(),n=tile.trees.length;
    const layers=detailed?3:1;
    const crowns=new T.InstancedMesh(detailed?crown:distantCrown,leafMat,n*layers), trunks=detailed?new T.InstancedMesh(trunk,bark,n):null;
    function set(mesh,index,x,y,z,w,h,d,a){
      o.position.set(x,y,z);o.scale.set(w,h,d);o.rotation.y=a;o.updateMatrix();mesh.setMatrixAt(index,o.matrix);
    }
    for(const [i,[id,x,z,type,h]] of tile.trees.entries()){
      const y=ground(x,z),a=(id%359)*.137,r=h*(type===0?.47:.42);
      if(trunks)set(trunks,i,x,y+h*.27,z,h*.019,h*.55,h*.019,a);
      for(let j=0;j<layers;j++){
        const angle=a+j*2.4,scale=detailed?(j?.79:1):1.12, offset=j?.43:0, at=i*layers+j;
        set(crowns,at,x+Math.cos(angle)*r*offset,y+h*(detailed?(j?.61:.77):.705),z+Math.sin(angle)*r*offset,r*scale,h*(detailed?(j?.235:.252):.32),r*scale*.9,angle);
        c.setHex(palette[(id+type*3)%palette.length]).multiplyScalar(.95+((id+j*7)%13)/85);crowns.setColorAt(at,c);
      }
    }
    crowns.computeBoundingSphere();g.add(crowns);
    if(trunks){trunks.computeBoundingSphere();g.add(trunks);}
    scene.add(g);return g;
  }
  return {update(eye){
    for(const tile of groups.values()){
      const d=Math.hypot(eye.x-tile.x,eye.z-tile.z,Math.max(0,eye.y-400));
      const near=d<(tile.near?.visible?580:500);
      if(near&&!tile.near)tile.near=build(tile,true);
      if(!near&&d<1880&&!tile.far)tile.far=build(tile,false);
      if(tile.near)tile.near.visible=near;
      if(tile.far)tile.far.visible=!near&&d<2000;
    }
  }};
}
