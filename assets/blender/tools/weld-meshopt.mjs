// Shrink a kit-written landmark GLB (assets/blender/lib/ggp_kit.py writes every polygon with its own
// vertices): weld identical vertices, quantise (KHR_mesh_quantization: POSITION int16 on a 1/128 m
// grid carried by each mesh node's scale, NORMAL and TANGENT int8), then pack every buffer view with
// EXT_meshopt_compression, the codec the map tiles use (src/render/gltf-loader.ts decodes it).
// UVs are rounded (below). Textures (PNG or EXT_texture_webp) and extras pass through unchanged.
//   node assets/blender/tools/weld-meshopt.mjs <in.glb> [out.glb]   (out defaults to in)
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { readFileSync, writeFileSync } from 'node:fs';

const STEP = 1 / 128;
const [input, output = input] = process.argv.slice(2);
if (!input) { console.error('usage: weld-meshopt.mjs <in.glb> [out.glb]'); process.exit(2); }
await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions([EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization])
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const before = readFileSync(input);
const doc = await io.readBinary(new Uint8Array(before));

/** Weld one primitive: vertices equal in every attribute become one. */
function weld(prim) {
  const sem = prim.listSemantics();
  const attrs = sem.map((s) => prim.getAttribute(s));
  const n = attrs[0].getCount();
  const idx = prim.getIndices();
  const index = idx ? idx.getArray() : Uint32Array.from({ length: n }, (_, i) => i);
  const map = new Map();
  const remap = new Uint32Array(n);
  const keep = [];
  const el = [];
  for (let i = 0; i < n; i++) {
    let key = '';
    for (const a of attrs) {
      a.getElement(i, el);
      // positions to 0.1 mm, everything else to 1e-4: equal within float noise
      for (const v of el) key += Math.round(v * 1e4) + ',';
      key += '|';
    }
    let k = map.get(key);
    if (k === undefined) { k = keep.length; map.set(key, k); keep.push(i); }
    remap[i] = k;
  }
  for (const a of attrs) {
    const size = a.getElementSize();
    const src = a.getArray();
    const out = new src.constructor(keep.length * size);
    for (let k = 0; k < keep.length; k++) for (let c = 0; c < size; c++) out[k * size + c] = src[keep[k] * size + c];
    a.setArray(out);
  }
  const ni = keep.length > 65535 ? new Uint32Array(index.length) : new Uint16Array(index.length);
  for (let i = 0; i < index.length; i++) ni[i] = remap[index[i]];
  if (idx) idx.setArray(ni); else prim.setIndices(doc.createAccessor().setArray(ni).setType('SCALAR'));
  return [n, keep.length];
}

function quantize(node, mesh) {
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    const a = pos.getArray();
    const q = new Int16Array(a.length);
    for (let i = 0; i < a.length; i++) {
      const v = Math.round(a[i] / STEP);
      if (v < -32767 || v > 32767) throw new Error(`${node.getName()}: position ${a[i]} outside the int16 grid`);
      q[i] = v;
    }
    pos.setArray(q).setNormalized(false);
    for (const s of ['NORMAL', 'TANGENT']) {
      const at = prim.getAttribute(s);
      if (!at) continue;
      const src = at.getArray();
      const o = new Int8Array(src.length);
      for (let i = 0; i < src.length; i++) o[i] = Math.max(-127, Math.min(127, Math.round(src[i] * 127)));
      at.setArray(o).setNormalized(true);
    }
  }
  node.setScale([STEP, STEP, STEP]);
}

// UVs are rounded to 1/4096 so meshopt packs them well (a texel of a 2,048 map is 1/2048).
for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
  for (const s of prim.listSemantics()) {
    if (!s.startsWith('TEXCOORD_')) continue;
    const a = prim.getAttribute(s).getArray();
    for (let i = 0; i < a.length; i++) a[i] = Math.round(a[i] * 4096) / 4096;
  }
}

let vin = 0, vout = 0;
const done = new Set();
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh();
  if (!mesh || done.has(mesh)) continue;
  done.add(mesh);
  const t = node.getTranslation(), sc = node.getScale(), r = node.getRotation();
  if (t.some((v) => v !== 0) || sc.some((v) => v !== 1) || r[3] !== 1) throw new Error(`node ${node.getName()} already has a transform`);
  for (const prim of mesh.listPrimitives()) { const [a, b] = weld(prim); vin += a; vout += b; }
  quantize(node, mesh);
}
// drop the buffer views the old arrays left behind
for (const acc of doc.getRoot().listAccessors()) if (acc.listParents().length <= 1) acc.dispose();
doc.createExtension(KHRMeshQuantization).setRequired(true);
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
const bytes = await io.writeBinary(doc);
writeFileSync(output, bytes);
console.log(`[weld-meshopt] ${output}: vertices ${vin} -> ${vout}, ${(before.length / 1048576).toFixed(2)} MB -> ${(bytes.length / 1048576).toFixed(2)} MB`);
