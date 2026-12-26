// Makes the game's file from a sculpted animal (sculpt.py): fewer triangles where the skin is smooth, one skinned mesh,
// meshopt-packed. The roughness rides in the color's alpha (waterfront/wild/animal.js reads it).
//   node assets/creatures/pack.mjs /tmp/trex waterfront/wild/models/trex.glb [triangles]
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const [src, out, want = 26000] = process.argv.slice(2);
const meta = JSON.parse(readFileSync(src + '.json')), raw = readFileSync(src + '.bin');
const TYPE = { '<f4': Float32Array, '<u2': Uint16Array, '<u4': Uint32Array };
const part = (name) => {
  const { offset, shape, type } = meta.parts[name], n = shape.reduce((a, b) => a * b, 1), T = TYPE[type];
  return new T(raw.buffer.slice(raw.byteOffset + offset, raw.byteOffset + offset + n * T.BYTES_PER_ELEMENT));
};
const pos = part('position'), nor = part('normal'), uv = part('uv'), col = part('color'), joints = part('joints'), weights = part('weights');
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);

const count = pos.length / 3;
// (color and normals count in what may go: stripes, eyes and lips keep their edges)
const attrs = new Float32Array(count * 6);
for (let i = 0; i < count; i++) { attrs.set(nor.subarray(i * 3, i * 3 + 3), i * 6); attrs.set(col.subarray(i * 4, i * 4 + 3), i * 6 + 3); }
const [index, error] = MeshoptSimplifier.simplifyWithAttributes(part('index'), pos, 3, attrs, 6, [0.25, 0.25, 0.25, 0.9, 0.9, 0.9], null, Number(want) * 3, 0.05, []);
const [remap, unique] = MeshoptEncoder.reorderMesh(index, true, true);
const gather = (a, n, make) => { const b = new make(unique * n); for (let i = 0; i < count; i++) if (remap[i] !== 0xffffffff) for (let k = 0; k < n; k++) b[remap[i] * n + k] = a[i * n + k]; return b; };

const doc = new Document(), buffer = doc.createBuffer();
doc.createExtension(KHRMeshQuantization).setRequired(true);
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
const acc = (type, array, normalized = false) => doc.createAccessor().setType(type).setArray(array).setNormalized(normalized).setBuffer(buffer);
const quant = (a, max, T) => { const b = new T(a.length); for (let i = 0; i < a.length; i++) b[i] = Math.round(Math.max(max < 128 ? -1 : 0, Math.min(1, a[i])) * max); return b; };
const srgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const color = gather(col, 4, Float32Array);
for (let i = 0; i < color.length; i++) if (i % 4 < 3) color[i] = srgb(color[i]); // (8 bits hold dark colors better so; the game turns them back)
const w = quant(gather(weights, 4, Float32Array), 255, Uint8Array);
for (let i = 0; i < unique; i++) { const s = w[i * 4] + w[i * 4 + 1] + w[i * 4 + 2] + w[i * 4 + 3]; w[i * 4] += 255 - s; }
const n4 = new Float32Array(unique * 3); n4.set(gather(nor, 3, Float32Array));

const bones = meta.bones.map((b) => doc.createNode(b.name));
meta.bones.forEach((b, i) => {
  const p = meta.bones.findIndex((q) => q.name === b.parent), o = p < 0 ? [0, 0, 0] : meta.bones[p].at;
  bones[i].setTranslation(b.at.map((v, k) => v - o[k]));
  if (p >= 0) bones[p].addChild(bones[i]);
});
const inverse = new Float32Array(meta.bones.length * 16);
meta.bones.forEach((b, i) => { inverse.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -b.at[0], -b.at[1], -b.at[2], 1], i * 16); });
const skin = doc.createSkin(meta.name).setInverseBindMatrices(acc('MAT4', inverse)).setSkeleton(bones[0]);
bones.forEach((b) => skin.addJoint(b));
const prim = doc.createPrimitive().setIndices(acc('SCALAR', unique < 65536 ? new Uint16Array(index) : index))
  .setAttribute('POSITION', acc('VEC3', gather(pos, 3, Float32Array)))
  .setAttribute('NORMAL', acc('VEC3', quant(n4, 127, Int8Array), true))
  .setAttribute('TEXCOORD_0', acc('VEC2', gather(uv, 2, Float32Array)))
  .setAttribute('COLOR_0', acc('VEC4', quant(color, 255, Uint8Array), true))
  .setAttribute('JOINTS_0', acc('VEC4', gather(joints, 4, Uint8Array)))
  .setAttribute('WEIGHTS_0', acc('VEC4', w, true));
const mesh = doc.createMesh(meta.name).addPrimitive(prim);
const node = doc.createNode(meta.name).setMesh(mesh).setSkin(skin);
doc.createScene().addChild(node).addChild(bones[0]);
mkdirSync(dirname(out), { recursive: true });
const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const bytes = await io.writeBinary(doc);
(await import('node:fs')).writeFileSync(out, bytes);
console.log(out, index.length / 3, 'triangles', unique, 'points', (bytes.length / 1024).toFixed(0) + ' KB', 'error', error.toFixed(4));
