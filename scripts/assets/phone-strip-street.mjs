// Makes the packed street smaller: leaves out every triangle that the looks (waterfront/phone-race/looks/) draw anew, and the
// corners that no triangle uses any more. The ground is cut along the shore.
// The streets keep only places and colors. Same files, same format, less to download and less graphics memory.
// node scripts/assets/phone-strip-street.mjs STREET_DIR OUT_DIR
import fs from 'node:fs';
import { MeshoptEncoder } from 'meshoptimizer';
import { looseParts, openStreet } from './phone-street-file.mjs';
import { cut, readPicture, shore } from './phone-ground-cut.mjs';
import { replaced } from '../../waterfront/phone-race/looks/fronts-kit.mjs';
import { thingReplaced } from '../../waterfront/phone-race/looks/things-shape.mjs';
import { NOW } from './phone-course.mjs';
import { ferryBollards, findThings } from './phone-street-things.mjs';

const [dir, out] = process.argv.slice(2);
if (!dir || !out || dir === out) throw new Error('usage: phone-strip-street.mjs STREET_DIR OUT_DIR (another folder)');
// `air`: pictures from the air laid over Fort Mason, the Marina Green and Crissy Field: from a car they are a tan blur. The ground draws its own grass.
// `brand`: the letters of a chocolate maker's roof sign: no real brands in the app. (Numbers of the first course's pictures; another
// course leaves such shapes out by their names, before its pictures get numbers: `out` in phone-course.mjs.)
const { air: FROM_THE_AIR, brand: BRAND } = NOW.pictures;
await MeshoptEncoder.ready;
const { list, load } = await openStreet(dir), old = fs.readFileSync(`${dir}/street-shapes.bin`);
const things = thingReplaced(await findThings(dir)); // (where the bake has them; some stand elsewhere now: phone-bay-street.mjs)
// The parking lot by the Marina's boats has trees of a few green stones on a stick: trees of the street stand there instead.
const STONES = ['63,95,51', '85,122,63', '77,107,58', '91,74,59'], [CROWN, , , TRUNK] = STONES;
function stoneTrees() {
  const entry = list.classes.solid, parts = looseParts(load('solid'), entry.chunks), mid = (q, d) => (q.lo[d] + q.hi[d]) / 2, crowns = parts.filter((q) => q.color.join() === CROWN);
  return parts.filter((q) => q.color.join() === TRUNK && q.n === 12).flatMap((trunk) => {
    const x = mid(trunk, 0), z = mid(trunk, 2), mine = crowns.filter((q) => Math.hypot(mid(q, 0) - x, mid(q, 2) - z) < 2);
    if (!mine.length) return [];
    const seen = entry.chunks.filter(([, , x0, , z0, x1, , z1]) => x > x0 && x < x1 && z > z0 && z < z1); // (seen from wherever its stones were)
    return [{ x, z, foot: trunk.lo[1], top: Math.max(...mine.map((q) => q.hi[1])), lo: seen.reduce((b, c) => b | c[8], 0), hi: seen.reduce((b, c) => b | c[9], 0) }];
  });
}
// Two parking signs on one pole have a row each in the city's list, and so each of them got a pole; other places have five in a row.
// Of poles less than six metres apart the first one stays, with its board.
const POLE = '140,144,140', BOARD = '255,255,255', STEP_M = 6;
function twinSigns() {
  const parts = looseParts(load('solid'), list.classes.solid.chunks), size = (q, d) => q.hi[d] - q.lo[d], mid = (q, d) => (q.lo[d] + q.hi[d]) / 2, apart = (a, b) => Math.hypot(mid(a, 0) - mid(b, 0), mid(a, 2) - mid(b, 2));
  const poles = parts.filter((q) => q.color.join() === POLE && Math.abs(size(q, 1) - 3) < .05 && Math.max(size(q, 0), size(q, 2)) < .2), stay = [], twins = new Set();
  for (const q of poles) if (stay.some((o) => apart(o, q) < STEP_M)) twins.add(q); else stay.push(q);
  const boards = parts.filter((q) => q.n === 2 && q.color.join() === BOARD && size(q, 1) < .6 && twins.has(poles.reduce((best, o) => (apart(o, q) < Math.min(.3, best ? apart(best, q) : 9) ? o : best), null)));
  return { poles: twins.size, boxes: [...twins, ...boards] };
}
// Of the round bollards at the Ferry Building the bake has only the faces that the road sees, half shells over the ground: things.js draws whole ones.
const bollards = ferryBollards(), isBollard = (p, i) => p[i * 3 + 1] > 2.4 && p[i * 3 + 1] < 3.8 && bollards.some(([x, z]) => Math.hypot(p[i * 3] - x, p[i * 3 + 2] - z) < .34);
const signs = twinSigns();
const inside = (p, i, { lo, hi }) => [0, 1, 2].every((d) => p[i * 3 + d] >= lo[d] - .001 && p[i * 3 + d] <= hi[d] + .001);
const isTwin = (p, ids) => signs.boxes.some((q) => ids.every((i) => inside(p, i, q)));
const TREE_M = 6.6, stones = stoneTrees(); // (every kind of the round street trees is 6.6 m high)
const places = stones.map(({ x, z, foot, top, lo, hi }, i) => { const size = (top - foot) / TREE_M, turn = i * 2.4, c = Math.cos(turn) * size, n = Math.sin(turn) * size; return [['0.2', '0.4', '0.1', '0.3'][i % 4], lo, hi, [.9, .93, .88], ...[c, 0, -n, 0, size, 0, n, 0, c, x, foot, z].map((v) => +v.toFixed(4))]; });
const gone = (x, y, z, cls) => replaced(x, y, z, cls) || things(x, y, z, cls), blocks = [];
const isStone = (p, c, i) => STONES.includes(c.subarray(i * 4, i * 4 + 3).join()) && stones.some(({ x, z }) => Math.hypot(p[i * 3] - x, p[i * 3 + 2] - z) < 3.2);
let at = 0, before = 0, after = 0;
const put = (bytes) => { const start = at, pad = (4 - bytes.length % 4) % 4; blocks.push(bytes, new Uint8Array(pad)); at += bytes.length + pad; return [start, bytes.length]; };
const result = { ...list, classes: {}, trees: { ...list.trees, places: [...list.trees.places, ...places], kinds: structuredClone(list.trees.kinds) } };
// The middle shape of this round tree lost its trunk when it was made smaller, and its crown hung in the air: it stands on the trunk of the far shape.
if (NOW.bay) result.trees.kinds['0.4'][0].bark = result.trees.kinds['0.4'][1].bark;
const dry = shore(readPicture(new URL('../../waterfront/fishermans-wharf/shore-mask.png', import.meta.url)));
/** The ground without what lies in the water. New corners go to the end; every piece keeps its place in the list. */
function cutGround(entry, { streams, index }) {
  const keys = Object.keys(streams).sort((a, b) => (b === 'p') - (a === 'p')), size = keys.map((k) => entry.streams[k][1]), all = [], added = [], bounds = [];
  const corner = (i) => keys.flatMap((k, n) => [...streams[k].subarray(i * size[n], (i + 1) * size[n])]);
  for (const chunk of entry.chunks) {
    const first = all.length;
    for (let i = chunk[0]; i < chunk[0] + chunk[1]; i += 3) {
      const ids = [index[i], index[i + 1], index[i + 2]], tri = ids.map(corner), parts = cut(tri, dry);
      if (parts.length === 1 && parts[0] === tri) { all.push(...ids); continue; }
      for (const part of parts) for (const c of part) { const old = tri.indexOf(c); if (old >= 0) all.push(ids[old]); else { all.push(entry.corners + added.length); added.push(c); } }
    }
    bounds.push([first, all.length - first]);
  }
  bounds.forEach(([start, n], i) => { entry.chunks[i][0] = start; entry.chunks[i][1] = n; });
  let from = 0; const grown = {};
  keys.forEach((k, n) => { const a = new streams[k].constructor((entry.corners + added.length) * size[n]); a.set(streams[k]); added.forEach((c, i) => { for (let d = 0; d < size[n]; d++) { const v = c[from + d]; a[(entry.corners + i) * size[n] + d] = k === 'p' ? v : Math.round(v); } }); grown[k] = a; from += size[n]; });
  // The slope of Fort Mason along Laguna Street is a lawn down to the sidewalk; the survey has bare gray land there.
  const { p, c } = grown;
  for (let i = 0; i < p.length / 3; i++) { const x = p[i * 3], z = p[i * 3 + 2], off = x + 3360.3 - (z + 958.7) * .158; if (off > 8 && off < 170 && z > -1160 && z < -868 && Math.max(c[i * 4], c[i * 4 + 2]) - c[i * 4 + 1] < 12) c.set([31, 51, 13], i * 4); }
  entry.corners += added.length;
  return { streams: grown, index: all };
}
for (const [cls, entry] of Object.entries(list.classes)) {
  const copy = structuredClone(entry), { streams, index } = cls === 'ground' ? cutGround(entry, load(cls)) : load(cls), p = streams.p;
  before += index.length / 3;
  // (trees are drawn from their own list, by the number of the piece: every piece stays)
  const strip = /^(building|solid|solid2|glass|over|leaf)$/.test(cls), hit = strip ? Uint8Array.from({ length: entry.corners }, (_, i) => +(gone(p[i * 3], p[i * 3 + 1], p[i * 3 + 2], cls) || (cls === 'solid' && (isStone(p, streams.c, i) || isBollard(p, i))))) : null;
  const kept = [], chunks = [];
  for (const [start, n, ...rest] of entry.chunks) {
    const first = kept.length;
    for (let i = start; i < start + n; i += 3) if ((cls === 'decal' && FROM_THE_AIR.includes(streams.m[index[i] * 4])) || (cls === 'leaf' && streams.m[index[i] * 4] === BRAND)) continue; else if (hit && hit[index[i]] && hit[index[i + 1]] && hit[index[i + 2]]) continue; else if (cls !== 'solid' || !isTwin(p, index.slice(i, i + 3))) kept.push(index[i], index[i + 1], index[i + 2]);
    if (kept.length > first || !strip) chunks.push([first, kept.length - first, ...rest]);
  }
  const place = new Int32Array(entry.corners).fill(-1), from = [];
  for (let i = 0; i < kept.length; i++) { const c = kept[i]; if (place[c] < 0) { place[c] = from.length; from.push(c); } kept[i] = place[c]; }
  copy.corners = from.length; copy.chunks = chunks; after += kept.length / 3;
  for (const [key, spec] of Object.entries(entry.streams)) {
    if (/^road/.test(cls) && key !== 'p' && key !== 'c') { delete copy.streams[key]; continue; } // (its program needs places and colors only: looks/ground.js)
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
console.log(`${places.length} trees in place of stones, ${signs.poles} sign poles that stood near another one left out`);
console.log(`triangles ${before} -> ${after}, file ${(old.length / 1e6).toFixed(1)} -> ${(at / 1e6).toFixed(1)} MB, graphics memory ${gpu(list.classes).toFixed(1)} -> ${gpu(result.classes).toFixed(1)} MB`);
