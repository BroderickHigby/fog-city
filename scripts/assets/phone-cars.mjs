// Smaller copies of the small race's car files, for the website (waterfront/phone-race/build.mjs --web): the same cars in
// about a third of the bytes. A visitor waits for every byte of them; the app reads the originals from its own disk.
//
//   corners    those that are the same are stored once (the player's car has every second one twice);
//   places     on one grid of a quarter of a millimeter for the whole car, so no crack opens between two parts;
//   normals    octahedral vectors of 10 bits (at most 0.12 degrees off), picture places 12 bits (an eighth of a pixel);
//   order      triangles and corners in the order in which a graphics chip reads them best; then meshopt;
//   pictures   the rivals' are 512 px, the size that cars.js (shrinkPictures) gives them on the page anyway;
//   parked     only what looks/parked.js reads: no map of roughness, no tangents, no colors at the corners.
//
// Names, parts, materials and the places of the parts stay as they are.
//   node scripts/assets/phone-cars.mjs            makes every copy again (the pictures need python3 with Pillow)
//   node scripts/assets/phone-cars.mjs --check    exit 1 if a copy is missing or its original has changed
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const TOP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const COPIES = path.join(TOP, 'waterfront/phone-race/car/web');
const FLEET = 'public/models/waterfront-fleet', RIVALS = ['riptide-spider', 'longshore-roadster'], PARKED = ['sedan', 'compact-hatch', 'utility-suv'];
/** The original of each copy (they have the same file name), and what is special about it. */
export const CARS = Object.freeze({
  ...Object.fromEntries(['foschia-spider', 'foschia-driver'].map((name) => [`waterfront/phone-race/car/${name}.glb`, {}])),
  ...Object.fromEntries(RIVALS.flatMap((name) => ['.lod0', '', '.lod2'].map((level) => [`${FLEET}/${name}${level}.glb`, { px: 512 }]))),
  ...Object.fromEntries(PARKED.map((name) => [`${FLEET}/${name}.lod2.glb`, { px: 512, colorOnly: true }])),
});
export const GRID_M = 2 ** -12, NORMAL_BITS = 10, UV_BITS = 12, QUALITY = 90;

const FLOAT = 5126, SHORT = 5122, UNSIGNED_SHORT = 5123, UNSIGNED_INT = 5125;
const READ = { 5120: ['getInt8', 1, 127], 5121: ['getUint8', 1, 255], 5122: ['getInt16', 2, 32767], 5123: ['getUint16', 2, 65535], 5125: ['getUint32', 4, 1], 5126: ['getFloat32', 4, 1] }, ITEMS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** The JSON part of a GLB, and how to read its numbers and pictures: { doc, values(accessor), picture(image) }. */
export function openGlb(glb) {
  const end = 20 + glb.readUInt32LE(12);
  if (glb.toString('ascii', 0, 4) !== 'glTF' || glb.readUInt32LE(8) !== glb.length) throw new Error('not a GLB file');
  const doc = JSON.parse(glb.toString('utf8', 20, end)), bin = glb.subarray(end + 8), views = new Map();
  function view(i) {
    if (!views.has(i)) {
      const { byteOffset = 0, byteLength, extensions } = doc.bufferViews[i], packed = extensions?.EXT_meshopt_compression;
      if (packed) {
        const out = new Uint8Array(packed.count * packed.byteStride), from = packed.byteOffset ?? 0;
        MeshoptDecoder.decodeGltfBuffer(out, packed.count, packed.byteStride, bin.subarray(from, from + packed.byteLength), packed.mode, packed.filter ?? 'NONE');
        views.set(i, out);
      } else views.set(i, bin.subarray(byteOffset, byteOffset + byteLength));
    }
    return views.get(i);
  }
  return {
    doc,
    picture: ({ bufferView }) => Buffer.from(view(bufferView)),
    /** The values of an accessor as plain numbers: { values, items, count }. */
    values(index) {
      const it = doc.accessors[index], [get, size, most] = READ[it.componentType], items = ITEMS[it.type], { byteStride, extensions } = doc.bufferViews[it.bufferView];
      if (it.sparse) throw new Error('sparse values are not known here');
      const stride = extensions?.EXT_meshopt_compression?.byteStride ?? byteStride ?? items * size, bytes = view(it.bufferView), data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), values = new Float64Array(it.count * items);
      for (let i = 0; i < it.count; i++) for (let k = 0; k < items; k++) { const v = data[get]((it.byteOffset ?? 0) + i * stride + k * size, true); values[i * items + k] = it.normalized ? Math.max(-1, v / most) : v; }
      return { values, items, count: it.count };
    },
  };
}

