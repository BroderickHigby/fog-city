// The parked cars of the small race (waterfront/phone-race/looks/parked.js): sedan, hatchback and SUV of the city's fleet in two
// shapes, one for the few cars beside you and one for the rest of the street. Neither has a picture: each corner has a tone
// (paint, glass, chrome, a lamp) and how light it is, so lamps, windows and rims have sharp edges close up, and the
// graphics memory of three pictures is free. What nobody on the road can see is left out: seats behind dark glass, and
// the underside. What closes the car is added: a dark core behind the holes for the rear lamps, a disc in each wheel, and the
// strip of paint between a window and its black frame is black too. The license plates get their letters (near only).
//   node scripts/assets/phone-parked-cars.mjs            writes waterfront/phone-race/looks/parked-cars.bin (needs python3 with Pillow)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { plateCorners, plateLetters } from '../../waterfront/phone-race/looks/plate-letters.mjs';
import { openGlb } from './phone-cars.mjs';

const TOP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const TO = path.join(TOP, 'waterfront/phone-race/looks/parked-cars.bin'), MODELS = Object.freeze(['sedan', 'compact-hatch', 'utility-suv']);
/** What the plates say: words that the letters of plate-letters.mjs can write. */
const PLATES = Object.freeze({ sedan: 'FOGGY', 'compact-hatch': 'GOT FOG', 'utility-suv': 'GO CITY' }), PLATE = [.306, .155]; // (meters)
/** Each tone: [red, green, blue, 1: it takes the car's paint, roughness]. */
export const TONES = Object.freeze({
  paint: [1, 1, 1, 1, .34], glass: [.022, .028, .034, 0, .06], dark: [.026, .027, .029, 0, .62], gloss: [.03, .03, .032, 0, .2], chrome: [.55, .56, .57, 0, .22],
  white: [.72, .74, .75, 0, .12], red: [.34, .014, .009, 0, .14], rim: [.42, .43, .45, 0, .32], rubber: [.017, .017, .018, 0, .86],
  plate: [.70, .71, .68, 0, .45],
});
const NAMES = Object.keys(TONES), modelFile = (model) => path.join(TOP, `public/models/waterfront-fleet/${model}.glb`);
/** Material of the fleet: [tone, triangles near and far, the most a surface may move near and far, metres]. */
const PARTS = Object.freeze({
  paint: ['paint', [1500, 400], [.005, .03]], fleet_glass: ['glass', [180, 80], [.004, .03]], plastic: ['dark', [450, 100], [.006, .04]], fascia: ['gloss', [220, 60], [.005, .03]], metal: ['chrome', [180, 40], [.006, .04]],
  core: ['dark', [6, 6], [.001, .001]], hub: ['dark', [96, 0], [.001, .001]], hub_far: ['dark', [0, 48], [.001, .001]], plate: ['plate', [4, 4], [.001, .001]], letters: ['dark', [120, 0], [.0001, .001]],
  light_headlight: ['white', [48, 29], [.002, .02]], light_taillight: ['red', [60, 36], [.002, .02]], alloy: ['rim', [560, 170], [.004, .03]], rubber: ['rubber', [450, 224], [.006, .03]],
});
const oct = (x, y, z) => { const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; let u = x / l, v = z / l; if (y < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)]; return [Math.round(u * 127), Math.round(v * 127)]; };

/** How light a picture is at (u, v), 0 to 1. */
function lightOf(bytes) {
  const code = 'import io,sys\nfrom PIL import Image\nsys.stdout.buffer.write(Image.open(io.BytesIO(sys.stdin.buffer.read())).convert("L").resize((1024, 1024)).tobytes())', px = 1024;
  const grey = execFileSync('python3', ['-I', '-c', code], { input: bytes, maxBuffer: 2 ** 22 }), on = (x) => Math.max(0, Math.min(px - 1, Math.floor((x - Math.floor(x)) * px)));
  return (u, v) => grey[on(v) * px + on(u)] / 255;
}

/**
 * The paint's picture is white where the car has its paint and nearly black where it has none: round the windows, inside the
 * holes of the lamps, along the sills. The surface is cut where the picture changes, and each side has its own corners and its
 * own tone: paint, and black, glossy up at the windows and dull down at the sills. light(u, v): the picture; frame(x, y, z):
 * black there too (`framesOf`).
 */
