// The browser half of bake-pictures.mjs: draws each street-tree model from eight sides. Not part of the game.
import * as T from 'three';
import { photographTree } from '../landscape/tree-cards.js';
import { readTreeGlb, TREE_MODELS } from './tree-crowns.js';
import { closedCrown } from '../golden-gate-park/inner-foliage.mjs';
import { bendLeafNormals, leafGrade } from '../../src/render/leaf-look.ts';
const renderer = new T.WebGLRenderer(), loader = new T.TextureLoader();
const picture = async (file, repeat) => { const t = await loader.loadAsync('/textures/vegetation/' + file); t.flipY = false; t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
  t.wrapS = t.wrapT = repeat ? T.RepeatWrapping : T.ClampToEdgeWrapping; return t; };
window.names = [...new Set(Object.values(TREE_MODELS).flat())];
window.bake = async (name, size) => {
  const file = async (n) => readTreeGlb(await (await fetch('/models/vegetation/' + n + '.glb')).arrayBuffer());
  const tree = await file(name), light = await file(name + '_lod1'), color = new T.Color(1, 1, 1);
  tree.leaves = closedCrown(tree.leaves, light.leaves, tree.extras.species, tree.extras.height);
  // (the leaves as the full model draws them, FoliageLayer.setCrowns)
  bendLeafNormals(tree.leaves, { amount: 0.6, occlusion: 0.35 });
  const card = photographTree(renderer, [
    { geometry: tree.bark, shade: 0.6, material: { map: await picture(tree.images.bark.map, true), color, vertexColors: true, userData: {} } },
    { geometry: tree.leaves, grade: leafGrade(tree.images.leaves.map), material: { map: await picture(tree.images.leaves.map), color, vertexColors: true, alphaTest: 0.42, userData: {} } }], size);
  const read = (target) => { const { width, height } = target, data = new Uint8Array(width * height * 4); renderer.readRenderTargetPixels(target, 0, 0, width, height, data);
    let text = ''; for (let i = 0; i < data.length; i += 8192) text += String.fromCharCode(...data.subarray(i, i + 8192)); return { width, height, data: btoa(text) }; };
  return { box: card.box, crownDiameter: tree.extras.crownDiameter, color: read(card.color), normal: read(card.normal) };
};
