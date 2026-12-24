// Node build step for the MIT crossover in assets/cab: the race taxi of the opening start
// (assets/cab-grid-*.glb). Keep its paint, lettering, cabin colour, parts and shapes. Only the
// six detail maps start at 512 px, and the geometry is stored smaller (packGeometry, GEOMETRY).
// After changing the source, run node waterfront/load-time/cab-pack.mjs --regenerate
// with libwebp installed. Neither the release build nor the game needs libwebp.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

/**
 * How the opening cab stores its geometry (2.1 MB of the 2.7 MB gzip it took on 2026-12-23; about 1.3 MB less
 * now). The source keeps float32 vertices behind a filterless meshopt layer. Here:
 *   - each part's triangles are in vertex cache order and its vertices in the order the triangles use them;
 *   - positions sit on one grid of `positionStep` metres for the whole model (so a point that two parts share
 *     stays one point: no cracks), stored as float32 with meshopt's exponential filter, `positionBits` bits
 *     being enough to hold every grid point of a part up to 4 m from its node exactly: at most 0.061 mm off;
 *   - normals are octahedral vectors of `normalBits` bits (normalized int16, KHR_mesh_quantization): at most
 *     0.06 degrees off;
 *   - texture coordinates keep `uvBits` bits (exponential filter, float32): at most 6.1e-5 off, an eighth of a
 *     pixel of a 2048 px map.
 * Nodes, their transforms and extras, meshes, materials and pictures stay as they are. The game reads positions
 * as before (floats in the model's own units, e.g. the two-tone belt in progress/apply-loadout.js).
 */
export const GEOMETRY = Object.freeze({ positionStep: 2 ** -13, positionBits: 16, normalBits: 12, uvBits: 14 });

const cab = fileURLToPath(new URL('../assets/cab/', import.meta.url));
const detail = ['ext_orm', 'cab_orm', 'cab_normal', 'whl_color', 'whl_orm', 'whl_normal'];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const mipFile = (name, bytes) => join(cab, 'mips', name + '-' + hash(bytes).slice(0, 16) + '.webp');

async function sourceCab() {
  const glb = await readFile(join(cab, 'cab-cross-open-web.glb'));
  const end = 20 + glb.readUInt32LE(12);
  if (glb.toString('ascii', 0, 4) !== 'glTF' || glb.readUInt32LE(4) !== 2 ||
      glb.readUInt32LE(8) !== glb.length || glb.toString('ascii', 16, 20) !== 'JSON' ||
      glb.toString('ascii', end + 4, end + 8) !== 'BIN\0' || glb.readUInt32LE(end) !== glb.length - end - 8)
    throw Error('Expected a GLB 2 cab with one binary chunk');
  const doc = JSON.parse(glb.toString('utf8', 20, end)), bin = glb.subarray(end + 8);
  // glTF-Transform packs the eight pictures first, then the meshopt payload.
  const names = new Set(['ext_color', 'cab_color', ...detail]);
  const images = doc.images.map(({ name, bufferView, mimeType }, i) => {
    const view = doc.bufferViews[bufferView];
    if (!names.delete(name) || mimeType !== 'image/webp' || bufferView !== i || view.buffer !== 0 ||
        view.byteOffset + view.byteLength > bin.length) throw Error('Unexpected cab image ' + name);
    return { name, view, bytes: bin.subarray(view.byteOffset, view.byteOffset + view.byteLength) };
  });
  if (names.size || doc.buffers[0].byteLength !== bin.length) throw Error('Incomplete cab');
  return { doc, bin, images };
}

function chunk(type, bytes) {
  const out = Buffer.alloc(8 + Math.ceil(bytes.length / 4) * 4, type === 'JSON' ? 32 : 0);
  out.writeUInt32LE(out.length - 8);
  out.write(type, 4);
  bytes.copy(out, 8);
  return out;
}

/**
 * Re-encode the cab's geometry as GEOMETRY says. Changes `doc` in place (accessor counts, bounds and normal type,
 * the decoded buffer's layout, the meshopt records' filters, strides and sizes) and returns the encoded bytes of
 * each geometry bufferView, by view index, to be laid out after the pictures. Throws on any layout this step was
 * not written for, so a changed source fails the build instead of shipping a broken cab.
 */
