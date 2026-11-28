// The land beyond San Francisco: Alcatraz, Angel Island, Yerba Buena and Treasure Island, the
// Marin Headlands up to Mount Tamalpais, the Berkeley and Oakland hills, Mount Diablo, Mission
// Peak and San Bruno Mountain. Marin uses surveyed terrain. The other landforms are built
// from hand-placed ridges at their real latitude, longitude and summit height.
//
// Everything sits at its true position, so parallax while driving is exact. Land farther than the
// far plane is pulled toward the camera along its own view ray in the vertex shader (same
// direction, so the same place on screen) and lowered by the Earth's curvature with refraction.
// One merged geometry, one draw call, frustum culling off. Shores emerge where a hill drops below
// the water plane, so the coastline is organic.
import * as T from 'three';
import { toLocal } from '../../src/geo/project.ts';
import { fbm2 } from './noise.js';
import { SKY_PARS, SKY_FUNCS, fogUniforms } from './sky.js';
import { hexToLinear } from './tonemap.js';
const marinCoverUrl = new URL('./marin-cover.webp', import.meta.url).href;
import { MARIN_ELEVATION } from './marin-elevation.mjs';

// Earth radius with standard refraction (k = 0.13).
export const EARTH_EFFECTIVE_RADIUS = 7.32e6;

