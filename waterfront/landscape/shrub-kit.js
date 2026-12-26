import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {assetKey} from '../load-time/policy.mjs';
import {usedAt} from '../load-time/used-at.mjs';

// Shrub and planting kit: card-built shrubs that replace the icosahedron `ball()` shrubs.
// Each kind ships three GLBs in ./shrubs/: <kind>.glb (near), <kind>_lod1.glb (mid) and
// <kind>_lod2.glb (crossed-card impostor; a plain box for the hedge). One mesh and one
// material per file, pivot at ground centre, real size in metres, front -Z. The leaf cards of all kinds
// wear one material, `shrub_leaf`, which stands with its two pictures in shrub-leaf.glb
// (scripts/assets/shrub-leaf.mjs takes them out of the other files).
// Usage: const kit=createShrubKit(); kit.add('shrub-evergreen',x,y,z,turn,scale); root.add(kit.root);
//        call kit.update(cameraX,cameraZ) each frame (it re-sorts only after 5 m of travel).
export const SHRUB_KINDS=['shrub-evergreen','shrub-flowering','shrub-flax','shrub-agave','hedge-boxwood-1m','groundcover-ivy'];
const url=(name)=>new URL(`./shrubs/${name}.glb`,import.meta.url).href;
const LODS=['','_lod1','_lod2'];

export function createShrubKit({near=28,mid=90,far=260}={}) {
  const root=new T.Group(), kinds=new Map(), pose=new T.Object3D();
  root.name='shrub kit';
  for(const kind of SHRUB_KINDS)kinds.set(kind,{placements:[],lods:[null,null,null]});
  let lastX=Infinity,lastZ=Infinity,loading=false,disposed=false;

  function load(){
    if(loading)return;loading=true;
    const loader=new GLTFLoader(), planted=[...kinds].filter(([,k])=>k.placements.length);
    if(!planted.length)return;
    // Where each file is drawn: the loading poster waits for the ones that the view needs (../load-time/used-at.mjs).
    for(const [kind,k] of planted){
      const at=[...new Map(k.placements.map(({x,z})=>[`${Math.round(x/4)},${Math.round(z/4)}`,[x,z]])).values()]; // (one of 4 m)
      [near,mid,far].forEach((reach,lod)=>usedAt([assetKey(url(kind+LODS[lod]))],at,{reach}));
      usedAt([assetKey(url('shrub-leaf'))],at,{reach:kind.startsWith('hedge')?far:mid}); // (from far the other kinds have a picture of their own)
    }
    const first=(gltf)=>{let mesh=null;gltf.scene.traverse((o)=>{if(o.isMesh&&!mesh)mesh=o;});return mesh;};
    const leaf=loader.loadAsync(url('shrub-leaf')).then((gltf)=>first(gltf).material);
    leaf.catch(()=>{}); // (each file that needs it says so below)
    for(const [kind,k] of planted){
      LODS.forEach((suffix,lod)=>loader.loadAsync(url(kind+suffix)).then(async(gltf)=>{
        const src=first(gltf), m=src.material.name==='shrub_leaf'?await leaf:src.material;
        if(disposed)return;
        // leaf cards: alpha cut-out, both faces, coverage-friendly edges
        m.side=T.DoubleSide;m.alphaTest=Math.max(m.alphaTest||0,.45);m.forceSinglePass=true;
        const mesh=new T.InstancedMesh(src.geometry,m,k.placements.length);
        mesh.name=`${kind} lod${lod}`;mesh.count=0;mesh.castShadow=lod<2;mesh.receiveShadow=true;
        mesh.customDepthMaterial=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,map:m.map,alphaTest:m.alphaTest});
        mesh.frustumCulled=false;k.lods[lod]=mesh;root.add(mesh);lastX=Infinity;
      }).catch((e)=>console.warn('[shrub-kit]',kind+suffix,e)));
    }
  }

  return {
    root,
    /** Plant one shrub. `turn` in radians about +Y; `scale` uniform (or [sx,sy,sz]). */
    add(kind,x,y,z,turn=0,scale=1){
      const k=kinds.get(kind);if(!k)throw new Error(`unknown shrub kind ${kind}`);
      const s=Array.isArray(scale)?scale:[scale,scale,scale];
      k.placements.push({x,y,z,turn,s});
    },
    update(x,z){
      if(!loading)load();
      if(Math.hypot(x-lastX,z-lastZ)<5)return;
      lastX=x;lastZ=z;
      for(const k of kinds.values()){
        const n=[0,0,0];
        for(const p of k.placements){
          const d=Math.hypot(p.x-x,p.z-z), lod=d<near?0:d<mid?1:d<far?2:-1;
          const mesh=lod<0?null:(k.lods[lod]||k.lods[2]||k.lods[1]||k.lods[0]);
          if(!mesh)continue;
          const i=k.lods.indexOf(mesh);
          pose.position.set(p.x,p.y,p.z);pose.rotation.set(0,p.turn,0);pose.scale.set(...p.s);pose.updateMatrix();
          mesh.setMatrixAt(n[i]++,pose.matrix);
        }
        k.lods.forEach((m,i)=>{if(m){m.count=n[i];m.instanceMatrix.needsUpdate=true;}});
      }
    },
    dispose(){
      disposed=true;
      const mats=new Set();
      root.traverse((o)=>{if(o.isMesh){o.geometry.dispose();o.customDepthMaterial?.dispose();mats.add(o.material);}});
      for(const m of mats){m.map?.dispose();m.normalMap?.dispose();m.dispose();}
      root.clear();
    },
  };
}
