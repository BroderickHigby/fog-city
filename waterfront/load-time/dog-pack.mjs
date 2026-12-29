// Node build step for the promenade's walking dog (assets/walking-dog.glb: one body and a leash, 36 parts by
// material, eight walk frames as morph targets). Keep its nodes and their extras, parts, materials and frames;
// store the geometry smaller (packWalkingDog, DOG). The game reads the same floats as before.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

/**
 * How the dog stores its geometry (0.67 MB gzip on 2026-12-24, 0.55 MB of it the eight frames, as plain floats):
 *   - each part's triangles are in vertex cache order and its vertices in the order the triangles use them;
 *   - every point of every frame sits on one grid of `positionStep` metres (so a point that two parts share stays
 *     one point in every frame: no cracks): at most 0.12 mm off. A frame stores, per point, the step from the
 *     point's grid place to the grid place of the moved point. Positions and frames are float32 behind meshopt's
 *     exponential filter, with the fewest bits that give every grid point back exactly;
 *   - normals are octahedral vectors of `normalBits` bits (normalized int16, KHR_mesh_quantization): at most
 *     0.06 degrees off;
 *   - all parts share one view per kind (positions, normals, each frame, triangles), so the file holds 11 views
 *     where it held 396.
 */
export const DOG = Object.freeze({ positionStep: 2 ** -12, normalBits: 12 });

const source = fileURLToPath(new URL('../assets/walking-dog.glb', import.meta.url));
const FLOAT = 5126, SHORT = 5122, UNSIGNED_SHORT = 5123;

