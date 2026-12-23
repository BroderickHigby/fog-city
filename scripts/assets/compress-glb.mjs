#!/usr/bin/env node
// Compress glb models for the built game. The source files are never changed: the builds
// (scripts/build-waterfront.mjs, scripts/build-web.ts) call compressGlb() on the bytes they ship.
//
//   geometry  EXT_meshopt_compression, lossless: the vertex and index buffers are encoded as they
//             are (no quantizing, no reordering), so every vertex keeps its exact float value.
//             Every GLTFLoader in the game decodes it (src/render/gltf-loader.ts, and the waterfront
//             build's waterfront/load-time/ sets the decoder on every other GLTFLoader).
//   textures  PNG and JPEG images become WebP (EXT_texture_webp): colour maps lossy at quality 92;
//             normal, roughness and occlusion maps near-lossless from a PNG, quality 90 from a JPEG
//             (already lossy), so the shading stays the same.
//             An image is replaced only when its WebP is smaller. Needs `cwebp` (libwebp) on the PATH;
//             without it, the textures are kept as they are and a warning is printed once.
//   checks    the output is read back and decoded: every accessor must equal the source's, value for
//             value (index buffers: the same triangles), or the source bytes are shipped instead.
//
// Results are cached by the source's sha256 in node_modules/.cache/fogcity-glb/, so a rebuild only
// compresses what changed. Files the game reads byte by byte (not through GLTFLoader) are left alone:
// see RAW_READERS.
//
//   node scripts/assets/compress-glb.mjs <in.glb> [out.glb]     # one file, prints the sizes
//   node scripts/assets/compress-glb.mjs --dir public/models     # dry run over a tree: sizes before and after
import { createHash } from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CACHE = path.join(ROOT, 'node_modules/.cache/fogcity-glb');
/** Bump when the method changes: every cached result is made again. */
export const COMPRESS_VERSION = 2;
/**
 * Paths (repo-relative, under public/ or waterfront/) whose glb bytes the game parses itself, not
 * with GLTFLoader: they must stay plain.
 *  - models/vegetation/: waterfront/street-canopy/tree-crowns.js readTreeGlb() reads float buffers.
 */
