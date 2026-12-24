// Stores the packed street for the website, where a visitor waits for every byte of it: the same street in half the size and
// in two parts. The app keeps the one part that it reads from its own disk.
//  - Places and picture places become whole numbers of small steps, and corners in one place share it. The newer vertex code
//    stores those in less than half the bytes, and street.js turns them back on the page. Nothing moves by more than a millimeter.
//  - The first part holds what the title view shows: the pieces and the trees that can be seen from the start. Close-up
//    trees and everything else come while the title shows.
//  - A picture that is only a few points high from the start is small in the first part, and comes whole with the second.
//    node scripts/assets/phone-street-web.mjs STREET_DIR STREET_DIR/web        (needs python3 with Pillow for the small pictures)
// waterfront/phone-race/build.mjs --web takes the finished files from there. Make them again after every new street: they
// carry the mark of the street they were made from, and the build stops when it is another one.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptEncoder } from 'meshoptimizer';
import { openStreet } from './phone-street-file.mjs';
import { pictureOf } from './phone-street-pictures.mjs';

/** Meters, and parts of a picture. */
export const STEPS = Object.freeze({ p: 1 / 512, uv: 1 / 4096 });
/** So many 85 m stretches of the route, from its beginning, are in the first part. The street shows the stretch of the car and its two neighbors. */
export const FIRST = 2;
/** The largest picture that a visitor's screen shows of one meter, one meter away (2,100 points high, 56 degrees), and how far the first camera may stand from the start. */
const LENS = 2000, AROUND_M = 20, SMALLEST = 32;
export const WEB_FILES = Object.freeze(['street-list.json', 'street-more-list.json', 'street-more-pictures.bin', 'street-more-shapes.bin', 'street-pictures.bin', 'street-shapes.bin']);
const B = 129; // (kit-material.js: 0 no picture, 1 to 128 the large stack, from 129 the small one; the second number is the bumps)

const bytesOf = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
const encode = (array, corners) => MeshoptEncoder.encodeVertexBufferLevel(bytesOf(array), corners, array.byteLength / corners, 3, 1);

/** The pieces `take` of a class with only their own corners, in the order of their use: { chunks, corners, index, streams }. */
export function cutPieces({ streams, index }, take, items) {
  const to = new Map(), order = [], own = [], chunks = [];
  for (const [start, count, ...rest] of take) {
    chunks.push([own.length, count, ...rest]);
    for (let i = start; i < start + count; i++) { const v = index[i]; if (!to.has(v)) { to.set(v, order.length); order.push(v); } own.push(to.get(v)); }
  }
  const cut = Object.fromEntries(Object.entries(streams).map(([key, from]) => {
    const n = items[key], out = new from.constructor(order.length * n);
    order.forEach((v, i) => { for (let d = 0; d < n; d++) out[i * n + d] = from[v * n + d]; });
    return [key, out];
  }));
  return { chunks, corners: order.length, index: own, streams: cut };
}

/** Trees that street.js draws with another kind's shapes wear that kind here, and shapes that no tree wears are left out. */
function wornTrees(trees) {
  const kindOf = (kind) => (kind === '1' && trees.kinds['1.1'] ? '1.1' : kind), places = trees.places.map(([kind, ...rest]) => [kindOf(kind), ...rest]), worn = new Set(places.map(([kind]) => kind));
  return { ...trees, places, kinds: Object.fromEntries(Object.entries(trees.kinds).filter(([kind]) => worn.has(kind))) };
}

/**
 * Every place once, in the order of the corners, and for each corner the number of its place: { places, which }.
 * `whole`: three whole numbers for each corner.
 */
export function placesOnce(whole) {
  const known = new Map(), places = [], which = new Uint32Array(whole.length / 3);
  for (let i = 0; i < which.length; i++) {
    const a = whole[i * 3], b = whole[i * 3 + 1], c = whole[i * 3 + 2], key = `${a},${b},${c}`;
    let at = known.get(key);
    if (at === undefined) { known.set(key, at = places.length / 3); places.push(a, b, c); }
    which[i] = at;
  }
  return { places: Int32Array.from(places), which };
}