export async function packGeometry(doc, bin, { positionStep, positionBits, normalBits, uvBits } = GEOMETRY) {
  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  const views = doc.bufferViews, accessors = doc.accessors;
  const record = index => {
    const compressed = views[index]?.extensions?.EXT_meshopt_compression;
    if (views[index]?.buffer !== 1 || compressed?.buffer !== 0 || compressed.byteOffset + compressed.byteLength > bin.length)
      throw Error('Unexpected cab geometry layout');
    return compressed;
  };
  const decode = index => {
    const { byteOffset, byteLength, byteStride, count, mode, filter = 'NONE' } = record(index);
    const out = new Uint8Array(count * byteStride);
    MeshoptDecoder.decodeGltfBuffer(out, count, byteStride, bin.subarray(byteOffset, byteOffset + byteLength), mode, filter);
    return out;
  };
  const FLOAT = 5126, SHORT = 5122, UNSIGNED_SHORT = 5123;
  const floats = (index, type, stride) => {
    const accessor = accessors[index], compressed = record(accessor.bufferView);
    if (accessor.componentType !== FLOAT || accessor.type !== type || accessor.byteOffset || accessor.normalized || accessor.sparse ||
        compressed.byteStride !== stride || compressed.mode !== 'ATTRIBUTES' || (compressed.filter ?? 'NONE') !== 'NONE' ||
        accessor.count !== compressed.count || accessors.some((other, i) => i !== index && other.bufferView === accessor.bufferView))
      throw Error('Unexpected cab vertex data in accessor ' + index);
    return new Float32Array(decode(accessor.bufferView).buffer);
  };
  const primitives = doc.meshes.flatMap(mesh => mesh.primitives);
  const indexView = accessors[primitives[0].indices].bufferView, triangles = record(indexView);
  if (triangles.mode !== 'TRIANGLES' || triangles.byteStride !== 2) throw Error('Unexpected cab index layout');
  const allIndices = new Uint16Array(decode(indexView).buffer);
  const encoded = new Map(), indexParts = [];
  let indexBytes = 0;
  const seen = new Set();
  for (const primitive of primitives) {
    const { POSITION, NORMAL, TEXCOORD_0, ...other } = primitive.attributes;
    const ia = accessors[primitive.indices];
    if ((primitive.mode ?? 4) !== 4 || Object.keys(other).length || primitive.targets || TEXCOORD_0 === undefined ||
        ia.bufferView !== indexView || ia.componentType !== UNSIGNED_SHORT || ia.count % 3 || ia.sparse ||
        [POSITION, NORMAL, TEXCOORD_0].some(a => seen.has(a))) throw Error('Unexpected cab primitive');
    [POSITION, NORMAL, TEXCOORD_0].forEach(a => seen.add(a));
    const count = accessors[POSITION].count;
    let position = floats(POSITION, 'VEC3', 12), normal = floats(NORMAL, 'VEC3', 12), uv = floats(TEXCOORD_0, 'VEC2', 8);
    if (accessors[NORMAL].count !== count || accessors[TEXCOORD_0].count !== count) throw Error('Unexpected cab vertex counts');
    const indices = Uint32Array.from(allIndices.subarray(ia.byteOffset / 2, ia.byteOffset / 2 + ia.count));
    // Triangles in vertex cache order, vertices in the order the triangles use them (unused ones dropped).
    const [remap, unique] = MeshoptEncoder.reorderMesh(indices, true, false);
    const reorder = (values, size) => {
      const out = new Float32Array(unique * size);
      for (let i = 0; i < count; i++) {
        if (remap[i] === 0xffffffff) continue;
        for (let k = 0; k < size; k++) out[remap[i] * size + k] = values[i * size + k];
      }
      return out;
    };
    position = reorder(position, 3); normal = reorder(normal, 3); uv = reorder(uv, 2);
    for (let i = 0; i < position.length; i++) position[i] = Math.round(position[i] / positionStep) * positionStep;
    const pack = (accessor, values, stride, filter) => {
      const bytes = MeshoptEncoder.encodeGltfBuffer(values, unique, stride, 'ATTRIBUTES');
      encoded.set(accessors[accessor].bufferView, { bytes, stride, count: unique, filter });
      return bytes;
    };
    // Positions: check that every point came back exactly on its grid point, and take the bounds from them.
    const positionBytes = pack(POSITION, MeshoptEncoder.encodeFilterExp(position, unique, 12, positionBits, 'SharedComponent'), 12, 'EXPONENTIAL');
    const back = new Uint8Array(unique * 12);
    MeshoptDecoder.decodeGltfBuffer(back, unique, 12, positionBytes, 'ATTRIBUTES', 'EXPONENTIAL');
    const decoded = new Float32Array(back.buffer), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    decoded.forEach((value, i) => {
      if (value !== position[i]) throw Error('Cab position ' + i + ' is not on its grid point: raise GEOMETRY.positionBits');
      min[i % 3] = Math.min(min[i % 3], value);
      max[i % 3] = Math.max(max[i % 3], value);
    });
    Object.assign(accessors[POSITION], { count: unique, min, max });
    const normal4 = new Float32Array(unique * 4);
    for (let i = 0; i < unique; i++) normal4.set(normal.subarray(i * 3, i * 3 + 3), i * 4);
    pack(NORMAL, MeshoptEncoder.encodeFilterOct(normal4, unique, 8, normalBits), 8, 'OCTAHEDRAL');
    Object.assign(accessors[NORMAL], { count: unique, componentType: SHORT, normalized: true });
    delete accessors[NORMAL].min;
    delete accessors[NORMAL].max;
    pack(TEXCOORD_0, MeshoptEncoder.encodeFilterExp(uv, unique, 8, uvBits, 'Separate'), 8, 'EXPONENTIAL');
    accessors[TEXCOORD_0].count = unique;
    ia.byteOffset = indexBytes;
    indexParts.push(Uint16Array.from(indices));
    indexBytes += indices.length * 2;
  }
  const allNew = new Uint16Array(indexBytes / 2);
  let at = 0;
  for (const part of indexParts) { allNew.set(part, at); at += part.length; }
  encoded.set(indexView, { bytes: MeshoptEncoder.encodeGltfBuffer(new Uint8Array(allNew.buffer), allNew.length, 2, 'TRIANGLES'), stride: 2, count: allNew.length });
  // The decoded buffer (1) gets the new sizes; each view keeps its place in the list.
  let decodedBytes = 0;
  views.forEach((view, i) => {
    if (view.buffer !== 1) return;
    const next = encoded.get(i);
    if (!next) throw Error('Cab geometry view ' + i + ' is not used by the cab');
    view.byteOffset = decodedBytes;
    view.byteLength = next.count * next.stride;
    if (view.byteStride) view.byteStride = next.stride;
    decodedBytes += Math.ceil(view.byteLength / 4) * 4;
  });
  doc.buffers[1].byteLength = decodedBytes;
  for (const list of ['extensionsUsed', 'extensionsRequired'])
    if (!doc[list].includes('KHR_mesh_quantization')) doc[list].push('KHR_mesh_quantization');
  return encoded;
}

