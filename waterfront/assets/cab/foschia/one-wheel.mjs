// The four wheels of the Foschia Spider are one wheel: the right ones mirror the left ones, and the rear ones are wider and
// taller. This stores it once. Three rims less are a fifth of the car's file, and the game waits for that file at its start.
// Usage: node one-wheel.mjs car.glb out.glb (pack.mjs calls it at its end). A packed file stays packed, and nothing but the
// wheels changes. Their nodes then carry a scale. The tire of the right side keeps its own picture coordinates, so that the
// words on it can be read. A car whose wheels are not alike stays as it is, and says what differs.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { exactFilters } from '../../../load-time/exact-filters.mjs';

export const WHEELS = Object.freeze(['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR']);
/** How far a corner may be from its place in the file before, meters; and how far nine tenths of the normals may turn, degrees. */
const CLOSE = .0004, TURN = 6;
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, KIND = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }, UNIT = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };

function parse(glb) {
  const end = 20 + glb.readUInt32LE(12);
  return { doc: JSON.parse(glb.toString('utf8', 20, end)), bin: glb.subarray(end + 8, end + 8 + glb.readUInt32LE(end)) };
}
function join(doc, bin) {
  const chunk = (type, bytes, fill) => { const out = Buffer.alloc(8 + Math.ceil(bytes.length / 4) * 4, fill); out.writeUInt32LE(out.length - 8); out.write(type, 4); bytes.copy(out, 8); return out; };
  const parts = [Buffer.alloc(12), chunk('JSON', Buffer.from(JSON.stringify(doc)), 32), chunk('BIN\0', bin, 0)];
  parts[0].write('glTF'); parts[0].writeUInt32LE(2, 4); parts[0].writeUInt32LE(parts.reduce((sum, it) => sum + it.length, 0), 8);
  return Buffer.concat(parts);
}
const packed = (view) => view.extensions.EXT_meshopt_compression;
function unpack({ doc, bin }, view) {
  const it = packed(doc.bufferViews[view]), out = new Uint8Array(it.count * it.byteStride), at = it.byteOffset ?? 0;
  MeshoptDecoder.decodeGltfBuffer(out, it.count, it.byteStride, bin.subarray(at, at + it.byteLength), it.mode, it.filter ?? 'NONE');
  return out;
}
/** The numbers of an accessor, as a player's computer gets them. */
export function numbers(file, index) {
  const a = file.doc.accessors[index], bytes = unpack(file, a.bufferView), Kind = KIND[a.componentType], all = new Kind(bytes.buffer, a.byteOffset ?? 0);
  const step = a.type === 'SCALAR' ? 1 : packed(file.doc.bufferViews[a.bufferView]).byteStride / Kind.BYTES_PER_ELEMENT, unit = a.normalized ? UNIT[a.componentType] : 1;
  return Array.from({ length: a.count }, (_, i) => Array.from({ length: SIZE[a.type] }, (_, k) => all[i * step + k] / unit));
}

const middle = (t) => [0, 1, 2].map((k) => (t[0].p[k] + t[1].p[k] + t[2].p[k]) / 3);
function triangles(file, primitive, scale = [1, 1, 1]) {
  const [p, n, i] = [primitive.attributes.POSITION, primitive.attributes.NORMAL, primitive.indices].map((it) => numbers(file, it)), out = [], back = scale[0] * scale[1] * scale[2] < 0;
  const corner = ([v]) => { const turned = n[v].map((c, k) => c / scale[k]), l = Math.hypot(...turned); return { p: p[v].map((c, k) => c * scale[k]), n: turned.map((c) => c / l) }; };
  for (let k = 0; k < i.length; k += 3) { const t = [i[k], i[k + 1], i[k + 2]].map(corner); out.push(back ? [t[0], t[2], t[1]] : t); }
  return out;
}
/** Each triangle of `mine` against the nearest one of `theirs`: how far are its corners, and how far do its normals turn? */
function compare(mine, theirs) {
  const cell = CLOSE * 4, key = (at) => at.map((v) => Math.round(v / cell)), grid = new Map(), turns = []; let far = 0;
  for (const t of theirs) { const k = key(middle(t)).join(); (grid.get(k) ?? grid.set(k, []).get(k)).push(t); }
  for (const t of mine) {
    const [x, y, z] = key(middle(t)); let best = null;
    for (let i = 0; i < 27; i++) for (const other of grid.get([x + i % 3 - 1, y + Math.floor(i / 3) % 3 - 1, z + Math.floor(i / 9) - 1].join()) ?? []) for (let r = 0; r < 3; r++) {
      const c = [other[r], other[(r + 1) % 3], other[(r + 2) % 3]], metres = Math.max(...c.map((it, k) => Math.hypot(...it.p.map((v, j) => v - t[k].p[j]))));
      if (metres > CLOSE) continue;
      const turn = Math.max(...c.map((it, k) => Math.acos(Math.min(1, it.n.reduce((sum, v, j) => sum + v * t[k].n[j], 0) / Math.hypot(...t[k].n))) * 180 / Math.PI));
      if (!best || turn < best.turn) best = { metres, turn };
    }
    if (!best) return { metres: Infinity, turn: 180 };
    far = Math.max(far, best.metres); turns.push(best.turn);
  }
  return { metres: far, turn: turns.sort((a, b) => a - b)[Math.floor(turns.length * .9)] ?? 0 };
}

