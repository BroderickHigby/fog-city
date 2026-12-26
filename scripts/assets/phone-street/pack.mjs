#!/usr/bin/env node
// Bake, step 3: packs the kept triangles and their pictures into the three files of the small race.
//
//   node --max-old-space-size=9000 scripts/assets/phone-street/pack.mjs CAPTURE CUT STREET        (40 seconds, needs python3 with Pillow)
//
// Writes STREET/street-list.json (what is where), street-shapes.bin and street-pictures.bin. waterfront/phone-race/street.js reads them.
// The race street itself has a road of its own (looks/road.js), and new pieces stand in for some houses and things (looks/): the city's stay out.
import fs from 'node:fs';
import { readCapture, shapeOf, treeOf, WALL_STREAMS } from './capture-read.mjs';
import { NOW } from '../phone-course.mjs';
import { COURSE, fromCourse, RACE } from './course.mjs';
import { offTheRoad } from './off-the-road.mjs';
import { createCorners } from './pack-corners.mjs';
import { packPictures } from './pack-pictures.mjs';
import { finder } from '../../../waterfront/phone-race/looks/road-shape.mjs';
import { replaced } from '../../../waterfront/phone-race/looks/fronts-kit.mjs';
import { meshGroundHeight } from '../../../src/sim/world.ts';

const [from, cut, to] = process.argv.slice(2);
if (!from || !cut || !to) throw Error('usage: pack.mjs CAPTURE CUT STREET');
const began = Date.now(), say = (...words) => console.log(((Date.now() - began) / 1000).toFixed(0).padStart(5), ...words), MB = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;
fs.mkdirSync(to, { recursive: true });

const capture = readCapture(from), seen = JSON.parse(fs.readFileSync(`${cut}/seen.json`)), file = fs.readFileSync(`${cut}/seen.bin`), all = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), { n } = seen; let at = 0;
const next = (Kind, length) => { const block = new Kind(all, at, length); at += length * 4; return block; };
const partOf = next(Uint32Array, n), pos = next(Float32Array, n * 9), nor = next(Float32Array, n * 9), uv = next(Float32Array, n * 6), col = next(Float32Array, n * 12), walls = WALL_STREAMS.map(() => next(Float32Array, seen.building * 12)), lo = next(Uint32Array, n), hi = next(Uint32Array, n);
const partAt = (t) => seen.parts[partOf[t]], materialAt = (t) => capture.materials.get(partAt(t).mat);
say(n, 'triangles');

// --- what the race draws by itself ---
const gone = new Uint8Array(n), count = () => gone.reduce((sum, it) => sum + it, 0);
for (let t = 0; t < n; t++) {
  const { cls } = partAt(t);
  if (/^(building|kit|glass|over|far|leaf)$/.test(cls) && [0, 3, 6].every((k) => replaced(pos[9 * t + k], pos[9 * t + k + 1], pos[9 * t + k + 2], cls === 'kit' ? 'solid' : cls))) gone[t] = 1;
}
say(count(), 'of them have a new piece in their place');
if (NOW.out) { const before = count(); for (let t = 0; t < n; t++) if (NOW.out.test(partAt(t).name)) gone[t] = 1; say(count() - before, 'stay out by their name'); }
// The city's road, paint and patches between the curbs go. What reaches in from outside lies below the new road.
const nearCourse = finder(COURSE), EDGE = .12, INSIDE = .3;
/** How far a place lies inside the curbs (metres, below 0 outside), or null beyond the ends of the course. */
function insideCurbs(x, z) {
  const place = nearCourse(x, z);
  if (!place || place.s < .01 || place.s > COURSE.length - .01) return null;
  const i = Math.min(COURSE.points.length - 2, Math.max(0, Math.floor(place.s / COURSE.step))), more = place.s / COURSE.step - i, [left, right] = [4, 5].map((k) => COURSE.points[i][k] + (COURSE.points[i + 1][k] - COURSE.points[i][k]) * more);
  return Math.min(place.lat + left, right - place.lat);
}
function onRoad(o) {
  const [x, y, z] = [pos[o], pos[o + 1], pos[o + 2]], within = insideCurbs(x, z);
  if (within === null || within < -EDGE) return null;
  const ground = meshGroundHeight(RACE.world, x, z);
  return y < ground + .6 ? { ground, inside: within > INSIDE } : null;
}
const before = count(); let lowered = 0;
for (let t = 0; t < n; t++) {
  if (!['road', 'roadUv', 'over', 'decal', 'ground'].includes(partAt(t).cls)) continue;
  const corners = [0, 3, 6].map((k) => 9 * t + k), on = corners.map(onRoad);
  if (on.every(Boolean)) gone[t] = 1;
  else corners.forEach((o, k) => { if (on[k]?.inside && pos[o + 1] > on[k].ground + .1) { pos[o + 1] = on[k].ground + .1; lowered++; } });
}
say(count() - before, 'lie on the race street,', lowered, 'corners are lower now');
// Where the race has the whole street, nothing stands between the curbs: whole things go, and of what was joined to one long shape what lies there.
const between = (x, z) => insideCurbs(x, z) > INSIDE, standing = NOW.whole ? seen.trees.filter(({ m }) => !between(m[12], m[14])) : seen.trees;
if (NOW.whole) {
  const LOW = 2, FOOT = .6, things = new Map(), each = (t, use) => { for (const o of [9 * t, 9 * t + 3, 9 * t + 6]) use(pos[o], pos[o + 1], pos[o + 2]); }, before = count();
  for (let t = 0; t < n; t++) {
    if (!/^(kit|leaf|far|glass)$/.test(partAt(t).cls)) continue;
    if (!things.has(partOf[t])) things.set(partOf[t], { part: partOf[t], lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9], sum: [0, 0, 0] });
    const it = things.get(partOf[t]); each(t, (...p) => p.forEach((v, k) => { it.lo[k] = Math.min(it.lo[k], v); it.hi[k] = Math.max(it.hi[k], v); }));
  }
  for (let t = 0; t < n; t++) { const it = things.get(partOf[t]); if (it) each(t, (x, y, z) => { if (y < it.lo[1] + FOOT) [x, z, 1].forEach((v, k) => { it.sum[k] += v; }); }); }
  const list = [...things.values()]; for (const it of list) { it.foot = [it.sum[0] / it.sum[2], it.sum[1] / it.sum[2]]; it.up = it.lo[1] - meshGroundHeight(RACE.world, ...it.foot); }
  const { off, long } = offTheRoad(list, between), away = new Set([...off].map((i) => list[i].part)), joined = new Set([...long].map((i) => list[i].part));
  for (let t = 0; t < n; t++) { if (away.has(partOf[t])) gone[t] = 1; else if (joined.has(partOf[t])) { let on = true; each(t, (x, y, z) => { on &&= between(x, z) && y < meshGroundHeight(RACE.world, x, z) + LOW; }); if (on) gone[t] = 1; } }
  say(off.size, 'things stood on the race street,', seen.trees.length - standing.length, 'trees;', count() - before, 'triangles');
}

