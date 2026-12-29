// The promenade's props (the leashed dogs, the pigeons): a multi-part GLB model merged into one geometry for one
// instanced draw (promenade/view.js).
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

/** Merge a multi-material GLB model into one vertex-coloured geometry, keeping its morph targets (`targetCount` of them). */
export function flatten(root,targetCount=1,opts={}){
  const parts=[];
  root.updateMatrixWorld(true);
  root.traverse(o=>{
    if(!o.isMesh)return;
    const relative=o.geometry.morphTargetsRelative||!o.geometry.morphAttributes.position?.length;
    let g=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone();
    // glTF morph targets are offsets; toNonIndexed drops that flag, and an absolute reading shrinks the model.
    g.morphTargetsRelative=relative;
    g.applyMatrix4(o.matrixWorld);
    for(const k of Object.keys(g.attributes))if(k!=='position'&&k!=='normal'&&!(opts.uv&&k==='uv'))g.deleteAttribute(k);
    const n=g.attributes.position.count,c=new Float32Array(n*3),col=o.material.color??new T.Color(1,1,1);
    // Dog coats: a 0/1 mask so the per-instance coat tint leaves the collar, nose, eyes and leash alone.
    if(opts.tintPrefix)g.setAttribute('tint',new T.BufferAttribute(new Float32Array(n).fill(o.material.name.startsWith(opts.tintPrefix)?1:0),1));
    if(opts.uv&&!g.attributes.uv)g.setAttribute('uv',new T.BufferAttribute(new Float32Array(n*2).fill(.03),2));
    for(let i=0;i<n;i++){c[i*3]=col.r;c[i*3+1]=col.g;c[i*3+2]=col.b;}
    g.setAttribute('color',new T.BufferAttribute(c,3));
    // A part without the morph (the dog's leash) gets a zero one, so every part merges.
    for(const k of Object.keys(g.morphAttributes))if(k!=='position')delete g.morphAttributes[k];
    const targets=g.morphAttributes.position??[];
    while(targets.length<targetCount)targets.push(new T.BufferAttribute(new Float32Array(n*3),3));
    g.morphAttributes.position=targets;
    parts.push(g);
  });
  const merged=mergeGeometries(parts,false);merged.morphTargetsRelative=true;
  return merged;
}
