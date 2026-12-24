// node scripts/assets/ferry-preview.mjs (requires libwebp's dwebp and cwebp).
// Keep the authored geometry, door cut coordinates, UVs, material names and clock rig.
// Only the first look uses small colour maps. The main model retains all its PBR data.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptEncoder } from 'meshoptimizer';
import { exactFilters } from '../../waterfront/load-time/exact-filters.mjs';

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder': MeshoptEncoder});
const doc = await io.read(fileURLToPath(new URL('../../public/models/ferry-building.glb', import.meta.url)));
const keep = new Set();
for (const mat of doc.getRoot().listMaterials()) {
  mat.setNormalTexture(null).setOcclusionTexture(null).setMetallicRoughnessTexture(null);
  keep.add(mat.getBaseColorTexture());
  keep.add(mat.getEmissiveTexture());
}
// No tangent space is needed without normal maps. Round metre positions to a
// millimetre and UVs to a fraction of a preview texel before delta encoding.
for (const mesh of doc.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    prim.setAttribute('TANGENT', null);
    for (const key of prim.listSemantics()) {
      const attr = prim.getAttribute(key);
      const v = attr.getArray();
      if (key === 'NORMAL') {
        attr.setArray(Int8Array.from(v, n => Math.round(n * 127))).setNormalized(true);
      } else if (key === 'POSITION' || key.startsWith('TEXCOORD_')) {
        const scale = key === 'POSITION' ? 1024 : 2048;
        for (let i=0; i<v.length; i++) v[i] = Math.round(v[i] * scale) / scale;
      }
    }
  }
}
for (const attr of doc.getRoot().listAccessors()) {
  if (attr.listParents().every(parent => parent === doc.getRoot())) attr.dispose();
}
for (const tex of doc.getRoot().listTextures()) {
  if (!keep.has(tex)) { tex.dispose(); continue; }
  const [w,h] = tex.getSize();
  if (Math.max(w,h) <= 256) continue;
  const scale = 256 / Math.max(w,h);
  const run = (tool,args,input) => execFileSync(tool,args,{input,maxBuffer:96*1024*1024});
  const raw = run('dwebp',['-quiet','-o','-','--','-'],tex.getImage());
  tex.setImage(run('cwebp',['-quiet','-q','82','-resize',String(Math.round(w*scale)),String(Math.round(h*scale)),'-o','-','--','-'],raw));
}
doc.createExtension(EXTMeshoptCompression).setRequired(true)
  .setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
// The rounded positions and UVs sit on power-of-two grids, so meshopt's exponential filter stores the same
// floats in fewer bytes (0.66 -> 0.57 MB gzip, every decoded byte the same: load-time/exact-filters.mjs).
const glb = await exactFilters(Buffer.from(await io.writeBinary(doc)));
writeFileSync(fileURLToPath(new URL('../../waterfront/south-waterfront/ferry-preview.glb',import.meta.url)),glb);