// --- the pictures, by how much of the view they cover ---
const KIT = new Set(['kit', 'over', 'decal', 'leaf', 'glass']), shows = { colors: new Map(), bumps: new Map() };
const show = ({ maps }, much) => { for (const [list, id] of [[shows.colors, maps.map], [shows.bumps, maps.normalMap]]) if (id) list.set(id, (list.get(id) ?? 0) + much); };
function areaOf(t) {
  const o = 9 * t, [ax, ay, az, bx, by, bz] = [3, 4, 5, 6, 7, 8].map((k) => pos[o + k] - pos[o + k % 3]);
  return Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) / 2;
}
for (let t = 0; t < n; t++) if (!gone[t] && KIT.has(partAt(t).cls) && partAt(t).uv) { const m = materialAt(t); if (m.maps.map || m.maps.normalMap) show(m, areaOf(t) / Math.max(8, fromCourse(pos[9 * t], pos[9 * t + 2])) ** 2 * 64); }
const kinds = new Set(standing.map((tree) => tree.kind)), treeShapes = capture.shapes.flatMap((head) => {
  const { kind, lod, part } = treeOf(head, capture.materials) ?? {};
  return lod && kinds.has(kind) ? [{ head, kind, lod, part, m: capture.materials.get(head.mats[0]) }] : [];
});
for (const { m } of treeShapes) show(m, 500);
const pictures = packPictures(capture, shows, [...new Set([...seen.parts.map((it) => it.mat), ...treeShapes.map(({ m }) => m.id)])].map((id) => capture.materials.get(id)), `${to}/layers`);
say('pictures', JSON.stringify(pictures.counts));

// --- the corners ---
const clamp = (v, least = 0) => Math.min(1, Math.max(least, v)), byte = (v) => Math.round(clamp(v) * 255), signed = (v) => Math.round(clamp(v, -1) * 127);
const tone = (v) => { const light = clamp(v); return byte(light <= .0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - .055); }; // (light as a picture's number)
const classes = new Map(), cornersOf = (cls) => { if (!classes.has(cls)) classes.set(cls, createCorners(cls)); return classes.get(cls); };
/** A corner of the kit: `look` is what pictures.dress says about its triangle, k its place in it. */
const kitCorner = (look, k, place, normal, alpha, leastRough) => ({
  p: place, nr: normal.map(signed), c: [...look.colors.slice(4 * k, 4 * k + 3).map(tone), alpha], m: [look.layer, look.bump, byte(Math.max(leastRough, look.rough)), byte(look.metal)], uv: look.uv.slice(2 * k, 2 * k + 2),
});

