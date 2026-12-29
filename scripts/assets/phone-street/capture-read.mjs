// Reads a capture (capture.mjs), says what each shape is, and puts the whole street into world space as triangles.
import fs from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';

await MeshoptSimplifier.ready;
/** Four numbers for each corner of a house, for the city's wall program. */
export const WALL_STREAMS = ['_facade', '_building', '_frontage', '_ground'];

/** { dir, shapes: [head, ...], places: { shape id: [{ m, c, n: metres from the course }] }, materials, pictures: Maps by id } */
export function readCapture(dir) {
  const list = (name) => JSON.parse(fs.readFileSync(`${dir}/${name}.json`)), byId = (all) => new Map(all.map((it) => [it.id, it]));
  return { dir, shapes: list('shapes'), places: list('places'), materials: byId(list('materials')), pictures: byId(list('pictures')) };
}
/** One captured shape: { index: Uint32Array or null, a: { name: { size, count, data } } } */
export function shapeOf({ dir }, head) {
  const bytes = fs.readFileSync(`${dir}/shapes/${head.id}.bin`), all = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), a = {};
  let at = head.index * 4;
  for (const [name, { size, count }] of Object.entries(head.attrs)) { a[name] = { size, count, data: new Float32Array(all, at, size * count) }; at += size * count * 4; }
  return { index: head.index ? new Uint32Array(all, 0, head.index) : null, a };
}
const cornersOf = (shape) => shape.index?.length ?? shape.a.position.count;

// What stays out: things that the race draws by itself, helpers of the light, and things that move.
const OUT = new RegExp(['shadow-proxy', ':shadow$', 'park-life', 'air taxis', 'Coit Tower visitors', 'visitor shadows', 'Riders waiting', 'player', 'surf-wagon', 'service-van', 'sutro forest',
  'contact[ -]shadow', 'coastal[ -]grass', 'grass-blades', '/Group/hull', 'lamp glow', 'pool', 'landmark-fallback'].join('|'), 'i');
const furniture = (name) => `street-furniture/street-furniture-${name}`;
/** Repeated things in their full form: the light form of each is there too. */
const OUT_REPEATED = new Set(['waterfront-mast-frames', 'waterfront-mast-lenses', 'waterfront-lantern-frames', 'waterfront-lantern-lenses',
  ...['litter-bin', 'bench', 'news-rack-0', 'news-rack-1', 'bike-rack'].map(furniture)]);
/**
 * Which shape of a tree is it? { kind, lod, part }, or null for what is no tree. The race draws a tree from its own list: every place
 * once, the shape by its distance. lod: '2' close by, '0' up to 80 m, '1' farther away, null for a shape that the race does not need.
 * part: bark or leaves. every: a tree stands wherever any shape of its kind stood (the forest changes from one to the next as one drives by).
 */
export function treeOf(head, materials) {
  if (/sf:foliage\/sf:foliage:/.test(head.name)) { const [, kind = null, lod = null, part] = head.name.match(/sf:foliage:([\d.]+):(\d):(\w+)$/) ?? []; return { kind, lod, part }; }
  const [, kind, level] = head.name.match(/^Presidio trees\/Presidio tree (\w+\.\d) (level \d|card|level \d fill)$/) ?? [];
  return kind ? { kind, lod: { 'level 1': '0', 'level 2': '1' }[level] ?? null, part: materials.get(head.mats[0])?.alphaTest ? 'leaves' : 'bark', every: true } : null;
}

/** What a material draws: road and ground of the city's map, houses, the far city, or one of the kit (kit, over: laid on something, decal, leaf, glass). */
export function classOf(m) {
  const city = { 'fc:road-uv': 'roadUv', 'fc:road': 'road', 'fc:ground': 'ground', 'fc:building-flat': 'building', 'fc:building': 'building', 'fc:far': 'far' }[m.name];
  if (city) return city;
  if (/Basic/.test(m.type) && m.opacity === 0) return null;
  if (m.transparent) return m.polygonOffset || m.alphaTest ? 'decal' : 'glass';
  if (m.alphaTest) return 'leaf';
  return m.polygonOffset ? 'over' : 'kit';
}

