#!/usr/bin/env node
// The far shores of the small phone race in one small file: node scripts/assets/phone-far-land.mjs
// Same places and heights as the full game (waterfront/art/landforms.js), with far fewer shapes, and the afternoon sun
// and the ground colors already in the corners; and the Golden Gate Bridge, which one sees over the Marina Green before the
// finish. Writes waterfront/phone-race/looks/far-land.bin:
//   Uint32 corners, indexes; Float32 scale x, y, z and origin x, y, z; Int16 x, y, z, 0 per corner; Uint8 r, g, b, haze
//   per corner (color: square root of linear light; haze: how much of the air's color it takes, 255 all); Uint16 or Uint32 indexes.
import fs from 'node:fs';
import { MeshoptSimplifier as M } from 'meshoptimizer';
import { buildLandGeometry, LANDMASSES } from '../../waterfront/art/landforms.js';
import { fbm2 } from '../../waterfront/art/noise.js';
import { SUN } from '../../waterfront/phone-race/looks/sky-light.mjs';
import { toLocal } from '../../src/geo/project.ts';
import { openGlb } from './phone-cars.mjs';

const HAZE = 85, PAINT = { paint_bridge_orange: [.6, .118, .032], paint_bridge_shadow: [.3, .055, .02], concrete: [.46, .42, .36], asphalt: [.05, .05, .05] };
const SHARE = { angel: .16, 'yerba-buena': .22, marin: .05 }, OTHER = .07;
await M.ready;
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const position = [], color = [], index = [];
for (const mass of LANDMASSES) {
  const g = buildLandGeometry([mass]), P = g.attributes.position.array, N = g.attributes.normal.array, A = g.attributes.aAlbedo.array, S = g.attributes.aShade.array, I = new Uint32Array(g.index.array), share = SHARE[mass.id] ?? OTHER;
  let kept = [], loose = [];
  if (mass.id === 'alcatraz') { // its buildings stay as they are, without what is too small to see from the city 2 km away
    const area = (a, b, c) => { const u = [0, 1, 2].map((k) => P[b * 3 + k] - P[a * 3 + k]), v = [0, 1, 2].map((k) => P[c * 3 + k] - P[a * 3 + k]); return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; };
    const built = [], ground = [];
    for (let i = 0; i < I.length; i += 3) { const [a, b, c] = [I[i], I[i + 1], I[i + 2]], kind = Math.floor(S[a] / 2); if (kind === 1 && area(a, b, c) > 14) built.push(a, b, c); else if (kind === 0) ground.push(a, b, c); else if (kind === 2) loose.push(a, b, c); }
    kept = [...M.simplify(new Uint32Array(ground), new Float32Array(P), 3, 5400, .05)[0], ...built, ...M.simplifySloppy(new Uint32Array(loose), new Float32Array(P), 3, null, 2400, .05)[0]];
  } else kept = M.simplify(I, new Float32Array(P), 3, Math.floor(I.length * share / 3) * 3, .02)[0];
  const map = new Map(), use = (v) => {
    if (map.has(v)) return map.get(v);
    const n = position.length / 3; map.set(v, n);
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2], kind = Math.floor(S[v] / 2), shade = S[v] - 2 * kind;
    let c = [A[v * 3], A[v * 3 + 1], A[v * 3 + 2]];
    if (mass.id === 'marin' || mass.id === 'angel') { // dry gold grass on the sunny faces and ridges, dark brush in the folds and on the north side
      const f = fbm2(x / 420, z / 420, 3, 5), dry = smooth(-.35, .5, nz * .9 - nx * .3 + (shade - .9) * 2.2 + f * .7 + (mass.id === 'angel' ? -.25 : .1));
      const grass = [.30, .225, .105], brush = [.040, .062, .028], cliff = smooth(.1, .3, 1 - ny) * (1 - smooth(20, 150, y));
      c = grass.map((g0, i) => (g0 * dry + brush[i] * (1 - dry)) * (.85 + .3 * f) * (1 - cliff) + [.24, .17, .11][i] * cliff);
    }
    const sun = Math.max(0, nx * SUN[0] + ny * SUN[1] + nz * SUN[2]), sky = .5 + .5 * ny;
    c = c.map((v0, i) => v0 * shade * (sun * [3.3, 3.0, 2.5][i] + sky * [.42, .55, .78][i]) / Math.PI * 1.25);
    position.push(x, y, z); color.push(...c.map((q) => Math.round(Math.sqrt(Math.min(1, q)) * 255)), 255);
    return n;
  };
  const before = index.length;
  for (let i = 0; i < kept.length; i += 3) index.push(use(kept[i]), use(kept[i + 1]), use(kept[i + 2]));
  console.log(mass.id, I.length / 3, '->', (index.length - before) / 3);
}

