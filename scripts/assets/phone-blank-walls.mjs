// Finds the blank walls of the phone race's packed street: upright, unbroken rectangles without windows (the top may slope). Writes them as
// a small list for waterfront/phone-race/looks/city-walls.js, which draws a facade over each one.
// node scripts/assets/phone-blank-walls.mjs STREET_DIR waterfront/phone-race/looks/blank-walls.json
import fs from 'node:fs';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { replaced } from '../../waterfront/phone-race/looks/fronts-kit.mjs';

const [dir, out] = process.argv.slice(2);
if (!dir || !out) throw new Error('usage: phone-blank-walls.mjs STREET_DIR OUT.json');
await MeshoptDecoder.ready;
const list = JSON.parse(fs.readFileSync(`${dir}/street-list.json`)), bytes = fs.readFileSync(`${dir}/street-shapes.bin`);
const route = JSON.parse(fs.readFileSync(new URL('../../waterfront/phone-race/data/route.json', import.meta.url))).points;

function load(cls) {
  const e = list.classes[cls], stream = (key, Kind) => { const [, items, at, length] = e.streams[key], w = items * Kind.BYTES_PER_ELEMENT, t = new Uint8Array(e.corners * w); MeshoptDecoder.decodeVertexBuffer(t, e.corners, w, bytes.subarray(at, at + length)); return new Kind(t.buffer); };
  const wide = e.corners > 65535 ? 4 : 2, [count, at, length] = e.index, t = new Uint8Array(count * wide);
  MeshoptDecoder.decodeIndexBuffer(t, count, wide, bytes.subarray(at, at + length));
  return { position: stream('p', Float32Array), color: stream('c', Uint8Array), index: wide === 4 ? new Uint32Array(t.buffer) : new Uint16Array(t.buffer) };
}
/** Upright triangles in groups of one plane: key -> { n: [x, z], off, tris: [{ area, u: [3], y: [3], color }] }. */
function planes(classes, least) {
  const groups = new Map();
  for (const cls of classes) {
    const { position: p, color, index } = load(cls);
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3], e = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], f = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
      const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n);
      if (l / 2 < least || Math.abs(n[1]) > l * .02) continue;
      if ([a, b, c].every((k) => replaced(p[k], p[k + 1], p[k + 2], cls))) continue;
      const nx = n[0] / l, nz = n[2] / l, off = p[a] * nx + p[a + 2] * nz, turn = Math.round(Math.atan2(nx, nz) * 100);
      for (const dk of least > 1 ? [0] : [-1, 0, 1]) {
        const key = `${turn}:${Math.round(off * 2) + dk}`;
        if (!groups.has(key)) groups.set(key, { n: [nx, nz], off, tris: [] });
        groups.get(key).tris.push({ area: l / 2, u: [a, b, c].map((k) => p[k] * nz - p[k + 2] * nx), y: [a, b, c].map((k) => p[k + 1]), color: [...color.subarray(index[i] * 4, index[i] * 4 + 3)] });
      }
    }
  }
  return groups;
}
const solid = planes(['solid', 'solid2'], 4), glazed = planes(['building'], .5), walls = [];
for (const [key, { n, off, tris }] of solid) {
  // join triangles that touch into walls
  const parts = tris.map((t) => ({ u0: Math.min(...t.u), u1: Math.max(...t.u), y0: Math.min(...t.y), y1: Math.max(...t.y), area: t.area, color: t.color, at: t.u.map((u, i) => [u, t.y[i]]) }));
  for (let again = true; again;) { again = false; for (let i = 0; i < parts.length && !again; i++) for (let j = i + 1; j < parts.length; j++) { const a = parts[i], b = parts[j]; if (a.u0 < b.u1 - .2 && b.u0 < a.u1 - .2 && a.y0 < b.y1 - .2 && b.y0 < a.y1 - .2) { parts[i] = { u0: Math.min(a.u0, b.u0), u1: Math.max(a.u1, b.u1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1), area: a.area + b.area, color: a.color, at: a.at.concat(b.at) }; parts.splice(j, 1); again = true; break; } } }
  for (const w of parts) {
    const long = w.u1 - w.u0, high = w.y1 - w.y0;
    const [ya, yb] = [w.u0, w.u1].map((u) => Math.max(...w.at.filter((p) => Math.abs(p[0] - u) < .3).map((p) => p[1]))); // the top may slope
    if (long < 7 || Math.min(ya, yb) - w.y0 < 5 || Math.abs(w.area / (long * ((ya + yb) / 2 - w.y0)) - 1) > .04) continue; // cut by openings, or not a rectangle: it has its own detail
    let covered = 0;
    for (const t of glazed.get(key)?.tris ?? []) { const u = Math.min(w.u1, Math.max(...t.u)) - Math.max(w.u0, Math.min(...t.u)), y = Math.min(w.y1, Math.max(...t.y)) - Math.max(w.y0, Math.min(...t.y)); if (u > 0 && y > 0) covered += Math.min(t.area, u * y); }
    if (covered > .2 * long * high) continue; // the city's own windows are drawn on it
    const u = (w.u0 + w.u1) / 2, x = n[0] * off + n[1] * u, z = n[1] * off - n[0] * u;
    let near = 1e9, side = 0, s = 0;
    route.forEach((p, i) => { const d = Math.hypot(p[0] - x, p[1] - z); if (d < near) { near = d; s = i * 5; side = (p[0] - x) * n[0] + (p[1] - z) * n[1]; } });
    if (near > 900) continue;
    walls.push([n[0] * off + n[1] * w.u0, n[1] * off - n[0] * w.u0, n[0] * off + n[1] * w.u1, n[1] * off - n[0] * w.u1, w.y0, ya, yb].map((v) => +v.toFixed(2)).concat(w.color, s, Math.round(near)));
  }
}
walls.sort((a, b) => a[10] - b[10]);
fs.writeFileSync(out, '[\n' + walls.map((w) => JSON.stringify(w)).join(',\n') + '\n]\n');
const area = (w) => Math.hypot(w[2] - w[0], w[3] - w[1]) * (w[5] - w[4]);
console.log(walls.length, 'blank walls,', Math.round(walls.reduce((a, w) => a + area(w), 0)), 'm2,', walls.filter((w) => w[11] < 120).length, 'within 120 m');