// ridge: [lat, lon, crest height m, half width m] points. dome: rounded or flat-topped mass,
// `along` its compass bearing and `across` it (half extents, m). Heights are before `sea` (metres
// sunk so shores are steep); `floor` lifts inland patches clear of the water plane.
export const LANDMASSES = [
  {
    id: 'alcatraz', bbox: [37.8226, -122.4292, 37.8308, -122.4166], res: 10, sea: 10, rock: 0.75, grain: 0.12,
    features: [{ dome: [37.8268, -122.4229], along: 285, across: 105, bearing: 300, h: 41, shape: 'plateau' }],
    boxes: [
      // cellhouse, lighthouse, the water tower and the low dock buildings, as plain dark masses
      { at: [37.8267, -122.4231], w: 150, d: 32, h: 14, base: 40, bearing: 300, albedo: '#9b968e' },
      { at: [37.8262, -122.4227], w: 7, d: 7, h: 26, base: 40, bearing: 300, albedo: '#aaa59c' },
      { at: [37.8282, -122.4252], w: 10, d: 10, h: 22, base: 30, bearing: 300, albedo: '#8a857e' },
      { at: [37.8259, -122.4214], w: 80, d: 22, h: 12, base: 6, bearing: 300, albedo: '#8d8780' },
    ],
  },
  {
    id: 'angel', bbox: [37.8445, -122.4535, 37.8775, -122.4095], res: 32, sea: 22, grain: 0.45, rugged: 0.24, trees: 0.45,
    features: [
      { dome: [37.8609, -122.4325], along: 1200, across: 1300, bearing: 0, h: 240, shape: 'round' },
      { ridge: [[37.8609, -122.4325, 230, 600], [37.8535, -122.4195, 70, 380]] },
      { ridge: [[37.8609, -122.4325, 230, 600], [37.8600, -122.4470, 55, 330]] },
      { ridge: [[37.8609, -122.4325, 230, 600], [37.8712, -122.4290, 70, 360]] },
      { ridge: [[37.8609, -122.4325, 230, 600], [37.8625, -122.4150, 60, 330]] },
    ],
  },
  {
    id: 'yerba-buena', bbox: [37.8020, -122.3790, 37.8335, -122.3560], res: 22, sea: 14, grain: 0.3, rugged: 0.3, trees: 0.75,
    features: [
      { dome: [37.8094, -122.3660], along: 640, across: 520, bearing: 80, h: 104, shape: 'mesa' },
      { ridge: [[37.8098, -122.3668, 105, 330], [37.8112, -122.3618, 72, 300], [37.8118, -122.3585, 40, 230]] },
      { ridge: [[37.8092, -122.3662, 95, 300], [37.8068, -122.3700, 55, 260]] },
      // Treasure Island: flat fill, rectangular, with trees and hangars as low noise
      { dome: [37.8237, -122.3708], along: 860, across: 520, bearing: 340, h: 11, shape: 'plateau' },
      { ridge: [[37.8160, -122.3690, 9, 70], [37.8128, -122.3672, 9, 70]] },
    ],
  },
  {
    id: 'marin', bbox: MARIN_ELEVATION.bounds, res: 52, taper: 450, raster: MARIN_ELEVATION, normalSpan: 1,
  },
  {
    id: 'east-bay', bbox: [37.6000, -122.4400, 38.0000, -121.9800], res: 260, sea: 0, taper: 2500,
    // The flats: land east of this shoreline (north to south), rising 7 m per km to 45 m.
    shore: { grade: 0.007, cap: 45, line: [
      [38.0000, -122.4300], [37.9650, -122.4280], [37.9300, -122.4150], [37.9130, -122.3900],
      [37.9050, -122.3600], [37.9000, -122.3200], [37.8850, -122.3150], [37.8650, -122.3080],
      [37.8400, -122.3000], [37.8250, -122.3150], [37.8050, -122.3300], [37.7900, -122.3200],
      [37.7750, -122.3000], [37.7600, -122.3000], [37.7400, -122.2700], [37.7250, -122.2200],
      [37.7000, -122.2000], [37.6600, -122.1700], [37.6200, -122.1400], [37.6000, -122.1300]] },
    features: [
      // Point Richmond's hills
      { ridge: [[37.9350, -122.4050, 120, 700], [37.9220, -122.3880, 150, 800], [37.9150, -122.3700, 90, 600]] },
      // San Pablo Ridge, Vollmer Peak 581 m, Grizzly Peak 530 m, Round Top 535 m, Redwood Peak 492 m
      { ridge: [[37.9900, -122.3300, 240, 2600], [37.9650, -122.3100, 300, 2800], [37.9400, -122.2950, 330, 3000],
        [37.9150, -122.2550, 410, 3200], [37.8838, -122.2208, 590, 3400], [37.8650, -122.2120, 520, 3400],
        [37.8467, -122.1979, 545, 3400], [37.8300, -122.1850, 480, 3300], [37.8134, -122.1703, 500, 3300],
        [37.7900, -122.1500, 450, 3200], [37.7600, -122.1250, 385, 3100], [37.7350, -122.1000, 360, 3000],
        [37.7000, -122.0700, 335, 3000], [37.6600, -122.0400, 320, 3000], [37.6200, -122.0100, 300, 3000]] },
      // Las Trampas and Rocky Ridge, the second line of hills
      { ridge: [[37.8700, -122.0900, 380, 2600], [37.8200, -122.0500, 540, 2800], [37.7800, -122.0200, 500, 2600],
        [37.7400, -121.9900, 440, 2400]] },
    ],
  },
  {
    id: 'diablo', bbox: [37.7600, -122.0100, 38.0000, -121.7900], res: 380, sea: 0, floor: 80, taper: 3500,
    features: [
      { dome: [37.8816, -121.9142], along: 7000, across: 6500, bearing: 0, h: 1180, shape: 'round' },
      { dome: [37.8889, -121.8967], along: 3200, across: 3000, bearing: 0, h: 1065, shape: 'round' },
      { ridge: [[37.8816, -121.9142, 900, 2600], [37.8500, -121.9500, 650, 2600], [37.8100, -121.9800, 420, 2400]] },
      { ridge: [[37.8816, -121.9142, 900, 2600], [37.9100, -121.9500, 700, 2400], [37.9400, -121.9900, 380, 2200]] },
    ],
  },
  {
    id: 'mission', bbox: [37.4400, -121.9600, 37.6000, -121.8000], res: 420, sea: 0, floor: 20, taper: 3000,
    features: [
      { ridge: [[37.5800, -121.9300, 420, 3000], [37.5450, -121.9050, 600, 3200], [37.5126, -121.8805, 770, 3300],
        [37.4900, -121.8700, 800, 3300], [37.4600, -121.8500, 600, 3000]] },
    ],
  },
  {
    id: 'san-bruno', bbox: [37.6620, -122.4750, 37.7140, -122.3850], res: 110, sea: 0, floor: 30, taper: 1400,
    features: [
      { ridge: [[37.6880, -122.4620, 280, 1400], [37.6880, -122.4339, 405, 1600], [37.6920, -122.4100, 330, 1500],
        [37.6950, -122.3950, 200, 1200]] },
    ],
  },
];

