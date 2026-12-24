#!/usr/bin/env node
// Smaller copies of the heaviest models for the public web release (fogcity.fun). The sources in
// public/ stay as they are: the Mac, iPhone and Vision Pro builds and the dev server keep reading them.
// The public release (waterfront/release-assets.mjs) ships the copy in waterfront/assets/web-models/
// at the same URL when the manifest names it and the source's sha256 still matches.
//
//   geometry  EXT_meshopt_compression, lossless (every vertex value kept: compress-glb.mjs's check).
//   textures  re-encoded as lossy WebP at the same size in pixels. Colour maps quality 90, data maps
//             (normal, roughness/metal, occlusion) quality 95, both with sharp RGB to YUV. A picture is
//             kept as it was when its new copy is not 5 % smaller or its PSNR falls under MIN_PSNR dB.
//             Identical pictures are stored once.
//   KTX2      the files in KTX2_FILES get GPU-compressed pictures instead (KHR_texture_basisu, ETC1S
//             quality 160, mipmaps in the file): the graphics chip holds them at a quarter of the
//             memory of a decoded WebP. Their loader must be createGltfLoader() (src/render/gltf-loader.ts).
//             Not for the crowd bodies: the page draws their pictures into atlases.
//   checks    every accessor equal to the source's (value for value); same nodes, animations,
//             materials and picture sizes.
//
// Needs cwebp and dwebp (libwebp tools: `brew install webp`, `apt-get install webp`).
//   node scripts/assets/web-models.mjs            # make every copy that is missing or out of date
//   node scripts/assets/web-models.mjs --check    # exit 1 if a copy is missing or out of date
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP, KHRTextureBasisu } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { sameAccessors } from './compress-glb.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const WEB_MODELS_DIR = path.join(ROOT, 'waterfront/assets/web-models');
export const MANIFEST = path.join(WEB_MODELS_DIR, 'manifest.json');
/** The street models of the public release (public/models/street/*.glb in waterfront/public-assets.txt). */
const STREET_MODELS = readFileSync(path.join(ROOT, 'waterfront/public-assets.txt'), 'utf8').split(/\r?\n/)
  .filter((file) => /^models\/street\/[^/]+\.glb$/.test(file)).sort();
/** Files (paths under public/) that get a web copy. The driver has its own (waterfront/assets/driver-web.glb). */
export const WEB_MODEL_FILES = Object.freeze([
  'models/ferry-building.glb',
  'models/crowd/dax.glb',
  ...['01', '02', '03', '05', '07', '09', '11'].map((n) => `models/crowd/Female_Adult_${n}.glb`),
  ...['02', '03', '04', '06', '08', '10', '12'].map((n) => `models/crowd/Male_Adult_${n}.glb`),
  ...STREET_MODELS,
]);
/** Files whose pictures ship GPU-compressed (KTX2). Bump KTX2_METHOD when that recipe changes. */
export const KTX2_FILES = Object.freeze(['models/ferry-building.glb', ...STREET_MODELS]);
export const KTX2_METHOD = 1;
const KTX2_QUALITY = 160;
/** Bump when the method changes: --check then asks for every copy to be made again. */
export const METHOD = 1;
const MIN_PSNR = 38;
const run = promisify(execFile);
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

let io = null;
async function nodeIO() {
  if (!io) {
    await MeshoptDecoder.ready; await MeshoptEncoder.ready;
    io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  }
  return io;
}

function roles(doc) {
  const out = new Map();
  for (const m of doc.getRoot().listMaterials()) {
    const set = (t, r) => { if (t && out.get(t) !== 'data') out.set(t, r); };
    set(m.getBaseColorTexture(), 'color'); set(m.getEmissiveTexture(), 'color');
    set(m.getNormalTexture(), 'data'); set(m.getMetallicRoughnessTexture(), 'data'); set(m.getOcclusionTexture(), 'data');
  }
  return out;
}

