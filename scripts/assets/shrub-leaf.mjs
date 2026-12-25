#!/usr/bin/env node
// The leaf cards of every shrub (waterfront/landscape/shrub-kit.js) wear the same two pictures. The export from Blender puts a
// copy of them, 415 kB, into each file. Here they come out, and stand once in shrub-leaf.glb: the material, on a small mesh.
// Points, triangles and materials of the shrubs stay as they are, byte for byte.
//
//   node scripts/assets/shrub-leaf.mjs            # after a new export of the shrubs
//   node scripts/assets/shrub-leaf.mjs --check    # exit 1 if a shrub carries the leaf pictures
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SHRUBS = fileURLToPath(new URL('../../waterfront/landscape/shrubs/', import.meta.url));
const LEAF = 'shrub-leaf.glb', PICTURES = ['shrub-atlas', 'shrub-atlas-normal'];
const pad = (n) => Math.ceil(n / 4) * 4;

/** A GLB file as { json, bin }, and back. */
export function readGlb(bytes) {
  const n = bytes.readUInt32LE(12);
  return { json: JSON.parse(bytes.subarray(20, 20 + n).toString('utf8')), bin: bytes.subarray(20 + n + 8, 20 + n + 8 + bytes.readUInt32LE(20 + n)) };
}
function writeGlb({ json, bin }) {
  const text = Buffer.from(JSON.stringify(json)), head = Buffer.alloc(20, 0), middle = Buffer.alloc(8);
  const a = pad(text.length), b = pad(bin.length);
  head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + a + 8 + b, 8); head.writeUInt32LE(a, 12); head.write('JSON', 16);
  middle.writeUInt32LE(b, 0); middle.write('BIN\0', 4, 'latin1');
  return Buffer.concat([head, text, Buffer.alloc(a - text.length, 32), middle, bin, Buffer.alloc(b - bin.length)]);
}

/** The pictures inside a GLB: [{ name, bytes }]. */
export const picturesOf = ({ json, bin }) => (json.images ?? []).map((image) => {
  const view = json.bufferViews[image.bufferView], from = view.byteOffset ?? 0;
  return { name: image.name, bytes: bin.subarray(from, from + view.byteLength) };
});

/** The same file without its pictures: the views of the points and triangles move together. */
function bare({ json, bin }) {
  const out = structuredClone(json), gone = new Set(out.images.map((image) => image.bufferView)), parts = [], place = new Map();
  let length = 0;
  out.bufferViews = out.bufferViews.filter((view, i) => {
    if (gone.has(i)) return false;
    place.set(i, place.size);
    const from = view.byteOffset ?? 0, bytes = Buffer.alloc(pad(view.byteLength));
    bin.copy(bytes, 0, from, from + view.byteLength);
    parts.push(bytes);
    view.byteOffset = length;
    length += bytes.length;
    return true;
  });
  for (const accessor of out.accessors) accessor.bufferView = place.get(accessor.bufferView);
  for (const material of out.materials) { delete material.pbrMetallicRoughness?.baseColorTexture; delete material.normalTexture; }
  for (const key of ['images', 'textures', 'samplers', 'extensionsUsed', 'extensionsRequired']) delete out[key];
  out.buffers = [{ byteLength: length }];
  return { json: out, bin: Buffer.concat(parts) };
}

const carries = (glb) => picturesOf(glb).some((picture) => PICTURES.includes(picture.name));

const read = (file) => readGlb(readFileSync(path.join(SHRUBS, file)));
/** The files whose leaves are cards with the shared material, and those of them that carry the pictures and should not. */
export const leafyShrubs = () => readdirSync(SHRUBS).filter((file) => file.endsWith('.glb') && file !== LEAF && read(file).json.materials[0].name === 'shrub_leaf');
export const heavyShrubs = () => leafyShrubs().filter((file) => carries(read(file)));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const heavy = heavyShrubs();
  if (process.argv.includes('--check')) {
    if (heavy.length) { console.error('These shrubs carry the leaf pictures (run scripts/assets/shrub-leaf.mjs): ' + heavy.join(', ')); process.exit(1); }
  } else if (heavy.length) {
    const files = heavy.map((file) => ({ file, bytes: readFileSync(path.join(SHRUBS, file)) })).sort((a, b) => a.bytes.length - b.bytes.length);
    const want = picturesOf(readGlb(files[0].bytes));
    for (const { file, bytes } of files) {
      for (const [i, picture] of picturesOf(readGlb(bytes)).entries()) if (!picture.bytes.equals(want[i].bytes)) throw new Error(`${file}: another ${picture.name}`);
    }
    if (existsSync(path.join(SHRUBS, LEAF)) && heavy.length < leafyShrubs().length && !picturesOf(read(LEAF)).every((picture, i) => picture.bytes.equals(want[i].bytes))) {
      throw new Error('The leaf pictures are new: export every shrub again first');
    }
    writeFileSync(path.join(SHRUBS, LEAF), files[0].bytes); // (the smallest: a box of 32 points)
    for (const { file, bytes } of files) writeFileSync(path.join(SHRUBS, file), writeGlb(bare(readGlb(bytes))));
    console.log(`${files.length} files, ${Math.round(files.reduce((n, f) => n + f.bytes.length, 0) / 1000)} kB before, ${Math.round((files.reduce((n, f) => n + readFileSync(path.join(SHRUBS, f.file)).length, 0) + files[0].bytes.length) / 1000)} kB now`);
  }
}
