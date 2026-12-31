#!/usr/bin/env node
// The light version of a landmark, made from its full model: what a start shows from half a mile until the full one is in
// (waterfront/city/landmarks.js LIGHT_LANDMARKS). The other light versions come from their Blender generators
// (assets/blender/models); this one needs no Blender.
//
//   shape     what is smaller than a pixel from there is left out: `drop`, and every rod and bar less than `thin` meters thick;
//             the rest is simplified (meshoptimizer), its outline moves by at most `error` meters.
//   pictures  the color pictures at `picture` pixels, as WebP. No bumps, no map of the roughness: its mean stands in the material.
//
// Needs cwebp and dwebp (libwebp tools).
//   node scripts/assets/light-landmarks.mjs            # make every light version that is missing or out of date
//   node scripts/assets/light-landmarks.mjs --check    # exit 1 if one is missing or out of date
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** `drop`: parts (by the name of their material) that nobody sees from half a mile. The others: above. */
export const LIGHT = Object.freeze({
  'academy-of-sciences': { drop: /visitor|skin|rail|nosing|stair_shadow|sphere|banner|pylon|trunk/, thin: .5, error: .35, picture: 128 },
});
/** Bump when the method changes (other settings are seen without it). */
const METHOD = 1;
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const file = (id, end = '') => path.join(ROOT, 'public/models', id + end + '.glb');

const mean = (pam, k) => {
  const at = pam.indexOf('ENDHDR\n') + 7;
  let sum = 0, n = 0;
  for (let i = at + k; i < pam.length; i += 4) { sum += pam[i]; n++; }
  return sum / n / 255;
};

/** The triangles of `index` without the loose parts that are thin: the middle one of their three sizes is under `thin`. */
function withoutRods(index, place, thin) {
  const same = MeshoptSimplifier.generatePositionRemap(place, 3), up = Int32Array.from(same), boxes = new Map();
  const find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < index.length; i += 3) for (const k of [1, 2]) up[find(same[index[i + k]])] = find(same[index[i]]);
  for (const v of index) {
    const part = find(same[v]), box = boxes.get(part) ?? [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const a of [0, 1, 2]) { box[a] = Math.min(box[a], place[v * 3 + a]); box[a + 3] = Math.max(box[a + 3], place[v * 3 + a]); }
    boxes.set(part, box);
  }
  const rod = (box) => [0, 1, 2].map((a) => box[a + 3] - box[a]).sort((a, b) => a - b)[1] < thin;
  const rods = new Set([...boxes].filter(([, box]) => rod(box)).map(([part]) => part));
  return Uint32Array.from(index).filter((v, i) => !rods.has(find(same[index[i - i % 3]])));
}

/** What the file keeps: how it was made. */
const madeWith = ({ drop, thin, error, picture }) => `${drop} ${thin} ${error} ${picture}`;