/** The JSON and binary chunks of a GLB 2 with one buffer. */
export function readGlb(glb) {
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

/** Float32 values on the grid, behind the exponential filter with the fewest bits that give them all back. */
function exact(values, count) {
  for (let bits = 1; bits <= 24; bits++) {
    const filtered = MeshoptEncoder.encodeFilterExp(values, count, 12, bits, 'SharedComponent');
    const bytes = MeshoptEncoder.encodeGltfBuffer(filtered, count, 12, 'ATTRIBUTES');
    const back = new Uint8Array(count * 12);
    MeshoptDecoder.decodeGltfBuffer(back, count, 12, bytes, 'ATTRIBUTES', 'EXPONENTIAL');
    const decoded = new Float32Array(back.buffer);
    if (decoded.every((value, i) => value === values[i])) return bytes;
  }
  throw Error('Walking dog geometry is off its grid');
}

/** Re-encode a plain walking dog GLB as DOG says. Throws on any layout this step was not written for. */
export async function packWalkingDog(glb, { positionStep, normalBits } = DOG) {
  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;
  const { doc, bin } = readGlb(glb);
  if (doc.extensionsUsed?.length || doc.images?.length || doc.buffers.length !== 1 || doc.buffers[0].uri !== undefined ||
      doc.buffers[0].byteLength !== bin.length) throw Error('Expected a plain walking dog GLB');
  const { accessors, bufferViews } = doc;
  const used = new Set();
  // Each accessor of the dog has its own view; read it once, as a copy.
  const read = (index, componentType, type, size) => {
    const accessor = accessors[index], view = bufferViews[accessor?.bufferView];
    if (!view || accessor.componentType !== componentType || accessor.type !== type || accessor.normalized ||
        accessor.sparse || accessor.byteOffset || view.buffer !== 0 || (view.byteStride ?? size) !== size ||
        view.byteLength !== accessor.count * size || used.has(accessor.bufferView))
      throw Error('Unexpected walking dog data in accessor ' + index);
    used.add(accessor.bufferView);
    const start = bin.byteOffset + (view.byteOffset ?? 0);
    return bin.buffer.slice(start, start + view.byteLength);
  };
  const primitives = doc.meshes.flatMap(mesh => mesh.primitives);
  const frames = primitives[0]?.targets?.length ?? 0;
  if (!frames) throw Error('Expected walk frames on the walking dog');
  const parts = [];
  for (const primitive of primitives) {
    const { POSITION, NORMAL, ...other } = primitive.attributes;
    if ((primitive.mode ?? 4) !== 4 || Object.keys(other).length || NORMAL === undefined || primitive.indices === undefined ||
        primitive.targets?.length !== frames || primitive.targets.some(t => Object.keys(t).join() !== 'POSITION'))
      throw Error('Unexpected walking dog part');
    const count = accessors[POSITION].count;
    if (accessors[NORMAL].count !== count || primitive.targets.some(t => accessors[t.POSITION].count !== count) ||
        accessors[primitive.indices].count % 3) throw Error('Unexpected walking dog vertex counts');
    const position = new Float32Array(read(POSITION, FLOAT, 'VEC3', 12));
    const normal = new Float32Array(read(NORMAL, FLOAT, 'VEC3', 12));
    const moves = primitive.targets.map(t => new Float32Array(read(t.POSITION, FLOAT, 'VEC3', 12)));
    const indices = Uint32Array.from(new Uint16Array(read(primitive.indices, UNSIGNED_SHORT, 'SCALAR', 2)));
    if (indices.some(i => i >= count)) throw Error('Walking dog index out of range');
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
    const at = reorder(position, 3), grid = value => Math.round(value / positionStep) * positionStep;
    // A frame: the step from the point's grid place to the grid place of the moved point.
    const steps = moves.map(move => reorder(move, 3).map((d, i) => grid(at[i] + d) - grid(at[i])));
    parts.push({ primitive, count: unique, position: at.map(grid), normal: reorder(normal, 3), steps, indices: Uint16Array.from(indices) });
  }
  if (used.size !== bufferViews.length) throw Error('Walking dog view not used by its parts');

  // One view per kind, the parts one after another; the accessors point into them.
  const total = parts.reduce((sum, p) => sum + p.count, 0), triangles = parts.reduce((sum, p) => sum + p.indices.length, 0);
  const position = new Float32Array(total * 3), normal4 = new Float32Array(total * 4), indexData = new Uint16Array(triangles);
  const steps = Array.from({ length: frames }, () => new Float32Array(total * 3));
  const views = [], buffers = [];
  const view = (bytes, count, byteStride, mode, filter, target) => {
    views.push({ bytes, count, byteStride, mode, filter, target });
    return views.length - 1;
  };
  let first = 0, firstIndex = 0;
  const bounds = (values, from, count) => {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let v = from; v < from + count; v++) for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], values[v * 3 + k]);
      max[k] = Math.max(max[k], values[v * 3 + k]);
    }
    return { min, max };
  };
  for (const part of parts) {
    position.set(part.position, first * 3);
    for (let v = 0; v < part.count; v++) normal4.set(part.normal.subarray(v * 3, v * 3 + 3), (first + v) * 4);
    part.steps.forEach((s, k) => steps[k].set(s, first * 3));
    indexData.set(part.indices, firstIndex);
    part.first = first;
    part.firstIndex = firstIndex;
    first += part.count;
    firstIndex += part.indices.length;
  }
  const P = view(exact(position, total), total, 12, 'ATTRIBUTES', 'EXPONENTIAL', 34962);
  const N = view(MeshoptEncoder.encodeGltfBuffer(MeshoptEncoder.encodeFilterOct(normal4, total, 8, normalBits), total, 8, 'ATTRIBUTES'),
    total, 8, 'ATTRIBUTES', 'OCTAHEDRAL', 34962);
  const T = steps.map(s => view(exact(s, total), total, 12, 'ATTRIBUTES', 'EXPONENTIAL', 34962));
  const I = view(MeshoptEncoder.encodeGltfBuffer(new Uint8Array(indexData.buffer), triangles, 2, 'TRIANGLES'), triangles, 2, 'TRIANGLES', null, 34963);

  // Accessors keep their numbers; they now point into the shared views.
  const set = (index, viewIndex, byteOffset, extra) => {
    const accessor = accessors[index];
    delete accessor.min;
    delete accessor.max;
    Object.assign(accessor, { bufferView: viewIndex }, extra);
    if (byteOffset) accessor.byteOffset = byteOffset; else delete accessor.byteOffset;
  };
  for (const part of parts) {
    const { POSITION, NORMAL } = part.primitive.attributes;
    set(POSITION, P, part.first * 12, { count: part.count, ...bounds(position, part.first, part.count) });
    set(NORMAL, N, part.first * 8, { count: part.count, componentType: SHORT, normalized: true });
    part.primitive.targets.forEach((t, k) => set(t.POSITION, T[k], part.first * 12, { count: part.count, ...bounds(steps[k], part.first, part.count) }));
    set(part.primitive.indices, I, part.firstIndex * 2, {});
  }
  // Buffer 0 holds the encoded views, buffer 1 (no data) the decoded ones.
  let encodedAt = 0, decodedAt = 0;
  const parts0 = [];
  doc.bufferViews = views.map(({ bytes, count, byteStride, mode, filter, target }) => {
    const byteLength = count * byteStride;
    const out = {
      buffer: 1, byteOffset: decodedAt, byteLength, ...(mode === 'ATTRIBUTES' ? { byteStride } : {}), target,
      extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: encodedAt, byteLength: bytes.length, byteStride, count, mode, ...(filter ? { filter } : {}) } },
    };
    const pad = (4 - bytes.length % 4) % 4;
    parts0.push(Buffer.from(bytes), Buffer.alloc(pad));
    encodedAt += bytes.length + pad;
    decodedAt += Math.ceil(byteLength / 4) * 4;
    return out;
  });
  const payload = Buffer.concat(parts0);
  buffers.push({ byteLength: payload.length }, { byteLength: decodedAt, extensions: { EXT_meshopt_compression: { fallback: true } } });
  doc.buffers = buffers;
  doc.extensionsUsed = ['EXT_meshopt_compression', 'KHR_mesh_quantization'];
  doc.extensionsRequired = ['EXT_meshopt_compression', 'KHR_mesh_quantization'];
  const header = Buffer.alloc(12);
  header.write('glTF');
  header.writeUInt32LE(2, 4);
  const glbOut = Buffer.concat([header, chunk('JSON', Buffer.from(JSON.stringify(doc))), chunk('BIN\0', payload)]);
  glbOut.writeUInt32LE(glbOut.length, 8);
  return glbOut;
}

/** Writes the packed dog as assets/walking-dog-<hash>.glb and returns its file name. */
export async function writeWalkingDog(assetsDir) {
  const packed = await packWalkingDog(await readFile(source));
  const file = 'walking-dog-' + createHash('sha256').update(packed).digest('hex').slice(0, 8) + '.glb';
  await writeFile(join(assetsDir, file), packed);
  return file;
}
