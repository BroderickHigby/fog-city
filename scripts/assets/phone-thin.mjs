// Takes triangles out of the packed street that nobody can see from the race: first every face that is turned away or hidden from
// the whole street (phone-seen.mjs), such as the backs and undersides of thousands of small boxes. Then every loose part that is
// left may move its outline by about one pixel of an iPad at the nearest place a car can come to; smaller parts go. Corners are
// only left out, never moved, so paint, pictures and light stay as they are. Trees get fewer and slightly larger leaves.
// Between phone-strip-street.mjs and phone-street-pictures.mjs: node scripts/assets/phone-thin.mjs STREET_DIR OUT_DIR
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { openStreet } from './phone-street-file.mjs';
import { seenFrom } from './phone-seen.mjs';

const PIXEL = .0009; // a metre away, one pixel of the iPad's picture is .6 mm; the picture has soft edges, so half a pixel more
const THIN = /^(solid2?|over|glass|leaf)$/, HIDES = /^(solid2?|building|road|roadUv|ground|over)$/, BOTH = /^(solid2|over|glass|leaf)$/; // (BOTH: drawn from behind too)
const LANE_M = 4, NEAR_M = 3; // the car leaves the middle of the route by this much, and is never nearer than that
const STEP = Math.SQRT2; // parts of like distance are thinned together
const TREE = { 2: { bark: .02, leaves: .62 }, 0: { bark: .07, leaves: .8 } }; // by level: 2 up to 26 m, 0 up to 95 m
const MOST_LEAVES = 1200; // crowns with fewer triangles stay
const SHADE = 420; // triangles of the crown that only throws the shadow of a near tree: solid cards, so only its outline counts

/** For each triangle of `ids` the number of its loose part: corners in the same place belong together. */
export function partsOf(p, ids) {
  const known = new Map(), up = [], place = new Map(), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const at = (c) => { let i = place.get(c); if (i === undefined) { const key = `${Math.round(p[c * 3] * 500)},${Math.round(p[c * 3 + 1] * 500)},${Math.round(p[c * 3 + 2] * 500)}`; i = known.get(key); if (i === undefined) { i = up.length; up.push(i); known.set(key, i); } place.set(c, i); } return i; };
  for (let i = 0; i < ids.length; i += 3) { const a = root(at(ids[i])); up[root(at(ids[i + 1]))] = a; up[root(at(ids[i + 2]))] = root(a); }
  return Array.from({ length: ids.length / 3 }, (_, t) => root(at(ids[t * 3])));
}

/** How near the middle of the route comes to a box on the map. line: [[x, z], ...] */
export function nearest(line, x0, z0, x1, z1) {
  let best = Infinity;
  for (const [x, z] of line) best = Math.min(best, Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)));
  return best;
}

/** Fewer triangles over the same corners. error: metres the shape may differ. streams: p, nr, c, and uv or fcUv where there is one. */
export function thin({ p, nr, c, uv }, ids, error) {
  const from = [], place = new Map(), local = Uint32Array.from(ids, (id) => { let i = place.get(id); if (i === undefined) { place.set(id, i = from.length); from.push(id); } return i; });
  const N = 8, spot = new Float32Array(from.length * 3), more = new Float32Array(from.length * N);
  from.forEach((id, i) => {
    for (let d = 0; d < 3; d++) { spot[i * 3 + d] = p[id * 3 + d]; if (nr) more[i * N + d] = nr[id * 3 + d] / 127; if (c) more[i * N + 3 + d] = c[id * 4 + d] / 255; }
    if (uv) { more[i * N + 6] = uv[id * 2]; more[i * N + 7] = uv[id * 2 + 1]; }
  });
  // (weights: how much a wrong light, color or picture counts beside a wrong place; the shape itself is measured in metres)
  const [kept] = MeshoptSimplifier.simplifyWithAttributes(local, spot, 3, more, N, [.5, .5, .5, 1, 1, 1, .5, .5].map((w) => w * Math.min(1, error * 12)), null, 0, error, ['ErrorAbsolute', 'Prune']);
  return Array.from(kept, (i) => from[i]);
}