export function apart({ p, n, shade, uv, index }, light, frame = () => false) {
  const at = { p: [...p], n: [...n], shade: [...shade], uv: [...uv] }, out = { p: [], n: [], shade: [], tone: [], index: [] }, own = new Map(), between = new Map(), places = new Map(), crossed = new Map();
  const spot = (id) => { const name = [0, 1, 2].map((d) => Math.round(at.p[id * 3 + d] * 1e4)).join(); if (!places.has(name)) places.set(name, places.size); return places.get(name); };
  const edge = (a, b) => { const [x, y] = [spot(a), spot(b)]; return x < y ? `${x},${y}` : `${y},${x}`; }, long = (a, b) => Math.hypot(...[0, 1, 2].map((d) => at.p[a * 3 + d] - at.p[b * 3 + d]));
  /** A new corner between two, `k` of the way. */
  function mix(a, b, k) {
    const name = a < b ? `${a},${b},${k.toFixed(4)}` : `${b},${a},${(1 - k).toFixed(4)}`; if (between.has(name)) return between.get(name);
    const id = at.shade.length, go = (list, items) => { for (let d = 0; d < items; d++) list.push(list[a * items + d] + (list[b * items + d] - list[a * items + d]) * k); };
    go(at.p, 3); go(at.n, 3); go(at.uv, 2); go(at.shade, 1); between.set(name, id); return id;
  }
  /** Is a point of a triangle black? (On an edge the picture is read a little inside: an island of the picture ends there.) */
  const black = (t, w) => { const k = w.map((x) => x * .96 + .04 / 3), mean = (list, items) => Array.from({ length: items }, (_, d) => t.reduce((sum, id, i) => sum + list[id * items + d] * k[i], 0)); return light(...mean(at.uv, 2)) < .42 || frame(...mean(at.p, 3)); };
  /** How one straight line divides a triangle: { lone, dark, k1, k2, fits }, lone: the corner that stands alone (-1: no line). */
  function divide(t) {
    const is = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((w) => black(t, w)), few = is.filter(Boolean).length;
    if (few % 3 === 0) return { lone: -1, dark: is[0], fits: [[.34, .33, .33], [.6, .2, .2], [.2, .6, .2], [.2, .2, .6], [.5, .5, 0], [0, .5, .5], [.5, 0, .5]].every((w) => black(t, w) === is[0]) };
    const lone = is.findIndex((v) => v === (few === 1)), other = [(lone + 1) % 3, (lone + 2) % 3], on = (to, k) => { const w = [0, 0, 0]; w[lone] = 1 - k; w[to] = k; return w; };
    const [k1, k2] = other.map((to) => {
      const name = edge(t[lone], t[to]), first = spot(t[lone]) < spot(t[to]), had = crossed.get(name); if (had !== undefined) return first ? had : 1 - had;
      let lo = 0, hi = 1; for (let i = 0; i < 9; i++) { const k = (lo + hi) / 2; if (black(t, on(to, k)) === is[lone]) lo = k; else hi = k; }
      const k = Math.min(.97, Math.max(.03, (lo + hi) / 2)); crossed.set(name, first ? k : 1 - k); return k;
    });
    const line = (s, out) => { const a = on(other[0], k1), b = on(other[1], k2), m = a.map((v, i) => v + (b[i] - v) * s), size = Math.max(long(t[lone], t[other[0]]), long(t[lone], t[other[1]])), step = Math.min(.25, .008 / size); return m.map((v, i) => { const to = i === lone ? 1 : 0; return out ? v - (to - v) * step : v + (to - v) * step; }); };
    const fits = [.2, .5, .8].every((s) => black(t, line(s, false)) === is[lone] && (Math.min(...line(s, true)) < 0 || black(t, line(s, true)) !== is[lone]));
    return { lone, dark: is[lone], k1, k2, fits };
  }
  let all = []; for (let i = 0; i < index.length; i += 3) all.push(index.slice(i, i + 3));
  // Where no line fits, the longest edge gets a corner in its middle, in both triangles that share it: no gap opens.
  for (let round = 0; round < 7; round++) {
    const marked = new Set();
    crossed.clear();
    for (const t of all) if (!divide(t).fits) { const [size, a, b] = [0, 1, 2].map((i) => [long(t[i], t[(i + 1) % 3]), t[i], t[(i + 1) % 3]]).sort((x, y) => y[0] - x[0])[0]; if (size > .05) marked.add(edge(a, b)); }
    if (!marked.size) break;
    all = all.flatMap((t) => {
      const cut = [0, 1, 2].map((i) => marked.has(edge(t[i], t[(i + 1) % 3]))), many = cut.filter(Boolean).length; if (!many) return [t];
      const turn = many === 1 ? cut.indexOf(true) : many === 2 ? (cut.indexOf(false) + 1) % 3 : 0, [a, b, c] = [0, 1, 2].map((i) => t[(turn + i) % 3]), ab = mix(a, b, .5);
      if (many === 1) return [[a, ab, c], [ab, b, c]];
      const bc = mix(b, c, .5); if (many === 2) return [[ab, b, bc], [a, ab, bc], [a, bc, c]];
      const ca = mix(c, a, .5); return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]];
    });
  }
  function put(t, dark) {
    const tone = NAMES.indexOf(!dark ? 'paint' : (at.p[t[0] * 3 + 1] + at.p[t[1] * 3 + 1] + at.p[t[2] * 3 + 1]) / 3 > .75 ? 'gloss' : 'dark');
    for (const id of t) {
      const name = id * NAMES.length + tone;
      if (!own.has(name)) { own.set(name, out.tone.length); out.tone.push(tone); out.shade.push(at.shade[id]); for (let d = 0; d < 3; d++) { out.p.push(at.p[id * 3 + d]); out.n.push(at.n[id * 3 + d]); } }
      out.index.push(own.get(name));
    }
  }
  crossed.clear();
  for (const t of all) {
    const { lone, dark, k1, k2 } = divide(t);
    if (lone < 0) { put(t, dark); continue; }
    const [a, b, c] = [0, 1, 2].map((i) => t[(lone + i) % 3]), ab = mix(a, b, k1), ac = mix(a, c, k2);
    put([a, ab, ac], dark); put([ab, b, c], !dark); put([ab, c, ac], !dark);
  }
  return out;
}

