import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { MeshoptDecoder } from 'meshoptimizer';
import { GEOMETRY, writeOpeningCab } from './cab-pack.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 8);

function parse(bytes) {
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const end = 20 + bytes.readUInt32LE(12);
  assert.equal(bytes.toString('ascii', 16, 20), 'JSON');
  assert.equal(bytes.toString('ascii', end + 4, end + 8), 'BIN\0');
  const doc = JSON.parse(bytes.toString('utf8', 20, end)), bin = bytes.subarray(end + 8);
  assert.equal(bytes.readUInt32LE(end), bin.length);
  assert.equal(doc.buffers[0].byteLength, bin.length);
  return { doc, bin, slice({ buffer, byteOffset, byteLength }) {
    assert.equal(buffer, 0);
    assert.equal(byteOffset % 4, 0);
    assert.ok(byteOffset + byteLength <= bin.length);
    return bin.subarray(byteOffset, byteOffset + byteLength);
  } };
}

function dimensions(image) {
  assert.equal(image.toString('ascii', 0, 4), 'RIFF');
  assert.equal(image.readUInt32LE(4) + 8, image.length);
  assert.equal(image.toString('ascii', 8, 12), 'WEBP');
  if (image.toString('ascii', 12, 16) === 'VP8X')
    return [image.readUIntLE(24, 3) + 1, image.readUIntLE(27, 3) + 1];
  assert.equal(image.toString('ascii', 12, 16), 'VP8 ');
  return [image.readUInt16LE(26) & 0x3fff, image.readUInt16LE(28) & 0x3fff];
}

test('grid cab keeps its parts, shapes, full paint and exact upgrade maps with a smaller initial transfer', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'cab-grid-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { model, maps } = await writeOpeningCab(dir);
  const raw = await readFile(new URL('../assets/cab/cab-cross-open-web.glb', import.meta.url));
  const grid = await readFile(join(dir, model));
  assert.equal(model, 'cab-grid-' + hash(grid) + '.glb');
  assert.deepEqual((await readdir(dir)).sort(), [model, ...Object.values(maps)].sort());
  const source = parse(raw), opening = parse(grid);
  const saved = gzipSync(raw).length - gzipSync(grid).length;
  assert.ok(saved > 1_750_000, 'gzip savings ' + saved);
  let upgrade = 0;
  for (const { name, bufferView } of source.doc.images) {
    const original = source.doc.bufferViews[bufferView], next = opening.doc.bufferViews[bufferView];
    const full = source.slice(original), preview = opening.slice(next);
    assert.deepEqual(dimensions(full), [2048, 2048]);
    if (name === 'ext_color' || name === 'cab_color') {
      assert.deepEqual(preview, full);
      assert.equal(maps[name], undefined);
    } else {
      assert.deepEqual(dimensions(preview), [512, 512]);
      assert.equal(maps[name], 'taxi-' + name + '-' + hash(full) + '.webp');
      const sidecar = await readFile(join(dir, maps[name]));
      assert.deepEqual(sidecar, full);
      upgrade += gzipSync(sidecar).length;
    }
    next.byteLength = original.byteLength;
    next.byteOffset = original.byteOffset;
  }
  assert.ok(upgrade - saved < 150_000, 'combined gzip overhead ' + (upgrade - saved));
  assert.ok(gzipSync(grid).length < 1_400_000, 'grid cab gzip ' + gzipSync(grid).length);
  // Everything but the geometry's storage is as in the source: nodes and their extras, meshes, materials, pictures.
  for (const key of Object.keys(source.doc)) {
    if (['accessors', 'bufferViews', 'buffers', 'extensionsUsed', 'extensionsRequired'].includes(key)) continue;
    assert.deepEqual(opening.doc[key], source.doc[key], key);
  }
  for (const list of ['extensionsUsed', 'extensionsRequired'])
    assert.deepEqual(opening.doc[list], [...source.doc[list], 'KHR_mesh_quantization']);
  assert.equal(opening.doc.accessors.length, source.doc.accessors.length);
  await MeshoptDecoder.ready;
  const primitives = source.doc.meshes.flatMap(mesh => mesh.primitives);
  for (const primitive of primitives) {
    const from = part(source, primitive), to = part(opening, primitive);
    assert.equal(to.indices.length, from.indices.length);
    // Positions: every packed point is a grid point, and the source points rounded to that grid give the same
    // triangles, wound the same way. Normals and texture coordinates: each corner within the stated error.
    const step = GEOMETRY.positionStep, grid = (mesh, v, round) => [0, 1, 2].map(k => {
      const q = mesh.position[v * 3 + k] / step;
      if (!round) assert.ok(Number.isInteger(q), 'off the grid');
      return round ? Math.round(q) : q;
    }).join();
    const corners = (mesh, round) => {
      const out = [];
      for (let t = 0; t < mesh.indices.length; t += 3)
        out.push([0, 1, 2].map(c => { const v = mesh.indices[t + c]; return { v, at: grid(mesh, v, round) }; }));
      return out;
    };
    const group = new Map();
    for (const tri of corners(from, true)) {
      const key = tri.map(c => c.at).sort().join('|');
      if (!group.has(key)) group.set(key, []);
      group.get(key).push(tri);
    }
    for (const tri of corners(to, false)) {
      const list = group.get(tri.map(c => c.at).sort().join('|')) ?? [];
      const found = list.findIndex(other => [0, 1, 2].some(r => [0, 1, 2].every(c =>
        tri[(c + r) % 3].at === other[c].at && close(to, tri[(c + r) % 3].v, from, other[c].v))));
      assert.ok(found >= 0, 'a packed triangle of ' + JSON.stringify(primitive.attributes) + ' is not in the source');
      list.splice(found, 1);
    }
    const bounds = opening.doc.accessors[primitive.attributes.POSITION];
    for (let k = 0; k < 3; k++) {
      let lo = Infinity, hi = -Infinity;
      for (let v = 0; v < to.count; v++) { lo = Math.min(lo, to.position[v * 3 + k]); hi = Math.max(hi, to.position[v * 3 + k]); }
      assert.equal(bounds.min[k], lo);
      assert.equal(bounds.max[k], hi);
    }
  }
});