const RAD = Math.PI / 180;
const local = (lat, lon) => toLocal(lat, lon);

// Smooth bell, 1 at the crest, 0 at u >= 1, flat at both ends.
const bell = (u) => (u >= 1 ? 0 : (0.5 + 0.5 * Math.cos(Math.PI * u)) ** 0.85);
const plateau = (u) => (u >= 1 ? 0 : 1 - smooth(0.62, 1, u));
const mesa = (u) => (u >= 1 ? 0 : 1 - smooth(0.2, 1, u)); // broad rounded top, steady flanks
function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

// `lift` raises every crest by the mass's `sea`, so listed heights stay true summit heights while
// a larger `sea` gives steeper shores.
function compileFeature(f, lift = 0) {
  if (f.dome) {
    const c = local(f.dome[0], f.dome[1]);
    const b = (f.bearing ?? 0) * RAD;
    // along = compass bearing direction (x = sin, z = -cos), across = perpendicular
    const ax = Math.sin(b), az = -Math.cos(b);
    const p = f.shape === 'plateau' ? 3.2 : 2;
    const profile = f.shape === 'plateau' ? plateau : f.shape === 'mesa' ? mesa : bell;
    return (x, z) => {
      const dx = x - c.x, dz = z - c.z;
      const u = (dx * ax + dz * az) / f.along, v = (dx * -az + dz * ax) / f.across;
      const r = (Math.abs(u) ** p + Math.abs(v) ** p) ** (1 / p);
      return (f.h + lift) * profile(r);
    };
  }
  const pts = f.ridge.map(([lat, lon, h, w]) => ({ ...local(lat, lon), h: h + lift, w }));
  return (x, z) => {
    let best = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const ex = b.x - a.x, ez = b.z - a.z, len2 = ex * ex + ez * ez || 1;
      const t = Math.min(1, Math.max(0, ((x - a.x) * ex + (z - a.z) * ez) / len2));
      const px = a.x + ex * t - x, pz = a.z + ez * t - z;
      const r = Math.sqrt(px * px + pz * pz);
      const w = a.w + (b.w - a.w) * t;
      if (r >= w) continue;
      const v = (a.h + (b.h - a.h) * t) * bell(r / w);
      if (v > best) best = v;
    }
    return best;
  };
}

function compileShore(shore) {
  const pts = shore.line.map(([lat, lon]) => local(lat, lon));
  return (x, z) => {
    // signed distance to the polyline, positive on the east (land) side of north-to-south travel
    let bestD = Infinity, sign = 1;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const ex = b.x - a.x, ez = b.z - a.z, len2 = ex * ex + ez * ez || 1;
      const t = Math.min(1, Math.max(0, ((x - a.x) * ex + (z - a.z) * ez) / len2));
      const px = x - (a.x + ex * t), pz = z - (a.z + ez * t);
      const d = Math.hypot(px, pz);
      if (d < bestD) { bestD = d; sign = ex * pz - ez * px < 0 ? 1 : -1; }
    }
    return Math.max(-30, Math.min(shore.cap, sign * bestD * shore.grade));
  };
}

