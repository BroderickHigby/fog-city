import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { leafLook } from '../../src/render/leaf-look.ts';
import { cullInstances, passCullFor } from '../../src/render/pass-cull.ts';
import { noise2 } from '../art/noise.js';
import { bluffMargin } from '../city/point-lobos.mjs';
import { createConifers } from '../alamo-square/conifers.js';
import { createShrubKit } from '../landscape/shrub-kit.js';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { stream } from '../park-life/rig.mjs';
import { X, Y, Z } from './site.mjs';

// Sutro Heights on the landward side of Point Lobos Avenue. The stone cut,
// pockets of scrub and trees on the crest follow the NPS district survey,
// pp. 86, 113 (PDF numbering). The individual plants and fractures are illustrative.
// https://www.nps.gov/goga/learn/historyculture/upload/Sutro-Historic-District-CLR-1993.pdf
export function heightsPlants(ground) {
  const trees=[], shrubs=[], random=stream(1885);
  // Irregular stands, with openings in the grove. Keep the wind-bitten
  // crowns shorter on the exposed shoulder above the hairpin.
  // Wind-shaped trees above the turn frame the view from the stairs.
  for (const [x,z,height,crown,turn] of [
    [-10521,1872,11.7,15.3,1.2],[-10531,1888,8.3,12.4,3.9],[-10502,1862,11,15,5.7],
  ]) trees.push({x,y:ground(x,z)-.19,z,height,crown,turn,form:'cypress'});
  for (let i=0; i<340; i++) {
    const x=-10543+random()*173, z=1810+random()*234;
    const margin=bluffMargin(x,z);
    if (margin<15 || margin>70 || noise2(x/31,z/38)<-.16) continue;
    if (trees.some(t=>Math.hypot(t.x-x,t.z-z)<12)) continue;
    const height=7+random()*6+Math.min(5,(margin-15)*.27);
    trees.push({x,y:ground(x,z)-.19,z,height,form:'cypress',crown:height*(1.04+random()*.34),turn:i*2.39});
  }
  // Increase cover near the saddle where the steep road cut meets the walk.
  for (let i=0; i<1980; i++) {
    const near=i>=1400;
    const x=-10551+random()*(near?50:180),z=1815+random()*(near?88:232);
    const margin=bluffMargin(x,z);
    if (margin<1 || margin>29 || noise2(x/8,z/9,18)<-.14) continue;
    const size=.52+random()*1.8;
    if (margin>1.98*size) shrubs.push({x,y:ground(x,z)-size*.12,z,size});
  }
  return {trees, shrubs};
}

function grove(root,ground,low,scene) {
  const {trees,shrubs}=heightsPlants(ground);
  const textures={};
  if (typeof document!=='undefined') {
    const loader=new T.TextureLoader().setPath(CITY_ASSET_ROOT+'textures/vegetation/');
    textures.leaf=loader.load('leaf-atlas-conifer.webp');
    textures.leaf.colorSpace=T.SRGBColorSpace;
    textures.leaf.anisotropy=low?1:4;
    textures.bark=loader.load('bark-fibrous.webp');
    textures.bark.colorSpace=T.SRGBColorSpace;
    textures.bark.wrapS=textures.bark.wrapT=T.RepeatWrapping;
  }
  // The crowns at 80–120 m silhouette against open sky from the turn.
  const passCull=scene?.isScene ? passCullFor(scene) : null;
  const crowns=createConifers(trees,{shadows:!low,textures,passCull,nearRange:low?105:145});
  // As in Golden Gate Park, light reaches the back of the leaf sprays.
  const spray=crowns.group.children.find(m=>m.material.map && m.material.map===textures.leaf);
  if (spray) {
    spray.material.color.setHex(0xe9f5cc);
    leafLook(spray.material, {through:1.15});
  }
  const bushes=createShrubKit(low ? {near:5,mid:12,far:145} : {near:11,mid:28,far:230});
  if (passCull) bushes.root.addEventListener('childadded',({child})=>cullInstances(child,passCull));
  shrubs.forEach(({x,y,z,size},i)=>bushes.add('shrub-evergreen',x,y,z,i*2.4,[size,size*.76,size]));
  // Both kits place their instances in world space, under the local Baths group.
  const grove=new T.Group();
  grove.name='Sutro Heights · cypress and coastal scrub';
  crowns.group.name='Sutro Heights · cypresses';
  grove.position.set(-X,-Y,-Z);
  grove.add(crowns.group,bushes.root);
  root.add(grove);
  return camera=>{
    const eye=camera.position;
    crowns.update(eye);
    if (typeof document!=='undefined') bushes.update(eye.x,eye.z);
  };
}

function mesh(name,positions,colors,options) {
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.computeVertexNormals();
  const m=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true, roughness:1, ...options}));
  m.name=name;
  m.receiveShadow=true;
  return m;
}