/** One primitive's decoded geometry: positions, unit normals and texture coordinates as floats, and its triangles. */
function part({ doc, bin }, primitive) {
  const data = index => {
    const accessor = doc.accessors[index], c = doc.bufferViews[accessor.bufferView].extensions.EXT_meshopt_compression;
    const out = new Uint8Array(c.count * c.byteStride);
    MeshoptDecoder.decodeGltfBuffer(out, c.count, c.byteStride, bin.subarray(c.byteOffset, c.byteOffset + c.byteLength), c.mode, c.filter ?? 'NONE');
    return { accessor, out, stride: c.byteStride };
  };
  const floats = (index, size) => {
    const { accessor, out, stride } = data(index), values = new Float32Array(accessor.count * size);
    const view = new DataView(out.buffer);
    for (let v = 0; v < accessor.count; v++) for (let k = 0; k < size; k++) {
      const at = accessor.byteOffset ?? 0;
      values[v * size + k] = accessor.componentType === 5126 ? view.getFloat32(at + v * stride + k * 4, true)
        : Math.max(-1, view.getInt16(at + v * stride + k * 2, true) / 32767);
    }
    return values;
  };
  const { accessor, out } = data(primitive.indices);
  const indices = new Uint16Array(out.buffer, accessor.byteOffset, accessor.count);
  // (normals made unit length in float64: a float32 unit vector is up to 6e-8 off length 1, and near a dot of 1 that
  // reads as 0.02 degrees)
  const position = floats(primitive.attributes.POSITION, 3), normal = Float64Array.from(floats(primitive.attributes.NORMAL, 3)), uv = floats(primitive.attributes.TEXCOORD_0, 2);
  for (let v = 0; v < normal.length / 3; v++) {
    const n = Math.hypot(normal[v * 3], normal[v * 3 + 1], normal[v * 3 + 2]);
    for (let k = 0; k < 3; k++) normal[v * 3 + k] /= n;
  }
  return { count: position.length / 3, position, normal, uv, indices };
}

// The limits cab-pack.mjs states: half a grid step (0.061 mm), 0.06 degrees and 2^-14 (6.1e-5). Measured 2026-12-24:
// 0.061 mm, 0.057 degrees and 6.1e-5.
const POSITION_ERROR = GEOMETRY.positionStep / 2, NORMAL_DOT = Math.cos(0.06 * Math.PI / 180) - 1e-12, UV_ERROR = 2 ** -14;
const close = (a, i, b, j) =>
  Math.max(...[0, 1, 2].map(k => Math.abs(a.position[i * 3 + k] - b.position[j * 3 + k]))) <= POSITION_ERROR &&
  [0, 1, 2].reduce((sum, k) => sum + a.normal[i * 3 + k] * b.normal[j * 3 + k], 0) >= NORMAL_DOT &&
  Math.max(...[0, 1].map(k => Math.abs(a.uv[i * 2 + k] - b.uv[j * 2 + k]))) <= UV_ERROR;