/** RGBA pixels of a WebP file (dwebp -pam). */
async function pixels(webpFile, work, n) {
  const pam = path.join(work, `px${n}.pam`);
  await run('dwebp', ['-quiet', webpFile, '-pam', '-o', pam]);
  const b = readFileSync(pam);
  const end = b.indexOf('ENDHDR\n') + 7;
  const head = b.toString('ascii', 0, end);
  const w = Number(/WIDTH (\d+)/.exec(head)[1]), h = Number(/HEIGHT (\d+)/.exec(head)[1]);
  return { w, h, data: b.subarray(end) };
}

function psnr(a, b) {
  if (a.w !== b.w || a.h !== b.h) return 0;
  let sum = 0, n = 0;
  for (let i = 0; i < a.data.length; i += 4) for (let c = 0; c < 3; c++) { const d = a.data[i + c] - b.data[i + c]; sum += d * d; n++; }
  return sum === 0 ? 99 : 10 * Math.log10((255 * 255) / (sum / n));
}

/** A smaller lossy WebP of one picture, or null to keep it. */
async function lossy(bytes, mime, role, work, n) {
  const ext = mime === 'image/png' ? '.png' : mime === 'image/jpeg' ? '.jpg' : mime === 'image/webp' ? '.webp' : null;
  if (!ext) return null;
  const src = path.join(work, `in${n}${ext}`);
  writeFileSync(src, bytes);
  // The reference pixels: a lossless WebP of a PNG or JPEG, or the WebP itself.
  let ref = src;
  if (ext !== '.webp') { ref = path.join(work, `ref${n}.webp`); await run('cwebp', ['-quiet', '-lossless', '-exact', '-metadata', 'none', src, '-o', ref]); }
  // cwebp reads PNG and JPEG, not WebP: decode a WebP to PNG first.
  let input = src;
  if (ext === '.webp') { input = path.join(work, `dec${n}.png`); await run('dwebp', ['-quiet', src, '-o', input]); }
  const want = await pixels(ref, work, `r${n}`);
  for (const q of role === 'color' ? [90, 96] : [95, 100]) {
    const out = path.join(work, `out${n}-${q}.webp`);
    await run('cwebp', ['-quiet', '-q', String(q), '-m', '6', '-sharp_yuv', '-alpha_q', '100', '-exact', '-metadata', 'none', input, '-o', out]);
    const webp = readFileSync(out);
    if (webp.byteLength >= bytes.byteLength * 0.95) return null;
    if (psnr(want, await pixels(out, work, `o${n}`)) >= MIN_PSNR) return new Uint8Array(webp);
  }
  return null;
}

function summary(doc) {
  const root = doc.getRoot();
  return JSON.stringify({
    nodes: root.listNodes().map((n) => n.getName()),
    animations: root.listAnimations().map((a) => a.getName()),
    materials: root.listMaterials().map((m) => m.getName()),
    meshes: root.listMeshes().map((m) => m.listPrimitives().length),
  });
}

/** One picture as KTX2 (ETC1S, with mipmaps). Colour maps are sRGB; a normal map is told to the encoder. */
async function ktx2Picture(bytes, role, normal) {
  const [{ encodeToKTX2 }, { default: sharp }] = await Promise.all([import('ktx2-encoder'), import('sharp')]);
  const imageDecoder = async (b) => {
    const { data, info } = await sharp(b).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { data: new Uint8Array(data), width: info.width, height: info.height };
  };
  const color = role === 'color';
  return encodeToKTX2(bytes, { isUASTC: false, generateMipmap: true, isPerceptual: color, isSetKTX2SRGBTransferFunc: color,
    imageDecoder, needSupercompression: false, qualityLevel: KTX2_QUALITY, compressionLevel: 2, isNormalMap: normal && !color });
}

