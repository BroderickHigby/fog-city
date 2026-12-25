import * as T from 'three';
import {leafLook,bendLeafNormals} from '../../src/render/leaf-look.ts';
import {createGltfLoader} from '../../src/render/gltf-loader.ts';
import site from './site.json' with {type:'json'};
import atlasUrl from './grove-atlas.webp?url';
import meshUrl from './trees.glb?url';
import sprayUrl from './cypress-spray.webp?url';
import {palaceToWorld} from './lagoon-life.js';
import {isLagoonWater} from './lagoon-edge.js';
import {closeLeaves,loadCloseAtlas} from './close-leaves.js';
import {CITY_ASSET_ROOT} from '../asset-root.mjs';

// Three baked views share the same root and model bounds as the PPIE tree meshes.
// The shoulder of the lagoon reads as a mature grove even between streaming tiles.
const forms=[['cypress_0',12.842,19.483],['broadleaf_1',8.306,9.755],['shrub_2',.997,2.751]];

/** The surveyed trees that do not stand in a street of the game (two stood in Lyon Street, one of them in the middle). */
export const plantedTrees=(trees,roadDepth)=>roadDepth?trees.filter(([x,z])=>roadDepth(x,z)<-TRUNK_M):trees;
const TRUNK_M=.8;

export function createPalaceGrove(ground,roadDepth=null) {
  const root=new T.Group(), types=forms.map(()=>({placements:[],parts:[]})), pose=new T.Object3D();
  const atlas=new T.TextureLoader().load(atlasUrl);atlas.colorSpace=T.SRGBColorSpace;atlas.anisotropy=4;
  const baked=new T.MeshStandardMaterial({map:atlas,roughness:.98,alphaTest:.36,side:T.DoubleSide,color:0xd1d4bc});
  baked.forceSinglePass=true;
  baked.onBeforeCompile=shader=>{
    // tree-leaves (2026-11-30): the bake left grey-white blobs on the cypress crowns (sky caught on the
    // render's leaf cards). Turn near-neutral bright texels into the crown's shaded green.
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',
      '#include <map_fragment>\n{vec3 tx=sampledDiffuseColor.rgb;float mx=max(tx.r,max(tx.g,tx.b)),mn=min(tx.r,min(tx.g,tx.b));'+
      'float grey=smoothstep(.065,.1,mx)*(1.-smoothstep(.2,.4,(mx-mn)/max(mx,.001)));diffuseColor.rgb=mix(diffuseColor.rgb,diffuse*vec3(.05,.085,.035),grey);}');
    shader.fragmentShader=shader.fragmentShader.replace('#include <alphatest_fragment>',
      'diffuseColor.a *= smoothstep(.13,.54,abs(dot(normalize(vNormal),normalize(vViewPosition))));\n#include <alphatest_fragment>');
    // A flat card lit by its own normal goes black whenever it faces away from the sun (its back
    // face takes the flipped normal). Light every card as a crown: mostly up, partly toward the viewer.
    shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',
      '#include <normal_fragment_maps>\nnormal=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz*.65+normalize(vViewPosition)*.55);');
  };
  // The baked cypress card is near black: lift it to the deep green of the photographs.
  // tree-leaves (2026-11-30): the cypress still read very dark green against the stone (landmark-polish-2): lift more.
  const bakedCypress=baked.clone();bakedCypress.color.setRGB(2.5,2.7,2.0);bakedCypress.onBeforeCompile=baked.onBeforeCompile;
  // Tall Monterey cypress and blue gum massed between the rotunda and each colonnade wing, rising
  // above the colonnade beam as in the photographs (model frame: x south, y toward the lagoon).
  const tall=[];
  for(const side of [-1,1])for(const [x,y,h] of [[36,-6,24],[42,4,27],[48,-14,22],[40,14,21],[54,-4,25],[33,8,19],[58,8,23],[46,22,18]]) {
    const [wx,wz]=palaceToWorld(side*x+(side<0?-2:0),y);
    if(!isLagoonWater(wx,wz))tall.push([wx,wz,4.2+h*.07,h,.1]);
  }
  for(const [x,z,r,h,s] of plantedTrees([...site.trees,...tall],roadDepth)) {
    const kind=s<.42?0:1,[,height,span]=forms[kind];
    types[kind].placements.push({x,z,y:ground(x,z)-.20,turn:s*6.283,scaleY:h/height,scaleXZ:r*2/span*1.25});
  }
  const rand=n=>{const v=Math.sin(n*137.127+19)*43758.893;return v-Math.floor(v);};
  site.shore.forEach(([x,z],i)=>{
    // Shore shrubs cluster along the vegetated western bank around the rotunda.
    if(x>-4770 || rand(i)<.35)return;
    const [a,b]=site.shore[(i+1)%site.shore.length],dx=a-x,dz=b-z,len=Math.hypot(dx,dz),inset=1.2+rand(i+2)*1.5;
    const sx=x+dz/len*inset,sz=z-dx/len*inset;
    types[2].placements.push({x:sx,z:sz,y:ground(sx,sz)-.15,turn:rand(i+7)*6.28,scaleY:.60+rand(i+9)*.65,scaleXZ:.72+rand(i+4)*.72});
  });
  function meshFor(geometry,material,kind,far) {
    const type=types[kind], mesh=new T.InstancedMesh(geometry,material,type.placements.length);
    mesh.name=(far?'Distant ':'Nearby ')+forms[kind][0];mesh.receiveShadow=true;mesh.count=0;
    // Instance lists change as the camera crosses a tree's transition zone.
    mesh.frustumCulled=false;root.add(mesh);type.parts.push({mesh,far});
  }
  types.forEach((_,kind)=>{
    const [,height,span]=forms[kind],pieces=[];
    for(let view=0;view<3;view++) {
      const g=new T.PlaneGeometry(span,span);
      const uv=g.attributes.uv;
      for(let i=0;i<uv.count;i++)uv.setXY(i,(view+.003+.994*uv.getX(i))/3,(2-kind+.003+.994*uv.getY(i))/3);
      if(view===0){g.rotateY(Math.PI/2);g.translate(0,height/2,0);}
      if(view===1){g.translate(0,height/2,0);}
      if(view===2){g.rotateX(-Math.PI/2);g.translate(0,height*.67,0);}
      pieces.push(g);
    }
    // A single draw per species for all three impostor views.
    const flat=pieces.map(p=>p.toNonIndexed());
    const g=new T.BufferGeometry();
    for(const attr of ['position','normal','uv']){
      const data=flat.flatMap(p=>Array.from(p.getAttribute(attr).array));
      g.setAttribute(attr,new T.Float32BufferAttribute(data,attr==='uv'?2:3));
    }
    [...pieces,...flat].forEach(p=>p.dispose());meshFor(g,kind===0?bakedCypress:baked,kind,true);
  });
  let loaded=false,loading=false,disposed=false,lastX=Infinity,lastZ=Infinity;
  function loadNear(){
    loading=true;
    createGltfLoader().load(meshUrl,gltf=>{
      if(disposed){gltf.scene.traverse(o=>o.geometry?.dispose());return;}
      const spray=new T.TextureLoader().load(sprayUrl);spray.colorSpace=T.SRGBColorSpace;spray.anisotropy=4;
      const dense=new T.MeshStandardMaterial({vertexColors:true,roughness:.96,side:T.DoubleSide});
      const needles=new T.MeshStandardMaterial({map:spray,vertexColors:true,roughness:.96,side:T.DoubleSide,alphaTest:.42});
      const cypress=dense.clone();cypress.color.setRGB(2.6,2.8,2.2);needles.color.setRGB(2.5,2.7,2.05);
      // the shared leaf look: sun through the outer sprays, no grey sky sheen, one crown volume
      dense.forceSinglePass=needles.forceSinglePass=cypress.forceSinglePass=true;
      leafLook(needles,{through:.7});
      const cypressCanopy=leafLook(cypress.clone(),{through:.5});cypressCanopy.color.multiplyScalar(1.3);
      const denseCanopy=leafLook(dense.clone(),{through:.35,wrap:.35});denseCanopy.color.multiplyScalar(.85);
      // (drift-takes-1: near the lens the facets of this reduced mesh read as black pieces; close-leaves.js cuts them into leaves)
      closeLeaves(denseCanopy,loadCloseAtlas(CITY_ASSET_ROOT));
      gltf.scene.traverse(o=>{
        if(!o.isMesh)return;
        const kind=forms.findIndex(([name])=>o.name.startsWith(name));
        // The cypress vertex colours are near black in daylight: lift them to a deep green.
        const leafy=/(canopy|needles)$/.test(o.name);
        if(kind!==-1&&kind<2&&leafy)bendLeafNormals(o.geometry,{amount:.6,occlusion:.3});
        if(kind!==-1)meshFor(o.geometry,o.name.endsWith('needles')?needles:leafy?(kind===0?cypressCanopy:denseCanopy):kind===0?cypress:dense,kind,false);
      });
      loaded=true;lastX=Infinity;
    },undefined,error=>{console.warn('[palace] trees',error);});
  }
  function update(x,z) {
    if(!loading && Math.hypot(x+4795,z+822)<270)loadNear();
    if(Math.hypot(x-lastX,z-lastZ)<5)return;
    lastX=x;lastZ=z;
    for(const {parts,placements} of types) {
      const near=[],far=[];
      for(const p of placements) {
        const dist=Math.hypot(x-p.x,z-p.z);
        p.near=loaded && dist<(p.near?125:110);(p.near?near:far).push(p);
      }
      for(const part of parts){
        const list=part.far?far:near;part.mesh.count=list.length;
        list.forEach((p,i)=>{
          pose.position.set(p.x,p.y,p.z);pose.rotation.set(0,p.turn,0);
          pose.scale.set(p.scaleXZ,p.scaleY,p.scaleXZ);pose.updateMatrix();
          part.mesh.setMatrixAt(i,pose.matrix);
        });part.mesh.instanceMatrix.needsUpdate=true;
      }
    }
  }
  return {root,update,dispose(){disposed=true;}};
}
