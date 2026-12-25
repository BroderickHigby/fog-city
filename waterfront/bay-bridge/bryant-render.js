import * as T from 'three';
import { heightOnField } from '../../src/sim/world.ts';
import { regradeGround, regradePavement } from '../marine-drive/render.js';
import { Builder } from '../south-waterfront/models.js';
import { levelSource } from '../road-level/index.mjs';
import { bryantSource, bryantWall } from './bryant-grade.mjs';

// Registered 2025 SF RGB aerial, clipped to the planted bank between Bryant and the
// freeway ramp. Build only the narrow mesh beneath its alpha silhouette, on the exact
// one-metre terrain triangles rather than projecting it over the road and retaining wall.
const bankBounds = [137.17, 1045.0, 321.67, 1244.0];
const bankOutline = [[137.67,1243.67],[151.0,1227.0],[168.67,1208.67],[183.33,1190.0],[193.67,1175.67],[200.67,1163.33],[206.33,1149.33],[210.67,1131.67],[211.0,1117.67],[213.33,1116.0],[226.67,1106.0],[241.33,1096.67],[251.33,1089.0],[261.67,1081.0],[271.67,1071.67],[285.67,1059.67],[293.67,1051.0],[297.33,1045.67],[317.67,1045.67],[321.0,1050.0],[313.33,1056.67],[306.0,1063.33],[299.33,1070.0],[291.67,1077.0],[284.67,1083.67],[276.67,1091.33],[269.0,1098.67],[262.0,1106.33],[255.0,1114.0],[248.0,1122.33],[241.67,1129.67],[234.33,1138.67],[227.0,1148.33],[219.33,1158.0],[212.0,1167.0],[205.0,1177.33],[198.33,1186.33],[190.33,1196.0],[183.0,1206.0],[174.0,1216.33],[164.33,1228.0],[151.33,1243.0],[151.0,1243.67]];
function plantedBank(ground) {
  const [x0,z0,x1,z1]=bankBounds,positions=[],uvs=[],colors=[],indices=[],ids=new Map();
  function vertex(x,z) {
    const key=x+z*1024;
    if(ids.has(key))return ids.get(key);
    const i=positions.length/3;
    positions.push(x,heightOnField(ground,x,z)+.055,z);
    uvs.push((x-x0)/(x1-x0),1-(z-z0)/(z1-z0));
    colors.push(1,1,1);ids.set(key,i);return i;
  }
  for(let z=Math.floor(z0);z<Math.ceil(z1);z++) {
    const intersections=[];
    for(let j=0;j<bankOutline.length;j++) {
      const a=bankOutline[j],b=bankOutline[(j+1)%bankOutline.length];
      if((a[1]>z+.5)!==(b[1]>z+.5))intersections.push(a[0]+(b[0]-a[0])*(z+.5-a[1])/(b[1]-a[1]));
    }
    if(!intersections.length)continue;
    for(let x=Math.floor(Math.min(...intersections))-2;x<Math.ceil(Math.max(...intersections))+2;x++) {
      const a=vertex(x,z),b=vertex(x,z+1),c=vertex(x+1,z),d=vertex(x+1,z+1);
      indices.push(a,b,c,d,c,b);
      // Low straw tufts break the silhouette of the dry bank seen from the upper street.
      // Texture alpha also clips every tuft along the outline. The gravel apron stays open.
      const noise=(Math.imul(x*439+z*977,0x45d9f3b)>>>0)/4294967296;
      if(z>1113 && x>Math.min(...intersections)+1 && x<Math.max(...intersections)-1 && noise<.25) {
        const px=x+.2+noise, pz=z+.75-noise, py=heightOnField(ground,px,pz)+.055;
        for(let blade=0;blade<5;blade++) {
          const angle=blade*2.399+noise*14,dx=Math.cos(angle),dz=Math.sin(angle),j=positions.length/3;
          const rise=.15+.09*Math.cos(blade+px),lean=.16+noise;
          positions.push(px-.036*dz,py,pz+.036*dx,px+.036*dz,py,pz-.036*dx,px+dx*lean,py+rise,pz+dz*lean);
          for(let k=0;k<3;k++)uvs.push((px-x0)/(x1-x0),1-(pz-z0)/(z1-z0));
          colors.push(.77,.75,.64,.77,.75,.64,1.38,1.28,.94);
          indices.push(j,j+1,j+2);
        }
      }
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.setIndex(indices);
  g.computeVertexNormals();g.computeBoundingSphere();
  const map=new T.TextureLoader().load(new URL('./bryant-bank.webp',import.meta.url).href);
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
  const mat=new T.MeshStandardMaterial({name:'Bryant planted highway cut',map,alphaTest:.5,roughness:1,vertexColors:true,side:T.DoubleSide});
  mat.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 bankMetres;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nbankMetres=(modelMatrix*vec4(transformed,1.)).xyz;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 bankMetres;')
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec2 p=vec2(bankMetres.x*.72+bankMetres.y*.65,bankMetres.z)*29.;
        vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
        vec4 h=fract(sin(dot(i,vec2(31.979,49.385))+vec4(0.,31.979,49.385,81.364))*8354.761);
        float grain=mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y)-.5;
        diffuseColor.rgb*=1.+.29*grain*(1.-smoothstep(.35,1.6,length(fwidth(p))));
      `);
  };
  const mesh=new T.Mesh(g,mat);mesh.name='Bryant planted highway cut';mesh.receiveShadow=true;return mesh;
}

export function correctBryantTile(id,root,ground) {
  if (id !== 't0_2') return;
  const survey = bryantSource(ground), level = levelSource(ground);
  if (!survey && !level) return;
  root.updateMatrixWorld(true);
  if (!level) root.traverse(mesh => { // (or all of the tile in one step: prepareTelegraphMesh)
    if (!mesh.isMesh) return;
    const layer = mesh.material?.name;
    if (layer === 'ground') regradeGround(mesh,survey.original,ground,survey.changed);
    if (layer === 'road' || layer === 'freeway') regradePavement(mesh,(x,z) => {
      if (x<115 || x>378 || z<1010 || z>1280) return null;
      return {base:heightOnField(survey.original,x,z),graded:heightOnField(ground,x,z)};
    });
  });
  const b=new Builder();
  const concrete=[.36,.345,.316], cap=[.45,.435,.40], walkway=[.33,.32,.304];
  const steel=[.14,.17,.17],joint=[.21,.21,.20],base=[.28,.275,.26];
  const at=(xz,y)=>[xz[0],y,xz[1]];
  for (let i=1;i<bryantWall.length;i++) {
    const a=bryantWall[i-1],c=bryantWall[i];
    const al=heightOnField(ground,...a.toe),cl=heightOnField(ground,...c.toe);
    // Concrete stem, curb and top walk are closed faces. The earth break is completely
    // behind the face, so an oblique view down Delancey cannot reveal its triangulation.
    b.quad(at(a.edge,al-.35),at(c.edge,cl-.35),at(c.edge,c.high+.15),at(a.edge,a.high+.15),concrete);
    b.quad(at(a.edge,al+.17),at(c.edge,cl+.17),at(c.toe,cl+.14),at(a.toe,al+.14),cap);
    b.quad(at(a.toe,al+.14),at(c.toe,cl+.14),at(c.toe,cl-.12),at(a.toe,al-.12),base);
    b.quad(at(a.back,a.high+.18),at(c.back,c.high+.18),at(c.edge,c.high+.16),at(a.edge,a.high+.16),walkway);
    b.quad(at(a.back,a.high-.16),at(c.back,c.high-.16),at(c.back,c.high+.18),at(a.back,a.high+.18),cap);
    // SF Planning photo 11 shows an open metal railing and square posts above the walk.
    for(const h of [.35,.56,.77,.98,1.20])
      b.beam(at(a.inner,a.high+h),at(c.inner,c.high+h),h>1?.063:.032,h>1?.065:.032,steel);
    const [x,z]=a.inner;
    if(Math.abs(a.s%3)<.001) b.box(x,a.high+.14,z,.09,1.07,.09,0,steel);
    if(Math.abs(a.s%6)<.001) {
      const f=.011,vec=[c.edge[0]-a.edge[0],c.edge[1]-a.edge[1]];
      const len=Math.hypot(...vec),normal=[vec[1]/len,-vec[0]/len];
      const j=(d,h)=>[a.edge[0]+d*vec[0]/len+.009*normal[0],h,a.edge[1]+d*vec[1]/len+.009*normal[1]];
      b.quad(j(-f,al+.17),j(f,al+.17),j(f,a.high+.14),j(-f,a.high+.14),joint);
    }
  }
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.96,side:T.DoubleSide});
  material.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 bryantPosition;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nbryantPosition=(modelMatrix*vec4(transformed,1.)).xyz;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
      varying vec3 bryantPosition;
      float concreteGrain(vec2 p) {
        vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        vec4 h=fract(sin(dot(i,vec2(36.197,51.823))+vec4(0.,36.197,51.823,88.020))*14753.156);
        return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y)-.5;
      }`).replace('#include <color_fragment>',`#include <color_fragment>
      vec2 p=vec2(bryantPosition.z-bryantPosition.x,bryantPosition.y);
      float wide=.115*concreteGrain(p*vec2(.28,.53))+.05*concreteGrain(p*vec2(1.6,.38));
      float pore=.08*concreteGrain(p*28.)*(1.-smoothstep(.008,.035,length(fwidth(p))));
      diffuseColor.rgb*=1.+wide+pore;
      `);
  };
  const mesh=new T.Mesh(b.geometry().applyMatrix4(root.matrixWorld.clone().invert()),material);
  mesh.name='Bryant Street retaining wall'; mesh.castShadow=true; mesh.receiveShadow=true;
  const bank=plantedBank(ground);
  bank.geometry.applyMatrix4(root.matrixWorld.clone().invert());
  root.add(mesh,bank);
}