/** The web copy of one model's bytes, with a note. With ktx2, its pictures become GPU-compressed. */
export async function webModel(input, { ktx2 = false } = {}) {
  const io = await nodeIO();
  const doc = await io.readBinary(input);
  const work = mkdtempSync(path.join(tmpdir(), 'fogcity-web-model-'));
  let changed = 0, kept = 0, merged = 0;
  try {
    // Identical pictures once.
    const seen = new Map();
    for (const t of doc.getRoot().listTextures()) {
      const key = sha256(t.getImage() ?? new Uint8Array()) + t.getMimeType();
      const first = seen.get(key);
      if (!first) { seen.set(key, t); continue; }
      t.listParents().forEach((p) => p !== doc.getRoot() && p.swap(t, first));
      t.dispose(); merged++;
    }
    const role = roles(doc);
    if (ktx2) {
      const normals = new Set(doc.getRoot().listMaterials().map((m) => m.getNormalTexture()));
      // One at a time: the encoder is one WebAssembly instance.
      for (const t of doc.getRoot().listTextures()) {
        const img = t.getImage();
        if (!img || !/^image\/(png|jpeg|webp)$/.test(t.getMimeType())) { kept++; continue; }
        t.setImage(await ktx2Picture(img, role.get(t) ?? 'data', normals.has(t))).setMimeType('image/ktx2');
        if (t.getURI()) t.setURI(t.getURI().replace(/\.(png|jpe?g|webp)$/i, '.ktx2'));
        changed++;
      }
    } else await Promise.all(doc.getRoot().listTextures().map(async (t, n) => {
      const img = t.getImage();
      const webp = img && await lossy(img, t.getMimeType(), role.get(t) ?? 'data', work, n);
      if (!webp) { kept++; return; }
      t.setImage(webp).setMimeType('image/webp');
      if (t.getURI()) t.setURI(t.getURI().replace(/\.(png|jpe?g)$/i, '.webp'));
      changed++;
    }));
  } finally { rmSync(work, { recursive: true, force: true }); }
  if (changed && ktx2) {
    for (const e of doc.getRoot().listExtensionsUsed()) if (e.extensionName === 'EXT_texture_webp') e.dispose();
    doc.createExtension(KHRTextureBasisu).setRequired(true);
  } else if (changed) doc.createExtension(EXTTextureWebP).setRequired(true);
  if (doc.getRoot().listAccessors().length) {
    doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  }
  const bytes = await io.writeBinary(doc);
  const before = await io.readBinary(input), after = await io.readBinary(bytes);
  const problem = sameAccessors(before, after) ?? (summary(before) === summary(after) ? null : 'structure');
  if (problem) throw new Error('web copy check failed: ' + problem);
  return { bytes, note: `pictures: ${changed} ${ktx2 ? 'as KTX2' : 're-encoded'}, ${kept} kept, ${merged} duplicates merged` };
}

export function readManifest(file = MANIFEST) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { method: METHOD, files: {} };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check');
  const manifest = readManifest();
  const stale = [];
  let before = 0, after = 0;
  for (const file of WEB_MODEL_FILES) {
    const src = readFileSync(path.join(ROOT, 'public', file));
    const out = path.join(WEB_MODELS_DIR, file);
    const entry = manifest.files[file];
    const ktx2 = KTX2_FILES.includes(file);
    const fresh = manifest.method === METHOD && entry?.source === sha256(src) && existsSync(out) && sha256(readFileSync(out)) === entry.web &&
      (entry.ktx2 ?? 0) === (ktx2 ? KTX2_METHOD : 0);
    if (fresh) { before += src.length; after += entry.bytes; continue; }
    stale.push(file);
    if (check) continue;
    const { bytes, note } = await webModel(new Uint8Array(src), { ktx2 });
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, bytes);
    manifest.files[file] = { source: sha256(src), web: sha256(bytes), bytes: bytes.byteLength, ...(ktx2 ? { ktx2: KTX2_METHOD } : {}) };
    before += src.length; after += bytes.byteLength;
    console.log(`${(src.length / 1e6).toFixed(2).padStart(6)} -> ${(bytes.byteLength / 1e6).toFixed(2).padStart(5)} MB  ${file}  (${note})`);
  }
  if (check) {
    if (stale.length) { console.error('Web model copies out of date (run node scripts/assets/web-models.mjs):\n  ' + stale.join('\n  ')); process.exit(1); }
    console.log('web model copies up to date');
  } else {
    manifest.method = METHOD;
    for (const f of Object.keys(manifest.files)) if (!WEB_MODEL_FILES.includes(f)) delete manifest.files[f];
    writeFileSync(MANIFEST, JSON.stringify(manifest, null, 1) + '\n');
    console.log(`total ${(before / 1e6).toFixed(1)} MB -> ${(after / 1e6).toFixed(1)} MB`);
  }
}
