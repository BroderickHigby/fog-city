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
//             Identical pictures are stored once. Models that are drawn from far (FAR_PICTURES) also get
//             smaller pictures, compared with the source's picture at that size (FAR_PSNR). A PNG picture
//             of EXACT_REST that is not alike enough as a lossy WebP becomes a lossless one: the same pixels.
//   checks    every accessor equal to the source's (value for value); same nodes, animations,
//             materials and (but for FAR_PICTURES) picture sizes. TIGHT_SHAPES: every corner and its normal in
//             the same place and direction to what 16 bits hold.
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
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { sameAccessors } from './compress-glb.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const WEB_MODELS_DIR = path.join(ROOT, 'waterfront/assets/web-models');
export const MANIFEST = path.join(WEB_MODELS_DIR, 'manifest.json');
/** What stands along the street, as it is drawn from far. */
const LIGHT_STREET_MODELS = ['bench-promenade', 'bench-promenade_b', 'litter-bin', 'lamp-cobra', 'bench-city', 'news-rack', 'bike-rack-u']
  .map((name) => `models/street/${name}_lod1.glb`);
/** The three sizes of a bike share station, near and from far. All six hold the same pictures, 0.9 MB, three quarters of each file. */
const BIKE_STATIONS = ['08', '12', '19'].map((n) => `models/bike-share/bike-station-${n}`);
const LIGHT_BIKE_STATIONS = BIKE_STATIONS.map((name) => name + '_lod1.glb');
/** Landmarks with PNG pictures in them. The start in Golden Gate Park shows the Academy of Sciences, and its loading photo waits for all of it. */
const PLACES = ['academy-of-sciences', 'de-young', 'spreckels-temple-of-music', 'conservatory-valley', 'pier39-garage', 'palace-of-fine-arts']
  .map((name) => `models/${name}.glb`);
/** Files (paths under public/) that get a web copy. The driver has its own (waterfront/assets/driver-web.glb). */
export const WEB_MODEL_FILES = Object.freeze([
  'models/ferry-building.glb',
  'models/crowd/dax.glb',
  ...['01', '02', '03', '05', '07', '09', '11'].map((n) => `models/crowd/Female_Adult_${n}.glb`),
  ...['02', '03', '04', '06', '08', '10', '12'].map((n) => `models/crowd/Male_Adult_${n}.glb`),
  'models/hydrant.glb', 'models/traffic-cone.glb', ...LIGHT_STREET_MODELS,
  'models/r-evolution.glb',
  ...BIKE_STATIONS.map((name) => name + '.glb'), ...LIGHT_BIKE_STATIONS,
  ...PLACES, 'models/generic-player.glb',
]);
/**
 * Pixels on the longest side of a picture, for models that are drawn from far. The light hydrant stands 24 m away and more
 * (waterfront/roadside.js; closer by only until the detailed one is in): at 24 m it is about 40 pixels tall. A cone is as tall.
 * The light benches, bins and lamps stand 32 m away and more (waterfront/street-furniture-layer.js, the same way). The light
 * bike stations stand 45 m away and more (waterfront/bike-share-layer.js), up to 16 m long.
 */
export const FAR_PICTURES = Object.freeze(Object.fromEntries([
  ...['models/hydrant.glb', 'models/traffic-cone.glb', ...LIGHT_STREET_MODELS].map((file) => [file, 256]),
  ...LIGHT_BIKE_STATIONS.map((file) => [file, 256]),
]));
/**
 * Models of thousands of small parts, with places in 16-bit steps of the model (0.2 mm on a statue of 14 m) and normals in 16
 * bits. `flat`: meshes made of plain faces. Their copy has no normals, which in glTF means: draw flat faces. So the faces that
 * meet in a point share it: the steel rods of the statue on Embarcadero Plaza have 7,993 points in place of 47,904.
 */
export const TIGHT_SHAPES = Object.freeze({ 'models/r-evolution.glb': { flat: ['frame'] }, ...Object.fromEntries(LIGHT_BIKE_STATIONS.map((file) => [file, { flat: [] }])) });
/** A PNG picture of these that is not alike enough as a lossy WebP is stored as a lossless one: the same pixels in a third less. And a
 *  picture of the light bike stations that is not alike enough at its smaller size keeps the pixels of that size. (Until Dec 30, 2026 it kept
 *  its 2,048 points a side: more than half of each file, for the roughness of bikes that stand 45 m away.) */
