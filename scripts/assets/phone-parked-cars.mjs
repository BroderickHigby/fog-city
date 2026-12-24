// The parked cars of the small race (waterfront/phone-race/looks/parked.js): sedan, hatchback and SUV of the city's fleet in two
// shapes, one for the few cars beside you and one for the rest of the street. Neither has a picture: each corner has a tone
// (paint, glass, chrome, a lamp) and how light it is, so lamps, windows and rims have sharp edges close up, and the
// graphics memory of three pictures is free. What nobody on the road can see is left out: seats behind dark glass, and
// the underside.
//   node scripts/assets/phone-parked-cars.mjs            writes waterfront/phone-race/looks/parked-cars.bin
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { openGlb } from './phone-cars.mjs';

const TOP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const TO = path.join(TOP, 'waterfront/phone-race/looks/parked-cars.bin'), MODELS = Object.freeze(['sedan', 'compact-hatch', 'utility-suv']);
/** Each tone: [red, green, blue, 1: it takes the car's paint, roughness]. */
export const TONES = Object.freeze({
  paint: [1, 1, 1, 1, .34], glass: [.022, .028, .034, 0, .06], dark: [.026, .027, .029, 0, .62], gloss: [.03, .03, .032, 0, .2], chrome: [.55, .56, .57, 0, .22],
  white: [.72, .74, .75, 0, .12], red: [.34, .014, .009, 0, .14], rim: [.42, .43, .45, 0, .32], rubber: [.017, .017, .018, 0, .86],
});
const NAMES = Object.keys(TONES);
/** Material of the fleet: [tone, corners of the triangles near and far (of all), the most a surface may move near and far, metres]. */
const PARTS = Object.freeze({
  paint: ['paint', [.62, .16], [.004, .03]], fleet_glass: ['glass', [.8, .4], [.004, .03]], plastic: ['dark', [.5, .12], [.006, .04]], fascia: ['gloss', [.7, .2], [.005, .03]], metal: ['chrome', [.5, .12], [.006, .04]],
  light_headlight: ['white', [1, .6], [.002, .02]], light_taillight: ['red', [1, .6], [.002, .02]], alloy: ['rim', [.8, .25], [.004, .03]], rubber: ['rubber', [.5, .25], [.006, .03]],
});
const oct = (x, y, z) => { const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; let u = x / l, v = z / l; if (y < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)]; return [Math.round(u * 127), Math.round(v * 127)]; };

/** The triangles of one car by material, in the car's own space: { [material]: { p, n, shade, index } }. */
export function partsOfCar(glb) {
  const { doc, values } = openGlb(glb), out = {};
  const visit = (id, [x, y, z]) => {
    const node = doc.nodes[id], at = (node.translation ?? [0, 0, 0]).map((v, d) => v + [x, y, z][d]);
    if (node.rotation || node.scale) throw new Error('a turned part is not known here: ' + node.name);
    for (const { attributes, indices, material } of node.mesh === undefined ? [] : doc.meshes[node.mesh].primitives) {
      const name = doc.materials[material].name, part = out[name] ??= { p: [], n: [], shade: [], index: [] }, first = part.p.length / 3, p = values(attributes.POSITION).values, n = values(attributes.NORMAL).values, c = attributes.COLOR_0 === undefined ? null : values(attributes.COLOR_0);
      for (let i = 0; i < p.length; i++) { part.p.push(p[i] + at[i % 3]); part.n.push(n[i]); }
      for (let i = 0; i < p.length / 3; i++) part.shade.push(c ? Math.max(...[0, 1, 2].map((k) => c.values[i * c.items + k])) : 1);
      for (const i of values(indices).values) part.index.push(first + i);
    }
    for (const child of node.children ?? []) visit(child, at);
  };
  for (const id of doc.scenes[doc.scene ?? 0].nodes) visit(id, [0, 0, 0]);
  return out;
}

