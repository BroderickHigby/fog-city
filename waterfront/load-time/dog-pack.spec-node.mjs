import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { MeshoptDecoder } from 'meshoptimizer';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { flatten } from '../promenade/flatten.mjs';
import { DOG, packWalkingDog, readGlb } from './dog-pack.mjs';

const source = await readFile(new URL('../assets/walking-dog.glb', import.meta.url));
const packed = await packWalkingDog(source);

test('the packed walking dog keeps its nodes, parts, materials and walk frames in a smaller file', async () => {
  const before = gzipSync(source, { level: 9 }).length, after = gzipSync(packed, { level: 9 }).length;
  assert.ok(after < 200_000, 'packed dog gzip ' + after);
  assert.ok(before - after > 450_000, 'gzip savings ' + (before - after));
  const from = readGlb(source), to = readGlb(packed);
  // Everything but the geometry's storage is as in the source: nodes and their extras, meshes, materials.
  for (const key of Object.keys(from.doc)) {
    if (['accessors', 'bufferViews', 'buffers'].includes(key)) continue;
    assert.deepEqual(to.doc[key], from.doc[key], key);
  }
  for (const list of ['extensionsUsed', 'extensionsRequired'])
    assert.deepEqual(to.doc[list], ['EXT_meshopt_compression', 'KHR_mesh_quantization']);
  assert.equal(to.doc.accessors.length, from.doc.accessors.length);
  assert.equal(to.doc.bufferViews.length, 11);
  // The bounds of every position and frame are those of its decoded values.
  await MeshoptDecoder.ready;
  const decoded = to.doc.bufferViews.map(view => {
    const c = view.extensions.EXT_meshopt_compression, out = new Uint8Array(c.count * c.byteStride);
    MeshoptDecoder.decodeGltfBuffer(out, c.count, c.byteStride, to.bin.subarray(c.byteOffset, c.byteOffset + c.byteLength), c.mode, c.filter ?? 'NONE');
    return out;
  });
  for (const primitive of to.doc.meshes.flatMap(mesh => mesh.primitives)) {
    for (const index of [primitive.attributes.POSITION, ...primitive.targets.map(t => t.POSITION)]) {
      const accessor = to.doc.accessors[index];
      const values = new Float32Array(decoded[accessor.bufferView].buffer, accessor.byteOffset ?? 0, accessor.count * 3);
      for (let k = 0; k < 3; k++) {
        let lo = Infinity, hi = -Infinity;
        for (let v = 0; v < accessor.count; v++) { lo = Math.min(lo, values[v * 3 + k]); hi = Math.max(hi, values[v * 3 + k]); }
        assert.equal(accessor.min[k], lo);
        assert.equal(accessor.max[k], hi);
      }
    }
  }
});

// The limits dog-pack.mjs states: half a grid step (0.12 mm) for every point of every frame, and 0.06 degrees for
// normals (the promenade's merge rounds them once more to int16: about 0.002 degrees).
const POSITION_ERROR = DOG.positionStep / 2 + 1e-7, NORMAL_DOT = Math.cos(0.062 * Math.PI / 180);

test('the promenade merges the packed dog into the same triangles and walk frames, within the stated limits', async () => {
  const scene = async bytes =>
    (await createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
  // The game's own merge (promenade/view.js), as it reads the dog: eight frames and the coat mask.
  const options = { tintPrefix: 'dog_coat', uv: false };
  const from = flatten(await scene(source), 8, options), to = flatten(await scene(packed), 8, options);
  assert.equal(to.attributes.position.count, from.attributes.position.count);
  assert.deepEqual(Object.keys(to.attributes).sort(), Object.keys(from.attributes).sort());
  assert.equal(to.morphAttributes.position.length, 8);
  assert.ok(to.attributes.position.array instanceof Float32Array && to.morphAttributes.position.every(m => m.array instanceof Float32Array));
  assert.ok(to.attributes.normal.array instanceof Int16Array && to.attributes.normal.normalized);
  const step = DOG.positionStep;
  const corner = (g, v, round) => {
    const p = g.attributes.position, n = g.attributes.normal;
    const at = [p.getX(v), p.getY(v), p.getZ(v)];
    const normal = [n.getX(v), n.getY(v), n.getZ(v)], length = Math.hypot(...normal);
    return {
      key: at.map(x => { const q = x / step; if (!round) assert.ok(Number.isInteger(q), 'off the grid'); return round ? Math.round(q) : q; }).join(),
      at, normal: normal.map(x => x / length),
      frames: g.morphAttributes.position.map(m => [at[0] + m.getX(v), at[1] + m.getY(v), at[2] + m.getZ(v)]),
      tint: g.attributes.tint.getX(v), color: [0, 1, 2].map(k => g.attributes.color.getComponent(v, k)),
    };
  };
  const triangles = (g, round) => {
    const out = [];
    for (let v = 0; v < g.attributes.position.count; v += 3) out.push([0, 1, 2].map(c => corner(g, v + c, round)));
    return out;
  };
  const near = (a, b) => a.every((x, k) => Math.abs(x - b[k]) <= POSITION_ERROR);
  const same = (a, b) => near(a.at, b.at) && a.normal.reduce((dot, x, k) => dot + x * b.normal[k], 0) >= NORMAL_DOT &&
    a.frames.every((f, k) => near(f, b.frames[k])) && a.tint === b.tint && a.color.every((x, k) => x === b.color[k]);
  const group = new Map();
  for (const tri of triangles(from, true)) {
    const key = tri.map(c => c.key).sort().join('|');
    if (!group.has(key)) group.set(key, []);
    group.get(key).push(tri);
  }
  for (const tri of triangles(to, false)) {
    const list = group.get(tri.map(c => c.key).sort().join('|')) ?? [];
    // (the triangle codec may start a triangle at another corner; the winding stays)
    const found = list.findIndex(other => [0, 1, 2].some(r => [0, 1, 2].every(c => same(tri[(c + r) % 3], other[c]))));
    assert.ok(found >= 0, 'a packed triangle is not in the source');
    list.splice(found, 1);
  }
});
