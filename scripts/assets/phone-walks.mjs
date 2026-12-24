#!/usr/bin/env node
// Puts the slabs of the sidewalks into a class of their own, `walk`, which the street draws as before but which throws no
// shade. In the survey the open ground behind a walk lies 35 cm lower than the walk itself. Nobody on the road sees that
// step, but the slab threw a dark band over the plaza beside it, all along the route. The slabs were also nearly half of the
// triangles that `solid2` drew into the shadow, 60 times a second.
//
// After phone-street-pictures.mjs, before phone-people-places.mjs and phone-street-web.mjs:
//   node scripts/assets/phone-walks.mjs STREET_DIR OUT_DIR
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptEncoder } from 'meshoptimizer';
import { openStreet } from './phone-street-file.mjs';

const FROM = 'solid2', SLAB = [184, 172, 154]; // (in this class nothing but the slabs has that color)

/** The class in two: the triangles that `mine(first corner)` names, and the others. Each piece keeps its box and from where it can be seen. */
export function split({ streams, index }, entry, mine) {
  return [true, false].map((yes) => {
    const from = [], place = new Map(), ids = [], chunks = [];
    for (const [start, count, ...rest] of entry.chunks) {
      const first = ids.length;
      for (let i = start; i < start + count; i += 3) if (mine(index[i]) === yes) for (let j = i; j < i + 3; j++) { const c = index[j]; if (!place.has(c)) { place.set(c, from.length); from.push(c); } ids.push(place.get(c)); }
      if (ids.length > first) chunks.push([first, ids.length - first, ...rest]);
    }
    const kept = Object.fromEntries(Object.entries(streams).map(([key, a]) => { const items = entry.streams[key][1], b = new a.constructor(from.length * items); from.forEach((c, i) => b.set(a.subarray(c * items, (c + 1) * items), i * items)); return [key, b]; }));
    return { corners: from.length, streams: kept, index: ids, chunks };
  });
}

export async function packWalks(dir, out) {
  await MeshoptEncoder.ready;
  const { list, load } = await openStreet(dir), shapes = fs.readFileSync(`${dir}/street-shapes.bin`), result = structuredClone(list), blocks = [];
  if (list.classes.walk) throw new Error('the walks are a class of their own already');
  let at = 0;
  const put = (bytes) => { const start = at, pad = (4 - bytes.length % 4) % 4; blocks.push(bytes, new Uint8Array(pad)); at += bytes.length + pad; return [start, bytes.length]; };
  const write = (part, entry) => {
    const wide = part.corners > 65535, ids = wide ? Uint32Array.from(part.index) : Uint16Array.from(part.index);
    return { ...entry, corners: part.corners, chunks: part.chunks, streams: Object.fromEntries(Object.entries(part.streams).map(([key, a]) => { const [type, items] = entry.streams[key]; return [key, [type, items, ...put(MeshoptEncoder.encodeVertexBuffer(new Uint8Array(a.buffer), part.corners, items * a.BYTES_PER_ELEMENT))]]; })),
      index: [ids.length, ...put(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(ids.buffer), ids.length, wide ? 4 : 2))] };
  };
  const moved = {}; result.classes = {};
  for (const [cls, entry] of Object.entries(list.classes)) {
    if (cls !== FROM) {
      const copy = result.classes[cls] = structuredClone(entry);
      for (const stream of Object.values(copy.streams)) stream.splice(2, 2, ...put(shapes.subarray(stream[2], stream[2] + stream[3])));
      copy.index.splice(1, 2, ...put(shapes.subarray(copy.index[1], copy.index[1] + copy.index[2])));
      continue;
    }
    const mesh = load(cls), { c } = mesh.streams, [walk, rest] = split(mesh, entry, (corner) => SLAB.every((v, d) => c[corner * 4 + d] === v));
    if (walk.chunks.length) result.classes.walk = write(walk, entry);
    if (rest.chunks.length) result.classes[cls] = write(rest, entry);
    Object.assign(moved, { walks: walk.index.length / 3, others: rest.index.length / 3 });
  }
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(`${out}/street-shapes.bin`, Buffer.concat(blocks)); fs.writeFileSync(`${out}/street-list.json`, JSON.stringify(result)); fs.copyFileSync(`${dir}/street-pictures.bin`, `${out}/street-pictures.bin`);
  return { ...moved, file: [shapes.length / 1e6, at / 1e6] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, out] = process.argv.slice(2);
  if (!dir || !out || path.resolve(dir) === path.resolve(out)) throw new Error('usage: phone-walks.mjs STREET_DIR OUT_DIR (another folder)');
  const { walks, others, file } = await packWalks(dir, out);
  console.log(`${walks} triangles of sidewalk throw no shade now, ${others} others do; shapes ${file.map((v) => v.toFixed(1)).join(' -> ')} MB`);
}
