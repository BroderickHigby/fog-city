// Reads the packed street of the phone race (street-list.json and street-shapes.bin) and splits a class into loose parts.
import fs from 'node:fs';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const KINDS = { f: Float32Array, b: Int8Array, B: Uint8Array };
/** { list, load(class) }: load gives { streams: { p, nr, c, ... } as typed arrays, index }. */
export async function openStreet(dir) {
  await MeshoptDecoder.ready;
  const list = JSON.parse(fs.readFileSync(`${dir}/street-list.json`)), bytes = fs.readFileSync(`${dir}/street-shapes.bin`);
  return { list, load(cls) {
    const e = list.classes[cls], streams = {};
    for (const [key, [type, items, at, length]] of Object.entries(e.streams)) {
      const width = items * KINDS[type].BYTES_PER_ELEMENT, target = new Uint8Array(e.corners * width);
      MeshoptDecoder.decodeVertexBuffer(target, e.corners, width, bytes.subarray(at, at + length)); streams[key] = new KINDS[type](target.buffer);
    }
    const wide = e.corners > 65535 ? 4 : 2, [count, at, length] = e.index, target = new Uint8Array(count * wide);
    MeshoptDecoder.decodeIndexBuffer(target, count, wide, bytes.subarray(at, at + length));
    return { streams, index: wide === 4 ? new Uint32Array(target.buffer) : new Uint16Array(target.buffer) };
  } };
}

/** Pieces that share corners: [{ n, lo, hi, color }]. chunks: the class's list of drawn ranges. */
export function looseParts({ streams: { p, c }, index }, chunks) {
  const ids = new Map(), corner = new Int32Array(p.length / 3);
  for (let i = 0; i < corner.length; i++) { const key = [0, 1, 2].map((d) => Math.round(p[i * 3 + d] * 500)).join(); if (!ids.has(key)) ids.set(key, ids.size); corner[i] = ids.get(key); }
  const up = Int32Array.from({ length: ids.size }, (_, i) => i), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, first = [];
  for (const [start, n] of chunks) for (let i = start; i < start + n; i += 3) { first.push(i); const a = root(corner[index[i]]); up[root(corner[index[i + 1]])] = a; up[root(corner[index[i + 2]])] = root(a); }
  const parts = new Map();
  for (const i of first) {
    const key = root(corner[index[i]]); let part = parts.get(key);
    if (!part) parts.set(key, part = { n: 0, lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9], color: [...c.subarray(index[i] * 4, index[i] * 4 + 3)] });
    part.n++;
    for (let j = 0; j < 3; j++) for (let d = 0; d < 3; d++) { const v = p[index[i + j] * 3 + d]; part.lo[d] = Math.min(part.lo[d], v); part.hi[d] = Math.max(part.hi[d], v); }
  }
  return [...parts.values()];
}