export async function lighten(id, settings = LIGHT[id]) {
  const { drop, thin, error, picture } = settings;
  await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const source = readFileSync(file(id)), doc = await io.readBinary(new Uint8Array(source)), root = doc.getRoot(), buffer = root.listBuffers()[0];
  const work = mkdtempSync(path.join(tmpdir(), 'light-'));
  const tool = (name, ...args) => execFileSync(name, ['-quiet', ...args]);
  try {
    doc.createExtension(EXTTextureWebP).setRequired(true);
    for (const [n, texture] of root.listTextures().entries()) {
      const from = path.join(work, `${n}.${texture.getMimeType().slice(6)}`);
      writeFileSync(from, texture.getImage());
      texture.userWork = from;
    }
    for (const m of root.listMaterials()) {
      const rough = m.getMetallicRoughnessTexture();
      if (rough) {
        const webp = path.join(work, 'mean.webp'), pam = path.join(work, 'mean.pam');
        tool('cwebp', '-lossless', rough.userWork, '-o', webp); tool('dwebp', webp, '-pam', '-o', pam);
        const px = readFileSync(pam);
        m.setRoughnessFactor(m.getRoughnessFactor() * mean(px, 1)).setMetallicFactor(m.getMetallicFactor() * mean(px, 2)).setMetallicRoughnessTexture(null);
      }
      m.setNormalTexture(null).setOcclusionTexture(null);
    }
    for (const texture of root.listTextures()) {
      if (texture.listParents().length < 2) { texture.dispose(); continue; } // (only the document holds it)
      const [w, h] = texture.getSize(), share = Math.min(1, picture / Math.max(w, h)), out = path.join(work, 'out.webp');
      tool('cwebp', '-q', '85', '-m', '6', '-sharp_yuv', '-alpha_q', '100', '-exact', '-metadata', 'none',
        '-resize', String(Math.max(1, Math.round(w * share))), String(Math.max(1, Math.round(h * share))), texture.userWork, '-o', out);
      texture.setImage(new Uint8Array(readFileSync(out))).setMimeType('image/webp').setURI('');
    }
    const told = [];
    for (const node of root.listNodes()) {
      const mesh = node.getMesh();
      if (!mesh) continue;
      for (const part of mesh.listPrimitives()) {
        const name = part.getMaterial().getName(), index = Uint32Array.from(part.getIndices().getArray()), place = Float32Array.from(part.getAttribute('POSITION').getArray());
        const before = index.length / 3;
        let left = drop.test(name) ? new Uint32Array(0) : index;
        if (left.length) left = withoutRods(left, place, thin);
        if (left.length) {
          const uv = part.getAttribute('TEXCOORD_0'), textured = Boolean(part.getMaterial().getBaseColorTexture()), stride = 5, count = place.length / 3;
          const extra = new Float32Array(count * stride), normal = part.getAttribute('NORMAL').getArray();
          for (let i = 0; i < count; i++) {
            extra.set(normal.subarray(i * 3, i * 3 + 3), i * stride);
            if (textured) { extra[i * stride + 3] = uv.getArray()[i * 2]; extra[i * stride + 4] = uv.getArray()[i * 2 + 1]; }
          }
          [left] = MeshoptSimplifier.simplifyWithAttributes(left, place, 3, extra, stride, [.4, .4, .4, .5, .5], null, 0, error, ['ErrorAbsolute', 'Prune', 'Permissive']);
        }
        told.push(`${name}: ${before} to ${left.length / 3}`);
        if (!left.length) { mesh.removePrimitive(part); part.dispose(); continue; }
        const [remap, unique] = MeshoptSimplifier.compactMesh(left);
        for (const kind of part.listSemantics()) {
          const old = part.getAttribute(kind);
          if (kind === 'TANGENT') { part.setAttribute(kind, null); continue; }
          const size = old.getElementSize(), from = old.getArray(), array = new from.constructor(unique * size);
          for (let i = 0; i < remap.length; i++) if (remap[i] !== 0xffffffff) for (let k = 0; k < size; k++) array[remap[i] * size + k] = from[i * size + k];
          part.setAttribute(kind, doc.createAccessor().setType(old.getType()).setBuffer(buffer).setArray(array).setNormalized(old.getNormalized()));
        }
        part.setIndices(doc.createAccessor().setType('SCALAR').setBuffer(buffer).setArray(unique < 65535 ? Uint16Array.from(left) : left));
      }
      if (!mesh.listPrimitives().length) { mesh.dispose(); node.dispose(); }
    }
    for (const m of root.listMaterials()) if (m.listParents().length < 2) m.dispose();
    for (const t of root.listTextures()) if (t.listParents().length < 2) t.dispose();
    for (const a of root.listAccessors()) if (a.listParents().length < 2) a.dispose();
    root.getAsset().extras = { light: { source: sha(source), method: METHOD, settings: madeWith(settings) } };
    return { bytes: await io.writeBinary(doc), told };
  } finally { rmSync(work, { recursive: true, force: true }); }
}

/** Is the light version there, and made from the full model as it is, with these settings? */
export async function upToDate(id, settings = LIGHT[id]) {
  if (!existsSync(file(id, '_far'))) return false;
  const bytes = readFileSync(file(id, '_far')), json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
  const its = json.asset?.extras?.light;
  return its?.method === METHOD && its.settings === madeWith(settings) && its.source === sha(readFileSync(file(id)));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let bad = false;
  for (const id of Object.keys(LIGHT)) {
    if (await upToDate(id)) { console.log(`${id}: up to date`); continue; }
    if (process.argv.includes('--check')) { bad = true; console.log(`${id}: missing or out of date`); continue; }
    const { bytes, told } = await lighten(id);
    writeFileSync(file(id, '_far'), bytes);
    console.log(told.join('\n')); console.log(`${id}: ${bytes.byteLength} bytes`);
  }
  if (bad) process.exitCode = 1;
}
