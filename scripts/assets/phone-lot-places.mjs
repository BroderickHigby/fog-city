// Puts parked cars into the painted bays of the large parking lot at the last corner (metres 4,570 to 4,860, left): it reads the
// white lines from the packed street, takes the space between two neighbors as a bay and leaves some empty. Nothing in reach of
// the race stands there, so these cars are only drawn. Writes looks/lot.json. Run it after each new street bake:
//   node scripts/assets/phone-lot-places.mjs STREET_DIR waterfront/phone-race/looks/lot.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStreet } from './phone-street-file.mjs';
import { raceSurroundings } from './phone-people-places.mjs';

const FROM = 4570, TO = 4860, REACH_M = 62, FULL = .72, WHITE = 225;
const PAINTS = ['#d9d9d6', '#c3c6c8', '#393b3f', '#45494f', '#6b7075', '#8e9296', '#e6e3da', '#35496b', '#7a2626', '#4d6156', '#4a443e', '#b0a48c'], MODELS = ['sedan', 'sedan', 'sedan', 'compact-hatch', 'compact-hatch', 'utility-suv', 'utility-suv'];

/** Straight strokes from many short pieces [[x, z], [x, z]]: [{ d: [x, z] direction, off: distance of the line from the origin, a, b: from, to along d }]. */
export function strokes(pieces) {
  const lines = [], ox = pieces[0]?.[0][0] ?? 0, oz = pieces[0]?.[0][1] ?? 0;
  for (const [p, q] of pieces) {
    let dx = q[0] - p[0], dz = q[1] - p[1]; const l = Math.hypot(dx, dz); if (l < .5) continue; dx /= l; dz /= l; if (dx < 0 || (dx === 0 && dz < 0)) { dx = -dx; dz = -dz; }
    const mx = (p[0] + q[0]) / 2 - ox, mz = (p[1] + q[1]) / 2 - oz, along = mx * dx + mz * dz;
    // (the two are close when each one's middle lies on the other's line)
    let it = lines.find((n) => Math.abs(n.d[0] * dz - n.d[1] * dx) < .05 && Math.abs((mx - n.m[0]) * -n.d[1] + (mz - n.m[1]) * n.d[0]) < .16 && Math.abs((mx - n.m[0]) * n.d[0] + (mz - n.m[1]) * n.d[1]) < n.half + l / 2 + .3);
    if (!it) { lines.push({ d: [dx, dz], m: [mx, mz], half: l / 2 }); continue; }
    const t = (mx - it.m[0]) * it.d[0] + (mz - it.m[1]) * it.d[1], a = Math.min(-it.half, t - l / 2), b = Math.max(it.half, t + l / 2); it.m = [it.m[0] + it.d[0] * (a + b) / 2, it.m[1] + it.d[1] * (a + b) / 2]; it.half = (b - a) / 2;
  }
  return lines.map((n) => ({ d: n.d, x: n.m[0] + ox, z: n.m[1] + oz, long: n.half * 2 }));
}
/** The space between neighbor strokes: [{ x, z, d }]. */
export function bays(lines) {
  const out = [], fit = lines.filter((n) => n.long > 3.6 && n.long < 8);
  fit.forEach((a, i) => { for (const b of fit.slice(i + 1)) {
    if (Math.abs(a.d[0] * b.d[1] - a.d[1] * b.d[0]) > .05) continue;
    const ex = b.x - a.x, ez = b.z - a.z, wide = Math.abs(ex * -a.d[1] + ez * a.d[0]), shift = Math.abs(ex * a.d[0] + ez * a.d[1]); if (wide > 2.35 && wide < 3.5 && shift < 2.4) out.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, d: a.d });
  } });
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, out] = process.argv.slice(2); if (!dir || !out) throw new Error('usage: phone-lot-places.mjs STREET_DIR OUT.json');
  const { load } = await openStreet(dir), { around, at, race } = await raceSurroundings(dir), { streams: { p, c }, index } = load('over'), pieces = [], { points, step } = race;
  const beside = (x, z) => { let best = Infinity, i = 0; points.forEach((q, k) => { const d = Math.hypot(q[0] - x, q[1] - z); if (d < best) { best = d; i = k; } }); const q = points[i]; return { s: i * step, d: best, lat: (x - q[0]) * Math.cos(q[3]) + (z - q[1]) * Math.sin(q[3]), left: q[4] }; };
  for (let i = 0; i < index.length; i += 3) {
    if (c[index[i] * 4] < WHITE || c[index[i] * 4 + 2] < WHITE) continue;
    const v = [0, 1, 2].map((j) => [p[index[i + j] * 3], p[index[i + j] * 3 + 2]]), pairs = [[0, 1], [1, 2], [0, 2]].map(([a, b]) => [Math.hypot(v[a][0] - v[b][0], v[a][1] - v[b][1]), v[a], v[b]]).sort((a, b) => b[0] - a[0]), here = beside(...v[0]);
    if (here.s >= FROM && here.s <= TO && here.lat < 0 && here.d < REACH_M) pieces.push([pairs[0][1], pairs[0][2]]);
  }
  let state = 4680; const random = () => { state = (Math.imul(state, 1103515245) + 12345) >>> 0; return (state >>> 8) / 16777216; }, cars = [], found = bays(strokes(pieces));
  for (const { x, z, d } of found) {
    const here = beside(x, z), keep = random() < FULL, nose = random() < .85 ? 1 : -1, model = MODELS[Math.floor(random() * MODELS.length)], paint = PAINTS[Math.floor(random() * PAINTS.length)];
    if (!keep || here.d < here.left + 3.5 || cars.some((q) => Math.hypot(q.x - x, q.z - z) < 2.3)) continue;
    const y = at(here.s, here.lat).y, free = [-2, -1, 0, 1, 2].every((t) => { const q = [x + d[0] * t, z + d[1] * t], floor = around.floor(q[0], q[1], y - .2); return floor !== null && around.room(q[0], floor, q[1], .8); }); if (!free) continue;
    cars.push({ x: +x.toFixed(2), z: +z.toFixed(2), heading: +Math.atan2(d[0] * nose, -d[1] * nose).toFixed(3), model, paint });
  }
  fs.writeFileSync(out, `[\n${cars.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`); console.log(pieces.length, 'pieces of paint', found.length, 'bays', cars.length, 'cars');
}
