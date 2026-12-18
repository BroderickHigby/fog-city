// The Marina and Crissy Field shore buildings that the city drew as generic blocks: the St. Francis
// and Golden Gate yacht clubs, the East Beach restrooms, the Crissy Field Center building, the
// Little Marina Green and Marina Green restrooms and the East Beach picnic building. Each is built
// on its DataSF footprint to the orthophoto and the photographs (SOURCES.md), with the Marina kit:
// one merged mesh per material per site. Walls take the scanned stucco grain (../marina-houses),
// clay tile roofs a barrel-and-course shader, and lit windows and lamps the `light_*` material
// that setShoreNight() drives with the city's night-light curve (src/render/lights.ts).
// No word marks: club burgees are plain, restrooms carry the public pictograms only.
import * as T from 'three';
import { lightIntensity } from '../../src/render/lights.ts';
import { addScanStucco } from '../marina-houses/window-light.js';
import { rgb, ringArea } from './geometry.js';
import { rectFrame, shade, gableRoof } from './parts.js';
import { frame } from './sites.mjs';
import {
  ST_FRANCIS, GOLDEN_GATE_YC, EAST_BEACH_RESTROOMS, CRISSY_CENTER, LITTLE_GREEN_RESTROOMS, PICNIC_BUILDING,
  MARINA_GREEN_RESTROOMS,
} from './shore-sites.mjs';

/** The lit-window and lamp material's name: a `light_*` material by the game's convention. */
export const SHORE_LIGHT = 'light_marina_shore_window';

const C = {
  white: rgb(0xf0ece2), cream: rgb(0xe6dfcf), sfyc: rgb(0xf1ede4), tan: rgb(0xd5b68a), terracotta: rgb(0xa9553d),
  tile: rgb(0xb4583c), tileDark: rgb(0x96452f), slate: rgb(0x4f5559), metalRoof: rgb(0x5d6264), lightRoof: rgb(0xa3a7a6),
  membrane: rgb(0x9d9a93), terrace: rgb(0xb7a184), concrete: rgb(0xa9a59b), base: rgb(0x8f8b82), trim: rgb(0xf4f1ea),
  frame: rgb(0xe9e6de), darkFrame: rgb(0x3a4144), door: rgb(0x4f5b57), timber: rgb(0x7b5a3e), timberDark: rgb(0x5e432e),
  pane: rgb(0x25303a), litPane: rgb(0x3b3630), sign: rgb(0x2a5ea8), ink: rgb(0xf6f6f2), steel: rgb(0x6f7678),
  pv: rgb(0x1c2944), pvFrame: rgb(0xaeb3b5), navy: rgb(0x1e2f52), canvas: rgb(0xe8e2d2), red: rgb(0xb8312f), blue: rgb(0x2b4f8f),
  louvre: rgb(0x4b5050), board: rgb(0xd3cfc2), fountain: rgb(0x7e8486),
};