// The bridge: the full game's own copy for the distance (golden-gate-span.glb, far_bridge) and the two main cables, which that copy
// leaves out. 4 km away a meter is a quarter of a pixel, so the cables are drawn 2.6 m thick (.9 m in truth).
{
  const read = (file) => fs.readFileSync(new URL(`../../${file}`, import.meta.url)), glb = openGlb(read('public/models/golden-gate-span.glb'));
  const place = JSON.parse(read('content/landmarks.json')).landmarks.find((it) => it.id === 'golden-gate-bridge'), foot = toLocal(place.lat, place.lon), turn = place.headingDeg * Math.PI / 180;
  // (its own frame: +x east of the deck, -z north along it, the south tower at 0, the north tower at -1,280)
  const world = ([x, y, z]) => [foot.x + x * Math.cos(turn) - z * Math.sin(turn), y, foot.z + x * Math.sin(turn) + z * Math.cos(turn)];
  const seen = new Map(), before = index.length;
  const corner = (at, rgb) => { const key = [...at.map((v) => v.toFixed(2)), ...rgb].join(); if (!seen.has(key)) { seen.set(key, position.length / 3); position.push(...at); color.push(...rgb, HAZE); } return seen.get(key); };
  const face = (points, paint) => {
    const [a, b, c] = points.map(world), u = b.map((v, i) => v - a[i]), v = c.map((w, i) => w - a[i]), across = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...across);
    if (!l) return;
    const sun = Math.max(0, across.reduce((sum, w, i) => sum + w * SUN[i], 0) / l), rgb = paint.map((p, i) => Math.round(Math.sqrt(Math.min(1, p * (sun * [3.3, 3, 2.5][i] + [.9, .9, 1][i]) / Math.PI * 1.25)) * 255));
    index.push(corner(a, rgb), corner(b, rgb), corner(c, rgb));
  };
  for (const { attributes, indices, material } of glb.doc.meshes[glb.doc.nodes.find((it) => it.name === 'far_bridge').mesh].primitives) {
    const paint = PAINT[glb.doc.materials[material].name], at = glb.values(attributes.POSITION).values, order = glb.values(indices).values;
    for (let i = 0; i < order.length; i += 3) face([0, 1, 2].map((k) => [...at.subarray(order[i + k] * 3, order[i + k] * 3 + 3)]), paint);
  }
  const side = (d) => 222 - .4257 * d - 32 * d / 343 * (1 - d / 343), cable = (z) => (z > 0 ? side(z) : z < -1280 ? side(-1280 - z) : 79 + 143 * ((z + 640) / 640) ** 2);
  for (const x of [-13.7, 13.7]) for (let k = 0; k < 48; k++) {
    const [z, to] = [343 - k * 1966 / 48, 343 - (k + 1) * 1966 / 48], points = [[x, cable(z) - 1.3, z], [x, cable(to) - 1.3, to], [x, cable(to) + 1.3, to], [x, cable(z) + 1.3, z]];
    face([points[0], points[1], points[2]], PAINT.paint_bridge_orange); face([points[0], points[2], points[3]], PAINT.paint_bridge_orange); // (seen from the city, the east)
  }
  console.log('bridge', (index.length - before) / 3);
}
const n = position.length / 3, low = [1e9, 1e9, 1e9], high = [-1e9, -1e9, -1e9];
position.forEach((v, i) => { low[i % 3] = Math.min(low[i % 3], v); high[i % 3] = Math.max(high[i % 3], v); });
const scale = low.map((v, i) => (high[i] - v) / 65534), head = Buffer.alloc(32), wide = n > 65535;
head.writeUInt32LE(n, 0); head.writeUInt32LE(index.length, 4);
[...scale, ...low.map((v, i) => v + 32767 * scale[i])].forEach((v, i) => head.writeFloatLE(v, 8 + i * 4));
const at = new Int16Array(n * 4);
position.forEach((v, i) => { const k = i % 3; at[Math.floor(i / 3) * 4 + k] = Math.round((v - low[k]) / scale[k]) - 32767; });
const out = Buffer.concat([head, Buffer.from(at.buffer), Buffer.from(Uint8Array.from(color)), Buffer.from((wide ? Uint32Array : Uint16Array).from(index).buffer)]);
fs.writeFileSync(new URL('../../waterfront/phone-race/looks/far-land.bin', import.meta.url), out);
console.log(n, 'corners', index.length / 3, 'triangles', out.length, 'bytes');