/** Every so many clumps of leaves goes, and the others grow by as much about their middle, `most` at the most. share: how many stay. */
export function fewerLeaves(p, ids, share, most = 2) {
  const parts = partsOf(p, ids), names = [...new Set(parts)], stay = new Set(names.filter((_, i) => Math.floor((i + 1) * share) > Math.floor(i * share))), kept = [], corners = new Map();
  ids.forEach((id, i) => { const part = parts[Math.floor(i / 3)]; if (!stay.has(part)) return; kept.push(id); if (!corners.has(part)) corners.set(part, new Set()); corners.get(part).add(id); });
  const grow = Math.min(most, Math.sqrt(ids.length / Math.max(kept.length, 1)));
  for (const all of corners.values()) for (let d = 0; d < 3; d++) { let mid = 0; for (const id of all) mid += p[id * 3 + d] / all.size; for (const id of all) p[id * 3 + d] = mid + (p[id * 3 + d] - mid) * grow; }
  return kept;
}

// Toward the sun of a clear afternoon (art/presets.js: 232 degrees, 36 high). The shadow of a one-sided shape is thrown by the side
// away from the sun (warm.js), so that side stays wherever shadows are drawn, seen or not.
const SUN = [-.6375, .5878, .4981];
function throws(cls, chunk, p, index, i) {
  if (cls !== 'solid' || chunk[8] !== 1) return false;
  const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3], u = [0, 1, 2].map((d) => p[b + d] - p[a + d]), v = [0, 1, 2].map((d) => p[c + d] - p[a + d]);
  return (u[1] * v[2] - u[2] * v[1]) * SUN[0] + (u[2] * v[0] - u[0] * v[2]) * SUN[1] + (u[0] * v[1] - u[1] * v[0]) * SUN[2] < 0;
}

/** The number of each triangle's face: triangles of one loose part that lie in the same plane. */
export function facesOf(p, index, chunks) {
  const faces = new Int32Array(index.length / 3).fill(-1), known = new Map();
  chunks.forEach(([start, n], piece) => {
    const ids = index.subarray(start, start + n), parts = partsOf(p, ids);
    for (let i = 0; i < n; i += 3) {
      const [a, b, c] = [ids[i] * 3, ids[i + 1] * 3, ids[i + 2] * 3], u = [0, 1, 2].map((d) => p[b + d] - p[a + d]), v = [0, 1, 2].map((d) => p[c + d] - p[a + d]);
      const m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], size = Math.hypot(...m) || 1;
      const way = m.map((x) => Math.round(x / size * 24)), key = [piece, parts[i / 3], ...way, Math.round((m[0] * p[a] + m[1] * p[a + 1] + m[2] * p[a + 2]) / size * 5)].join();
      if (!known.has(key)) known.set(key, known.size);
      faces[(start + i) / 3] = known.get(key);
    }
  });
  return faces;
}

/** For each class to thin: { faces, seen }, seen from anywhere on the race street. eyes: [[x, y, z], ...] */
async function lookFrom(dir, eyes, workers = 4) {
  const parts = await Promise.all(Array.from({ length: workers }, (_, i) => new Promise((done, fail) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { dir, eyes: eyes.filter((_, k) => k % workers === i) } });
    worker.once('message', done); worker.once('error', fail);
  })));
  return Object.fromEntries(Object.keys(parts[0]).map((cls) => [cls, parts.map((it) => it[cls]).reduce((a, b) => a.map((v, i) => v | b[i]))]));
}
async function shapesFor(dir) {
  const { list, load } = await openStreet(dir);
  return Object.entries(list.classes).filter(([cls]) => HIDES.test(cls) || THIN.test(cls)).map(([cls, { chunks }]) => {
    const { streams: { p }, index } = load(cls);
    return { cls, p, index, chunks, hides: HIDES.test(cls), both: BOTH.test(cls), faces: THIN.test(cls) ? facesOf(p, index, chunks) : null };
  });
}
if (!isMainThread) {
  const shapes = await shapesFor(workerData.dir), marks = seenFrom(shapes, workerData.eyes);
  parentPort.postMessage(Object.fromEntries(shapes.flatMap(({ cls, faces }, i) => (faces ? [[cls, marks[i]]] : []))));
}

