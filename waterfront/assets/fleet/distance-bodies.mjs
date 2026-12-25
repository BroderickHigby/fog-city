// node waterfront/assets/fleet/distance-bodies.mjs
// Run it last, after window-frames.mjs. It writes public/models/waterfront-fleet/distance-bodies.glb.
//
// The bodies cars wear down the street (street-distance.js). Each is the family's own detailed body: only the faces
// that can be seen from outside, simplified as one mesh, so the outline, the glass, the frames, the lamps and the
// wheels stay where they are and nothing jumps when a car changes its body. No picture: a vertex holds its color
// and its finish (paint, glass, metal or matt). Three sizes a family, `<id>:1` to `<id>:3`: about 2,200, 780 and 160 triangles.
// Frame: as the family's file (nose at -z, wheels on the road), in units of UNIT metres.
import { fileURLToPath } from 'node:url';
import { Accessor, Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { ALLOY } from '../../taxi-lighting/fleet-materials.js';

const folder = new URL('../../../public/models/waterfront-fleet/', import.meta.url);
/** Every family that stands or drives in the streets, and the file with its fullest body. */
export const SOURCES = {
  sedan: 'sedan.lod0', 'compact-hatch': 'compact-hatch.lod0', 'utility-suv': 'utility-suv.lod0',
  'short-pickup': 'short-pickup.lod0', 'cargo-van': 'cargo-van.lod0', 'cargo-van-rack': 'cargo-van-rack.lod0',
  'surf-wagon': 'surf-wagon', 'service-van': 'service-van', 'bay-fastback': 'bay-fastback', 'bay-crossover': 'bay-crossover',
  'longshore-roadster': 'longshore-roadster.lod0', 'riptide-spider': 'riptide-spider.lod0',
};
/** Triangles of the body, corners of a wheel's circle and whether it has spokes, and how much a change of surface or color counts. */
export const SIZES = [{ body: 1750, round: 14, spokes: true, normal: 0.3, color: 0.2 }, { body: 620, round: 8, spokes: false, normal: 0.12, color: 0.14 },
  { body: 140, round: 6, disc: true, normal: 0.04, color: 0.25 }];
/** Positions are 16-bit parts of this many metres. */
export const UNIT = 4;
/** The finish, in the color's fourth part. */
export const FINISH = { matt: 0, metal: 85, glass: 170, paint: 255 };

const GLASS = [0.012, 0.016, 0.02];
const LOOK = { width: 420, around: 16, rises: [0.02, 0.2, 0.5, 0.95] };

/** A primitive's faces in the car's frame: { at, normal, color (linear), finish, wheel } a corner, three a face. */
function corners(node, prim) {
  const name = prim.getMaterial()?.getName() ?? '', base = prim.getMaterial()?.getBaseColorFactor() ?? [1, 1, 1, 1];
  const m = node.getWorldMatrix(), pos = prim.getAttribute('POSITION'), nor = prim.getAttribute('NORMAL'), tint = prim.getAttribute('COLOR_0');
  let color = base.slice(0, 3), finish = FINISH.matt;
  if (name === 'paint') { color = [1, 1, 1]; finish = FINISH.paint; }
  else if (name === 'fleet_glass') { color = GLASS; finish = FINISH.glass; }
  else if (name === 'alloy') { color = [...ALLOY.color]; finish = FINISH.metal; }
  else if (name === 'metal') { finish = FINISH.metal; }
  else if (name.startsWith('light_')) finish = FINISH.metal;
  else if (name === 'fascia') finish = FINISH.matt;
  let wheel = -1;
  for (let n = node; n; n = n.getParentNode?.()) { const k = ['FL', 'FR', 'RL', 'RR'].findIndex((w) => n.getName() === 'wheel_' + w); if (k >= 0) wheel = k; }
  return Array.from(prim.getIndices().getArray(), (i) => {
    const p = pos.getElement(i, []), n = nor.getElement(i, []), c = tint?.getElement(i, []) ?? [1, 1, 1];
    const at = [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
    const w = [0, 1, 2].map((r) => m[r] * n[0] + m[4 + r] * n[1] + m[8 + r] * n[2]), len = Math.hypot(...w) || 1;
    return { at, normal: w.map((v) => v / len), color: color.map((v, k) => v * c[k]), finish, wheel };
  });
}

/** Which faces show from outside: every face is drawn, by its number, from all around and above. */
function seen(faces) {
  const W = LOOK.width, count = new Uint32Array(faces.length), ids = new Int32Array(W * W), depth = new Float32Array(W * W);
  const scale = W / 6.2;
  const eyes = [[0, 1, 0]];
  for (const up of LOOK.rises) for (let k = 0; k < LOOK.around; k++) {
    const a = ((k + 0.5) / LOOK.around) * 2 * Math.PI, c = Math.cos(up);
    eyes.push([Math.sin(a) * c, Math.sin(up), Math.cos(a) * c]);
  }
  for (const d of eyes) {
    const r = Math.abs(d[1]) > 0.99 ? [1, 0, 0] : [d[2], 0, -d[0]].map((v) => v / Math.hypot(d[0], d[2]));
    const u = [d[1] * r[2] - d[2] * r[1], d[2] * r[0] - d[0] * r[2], d[0] * r[1] - d[1] * r[0]];
    ids.fill(-1); depth.fill(-Infinity);
    faces.forEach((f, id) => {
      const q = f.map(({ at }) => [(at[0] * r[0] + at[1] * r[1] + at[2] * r[2]) * scale + W / 2,
        (at[0] * u[0] + (at[1] - 0.8) * u[1] + at[2] * u[2]) * scale + W / 2, at[0] * d[0] + at[1] * d[1] + at[2] * d[2]]);
      const area = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]);
      if (Math.abs(area) < 1e-6) return;
      // (a face that looks away is drawn too: it hides what lies behind it, but does not count as seen)
      const own = area > 0 ? id : -1;
      const x0 = Math.max(0, Math.ceil(Math.min(q[0][0], q[1][0], q[2][0]))), x1 = Math.min(W - 1, Math.floor(Math.max(q[0][0], q[1][0], q[2][0])));
      const y0 = Math.max(0, Math.ceil(Math.min(q[0][1], q[1][1], q[2][1]))), y1 = Math.min(W - 1, Math.floor(Math.max(q[0][1], q[1][1], q[2][1])));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const a = ((q[1][0] - x) * (q[2][1] - y) - (q[2][0] - x) * (q[1][1] - y)) / area;
        const b = ((q[2][0] - x) * (q[0][1] - y) - (q[0][0] - x) * (q[2][1] - y)) / area, c = 1 - a - b;
        if (a < 0 || b < 0 || c < 0) continue;
        const z = a * q[0][2] + b * q[1][2] + c * q[2][2], i = y * W + x;
        if (z > depth[i]) { depth[i] = z; ids[i] = own; }
      }
    });
    for (const id of ids) if (id >= 0) count[id]++;
  }
  return faces.filter((_, i) => count[i] > 1);
}

