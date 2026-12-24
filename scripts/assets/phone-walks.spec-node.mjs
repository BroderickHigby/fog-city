import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MeshoptEncoder } from 'meshoptimizer';
import { openStreet } from './phone-street-file.mjs';
import { packWalks } from './phone-walks.mjs';

test('the slabs of the sidewalks get a class of their own; nothing is lost, and every piece keeps its box and its places', async () => {
  await MeshoptEncoder.ready;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'walks-')), out = path.join(dir, 'out'), p = [], c = [], index = [], blocks = []; let at = 0;
  const plate = (x, color) => { const first = p.length / 3; p.push(x, 0, 0, x + 1, 0, 0, x + 1, 0, 1, x, 0, 1); for (let i = 0; i < 4; i++) c.push(...color, 255); index.push(first, first + 1, first + 2, first, first + 2, first + 3); };
  const SLAB = [184, 172, 154], WALL = [90, 74, 58];
  plate(0, SLAB); plate(1, WALL); plate(2, SLAB); plate(3, WALL); plate(4, SLAB);
  const put = (bytes) => { const start = at, pad = (4 - bytes.length % 4) % 4; blocks.push(bytes, new Uint8Array(pad)); at += bytes.length + pad; return [start, bytes.length]; };
  const corners = p.length / 3, stream = (array, type, items) => [type, items, ...put(MeshoptEncoder.encodeVertexBuffer(new Uint8Array(array.buffer), corners, items * array.BYTES_PER_ELEMENT))];
  const chunks = [[0, 18, 0, 0, 0, 3, 0, 1, 1, 0, 1], [18, 6, 3, 0, 0, 4, 0, 1, 2, 0, 1], [24, 6, 4, 0, 0, 5, 0, 1, 4, 0, 2]];
  const entry = () => ({ corners, streams: { p: stream(Float32Array.from(p), 'f', 3), c: stream(Uint8Array.from(c), 'B', 4) }, index: [index.length, ...put(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(Uint16Array.from(index).buffer), index.length, 2))], chunks });
  const list = { version: 1, classes: { solid: entry(), solid2: entry() }, pictures: {} };
  fs.writeFileSync(`${dir}/street-shapes.bin`, Buffer.concat(blocks)); fs.writeFileSync(`${dir}/street-pictures.bin`, 'pictures'); fs.writeFileSync(`${dir}/street-list.json`, JSON.stringify(list));
  assert.deepEqual((({ walks, others }) => [walks, others])(await packWalks(dir, out)), [6, 4]);
  const after = await openStreet(out), places = (cls, [start, count]) => { const { streams, index: ids } = after.load(cls); return [...ids.subarray(start, start + count)].map((i) => [...streams.p.subarray(i * 3, i * 3 + 3), ...streams.c.subarray(i * 4, i * 4 + 3)]); };
  const plateAt = (x, color) => [[x, 0, 0], [x + 1, 0, 0], [x + 1, 0, 1], [x, 0, 0], [x + 1, 0, 1], [x, 0, 1]].map((q) => [...q, ...color]);
  assert.deepEqual(Object.keys(after.list.classes), ['solid', 'walk', 'solid2']);
  const { walk, solid, solid2 } = after.list.classes;
  assert.deepEqual(walk.chunks.map((q) => q.slice(2)), [chunks[0], chunks[2]].map((q) => q.slice(2))); assert.deepEqual(solid2.chunks.map((q) => q.slice(2)), [chunks[0], chunks[1]].map((q) => q.slice(2)));
  assert.deepEqual(places('walk', walk.chunks[0]), [...plateAt(0, SLAB), ...plateAt(2, SLAB)]); assert.deepEqual(places('walk', walk.chunks[1]), plateAt(4, SLAB));
  assert.deepEqual(places('solid2', solid2.chunks[0]), plateAt(1, WALL)); assert.deepEqual(places('solid2', solid2.chunks[1]), plateAt(3, WALL));
  assert.deepEqual(solid.chunks, chunks); assert.deepEqual(places('solid', chunks[1]), plateAt(3, WALL)); // (the same color in another class stays: there it is also walls)
  assert.equal(fs.readFileSync(`${out}/street-pictures.bin`, 'utf8'), 'pictures');
  await assert.rejects(packWalks(out, path.join(dir, 'twice')), /already/);
  fs.rmSync(dir, { recursive: true });
});