/** { glb, wheels: [{ name, scale, metres, turn }], why }: the file with one wheel; the same file and the reason when its wheels are not alike. */
export async function oneWheel(glb) {
  await MeshoptDecoder.ready; await MeshoptEncoder.ready;
  const file = parse(glb), { doc } = file, node = (name) => doc.nodes.find((it) => it.name === name), own = (name) => doc.meshes[node(name).mesh], kind = (it) => doc.materials[it.material].name;
  const stay = (why) => ({ glb, wheels: [], why }), first = own('wheel_FL');
  if (WHEELS.some((name) => node(name).scale)) return stay('they are one wheel already');
  const reach = (mesh) => [0, 1, 2].map((k) => { const all = mesh.primitives.map((it) => doc.accessors[it.attributes.POSITION]); return [Math.min(...all.map((it) => it.min[k])), Math.max(...all.map((it) => it.max[k]))]; });
  const wheels = WHEELS.map((name) => {
    const [from, to] = [reach(first), reach(own(name))], scale = from.map(([low, high], k) => { const s = (to[k][1] - to[k][0]) / (high - low); return Math.abs(s - 1) < 2e-4 ? 1 : +s.toFixed(5); });
    if (name.at(-1) === 'R') scale[0] = -scale[0];
    return { name, scale };
  });
  for (const it of wheels.slice(1)) {
    it.metres = it.turn = 0;
    for (const primitive of own(it.name).primitives) {
      const twin = first.primitives.find((p) => kind(p) === kind(primitive)), off = twin ? compare(triangles(file, primitive), triangles(file, twin, it.scale)) : { metres: Infinity, turn: 180 };
      it.metres = Math.max(it.metres, off.metres); it.turn = Math.max(it.turn, off.turn);
    }
    if (it.metres > CLOSE || it.turn > TURN || own(it.name).primitives.length !== first.primitives.length) return stay(`${it.name} is another wheel (${(it.metres * 1000).toFixed(2)} mm, ${it.turn.toFixed(1)} degrees)`);
  }
  // The right wheel: the same lists, and the tire's picture turned round.
  const right = structuredClone(first), tire = right.primitives.find((it) => kind(it) === 'tyre'), uv = numbers(file, tire.attributes.TEXCOORD_0), turned = Float32Array.from(uv.flatMap(([u, v]) => [1 - u, v]));
  const bytes = Buffer.from(MeshoptEncoder.encodeGltfBuffer(new Uint8Array(turned.buffer), uv.length, 8, 'ATTRIBUTES')), spare = doc.buffers.findIndex((it) => it.extensions?.EXT_meshopt_compression?.fallback);
  doc.bufferViews.push({ buffer: spare, byteOffset: 0, byteLength: turned.byteLength, byteStride: 8, target: 34962, extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: file.bin.length, byteLength: bytes.length, mode: 'ATTRIBUTES', filter: 'NONE', byteStride: 8, count: uv.length } } });
  file.bin = Buffer.concat([file.bin, bytes, Buffer.alloc((4 - bytes.length % 4) % 4)]);
  doc.accessors.push({ ...structuredClone(doc.accessors[tire.attributes.TEXCOORD_0]), bufferView: doc.bufferViews.length - 1, byteOffset: 0 });
  delete doc.accessors.at(-1).min; delete doc.accessors.at(-1).max;
  tire.attributes.TEXCOORD_0 = doc.accessors.length - 1;
  first.name = 'wheel_left'; right.name = 'wheel_right'; doc.meshes.push(right);
  for (const { name, scale } of wheels) { const it = node(name); it.mesh = doc.meshes.indexOf(name.at(-1) === 'R' ? right : first); if (scale.some((v) => v !== 1)) it.scale = scale; }
  return { glb: await exactFilters(tidy(file)), wheels, why: '' };
}