// One chunk: a class in a square of 100 m beside the course, or of 800 m farther away. near: 1 close to the course (it throws a shadow),
// 2 the same but a tower (its shadow would lie over the whole street), 0 far.
const highest = new Float32Array(seen.parts.length).fill(-1e9), houseOf = new Int32Array(n); let houses = 0;
for (let t = 0; t < n; t++) { for (const k of [1, 4, 7]) highest[partOf[t]] = Math.max(highest[partOf[t]], pos[9 * t + k]); houseOf[t] = partAt(t).cls === 'building' ? houses++ : -1; }
const chunkOf = Array.from({ length: n }, (_, t) => {
  const { cls, side } = partAt(t), middle = (a) => (pos[9 * t + a] + pos[9 * t + a + 3] + pos[9 * t + a + 6]) / 3, x = middle(0), z = middle(2), close = fromCourse(x, z) < 200, cell = close ? 100 : 800;
  return `${cls === 'kit' ? (side === 2 ? 'solid2' : 'solid') : cls}|${close ? (highest[partOf[t]] > 34 ? 't' : 'n') : 'f'}${Math.floor(x / cell)},${Math.floor(z / cell)}`;
});
const order = Array.from({ length: n }, (_, t) => t).filter((t) => !gone[t]).sort((a, b) => (chunkOf[a] < chunkOf[b] ? -1 : chunkOf[a] > chunkOf[b] ? 1 : a - b)), MOST = 40000;
for (let start = 0, end; start < order.length; start = end) {
  const chunk = chunkOf[order[start]], [cls, where] = chunk.split('|'), corners = cornersOf(cls); let seenLo = 0, seenHi = 0; corners.begin();
  for (end = start; end < order.length && chunkOf[order[end]] === chunk && end - start < MOST; end++) {
    const t = order[end], kit = KIT.has(partAt(t).cls), colors = Array.from(col.subarray(12 * t, 12 * t + 12)), look = kit ? pictures.dress(materialAt(t), partAt(t).uv ? uv.subarray(6 * t, 6 * t + 6) : null, colors) : null;
    seenLo |= lo[t]; seenHi |= hi[t];
    for (let k = 0; k < 3; k++) {
      const o = 9 * t + 3 * k, place = pos.subarray(o, o + 3), normal = Array.from(nor.subarray(o, o + 3));
      if (kit) { corners.corner(kitCorner(look, k, place, normal, byte(look.colors[4 * k + 3]), .05)); continue; }
      const wall = (i) => walls[i].subarray(12 * houseOf[t] + 4 * k, 12 * houseOf[t] + 4 * k + 4), values = { p: place, nr: normal.map(signed), c: colors.slice(4 * k, 4 * k + 4).map(byte), uv: uv.subarray(6 * t + 2 * k, 6 * t + 2 * k + 2) };
      if (cls === 'building') Object.assign(values, { fa: Array.from(wall(0), byte), bu: wall(1), fr: Array.from(wall(2), byte), gr: Array.from(wall(3), byte) });
      corners.corner(values);
    }
  }
  corners.end({ lo: seenLo >>> 0, hi: seenHi >>> 0, near: { n: 1, t: 2, f: 0 }[where[0]] });
}
// Trees: each form once, and the places where it stands.
const trees = { kinds: {}, places: standing.map(({ kind, m, c, lo: a, hi: b }) => [kind, a, b, c ?? null, ...[0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14].map((i) => +m[i].toFixed(4))]) };
for (const { head, kind, lod, part, m } of treeShapes) {
  const { index, a } = shapeOf(capture, head), corners = cornersOf(part === 'bark' ? 'treeBark' : 'treeLeaf'), length = index?.length ?? a.position.count, wide = a.color?.size, color = m.color ?? [1, 1, 1], of = ({ data }, i, items) => Array.from(data.subarray(items * i, items * i + items));
  corners.begin();
  for (let q = 0; q + 2 < length; q += 3) {
    const ids = [0, 1, 2].map((k) => (index ? index[q + k] : q + k));
    const look = pictures.dress(m, a.uv ? ids.flatMap((i) => of(a.uv, i, 2)) : null, ids.flatMap((i) => [...color.map((c, k) => (m.vc && wide ? a.color.data[wide * i + k] : 1) * c), 1]));
    ids.forEach((i, k) => corners.corner(kitCorner(look, k, of(a.position, i, 3), of(a.normal, i, 3), 255, 0)));
  }
  ((trees.kinds[kind] ??= {})[lod] ??= {})[part] = corners.end({ lo: 0, hi: 0, near: 1 });
}
for (const [cls, it] of classes) say(cls, it.triangles, 'triangles,', it.count, 'corners,', it.chunks.length, 'chunks,', MB(it.bytes));

// --- the files ---
const blocks = []; let length = 0;
const put = (bytes) => { const start = length, rest = (4 - bytes.length % 4) % 4; blocks.push(Buffer.from(bytes), Buffer.alloc(rest)); length += bytes.length + rest; return [start, bytes.length]; };
const list = { version: 1, bin: seen.bin, classes: Object.fromEntries([...classes].map(([cls, it]) => [cls, it.entry(put)])), trees }, { bytes, list: layers } = pictures.file();
fs.writeFileSync(`${to}/street-shapes.bin`, Buffer.concat(blocks)); fs.writeFileSync(`${to}/street-pictures.bin`, bytes);
fs.writeFileSync(`${to}/street-list.json`, JSON.stringify({ ...list, pictures: layers }));
fs.rmSync(`${to}/layers`, { recursive: true });
say('shapes', MB(length), 'pictures', MB(bytes.length));