/** A part of flat pieces: faces = [[corner, corner, corner, corner, direction], ...]. */
function flat(faces) {
  const out = { p: [], n: [], shade: [], index: [] };
  for (const { corners, to } of faces) { const first = out.p.length / 3; for (const c of corners) { out.p.push(...c); out.n.push(...to); out.shade.push(1); } for (let i = 2; i < corners.length; i++) out.index.push(first, first + i - 1, first + i); }
  return out;
}

/**
 * On the SUV a strip of paint runs between the rear side window and its black frame, with a torn edge. Seen from the side, what
 * lies between glass and black in a strip narrower than `wide` meters belongs to the frame. Returns frame(x, y, z).
 */
export function framesOf({ paint, fleet_glass: glass }, light, wide = .15) {
  const step = .01, z0 = -2.6, y0 = .5, across = 520, high = 140, side = .35, r = Math.round(wide / 2 / step), seen = new Uint8Array(across * high); let low = Infinity;
  const fill = ({ p, index }, is) => {
    for (let i = 0; i < index.length; i += 3) {
      const t = index.slice(i, i + 3); if (t.some((id) => p[id * 3] < side)) continue; // (one side: the other one is its mirror)
      const [a, b, c] = t.map((id) => [(p[id * 3 + 2] - z0) / step, (p[id * 3 + 1] - y0) / step]), area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (Math.abs(area) < 1e-6) continue;
      const range = (d, most) => [Math.max(0, Math.floor(Math.min(a[d], b[d], c[d]))), Math.min(most - 1, Math.ceil(Math.max(a[d], b[d], c[d])))], [[u0, u1], [v0, v1]] = [range(0, across), range(1, high)];
      for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) {
        const k1 = ((b[0] - u) * (c[1] - v) - (b[1] - v) * (c[0] - u)) / area, k2 = ((c[0] - u) * (a[1] - v) - (c[1] - v) * (a[0] - u)) / area, k = [k1, k2, 1 - k1 - k2];
        if (Math.min(...k) >= -.02 && is(t, k)) seen[v * across + u] = 1;
      }
    }
  };
  fill(glass, () => true); seen.forEach((on, i) => { if (on) low = Math.min(low, Math.floor(i / across)); });
  fill(paint, (t, k) => light(...[0, 1].map((d) => t.reduce((sum, id, i) => sum + paint.uv[id * 2 + d] * k[i], 0))) < .42);
  const disc = []; for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) if (u * u + v * v <= r * r) disc.push([u, v]);
  const near = (from, what) => Uint8Array.from(from, (_, i) => { const u = i % across, v = (i - u) / across; return disc.some(([a, b]) => u + a >= 0 && u + a < across && v + b >= 0 && v + b < high && from[(v + b) * across + u + a] === what) ? 1 : 0; });
  const closed = near(near(seen, 1), 0); // (grown by r, then taken back by r: 1 is outside)
  return (x, y, z) => { const u = Math.round((z - z0) / step), v = Math.round((y - y0) / step); return Math.abs(x) > side && v > low && v < high && u >= 0 && u < across && !closed[v * across + u]; };
}

