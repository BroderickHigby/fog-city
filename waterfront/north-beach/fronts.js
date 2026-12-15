import * as THREE from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import bookstoreImage from './city-lights.webp';
import cafeImage from './vesuvio.webp';
import corniceImage from './vesuvio-cornice.webp';
import corniceProfile from './cornice-profile.json';
import sources from './sources.json';
import { AIR_LITE } from '../air-perf/lite.js';
import { mergeStaticChildren } from '../air-perf/merge.js';

// Across Jack Kerouac Alley. The street edges and roof elevations correspond to
// the shipped Columbus Avenue colliders. Each UV section retains its position
// within the rectified photograph as glazing steps back and molding projects.
const buildings = [
  {name:'City Lights Booksellers', asset:'city-lights.webp', image:bookstoreImage,
    left:[-1124.58,-231.27], right:[-1142.63,-247.02], bottom:[19.69,21.21], roof:[31.95,31.95],
    bands:[[0,.435,.36],[.435,.477,.48],[.477,.551,.49],[.551,.94,.25],[.94,1,.44]],
    edge:'#b17a63'},
  {name:'Vesuvio Cafe', asset:'vesuvio.webp', image:cafeImage,
    left:[-1106.08,-215.77], right:[-1118.55,-225.94], bottom:[17.68,18.97], roof:[29.07,29.56],
    bands:[[0,.36,.30],[.36,.393,.46],[.393,.53,.34],[.53,.555,.50],[.555,.96,.30],[.96,1,.59]],
    edge:'#bcad89', bay:true},
];

function meshSection(parent, material, width, b, u0, u1, v0, v1, d0, d1) {
  const geo=new THREE.BufferGeometry();
  const vertices=[];
  for(const [u,v,d] of [[u0,v0,d0],[u1,v0,d1],[u1,v1,d1],[u0,v1,d0]]) {
    const floor=THREE.MathUtils.lerp(...b.bottom,u), roof=THREE.MathUtils.lerp(...b.roof,u);
    vertices.push(u*width,THREE.MathUtils.lerp(floor,roof,v),d);
  }
  geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute([u0,v0,u1,v0,u1,v1,u0,v1],2));
  geo.setIndex([0,1,2,0,2,3]);
  geo.computeVertexNormals();
  parent.add(new THREE.Mesh(geo,material));
}

// Fold the photograph across the cafe's projecting window bay. Faces between
// bands cover the reveals so oblique curb views don't look through the wall.
export function addNorthBeachFronts(scene) {
  for(const b of buildings) {
    const root=new THREE.Group(), dx=b.right[0]-b.left[0], dz=b.right[1]-b.left[1];
    const width=Math.hypot(dx,dz);
    root.name=b.name;
    root.position.set(b.left[0],0,b.left[1]);
    root.rotation.y=Math.atan2(-dz,dx);
    root.userData.attribution=sources.filter(source=>source.asset===b.asset);
    const map=new THREE.TextureLoader().load(b.image);
    map.colorSpace=THREE.SRGBColorSpace;
    map.anisotropy=roleAnisotropy('facade',8);
    const face=new THREE.MeshStandardMaterial({map,emissiveMap:map,emissive:0xffffff,emissiveIntensity:.21,roughness:.83});
    const edge=new THREE.MeshStandardMaterial({color:b.edge,roughness:.89,side:THREE.DoubleSide});
    const sections=b.bay ? [[0,0],[.30,0],[.36,.38],[.48,.38],[.54,0],[1,0]] : [[0,0],[1,0]];
    for(let i=1;i<sections.length;i++) {
      const [lo,a]=sections[i-1], [hi,z]=sections[i];
      let previous=0;
      for(const [bottom,top,depth] of b.bands) {
        meshSection(root,face,width,b,lo,hi,bottom,top,depth+a,depth+z);
        const y=(u)=>THREE.MathUtils.lerp(THREE.MathUtils.lerp(...b.bottom,u),THREE.MathUtils.lerp(...b.roof,u),bottom);
        const g=new THREE.BufferGeometry();
        g.setAttribute('position',new THREE.Float32BufferAttribute([lo*width,y(lo),previous+a,hi*width,y(hi),previous+z,hi*width,y(hi),depth+z,lo*width,y(lo),depth+a],3));
        g.setIndex([0,1,2,0,2,3]);g.computeVertexNormals();root.add(new THREE.Mesh(g,edge));
        previous=depth;
      }
    }
    if (b.bay) addCafeCornice(root,width,b,edge);
    if (AIR_LITE) mergeStaticChildren(root); // (air-perf 2: one draw per material, not one per quad: 48 -> 4)
    scene.add(root);
  }
}

function addCafeCornice(root,width,b,edge) {
  const map=new THREE.TextureLoader().load(corniceImage);
  map.colorSpace=THREE.SRGBColorSpace;
  map.anisotropy=roleAnisotropy('facade',8);
  const face=new THREE.MeshStandardMaterial({map,emissiveMap:map,emissive:0xffffff,emissiveIntensity:.21,roughness:.85});
  const front=[], roofs=[], uvs=[],indices=[];
  for(let i=1;i<corniceProfile.length;i++) {
    const [left,v0]=corniceProfile[i-1], [right,v1]=corniceProfile[i];
    const y0=THREE.MathUtils.lerp(...b.roof,left), y1=THREE.MathUtils.lerp(...b.roof,right);
    const h0=v0*(y0-THREE.MathUtils.lerp(...b.bottom,left))*160/760;
    const h1=v1*(y1-THREE.MathUtils.lerp(...b.bottom,right))*160/760;
    const at=front.length/3;
    front.push(left*width,y0,.61,right*width,y1,.61,right*width,y1+h1,.61,left*width,y0+h0,.61);
    roofs.push(left*width,y0+h0,.61,right*width,y1+h1,.61,right*width,y1+h1,-.4,left*width,y0+h0,-.4);
    uvs.push(left,0,right,0,right,v1,left,v0);
    indices.push(at,at+1,at+2,at,at+2,at+3);
  }
  for(const [coords,material] of [[front,face],[roofs,edge]]) {
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(coords,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));g.setIndex(indices);g.computeVertexNormals();
    root.add(new THREE.Mesh(g,material));
  }
}