/** How many triangles a repeated thing may have: one passes it at speed. */
const MOST = [[/litter-bin/, 150], [/bench/, 140], [/mast-frames/, 180], [/mast-lenses/, 48], [/lantern-frames/, 420], [/lantern-lenses/, 60], [/signal heads/, 180], [/signal (mast )?poles/, 160],
  [/hydrant/, 160], [/news-rack/, 120], [/bike-rack/, 90], [/palm trunk/, 320], [/delineator/, 60], [/palm crown/, Infinity]];
function mostFor(name, triangles, places) {
  const named = MOST.find(([pattern]) => pattern.test(name));
  if (named) return named[1];
  if (triangles > 2500) return 700;
  if (triangles > 700) return 420;
  return triangles > 300 && places > 30 ? 260 : Infinity;
}
function lighter(shape, most) {
  const { position, normal } = shape.a, index = shape.index ?? Uint32Array.from({ length: position.count }, (_, i) => i);
  if (index.length / 3 <= most) return shape;
  const [fewer] = MeshoptSimplifier.simplifyWithAttributes(index, position.data, 3, normal?.data ?? new Float32Array(position.count * 3), 3, [.35, .35, .35], null, most * 3, .06, []);
  return { index: fewer, a: shape.a };
}

/** Rows of the matrix that turns normals (without its scale). */
function normalRows(e) {
  const [a, d, h, , b, f, i, , c, g, j] = e;
  return [f * j - g * i, g * h - d * j, d * i - f * h, c * i - b * j, a * j - c * h, b * h - a * i, b * g - c * f, c * d - a * g, a * f - b * d];
}
/** The flat normal of the triangle whose nine numbers begin at `o`. */
export function flatNormal(p, o) {
  const ax = p[o + 3] - p[o], ay = p[o + 4] - p[o + 1], az = p[o + 5] - p[o + 2], bx = p[o + 6] - p[o], by = p[o + 7] - p[o + 1], bz = p[o + 8] - p[o + 2];
  const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, long = Math.hypot(x, y, z) || 1;
  return [x / long, y / long, z / long];
}
/** `count` corners of a shape from `start` on, placed by the matrix `e` and tinted: { cls, mat, name, side, nt, pos, nor, uv, col, extra }, numbers by triangle. */
function placed(head, m, cls, shape, start, count, e, tint = [1, 1, 1]) {
  const nt = Math.floor(count / 3), P = shape.a.position.data, N = m.flat ? null : shape.a.normal?.data, U = shape.a.uv?.data, C = m.vc ? shape.a.color?.data : null, wide = shape.a.color?.size ?? 0, color = m.color ?? [1, 1, 1];
  const pos = new Float32Array(nt * 9), nor = new Float32Array(nt * 9), uv = U ? new Float32Array(nt * 6) : null, col = new Float32Array(nt * 12), extra = {};
  if (cls === 'building') for (const name of WALL_STREAMS) if (shape.a[name]) extra[name] = new Float32Array(nt * 12);
  const r = e ? normalRows(e) : null, mirrored = e ? e[0] * r[0] + e[4] * r[1] + e[8] * r[2] < 0 : false;
  for (let o = 0; o < nt * 3; o++) {
    const corner = start + (mirrored ? o + 2 - 2 * (o % 3) : o), i = shape.index ? shape.index[corner] : corner, x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2];
    pos.set(e ? [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]] : [x, y, z], 3 * o);
    if (N) {
      let [nx, ny, nz] = [N[3 * i], N[3 * i + 1], N[3 * i + 2]];
      if (r) [nx, ny, nz] = [r[0] * nx + r[1] * ny + r[2] * nz, r[3] * nx + r[4] * ny + r[5] * nz, r[6] * nx + r[7] * ny + r[8] * nz];
      const long = (Math.hypot(nx, ny, nz) || 1) * (mirrored ? -1 : 1);
      nor[3 * o] = nx / long; nor[3 * o + 1] = ny / long; nor[3 * o + 2] = nz / long;
    }
    if (uv) { uv[2 * o] = U[2 * i]; uv[2 * o + 1] = U[2 * i + 1]; }
    for (let c = 0; c < 3; c++) col[4 * o + c] = (C ? C[wide * i + c] : 1) * color[c] * tint[c];
    col[4 * o + 3] = (C && wide === 4 ? C[wide * i + 3] : 1) * (m.transparent ? m.opacity : 1);
    for (const name in extra) for (let c = 0; c < 4; c++) extra[name][4 * o + c] = shape.a[name].data[4 * i + c];
  }
  if (!N) for (let t = 0; t < nt; t++) { const n = flatNormal(pos, t * 9); for (let k = 0; k < 3; k++) nor.set(n, t * 9 + 3 * k); }
  return { cls, mat: m.id, name: head.name, side: m.side, nt, pos, nor, uv, col, extra };
}