const wide4 = (values) => { const out = new Float32Array(values.length / 3 * 4); for (let i = 0; i < values.length / 3; i++) for (let k = 0; k < 3; k++) out[i * 4 + k] = values[i * 3 + k]; return out; };
function rounded(values, items, bits) { // (as the exponential filter stores them)
  const count = values.length / items, packed = MeshoptEncoder.encodeFilterExp(Float32Array.from(values), count, items * 4, bits, 'Separate'), out = new Uint8Array(count * items * 4);
  MeshoptDecoder.decodeGltfBuffer(out, count, items * 4, MeshoptEncoder.encodeGltfBuffer(packed, count, items * 4, 'ATTRIBUTES'), 'ATTRIBUTES', 'EXPONENTIAL');
  return new Float32Array(out.buffer);
}

/** Makes WebP pictures smaller: at most `px` wide, quality QUALITY. */
function shrink(picture, px) {
  const code = `
import io, sys
from PIL import Image
im = Image.open(io.BytesIO(sys.stdin.buffer.read())); im.load(); px = int(sys.argv[1])
im = im.convert('RGBA' if im.mode in ('RGBA', 'LA', 'PA') else 'RGB')
if im.width > px: im = im.resize((px, round(im.height * px / im.width)), Image.LANCZOS)
out = io.BytesIO(); im.save(out, 'WEBP', quality=int(sys.argv[2]), method=6, exact=True); sys.stdout.buffer.write(out.getvalue())`;
  return execFileSync('python3', ['-I', '-c', code, String(px), String(QUALITY)], { input: picture, maxBuffer: 2 ** 26 });
}

