#!/usr/bin/env node
// The far shores of the small phone race in one small file: node scripts/assets/phone-far-land.mjs (with FC_COURSE=gate: of the second course)
// Same places and heights as the full game (waterfront/art/landforms.js), with far fewer shapes, and the afternoon sun
// and the ground colors already in the corners; and the two bridges: the Golden Gate over the Marina Green before the finish,
// the Bay Bridge behind the Ferry Building on the way back. Writes waterfront/phone-race/looks/far-land.bin:
//   Uint32 corners, indexes; Float32 scale x, y, z and origin x, y, z; Int16 x, y, z, 0 per corner; Uint8 r, g, b, haze
//   per corner (color: square root of linear light; haze: how much of the air's color it takes, 255 all); Uint16 or Uint32 indexes.
import fs from 'node:fs';
import { MeshoptSimplifier as M } from 'meshoptimizer';
import { buildLandGeometry, LANDMASSES } from '../../waterfront/art/landforms.js';
import { fbm2 } from '../../waterfront/art/noise.js';
import { SUN } from '../../waterfront/phone-race/looks/sky-light.mjs';
import { toLocal } from '../../src/geo/project.ts';
import { openGlb } from './phone-cars.mjs';
import { courseFile, NOW } from './phone-course.mjs';

const PAINT = { paint_bridge_orange: [.6, .118, .032], paint_bridge_shadow: [.3, .055, .02], concrete: [.46, .42, .36], asphalt: [.05, .05, .05], paint_bridge_grey: [.31, .35, .38], paint_bridge_grey_dark: [.16, .18, .2] };
// (the Bay Bridge's main cables, every 40 m from Yerba Buena Island to the city, m over the water: read off the model)
const BAY_CABLE = [67, 72, 83, 95, 106, 124, 142, 156, 148, 132, 115, 103, 94, 84, 78, 74, 73, 74, 78, 84, 94, 103, 116, 127, 148, 156, 146, 133, 125, 114, 105, 100, 94, 90, 87, 87, 90, 94, 100, 108, 114, 125, 137, 148, 156, 141, 128, 114, 98, 91, 83, 76, 74, 73, 76, 80, 87, 97, 108, 121, 138, 156, 149, 119, 102, 81, 67, 58];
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

/**
 * A bridge from the full game's model, in the tones of the afternoon. `nodes`: its parts that are taken; `cables`: { x, points: [[z, y], ...] },
 * its two main cables, drawn anew without the hangers: 2 to 4 km away a hanger is a tenth of a pixel. A cable is `thick` m high
 * (.9 m in truth), or it would come and go from pixel to pixel. `haze`: how much of the air's color it takes (255 all, as the land).
 * A model has its own frame: +x across the deck, -z along it where its heading points. `from`: the city sees its +x side (1) or its
 * -x side (-1), from below, so the faces that look the other way stay out, and the narrow sides of the truss with them.
 */