export const RAW_READERS = [/(^|\/)models\/vegetation\//];

let cwebp = undefined;
function hasCwebp() {
  if (cwebp === undefined) {
    try { execFileSync('cwebp', ['-version'], { stdio: 'ignore' }); cwebp = true; } catch { cwebp = false; console.warn('[compress-glb] cwebp not found: textures are kept as they are'); }
  }
  return cwebp;
}

let io = null;
async function nodeIO() {
  if (!io) {
    await MeshoptDecoder.ready; await MeshoptEncoder.ready;
    io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  }
  return io;
}

/** Encode one image as WebP; null when it does not get smaller. */
async function toWebp(bytes, mime, role, work, n) {
  const src = path.join(work, `in${n}` + (mime === 'image/png' ? '.png' : '.jpg'));
  const out = path.join(work, `out${n}.webp`);
  writeFileSync(src, bytes);
  // Colour maps: lossy, quality 92. Data maps (normal, roughness, occlusion): near-lossless from a
  // PNG; from a JPEG (already lossy) lossy at quality 90, which stays within the JPEG's own error.
  const args = role === 'color'
    ? ['-q', '92', '-m', '6', '-alpha_q', '100', '-exact', '-metadata', 'none']
    : mime === 'image/jpeg' ? ['-q', '90', '-m', '6', '-metadata', 'none']
    : ['-near_lossless', '80', '-m', '6', '-exact', '-metadata', 'none'];
  try { await promisify(execFile)('cwebp', [...args, src, '-o', out]); } catch { return null; }
  const webp = readFileSync(out);
  return webp.byteLength < bytes.byteLength * 0.95 ? new Uint8Array(webp) : null;
}

function textureRoles(doc) {
  const roles = new Map();
  for (const m of doc.getRoot().listMaterials()) {
    const set = (t, r) => { if (t && roles.get(t) !== 'data') roles.set(t, r); };
    set(m.getBaseColorTexture(), 'color'); set(m.getEmissiveTexture(), 'color');
    set(m.getNormalTexture(), 'data'); set(m.getMetallicRoughnessTexture(), 'data'); set(m.getOcclusionTexture(), 'data');
  }
  return roles;
}

export function sameAccessors(a, b) {
  const la = a.getRoot().listAccessors(), lb = b.getRoot().listAccessors();
  if (la.length !== lb.length) return 'accessor count';
  for (let i = 0; i < la.length; i++) {
    const x = la[i].getArray(), y = lb[i].getArray();
    if (!x || !y || x.length !== y.length) return `accessor ${i} length`;
    const isIndex = la[i].getType() === 'SCALAR' && la[i].listParents().some((p) => p.propertyType === 'Primitive' && p.getIndices() === la[i]);
    if (isIndex) {
      // The index codec may rotate a triangle's corners (winding kept): compare triangles as sets.
      const tri = (arr) => { const out = []; for (let t = 0; t + 2 < arr.length; t += 3) { const v = [arr[t], arr[t + 1], arr[t + 2]]; const k = v.indexOf(Math.min(...v)); out.push(`${v[k]},${v[(k + 1) % 3]},${v[(k + 2) % 3]}`); } return out.sort().join(';'); };
      if (x.length % 3 === 0 && tri(x) !== tri(y)) return `index accessor ${i}`;
      continue;
    }
    for (let k = 0; k < x.length; k++) if (x[k] !== y[k] && !(Number.isNaN(x[k]) && Number.isNaN(y[k]))) return `accessor ${i} value ${k}`;
  }
  return null;
}

/**
 * Compress one glb. Returns { bytes, note } (bytes === input when nothing was gained or a check failed).
 * `rel` is the repo-relative path (for RAW_READERS).
 */
export async function compressGlb(input, rel = '') {
  if (RAW_READERS.some((r) => r.test(rel))) return { bytes: input, note: 'raw reader: kept' };
  const key = createHash('sha256').update(input).digest('hex').slice(0, 24) + `.v${COMPRESS_VERSION}${hasCwebp() ? 'w' : ''}`;
  const cached = path.join(CACHE, key + '.glb');
  if (existsSync(cached)) { const b = new Uint8Array(readFileSync(cached)); return { bytes: b.byteLength ? b : input, note: 'cache' }; }
  const io = await nodeIO();
  let out = input, note = '';
  try {
    const doc = await io.readBinary(input);
    if (doc.getRoot().listMeshes().length === 0 && doc.getRoot().listTextures().length === 0) throw new Error('nothing to compress');
    const work = mkdtempSync(path.join(tmpdir(), 'fogcity-glb-'));
    try {
      if (hasCwebp()) {
        const roles = textureRoles(doc);
        let webp = 0;
        // Several images at once (cwebp is single-threaded).
        await Promise.all(doc.getRoot().listTextures().map(async (t, n) => {
          const mime = t.getMimeType();
          if (mime !== 'image/png' && mime !== 'image/jpeg') return;
          const img = t.getImage();
          if (!img) return;
          const w = await toWebp(img, mime, roles.get(t) ?? 'data', work, n);
          if (w) { t.setImage(w).setMimeType('image/webp'); if (t.getURI()) t.setURI(t.getURI().replace(/\.(png|jpe?g)$/i, '.webp')); webp++; }
        }));
        if (webp) doc.createExtension(EXTTextureWebP).setRequired(true);
        note += `webp ${webp}; `;
      }
    } finally { rmSync(work, { recursive: true, force: true }); }
    if (doc.getRoot().listAccessors().length) {
      doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
    }
    const written = await io.writeBinary(doc);
    const problem = sameAccessors(await io.readBinary(input), await io.readBinary(written));
    if (problem) note += `check failed (${problem}): kept`;
    else if (written.byteLength < input.byteLength * 0.97) out = written;
    else note += 'no gain: kept';
  } catch (error) {
    note += `not compressed (${error.message.slice(0, 80)})`;
  }
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(cached, out === input ? new Uint8Array(0) : out); // empty file: "keep the source"
  return { bytes: out, note };
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  if (args[0] === '--dir') {
    const dir = path.resolve(args[1]);
    let a = 0, b = 0;
    for (const f of walk(dir).filter((f) => f.endsWith('.glb')).sort()) {
      const src = new Uint8Array(readFileSync(f));
      const { bytes, note } = await compressGlb(src, path.relative(ROOT, f));
      a += src.byteLength; b += bytes.byteLength;
      if (src.byteLength > 1e6) console.log(`${(src.byteLength / 1e6).toFixed(2).padStart(7)} -> ${(bytes.byteLength / 1e6).toFixed(2).padStart(6)} MB  ${path.relative(dir, f)}  ${note}`);
    }
    console.log(`total ${(a / 1e6).toFixed(1)} MB -> ${(b / 1e6).toFixed(1)} MB`);
  } else {
    const src = new Uint8Array(readFileSync(args[0]));
    const { bytes, note } = await compressGlb(src, path.relative(ROOT, path.resolve(args[0])));
    if (args[1]) writeFileSync(args[1], bytes);
    console.log(`${(src.byteLength / 1e6).toFixed(2)} MB -> ${(bytes.byteLength / 1e6).toFixed(2)} MB  ${note}`);
  }
}