export const EXACT_REST = Object.freeze([...PLACES, 'models/generic-player.glb', ...LIGHT_BIKE_STATIONS]);
/** Bump when the method changes: --check then asks for every copy to be made again. */
export const METHOD = 1;
const MIN_PSNR = 38;
/** WebP keeps color at half the size, which costs a small data map 5 to 8 dB. Nobody sees that from 24 m. */
const FAR_PSNR = 30;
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

/** A smaller lossy WebP of one picture (no side longer than `most` pixels), or null to keep it. */
async function lossy(bytes, mime, role, work, n, most) {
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
  let want = await pixels(ref, work, `r${n}`), resize = [];
  const share = most / Math.max(want.w, want.h);
  if (share < 1) {
    resize = ['-resize', String(Math.round(want.w * share)), String(Math.round(want.h * share))];
    const small = path.join(work, `small${n}.webp`);
    await run('cwebp', ['-quiet', '-lossless', '-exact', '-metadata', 'none', ...resize, input, '-o', small]);
    want = await pixels(small, work, `s${n}`);
  }
  for (const q of role === 'color' ? [90, 96] : [95, 100]) {
    const out = path.join(work, `out${n}-${q}.webp`);
    await run('cwebp', ['-quiet', '-q', String(q), '-m', '6', '-sharp_yuv', '-alpha_q', '100', '-exact', '-metadata', 'none', ...resize, input, '-o', out]);
    const webp = readFileSync(out);
    if (webp.byteLength >= bytes.byteLength * 0.95) return null;
    if (psnr(want, await pixels(out, work, `o${n}`)) >= (most < Infinity ? FAR_PSNR : MIN_PSNR)) return new Uint8Array(webp);
  }
  return null;
}

/** The same pixels as a lossless WebP, or null when that is not smaller. (Of a picture that is made smaller: those of the small one, from lossy().) */
async function lossless(bytes, mime, work, n) {
  const small = path.join(work, `small${n}.webp`);
  if (existsSync(small)) { const webp = readFileSync(small); return webp.byteLength < bytes.byteLength * 0.95 ? new Uint8Array(webp) : null; }
  if (mime !== 'image/png') return null;
  const src = path.join(work, `all${n}.png`), out = path.join(work, `all${n}.webp`);
  writeFileSync(src, bytes);
  await run('cwebp', ['-quiet', '-lossless', '-z', '9', '-exact', '-metadata', 'none', src, '-o', out]);
  const webp = readFileSync(out);
  return webp.byteLength < bytes.byteLength * 0.95 ? new Uint8Array(webp) : null;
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

const same = (a, b, off) => a.every((v, k) => Math.abs(v - b[k]) <= off);
/** Pack the shape of a model (TIGHT_SHAPES). Every mesh gets a place and a size on its node, so its points fill the 16 bits. */
function tighten(doc, { flat }) {
  const buffer = doc.getRoot().listBuffers()[0], accessor = (type, array, normalized = false) => doc.createAccessor().setType(type).setBuffer(buffer).setArray(array).setNormalized(normalized);
  doc.createExtension(KHRMeshQuantization).setRequired(true);
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    if (!same(node.getTranslation(), [0, 0, 0], 0) || !same(node.getScale(), [1, 1, 1], 0) || !same(node.getRotation(), [0, 0, 0, 1], 0) || mesh.listParents().length > 2)
      throw new Error(`${node.getName()} stands somewhere already`);
    const parts = mesh.listPrimitives(), low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
    for (const part of parts) part.getAttribute('POSITION').getArray().forEach((v, i) => { low[i % 3] = Math.min(low[i % 3], v); high[i % 3] = Math.max(high[i % 3], v); });
    const middle = low.map((v, k) => (v + high[k]) / 2), half = Math.max(...low.map((v, k) => (high[k] - v) / 2));
    node.setTranslation(middle).setScale([half, half, half]);
    for (const part of parts) {
      const points = Int16Array.from(part.getAttribute('POSITION').getArray(), (v, i) => Math.round((v - middle[i % 3]) / half * 32767));
      if (!flat.includes(mesh.getName())) {
        part.setAttribute('POSITION', accessor('VEC3', points, true));
        part.setAttribute('NORMAL', accessor('VEC3', Int16Array.from(part.getAttribute('NORMAL').getArray(), (v) => Math.round(v * 32767)), true));
        continue;
      }
      const ids = new Map(), shared = [];
      const order = Uint32Array.from(part.getIndices().getArray(), (i) => {
        const point = points.subarray(i * 3, i * 3 + 3), key = point.join();
        if (!ids.has(key)) { ids.set(key, shared.length / 3); shared.push(...point); }
        return ids.get(key);
      });
      const [places, count] = MeshoptEncoder.reorderMesh(order, true, true), sorted = new Int16Array(count * 3);
      places.forEach((to, from) => sorted.set(shared.slice(from * 3, from * 3 + 3), to * 3));
      part.setAttribute('NORMAL', null).setAttribute('POSITION', accessor('VEC3', sorted, true));
      part.setIndices(accessor('SCALAR', count < 65535 ? Uint16Array.from(order) : order));
    }
  }
  for (const a of doc.getRoot().listAccessors()) if (a.listParents().length < 2) a.dispose(); // (only the document holds it)
}
/** The name of the first mesh of a packed shape that differs from its source, or null. The order of the triangles may change, the side they face may not. */
function movedMesh(before, after, { flat }) {
  const copies = after.getRoot().listNodes();
  for (const [n, node] of before.getRoot().listNodes().entries()) for (const [p, part] of (node.getMesh()?.listPrimitives() ?? []).entries()) {
    const name = node.getMesh().getName(), copy = copies[n].getMesh().listPrimitives()[p], middle = copies[n].getTranslation(), half = copies[n].getScale()[0];
    const triangles = (list, place) => {
      const at = list.getAttribute('POSITION'), index = list.getIndices().getArray(), out = [];
      const corner = (i) => at.getElement(i, []).map((v, k) => Math.round(place(v, k) * 32767)).join();
      for (let i = 0; i < index.length; i += 3) {
        const c = [...index.subarray(i, i + 3)].map(corner), first = c.indexOf([...c].sort()[0]);
        out.push([0, 1, 2].map((k) => c[(first + k) % 3]).join(' '));
      }
      return out.sort().join();
    };
    if (triangles(part, (v, k) => (v - middle[k]) / half) !== triangles(copy, (v) => v)) return name;
    const normal = copy.getAttribute('NORMAL');
    if (flat.includes(name) !== !normal) return name;
    for (let i = 0; i < (normal?.getCount() ?? 0); i++) if (!same(part.getAttribute('NORMAL').getElement(i, []), normal.getElement(i, []), 1e-4)) return name;
  }
  return null;
}