// Each row starts from zero. Zigzag-encoded elevation deltas keep the bundled raster compact.
function rasterSamples({ width, height, data }) {
  const bytes = atob(data);
  const heights = new Int16Array(width * height);
  let i = 0;
  for (let row = 0; row < height; row++) {
    let sample = 0;
    for (let col = 0; col < width; col++) {
      let unsigned = 0, shift = 0, byte;
      do {
        byte = bytes.charCodeAt(i++);
        unsigned |= (byte & 127) << shift;
        shift += 7;
      } while (byte & 128);
      sample += (unsigned >>> 1) ^ -(unsigned & 1);
      heights[row * width + col] = sample;
    }
  }
  return heights;
}

function rasterHeight(x, z, field, mass, heights) {
  const { width, height } = mass.raster;
  const { minX, minZ, maxX, maxZ } = field;
  const col = (x - minX) / (maxX - minX) * width - 0.5;
  const row = (z - minZ) / (maxZ - minZ) * height - 0.5;
  const c = Math.max(0, Math.min(width - 1, col));
  const r = Math.max(0, Math.min(height - 1, row));
  const i = Math.floor(c), j = Math.floor(r);
  const i1 = Math.min(i + 1, width - 1), j1 = Math.min(j + 1, height - 1);
  const top = heights[j * width + i] * (1 - c + i) + heights[j * width + i1] * (c - i);
  const bottom = heights[j1 * width + i] * (1 - c + i) + heights[j1 * width + i1] * (c - i);
  const y = top * (1 - r + j) + bottom * (r - j);
  const edge = Math.min(x - minX, maxX - x, z - minZ, maxZ - z);
  return -4 + (y + 4) * smooth(0, mass.taper, edge);
}

/** Height (m above the water plane) of one landmass at local (x, z). */
export function makeHeightField(mass) {
  const sw = local(mass.bbox[0], mass.bbox[1]), ne = local(mass.bbox[2], mass.bbox[3]);
  const minX = sw.x, maxX = ne.x, minZ = ne.z, maxZ = sw.z;
  const field = { minX, maxX, minZ, maxZ };
  if (mass.raster) {
    const heights = rasterSamples(mass.raster);
    return { ...field, height: (x, z) => rasterHeight(x, z, field, mass, heights) };
  }
  const fns = mass.features.map((f) => compileFeature(f, mass.sea));
  const rugged = mass.rugged ?? 0.16;
  const shore = mass.shore ? compileShore(mass.shore) : null;
  const seed = [...mass.id].reduce((s, ch) => s + ch.charCodeAt(0), 0);
  const height = (x, z) => {
    let h = 0;
    for (const fn of fns) h = Math.max(h, fn(x, z));
    const g = mass.grain ?? 1; // small islands get finer relief
    const big = fbm2(x / (2300 * g), z / (2300 * g), 4, seed);
    const gully = 1 - Math.abs(fbm2(x / (650 * g), z / (650 * g), 3, seed + 9));
    const relief = Math.min(1, h / 90);
    h = h * (0.9 + 0.16 * big) + relief * (gully - 0.55) * Math.min(90, h * rugged);
    if (mass.rock) h += relief * fbm2(x / 60, z / 60, 2, seed + 3) * 3 * mass.rock;
    h -= mass.sea;
    // No flat skin at y = 0: water-side ground drops clear of the water plane.
    if (shore) h = Math.max(h > 0.5 ? h : -30, shore(x, z));
    if (mass.floor !== undefined) h = Math.max(h, mass.floor);
    if (mass.taper) {
      const e = Math.min(x - minX, maxX - x, z - minZ, maxZ - z);
      h = -25 + (h + 25) * smooth(0, mass.taper, e);
    }
    return h;
  };
  return { ...field, height };
}

