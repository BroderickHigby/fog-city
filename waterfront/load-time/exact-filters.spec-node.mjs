import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { exactFilters } from './exact-filters.mjs';

const preview = await readFile(new URL('../south-waterfront/ferry-preview.glb', import.meta.url));

function parse(glb) {
  const end = 20 + glb.readUInt32LE(12);
  return { doc: JSON.parse(glb.toString('utf8', 20, end)), bin: glb.subarray(end + 8) };
}
function decode({ doc, bin }, i) {
  const c = doc.bufferViews[i].extensions?.EXT_meshopt_compression;
  if (!c) return bin.subarray(doc.bufferViews[i].byteOffset ?? 0, (doc.bufferViews[i].byteOffset ?? 0) + doc.bufferViews[i].byteLength);
  const out = new Uint8Array(c.count * c.byteStride);
  MeshoptDecoder.decodeGltfBuffer(out, c.count, c.byteStride, bin.subarray(c.byteOffset, c.byteOffset + c.byteLength), c.mode, c.filter ?? 'NONE');
  return out;
}
/** The file as scripts/assets/ferry-preview.mjs wrote it before this step: the same values, no filter. */
async function unfiltered(glb) {
  await MeshoptEncoder.ready;
  const { doc, bin } = parse(glb), parts = [];
  let offset = 0;
  const place = (target, bytes) => {
    target.byteOffset = offset;
    target.byteLength = bytes.length;
    parts.push(Buffer.from(bytes), Buffer.alloc((4 - bytes.length % 4) % 4));
    offset += Math.ceil(bytes.length / 4) * 4;
  };
  const pieces = doc.bufferViews.map((view, i) => [view, i]).filter(([view]) => (view.extensions?.EXT_meshopt_compression?.buffer ?? view.buffer) === 0)
    .sort(([a], [b]) => (a.extensions?.EXT_meshopt_compression ?? a).byteOffset - (b.extensions?.EXT_meshopt_compression ?? b).byteOffset);
  for (const [view, i] of pieces) {
    const c = view.extensions?.EXT_meshopt_compression;
    if (!c) { place(view, bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength)); continue; }
    if (!['EXPONENTIAL', 'OCTAHEDRAL'].includes(c.filter)) { place(c, bin.subarray(c.byteOffset, c.byteOffset + c.byteLength)); continue; }
    const bytes = MeshoptEncoder.encodeGltfBuffer(decode({ doc, bin }, i), c.count, c.byteStride, 'ATTRIBUTES');
    delete c.filter;
    place(c, bytes);
  }
  const payload = Buffer.concat(parts);
  doc.buffers[0].byteLength = payload.length;
  const json = Buffer.from(JSON.stringify(doc)), padded = Math.ceil(json.length / 4) * 4;
  const out = Buffer.alloc(28 + padded + payload.length, 0);
  out.write('glTF');
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(padded, 12);
  out.write('JSON', 16);
  out.fill(32, 20, 20 + padded);
  json.copy(out, 20);
  out.writeUInt32LE(payload.length, 20 + padded);
  out.write('BIN\0', 24 + padded);
  payload.copy(out, 28 + padded);
  return out;
}

test('the Ferry preview stores its positions and texture coordinates with exact filters', async () => {
  const { doc } = parse(preview);
  const names = new Map();
  for (const mesh of doc.meshes) for (const p of mesh.primitives) for (const [name, index] of Object.entries(p.attributes)) names.set(index, name);
  let filtered = 0;
  doc.bufferViews.forEach((view, i) => {
    if (view.extensions?.EXT_meshopt_compression?.filter !== 'EXPONENTIAL') return;
    filtered++;
    // Only the float positions and texture coordinates: normals, colors and indices keep their own coding.
    for (const [index, accessor] of doc.accessors.entries()) if (accessor.bufferView === i) {
      assert.match(names.get(index) ?? 'none', /^(POSITION|TEXCOORD_\d+)$/, 'view ' + i);
      assert.equal(accessor.componentType, 5126, 'view ' + i);
    }
  });
  // (87 of 125 such views: in the others the filter saves no bytes)
  assert.ok(filtered >= 80, 'filtered views ' + filtered);
  // Run again, the step changes nothing: scripts/assets/ferry-preview.mjs ends with it.
  assert.deepEqual(await exactFilters(preview), preview);
});

test('exact filters keep every byte the game decodes, and only the stored geometry changes', async () => {
  await MeshoptDecoder.ready;
  const plain = await unfiltered(preview), packed = await exactFilters(plain);
  assert.ok(gzipSync(plain).length - gzipSync(packed).length > 80_000, 'gzip savings ' + (gzipSync(plain).length - gzipSync(packed).length));
  const a = parse(plain), b = parse(packed);
  for (const key of Object.keys(a.doc)) {
    if (key === 'bufferViews' || key === 'buffers') continue;
    assert.deepEqual(b.doc[key], a.doc[key], key);
  }
  assert.equal(b.doc.bufferViews.length, a.doc.bufferViews.length);
  let changed = 0;
  a.doc.bufferViews.forEach((view, i) => {
    assert.deepEqual(Buffer.from(decode(b, i)), Buffer.from(decode(a, i)), 'view ' + i);
    if (b.doc.bufferViews[i].extensions?.EXT_meshopt_compression?.filter === 'EXPONENTIAL') changed++;
  });
  assert.ok(changed >= 80, 'views with the filter ' + changed);
  // The committed file is that same result.
  assert.deepEqual(packed, preview);
});

test('on request the normals become octahedral vectors, at most 0.06 degrees off, and everything else stays exact', async () => {
  await MeshoptDecoder.ready;
  const car = await readFile(new URL('../assets/cab/foschia-spider.glb', import.meta.url));
  const plain = await unfiltered(car), packed = await exactFilters(plain, { normalBits: 12 });
  const a = parse(plain), b = parse(packed);
  let normals = 0, worst = 0;
  a.doc.bufferViews.forEach((view, i) => {
    const from = decode(a, i), to = decode(b, i);
    if (b.doc.bufferViews[i].extensions?.EXT_meshopt_compression?.filter !== 'OCTAHEDRAL') {
      assert.deepEqual(Buffer.from(to), Buffer.from(from), 'view ' + i);
      return;
    }
    normals++;
    const p = new Int16Array(from.buffer), q = new Int16Array(to.buffer);
    for (let k = 0; k < p.length; k += 4) {
      const cos = (p[k] * q[k] + p[k + 1] * q[k + 1] + p[k + 2] * q[k + 2]) / Math.hypot(p[k], p[k + 1], p[k + 2]) / Math.hypot(q[k], q[k + 1], q[k + 2]);
      worst = Math.max(worst, Math.acos(Math.min(1, cos)) * 180 / Math.PI);
    }
  });
  assert.equal(normals, new Set(a.doc.meshes.flatMap(mesh => mesh.primitives.map(part => part.attributes.NORMAL))).size, 'every part has its normals packed');
  assert.ok(worst <= 0.06, worst + ' degrees');
  assert.ok(gzipSync(plain).length - gzipSync(packed).length > 200_000, 'gzip savings ' + (gzipSync(plain).length - gzipSync(packed).length));
  // The committed car has been through this step: assets/cab/foschia/pack.mjs ends with it.
  assert.deepEqual(await exactFilters(car, { normalBits: 12 }), car);
});