/** The web copy of one model's bytes, with a note. `most`: the longest side of its pictures in pixels; `tight`: TIGHT_SHAPES; `exact`: EXACT_REST. */
export async function webModel(input, most = Infinity, tight = null, exact = false) {
  const io = await nodeIO();
  const doc = await io.readBinary(input);
  const work = mkdtempSync(path.join(tmpdir(), 'fogcity-web-model-'));
  let changed = 0, kept = 0, merged = 0, whole = 0;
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
    await Promise.all(doc.getRoot().listTextures().map(async (t, n) => {
      const img = t.getImage();
      let webp = img && await lossy(img, t.getMimeType(), role.get(t) ?? 'data', work, n, most);
      if (!webp && img && exact && (webp = await lossless(img, t.getMimeType(), work, n))) whole++;
      if (!webp) { kept++; return; }
      t.setImage(webp).setMimeType('image/webp');
      if (t.getURI()) t.setURI(t.getURI().replace(/\.(png|jpe?g)$/i, '.webp'));
      changed++;
    }));
  } finally { rmSync(work, { recursive: true, force: true }); }
  if (changed) doc.createExtension(EXTTextureWebP).setRequired(true);
  if (tight) tighten(doc, tight);
  if (doc.getRoot().listAccessors().length) {
    doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  }
  const bytes = await io.writeBinary(doc);
  const before = await io.readBinary(input), after = await io.readBinary(bytes);
  const problem = (tight ? movedMesh(before, after, tight) : sameAccessors(before, after)) ?? (summary(before) === summary(after) ? null : 'structure');
  if (problem) throw new Error('web copy check failed: ' + problem);
  return { bytes, note: `pictures: ${changed} re-encoded${whole ? ` (${whole} lossless)` : ''}, ${kept} kept, ${merged} duplicates merged` };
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
    const entry = manifest.files[file], most = FAR_PICTURES[file], tight = TIGHT_SHAPES[file], exact = EXACT_REST.includes(file) || undefined;
    const fresh = manifest.method === METHOD && entry?.source === sha256(src) && entry.most === most && JSON.stringify(entry.tight) === JSON.stringify(tight) && entry.exact === exact && existsSync(out) && sha256(readFileSync(out)) === entry.web;
    if (fresh) { before += src.length; after += entry.bytes; continue; }
    stale.push(file);
    if (check) continue;
    const { bytes, note } = await webModel(new Uint8Array(src), most, tight, exact);
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, bytes);
    manifest.files[file] = { source: sha256(src), web: sha256(bytes), bytes: bytes.byteLength, ...(most && { most }), ...(tight && { tight }), ...(exact && { exact }) };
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