/** Faces to { position, normal, color, finish, index }: corners alike in every way become one vertex. */
function weld(faces) {
  const ids = new Map(), out = { position: [], normal: [], color: [], finish: [], index: [] };
  for (const f of faces) for (const c of f) {
    const k = [...c.at.map((v) => Math.round(v * 2000)), ...c.normal.map((v) => Math.round(v * 12)), ...c.color.map((v) => Math.round(v * 60)), c.finish].join();
    if (!ids.has(k)) { ids.set(k, ids.size); out.position.push(...c.at); out.normal.push(...c.normal); out.color.push(...c.color); out.finish.push(c.finish); }
    out.index.push(ids.get(k));
  }
  return out;
}

/** The same shape with about `goal` triangles. Colors and finishes keep their borders. */
export function slim(shape, { body: goal, normal, color }) {
  const n = shape.finish.length, extra = new Float32Array(n * 7);
  for (let i = 0; i < n; i++) extra.set([...shape.normal.slice(3 * i, 3 * i + 3), ...shape.color.slice(3 * i, 3 * i + 3), shape.finish[i] / 255], 7 * i);
  const run = (flags) => MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(shape.index), new Float32Array(shape.position), 3, extra, 7,
    [normal, normal, normal, color, color, color, color], null, goal * 3, 0.2, flags)[0];
  let index = run(['Prune']);
  // (small trim has only borders, which hold it back: they may then move apart)
  if (index.length > goal * 3.3) index = run(['Prune', 'Permissive']);
  return { ...shape, index: [...index] };
}

