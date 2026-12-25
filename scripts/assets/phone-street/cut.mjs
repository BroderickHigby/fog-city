#!/usr/bin/env node
// Bake, step 2: of all captured triangles, keeps those that one can see from the road.
//
//   node --max-old-space-size=9000 scripts/assets/phone-street/cut.mjs CAPTURE CUT        (4 minutes)
//
// Writes CUT/seen.json (parts, trees) and CUT/seen.bin: for each kept triangle its part, places, normals, places in the
// picture, colors, for a house the four wall streams, and which stretches of the course see it (lo, hi: one bit a stretch).
import fs from 'node:fs';
import { flatNormal, readCapture, shapeOf, streetOf, WALL_STREAMS } from './capture-read.mjs';
import { COURSE } from './course.mjs';
import { seenFrom } from './seen-from-road.mjs';

/** Metres of the course in one stretch: the race draws a triangle only on the stretches that see it. */
const STRETCH = 85, CELL = 128, TREES = 260; // (TREES: metres from the course)
const [from, to] = process.argv.slice(2);
if (!from || !to) throw Error('usage: cut.mjs CAPTURE CUT');
fs.mkdirSync(to, { recursive: true });
const began = Date.now(), say = (...words) => console.log(((Date.now() - began) / 1000).toFixed(0).padStart(5), ...words);
const capture = readCapture(from), { parts, trees, stands, n } = streetOf(capture, { say });
say(n, 'triangles in', parts.length, 'parts');

// A tree that nobody sees goes too. Its light form stands in here, each tree at its place.
const stand = [], forms = new Map();
for (const [kind, lods] of trees) {
  const light = lods[1] ?? lods[0]; if (!light) continue;
  forms.set(kind, [light.bark, light.leaves].filter(Boolean).map((head) => shapeOf(capture, head)));
  const every = stands.get(kind), there = new Set();
  for (const { id } of every ?? [light.bark ?? light.leaves]) for (const it of capture.places[id] ?? []) {
    const place = `${it.m[12].toFixed(1)},${it.m[14].toFixed(1)}`;
    if (it.n >= TREES || (every && there.has(place))) continue;
    there.add(place); stand.push({ kind, m: it.m, c: it.c, n: it.n });
  }
}
const cornersOf = (shape) => shape.index?.length ?? shape.a.position.count, ofTrees = stand.reduce((sum, tree) => sum + forms.get(tree.kind).reduce((all, shape) => all + cornersOf(shape) / 3, 0), 0);
say(stand.length, 'trees with', ofTrees, 'triangles');