/** The smaller copy of one car file. px: the most a picture is wide; colorOnly: materials keep only their color picture. */
export async function packCar(glb, { px = Infinity, colorOnly = false } = {}) {
  await MeshoptDecoder.ready; await MeshoptEncoder.ready;
  const { doc, values, picture } = openGlb(glb), accessors = [], views = [], blocks = [], made = new Map();
  let at = 0, plain = 0;
  const put = (bytes) => { const start = at, pad = (4 - bytes.length % 4) % 4; blocks.push(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), Buffer.alloc(pad)); at += bytes.length + pad; return start; };
  const store = (bytes, count, stride, mode, filter, accessor) => {
    const packed = MeshoptEncoder.encodeGltfBuffer(bytes, count, stride, mode), size = count * stride;
    views.push({ buffer: 1, byteOffset: plain, byteLength: size, ...(mode === 'ATTRIBUTES' ? { byteStride: stride } : {}), extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: put(packed), byteLength: packed.length, byteStride: stride, count, mode, ...(filter ? { filter } : {}) } } });
    plain += Math.ceil(size / 4) * 4;
    return accessors.push({ bufferView: views.length - 1, count: mode === 'TRIANGLES' ? count : count, ...accessor }) - 1;
  };

  // Pictures first: those that a material still wears.
  if (colorOnly) for (const m of doc.materials ?? []) { for (const key of ['normalTexture', 'occlusionTexture', 'emissiveTexture']) delete m[key]; delete m.pbrMetallicRoughness?.metallicRoughnessTexture; }
  const worn = new Set(), look = (it, key) => { if (!it || typeof it !== 'object') return; if (/Texture$/.test(key) && it.index !== undefined) worn.add(it.index); for (const k in it) look(it[k], k); };
  look(doc.materials, '');
  const sourceOf = (texture) => texture.extensions?.EXT_texture_webp?.source ?? texture.source, images = [], imageAt = new Map(), textureAt = new Map(), textures = [];
  (doc.textures ?? []).forEach((texture, i) => {
    if (!worn.has(i)) return;
    const source = sourceOf(texture);
    if (!imageAt.has(source)) {
      const { bufferView, ...image } = doc.images[source];
      let bytes = picture({ bufferView });
      if (px < Infinity && widthOf(bytes) > px) bytes = shrink(bytes, px);
      views.push({ buffer: 0, byteOffset: put(bytes), byteLength: bytes.length });
      imageAt.set(source, images.push({ ...image, bufferView: views.length - 1 }) - 1);
    }
    textureAt.set(i, textures.push({ ...texture, extensions: { ...texture.extensions, EXT_texture_webp: { source: imageAt.get(source) } } }) - 1);
  });
  const renumber = (it, key) => { if (!it || typeof it !== 'object') return; if (/Texture$/.test(key) && it.index !== undefined) it.index = textureAt.get(it.index); for (const k in it) renumber(it[k], k); };
  renumber(doc.materials, '');

  // The grid is as fine as a quarter of a millimeter in the car's own space; a part with a size of its own gets a finer one.
  const scale = new Map();
  for (const node of doc.nodes ?? []) if (node.mesh !== undefined) scale.set(node.mesh, Math.max(scale.get(node.mesh) ?? 0, ...(node.scale ?? [1]).map(Math.abs)));
  doc.meshes.forEach((mesh, number) => {
    const grid = GRID_M / 2 ** Math.ceil(Math.log2(Math.max(1, scale.get(number) ?? 1)));
    for (const primitive of mesh.primitives) {
      const { POSITION, NORMAL, TEXCOORD_0, ...other } = primitive.attributes, key = JSON.stringify([POSITION, NORMAL, TEXCOORD_0, primitive.indices, grid]);
      if ((primitive.mode ?? 4) !== 4 || primitive.targets || NORMAL === undefined || Object.keys(other).some((name) => !(colorOnly && /^(TANGENT|COLOR_0)$/.test(name)))) throw new Error(`unknown kind of part: ${mesh.name}`);
      if (!made.has(key)) made.set(key, part(values(POSITION), values(NORMAL), TEXCOORD_0 === undefined ? null : values(TEXCOORD_0), primitive.indices === undefined ? null : values(primitive.indices), grid));
      Object.assign(primitive, structuredClone(made.get(key)));
    }
  });
  function part(position, normal, uv, index, grid) {
    const { count } = position, places = Float32Array.from(position.values, (v) => Math.round(v / grid) * grid), around = MeshoptEncoder.encodeFilterOct(wide4(normal.values), count, 8, NORMAL_BITS), turns = new Int32Array(around.buffer, around.byteOffset, count * 2), spots = uv && rounded(uv.values, 2, UV_BITS);
    const own = new Map(), to = new Uint32Array(count), first = [];
    for (let i = 0; i < count; i++) {
      const name = [places[i * 3], places[i * 3 + 1], places[i * 3 + 2], turns[i * 2], ...(spots ? [spots[i * 2], spots[i * 2 + 1]] : [])].join();
      let id = own.get(name);
      if (id === undefined) { own.set(name, id = first.length); first.push(i); }
      to[i] = id;
    }
    // (a triangle with two corners in one place is nothing: left out)
    const triangles = [];
    for (let i = 0; i < (index?.count ?? count); i += 3) { const [a, b, c] = [0, 1, 2].map((k) => to[index ? index.values[i + k] : i + k]); if (a !== b && b !== c && c !== a) triangles.push(a, b, c); }
    const order = Uint32Array.from(triangles), [remap, corners] = MeshoptEncoder.reorderMesh(order, true, false);
    const put = (from, items) => { const out = new Float32Array(corners * items); first.forEach((i, id) => { if (remap[id] === 0xffffffff) return; for (let k = 0; k < items; k++) out[remap[id] * items + k] = from[i * items + k]; }); return out; };
    const p = put(places, 3), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    p.forEach((v, i) => { min[i % 3] = Math.min(min[i % 3], v); max[i % 3] = Math.max(max[i % 3], v); });
    const bits = Math.min(24, 2 + Math.ceil(Math.log2(Math.max(...max.map(Math.abs), ...min.map(Math.abs), grid) / grid))), stored = MeshoptEncoder.encodeFilterExp(p, corners, 12, bits, 'SharedComponent');
    const back = new Uint8Array(corners * 12); MeshoptDecoder.decodeGltfBuffer(back, corners, 12, MeshoptEncoder.encodeGltfBuffer(stored, corners, 12, 'ATTRIBUTES'), 'ATTRIBUTES', 'EXPONENTIAL');
    if (new Float32Array(back.buffer).some((v, i) => v !== p[i])) throw new Error('a place is not on its point of the grid');
    const wide = corners > 65535, list = wide ? order : Uint16Array.from(order);
    return {
      attributes: {
        POSITION: store(stored, corners, 12, 'ATTRIBUTES', 'EXPONENTIAL', { componentType: FLOAT, type: 'VEC3', min, max }),
        NORMAL: store(MeshoptEncoder.encodeFilterOct(wide4(put(normal.values, 3)), corners, 8, NORMAL_BITS), corners, 8, 'ATTRIBUTES', 'OCTAHEDRAL', { componentType: SHORT, normalized: true, type: 'VEC3' }),
        ...(uv ? { TEXCOORD_0: store(MeshoptEncoder.encodeFilterExp(put(uv.values, 2), corners, 8, UV_BITS, 'Separate'), corners, 8, 'ATTRIBUTES', 'EXPONENTIAL', { componentType: FLOAT, type: 'VEC2' }) } : {}),
      },
      indices: store(new Uint8Array(list.buffer), list.length, wide ? 4 : 2, 'TRIANGLES', null, { componentType: wide ? UNSIGNED_INT : UNSIGNED_SHORT, type: 'SCALAR' }),
    };
  }

  const uses = new Set([...(doc.extensionsUsed ?? []), 'EXT_meshopt_compression', 'KHR_mesh_quantization']);
  if (!textures.length) uses.delete('EXT_texture_webp');
  Object.assign(doc, { accessors, bufferViews: views, buffers: [{ byteLength: at }, { byteLength: plain, extensions: { EXT_meshopt_compression: { fallback: true } } }], extensionsUsed: [...uses],
    extensionsRequired: [...new Set([...(doc.extensionsRequired ?? []), 'EXT_meshopt_compression', 'KHR_mesh_quantization'])].filter((it) => uses.has(it)), ...(textures.length ? { images, textures } : {}) });
  if (!textures.length) { delete doc.images; delete doc.textures; }
  const text = Buffer.from(JSON.stringify(doc)), json = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, 32)]), body = Buffer.concat(blocks), head = Buffer.alloc(20), next = Buffer.alloc(8);
  head.write('glTF'); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + json.length + body.length, 8); head.writeUInt32LE(json.length, 12); head.write('JSON', 16);
  next.writeUInt32LE(body.length); next.write('BIN\0', 4);
  return Buffer.concat([head, json, next, body]);
}