/** A wheel drawn anew in place of the family's 2,000 triangles: tire, dark dish, rim and ten spokes, all on its outer side. */
function wheel(faces, { round, spokes, disc }) {
  const at = faces.flat().map((c) => c.at), range = (a, list = at) => [Math.min(...list.map((p) => p[a])), Math.max(...list.map((p) => p[a]))];
  const [x0, x1] = range(0), [y0, y1] = range(1), [z0, z1] = range(2), out = Math.sign(x0 + x1);
  const cy = (y0 + y1) / 2, cz = (z0 + z1) / 2, r = (y1 - y0) / 2, face = out > 0 ? x1 : x0, back = out > 0 ? x0 : x1;
  const alloy = faces.flat().filter((c) => c.finish === FINISH.metal).map((c) => c.at);
  const rim = Math.min(0.8 * r, Math.max(...alloy.map((p) => Math.hypot(p[1] - cy, p[2] - cz))));
  const shape = { position: [], normal: [], color: [], finish: [], index: [] };
  const RUBBER = [0.016, 0.016, 0.017], DISH = [0.03, 0.031, 0.034], BRIGHT = ALLOY.color.map((c) => c * 0.75);
  const add = (x, radius, a, normal, color, finish) => {
    shape.position.push(x, cy + radius * Math.cos(a), cz + radius * Math.sin(a)); shape.normal.push(...normal);
    shape.color.push(...color); shape.finish.push(finish);
    return shape.finish.length - 1;
  };
  const tri = (a, b, c) => shape.index.push(a, b, c); // (turned the right way at the end)
  const band = (xa, ra, xb, rb, normalOf, color, finish) => {
    const from = shape.finish.length;
    for (let k = 0; k < round; k++) { const a = (k / round) * 2 * Math.PI; add(xa, ra, a, normalOf(a), color, finish); add(xb, rb, a, normalOf(a), color, finish); }
    for (let k = 0; k < round; k++) { const i = from + 2 * k, j = from + 2 * ((k + 1) % round); tri(i, j, i + 1); tri(j, j + 1, i + 1); }
  };
  const side = () => [out, 0, 0], tread = (a) => [0, Math.cos(a), Math.sin(a)];
  // (a circle's flat sides lie inside it: the corners go out a little, and the wheel still stands on the road)
  const full = r * (spokes ? 1.008 : 1.03), dish = face - out * 0.045, lip = face - out * 0.012;
  if (disc) { // a few pixels: one dark gray disc
    const gray = [0.08, 0.08, 0.085], ring = Array.from({ length: round }, (_, k) => add(face, r * 1.05, (k / round) * 2 * Math.PI, side(), gray, FINISH.matt));
    for (let k = 1; k < round - 1; k++) tri(ring[0], ring[k], ring[k + 1]);
    return faceOut(shape);
  }
  band(face, full * 0.97, back, full * 0.97, tread, RUBBER, FINISH.matt);
  band(face, rim, face, full * 0.97, side, RUBBER, FINISH.matt);
  if (!spokes) { // small on the screen: spokes and dish as one mean gray
    const hub = add(face, 0, 0, side(), BRIGHT.map((c) => c * 0.55), FINISH.metal), from = shape.finish.length;
    for (let k = 0; k < round; k++) add(face, rim, (k / round) * 2 * Math.PI, side(), BRIGHT.map((c) => c * 0.55), FINISH.metal);
    for (let k = 0; k < round; k++) tri(hub, from + ((k + 1) % round), from + k);
    return faceOut(shape);
  }
  band(lip, rim * 0.9, lip, rim, side, BRIGHT, FINISH.metal);
  const hub = add(dish, 0, 0, side(), DISH, FINISH.matt), from = shape.finish.length;
  for (let k = 0; k < round; k++) add(dish, rim, (k / round) * 2 * Math.PI, side(), DISH, FINISH.matt);
  for (let k = 0; k < round; k++) tri(hub, from + ((k + 1) % round), from + k);
  for (let k = 0; k < 5; k++) for (const turn of [-0.17, 0.17]) {
    const a = (k / 5) * 2 * Math.PI, end = a + turn, w = 0.075;
    const [p, q, s, t] = [[0.07, a + turn * 3 - 0.35], [0.07, a + turn * 3 + 0.35], [rim * 0.93, end - w], [rim * 0.93, end + w]]
      .map(([radius, angle]) => add(lip, radius, angle, side(), BRIGHT, FINISH.metal));
    tri(p, q, t); tri(p, t, s);
  }
  return faceOut(shape);
}
/** Faces of a drawn wheel turned to agree with their normals. */
function faceOut(shape) {
  const p = (v) => shape.position.slice(3 * v, 3 * v + 3);
  for (let i = 0; i < shape.index.length; i += 3) {
    const [a, b, c] = shape.index.slice(i, i + 3), u = p(b).map((v, k) => v - p(a)[k]), w = p(c).map((v, k) => v - p(a)[k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    if (n.reduce((s, v, k) => s + v * shape.normal[3 * a + k], 0) < 0) { shape.index[i + 1] = c; shape.index[i + 2] = b; }
  }
  return shape;
}

/** Several shapes as one, with only the vertices in use. */
function join(shapes) {
  const out = { position: [], normal: [], color: [], finish: [], index: [] };
  for (const s of shapes) {
    const used = new Map();
    for (const v of s.index) {
      if (!used.has(v)) {
        used.set(v, out.finish.length);
        out.position.push(...s.position.slice(3 * v, 3 * v + 3)); out.normal.push(...s.normal.slice(3 * v, 3 * v + 3));
        out.color.push(...s.color.slice(3 * v, 3 * v + 3)); out.finish.push(s.finish[v]);
      }
      out.index.push(used.get(v));
    }
  }
  return out;
}

/** For the smallest size: windows and their black frames are one surface, and all low trim is another. */
const plain = (c) => (c.finish === FINISH.paint || Math.max(...c.color) > 0.2 ? c
  : c.at[1] > 0.8 ? { ...c, color: GLASS, finish: FINISH.glass } : { ...c, color: [0.023, 0.024, 0.026], finish: FINISH.matt });

/** The bodies of one family from its document. */
export function distanceBodies(doc) {
  const faces = [];
  for (const node of doc.getRoot().listNodes()) for (const prim of node.getMesh()?.listPrimitives() ?? []) {
    if (/^lamp_cover$/.test(prim.getMaterial()?.getName() ?? '')) continue;
    if (node.getName() === 'surf-wagon roof equipment') continue; // (nine wagons in ten have none: car-finish/plates.js)
    const c = corners(node, prim);
    for (let i = 0; i < c.length; i += 3) faces.push(c.slice(i, i + 3));
  }
  const out = seen(faces), shell = out.filter((f) => f[0].wheel < 0);
  const body = weld(shell), simple = weld(shell.map((f) => f.map(plain)));
  const wheels = [0, 1, 2, 3].map((k) => faces.filter((f) => f[0].wheel === k));
  return SIZES.map((size) => join([slim(size.disc ? simple : body, size), ...wheels.map((w) => wheel(w, size))]));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await Promise.all([MeshoptSimplifier.ready, MeshoptDecoder.ready, MeshoptEncoder.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  const doc = new Document(), buffer = doc.createBuffer(), scene = doc.createScene('distance-bodies');
  doc.createExtension(KHRMeshQuantization).setRequired(true);
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const accessor = (type, array, normalized) => doc.createAccessor().setType(type).setArray(array).setNormalized(normalized).setBuffer(buffer);
  for (const [id, file] of Object.entries(SOURCES)) {
    const bodies = distanceBodies(await io.read(fileURLToPath(new URL(file + '.glb', folder))));
    bodies.forEach((b, k) => {
      const index = new Uint32Array(b.index);
      const [order, unique] = MeshoptEncoder.reorderMesh(index, true, true), n = b.finish.length;
      const position = new Int16Array(n * 4), normal = new Int8Array(n * 4), color = new Uint8Array(n * 4);
      for (let i = 0; i < n; i++) {
        const to = order[i];
        for (let a = 0; a < 3; a++) {
          position[4 * to + a] = Math.round((b.position[3 * i + a] / UNIT) * 32767);
          normal[4 * to + a] = Math.round(b.normal[3 * i + a] * 127);
          // (the root of the linear value: dark colors keep their steps)
          color[4 * to + a] = Math.round(Math.sqrt(Math.min(1, b.color[3 * i + a])) * 255);
        }
        color[4 * to + 3] = b.finish[i];
      }
      const three = (from, Type) => { const a = new Type(n * 3); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) a[3 * i + c] = from[4 * i + c]; return a; };
      const prim = doc.createPrimitive().setIndices(accessor(Accessor.Type.SCALAR, new Uint16Array(index), false))
        .setAttribute('POSITION', accessor(Accessor.Type.VEC3, three(position, Int16Array), true))
        .setAttribute('NORMAL', accessor(Accessor.Type.VEC3, three(normal, Int8Array), true))
        .setAttribute('COLOR_0', accessor(Accessor.Type.VEC4, color, true));
      scene.addChild(doc.createNode(`${id}:${k + 1}`).setMesh(doc.createMesh(`${id}:${k + 1}`).addPrimitive(prim)));
      console.log(id, k + 1, index.length / 3, 'triangles', unique, 'vertices');
    });
  }
  await io.write(fileURLToPath(new URL('distance-bodies.glb', folder)), doc);
}