/** What closes the car: a dark core behind the rear lamps (one looked through their holes at the street), and a disc in each wheel, seen from both sides. */
function closers({ paint, light_taillight: lamps, rubber }) {
  const range = (list, d, keep = () => true) => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < list.length; i += 3) if (keep(list, i)) { lo = Math.min(lo, list[i + d]); hi = Math.max(hi, list[i + d]); } return [lo, hi]; };
  const [low, high] = range(lamps.p, 1), back = range(lamps.p, 2)[0] - .015, front = back - .95, top = high + .1, bottom = low - .3;
  let half = Infinity; for (let z = front; z < back; z += .1) half = Math.min(half, range(paint.p, 0, (l, i) => Math.abs(l[i + 2] - z) < .12 && l[i + 1] > low - .1 && l[i + 1] < high)[1]);
  half -= .05;
  const core = flat([
    { corners: [[-half, bottom, back], [half, bottom, back], [half, top, back], [-half, top, back]], to: [0, 0, 1] },
    ...[-1, 1].map((x) => ({ corners: [[x * half, bottom, front], [x * half, bottom, back], [x * half, top, back], [x * half, top, front]], to: [x, 0, 0] })),
  ]);
  const discs = (many) => flat([-1, 1].flatMap((x) => [-1, 1].flatMap((z) => {
    const mine = (l, i) => Math.sign(l[i]) === x && Math.sign(l[i + 2]) === z, [y0, y1] = range(rubber.p, 1, mine), [z0, z1] = range(rubber.p, 2, mine), [x0, x1] = range(rubber.p, 0, mine), r = (y1 - y0) / 2 * .9, inner = x > 0 ? x0 + .03 : x1 - .03;
    return [-1, 1].map((to) => ({ corners: Array.from({ length: many }, (_, i) => [inner, (y0 + y1) / 2 - to * r * Math.sin(i / many * Math.PI * 2), (z0 + z1) / 2 + r * Math.cos(i / many * Math.PI * 2)]), to: [to, 0, 0] }));
  })));
  return { core, hub: discs(14), hub_far: discs(8) }; // (the simplifier left half a disc)
}

/** The two license plates (plain chrome in the fleet, and too high) leave the metal: { plate, letters }. */
function platesOf(metal, text) {
  const { p, n, index } = metal, found = new Map(), rest = [];
  for (let i = 0; i < index.length; i += 3) {
    const t = index.slice(i, i + 3), end = Math.sign(p[t[0] * 3 + 2]); if (t.some((id) => Math.abs(Math.abs(p[id * 3]) - PLATE[0] / 2) > .002 || Math.abs(p[id * 3 + 2]) < 1.8)) { rest.push(...t); continue; }
    if (!found.has(end)) found.set(end, { points: [], to: n.slice(t[0] * 3, t[0] * 3 + 3) }); found.get(end).points.push(...t.map((id) => p.slice(id * 3, id * 3 + 3)));
  }
  metal.index = rest; if (found.size !== 2) throw new Error(`${found.size} plates`);
  const letters = { p: [], n: [], shade: [], index: [] }, plate = flat([...found.values()].map(({ points, to }) => {
    const [a, b, c, d] = plateCorners(points, to), high = Math.hypot(...[0, 1, 2].map((k) => d[k] - a[k])), cut = Math.max(0, 1 - PLATE[1] / high) / 2, on = (from, up) => (s) => from.map((v, k) => v + (up[k] - v) * s), [left, right] = [on(a, d), on(b, c)];
    const corners = [left(cut), right(cut), right(1 - cut), left(1 - cut)], own = plateLetters(corners, text), first = letters.shade.length;
    letters.p.push(...own.position); letters.n.push(...own.normal); letters.shade.push(...Array(own.position.length / 3).fill(1)); letters.index.push(...own.index.map((i) => i + first));
    return { corners, to };
  }));
  return { plate, letters };
}