// Slabs break out of the hillside in seams. Orient the long axis across
// the grade, bury each one in the mesh and darken the underside.
function rockCut(ground,low) {
  const random=stream(1894), xyz=[], colors=[];
  const cliff=new T.IcosahedronGeometry(1,1);
  const stone=cliff.attributes.position;
  const shades=[0x68635a,0x817366,0x6b6861,0x756658,0x615f58,0x857d6d].map(c=>new T.Color(c));
  for (let i=0; i<2300; i++) {
    const near=i>1940;
    const x=-10551+random()*(near?42:160), z=1837+random()*(near?62:212);
    const margin=bluffMargin(x,z);
    if (margin<1.45 || margin>25 || (!near && noise2(x/13,z/16,46)<-.07)) continue;
    const dx=ground(x+1,z)-ground(x-1,z), dz=ground(x,z+1)-ground(x,z-1);
    const grade=Math.hypot(dx,dz)*.5;
    if (grade<.34) continue;
    const a=Math.atan2(-dx,dz)+random()*1.12-.56, cs=Math.cos(a), sn=Math.sin(a);
    const w=Math.min(margin*.5, .62+random()*(near?2.57:4.18));
    const d=w*(.32+random()*.32), h=d*(.57+grade*.44);
    const y=ground(x,z)-Y;
    const phase=random()*6.28, shade=shades[i%shades.length];
    for (let j=0; j<stone.count; j++) {
      const u=stone.getX(j),v=stone.getY(j),r=stone.getZ(j);
      const crack=Math.sin(phase+5*u-7*v+3*r);
      const along=(u+.19*crack)*w, across=(r+.09*v+.18*crack)*d;
      xyz.push(x-X+cs*along-sn*across, y+h*(v+(.2+.48*Math.sin(phase))*u+.32*crack-.16),z-Z+sn*along+cs*across);
      const light=.69+.39*v+.19*crack;
      colors.push(shade.r*light,shade.g*light,shade.b*light);
    }
  }
  cliff.dispose();
  // The existing sandstone scan (art/land-scans.md), tiled in metres
  // along each fractured face. Neutralise the scan's warm cast.
  let map=null;
  if (typeof document!=='undefined') {
    map=new T.TextureLoader().load(new URL('../art/land-rock.webp',import.meta.url).href);
    map.colorSpace=T.SRGBColorSpace;
    map.wrapS=map.wrapT=T.RepeatWrapping;
    map.anisotropy=roleAnisotropy('ground',low?1:4);
  }
  const face=mesh('Sutro Heights · rock cut',xyz,colors,{map});
  const n=face.geometry.attributes.normal, uv=[];
  for(let i=0;i<n.count;i++) {
    const x=xyz[i*3], y=xyz[i*3+1], z=xyz[i*3+2];
    const u=Math.abs(n.getX(i))>Math.abs(n.getZ(i)) ? z : x;
    const v=Math.abs(n.getY(i))>.68 ? (u===z?x:z) : y;
    uv.push(u*.33, v*.46-.135*u);
  }
  face.geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  if (map) face.material.color.setRGB(1/.644,1/.362,1/.179);
  face.castShadow=!low;
  return face;
}

// Wind-swept grass in narrow drifts immediately above the walk.
function tufts(ground) {
  const random=stream(1891),xyz=[],colors=[];
  for (let i=0;i<11400;i++) {
    const near=i>9400;
    const x=-10551+random()*(near?26:155), z=1828+random()*(near?78:220);
    const m=bluffMargin(x,z);
    if(m<1.18 || m>12 || noise2(x*.3,z*.28)<-.15) continue;
    const h=.21+random()*.28, y=ground(x,z)-Y-.07;
    const tint=new T.Color(i%3 ? 0xa69d59 : 0xdab36f);
    for(let j=0;j<9;j++) {
      const angle=j*2.4,dx=Math.cos(angle)*h,dz=Math.sin(angle)*h;
      const spread=.36+.55*random(), rise=.95-.63*spread+.42*random();
      xyz.push(x-X+dx*.12-dz*.065,y,z-Z+dz*.12+dx*.065,
               x-X+dx*.12+dz*.065,y,z-Z+dz*.12-dx*.065,
               x-X+dx*spread+h*.31,y+h*rise,z-Z+dz*spread);
      colors.push(.055,.05,.015,.08,.075,.025,tint.r,tint.g,tint.b);
    }
  }
  return mesh('Sutro Heights · roadside grass',xyz,colors,{side:T.DoubleSide});
}

export function addHeights(root,ground,low,scene) {
  root.add(rockCut(ground,low));
  if(!low) root.add(tufts(ground));
  return grove(root,ground,low,scene);
}