// Per-vertex albedo (linear): summer-gold grass, chaparral, oak and bay forest on the shaded
// north slopes, grey towns on the East Bay flats, pale rock on Alcatraz.
const PALETTE = {
  grass: hexToLinear('#8f7a52'), scrub: hexToLinear('#5f5a3c'), forest: hexToLinear('#36432f'),
  meadow: hexToLinear('#809960'), brush: hexToLinear('#516f49'), ravine: hexToLinear('#364f41'),
  bluff: hexToLinear('#8c846d'), town: hexToLinear('#77726c'), rock: hexToLinear('#8a847c'), shore: hexToLinear('#5c564d'),
};

function albedoAt(mass, x, z, h, nx, ny, nz, flatShore) {
  const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  if (mass.rock) return mix3(PALETTE.rock, PALETTE.shore, smooth(8, 0, h));
  const n = fbm2(x / 900, z / 900, 3, 77);
  if (mass.id === 'marin') {
    const exposure = nx * .32 + nz * .53;
    const patch = smooth(-.43, .42, n - exposure);
    const meadow = mix3(PALETTE.meadow, PALETTE.brush, patch);
    const slope = mix3(meadow, PALETTE.ravine, smooth(.2,.75,patch - exposure) * .55);
    return mix3(slope, PALETTE.bluff, (1 - smooth(5,38,h)) * smooth(.03,.26,1-ny));
  }
  const north = Math.max(0, -nz) * (1 - ny) * 3; // north-facing slopes hold trees
  let c = mix3(PALETTE.grass, PALETTE.scrub, smooth(-0.3, 0.5, n));
  const trees = mass.trees ?? 0;
  c = mix3(c, PALETTE.forest, Math.min(1, smooth(0.1, 0.6, north + n * 0.4) + smooth(450, 750, h) * 0.6 + trees * smooth(-0.6, 0.2, n)));
  if (flatShore) c = mix3(c, PALETTE.town, 0.85);
  return mix3(c, PALETTE.shore, smooth(10, 0, h));
}