/** The triangles of one car by material, in the car's own space: { [material]: { p, n, shade, index, tone? } }. tone: of each corner, where a part has more than one. text: on its plates. */
export function partsOfCar(glb, text) {
  const { doc, values, picture } = openGlb(glb), out = {};
  const visit = (id, [x, y, z]) => {
    const node = doc.nodes[id], at = (node.translation ?? [0, 0, 0]).map((v, d) => v + [x, y, z][d]);
    if (node.rotation || node.scale) throw new Error('a turned part is not known here: ' + node.name);
    for (const { attributes, indices, material } of node.mesh === undefined ? [] : doc.meshes[node.mesh].primitives) {
      const name = doc.materials[material].name, part = out[name] ??= { p: [], n: [], shade: [], uv: [], index: [] }, first = part.p.length / 3, p = values(attributes.POSITION).values, n = values(attributes.NORMAL).values, c = attributes.COLOR_0 === undefined ? null : values(attributes.COLOR_0);
      for (let i = 0; i < p.length; i++) { part.p.push(p[i] + at[i % 3]); part.n.push(n[i]); }
      // (the exhaust hangs in the dark under the car: as light as the chrome up on the body it was a white stick)
      // (and the mirrors inside the rear lamps lie behind dark glass: as light as chrome they were two torn pieces of paper)
      const under = (i) => { const [x, y, z] = [0, 1, 2].map((d) => p[i * 3 + d] + at[d]); return name !== 'metal' ? 1 : y < .4 ? .2 : z > 1.7 && Math.abs(x) > .45 && y > .7 ? .1 : 1; };
      for (let i = 0; i < p.length / 3; i++) part.shade.push((c ? Math.max(...[0, 1, 2].map((k) => c.values[i * c.items + k])) : 1) * under(i));
      if (name === 'paint') part.uv.push(...values(attributes.TEXCOORD_0).values);
      for (const i of values(indices).values) part.index.push(first + i);
    }
    for (const child of node.children ?? []) visit(child, at);
  };
  for (const id of doc.scenes[doc.scene ?? 0].nodes) visit(id, [0, 0, 0]);
  const { index } = doc.materials.find((m) => m.name === 'paint').pbrMetallicRoughness.baseColorTexture, texture = doc.textures[index];
  const light = lightOf(picture(doc.images[texture.extensions?.EXT_texture_webp?.source ?? texture.source]));
  return { ...out, ...closers(out), ...platesOf(out.metal, text), paint: apart(out.paint, light, framesOf(out, light)) };
}

/** What one can see from the road, with corners that are the same stored once. `whole`: also what looks down. */
export function seen({ p, n, shade, index, tone = [] }, whole = false) {
  const to = [], own = new Map(), q = [], m = [], s = [], k = [], ids = [];
  for (let i = 0; i < p.length / 3; i++) { const key = [...[0, 1, 2].map((d) => Math.round(p[i * 3 + d] * 1000)), ...oct(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]).map((v) => Math.round(v / 4)), tone[i]].join(); let id = own.get(key); if (id === undefined) { own.set(key, id = s.length); q.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); m.push(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]); s.push(shade[i]); if (tone.length) k.push(tone[i]); } to[i] = id; }
  for (let i = 0; i < index.length; i += 3) {
    const t = [0, 1, 2].map((d) => to[index[i + d]]); if (new Set(t).size < 3) continue;
    const [a, b, c] = t.map((id) => q.slice(id * 3, id * 3 + 3)), e = b.map((v, d) => v - a[d]), f = c.map((v, d) => v - a[d]), up = e[2] * f[0] - e[0] * f[2], l = Math.hypot(up, e[1] * f[2] - e[2] * f[1], e[0] * f[1] - e[1] * f[0]) || 1;
    if (!whole && up / l < -.6 && Math.max(a[1], b[1], c[1]) < .5) continue; // the underside
    ids.push(...t);
  }
  return { p: q, n: m, shade: s, tone: k, index: ids };
}