/** Deterministic 0..1 hash of numbers. */
function hash(...v) {
  let h = 2166136261;
  for (const n of v) h = Math.imul(h ^ Math.round(n * 100), 16777619);
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

// ---------------------------------------------------------------------------------------------
// Materials

/** Clay barrel tile: ribs along the eaves and course shadows, faded out where a pixel spans a tile. */
function tileShader(material) {
  // Chained by addScanStucco (it calls this first); the cache key is set by the caller.
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = 'varying vec3 tileP;\nvarying vec3 tileN;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\ntileP=(modelMatrix*vec4(transformed,1.)).xyz;\ntileN=normalize(mat3(modelMatrix)*objectNormal);');
    shader.fragmentShader = `varying vec3 tileP;\nvarying vec3 tileN;
      float tileHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}\n` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec2 hz = tileN.xz; float hl = length(hz);
        if (hl > 0.12 && tileN.y > 0.2) {
          hz /= hl;
          float a = dot(tileP.xz, vec2(-hz.y, hz.x)) / 0.27;
          float b = tileP.y / 0.15;
          float ridge = sin(3.14159 * fract(a));
          float course = smoothstep(0.0, 0.22, fract(b));
          float tint = tileHash(floor(vec2(a, b)));
          float detail = 1.0 - smoothstep(0.05, 0.3, length(fwidth(tileP)));
          diffuseColor.rgb *= mix(0.96 + 0.08 * tint, (0.68 + 0.40 * ridge) * (0.78 + 0.22 * course) * (0.86 + 0.26 * tint), detail);
        }
      }`);
  };
}

/**
 * The shore's own materials, added to the Marina kit's shared set (two more draws per site):
 *  - stucco: walls with the scanned stucco grain, and clay tile roofs with the barrel pattern on
 *    their slopes (the pattern only shows on sloped faces, the grain everywhere);
 *  - lit: all window glass and lamp lenses. A warm vertex colour (red above blue) marks the panes
 *    that light at night; cool panes stay dark glass. Its name follows the light_* convention.
 */
export function createShoreMaterials() {
  const std = (name, props) => {
    const m = new T.MeshStandardMaterial({ vertexColors: true, ...props });
    m.name = name;
    return m;
  };
  const stucco = std('marina:stucco', { roughness: 0.86, metalness: 0, envMapIntensity: 0.5 });
  tileShader(stucco);
  addScanStucco(stucco);
  stucco.customProgramCacheKey = () => 'marina:stucco-and-tile';
  const lit = std(SHORE_LIGHT, { roughness: 0.08, metalness: 0.15, envMapIntensity: 1.3, emissive: new T.Color(0xffc988), emissiveIntensity: 0 });
  lit.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= step(vColor.b + 0.004, vColor.r);');
  };
  lit.customProgramCacheKey = () => 'marina:shore-lit';
  return { stucco, lit };
}

/** Night level 0..1 to the lit material, with the city's light_* curve. */
export function setShoreNight(materials, night) {
  if (!materials.lit) return 0;
  materials.lit.emissiveIntensity = lightIntensity(materials.lit.name, night);
  return materials.lit.emissiveIntensity;
}

// ---------------------------------------------------------------------------------------------
// Parts

/** Wall sides of a ring, outward normals, the same shape as parts.js rectFrame sides. */
export function ringSides(ring) {
  const r = ringArea(ring) > 0 ? ring : [...ring].reverse();
  return r.map((a, i) => {
    const b = r[(i + 1) % r.length], dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
    const ux = dx / length, uz = dz / length, nx = uz, nz = -ux;
    return { a, b, length, at: (s, o = 0) => [a[0] + ux * s + nx * o, a[1] + uz * s + nz * o], out: [nx, 0, nz] };
  });
}
const rectRing = (F, s0, s1, t0, t1) => [F.at(s0, t0), F.at(s1, t0), F.at(s1, t1), F.at(s0, t1)];
const P = (side, s, y, o = 0) => { const p = side.at(s, o); return [p[0], y, p[1]]; };

/** A flat rectangle on a wall side. */
function plate(b, side, s0, s1, y0, y1, col, o = 0.04) {
  b.quadFacing(P(side, s0, y0, o), P(side, s1, y0, o), P(side, s1, y1, o), P(side, s0, y1, o), col, side.out);
}

/**
 * A window: glass (lit or not), a proud frame, a sill and glazing bars. `arch` raises a round
 * head of that rise above y1. Frames and sills go to `kit`, the bars to `near`.
 */
function windowOn(kit, near, side, s0, s1, y0, y1, { lit = false, frame: fc = C.frame, cols = 1, rows = 1, arch = 0, sill = true, bar = 0.07 } = {}) {
  const glass = kit.b.lit, gc = lit ? C.litPane : C.pane;
  const sm = (s0 + s1) / 2, half = (s1 - s0) / 2;
  plate(glass, side, s0, s1, y0, y1, gc, 0.02);
  const f = kit.matte;
  plate(f, side, s0 - bar, s1 + bar, y0 - bar, y0, fc, 0.06);
  plate(f, side, s0 - bar, s0, y0, y1, fc, 0.06);
  plate(f, side, s1, s1 + bar, y0, y1, fc, 0.06);
  if (arch > 0) {
    const n = 6, pts = [P(side, s0, y1, 0.02)];
    for (let i = 0; i <= n; i++) {
      const t = Math.PI * (1 - i / n);
      const s = sm + Math.cos(t) * half, y = y1 + Math.sin(t) * arch;
      pts.push(P(side, s, y, 0.02));
      if (i < n) {
        const t2 = Math.PI * (1 - (i + 1) / n), sA = sm + Math.cos(t) * (half + bar), yA = y1 + Math.sin(t) * (arch + bar);
        const sB = sm + Math.cos(t2) * (half + bar), yB = y1 + Math.sin(t2) * (arch + bar);
        const sC = sm + Math.cos(t2) * half, yC = y1 + Math.sin(t2) * arch;
        f.quadFacing(P(side, s, y, 0.06), P(side, sC, yC, 0.06), P(side, sB, yB, 0.06), P(side, sA, yA, 0.06), fc, side.out);
      }
    }
    glass.polygonFacing(pts, gc, side.out);
  } else plate(f, side, s0 - bar, s1 + bar, y1, y1 + bar, fc, 0.06);
  if (sill) {
    const a = side.at(s0 - 0.1, 0.07), b = side.at(s1 + 0.1, 0.07);
    kit.matte.beam(a[0], y0 - bar - 0.07, a[1], b[0], y0 - bar - 0.07, b[1], 0.16, 0.07, fc);
  }
  for (let i = 1; i < cols; i++) { const s = s0 + ((s1 - s0) * i) / cols; plate(near.matte, side, s - 0.025, s + 0.025, y0, y1, fc, 0.05); }
  for (let j = 1; j < rows; j++) { const y = y0 + ((y1 - y0) * j) / rows; plate(near.matte, side, s0, s1, y - 0.025, y + 0.025, fc, 0.05); }
}

/** A door: recessed-looking panel with a frame. Glass doors go to the pane material. */
function doorOn(kit, side, s0, s1, y0, y1, { col = C.door, glass = false, frame: fc = C.frame } = {}) {
  plate(glass ? kit.b.lit : kit.matte, side, s0, s1, y0, y1, glass ? C.pane : col, 0.02);
  plate(kit.matte, side, s0 - 0.08, s0, y0, y1 + 0.08, fc, 0.06);
  plate(kit.matte, side, s1, s1 + 0.08, y0, y1 + 0.08, fc, 0.06);
  plate(kit.matte, side, s0 - 0.08, s1 + 0.08, y1, y1 + 0.08, fc, 0.06);
  if (s1 - s0 > 1.3) plate(kit.matte, side, (s0 + s1) / 2 - 0.03, (s0 + s1) / 2 + 0.03, y0, y1, fc, 0.04);
}

/** A wall lamp: a dark housing (near) and a lens that lights at night (lit, drawn from afar). */
function sconce(kit, near, side, s, y) {
  const c = side.at(s, 0.16);
  near.matte.box(c[0], y - 0.05, c[1], 0.24, 0.24, 0.34, Math.atan2(side.out[0], -side.out[2]), C.darkFrame);
  kit.b.lit.quadFacing(P(side, s - 0.11, y - 0.02, 0.29), P(side, s + 0.11, y - 0.02, 0.29), P(side, s + 0.11, y + 0.26, 0.29), P(side, s - 0.11, y + 0.26, 0.29), C.litPane, side.out);
  // The lens's underside, seen from the path below.
  kit.b.lit.quadFacing(P(side, s - 0.11, y - 0.02, 0.29), P(side, s + 0.11, y - 0.02, 0.29), P(side, s + 0.11, y - 0.02, 0.05), P(side, s - 0.11, y - 0.02, 0.05), C.litPane, [0, -1, 0]);
}

/**
 * The public restroom pictogram on a blue plate: 'm' (man), 'w' (woman), 'f' (family: both).
 * The plate is 0.42 m square, centred at (s, y).
 */
function pictogram(near, side, s, y, kind) {
  plate(near.matte, side, s - 0.21, s + 0.21, y - 0.21, y + 0.21, C.sign, 0.05);
  const fig = (sc, woman) => {
    const head = [];
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; head.push(P(side, sc + Math.cos(a) * 0.035, y + 0.12 + Math.sin(a) * 0.035, 0.065)); }
    near.matte.polygonFacing(head, C.ink, side.out);
    if (woman) near.matte.polygonFacing([P(side, sc - 0.07, y - 0.06, 0.065), P(side, sc + 0.07, y - 0.06, 0.065), P(side, sc, y + 0.075, 0.065)], C.ink, side.out);
    else plate(near.matte, side, sc - 0.045, sc + 0.045, y - 0.06, y + 0.075, C.ink, 0.065);
    plate(near.matte, side, sc - 0.035, sc - 0.01, y - 0.17, y - 0.06, C.ink, 0.065);
    plate(near.matte, side, sc + 0.01, sc + 0.035, y - 0.17, y - 0.06, C.ink, 0.065);
  };
  if (kind === 'f') { fig(s - 0.08, false); fig(s + 0.08, true); } else fig(s, kind === 'w');
}

/** A louvre band under the eaves (main: the dark band; near: the blades). */
function louvres(kit, near, side, s0, s1, y0, y1, { glow = true } = {}) {
  // The band behind the blades is the lit room: dark by day, a warm line under the eaves at night.
  plate(glow ? kit.b.lit : kit.matte, side, s0, s1, y0, y1, glow ? C.litPane : C.louvre, 0.03);
  for (let y = y0 + 0.08; y < y1 - 0.02; y += 0.1) plate(near.matte, side, s0, s1, y, y + 0.035, shade(C.louvre, 1.35), 0.06);
}

/**
 * A hipped roof over a frame rectangle, expanded by `over`, its slopes at `pitch` (rise/run). The
 * slopes stop at `top` and leave a flat deck there (`flat` colour); otherwise they meet in a ridge.
 * Fascia and soffit included. Ridge and hip caps (tile roofs) go to `near`.
 */
function hipRoof(kit, near, F, { s0, s1, t0, t1, eave, pitch, top = Infinity, over = 0.5, col, flat = C.membrane, builder = kit.b.stucco, caps = true, fascia = C.trim }) {
  const S0 = s0 - over, S1 = s1 + over, T0 = t0 - over, T1 = t1 + over;
  const ye = eave - over * pitch;
  const inset = Math.min(Math.min(S1 - S0, T1 - T0) / 2, (top - ye) / pitch);
  const yt = ye + inset * pitch;
  const Q = (s, t, y) => { const p = F.at(s, t); return [p[0], y, p[1]]; };
  const o = [Q(S0, T0, ye), Q(S1, T0, ye), Q(S1, T1, ye), Q(S0, T1, ye)];
  const i = [Q(S0 + inset, T0 + inset, yt), Q(S1 - inset, T0 + inset, yt), Q(S1 - inset, T1 - inset, yt), Q(S0 + inset, T1 - inset, yt)];
  const c = F.at((S0 + S1) / 2, (T0 + T1) / 2);
  for (let k = 0; k < 4; k++) {
    const a = o[k], b = o[(k + 1) % 4], ia = i[k], ib = i[(k + 1) % 4];
    const dir = [(a[0] + b[0]) / 2 - c[0], 1.4 * Math.max(1, (S1 - S0 + T1 - T0) / 4), (a[2] + b[2]) / 2 - c[1]];
    builder.triFacing(a, b, ib, col, dir);
    if (Math.hypot(ia[0] - ib[0], ia[2] - ib[2]) > 1e-3) builder.triFacing(a, ib, ia, col, dir);
    const out = [(a[0] + b[0]) / 2 - c[0], 0, (a[2] + b[2]) / 2 - c[1]];
    kit.matte.quadFacing(a, b, [b[0], ye - 0.2, b[2]], [a[0], ye - 0.2, a[2]], fascia, out);
    if (caps) near.matte.rod([a[0], a[1] + 0.05, a[2]], [ia[0], ia[1] + 0.05, ia[2]], 0.09, C.tileDark, 4);
  }
  kit.matte.quadFacing(...o.map((p) => [p[0], ye - 0.2, p[2]]), shade(fascia, 0.62), [0, -1, 0]);
  const deck = (S1 - S0 - 2 * inset) * (T1 - T0 - 2 * inset);
  if (deck > 0.05) kit.matte.quadFacing(i[0], i[1], i[2], i[3], flat, [0, 1, 0]);
  else if (caps) near.matte.rod([i[0][0], yt + 0.06, i[0][2]], [i[2][0], yt + 0.06, i[2][2]], 0.11, C.tileDark, 4);
  return { ye, yt, inset, inner: i };
}

/** A straight railing between two 3D points: top rail, bottom rail, posts or balusters. */
function railing(b, a, z, h, col, { spacing = 0.28, post = 0.05, rail = 0.07 } = {}) {
  const len = Math.hypot(z[0] - a[0], z[2] - a[2]);
  b.beam(a[0], a[1] + h - rail, a[2], z[0], z[1] + h - rail, z[2], rail * 1.6, rail, col);
  b.beam(a[0], a[1] + 0.08, a[2], z[0], z[1] + 0.08, z[2], rail, rail * 0.8, col);
  const n = Math.max(1, Math.round(len / spacing));
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = a[0] + (z[0] - a[0]) * t, y = a[1] + (z[1] - a[1]) * t, zz = a[2] + (z[2] - a[2]) * t;
    b.box(x, y + 0.08, zz, post, post, h - 0.15, 0, col);
  }
}

/** A white yacht-club flag mast with a yard and a gaff, and a plain burgee at the truck. */
function flagMast(kit, near, x, y0, z, h, heading, { burgee = [C.red, C.white] } = {}) {
  kit.metal.rod([x, y0, z], [x, y0 + h, z], 0.11, C.trim, 8);
  const yard = y0 + h * 0.68, along = [Math.cos(heading), Math.sin(heading)];
  kit.metal.rod([x - along[0] * 3.2, yard, z - along[1] * 3.2], [x + along[0] * 3.2, yard, z + along[1] * 3.2], 0.05, C.trim, 6);
  const across = [-along[1], along[0]];
  kit.metal.rod([x, yard - 0.6, z], [x + across[0] * 2.6, yard + 1.0, z + across[1] * 2.6], 0.04, C.trim, 6);
  // Shrouds down to the base (near).
  for (const sgn of [-1, 1]) near.metal.rod([x + along[0] * 3.1 * sgn, yard, z + along[1] * 3.1 * sgn], [x + along[0] * 1.6 * sgn, y0 + 0.1, z + along[1] * 1.6 * sgn], 0.012, C.steel, 3);
  // A plain triangular burgee at the truck: two colour bands, no emblem or lettering.
  const top = y0 + h - 0.15, fly = 1.6, hoist = 0.95;
  const p = (u, v) => [x + across[0] * u, top - v, z + across[1] * u];
  near.matte.panel(p(0.12, 0), p(0.12, hoist), p(fly, hoist / 2), p(fly, hoist / 2), burgee[0]);
  near.matte.panel(p(0.12, hoist * 0.3), p(0.12, hoist * 0.7), p(fly * 0.7, hoist / 2), p(fly * 0.7, hoist / 2), burgee[1]);
  // Two plain signal flags on the yard arms.
  for (const [k, col] of [[2.6, C.blue], [-2.6, C.red]]) {
    const fx = x + along[0] * k, fz = z + along[1] * k;
    const q = (u, v) => [fx + across[0] * u, yard - 0.1 - v, fz + across[1] * u];
    near.matte.panel(q(0, 0), q(0, 0.6), q(0.9, 0.6), q(0.9, 0), col);
  }
}

/** A patio umbrella (pole and an eight-panel canopy). */
function umbrella(near, x, y0, z, col) {
  near.metal.rod([x, y0, z], [x, y0 + 2.4, z], 0.03, C.steel, 4);
  const r = 1.3, top = [x, y0 + 2.6, z];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2, b = ((i + 1) / 8) * Math.PI * 2;
    near.matte.triFacing(top, [x + Math.cos(a) * r, y0 + 2.05, z + Math.sin(a) * r], [x + Math.cos(b) * r, y0 + 2.05, z + Math.sin(b) * r], col, [0, 1, 0]);
  }
}

/** Footprint ground: the floor stands on the highest corner, the plinth reaches the lowest. */
function grade(ring, ground, lift = 0.1) {
  const g = ring.map(([x, z]) => ground(x, z));
  return { floor: Math.max(...g) + lift, low: Math.min(...g) - 0.35 };
}

/** Frame-local bounds of a ring. */
function bounds(F, ring) {
  const l = ring.map(([x, z]) => F.local(x, z));
  return { s0: Math.min(...l.map((p) => p[0])), s1: Math.max(...l.map((p) => p[0])), t0: Math.min(...l.map((p) => p[1])), t1: Math.max(...l.map((p) => p[1])) };
}

/** Windows spaced along every side of a ring at least `min` long, skipping spans hidden by `blocked(x, z)`. */
function fenestrate(kit, near, ring, { y0, y1, spacing, width, min = 3, margin = 0.9, lit = 0.4, seed = 0, blocked = null, ...opts }) {
  let n = 0;
  for (const side of ringSides(ring)) {
    if (side.length < min) continue;
    const count = Math.max(1, Math.floor((side.length - 2 * margin + spacing - width) / spacing));
    const used = (count - 1) * spacing + width, start = (side.length - used) / 2;
    for (let i = 0; i < count; i++) {
      const s0 = start + i * spacing, s1 = s0 + width, m = side.at((s0 + s1) / 2, 0.6);
      if (blocked && blocked(m[0], m[1])) continue;
      windowOn(kit, near, side, s0, s1, y0, y1, { ...opts, lit: hash(seed, m[0], m[1], y0) < lit });
      n++;
    }
  }
  return n;
}

// ---------------------------------------------------------------------------------------------
// St. Francis Yacht Club: two storeys of white stucco under hipped clay-tile roofs, the west wing
// with a flat centre, the east wing round a roof terrace, the bay-side dining deck with umbrellas,
// the arcade along the bay front of the west wing, a white yacht-club mast. The record's 15 m
// "tower" is the roof's high point in the LiDAR, not a tower: the ridges stop under 12 m.

export function buildStFrancis(kit, near, ground) {
  const B = ST_FRANCIS, F = frame(B.origin, B.axis), ring = B.footprint;
  const { floor, low } = grade(ring, ground, 0.05);
  const storey = 4.0, eave = floor + B.eave;
  // The bay side stands on the sea wall, lower than the lot: stucco runs down to a short concrete base.
  const plinth = Math.min(floor + 0.55, low + 0.75);
  kit.matte.prism(ring, low, plinth, rgb(0xbdb8ad), { top: false });
  kit.b.stucco.prism(ring, plinth, floor + storey, C.sfyc, { top: C.membrane });
  for (const side of ringSides(ring)) if (side.length > 2) plate(kit.matte, side, 0, side.length, floor + 0.35, floor + 0.55, C.trim, 0.04);
  // Upper storey and roofs, rectangles taken from the footprint's own lines (frame metres).
  const blocks = [
    { id: 'west-end', s: [-19.2, -11.4], t: [-7.4, 21.0], pitch: 0.5 },
    { id: 'west-bay', s: [-21.4, -19.2], t: [10.7, 21.0], pitch: 0.5 },
    { id: 'west-hall', s: [-11.4, 24.6], t: [-14.0, 19.25], pitch: 0.42, top: B.ridge - 0.6 },
    { id: 'entry', s: [8.6, 19.2], t: [-24.9, -14.0], pitch: 0.48 },
    { id: 'link', s: [19.2, 29.0], t: [-21.9, 2.7], pitch: 0.48 },
    { id: 'east-hall', s: [29.0, 68.2], t: [-24.6, 10.4], pitch: 0.42, top: B.ridge - 0.4, flat: C.terrace },
  ];
  const inBlock = (x, z, skip) => blocks.some((b) => b !== skip && (() => { const [s, t] = F.local(x, z); return s > b.s[0] && s < b.s[1] && t > b.t[0] && t < b.t[1]; })());
  let windows = 0;
  for (const b of blocks) {
    const r = rectRing(F, b.s[0], b.s[1], b.t[0], b.t[1]);
    kit.b.stucco.prism(r, floor + storey - 0.05, eave, C.sfyc, { top: false });
    // A cornice band at the floor line and under the eaves.
    for (const side of ringSides(r)) {
      if (side.length < 2.5) continue;
      plate(kit.matte, side, 0, side.length, floor + storey - 0.12, floor + storey + 0.08, C.trim, 0.05);
    }
    const roof = hipRoof(kit, near, F, { s0: b.s[0], s1: b.s[1], t0: b.t[0], t1: b.t[1], eave, pitch: b.pitch, top: floor + (b.top ?? 99), over: 0.7, col: C.tile, flat: b.flat ?? C.membrane });
    b.roof = roof;
    windows += fenestrate(kit, near, r, {
      y0: floor + storey + 0.9, y1: eave - 0.85, spacing: 3.1, width: 1.25, min: 4, lit: 0.45, seed: 1, cols: 2, rows: 2,
      blocked: (x, z) => inBlock(x, z, b),
    });
  }
  // The east hall's roof terrace: a railing round the deck.
  const east = blocks.at(-1).roof.inner;
  for (let k = 0; k < 4; k++) railing(near.metal, [east[k][0], east[k][1], east[k][2]], [east[(k + 1) % 4][0], east[(k + 1) % 4][1], east[(k + 1) % 4][2]], 1.05, C.trim, { spacing: 1.6 });
  // Ground floor: tall arched windows on the bay front and the harbor side, square ones elsewhere.
  for (const side of ringSides(ring)) {
    if (side.length < 3.2) continue;
    const bay = side.out[0] * F.n[0] + side.out[2] * F.n[1] > 0.7;
    const count = Math.floor((side.length - 1.2) / 3.4);
    const start = (side.length - (count - 1) * 3.4 - 1.9) / 2;
    for (let i = 0; i < count; i++) {
      const s0 = start + i * 3.4;
      const m = side.at(s0 + 0.95, 0.5);
      windowOn(kit, near, side, s0, s0 + 1.9, floor + 0.75, floor + (bay ? 2.75 : 2.85), { arch: bay ? 0.85 : 0, cols: 3, rows: bay ? 3 : 2, lit: hash(2, m[0], m[1]) < 0.55 });
      windows++;
    }
  }
  // The arcade along the west wing's bay front: a lean-to tile roof on white columns.
  const a0 = -10.8, a1 = 24.0, tw = 19.25, depth = 2.6, colTop = floor + 3.55;
  const Q = (s, t, y) => { const p = F.at(s, t); return [p[0], y, p[1]]; };
  kit.b.stucco.quadFacing(Q(a0, tw, floor + 4.35), Q(a1, tw, floor + 4.35), Q(a1, tw + depth, colTop), Q(a0, tw + depth, colTop), C.tile, [F.n[0], 2.5, F.n[1]]);
  kit.matte.quadFacing(Q(a0, tw + depth, colTop), Q(a1, tw + depth, colTop), Q(a1, tw + depth, colTop - 0.3), Q(a0, tw + depth, colTop - 0.3), C.trim, [F.n[0], 0, F.n[1]]);
  kit.matte.quadFacing(Q(a0, tw, colTop - 0.3), Q(a1, tw, colTop - 0.3), Q(a1, tw + depth, colTop - 0.3), Q(a0, tw + depth, colTop - 0.3), shade(C.trim, 0.7), [0, -1, 0]);
  for (let s = a0 + 0.3; s <= a1; s += 3.4) {
    const p = F.at(s, tw + depth - 0.25);
    kit.matte.box(p[0], floor, p[1], 0.42, 0.42, colTop - 0.3 - floor, Math.atan2(F.e[0], -F.e[1]), C.trim);
  }
  // The bay-side dining deck on the east hall's one-storey front: railing and umbrellas.
  const d0 = 29.4, d1 = 62.0, dt0 = 10.6, dt1 = 15.6, dy = floor + storey;
  railing(near.metal, Q(d0, dt1, dy), Q(d1, dt1, dy), 1.05, C.trim);
  railing(near.metal, Q(d0, dt0, dy), Q(d0, dt1, dy), 1.05, C.trim);
  railing(near.metal, Q(d1, dt0 + 0.5, dy), Q(d1, dt1, dy), 1.05, C.trim);
  for (let k = 0; k < 7; k++) { const p = F.at(33 + k * 4.4, 13 + (k % 2) * 0.8); umbrella(near, p[0], dy, p[1], C.navy); }
  // Glazed doors from the east hall to the deck (lit in the evening).
  const deckSide = ringSides(rectRing(F, 29.0, 68.2, -24.6, 10.4)).find((sd) => sd.out[0] * F.n[0] + sd.out[2] * F.n[1] > 0.9);
  for (let s = 2; s < 31; s += 4.2) windowOn(kit, near, deckSide, s, s + 2.4, dy + 0.05, dy + 2.6, { lit: hash(3, s) < 0.7, cols: 2, rows: 1, sill: false });
  // The main entrance on the lot side: an arched door surround under a tile hood, and lamps.
  const entry = ringSides(rectRing(F, 8.6, 19.2, -24.9, -14.0)).find((sd) => sd.out[0] * F.n[0] + sd.out[2] * F.n[1] < -0.9);
  const em = entry.length / 2;
  plate(kit.matte, entry, em - 1.6, em + 1.6, floor + 0.5, floor + 3.3, C.trim, 0.05);
  doorOn(kit, entry, em - 1.0, em + 1.0, floor + 0.55, floor + 2.75, { glass: true });
  windowOn(kit, near, entry, em - 1.0, em + 1.0, floor + 2.75, floor + 2.75, { arch: 0.5, lit: true, sill: false });
  sconce(kit, near, entry, em - 1.9, floor + 2.3);
  sconce(kit, near, entry, em + 1.9, floor + 2.3);
  // Chimneys.
  for (const [s, t] of [[-15.3, 6], [44, -16]]) {
    const p = F.at(s, t);
    kit.b.stucco.box(p[0], floor + B.eave, p[1], 1.0, 0.8, B.ridge - B.eave + 0.9, Math.atan2(F.e[0], -F.e[1]), C.sfyc);
    kit.b.stucco.box(p[0], floor + B.ridge + 0.9, p[1], 1.25, 1.05, 0.18, Math.atan2(F.e[0], -F.e[1]), C.tileDark);
  }
  // The yacht-club mast on the bay-front promenade.
  const mast = F.at(2.0, 23.2);
  flagMast(kit, near, mast[0], ground(mast[0], mast[1]), mast[1], 21, Math.atan2(F.e[1], F.e[0]), { burgee: [C.red, C.white] });
  return { id: B.id, floor: +floor.toFixed(2), top: +(floor + B.ridge).toFixed(2), windows };
}

// ---------------------------------------------------------------------------------------------
// Golden Gate Yacht Club: sand-coloured stucco, two storeys with white-railed decks toward the
// West Harbor, a third floor under a slate mansard with a long dormer, a mast with a plain burgee.

export function buildGoldenGate(kit, near, ground) {
  const B = GOLDEN_GATE_YC, F = frame(B.origin, B.axis), ring = B.footprint;
  const { low } = grade(ring, ground, 0);
  const floor = Math.max(B.platform, grade(ring, ground, 0.1).floor);
  const bb = bounds(F, ring), h = B.storey;
  const s0 = bb.s0 + 0.5, s1 = bb.s1 - 0.4, t0 = bb.t0, t1 = bb.t1 - 0.3;
  // Platform on the breakwater.
  kit.matte.prism(ring, Math.min(low, -0.8), floor, C.concrete, { top: C.concrete });
  // Ground floor behind the harbor deck, upper floor behind the balcony.
  const g = rectRing(F, s0, s1, t0 + 2.8, t1), u = rectRing(F, s0, s1, t0 + 4.8, t1);
  kit.b.stucco.prism(g, floor, floor + h, C.tan, { top: C.membrane });
  kit.b.stucco.prism(u, floor + h, floor + 2 * h, C.tan, { top: false });
  for (const r of [g, u]) for (const side of ringSides(r)) plate(kit.matte, side, -0.05, side.length + 0.05, (r === g ? floor + h : floor + 2 * h) - 0.18, (r === g ? floor + h : floor + 2 * h) + 0.04, C.trim, 0.06);
  const harbor = (side) => side.out[0] * F.n[0] + side.out[2] * F.n[1] < -0.9;
  let windows = 0;
  for (const [r, y0, y1, big] of [[g, floor + 0.7, floor + 2.6, 1], [u, floor + h + 0.7, floor + 2 * h - 0.55, 1]]) {
    for (const side of ringSides(r)) {
      const front = harbor(side), back = side.out[0] * F.n[0] + side.out[2] * F.n[1] > 0.9;
      const spacing = front || back ? 2.3 : 3.2, width = front || back ? 1.9 : 1.2;
      const count = Math.floor((side.length - 2) / spacing);
      const st = (side.length - (count - 1) * spacing - width) / 2;
      for (let i = 0; i < count; i++) {
        const a = st + i * spacing, m = side.at(a, 0.4);
        windowOn(kit, near, side, a, a + width, y0, y1, { cols: big && (front || back) ? 2 : 1, rows: 1, lit: hash(4, m[0], m[1], y0) < 0.5 });
        windows++;
      }
    }
  }
  // Harbor deck and the balcony above it, both with white balustrades.
  const Q = (s, t, y) => { const p = F.at(s, t); return [p[0], y, p[1]]; };
  kit.matte.prism(rectRing(F, s0, s1, t0 + 2.8, t0 + 4.8), floor + h - 0.05, floor + h + 0.12, C.trim, { top: C.concrete });
  for (const [y, ta] of [[floor, t0 + 0.15], [floor + h + 0.12, t0 + 2.95]]) {
    railing(near.matte, Q(s0 - 0.3, ta, y), Q(s1 + 0.2, ta, y), 1.05, C.trim, { spacing: 0.2, post: 0.06 });
    railing(near.matte, Q(s0 - 0.3, ta, y), Q(s0 - 0.3, ta + 2.6, y), 1.05, C.trim, { spacing: 0.2, post: 0.06 });
    railing(near.matte, Q(s1 + 0.2, ta, y), Q(s1 + 0.2, ta + 2.6, y), 1.05, C.trim, { spacing: 0.2, post: 0.06 });
    // A solid white rail line for the far view.
    kit.matte.beam(...Q(s0 - 0.3, ta, y + 0.95), ...Q(s1 + 0.2, ta, y + 0.95), 0.12, 0.12, C.trim);
  }
  // Third floor under a slate mansard, with the long dormer toward the harbor.
  const roof = hipRoof(kit, near, F, { s0, s1, t0: t0 + 4.8, t1, eave: floor + 2 * h + 0.1, pitch: 0.95, top: floor + B.top, over: 0.45, col: C.slate, builder: kit.matte, caps: false, flat: shade(C.slate, 0.9) });
  const ds0 = s0 + (s1 - s0) * 0.3, ds1 = s0 + (s1 - s0) * 0.72, dt = t0 + 4.8 + 0.35;
  const dormer = rectRing(F, ds0, ds1, dt, dt + 2.6);
  kit.b.stucco.prism(dormer, floor + 2 * h, floor + 2 * h + 2.2, C.tan, { top: shade(C.slate, 0.9) });
  const dside = ringSides(dormer).find(harbor);
  for (let k = 0; k < 4; k++) {
    const a = 0.3 + k * (dside.length - 0.6) / 4;
    windowOn(kit, near, dside, a + 0.1, a + (dside.length - 0.6) / 4 - 0.1, floor + 2 * h + 0.35, floor + 2 * h + 1.85, { lit: hash(5, k) < 0.6, sill: false });
  }
  windows += 4;
  // Chimney, vent and the mast.
  const ch = F.at(s0 + 2, t1 - 3);
  kit.b.stucco.box(ch[0], roof.yt - 0.5, ch[1], 1.1, 0.9, 1.6, Math.atan2(F.e[0], -F.e[1]), C.tan);
  const mast = F.at(s1 - 3.5, t1 - 4);
  flagMast(kit, near, mast[0], roof.yt, mast[1], 9, Math.atan2(F.e[1], F.e[0]), { burgee: [C.blue, C.white] });
  // Doors to the deck.
  const gfront = ringSides(g).find(harbor);
  doorOn(kit, gfront, gfront.length / 2 - 0.9, gfront.length / 2 + 0.9, floor, floor + 2.4, { glass: true });
  sconce(kit, near, gfront, gfront.length / 2 - 1.5, floor + 2.3);
  sconce(kit, near, gfront, gfront.length / 2 + 1.5, floor + 2.3);
  return { id: B.id, floor: +floor.toFixed(2), top: +(floor + B.top).toFixed(2), windows };
}


/** Gutters along each wall's eave line and downspouts at its corners (near). */
function gutters(near, ring, eave, floor, over = 0.4) {
  for (const side of ringSides(ring)) {
    if (side.length < 1.5) continue;
    const a = side.at(-over, over), b = side.at(side.length + over, over);
    near.metal.beam(a[0], eave - 0.16, a[1], b[0], eave - 0.16, b[1], 0.14, 0.12, C.steel);
    const d = side.at(0.12, 0.1);
    near.metal.rod([d[0], floor, d[1]], [d[0], eave - 0.12, d[1]], 0.05, C.steel, 6);
  }
}

/** Park furniture in front of a side: a pair of bins and a bench (near). */
function parkFurniture(near, side, ground, s, { bench = true } = {}) {
  for (const [k, col] of [[0, rgb(0x3d5a45)], [0.75, rgb(0x5a6062)]]) {
    const p = side.at(s + k, 1.4), y = ground(p[0], p[1]);
    near.matte.cylinder(p[0], y, p[1], 0.3, 0.95, col, 8);
  }
  if (!bench) return;
  const a = side.at(s + 2.2, 1.6), b = side.at(s + 4.0, 1.6), y = ground(a[0], a[1]);
  near.matte.beam(a[0], y + 0.42, a[1], b[0], y + 0.42, b[1], 0.42, 0.06, rgb(0x6f5640));
  for (const q of [side.at(s + 2.35, 1.6), side.at(s + 3.85, 1.6)]) near.metal.box(q[0], y, q[1], 0.06, 0.4, 0.42, 0, C.darkFrame);
}

/** Vent stacks on a roof (main: they show from the air). */
function ventStacks(kit, F, points, y, h = 0.8) {
  for (const [s, t] of points) { const p = F.at(s, t); kit.metal.cylinder(p[0], y, p[1], 0.11, h, C.steel, 6); }
}

// ---------------------------------------------------------------------------------------------
// Restrooms and park buildings.

/** Restroom doors with pictograms, a lamp over each, on one side. */
function restroomDoors(kit, near, side, floor, kinds, { col = C.door } = {}) {
  const n = kinds.length, step = side.length / (n + 1);
  kinds.forEach((kind, i) => {
    const s = step * (i + 1);
    doorOn(kit, side, s - 0.5, s + 0.5, floor, floor + 2.15, { col });
    if (kind) pictogram(near, side, s + 0.85, floor + 1.55, kind);
    sconce(kit, near, side, s, floor + 2.45);
  });
}

/** Crissy Field East Beach restrooms: board walls, a dark standing-seam hip roof, a timber screen on the west. */
export function buildEastBeachRestrooms(kit, near, ground) {
  const B = EAST_BEACH_RESTROOMS, site = rectFrame(B.corners), ring = rectRing({ at: site.at }, 0, site.W, 0, site.L);
  const { floor, low } = grade(ring, ground, 0.12);
  const F = { at: site.at, local: null };
  const inner = rectRing(F, 0.7, site.W - 0.7, 0.7, site.L - 0.7);
  kit.ground.drape(rectRing(F, -1.6, site.W + 1.6, -1.6, site.L + 1.6), ground, 0.05, C.concrete, 3, [ring]);
  kit.matte.prism(inner, low, floor + 0.3, C.base, { top: false });
  kit.b.stucco.prism(inner, floor + 0.3, floor + B.eave, C.board, { top: false });
  const sides = ringSides(inner);
  const bySide = (dx, dz) => sides.reduce((b, s) => (s.out[0] * dx + s.out[2] * dz > b.out[0] * dx + b.out[2] * dz ? s : b));
  const west = bySide(-site.u[0], -site.u[1]), north = bySide(site.v[0], site.v[1]), south = bySide(-site.v[0], -site.v[1]), east = bySide(site.u[0], site.u[1]);
  // Vertical battens (near) and the louvre band under the eaves.
  for (const side of sides) {
    for (let s = 0.3; s < side.length; s += 0.6) plate(near.matte, side, s, s + 0.06, floor + 0.3, floor + B.eave - 0.45, shade(C.board, 0.86), 0.025);
    louvres(kit, near, side, 0.4, side.length - 0.4, floor + B.eave - 0.45, floor + B.eave - 0.05);
  }
  // The open-air changing yard: timber slat screen across the west face.
  plate(kit.matte, west, 0, west.length, floor, floor + 2.3, C.timber, 0.35);
  for (let s = 0.1; s < west.length; s += 0.16) plate(near.matte, west, s, s + 0.07, floor, floor + 2.3, C.timberDark, 0.38);
  restroomDoors(kit, near, south, floor, ['m', 'w', 'f']);
  restroomDoors(kit, near, north, floor, ['f', null]);
  restroomDoors(kit, near, east, floor, ['m', 'w']);
  hipRoof(kit, near, F, { s0: 0.15, s1: site.W - 0.15, t0: 0.15, t1: site.L - 0.15, eave: floor + B.eave, pitch: (B.ridge - B.eave) / (Math.min(site.W, site.L) / 2 - 0.15), over: 0.35, col: C.metalRoof, builder: kit.matte, caps: false });
  gutters(near, inner, floor + B.eave, floor, 0.7);
  parkFurniture(near, south, ground, 0.6);
  parkFurniture(near, north, ground, north.length - 5, { bench: false });
  ventStacks(kit, F, [[site.W * 0.35, site.L * 0.5], [site.W * 0.65, site.L * 0.5]], floor + B.ridge - 0.6, 1.0);
  // Beach shower and drinking fountain on the beach side.
  const sh = north.at(north.length * 0.75, 1.6);
  near.metal.rod([sh[0], ground(sh[0], sh[1]), sh[1]], [sh[0], ground(sh[0], sh[1]) + 2.3, sh[1]], 0.05, C.steel, 6);
  near.metal.rod([sh[0], ground(sh[0], sh[1]) + 2.25, sh[1]], [sh[0] + north.out[0] * 0.4, ground(sh[0], sh[1]) + 2.25, sh[1] + north.out[2] * 0.4], 0.03, C.steel, 4);
  const fo = north.at(north.length * 0.25, 1.2);
  near.matte.box(fo[0], ground(fo[0], fo[1]), fo[1], 0.5, 0.4, 0.95, 0, C.fountain);
  return { id: B.id, floor: +floor.toFixed(2), top: +(floor + B.ridge).toFixed(2) };
}

/** The Crissy Field Center building: linked terracotta pavilions, white fascia, solar arrays. */
export function buildCrissyCenter(kit, near, ground) {
  const B = CRISSY_CENTER, F = frame(B.origin, B.axis), ring = B.footprint;
  const { floor, low } = grade(ring, ground, 0.15);
  kit.ground.drape(rectRing(F, -2.5, 55, -12.5, 14), ground, 0.04, C.concrete, 6, [ring]);
  kit.matte.prism(ring, low, floor + 0.25, C.base, { top: false });
  kit.b.stucco.prism(ring, floor + 0.25, floor + B.wall, C.terracotta, { top: false });
  kit.matte.prism(ring, floor + B.wall, floor + B.wall + 0.35, C.trim, { top: rgb(0xd9d8d2) });
  // The pavilions rise above the glazed links: white walls up to low gables (ridge across the
  // building), white membrane roofs; the three southern ones carry solar arrays on the south-west slope.
  const Q = (s, t, y) => { const p = F.at(s, t); return [p[0], y, p[1]]; };
  const eaveTop = floor + B.parapet, rise = 0.95, roofTop = eaveTop + rise;
  const roofWhite = rgb(0xdedcd5);
  for (const [a0, a1, t0, t1, solar] of B.pavilions) {
    const A0 = a0 - 0.12, A1 = a1 + 0.12, T0 = t0 - 0.35, T1 = t1 + 0.35, am = (A0 + A1) / 2;
    kit.matte.prism(rectRing(F, a0 - 0.12, a1 + 0.12, t0 - 0.12, t1 + 0.12), floor + B.wall, eaveTop, C.trim, { top: false });
    // Gable ends (white) and the two roof slopes.
    for (const t of [t0 - 0.12, t1 + 0.12]) {
      const out = t < 0 ? [-F.n[0], 0, -F.n[1]] : [F.n[0], 0, F.n[1]];
      kit.matte.triFacing(Q(a0 - 0.12, t, eaveTop), Q(a1 + 0.12, t, eaveTop), Q(am, t, roofTop), C.trim, out);
    }
    const west = [-F.e[0], 2, -F.e[1]], east = [F.e[0], 2, F.e[1]];
    kit.matte.quadFacing(Q(A0, T0, eaveTop - 0.05), Q(am, T0, roofTop), Q(am, T1, roofTop), Q(A0, T1, eaveTop - 0.05), roofWhite, west);
    kit.matte.quadFacing(Q(am, T0, roofTop), Q(A1, T0, eaveTop - 0.05), Q(A1, T1, eaveTop - 0.05), Q(am, T1, roofTop), roofWhite, east);
    kit.matte.quadFacing(Q(A0, T0, eaveTop - 0.05), Q(A1, T0, eaveTop - 0.05), Q(A1, T1, eaveTop - 0.05), Q(A0, T1, eaveTop - 0.05), shade(roofWhite, 0.6), [0, -1, 0]);
    if (!solar) continue;
    // Panels lie 12 cm proud of the south-west slope, in strips with frame rails between them.
    const lift = (a) => eaveTop + ((a - A0) / (am - A0)) * rise + 0.12;
    for (let t = t0 + 0.6; t < t1 - 1.4; t += 2.05) {
      kit.metal.quadFacing(Q(A0 + 0.7, t, lift(A0 + 0.7)), Q(am - 0.5, t, lift(am - 0.5)), Q(am - 0.5, t + 1.75, lift(am - 0.5)), Q(A0 + 0.7, t + 1.75, lift(A0 + 0.7)), C.pv, west);
      near.metal.beam(...Q(A0 + 0.7, t + 1.85, lift(A0 + 0.7) - 0.02), ...Q(am - 0.5, t + 1.85, lift(am - 0.5) - 0.02), 0.08, 0.05, C.pvFrame);
    }
  }
  // Window walls: tall glazing on the south-east (the lawns and the entry walk), high windows behind.
  let windows = 0;
  for (const side of ringSides(ring)) {
    if (side.length < 3.4) continue;
    const se = side.out[0] * -F.n[0] + side.out[2] * -F.n[1] > 0.3;
    const count = Math.floor((side.length - 0.8) / 1.75);
    const st = (side.length - count * 1.75 + 0.3) / 2;
    for (let i = 0; i < count; i++) {
      const a = st + i * 1.75, m = side.at(a, 0.4);
      windowOn(kit, near, side, a, a + 1.45, floor + (se ? 0.5 : 2.2), floor + 3.55, { frame: C.trim, cols: 1, rows: se ? 2 : 1, lit: hash(6, m[0], m[1]) < 0.3, sill: !se });
      windows++;
    }
  }
  // Entry canopies over the two glazed links on the south-east face.
  for (const [a0, a1, tEdge] of B.entries) {
    kit.matte.prism(rectRing(F, a0 - 0.6, a1 + 0.6, tEdge - 2.8, tEdge + 0.05), floor + 3.0, floor + 3.25, C.trim, { top: C.trim, bottom: shade(C.trim, 0.7) });
    for (const s of [a0 - 0.4, a1 + 0.4]) { const p = F.at(s, tEdge - 2.6); kit.metal.cylinder(p[0], floor, p[1], 0.07, 3.0, C.steel, 6); }
    const side = ringSides(rectRing(F, a0, a1, tEdge, tEdge + 3)).find((sd) => sd.out[0] * -F.n[0] + sd.out[2] * -F.n[1] > 0.9);
    sconce(kit, near, side, 0.4, floor + 2.6);
    sconce(kit, near, side, side.length - 0.4, floor + 2.6);
  }
  return { id: B.id, floor: +floor.toFixed(2), top: +roofTop.toFixed(2), windows };
}

/**
 * Little Marina Green restrooms: white stucco under a clay-tile hip over the west hall (partly
 * under the cypress canopy in the orthophoto), and a flat-roofed white wing on the east toward the
 * lawn and the path (the oblique aerial), where the doors are.
 */
export function buildLittleGreenRestrooms(kit, near, ground) {
  const B = LITTLE_GREEN_RESTROOMS, site = rectFrame(B.corners), F = { at: site.at };
  const ring = rectRing(F, 0, site.W, 0, site.L);
  const { floor, low } = grade(ring, ground, 0.12);
  const split = site.W - B.wingWidth;
  const hall = rectRing(F, 0, split, 0, site.L), wing = rectRing(F, split, site.W, 0.9, site.L - 0.9);
  kit.ground.drape(rectRing(F, -1.4, site.W + 1.4, -1.4, site.L + 1.4), ground, 0.05, C.concrete, 3, [ring]);
  for (const r of [hall, wing]) kit.matte.prism(r, low, floor + 0.35, C.base, { top: false });
  kit.b.stucco.prism(hall, floor + 0.35, floor + B.eave, C.white, { top: false });
  kit.b.stucco.prism(wing, floor + 0.35, floor + B.eave - 0.4, C.white, { top: C.membrane });
  for (const side of ringSides(wing)) plate(kit.matte, side, -0.05, side.length + 0.05, floor + B.eave - 0.6, floor + B.eave - 0.35, C.trim, 0.07);
  hipRoof(kit, near, F, { s0: 0, s1: split, t0: 0, t1: site.L, eave: floor + B.eave, pitch: (B.ridge - B.eave) / (split / 2), over: 0.45, col: C.tile });
  const hs = ringSides(hall), ws = ringSides(wing);
  const bySide = (list, dx, dz) => list.reduce((b, s) => (s.out[0] * dx + s.out[2] * dz > b.out[0] * dx + b.out[2] * dz ? s : b));
  const east = bySide(ws, site.u[0], site.u[1]);
  restroomDoors(kit, near, east, floor, ['m', 'w']);
  restroomDoors(kit, near, bySide(hs, -site.v[0], -site.v[1]), floor, ['f']);
  doorOn(kit, bySide(hs, site.v[0], site.v[1]), 2.0, 3.8, floor, floor + 2.3, { col: C.steel });
  for (const side of hs) if (side.length > 6) louvres(kit, near, side, 0.8, side.length - 0.8, floor + B.eave - 0.5, floor + B.eave - 0.15);
  for (const side of ws) if (side.length > 6) louvres(kit, near, side, 1.0, side.length - 1.0, floor + B.eave - 0.95, floor + B.eave - 0.65);
  gutters(near, hall, floor + B.eave, floor, 0.45);
  parkFurniture(near, east, ground, 0.4);
  ventStacks(kit, F, [[split + 1.8, site.L * 0.35], [split + 3.2, site.L * 0.65]], floor + B.eave - 0.4, 0.7);
  return { id: B.id, floor: +floor.toFixed(2), top: +(floor + B.ridge).toFixed(2) };
}

/** The East Beach picnic building: tan board walls under a grey gable roof. */
export function buildPicnicBuilding(kit, near, ground) {
  const B = PICNIC_BUILDING, site = rectFrame(B.corners), F = { at: site.at };
  const ring = rectRing(F, 0.3, site.W - 0.3, 0.3, site.L - 0.3);
  const { floor, low } = grade(ring, ground, 0.1);
  kit.matte.prism(ring, low, floor + 0.25, C.base, { top: false });
  kit.b.stucco.prism(ring, floor + 0.25, floor + B.eave, rgb(0xc9b996), { top: false });
  const sides = ringSides(ring);
  // Gable ends: triangles up to the ridge, on the short sides.
  const ends = sides.filter((s) => s.length < site.W);
  for (const side of ends) {
    const m = side.length / 2;
    kit.b.stucco.triFacing(P(side, 0, floor + B.eave), P(side, side.length, floor + B.eave), P(side, m, floor + B.ridge), rgb(0xc9b996), side.out);
    louvres(kit, near, side, m - 0.5, m + 0.5, floor + B.eave + 0.2, floor + B.eave + 0.9);
  }
  gableRoof(kit.matte, { at: (a, b) => site.at(a, b) }, { a0: -0.15, a1: site.W + 0.15, b0: -0.25, b1: site.L + 0.25, eave: floor + B.eave - 0.15, ridge: floor + B.ridge, thick: 0.18, col: C.metalRoof });
  const long = sides.filter((s) => s.length >= site.W).sort((a, b) => a.out[0] - b.out[0]);
  restroomDoors(kit, near, long[1], floor, [null, null, null], { col: C.steel });
  for (const side of long) {
    plate(kit.matte, side, 0, side.length, floor + B.eave - 0.25, floor + B.eave, C.trim, 0.05);
    for (let a = 0.3; a < side.length; a += 0.5) plate(near.matte, side, a, a + 0.06, floor + 0.25, floor + B.eave - 0.25, rgb(0xb3a383), 0.025);
  }
  gutters(near, ring, floor + B.eave - 0.1, floor, 0.3);
  parkFurniture(near, long[1], ground, 1.0);
  // The fenced service yard on the north-east end (orthophoto).
  const yard = [site.at(site.W + 0.2, site.L - 6), site.at(site.W + 4.2, site.L - 6), site.at(site.W + 4.2, site.L + 1), site.at(site.W + 0.2, site.L + 1)];
  for (let i = 0; i < 3; i++) {
    const a = yard[i], b = yard[i + 1];
    railing(near.metal, [a[0], ground(a[0], a[1]), a[1]], [b[0], ground(b[0], b[1]), b[1]], 1.8, rgb(0x6d7274), { spacing: 2.4, post: 0.06 });
    near.fence.panel([a[0], ground(a[0], a[1]) + 0.1, a[1]], [b[0], ground(b[0], b[1]) + 0.1, b[1]], [b[0], ground(b[0], b[1]) + 1.75, b[1]], [a[0], ground(a[0], a[1]) + 1.75, a[1]], rgb(0x9aa0a2));
  }
  return { id: B.id, floor: +floor.toFixed(2), top: +(floor + B.ridge).toFixed(2) };
}

/** Marina Green restrooms: cream stucco, a light standing-seam hip roof, louvres and lamps. */
export function buildMarinaGreenRestrooms(kit, near, ground) {
  const B = MARINA_GREEN_RESTROOMS, site = rectFrame(B.corners), F = { at: site.at }, ring = B.footprint;
  const { floor, low } = grade(ring, ground, 0.1);
  kit.ground.drape(rectRing(F, -1.3, site.W + 1.3, -1.3, site.L + 1.3), ground, 0.05, C.concrete, 3, [ring]);
  kit.matte.prism(ring, low, floor + 0.3, C.base, { top: false });
  kit.b.stucco.prism(ring, floor + 0.3, floor + B.eave, C.cream, { top: false });
  hipRoof(kit, near, F, { s0: 0, s1: site.W, t0: 0, t1: site.L, eave: floor + B.eave, pitch: (B.ridge - B.eave) / (Math.min(site.W, site.L) / 2), over: 0.5, col: C.lightRoof, builder: kit.matte, caps: false });
  const sides = ringSides(ring).filter((s) => s.length > 4);
  for (const side of sides) louvres(kit, near, side, 0.6, side.length - 0.6, floor + B.eave - 0.5, floor + B.eave - 0.12);
  const kinds = [['m', 'w'], ['f'], ['w', 'm']];
  sides.slice(0, 3).forEach((side, i) => restroomDoors(kit, near, side, floor, kinds[i]));
  gutters(near, ring, floor + B.eave, floor, 0.5);
  parkFurniture(near, sides[0], ground, 0.3);
  for (const side of sides) for (let a = 0.35; a < side.length; a += 1.2) plate(near.matte, side, a, a + 0.05, floor + 0.3, floor + B.eave - 0.55, shade(C.cream, 0.88), 0.025);
  ventStacks(kit, F, [[site.W * 0.5, site.L * 0.4]], floor + B.ridge - 0.5, 0.9);
  return { id: B.id, floor: +floor.toFixed(2), top: +(floor + B.ridge).toFixed(2) };
}

/** Builders by site (see SHORE_SITES). Each returns a report per building. */
export const SHORE_BUILDERS = Object.freeze({
  'yacht-clubs': (kit, near, ground) => [buildStFrancis(kit, near, ground), buildGoldenGate(kit, near, ground)],
  'east-beach': (kit, near, ground) => [buildEastBeachRestrooms(kit, near, ground), buildCrissyCenter(kit, near, ground), buildLittleGreenRestrooms(kit, near, ground), buildPicnicBuilding(kit, near, ground)],
  'green-restrooms': (kit, near, ground) => [buildMarinaGreenRestrooms(kit, near, ground)],
});