/** How wide a WebP picture is. */
export function widthOf(webp) {
  const kind = webp.toString('ascii', 12, 16);
  if (kind === 'VP8X') return 1 + webp.readUIntLE(24, 3);
  if (kind === 'VP8 ') return webp.readUInt16LE(26) & 0x3fff;
  if (kind === 'VP8L') return 1 + (webp.readUInt32LE(21) & 0x3fff);
  throw new Error('not a WebP picture');
}

/** The copies whose original is as it was: { [original]: absolute path }. Throws if one is missing or old. */
export function readyCars(top = TOP) {
  const made = JSON.parse(fs.readFileSync(path.join(COPIES, 'manifest.json'), 'utf8'));
  return Object.fromEntries(Object.keys(CARS).map((from) => {
    const copy = path.join(COPIES, path.basename(from));
    if (made[from] !== sha256(fs.readFileSync(path.join(top, from))) || !fs.existsSync(copy)) throw new Error(`${from} has changed: run node scripts/assets/phone-cars.mjs`);
    return [from, copy];
  }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) { try { readyCars(); console.log('the copies are up to date'); } catch (error) { console.error(error.message); process.exitCode = 1; } } else {
    const made = {};
    fs.mkdirSync(COPIES, { recursive: true });
    for (const [from, how] of Object.entries(CARS)) {
      const glb = fs.readFileSync(path.join(TOP, from)), copy = await packCar(glb, how);
      fs.writeFileSync(path.join(COPIES, path.basename(from)), copy); made[from] = sha256(glb);
      console.log(`${path.basename(from).padEnd(28)} ${(glb.length / 1e3).toFixed(0).padStart(5)} kB, now ${(copy.length / 1e3).toFixed(0).padStart(4)}`);
    }
    fs.writeFileSync(path.join(COPIES, 'manifest.json'), JSON.stringify(made, null, 1) + '\n');
  }
}