/** For the simplifier: 2 for each corner on a line between two tones (it may move along the line, and never off it). */
function linesOf(places, tone) {
  const same = MeshoptSimplifier.generatePositionRemap(places, 3), first = new Map(), mixed = new Set();
  tone.forEach((t, i) => { if (!first.has(same[i])) first.set(same[i], t); else if (first.get(same[i]) !== t) mixed.add(same[i]); });
  return Uint8Array.from(tone, (_, i) => (mixed.has(same[i]) ? 2 : 0));
}

/** One car in one shape: { corners, bytes (12 for a corner), index }. level: 0 near, 1 far. */
export function shape(parts, level) {
  const rows = [], index = [], tally = {};
  for (const [material, [tone, most, error]] of Object.entries(PARTS)) {
    if (!parts[material]?.index.length || !most[level]) continue;
    const it = seen(parts[material], tone === 'rubber'), goal = Math.min(it.index.length, most[level] * 3);
    // (near, the line between paint and black stays a line: its corners are kept apart. Far, a few triangles run from one into the other)
    const places = Float32Array.from(it.p), sides = it.tone.length > 0, line = sides && !level ? linesOf(places, it.tone) : null, weight = level ? .1 : sides ? .03 : .3;
    const [ids] = MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(it.index), places, 3, Float32Array.from(it.n), 3, [weight, weight, weight], line, goal, error[level], ['ErrorAbsolute', ...(level || sides ? ['Permissive'] : [])]);
    const mine = new Map();
    for (const i of ids) {
      if (!mine.has(i)) { mine.set(i, rows.length); rows.push([it.p[i * 3], it.p[i * 3 + 1], it.p[i * 3 + 2], ...oct(it.n[i * 3], it.n[i * 3 + 1], it.n[i * 3 + 2]), it.tone[i] ?? NAMES.indexOf(tone), Math.round(Math.min(1, it.shade[i]) * 255)]); }
      index.push(mine.get(i));
    }
    tally[material] = [it.index.length / 3, ids.length / 3];
  }
  const order = Uint32Array.from(index), [remap, corners] = MeshoptEncoder.reorderMesh(order, true, false), bytes = new Uint8Array(corners * 12), data = new DataView(bytes.buffer);
  rows.forEach(([x, y, z, u, v, tone, shade], i) => { const at = remap[i] * 12; if (remap[i] === 0xffffffff) return; [x, y, z].forEach((m, d) => data.setInt16(at + d * 2, Math.round(m * 10000), true)); data.setInt8(at + 6, u); data.setInt8(at + 7, v); data.setUint8(at + 8, tone); data.setUint8(at + 9, shade); });
  return { corners, bytes, index: Uint16Array.from(order), tally };
}

/** What the file is made from, as one short sum: the cars and this script. (The test compares it, so it needs no Pillow.) */
export function madeFrom(models = MODELS) {
  const sum = createHash('sha256').update(fs.readFileSync(fileURLToPath(import.meta.url)));
  for (const model of models) sum.update(fs.readFileSync(modelFile(model)));
  return sum.digest('hex').slice(0, 16);
}

/** The file: the length of its list, the list, then the packed blocks. */
export async function pack(models = MODELS) {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  const blocks = []; let at = 0;
  const put = (bytes) => { const start = at; blocks.push(bytes); at += bytes.length; return [start, bytes.length]; };
  const cars = Object.fromEntries(models.map((model) => {
    const parts = partsOfCar(fs.readFileSync(modelFile(model)), PLATES[model]);
    return [model, [0, 1].map((level) => { const it = shape(parts, level); if (it.corners > 65535) throw new Error('too many corners'); console.log(model, level ? 'far ' : 'near', it.index.length / 3, 'triangles', it.corners, 'corners', JSON.stringify(it.tally)); return { corners: it.corners, ids: it.index.length, places: put(MeshoptEncoder.encodeVertexBuffer(it.bytes, it.corners, 12)), index: put(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(it.index.buffer), it.index.length, 2)) }; })];
  }));
  const list = Buffer.from(JSON.stringify({ from: madeFrom(models), tones: Object.values(TONES), cars })), pad = Buffer.alloc((4 - list.length % 4) % 4, 32), head = Buffer.alloc(4); head.writeUInt32LE(list.length + pad.length);
  return Buffer.concat([head, list, pad, ...blocks]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = await pack();
  fs.writeFileSync(TO, file);
  console.log(`${(file.length / 1e3).toFixed(0)} kB in ${path.relative(TOP, TO)}`);
}