function bridge({ id, file, nodes, cables, thick, haze, from }) {
  const read = (name) => fs.readFileSync(new URL(`../../${name}`, import.meta.url)), glb = openGlb(read(`public/models/${file}`)), before = index.length, seen = new Map();
  const place = JSON.parse(read('content/landmarks.json')).landmarks.find((it) => it.id === id), foot = toLocal(place.lat, place.lon), turn = place.headingDeg * Math.PI / 180;
  const world = ([x, y, z]) => [foot.x + x * Math.cos(turn) - z * Math.sin(turn), y, foot.z + x * Math.sin(turn) + z * Math.cos(turn)];
  const corner = (at, rgb) => { const key = [...at.map((v) => v.toFixed(2)), ...rgb].join(); if (!seen.has(key)) { seen.set(key, position.length / 3); position.push(...at); color.push(...rgb, haze); } return seen.get(key); };
  function face(points, paint, truss) {
    const [p, q, r] = points, over = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]), out = (q[1] - p[1]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[1] - p[1]), along = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]), size = Math.hypot(over, out, along);
    if (out * from < -.05 * size || over > .5 * size || (truss && Math.abs(out) < .6 * size)) return;
    const [a, b, c] = points.map(world), u = b.map((v, i) => v - a[i]), v = c.map((w, i) => w - a[i]), across = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...across);
    if (!l) return;
    const sun = Math.max(0, across.reduce((sum, w, i) => sum + w * SUN[i], 0) / l), rgb = paint.map((p, i) => Math.round(Math.sqrt(Math.min(1, p * (sun * [3.3, 3, 2.5][i] + [.9, .9, 1][i]) / Math.PI * 1.25)) * 255));
    index.push(corner(a, rgb), corner(b, rgb), corner(c, rgb));
  }
  for (const name of nodes) for (const { attributes, indices, material } of glb.doc.meshes[glb.doc.nodes.find((it) => it.name === name).mesh].primitives) {
    const paint = PAINT[glb.doc.materials[material].name], at = glb.values(attributes.POSITION).values, order = glb.values(indices).values;
    if (paint) for (let i = 0; i < order.length; i += 3) face([0, 1, 2].map((k) => [...at.subarray(order[i + k] * 3, order[i + k] * 3 + 3)]), paint, name === 'deck');
  }
  for (const x of [-cables.x, cables.x]) cables.points.slice(1).forEach(([to, high], k) => {
    const [z, low] = cables.points[k], t = thick / 2, p = [[x, low - t, z], [x, high - t, to], [x, high + t, to], [x, low + t, z]];
    for (const order of [[0, 1, 2], [0, 2, 3], [2, 1, 0], [3, 2, 0]]) face(order.map((i) => p[i]), cables.paint);
  });
  console.log(id, (index.length - before) / 3);
}
const steps = (from, to, n, y) => Array.from({ length: n + 1 }, (_, k) => from + (to - from) * k / n).map((z) => [z, y(z)]);
const side = (d) => 222 - .4257 * d - 32 * d / 343 * (1 - d / 343); // (a side span of the Golden Gate, d m from its tower)
if (NOW.bridges) bridge({ id: 'golden-gate-bridge', file: 'golden-gate-span.glb', nodes: ['far_bridge'], thick: 2.6, haze: 85, from: 1,
  cables: { x: 13.7, paint: PAINT.paint_bridge_orange, points: steps(343, -1623, 48, (z) => (z > 0 ? side(z) : z < -1280 ? side(-1280 - z) : 79 + 143 * ((z + 640) / 640) ** 2)) } });
if (NOW.bridges) bridge({ id: 'bay-bridge-west', file: 'bay-bridge-west.glb', nodes: ['towers', 'deck', 'anchorages'], thick: 1.5, haze: 255, from: -1,
  cables: { x: 10, paint: PAINT.paint_bridge_grey, points: BAY_CABLE.map((y, k) => [-640 + 40 * k, y]) } });
const n = position.length / 3, low = [1e9, 1e9, 1e9], high = [-1e9, -1e9, -1e9];
position.forEach((v, i) => { low[i % 3] = Math.min(low[i % 3], v); high[i % 3] = Math.max(high[i % 3], v); });
const scale = low.map((v, i) => (high[i] - v) / 65534), head = Buffer.alloc(32), wide = n > 65535;
head.writeUInt32LE(n, 0); head.writeUInt32LE(index.length, 4);
[...scale, ...low.map((v, i) => v + 32767 * scale[i])].forEach((v, i) => head.writeFloatLE(v, 8 + i * 4));
const at = new Int16Array(n * 4);
position.forEach((v, i) => { const k = i % 3; at[Math.floor(i / 3) * 4 + k] = Math.round((v - low[k]) / scale[k]) - 32767; });
const out = Buffer.concat([head, Buffer.from(at.buffer), Buffer.from(Uint8Array.from(color)), Buffer.from((wide ? Uint32Array : Uint16Array).from(index).buffer)]);
fs.writeFileSync(courseFile('looks/far-land.bin'), out);
console.log(n, 'corners', index.length / 3, 'triangles', out.length, 'bytes');