/**
 * How many points of a layer the title view can show, for every layer that these triangles wear: { a: Map, b: Map, n: Map }.
 * A triangle that is `d` meters away shows one meter as LENS / d points; the picture's longest side on it says how many meters
 * the whole picture is.
 */
export function pointsSeen({ streams: { p, uv, m }, index }, eye, seen = { a: new Map(), b: new Map(), n: new Map() }) {
  for (let i = 0; i < index.length; i += 3) {
    const v = [index[i], index[i + 1], index[i + 2]], at = (k, d) => p[v[k] * 3 + d], ut = (k, d) => uv[v[k] * 2 + d];
    const e = [1, 2].map((k) => [0, 1, 2].map((d) => at(k, d) - at(0, d))), f = [1, 2].map((k) => [ut(k, 0) - ut(0, 0), ut(k, 1) - ut(0, 1)]), area = f[0][0] * f[1][1] - f[0][1] * f[1][0];
    if (Math.abs(area) < 1e-12) continue; // (one point of the picture on the whole triangle)
    const du = [0, 1, 2].map((d) => (e[0][d] * f[1][1] - e[1][d] * f[0][1]) / area), dv = [0, 1, 2].map((d) => (e[1][d] * f[0][0] - e[0][d] * f[1][0]) / area), dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
    const uu = dot(du, du), vv = dot(dv, dv), side = Math.sqrt((uu + vv + Math.hypot(uu - vv, 2 * dot(du, dv))) / 2); // (meters that the whole picture is long, at most)
    const d = Math.max(1, Math.min(...[0, 1, 2].map((k) => Math.hypot(at(k, 0) - eye.x, at(k, 2) - eye.z))) - Math.max(...e.map((it) => Math.hypot(...it))) - AROUND_M), points = side * LENS / d;
    for (const channel of [0, 1]) { const layer = pictureOf(m[v[0] * 4 + channel], channel); if (layer) seen[layer[0]].set(layer[1], Math.max(seen[layer[0]].get(layer[1]) ?? 0, points)); }
  }
  return seen;
}

