// Finds where the houses beside the course need depth that a flat wall has not: the line of the roof for a cornice, and the
// front doors for a step, a small roof or an awning. It reads the packed walls and works the doors out as looks/homes.js draws
// them. Writes looks/house-fronts.json. Run it after each new street bake:
//   node scripts/assets/phone-house-fronts.mjs STREET_DIR waterfront/phone-race/looks/house-fronts.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStreet } from './phone-street-file.mjs';

const fract = (v) => v - Math.floor(v), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), SEEN_M = 34, DOOR_M = 22, FROM_M = 2150;
/** The dice of the wall shader (fcHash). */
export function hash(x, y) { let a = fract(x * 123.34), b = fract(y * 456.21); const d = a * (a + 45.32) + b * (b + 45.32); a += d; b += d; return fract(a * b); }
/** The width of one house bay (two windows) in metres, for the share of glass g: fcGrid in the wall shader. */
export function bay(g) { const t = clamp((g - .2) / .7, 0, 1); return 2 * (g < .2 ? 6 : 3.2 + (1.7 - 3.2) * t * t * (3 - 2 * t)); }
/** The front doors on a wall from u0 to u1 metres along: [{ u, own }]. As DOORS in looks/homes.js. */
export function doors(u0, u1, seed, g) {
  const wide = bay(g), mirror = fract(seed * 57) > .5 ? -1 : 1, out = [];
  for (let at = Math.floor(u0 / wide); at * wide < u1; at++) { const own = hash(at + 3.1, seed * 91), u = (at + .5) * wide + mirror * 1.55; if (own > .22 && u > u0 + .8 && u < u1 - .8) out.push({ u, own }); }
  return out;
}
/** Upright walls of whole height from triangles: { a, b: [x, z], u0, u1, top, foot0, foot1, seed, g, tone, n } with b at the larger u. */
export function wallsOf({ streams: { p, uv, fa, bu, fr, gr }, index }) {
  const found = new Map();
  for (let i = 0; i < index.length; i += 3) {
    const v = [index[i], index[i + 1], index[i + 2]], c = v[0]; if (fa[c * 4 + 3] > 127 || bu[c * 4 + 3] !== 3 || bu[c * 4 + 2] > 26) continue;
    const at = (k) => [p[k * 3], p[k * 3 + 1], p[k * 3 + 2]], q = v.map(at), e = [0, 1, 2].map((d) => q[1][d] - q[0][d]), f = [0, 1, 2].map((d) => q[2][d] - q[0][d]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n);
    if (!(l > .05) || Math.abs(n[1]) > l * .05) continue;
    const us = v.map((k) => uv[k * 2]), lo = v[us.indexOf(Math.min(...us))], hi = v[us.indexOf(Math.max(...us))], key = [p[lo * 3], p[lo * 3 + 2], p[hi * 3], p[hi * 3 + 2]].map((x) => Math.round(x * 20)).join() + bu[c * 4].toFixed(4);
    const it = found.get(key) ?? { a: [p[lo * 3], p[lo * 3 + 2]], b: [p[hi * 3], p[hi * 3 + 2]], u0: uv[lo * 2], u1: uv[hi * 2], foot0: gr[lo * 4] / 10, foot1: gr[hi * 4] / 10, top: -Infinity, low: Infinity, base: bu[c * 4 + 1], high: bu[c * 4 + 1] + bu[c * 4 + 2], seed: bu[c * 4], g: fa[c * 4 + 1] / 255, tone: [...fr.slice(c * 4, c * 4 + 3)], n: [n[0] / l, n[2] / l] };
    it.top = Math.max(it.top, ...q.map((k) => k[1])); it.low = Math.min(it.low, ...q.map((k) => k[1])); found.set(key, it);
  }
  return [...found.values()].filter((w) => w.top > w.high - .3 && w.u1 - w.u0 > .3);
}
/** Walls that follow each other become one line: { seed, y, tone, n, points: [[x, z], ...] }. */
export function lines(walls) {
  const key = (q, w) => q.map((x) => Math.round(x * 10)).join() + w.seed.toFixed(4), from = new Map(walls.map((w) => [key(w.a, w), w])), into = new Set(walls.map((w) => key(w.b, w))), used = new Set(), out = [];
  const follow = (w) => { const all = []; while (w && !used.has(w)) { used.add(w); all.push(w); w = from.get(key(w.b, w)); } return all; };
  for (const w of [...walls.filter((w) => !into.has(key(w.a, w))), ...walls]) { const all = follow(w); if (all.length) out.push({ seed: w.seed, y: w.top, tone: w.tone, n: all[0].n, points: [all[0].a, ...all.map((q) => q.b)] }); }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, out] = process.argv.slice(2); if (!dir || !out) throw new Error('usage: phone-house-fronts.mjs STREET_DIR OUT.json');
  const { points: course, step } = JSON.parse(fs.readFileSync(new URL('../../waterfront/phone-race/data/route.json', import.meta.url)));
  const nearest = (x, z) => { let best = Infinity, i = 0; course.forEach((c, k) => { const d = Math.hypot(c[0] - x, c[1] - z); if (d < best) { best = d; i = k; } }); return { d: best, s: i * step, to: [(course[i][0] - x) / best, (course[i][1] - z) / best] }; };
  const { load } = await openStreet(dir), cm = (v) => Math.round(v * 100) / 100, front = [];
  for (const w of wallsOf(load('building'))) { const x = (w.a[0] + w.b[0]) / 2, z = (w.a[1] + w.b[1]) / 2, near = nearest(x, z); if (near.d < SEEN_M && near.s > FROM_M && w.n[0] * near.to[0] + w.n[1] * near.to[1] > -.25) front.push(Object.assign(w, near)); }
  const roofs = lines(front).map((l) => [Math.round(nearest(...l.points[l.points.length >> 1]).s), cm(l.y), ...l.tone, cm(l.n[0]), cm(l.n[1]), l.points.flat().map(cm)]).sort((a, b) => a[0] - b[0]);
  const entries = front.filter((w) => w.d < DOOR_M && w.n[0] * w.to[0] + w.n[1] * w.to[1] > .5).flatMap((w) => doors(w.u0, w.u1, w.seed, w.g).map(({ u, own }) => {
    const t = (u - w.u0) / (w.u1 - w.u0); return [Math.round(w.s), cm(w.a[0] + (w.b[0] - w.a[0]) * t), cm(w.base + w.foot0 + (w.foot1 - w.foot0) * t), cm(w.a[1] + (w.b[1] - w.a[1]) * t), cm(w.n[0]), cm(w.n[1]), cm(own), ...w.tone];
  })).filter(([, x, , z, nx, nz]) => { const it = nearest(x + nx * .9, z + nz * .9), c = course[it.s / step]; return it.d > Math.min(c[4], c[5]) + .6; }).sort((a, b) => a[0] - b[0]); // (no awning over the curb)
  const text = (rows) => rows.map((r) => JSON.stringify(r)).join(',\n');
  fs.writeFileSync(out, `{\n"description": "House fronts beside the phone race, from scripts/assets/phone-house-fronts.mjs. roofs: [metre, y of the roof line, wall color, outward x, z, corners x, z, ...]; doors: [metre, x, y, z, outward x, z, own number, wall color]",\n"roofs": [\n${text(roofs)}\n],\n"doors": [\n${text(entries)}\n]\n}\n`);
  console.log(roofs.length, 'roof lines', roofs.reduce((n, r) => n + r[7].length / 2 - 1, 0), 'walls', entries.length, 'doors', fs.statSync(out).size, 'bytes');
}