export async function writeOpeningCab(assetsDir) {
  const { doc, bin, images } = await sourceCab();
  const geometry = await packGeometry(doc, bin);
  const parts = [], maps = {};
  let offset = 0;
  await mkdir(assetsDir, { recursive: true });
  for (const { name, view, bytes } of images) {
    let image = bytes;
    if (detail.includes(name)) {
      // The path includes the source image hash so stale mips fail the build.
      image = await readFile(mipFile(name, bytes));
      maps[name] = 'taxi-' + name + '-' + hash(bytes).slice(0, 8) + '.webp';
      await writeFile(join(assetsDir, maps[name]), bytes);
    }
    const pad = (4 - image.length % 4) % 4;
    view.byteOffset = offset;
    view.byteLength = image.length;
    parts.push(image, Buffer.alloc(pad));
    offset += image.length + pad;
  }
  // The geometry follows the pictures, view by view in the order of the list.
  doc.bufferViews.forEach((view, i) => {
    const next = geometry.get(i);
    if (!next) return;
    const compressed = view.extensions.EXT_meshopt_compression;
    compressed.byteOffset = offset;
    compressed.byteLength = next.bytes.length;
    compressed.byteStride = next.stride;
    compressed.count = next.count;
    if (next.filter) compressed.filter = next.filter;
    const pad = (4 - next.bytes.length % 4) % 4;
    parts.push(Buffer.from(next.bytes), Buffer.alloc(pad));
    offset += next.bytes.length + pad;
  });
  const payload = Buffer.concat(parts);
  doc.buffers[0].byteLength = payload.length;
  const header = Buffer.alloc(12);
  header.write('glTF');
  header.writeUInt32LE(2, 4);
  const grid = Buffer.concat([header, chunk('JSON', Buffer.from(JSON.stringify(doc))), chunk('BIN\0', payload)]);
  grid.writeUInt32LE(grid.length, 8);
  const model = 'cab-grid-' + hash(grid).slice(0, 8) + '.glb';
  await writeFile(join(assetsDir, model), grid);
  return { model, maps };
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--regenerate') {
  const { execFileSync } = await import('node:child_process');
  const { images } = await sourceCab();
  await mkdir(join(cab, 'mips'), { recursive: true });
  for (const { name, bytes } of images) {
    if (!detail.includes(name)) continue;
    const input = execFileSync('dwebp', ['-quiet', '-resize', '512', '512', '-pam', '-o', '-', '--', '-'],
      { input: bytes, maxBuffer: 2 ** 21 });
    const mip = execFileSync('cwebp', ['-quiet', '-q', '88', '-m', '6', '-exact', '-o', '-', '--', '-'], { input });
    await writeFile(mipFile(name, bytes), mip);
  }
}
