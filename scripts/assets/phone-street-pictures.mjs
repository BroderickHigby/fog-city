// Stores every picture of the packed street once. The bake writes a layer for each texture of the full game, and many of those
// are the same picture again; the strip (phone-strip-street.mjs) leaves pictures that no shape wears any more. Both cost a
// full layer on the graphics chip. The look does not change: every corner gets the number of the same picture.
// The last step before the files ship: node scripts/assets/phone-street-pictures.mjs STREET_DIR OUT_DIR
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptEncoder } from 'meshoptimizer';
import { openStreet } from './phone-street-file.mjs';

const B = 129; // (kit-material.js: 0 no picture, 1 to 128 the large stack, from 129 the small one; the second number is the bumps)

/** Which picture a corner's two numbers mean: [stack, layer], or null for none. */
export const pictureOf = (id, channel) => (!id ? null : channel === 1 ? ['n', id - 1] : id < B ? ['a', id - 1] : ['b', id - B]);

/** For each stack { layers: the old numbers to keep, in order, to: old number -> new number }. `worn`: { a, b, n } Sets of layers in use. */
export function oncePerPicture(pictures, bytes, worn) {
  return Object.fromEntries(['a', 'b', 'n'].map((stack) => {
    const layers = [], to = new Map(), known = new Map();
    pictures[stack].layers.forEach(([at, length], layer) => {
      if (!worn[stack].has(layer)) return;
      const key = createHash('sha256').update(bytes.subarray(at, at + length)).digest('hex');
      if (!known.has(key)) { known.set(key, layers.length); layers.push(layer); }
      to.set(layer, known.get(key));
    });
    return [stack, { layers, to }];
  }));
}

export async function packPictures(dir, out) {
  await MeshoptEncoder.ready;
  const { list, load } = await openStreet(dir), read = (name) => fs.readFileSync(`${dir}/${name}`), shapes = read('street-shapes.bin'), pictures = read('street-pictures.bin');
  const result = structuredClone(list), worn = { a: new Set(), b: new Set(), n: new Set() }, wearing = new Map();
  for (const [cls, entry] of Object.entries(list.classes)) {
    if (!entry.streams.m) continue;
    const { streams: { m }, index } = load(cls);
    for (const [start, count] of entry.chunks) for (let i = start; i < start + count; i++) for (const channel of [0, 1]) { const at = pictureOf(m[index[i] * 4 + channel], channel); if (at) worn[at[0]].add(at[1]); }
    wearing.set(cls, m);
  }
  const once = oncePerPicture(list.pictures, pictures, worn), blocks = [];
  let at = 0;
  const put = (bytes) => { const start = at, pad = (4 - bytes.length % 4) % 4; blocks.push(bytes, new Uint8Array(pad)); at += bytes.length + pad; return [start, bytes.length]; };
  for (const [cls, entry] of Object.entries(result.classes)) {
    for (const [key, stream] of Object.entries(entry.streams)) {
      let bytes = shapes.subarray(stream[2], stream[2] + stream[3]);
      if (key === 'm') {
        const m = wearing.get(cls);
        for (let i = 0; i < m.length; i++) {
          const channel = i % 4; if (channel > 1) continue;
          const old = pictureOf(m[i], channel), layer = old && once[old[0]].to.get(old[1]);
          m[i] = layer === undefined || layer === null ? 0 : layer + (old[0] === 'b' ? B : 1); // (undefined: a corner that no piece uses)
        }
        bytes = MeshoptEncoder.encodeVertexBuffer(m, entry.corners, 4);
      }
      stream.splice(2, 2, ...put(bytes));
    }
    entry.index.splice(1, 2, ...put(shapes.subarray(entry.index[1], entry.index[1] + entry.index[2])));
  }
  const kept = []; let end = 0;
  for (const stack of ['a', 'b', 'n']) result.pictures[stack].layers = once[stack].layers.map((layer) => { const [from, length] = list.pictures[stack].layers[layer]; kept.push(pictures.subarray(from, from + length)); end += length; return [end - length, length]; });
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(`${out}/street-shapes.bin`, Buffer.concat(blocks)); fs.writeFileSync(`${out}/street-pictures.bin`, Buffer.concat(kept)); fs.writeFileSync(`${out}/street-list.json`, JSON.stringify(result));
  const chip = (stacks) => Object.values(stacks).reduce((sum, { px, layers }) => sum + px * px * 4 * 4 / 3 * layers.length, 0) / 1e6;
  return { layers: Object.fromEntries(['a', 'b', 'n'].map((s) => [s, [list.pictures[s].layers.length, once[s].layers.length]])), file: [pictures.length / 1e6, end / 1e6], chip: [chip(list.pictures), chip(result.pictures)] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, out] = process.argv.slice(2);
  if (!dir || !out || path.resolve(dir) === path.resolve(out)) throw new Error('usage: phone-street-pictures.mjs STREET_DIR OUT_DIR (another folder)');
  const { layers, file, chip } = await packPictures(dir, out);
  console.log(`pictures ${Object.values(layers).map(([a, b]) => `${a} -> ${b}`).join(', ')}; file ${file.map((v) => v.toFixed(1)).join(' -> ')} MB, graphics memory ${chip.map((v) => v.toFixed(0)).join(' -> ')} MB`);
}