function pushBox(out, box, mass) {
  const c = local(box.at[0], box.at[1]);
  const b = (box.bearing ?? 0) * RAD, ax = Math.sin(b), az = -Math.cos(b);
  const hw = box.w / 2, hd = box.d / 2, y0 = box.base, y1 = box.base + box.h;
  const albedo = hexToLinear(box.albedo);
  const corner = (u, v, y) => [c.x + ax * u - az * v, y, c.z + az * u + ax * v];
  const faces = [
    { n: [ax, 0, az], q: [[hw, -hd], [hw, hd]] }, { n: [-ax, 0, -az], q: [[-hw, hd], [-hw, -hd]] },
    { n: [-az, 0, ax], q: [[hw, hd], [-hw, hd]] }, { n: [az, 0, -ax], q: [[-hw, -hd], [hw, -hd]] },
  ];
  for (const f of faces) {
    const base = out.positions.length / 3;
    const [p, q] = f.q;
    for (const v of [corner(p[0], p[1], y0), corner(q[0], q[1], y0), corner(q[0], q[1], y1), corner(p[0], p[1], y1)]) {
      out.positions.push(...v); out.normals.push(...f.n); out.albedo.push(...albedo);
    }
    out.index.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const base = out.positions.length / 3;
  for (const v of [corner(-hw, -hd, y1), corner(hw, -hd, y1), corner(hw, hd, y1), corner(-hw, hd, y1)]) {
    out.positions.push(...v); out.normals.push(0, 1, 0); out.albedo.push(...albedo);
  }
  out.index.push(base, base + 2, base + 1, base, base + 3, base + 2);
}

// Drop the grid vertices (from `base` on) that no kept triangle uses: most of a grid is open water.
function compact(out, base) {
  const count = out.positions.length / 3 - base;
  const remap = new Int32Array(count).fill(-1);
  let next = 0;
  for (let k = 0; k < out.index.length; k++) {
    const v = out.index[k] - base;
    if (v < 0) continue;
    if (remap[v] < 0) remap[v] = next++;
    out.index[k] = base + remap[v];
  }
  const keep = (arr) => {
    const src = arr.slice(base * 3), dst = new Array(next * 3);
    for (let v = 0; v < count; v++) if (remap[v] >= 0) for (let c = 0; c < 3; c++) dst[remap[v] * 3 + c] = src[v * 3 + c];
    arr.length = base * 3;
    for (const x of dst) arr.push(x);
  };
  keep(out.positions); keep(out.normals); keep(out.albedo);
}

/** All landmasses merged into one indexed geometry: position, normal, aAlbedo. */
export function buildLandGeometry(masses = LANDMASSES) {
  const out = { positions: [], normals: [], albedo: [], index: [] };
  for (const mass of masses) {
    const field = makeHeightField(mass);
    const shoreFn = mass.shore ? compileShore(mass.shore) : null;
    const nx = Math.max(2, Math.round((field.maxX - field.minX) / mass.res) + 1);
    const nz = Math.max(2, Math.round((field.maxZ - field.minZ) / mass.res) + 1);
    const dx = (field.maxX - field.minX) / (nx - 1), dz = (field.maxZ - field.minZ) / (nz - 1);
    const H = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) H[j * nx + i] = field.height(field.minX + i * dx, field.minZ + j * dz);
    const at = (i, j) => H[Math.min(nz - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))];
    const base = out.positions.length / 3;
    // Average over a wider patch when distant surveyed gullies are smaller than a screen pixel.
    const span = mass.normalSpan ?? 1;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = field.minX + i * dx, z = field.minZ + j * dz, h = at(i, j);
      const gx = (at(i + span, j) - at(i - span, j)) / (2 * dx * span);
      const gz = (at(i, j + span) - at(i, j - span)) / (2 * dz * span);
      const len = Math.hypot(gx, 1, gz);
      const n = [-gx / len, 1 / len, -gz / len];
      const flatShore = shoreFn ? h < 60 && shoreFn(x, z) > 2 && h - shoreFn(x, z) < 12 : false;
      out.positions.push(x, h, z);
      out.normals.push(...n);
      out.albedo.push(...albedoAt(mass, x, z, h, n[0], n[1], n[2], flatShore));
    }
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      if (Math.max(H[a], H[b], H[c], H[d]) < -1.5) continue; // fully under water
      out.index.push(base + a, base + c, base + b, base + b, base + c, base + d);
    }
    compact(out, base);
    for (const box of mass.boxes ?? []) pushBox(out, box, mass);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(out.positions, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(out.normals, 3));
  g.setAttribute('aAlbedo', new T.Float32BufferAttribute(out.albedo, 3));
  g.setIndex(out.positions.length / 3 > 65535 ? new T.Uint32BufferAttribute(out.index, 1) : new T.Uint16BufferAttribute(out.index, 1));
  return g;
}

/** Distance compression used by the vertex shader, exposed for tests. */
export function compressDistance(d, knee, maxR) {
  if (d <= knee) return d;
  const a = maxR - knee;
  return knee + a * (1 - Math.exp(-(d - knee) / a));
}