/** Where a camera of the race can be: over the middle and both curbs, from five metres behind the first car to the end. */
export function eyesOf(points) {
  return points.filter((_, i) => i % 2 === 0).flatMap(([x, z, y, heading, left, right]) => [[0, 1.5], [-left, 2.8], [right, 2.8]].map(([side, up]) => [x + Math.cos(heading) * side, y + up, z + Math.sin(heading) * side]));
}

export async function thinStreet(dir, out, points) {
  const line = points.map(([x, z]) => [x, z]), seen = await lookFrom(dir, eyesOf(points));
  await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
  const { list, load } = await openStreet(dir), old = fs.readFileSync(`${dir}/street-shapes.bin`), result = structuredClone(list), blocks = [], report = {};
  let at = 0;
  const put = (bytes) => { const start = at, pad = (4 - bytes.length % 4) % 4; blocks.push(bytes, new Uint8Array(pad)); at += bytes.length + pad; return [start, bytes.length]; };
  const levelOf = new Map(), level0 = Object.entries(list.trees.kinds).map(([kind, levels]) => [kind, levels[0].leaves]), used = new Set(list.trees.places.map(([kind]) => (kind === '1' && list.trees.kinds['1.1'] ? '1.1' : kind))); // (street.js draws the fuller tall tree for both)
  for (const [kind, levels] of Object.entries(list.trees.kinds)) for (const [level, { bark, leaves }] of Object.entries(levels)) for (const [part, i] of [['bark', bark], ['leaves', leaves]]) levelOf.set(`${part}:${i}`, used.has(kind) ? level : null);
  for (const [cls, entry] of Object.entries(list.classes)) {
    const copy = result.classes[cls], tree = { treeBark: 'bark', treeLeaf: 'leaves' }[cls];
    if (!tree && !THIN.test(cls)) {
      for (const stream of Object.values(copy.streams)) stream.splice(2, 2, ...put(old.subarray(stream[2], stream[2] + stream[3])));
      copy.index.splice(1, 2, ...put(old.subarray(entry.index[1], entry.index[1] + entry.index[2]))); continue;
    }
    const { streams, index } = load(cls), p = streams.p, asBaked = cls === 'treeLeaf' ? p.slice() : null, kept = [], chunks = [];
    const faces = tree ? null : facesOf(p, index, entry.chunks);
    let left = 0;
    entry.chunks.forEach(([start, all, ...rest], piece) => {
      const first = kept.length, ids = index.subarray(start, start + all).filter((_, i) => !faces || seen[cls][faces[Math.floor((start + i) / 3)]] || throws(cls, rest, p, index, start + i - i % 3)), n = ids.length;
      left += n;
      let made = ids;
      if (tree) {
        const level = levelOf.get(`${tree}:${piece}`), how = TREE[level]?.[tree];
        if (level === null) made = ids.subarray(0, 3); // (no tree of this kind is drawn; every piece keeps its place in the list)
        else if (how && (tree === 'bark' || n / 3 > MOST_LEAVES)) made = tree === 'bark' ? thin(streams, ids, how) : fewerLeaves(p, [...ids], how);
      } else {
        const parts = partsOf(p, ids), boxes = new Map(), bands = new Map();
        for (let i = 0; i < n; i++) { const part = parts[Math.floor(i / 3)], x = p[ids[i] * 3], z = p[ids[i] * 3 + 2]; const b = boxes.get(part) ?? boxes.set(part, [1e9, 1e9, -1e9, -1e9]).get(part); b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], z); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], z); }
        for (const [part, box] of boxes) boxes.set(part, Math.floor(Math.log(Math.max(NEAR_M, nearest(line, ...box) - LANE_M)) / Math.log(STEP)));
        for (let i = 0; i < n; i++) { const band = boxes.get(parts[Math.floor(i / 3)]); if (!bands.has(band)) bands.set(band, []); bands.get(band).push(ids[i]); }
        made = [...bands].sort(([a], [b]) => a - b).flatMap(([band, list_]) => thin(streams, list_, PIXEL * STEP ** band));
      }
      for (const id of made) kept.push(id);
      if (kept.length > first || tree) chunks.push([first, kept.length - first, ...rest]);
    });
    if (cls === 'treeLeaf') for (const [kind, piece] of level0) { // (a crown of its own at the end of the list: its cards are larger, so its corners are new)
      const [start, n, ...rest] = entry.chunks[piece];
      if (!used.has(kind)) continue;
      const own = new Map(), first = kept.length, grown = [];
      for (const id of index.subarray(start, start + n)) { if (!own.has(id)) { own.set(id, own.size); grown.push(...asBaked.subarray(id * 3, id * 3 + 3)); } }
      const back = [...own.keys()], ids = fewerLeaves(grown, Array.from(index.subarray(start, start + n), (id) => own.get(id)), Math.min(1, SHADE * 3 / n), 1.15), base = streams.p.length / 3;
      for (const [key, [, items]] of Object.entries(entry.streams)) { const a = streams[key], b = new a.constructor(a.length + back.length * items); b.set(a); back.forEach((c, i) => { for (let d = 0; d < items; d++) b[a.length + i * items + d] = key === 'p' ? grown[i * 3 + d] : a[c * items + d]; }); streams[key] = b; }
      for (const id of ids) kept.push(base + id);
      result.trees.kinds[kind].shade = { bark: list.trees.kinds[kind][1]?.bark ?? list.trees.kinds[kind][0].bark, leaves: chunks.length };
      chunks.push([first, kept.length - first, ...rest]);
    }
    const place = new Int32Array(streams.p.length / 3).fill(-1), from = [];
    for (let i = 0; i < kept.length; i++) { const c = kept[i]; if (place[c] < 0) { place[c] = from.length; from.push(c); } kept[i] = place[c]; }
    Object.assign(copy, { corners: from.length, chunks });
    for (const [key, [type, items]] of Object.entries(entry.streams)) {
      const a = streams[key], b = new a.constructor(from.length * items);
      from.forEach((c, i) => { for (let d = 0; d < items; d++) b[i * items + d] = a[c * items + d]; });
      copy.streams[key] = [type, items, ...put(MeshoptEncoder.encodeVertexBuffer(new Uint8Array(b.buffer), from.length, items * a.BYTES_PER_ELEMENT))];
    }
    const wide = from.length > 65535, ids = wide ? Uint32Array.from(kept) : Uint16Array.from(kept);
    copy.index = [ids.length, ...put(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(ids.buffer), ids.length, wide ? 4 : 2))];
    report[cls] = [entry.index[0] / 3, left / 3, kept.length / 3];
  }
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(`${out}/street-shapes.bin`, Buffer.concat(blocks)); fs.writeFileSync(`${out}/street-list.json`, JSON.stringify(result)); fs.copyFileSync(`${dir}/street-pictures.bin`, `${out}/street-pictures.bin`);
  return { report, file: [old.length / 1e6, at / 1e6] };
}

if (isMainThread && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, out] = process.argv.slice(2);
  if (!dir || !out || path.resolve(dir) === path.resolve(out)) throw new Error('usage: phone-thin.mjs STREET_DIR OUT_DIR (another folder)');
  const { points } = JSON.parse(fs.readFileSync(new URL('../../waterfront/phone-race/data/route.json', import.meta.url)));
  const { report, file } = await thinStreet(dir, out, points);
  console.log(Object.entries(report).map(([cls, counts]) => `${cls} ${counts.join(' -> ')}`).join(', ') + `; file ${file.map((v) => v.toFixed(1)).join(' -> ')} MB`);
}