/** Small copies of WebP pictures: [[bytes, points a side]] to [bytes]. */
function smaller(list) {
  if (!list.length) return [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-pictures-')), code = `
import sys
from PIL import Image
for i, px in enumerate(sys.argv[2:]):
    im = Image.open(f'{sys.argv[1]}/{i}.webp'); im.load()
    # (leaves and cut-outs: a clear point has no say in the color beside it)
    im = im.convert('RGBa' if im.mode == 'RGBA' else 'RGB').resize((int(px), int(px)), Image.BOX)
    (im.convert('RGBA') if im.mode == 'RGBa' else im).save(f'{sys.argv[1]}/{i}-small.webp', 'WEBP', quality=92, method=6, exact=True)`;
  try {
    list.forEach(([bytes], i) => fs.writeFileSync(`${dir}/${i}.webp`, bytes));
    execFileSync('python3', ['-I', '-c', code, dir, ...list.map(([, px]) => String(px))]);
    return list.map((_, i) => fs.readFileSync(`${dir}/${i}-small.webp`));
  } finally { fs.rmSync(dir, { recursive: true }); }
}

/** Writes the two parts. eye: where the race starts ({ x, z }), or null: every picture is whole in the first part. Returns their sizes. */
export async function forTheWeb(dir, out, { first = FIRST, eye = null } = {}) {
  await MeshoptEncoder.ready;
  const { list, load } = await openStreet(dir), pictures = fs.readFileSync(`${dir}/street-pictures.bin`), trees = wornTrees(list.trees), ahead = (bits) => ((bits & ((1 << first) - 1)) >>> 0) !== 0; // (the first 32 stretches are the bits of this number)
  // Tree shapes: first those for the distance, then those for close up. Old number -> new number.
  const shapes = { treeBark: new Map(), treeLeaf: new Map() }, classOf = (part) => (part === 'bark' ? 'treeBark' : 'treeLeaf'), far = {};
  for (const close of [false, true]) {
    for (const kind of Object.values(trees.kinds)) for (const [lod, parts] of Object.entries(kind)) if ((lod === '2') === close) for (const [part, i] of Object.entries(parts)) { const to = shapes[classOf(part)]; if (i >= 0 && !to.has(i)) to.set(i, to.size); }
    if (!close) for (const cls in shapes) far[cls] = shapes[cls].size;
  }

  // Every class in two parts, and the pictures that each part wears.
  const cut = [{}, {}], worn = [{ a: new Set(), b: new Set(), n: new Set() }, { a: new Set(), b: new Set(), n: new Set() }], seen = { a: new Map(), b: new Map(), n: new Map() };
  for (const [cls, entry] of Object.entries(list.classes)) {
    const shape = load(cls), items = Object.fromEntries(Object.entries(entry.streams).map(([key, [, n]]) => [key, n])), order = shapes[cls] && [...shapes[cls].keys()].map((i) => entry.chunks[i]);
    const takes = order ? [order.slice(0, far[cls]), order.slice(far[cls])] : [entry.chunks.filter((it) => ahead(it[8])), entry.chunks.filter((it) => !ahead(it[8]))];
    takes.forEach((take, i) => {
      if (!take.length) return;
      const part = cut[i][cls] = cutPieces(shape, take, items), { m } = part.streams;
      if (m) for (const v of part.index) for (const channel of [0, 1]) { const at = pictureOf(m[v * 4 + channel], channel); if (at) worn[i][at[0]].add(at[1]); }
      if (m && i === 0 && !order) pointsSeen(part, eye ?? { x: Infinity, z: 0 }, seen);
    });
  }
  if (cut[0].treeLeaf) for (const cls of ['treeBark', 'treeLeaf']) { const { streams: { m }, index } = cut[0][cls]; for (const v of index) for (const channel of [0, 1]) { const at = pictureOf(m[v * 4 + channel], channel); if (at) seen[at[0]].set(at[1], Infinity); } } // (trees are small shapes with places of their own: their pictures stay whole)
  // The layers of a stack: first those that are whole in the first part, then those that are small there, then the others.
  const layers = {}, to = {}, small = {};
  for (const stack of ['a', 'b', 'n']) {
    const { px } = list.pictures[stack], sizeOf = (layer) => { let size = SMALLEST; while (size < (eye ? seen[stack].get(layer) ?? 0 : Infinity) && size < px) size *= 2; return size; }, early = [...worn[0][stack]].sort((a, b) => a - b), late = [...worn[1][stack]].filter((layer) => !worn[0][stack].has(layer)).sort((a, b) => a - b);
    const whole = early.filter((layer) => sizeOf(layer) >= px), rest = early.filter((layer) => sizeOf(layer) < px);
    layers[stack] = [whole, [...rest, ...late]]; small[stack] = rest.map((layer) => [layer, sizeOf(layer)]); to[stack] = new Map([...whole, ...rest, ...late].map((layer, i) => [layer, i]));
  }
  const pictureAt = (stack, layer) => { const [from, length] = list.pictures[stack].layers[layer]; return pictures.subarray(from, from + length); };
  const copies = smaller(['a', 'b', 'n'].flatMap((stack) => small[stack].map(([layer, px]) => [pictureAt(stack, layer), px])));

  fs.mkdirSync(out, { recursive: true });
  const names = ['street', 'street-more'], sizes = [], numbers = (kind, lods) => Object.fromEntries(Object.entries(kind).filter(([lod]) => lods.includes(lod)).map(([lod, parts]) => [lod, Object.fromEntries(Object.entries(parts).map(([part, k]) => [part, k < 0 ? k : shapes[classOf(part)].get(k)]))]));
  cut.forEach((classes, i) => {
    const blocks = []; let at = 0;
    const put = (bytes) => { const pad = (4 - bytes.length % 4) % 4, start = at; blocks.push(bytes, new Uint8Array(pad)); at += bytes.length + pad; return [start, bytes.length]; };
    const result = { version: list.version, of: markOf(dir), bin: list.bin, classes: {}, pictures: {} };
    for (const [cls, { chunks, corners, index, streams }] of Object.entries(classes)) {
      const { m } = streams;
      if (m) for (let k = 0; k < m.length; k++) { const old = k % 4 < 2 && pictureOf(m[k], k % 4); if (old) m[k] = to[old[0]].get(old[1]) + (old[0] === 'b' ? B : 1); }
      const wide = corners > 65535, stored = Object.entries(streams).map(([key, array]) => {
        const [type, items] = list.classes[cls].streams[key], step = type === 'f' ? STEPS[key] : undefined;
        if (!step) return [key, [type, items, ...put(encode(array, corners))]];
        const whole = Int32Array.from(array, (v) => Math.round(v / step));
        if (key !== 'p') return [key, ['i', items, ...put(encode(whole, corners)), step]];
        const { places, which } = placesOnce(whole);
        return [key, ['i', items, ...put(encode(places, places.length / 3)), step, places.length / 3, ...put(MeshoptEncoder.encodeIndexSequence(bytesOf(which), corners, 4))]];
      });
      result.classes[cls] = { corners, streams: Object.fromEntries(stored), index: [index.length, ...put(MeshoptEncoder.encodeIndexBuffer(bytesOf(wide ? new Uint32Array(index) : new Uint16Array(index)), index.length, wide ? 4 : 2))], chunks };
    }
    const kept = []; let end = 0;
    const keep = (bytes) => { kept.push(bytes); end += bytes.length; return [end - bytes.length, bytes.length]; };
    for (const stack of ['a', 'b', 'n']) {
      const mine = layers[stack][i].map((layer) => keep(pictureAt(stack, layer)));
      if (i === 0) for (const [, px] of small[stack]) mine.push([...keep(copies.shift()), px]);
      result.pictures[stack] = { px: list.pictures[stack].px, all: to[stack].size, from: i ? layers[stack][0].length : 0, layers: mine };
    }
    result.trees = { ...trees, places: trees.places.filter(([, lo]) => i || ahead(lo)), kinds: Object.fromEntries(Object.entries(trees.kinds).map(([name, kind]) => [name, numbers(kind, i ? ['0', '1', '2', 'shade'] : ['0', '1', 'shade'])])) };
    if (i === 0) result.more = names[1];
    fs.writeFileSync(`${out}/${names[i]}-shapes.bin`, Buffer.concat(blocks)); fs.writeFileSync(`${out}/${names[i]}-pictures.bin`, Buffer.concat(kept)); fs.writeFileSync(`${out}/${names[i]}-list.json`, JSON.stringify(result));
    sizes.push({ shapes: at, pictures: end, small: i ? 0 : ['a', 'b', 'n'].reduce((sum, stack) => sum + small[stack].length, 0) });
  });
  return sizes;
}

/** The mark of a street: it changes with any of its bytes. */
const markOf = (dir) => createHash('sha256').update(fs.readFileSync(`${dir}/street-list.json`)).update(fs.readFileSync(`${dir}/street-shapes.bin`)).update(fs.readFileSync(`${dir}/street-pictures.bin`)).digest('hex').slice(0, 16);

/** Is the website's street in `web` finished, and made from the street in `dir`? (Without that street beside it, it is taken as it is.) */
export function isReady(dir, web) {
  if (!WEB_FILES.every((name) => fs.existsSync(`${web}/${name}`))) return false;
  if (fs.existsSync(`${dir}/street-shapes.bin`) && JSON.parse(fs.readFileSync(`${web}/street-list.json`)).of !== markOf(dir)) throw new Error(`${web} was made from another street: node scripts/assets/phone-street-web.mjs ${dir} ${web}`);
  return true;
}

/** Where the race starts. */
export const startOfRace = () => JSON.parse(fs.readFileSync(new URL('../../waterfront/phone-race/data/route.json', import.meta.url))).start;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, out] = process.argv.slice(2);
  if (!dir || !out || path.resolve(dir) === path.resolve(out)) throw new Error('usage: phone-street-web.mjs STREET_DIR OUT_DIR (another folder)');
  const [now, later] = await forTheWeb(dir, out, { eye: startOfRace() }), mb = (n) => (n / 1e6).toFixed(2);
  console.log(`first part ${mb(now.shapes)} MB of shapes and ${mb(now.pictures)} MB of pictures (${now.small} of them small), the rest ${mb(later.shapes)} and ${mb(later.pictures)} MB`);
}