/** The file without what no node uses any more: meshes, accessors, views and their bytes. A list of triangles that is used in part is written again. */
function tidy(file) {
  const { doc, bin } = file, keep = (list, used) => { const place = new Map(), kept = list.filter((_, i) => used.has(i) && (place.set(i, place.size), true)); return [kept, place]; };
  const [meshes, mesh] = keep(doc.meshes, new Set(doc.nodes.map((it) => it.mesh)));
  for (const it of doc.nodes) if (it.mesh !== undefined) it.mesh = mesh.get(it.mesh);
  const primitives = meshes.flatMap((it) => it.primitives), before = Map.groupBy(doc.accessors, (it) => it.bufferView);
  const [accessors, accessor] = keep(doc.accessors, new Set(primitives.flatMap((p) => [p.indices, ...Object.values(p.attributes)])));
  for (const p of primitives) { p.indices = accessor.get(p.indices); for (const name of Object.keys(p.attributes)) p.attributes[name] = accessor.get(p.attributes[name]); }
  const written = new Map();
  for (const [v, all] of before) {
    const left = accessors.filter((it) => it.bufferView === v), it = v === undefined ? null : packed(doc.bufferViews[v]);
    if (!it || !left.length || left.length === all.length) continue;
    if (all.some((a) => a.type !== 'SCALAR')) throw Error('Points of a used and of an unused part in one list: not written for this file');
    const from = unpack(file, v), pieces = left.map((a) => { const at = a.byteOffset ?? 0; return Buffer.from(from.buffer, at, a.count * it.byteStride); });
    let at = 0; left.forEach((a, i) => { a.byteOffset = at; at += pieces[i].length; });
    const raw = Buffer.concat(pieces); written.set(doc.bufferViews[v], Buffer.from(MeshoptEncoder.encodeGltfBuffer(new Uint8Array(raw), raw.length / it.byteStride, it.byteStride, it.mode)));
    it.count = raw.length / it.byteStride; doc.bufferViews[v].byteLength = raw.length;
  }
  const pictures = doc.images ?? [], [views, view] = keep(doc.bufferViews, new Set([...accessors, ...pictures].map((it) => it.bufferView)));
  for (const it of [...accessors, ...pictures]) it.bufferView = view.get(it.bufferView);
  const pieces = []; let at = 0, plain = 0;
  for (const it of views) {
    const place = it.extensions?.EXT_meshopt_compression ?? it, from = place.byteOffset ?? 0, bytes = written.get(it) ?? bin.subarray(from, from + place.byteLength);
    place.byteOffset = at; place.byteLength = bytes.length; pieces.push(bytes, Buffer.alloc((4 - bytes.length % 4) % 4)); at += Math.ceil(bytes.length / 4) * 4;
    if (place !== it) { it.byteOffset = plain; plain += Math.ceil(it.byteLength / 4) * 4; } // (its place in the buffer that a computer without the extension would read)
  }
  Object.assign(doc, { meshes, accessors, bufferViews: views }); doc.buffers[0].byteLength = at;
  const spare = doc.buffers.find((it) => it.extensions?.EXT_meshopt_compression?.fallback); if (spare) spare.byteLength = plain;
  return join(doc, Buffer.concat(pieces));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , from, to] = process.argv, before = await readFile(from), { glb, wheels, why } = await oneWheel(before);
  for (const it of wheels) console.log(JSON.stringify(it));
  await writeFile(to, glb); console.log(why || 'one wheel', before.length, 'to', glb.length, 'bytes');
}