// owner: the part, or -1 - the tree; inside: which triangle of it; group: how it is drawn (seen-from-road.mjs)
const total = n + ofTrees, places = new Float32Array(total * 9), owner = new Int32Array(total), inside = new Int32Array(total), group = new Uint8Array(total); let at = 0;
parts.forEach((it, i) => {
  places.set(it.pos, at * 9);
  const how = ['glass', 'leaf', 'decal', 'over'].includes(it.cls) ? 2 : it.side === 2 ? 1 : 0;
  for (let t = 0; t < it.nt; t++, at++) { owner[at] = i; inside[at] = t; group[at] = how; }
});
stand.forEach(({ kind, m }, i) => { for (const shape of forms.get(kind)) {
  const p = shape.a.position.data, corners = cornersOf(shape);
  for (let k = 0; k < corners; k++) {
    const j = shape.index ? shape.index[k] : k, x = p[3 * j], y = p[3 * j + 1], z = p[3 * j + 2], o = at * 9 + (k % 3) * 3;
    places[o] = m[0] * x + m[4] * y + m[8] * z + m[12]; places[o + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]; places[o + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    if (k % 3 === 2) { owner[at] = -1 - i; group[at] = 2; at++; }
  }
} });

// The drawing goes by group and by cells of the ground.
const key = Float64Array.from({ length: total }, (_, i) => { const o = 9 * i, cell = (a) => Math.floor((places[o + a] + places[o + a + 3] + places[o + a + 6]) / 3 / CELL) + 2000; return group[i] * 1e8 + cell(0) * 1e4 + cell(2); });
const order = Uint32Array.from({ length: total }, (_, i) => i).sort((a, b) => key[a] - key[b]), sorted = new Float32Array(total * 9), cells = [];
for (let i = 0; i < total; i++) {
  const s = order[i]; let cell = cells.at(-1); sorted.set(places.subarray(9 * s, 9 * s + 9), 9 * i);
  if (!cell || cell.key !== key[s] || cell.count >= 60000) cells.push(cell = { key: key[s], group: group[s], start: i, count: 0, box: [1e9, 1e9, 1e9, -1e9, -1e9, -1e9] });
  cell.count++;
  for (let q = 0; q < 9; q++) { const v = sorted[9 * i + q], c = q % 3; if (v < cell.box[c]) cell.box[c] = v; if (v > cell.box[3 + c]) cell.box[3 + c] = v; }
}
// Where the camera can be: every 5 m, in turn in the middle, at the left and at the right, a little above the car. Each eighth sees the whole city.
const eyes = COURSE.points.map(([x, z, y, heading, left, right], i) => {
  const side = [0, -(left + 1.5), right + 1.5][i % 3];
  return [x + Math.cos(heading) * side, y + [2.7, 1.7, 3.4, 2.2][i % 4], z + Math.sin(heading) * side, Math.min(63, Math.floor(i * COURSE.step / STRETCH)), i % 8 === 0 ? 1 : 0];
});
const view = await seenFrom(sorted, cells, eyes, { say: (line) => say(line) });
const seen = new Uint8Array(total), lo = new Uint32Array(total), hi = new Uint32Array(total);
for (let i = 0; i < total; i++) { const s = order[i]; seen[s] = view.px[i] > 0 ? 1 : 0; lo[s] = view.lo[i]; hi[s] = view.hi[i]; }

// A triangle that lies flat beside a seen one stays too: no hairline between them.
const cornerKey = (o) => `${Math.round(places[o] * 200)},${Math.round(places[o + 1] * 200)},${Math.round(places[o + 2] * 200)}`;
const edges = (t) => { const k = [0, 3, 6].map((c) => cornerKey(t * 9 + c)); return [0, 1, 2].map((e) => { const a = k[e], b = k[(e + 1) % 3]; return a < b ? `${a}|${b}` : `${b}|${a}`; }); };
let beside = 0, base = 0;
for (const { nt } of parts) {
  const owners = new Map(), more = [];
  for (let t = base; t < base + nt; t++) if (seen[t]) for (const edge of edges(t)) if (!owners.has(edge)) owners.set(edge, t);
  if (owners.size) for (let t = base; t < base + nt; t++) if (!seen[t]) {
    const flat = flatNormal(places, 9 * t), next = edges(t).map((edge) => owners.get(edge)).find((s) => { if (s === undefined) return false; const other = flatNormal(places, 9 * s); return flat[0] * other[0] + flat[1] * other[1] + flat[2] * other[2] > .97; });
    if (next !== undefined) more.push([t, next]);
  }
  for (const [t, next] of more) { seen[t] = 1; lo[t] = lo[next]; hi[t] = hi[next]; }
  beside += more.length; base += nt;
}

const kept = []; for (let i = 0; i < n; i++) if (seen[i]) kept.push(i);
const treesSeen = new Map(); for (let i = n; i < total; i++) if (seen[i]) { const k = -1 - owner[i], it = treesSeen.get(k) ?? { ...stand[k], lo: 0, hi: 0 }; it.lo = (it.lo | lo[i]) >>> 0; it.hi = (it.hi | hi[i]) >>> 0; treesSeen.set(k, it); }
const numbers = new Map(), list = [], partOf = Uint32Array.from(kept, (i) => {
  const k = owner[i], it = parts[k];
  if (!numbers.has(k)) { numbers.set(k, list.length); list.push({ cls: it.cls, mat: it.mat, name: it.name, side: it.side, uv: !!it.uv }); }
  return numbers.get(k);
});
const blocks = [partOf];
for (const [name, wide] of Object.entries({ pos: 9, nor: 9, uv: 6, col: 12 })) {
  const all = new Float32Array(kept.length * wide);
  kept.forEach((i, j) => { const values = parts[owner[i]][name], t = inside[i]; if (values) all.set(values.subarray(t * wide, t * wide + wide), j * wide); });
  blocks.push(all);
}
const houses = kept.filter((i) => parts[owner[i]].cls === 'building');
for (const name of WALL_STREAMS) { const all = new Float32Array(houses.length * 12); houses.forEach((i, j) => all.set(parts[owner[i]].extra[name].subarray(inside[i] * 12, inside[i] * 12 + 12), j * 12)); blocks.push(all); }
blocks.push(Uint32Array.from(kept, (i) => lo[i]), Uint32Array.from(kept, (i) => hi[i]));

const file = fs.createWriteStream(`${to}/seen.bin`); for (const block of blocks) file.write(Buffer.from(block.buffer)); await new Promise((done) => file.end(done));
fs.writeFileSync(`${to}/seen.json`, JSON.stringify({ n: kept.length, parts: list, trees: [...treesSeen.values()], bin: STRETCH, building: houses.length }));
const byClass = {}; for (const it of parts) (byClass[it.cls] ??= [0, 0])[1] += it.nt; for (const i of kept) byClass[parts[owner[i]].cls][0]++;
for (const [cls, [some, all]] of Object.entries(byClass)) say(cls, some, 'of', all);
say(kept.length, 'triangles kept,', beside, 'of them beside a seen one;', treesSeen.size, 'trees of', stand.length);
