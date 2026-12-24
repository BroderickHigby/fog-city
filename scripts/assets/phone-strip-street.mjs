// Makes the packed street smaller: leaves out every triangle that the looks (waterfront/phone-race/looks/) draw anew, and the
// corners that no triangle uses any more. Same files, same format, less to download and less graphics memory.
// node scripts/assets/phone-strip-street.mjs STREET_DIR OUT_DIR
import fs from 'node:fs';
import { MeshoptEncoder } from 'meshoptimizer';
import { openStreet } from './phone-street-file.mjs';
import { replaced } from '../../waterfront/phone-race/looks/fronts-kit.mjs';
import { thingReplaced } from '../../waterfront/phone-race/looks/things-shape.mjs';

const [dir, out] = process.argv.slice(2);
if (!dir || !out || dir === out) throw new Error('usage: phone-strip-street.mjs STREET_DIR OUT_DIR (another folder)');
await MeshoptEncoder.ready;
const { list, load } = await openStreet(dir), old = fs.readFileSync(`${dir}/street-shapes.bin`);
const things = thingReplaced(JSON.parse(fs.readFileSync(new URL('../../waterfront/phone-race/looks/things.json', import.meta.url))));
const gone = (x, y, z, cls) => replaced(x, y, z, cls) || things(x, y, z, cls), blocks = [];
let at = 0, before = 0, after = 0;
const put = (bytes) => { const start = at, pad = (4 - bytes.length % 4) % 4; blocks.push(bytes, new Uint8Array(pad)); at += bytes.length + pad; return [start, bytes.length]; };
const result = { ...list, classes: {} };
for (const [cls, entry] of Object.entries(list.classes)) {
  const copy = structuredClone(entry), { streams, index } = load(cls), p = streams.p;
  before += index.length / 3;
  // (trees are drawn from their own list, by the number of the piece: every piece stays)
  const strip = /^(building|solid|solid2|glass|over|leaf)$/.test(cls), hit = strip ? Uint8Array.from({ length: entry.corners }, (_, i) => +gone(p[i * 3], p[i * 3 + 1], p[i * 3 + 2], cls)) : null;
  const kept = [], chunks = [];
  for (const [start, n, ...rest] of entry.chunks) {
    const first = kept.length;
    for (let i = start; i < start + n; i += 3) if (!hit || !(hit[index[i]] && hit[index[i + 1]] && hit[index[i + 2]])) kept.push(index[i], index[i + 1], index[i + 2]);
    if (kept.length > first || !strip) chunks.push([first, kept.length - first, ...rest]);
  }
  const place = new Int32Array(entry.corners).fill(-1), from = [];
  for (let i = 0; i < kept.length; i++) { const c = kept[i]; if (place[c] < 0) { place[c] = from.length; from.push(c); } kept[i] = place[c]; }
  copy.corners = from.length; copy.chunks = chunks; after += kept.length / 3;
  for (const [key, spec] of Object.entries(entry.streams)) {
    const a = streams[key], items = spec[1], b = new a.constructor(from.length * items);
    from.forEach((c, i) => { for (let d = 0; d < items; d++) b[i * items + d] = a[c * items + d]; });
    copy.streams[key] = [spec[0], items, ...put(MeshoptEncoder.encodeVertexBuffer(new Uint8Array(b.buffer), from.length, items * a.BYTES_PER_ELEMENT))];
  }
  const wide = from.length > 65535, ids = wide ? Uint32Array.from(kept) : Uint16Array.from(kept);
  copy.index = [ids.length, ...put(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(ids.buffer), ids.length, wide ? 4 : 2))];
  result.classes[cls] = copy;
}
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(`${out}/street-shapes.bin`, Buffer.concat(blocks)); fs.writeFileSync(`${out}/street-list.json`, JSON.stringify(result)); fs.copyFileSync(`${dir}/street-pictures.bin`, `${out}/street-pictures.bin`);
const gpu = (classes) => Object.values(classes).reduce((n, e) => n + e.index[0] * (e.corners > 65535 ? 4 : 2) + Object.values(e.streams).reduce((m, [type, items]) => m + e.corners * items * (type === 'f' ? 4 : 1), 0), 0) / 1e6;
console.log(`triangles ${before} -> ${after}, file ${(old.length / 1e6).toFixed(1)} -> ${(at / 1e6).toFixed(1)} MB, graphics memory ${gpu(list.classes).toFixed(1)} -> ${gpu(result.classes).toFixed(1)} MB`);
