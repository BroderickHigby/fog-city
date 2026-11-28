// Rebuild the roof-equipped street fleet from the waterfront's lighted CC0 Kenney bodies.
// Run with Node from any directory. The base wheels, rig, lamps and materials travel with the body.
import { NodeIO, Accessor } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { BoxGeometry, SphereGeometry, Matrix4, Euler, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fileURLToPath } from 'node:url';

const folder = new URL('../../../public/models/waterfront-fleet/', import.meta.url);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const v = (x,y,z) => new Vector3(x,y,z);
function furnish(base, variant, roof, document) {
  const root = document.getRoot().listScenes()[0].listChildren()[0];
  root.setName(variant).setExtras({...root.getExtras(),fcFamily:variant,baseFamily:base});
  const batches = new Map();
  function piece(shape, position, size, color, tilt=0) {
    const geo=shape==='oval'?new SphereGeometry(1,16,4):new BoxGeometry();
    geo.deleteAttribute('uv');
    geo.applyMatrix4(new Matrix4().compose(position,new Quaternion().setFromEuler(new Euler(tilt,0,0)),size));
    if(!batches.has(color))batches.set(color,[]);
    batches.get(color).push(geo);
  }
  const box=(x,y,z,dx,dy,dz,color)=>piece('box',v(x,y,z),v(dx,dy,dz),color);
  const rubber=[.042,.048,.053], steel=[.55,.59,.61], ochre=[.86,.32,.045];
  for(const z of [-.74,.80]){
    for(const x of [-.56,.56])box(x,roof+.018,z,.10,.085,.14,rubber);
    box(0,roof+.075,z,1.44,.065,.10,steel);
  }
  if(variant==='surf-wagon') {
    const mint=[.15,.65,.62], ivory=[.94,.83,.55];
    piece('oval',v(-.21,roof+.165,.05),v(.33,.065,1.42),mint);
    piece('oval',v(.32,roof+.20,.17),v(.29,.06,1.18),ivory);
    for(const z of [-.74,.80]){
      box(.055,roof+.252,z,1.10,.021,.054,rubber);
      box(-.52,roof+.162,z,.035,.18,.054,rubber);
      box(.62,roof+.174,z,.035,.16,.054,rubber);
    }
  } else {
    for(const [y,half,end,color] of [[.16,.29,1.70,ochre],[.25,.23,1.39,steel]]){
      for(const x of [-half,half])box(x,roof+y,.05,.055,.077,end*2,color);
      for(let z=-end+.13;z<end-.06;z+=.30)box(0,roof+y,.05+z,half*2,.034,.038,steel);
    }
  }
  const mesh=document.createMesh(variant+' roof equipment');
  const buffer=document.getRoot().listBuffers()[0];
  for(const [color,parts] of batches){
    const g=mergeGeometries(parts),p=document.createPrimitive();
    for(const [attribute,semantic] of [['position','POSITION'],['normal','NORMAL']]){
      const a=document.createAccessor().setType(Accessor.Type.VEC3).setArray(g.getAttribute(attribute).array).setBuffer(buffer);
      p.setAttribute(semantic,a);
    }
    p.setIndices(document.createAccessor().setType(Accessor.Type.SCALAR).setArray(g.index.array).setBuffer(buffer));
    p.setMaterial(document.createMaterial().setBaseColorFactor([...color,1]).setRoughnessFactor(.58).setMetallicFactor(color===steel?.56:.04));
    mesh.addPrimitive(p);
  }
  root.addChild(document.createNode(variant+' roof equipment').setMesh(mesh));
}
for(const [base,variant,roof] of [['utility-suv','surf-wagon',1.77],['cargo-van','service-van',2.06]]){
  const document=await io.read(fileURLToPath(new URL(base+'.glb',folder)));
  furnish(base,variant,roof,document);
  await io.write(fileURLToPath(new URL(variant+'.glb',folder)),document);
}