/** What one can see from the road, with corners that are the same stored once. */
export function seen({ p, n, shade, index }) {
  const to = [], own = new Map(), q = [], m = [], s = [], ids = [];
  for (let i = 0; i < p.length / 3; i++) { const key = [...[0, 1, 2].map((d) => Math.round(p[i * 3 + d] * 1000)), ...oct(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]).map((v) => Math.round(v / 4))].join(); let id = own.get(key); if (id === undefined) { own.set(key, id = s.length); q.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); m.push(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]); s.push(shade[i]); } to[i] = id; }
  for (let i = 0; i < index.length; i += 3) {
    const t = [0, 1, 2].map((k) => to[index[i + k]]); if (new Set(t).size < 3) continue;
    const [a, b, c] = t.map((id) => q.slice(id * 3, id * 3 + 3)), e = b.map((v, d) => v - a[d]), f = c.map((v, d) => v - a[d]), up = e[2] * f[0] - e[0] * f[2], l = Math.hypot(up, e[1] * f[2] - e[2] * f[1], e[0] * f[1] - e[1] * f[0]) || 1;
    if (up / l < -.6 && Math.max(a[1], b[1], c[1]) < .5) continue; // the underside
    ids.push(...t);
  }
  return { p: q, n: m, shade: s, index: ids };
}

/** One car in one shape: { corners, bytes (12 for a corner), index }. level: 0 near, 1 far. */
export function shape(parts, level) {
  const rows = [], index = [], tally = {};
  for (const [material, [tone, share, error]] of Object.entries(PARTS)) {
    if (!parts[material]) continue;
    const it = seen(parts[material]), places = Float32Array.from(it.p), turns = Float32Array.from(it.n), goal = Math.max(12, Math.round(it.index.length / 3 * share[level])) * 3;
    const [ids] = MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(it.index), places, 3, turns, 3, level ? [.1, .1, .1] : [.3, .3, .3], null, goal, error[level], ['ErrorAbsolute', ...(level ? ['Permissive'] : [])]);
    const mine = new Map();
    for (const i of ids) {
      if (!mine.has(i)) { mine.set(i, rows.length); rows.push([it.p[i * 3], it.p[i * 3 + 1], it.p[i * 3 + 2], ...oct(it.n[i * 3], it.n[i * 3 + 1], it.n[i * 3 + 2]), NAMES.indexOf(tone), Math.round(Math.min(1, it.shade[i]) * 255)]); }
      index.push(mine.get(i));
    }
    tally[material] = [it.index.length / 3, ids.length / 3];
  }
  const order = Uint32Array.from(index), [remap, corners] = MeshoptEncoder.reorderMesh(order, true, false), bytes = new Uint8Array(corners * 12), data = new DataView(bytes.buffer);
  rows.forEach(([x, y, z, u, v, tone, shade], i) => { const at = remap[i] * 12; if (remap[i] === 0xffffffff) return; [x, y, z].forEach((m, d) => data.setInt16(at + d * 2, Math.round(m * 10000), true)); data.setInt8(at + 6, u); data.setInt8(at + 7, v); data.setUint8(at + 8, tone); data.setUint8(at + 9, shade); });
  return { corners, bytes, index: Uint16Array.from(order), tally };
}

/** The file: the length of its list, the list, then the packed blocks. */
export async function pack(models = MODELS) {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  const blocks = []; let at = 0;
  const put = (bytes) => { const start = at; blocks.push(bytes); at += bytes.length; return [start, bytes.length]; };
  const cars = Object.fromEntries(models.map((model) => {
    const parts = partsOfCar(fs.readFileSync(path.join(TOP, `public/models/waterfront-fleet/${model}.glb`)));
    return [model, [0, 1].map((level) => { const it = shape(parts, level); if (it.corners > 65535) throw new Error('too many corners'); console.log(model, level ? 'far ' : 'near', it.index.length / 3, 'triangles', it.corners, 'corners', JSON.stringify(it.tally)); return { corners: it.corners, ids: it.index.length, places: put(MeshoptEncoder.encodeVertexBuffer(it.bytes, it.corners, 12)), index: put(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(it.index.buffer), it.index.length, 2)) }; })];
  }));
  const list = Buffer.from(JSON.stringify({ tones: Object.values(TONES), cars })), pad = Buffer.alloc((4 - list.length % 4) % 4, 32), head = Buffer.alloc(4); head.writeUInt32LE(list.length + pad.length);
  return Buffer.concat([head, list, pad, ...blocks]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = await pack();
  fs.writeFileSync(TO, file);
  console.log(`${(file.length / 1e3).toFixed(0)} kB in ${path.relative(TOP, TO)}`);
}