/** Every triangle near the course: { parts, trees: Map kind -> { lod: { bark, leaves } }, stands: Map kind -> the shapes whose places make its list, n: triangles }. */
export function streetOf(capture, { reach = 150, say = () => {} } = {}) {
  const parts = [], trees = new Map(), stands = new Map();
  // The far city stands in for tiles that are not loaded. Inside a finished tile it goes, as in the game.
  const finished = new Set(capture.shapes.map((h) => h.name.match(/(t-?\d+_-?\d+)\/buildings/)?.[1]).filter(Boolean)), isFinished = (x, z) => finished.has(`t${Math.floor(x / 500)}_${Math.floor(z / 500)}`);
  function outsideTiles(it) {
    const keep = [], pick = (from, wide) => { const out = new Float32Array(keep.length * wide); keep.forEach((t, i) => out.set(from.subarray(t * wide, t * wide + wide), i * wide)); return out; };
    for (let q = 0; q < it.pos.length; q += 9) if (!isFinished((it.pos[q] + it.pos[q + 3] + it.pos[q + 6]) / 3, (it.pos[q + 2] + it.pos[q + 5] + it.pos[q + 8]) / 3)) keep.push(q / 9);
    say(it.name, it.nt, 'triangles,', keep.length, 'outside the finished tiles');
    return { ...it, nt: keep.length, pos: pick(it.pos, 9), nor: pick(it.nor, 9), uv: null, col: pick(it.col, 12) };
  }
  function add(head, shape, material, start, count, matrix, tint) {
    const m = capture.materials.get(head.mats[material] ?? head.mats[0]), cls = m && m.visible !== false ? classOf(m) : null;
    if (!cls || count < 3) return;
    const it = placed(head, m, cls, shape, start, count, matrix, tint ?? undefined);
    parts.push(cls === 'far' ? outsideTiles(it) : it);
  }
  for (const head of capture.shapes) {
    if (OUT.test(head.name)) continue;
    if (!head.inst) {
      if (head.hid < head.seen - .5) continue; // (another form of it stands in from here: this one is for a look from afar)
      const shape = shapeOf(capture, head), all = head.index || head.attrs.position.count, from = head.dr.start, to = Math.min(all, from + (head.dr.count ?? Infinity));
      const groups = head.groups && head.mats.length > 1 ? head.groups : [{ start: 0, count: all, materialIndex: 0 }];
      for (const g of groups) { const a = Math.max(g.start, from), b = Math.min(g.start + (g.count ?? all), to); if (b > a) add(head, shape, g.materialIndex ?? 0, a, b - a, head.matrix); }
      continue;
    }
    const tree = treeOf(head, capture.materials);
    if (tree) {
      const { kind, lod, part, every } = tree;
      if (kind && lod) { if (!trees.has(kind)) trees.set(kind, {}); (trees.get(kind)[lod] ??= {})[part] = head; }
      if (every) { if (!stands.has(kind)) stands.set(kind, []); stands.get(kind).push(head); }
      continue;
    }
    const near = OUT_REPEATED.has(head.name) || /^Mesh#\d+$/.test(head.name) ? [] : (capture.places[head.id] ?? []).filter((it) => it.n < reach);
    if (!near.length) continue;
    const full = shapeOf(capture, head), triangles = cornersOf(full) / 3, light = lighter(full, mostFor(head.name, triangles, near.length)), left = cornersOf(light) / 3;
    if (left < triangles) say(head.name, triangles, 'triangles, now', left, 'x', near.length);
    for (const { m, c } of near) add(head, light, 0, 0, left * 3, m, c);
  }
  return { parts, trees, stands, n: parts.reduce((sum, it) => sum + it.nt, 0) };
}
