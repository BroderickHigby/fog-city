// A lossless step for meshopt-packed GLB files whose float positions and texture coordinates already sit on a
// power-of-two grid (scripts/assets/ferry-preview.mjs rounds them to 1/1024 m and 1/2048), stored without a
// filter. meshopt's exponential filter, with the fewest bits that give every value back, stores the same floats
// smaller: each such view is kept only if its decoded bytes are exactly those of the source and its gzip is
// smaller. Nothing else in the file changes: the JSON's views get the filter and their new place in the binary
// chunk, the pictures and every other view keep their bytes. One step on request is not exact: `normalBits`
// stores normals as octahedral vectors (the player's sports car, assets/cab/foschia/pack.mjs).
import { gzipSync } from 'node:zlib';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const FLOAT = 5126, SHORT = 5122;

function parse(glb) {
  const end = 20 + glb.readUInt32LE(12);
  if (glb.toString('ascii', 0, 4) !== 'glTF' || glb.readUInt32LE(4) !== 2 ||
      glb.readUInt32LE(8) !== glb.length || glb.toString('ascii', 16, 20) !== 'JSON' ||
      glb.toString('ascii', end + 4, end + 8) !== 'BIN\0' || glb.readUInt32LE(end) !== glb.length - end - 8)
    throw Error('Expected a GLB 2 with one binary chunk');
  return { doc: JSON.parse(glb.toString('utf8', 20, end)), bin: glb.subarray(end + 8) };
}

function chunk(type, bytes) {
  const out = Buffer.alloc(8 + Math.ceil(bytes.length / 4) * 4, type === 'JSON' ? 32 : 0);
  out.writeUInt32LE(out.length - 8);
  out.write(type, 4);
  Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).copy(out, 8);
  return out;
}

/** Normals stored as normalized int16 (x, y, z, 0), encoded as octahedral vectors of `bits` bits. */
function octahedral(decoded, count, bits) {
  const stored = new Int16Array(decoded.buffer), unit = new Float32Array(count * 4);
  for (let i = 0; i < count * 4; i += 4) {
    const length = Math.hypot(stored[i], stored[i + 1], stored[i + 2]) || 1;
    for (let k = 0; k < 3; k++) unit[i + k] = stored[i + k] / length;
  }
  return MeshoptEncoder.encodeGltfBuffer(MeshoptEncoder.encodeFilterOct(unit, count, 8, bits), count, 8, 'ATTRIBUTES');
}

/**
 * The GLB with exact exponential filters where they make it smaller (the same bytes if none does).
 * `normalBits`: also store unfiltered int16 normals as octahedral vectors of so many bits (12: at most 0.06 degrees off).
 */
export async function exactFilters(glb, { semantics = /^(POSITION|TEXCOORD_\d+)$/, normalBits = 0 } = {}) {
  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  const { doc, bin } = parse(glb);
  if (!doc.extensionsUsed?.includes('EXT_meshopt_compression')) return glb;
  // Which accessors read each view; a view qualifies when all of them are floats of the listed kinds (or such normals).
  const names = new Map();
  for (const mesh of doc.meshes ?? []) for (const primitive of mesh.primitives)
    for (const [name, index] of Object.entries(primitive.attributes)) names.set(index, name);
  const readers = new Map();
  (doc.accessors ?? []).forEach((accessor, index) => {
    if (accessor.bufferView === undefined) return;
    if (!readers.has(accessor.bufferView)) readers.set(accessor.bufferView, []);
    readers.get(accessor.bufferView).push({ name: names.get(index) ?? 'other', accessor });
  });
  const replaced = new Map();
  doc.bufferViews.forEach((view, i) => {
    const c = view.extensions?.EXT_meshopt_compression;
    const list = readers.get(i);
    if (!c || c.mode !== 'ATTRIBUTES' || (c.filter ?? 'NONE') !== 'NONE' || c.byteStride % 4 || !list?.length) return;
    const normals = normalBits > 0 && c.byteStride === 8 && list.every(({ name, accessor }) =>
      name === 'NORMAL' && accessor.componentType === SHORT && accessor.normalized && !accessor.byteOffset && !accessor.sparse);
    if (!normals && !list.every(({ name, accessor }) => semantics.test(name) && accessor.componentType === FLOAT && !accessor.sparse)) return;
    const stored = bin.subarray(c.byteOffset, c.byteOffset + c.byteLength);
    const decoded = new Uint8Array(c.count * c.byteStride);
    MeshoptDecoder.decodeGltfBuffer(decoded, c.count, c.byteStride, stored, 'ATTRIBUTES', 'NONE');
    if (normals) {
      replaced.set(i, { filter: 'OCTAHEDRAL', bytes: octahedral(decoded, c.count, normalBits) });
      return;
    }
    const values = new Float32Array(decoded.buffer);
    for (let bits = 1; bits <= 24; bits++) {
      const bytes = MeshoptEncoder.encodeGltfBuffer(MeshoptEncoder.encodeFilterExp(values, c.count, c.byteStride, bits, 'SharedComponent'),
        c.count, c.byteStride, 'ATTRIBUTES');
      const back = new Uint8Array(c.count * c.byteStride);
      MeshoptDecoder.decodeGltfBuffer(back, c.count, c.byteStride, bytes, 'ATTRIBUTES', 'EXPONENTIAL');
      if (!back.every((b, k) => b === decoded[k])) continue;
      if (gzipSync(bytes, { level: 9 }).length < gzipSync(stored, { level: 9 }).length) replaced.set(i, { filter: 'EXPONENTIAL', bytes });
      break;
    }
  });
  if (!replaced.size) return glb;
  // Lay buffer 0 out again in the same order: plain views and the meshopt records stored there.
  const pieces = [];
  doc.bufferViews.forEach((view, i) => {
    const c = view.extensions?.EXT_meshopt_compression;
    const place = c?.buffer === 0 ? c : !c && view.buffer === 0 ? view : null;
    if (!place) return;
    const at = place.byteOffset ?? 0, end = at + place.byteLength;
    pieces.push({ at, end, place, bytes: replaced.get(i)?.bytes ?? bin.subarray(at, end) });
  });
  pieces.sort((a, b) => a.at - b.at);
  for (let k = 1; k < pieces.length; k++)
    if (pieces[k].at < pieces[k - 1].end) throw Error('Views that share bytes: not written for this file');
  if (pieces.at(-1)?.end > bin.length) throw Error('A view runs past the binary chunk');
  const parts = [];
  let offset = 0;
  for (const piece of pieces) {
    piece.place.byteOffset = offset;
    piece.place.byteLength = piece.bytes.length;
    const pad = (4 - piece.bytes.length % 4) % 4;
    parts.push(Buffer.from(piece.bytes), Buffer.alloc(pad));
    offset += piece.bytes.length + pad;
  }
  replaced.forEach(({ filter }, i) => { doc.bufferViews[i].extensions.EXT_meshopt_compression.filter = filter; });
  const payload = Buffer.concat(parts);
  doc.buffers[0].byteLength = payload.length;
  const header = Buffer.alloc(12);
  header.write('glTF');
  header.writeUInt32LE(2, 4);
  const out = Buffer.concat([header, chunk('JSON', Buffer.from(JSON.stringify(doc))), chunk('BIN\0', payload)]);
  out.writeUInt32LE(out.length, 8);
  return out;
}