const VERTEX = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 aAlbedo;
uniform vec4 uLandFit;    // knee m, max radius m, effective Earth radius m, unused
varying vec3 vAlbedo;
varying vec3 vNormalW;
varying vec3 vRel;        // true offset from the camera (curvature applied)
varying float vHeight;
varying vec2 vLandXZ;
void main() {
  vec3 rel = position - cameraPosition;
  float dh = length(rel.xz);
  rel.y -= dh * dh / (2.0 * uLandFit.z);
  float a = uLandFit.y - uLandFit.x;
  float dc = dh > uLandFit.x ? uLandFit.x + a * (1.0 - exp(-(dh - uLandFit.x) / a)) : dh;
  vRel = rel;
  vHeight = position.y;
  vLandXZ = position.xz;
  vAlbedo = aAlbedo;
  vNormalW = normal;
  gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + rel * (dc / max(dh, 1e-3)), 1.0);
  #include <logdepthbuf_vertex>
}
`;

const FRAGMENT = /* glsl */ `
#include <common>
#include <dithering_pars_fragment>
#include <logdepthbuf_pars_fragment>
${SKY_PARS}
uniform vec3 fogColor;
uniform float fogDensity;
uniform sampler2D uMarinCover;
uniform vec4 uMarinExtent;
uniform vec3 uSunLight;
uniform vec3 uHemiSky;
uniform vec3 uHemiGround;
uniform vec4 uLandAir;    // visibility m, haze height m, low haze boost, share of scene fog
varying vec3 vAlbedo;
varying vec3 vNormalW;
varying vec3 vRel;
varying float vHeight;
varying vec2 vLandXZ;
${SKY_FUNCS}
void main() {
  #include <logdepthbuf_fragment>
  float dist = length(vRel);
  vec3 dir = vRel / max(dist, 1e-3);
  vec3 n = normalize(vNormalW);
  float ndl = max(dot(n, uSunDir), 0.0);
  vec3 hemi = mix(uHemiGround, uHemiSky, 0.5 + 0.5 * n.y);
  vec3 albedo = vAlbedo;
  vec2 uv=(vLandXZ-uMarinExtent.xy)/uMarinExtent.zw;
  if(all(greaterThan(uv,vec2(0.))) && all(lessThan(uv,vec2(1.))) && vHeight>1.) {
    vec3 measured=texture2D(uMarinCover,uv).rgb;
    float border=min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y));
    albedo=mix(albedo,measured*.94+vec3(.010,.010,.007),.92*smoothstep(0.,.009,border));
  }
  vec3 col = albedo * (uSunLight * ndl + hemi) * RECIPROCAL_PI;
  // Aerial perspective: the air between us and the hill glows with the horizon sky behind it.
  // Near air scatters cool (the anti-sun horizon tone); only deep air takes the sunset colour.
  vec3 air = mix(uHorizon, fcAir(dir), smoothstep(1500.0, 30000.0, dist));
  float low = exp(-max(vHeight, 0.0) / uLandAir.y);
  float ap = clamp((1.0 - exp(-dist / uLandAir.x)) * (1.0 + uLandAir.z * low), 0.0, 1.0);
  col = mix(col, air, ap);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  float fd = fogDensity * uLandAir.w * dist;
  float fogF = 1.0 - exp(-fd * fd);
  fogF = max(fogF, low * smoothstep(1500.0, 26000.0, dist) * 0.7);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogF);
  #include <dithering_fragment>
}
`;

export function createLandforms(shared, surveyedIsland = false) {
  const sw=local(37.803,-122.63), ne=local(37.958,-122.448);
  const cover=new T.TextureLoader().load(marinCoverUrl);
  cover.colorSpace=T.SRGBColorSpace;
  cover.anisotropy=4;
  const uniforms = {
    ...shared,
    uMarinCover:{value:cover},
    uMarinExtent:{value:new T.Vector4(sw.x, sw.z, ne.x-sw.x, ne.z-sw.z)},
    ...fogUniforms(),
    uLandFit: { value: new T.Vector4(8500, 13300, EARTH_EFFECTIVE_RADIUS, 0) },
    uLandAir: { value: new T.Vector4(16000, 140, 1, 0.2) },
  };
  const material = new T.ShaderMaterial({
    name: 'fc-landforms',
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    fog: true,
    dithering: true,
  });
  // The waterfront streams surveyed terrain at Yerba Buena, including the tunnel portals.
  const masses = surveyedIsland ? LANDMASSES.filter(mass => mass.id !== 'yerba-buena') : LANDMASSES;
  const mesh = new T.Mesh(buildLandGeometry(masses), material);
  mesh.name = 'atmosphere-landforms';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000;
  mesh.matrixAutoUpdate = false;
  return { mesh, uniforms };
}
