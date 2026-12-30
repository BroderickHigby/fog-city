// The land beyond San Francisco: Alcatraz, Angel Island, Yerba Buena and Treasure Island, the
// Marin Headlands up to Mount Tamalpais, the Berkeley and Oakland hills, Mount Diablo, Mission
// Peak and San Bruno Mountain. Marin uses surveyed terrain. Alcatraz has its own outline, cliffs
// and buildings (alcatraz.js). The other landforms are built from hand-placed ridges at their
// real latitude, longitude and summit height. Two scanned surfaces (land-scans.md) add grain.
//
// Everything sits at its true position, so parallax while driving is exact. Land farther than the
// far plane is pulled toward the camera along its own view ray in the vertex shader (same
// direction, so the same place on screen) and lowered by the Earth's curvature with refraction.
// One merged geometry, one draw call, frustum culling off. Shores emerge where a hill drops below
// the water plane, so the coastline is organic.
import * as T from 'three';
import { toLocal } from '../../src/geo/project.ts';
import { runSteps } from '../air-perf/steps.mjs';
import { fbm2 } from './noise.js';
import { SKY_PARS, SKY_FUNCS, fogUniforms } from './sky.js';
import { hexToLinear } from './tonemap.js';
const marinCoverUrl = new URL('./marin-cover.webp', import.meta.url).href;
import { MARIN_ELEVATION } from './marin-elevation.mjs';
import { alcatrazHeight, pushAlcatraz, ALCATRAZ_CENTRE } from './alcatraz.js';
import { attachAlcatrazClose } from '../alcatraz-close/index.js';
import { LAND_AIR } from './air.js';
const landScrubUrl = new URL('./land-scrub.webp', import.meta.url).href;
const landRockUrl = new URL('./land-rock.webp', import.meta.url).href;

// Earth radius with standard refraction (k = 0.13).
export const EARTH_EFFECTIVE_RADIUS = 7.32e6;

// ridge: [lat, lon, crest height m, half width m] points. dome: rounded or flat-topped mass,
// `along` its compass bearing and `across` it (half extents, m). Heights are before `sea` (metres
// sunk so shores are steep); `floor` lifts inland patches clear of the water plane.
export const LANDMASSES = [
  {
    // Outline, cliffs, terraces and buildings are authored in alcatraz.js.
    id: 'alcatraz', bbox: [37.8226, -122.4292, 37.8308, -122.4166], island: { height: alcatrazHeight, push: pushAlcatraz },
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
      const px = a.x + ex * t - x, pz = a.z + ez * t - z, w = a.w + (b.w - a.w) * t, away = px * px + pz * pz;
      if (away > w * w * 1.000001) continue; // (the most common answer, without the root)
      const r = Math.sqrt(away);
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
    let bestD = Infinity, nearest = Infinity, sign = 1;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const ex = b.x - a.x, ez = b.z - a.z, len2 = ex * ex + ez * ez || 1;
      const t = Math.min(1, Math.max(0, ((x - a.x) * ex + (z - a.z) * ez) / len2));
      const px = x - (a.x + ex * t), pz = z - (a.z + ez * t), away = px * px + pz * pz;
      if (away > nearest) continue;
      const d = Math.hypot(px, pz);
      if (d < bestD) { bestD = d; nearest = away * 1.000001; sign = ex * pz - ez * px < 0 ? 1 : -1; }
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
  if (mass.island) return { ...field, height: mass.island.height };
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

// The colour in work: each step mixes the next one into it.
const tint = new Float64Array(3);
const lay = (c) => { tint[0] = c[0]; tint[1] = c[1]; tint[2] = c[2]; };
const mixIn = (c, t) => { tint[0] += (c[0] - tint[0]) * t; tint[1] += (c[1] - tint[1]) * t; tint[2] += (c[2] - tint[2]) * t; };

/** Writes the colour of the ground at one vertex into `tint`. */
function albedoAt(mass, x, z, h, nx, ny, nz, flatShore) {
  if (mass.rock) { lay(PALETTE.rock); mixIn(PALETTE.shore, smooth(8, 0, h)); return; }
  const n = fbm2(x / 900, z / 900, 3, 77);
  if (mass.id === 'marin') {
    const exposure = nx * .32 + nz * .53;
    const patch = smooth(-.43, .42, n - exposure);
    lay(PALETTE.meadow); mixIn(PALETTE.brush, patch);
    mixIn(PALETTE.ravine, smooth(.2,.75,patch - exposure) * .55);
    mixIn(PALETTE.bluff, (1 - smooth(5,38,h)) * smooth(.03,.26,1-ny));
    return;
  }
  const north = Math.max(0, -nz) * (1 - ny) * 3; // north-facing slopes hold trees
  lay(PALETTE.grass); mixIn(PALETTE.scrub, smooth(-0.3, 0.5, n));
  const trees = mass.trees ?? 0;
  mixIn(PALETTE.forest, Math.min(1, smooth(0.1, 0.6, north + n * 0.4) + smooth(450, 750, h) * 0.6 + trees * smooth(-0.6, 0.2, n)));
  if (flatShore) mixIn(PALETTE.town, 0.85);
  mixIn(PALETTE.shore, smooth(10, 0, h));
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
      out.positions.push(...v); out.normals.push(...f.n); out.albedo.push(...albedo); out.shade.push(1);
    }
    out.index.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const base = out.positions.length / 3;
  for (const v of [corner(-hw, -hd, y1), corner(hw, -hd, y1), corner(hw, hd, y1), corner(-hw, hd, y1)]) {
    out.positions.push(...v); out.normals.push(0, 1, 0); out.albedo.push(...albedo); out.shade.push(1);
  }
  out.index.push(base, base + 2, base + 1, base, base + 3, base + 2);
}

/** One landmass on its grid. Most of a grid is open water: only the vertices that a triangle uses are made. */
function buildMass(mass) {
  const field = makeHeightField(mass);
  const shoreFn = mass.shore ? compileShore(mass.shore) : null;
  const nx = Math.max(2, Math.round((field.maxX - field.minX) / mass.res) + 1);
  const nz = Math.max(2, Math.round((field.maxZ - field.minZ) / mass.res) + 1);
  const dx = (field.maxX - field.minX) / (nx - 1), dz = (field.maxZ - field.minZ) / (nz - 1);
  const H = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) H[j * nx + i] = field.height(field.minX + i * dx, field.minZ + j * dz);
  const at = (i, j) => H[Math.min(nz - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))];
  // The triangles, and the vertices in the order in which the triangles ask for them.
  const index = new Uint32Array((nx - 1) * (nz - 1) * 6), number = new Int32Array(nx * nz).fill(-1), used = new Int32Array(nx * nz);
  let corners = 0, count = 0;
  const vertex = (k) => { if (number[k] < 0) { number[k] = count; used[count++] = k; } return number[k]; };
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    if (Math.max(H[a], H[b], H[c], H[d]) < -1.5) continue; // fully under water
    const p = vertex(a), q = vertex(c), r = vertex(b), s = vertex(d);
    index[corners++] = p; index[corners++] = q; index[corners++] = r;
    index[corners++] = r; index[corners++] = q; index[corners++] = s;
  }
  const positions = new Float32Array(count * 3), normals = new Float32Array(count * 3), albedo = new Float32Array(count * 3), shade = new Float32Array(count);
  // Average over a wider patch when distant surveyed gullies are smaller than a screen pixel.
  const span = mass.normalSpan ?? 1;
  for (let v = 0; v < count; v++) {
    const i = used[v] % nx, j = (used[v] - i) / nx, o = v * 3;
    const x = field.minX + i * dx, z = field.minZ + j * dz, h = at(i, j);
    const gx = (at(i + span, j) - at(i - span, j)) / (2 * dx * span);
    const gz = (at(i, j + span) - at(i, j - span)) / (2 * dz * span);
    const len = Math.hypot(gx, 1, gz), east = -gx / len, up = 1 / len, south = -gz / len;
    const coast = shoreFn && h < 60 ? shoreFn(x, z) : 0;
    albedoAt(mass, x, z, h, east, up, south, coast > 2 && h - coast < 12);
    positions[o] = x; positions[o + 1] = h; positions[o + 2] = z;
    normals[o] = east; normals[o + 1] = up; normals[o + 2] = south;
    albedo.set(tint, o);
    // Ravines sit in their own shade and ridges catch the sky: the hills get their folds back.
    const hollow = ((at(i + 2, j) + at(i - 2, j) + at(i, j + 2) + at(i, j - 2)) / 4 - h) / (dx + dz);
    shade[v] = Math.min(1.12, Math.max(.6, 1 - hollow * 1.5));
  }
  return { positions, normals, albedo, shade, index: index.subarray(0, corners) };
}

/** All landmasses merged into one indexed geometry: position, normal, aAlbedo. In steps, a landmass each (air-perf/steps.mjs). */
export function* landGeometrySteps(masses = LANDMASSES) {
  const parts = [];
  for (const mass of masses) {
    const own = { positions: [], normals: [], albedo: [], shade: [], index: [] };
    if (mass.island) { mass.island.push(own); parts.push(own); yield; continue; }
    parts.push(buildMass(mass));
    for (const box of mass.boxes ?? []) pushBox(own, box, mass);
    if (own.shade.length) parts.push(own);
    yield;
  }
  const merge = (name) => {
    const all = new Float32Array(parts.reduce((n, part) => n + part[name].length, 0));
    let to = 0;
    for (const part of parts) { all.set(part[name], to); to += part[name].length; }
    return all;
  };
  const g = new T.BufferGeometry(), shade = merge('shade');
  g.setAttribute('position', new T.BufferAttribute(merge('positions'), 3));
  g.setAttribute('normal', new T.BufferAttribute(merge('normals'), 3));
  g.setAttribute('aAlbedo', new T.BufferAttribute(merge('albedo'), 3));
  g.setAttribute('aShade', new T.BufferAttribute(shade, 1));
  const index = new (shade.length > 65535 ? Uint32Array : Uint16Array)(parts.reduce((n, part) => n + part.index.length, 0));
  let first = 0, to = 0;
  for (const part of parts) { for (let k = 0; k < part.index.length; k++) index[to++] = first + part.index[k]; first += part.shade.length; }
  g.setIndex(new T.BufferAttribute(index, 1));
  return g;
}

export const buildLandGeometry = (masses) => runSteps(landGeometrySteps(masses));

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
attribute float aShade;
varying float vShade;
varying float vKind;      // surface kind packed in aShade (alcatraz.js): 0 ground, 1 built, 2 foliage, 3 lamp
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
  vKind = floor(aShade * .5);
  vShade = aShade - 2.0 * vKind;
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
uniform sampler2D uLandScrub;  // scanned grass and rock from above (CC0), sampled at 170 m and 620 m
uniform sampler2D uLandRock;   // scanned cracked sandstone (CC0), projected on steep faces
uniform float uLandScan;       // 1 once both scans have loaded
uniform vec4 uRoadCut;         // Conzelman Road: east x, west x, elevation at each end (m)
uniform vec3 uSunLight;
uniform vec3 uHemiSky;
uniform vec3 uHemiGround;
uniform vec4 uLandAir;    // visibility m, haze height m, low haze boost, share of scene fog
uniform float uLandClock; // seconds, for the Alcatraz light's flash
uniform vec2 uIsle;       // Alcatraz centre (x, z)
uniform vec4 uLandHole;   // x0, z0, x1, z1: a box another, finer ground draws (hawk-hill/); empty while x1 < x0
varying vec3 vAlbedo;
varying float vShade;
varying float vKind;
varying vec3 vNormalW;
varying vec3 vRel;
varying float vHeight;
varying vec2 vLandXZ;
${SKY_FUNCS}
void main() {
  #include <logdepthbuf_fragment>
  if (vLandXZ.x > uLandHole.x && vLandXZ.x < uLandHole.z && vLandXZ.y > uLandHole.y && vLandXZ.y < uLandHole.w) discard;
  float dist = length(vRel);
  vec3 dir = vRel / max(dist, 1e-3);
  vec3 n = normalize(vNormalW);
  float ndl = max(dot(n, uSunDir), 0.0);
  vec3 hemi = mix(uHemiGround, uHemiSky, 0.5 + 0.5 * n.y);
  vec3 albedo = vAlbedo;
  float steep = 1.0 - n.y;
  float marin = 0.0;
  vec2 uv=(vLandXZ-uMarinExtent.xy)/uMarinExtent.zw;
  if(all(greaterThan(uv,vec2(0.))) && all(lessThan(uv,vec2(1.))) && vHeight>1.) {
    vec3 measured=texture2D(uMarinCover,uv).rgb;
    float border=min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y));
    albedo=mix(albedo,measured*.94+vec3(.010,.010,.007),.92*smoothstep(0.,.009,border));
    // Bare rock where the headlands are steep: red-brown chert faces, and the sea cliffs that
    // drop to the strait. The survey smooths a cliff to a 25 to 45 degree slope, so start early.
    vec4 grain = texture2D(tCloud, vLandXZ / 1400.0);
    float crag = smoothstep(.09, .27, steep + (grain.g - .5) * .08);
    float seaCliff = crag * (1.0 - smoothstep(25.0, 170.0, vHeight));
    vec3 rockTone = mix(vec3(.33, .225, .135), vec3(.15, .105, .07), smoothstep(.3, .7, grain.r));
    // Summer cover the survey colour flattens: gold grass on the ridges and sunny faces, dark
    // coyote brush in the ravines and on the faces that look north.
    float fold = clamp((vShade - .6) / .52, 0.0, 1.0);
    float brush = texture2D(tCloud, vLandXZ / 430.0).r;
    float dry = smoothstep(.46, .86, fold * .7 + n.z * .8 + (grain.b - .5) * .5 + (brush - .5) * .7 + .1);
    float lum = dot(albedo, vec3(.3, .6, .1));
    albedo = mix(vec3(lum), albedo, 1.5);
    albedo = mix(albedo, mix(vec3(.034, .056, .024), vec3(.255, .195, .085), dry) * (.62 + lum * 2.0), .7);
    albedo *= mix(.6, 1.06, fold);
    albedo = mix(albedo, rockTone, clamp(crag * .42 + seaCliff * .68, 0.0, .88));
    // Wet dark rock at the tide line, under the cliffs.
    albedo = mix(albedo, vec3(.050, .044, .038), (1.0 - smoothstep(2.0, 11.0, vHeight)) * .75);
    marin = smoothstep(0., .009, border);
    // The road cut across the south face: a pale bench that climbs west from the bridge.
    float along = (uRoadCut.x - vLandXZ.x) / (uRoadCut.x - uRoadCut.y);
    float bench = mix(uRoadCut.z, uRoadCut.w, clamp(along, 0.0, 1.0));
    float inRun = smoothstep(-.03, .02, along) * (1.0 - smoothstep(.97, 1.04, along));
    float cut = (1.0 - smoothstep(5.0, 10.0, abs(vHeight - bench))) * inRun * smoothstep(-.08, .06, n.z);
    // The dug face above the road is pale; the fill that spilled below it is a shade darker.
    albedo = mix(albedo, vec3(.50, .43, .32), cut * .9);
    albedo *= 1.0 - .28 * (1.0 - smoothstep(9.0, 20.0, bench - vHeight)) * step(9.0, bench - vHeight) * inRun;
  }
  // Scanned detail, two scales so it reads at 2 km and does not tile at 10 km. The vertex and
  // survey colours stay in charge: each scan is divided by its own mean.
  float farMix = smoothstep(2500.0, 9000.0, dist);
  vec3 scrub = mix(texture2D(uLandScrub, vLandXZ / 173.0).rgb, texture2D(uLandScrub, vLandXZ.yx / 617.0 + .31).rgb, .35 + .4 * farMix)
    / vec3(.172, .124, .028);
  scrub = mix(vec3(dot(scrub, vec3(.3, .6, .1))), scrub, .4);   // keep the scan's light and dark, most of the hue stays ours
  float faceX = n.x * n.x / max(n.x * n.x + n.z * n.z, 1e-4);
  vec2 rise = vec2(0.0, vHeight * 1.5);
  vec3 rock = mix(texture2D(uLandRock, (vec2(vLandXZ.x, 0.0) + rise) / 71.0).rgb, texture2D(uLandRock, (vec2(vLandXZ.y, 0.0) + rise) / 71.0).rgb, faceX)
    / vec3(.644, .362, .179);
  rock = 1.0 + (rock - 1.0) * 2.4;
  // Built walls keep their painted concrete (a trace of grain only); foliage takes the scrub
  // scan on every face, never the cliff rock; lamps take no scan.
  float built = step(.5, vKind) * (1.0 - step(1.5, vKind));
  float leafy = step(1.5, vKind) * (1.0 - step(2.5, vKind));
  float lamp = step(2.5, vKind);
  vec3 scan = clamp(mix(scrub, rock, smoothstep(.15, .36, steep) * (1.0 - leafy)), .35, 2.1);
  albedo *= mix(vec3(1.0), scan, .72 * uLandScan * (1.0 - built * .8) * (1.0 - lamp));
  // The 51 m survey rounds every ridge. Light the headlands as if their slopes were twice as
  // steep, so sunlit faces and shaded faces part along the ridge lines.
  vec3 nRelief = normalize(vec3(n.x * 2.1, n.y, n.z * 2.1));
  ndl = mix(ndl, max(dot(nRelief, uSunDir), 0.0) * 1.12, marin);
  float fold2 = mix(vShade, clamp(1.0 + (vShade - 1.0) * 1.9, .3, 1.25), marin);
  hemi = mix(hemi, mix(uHemiGround, uHemiSky, 0.5 + 0.5 * nRelief.y), marin);
  vec3 col = albedo * (uSunLight * ndl * mix(1.0, fold2, .55) + hemi * fold2) * RECIPROCAL_PI;
  // Aerial perspective: the air between us and the hill glows with the horizon sky behind it.
  // Near air scatters cool (the anti-sun horizon tone); only deep air takes the sunset colour.
  vec3 air = mix(uHorizon, fcAir(dir), smoothstep(1500.0, 30000.0, dist));
  float low = exp(-max(vHeight, 0.0) / uLandAir.y);
  // The low sea haze builds with distance: Alcatraz and the near cliffs stay crisp, the far shore pales.
  // The first kilometre and a half of air is clear and the air beyond is thicker, so each
  // ridge stands a clear step paler than the one in front of it.
  float ap = clamp((1.0 - exp(-max(dist - 1400.0, 0.0) / (uLandAir.x * .5))) * (1.0 + uLandAir.z * low * smoothstep(1200.0, 9000.0, dist)), 0.0, 1.0);
  // Lamps (the Alcatraz light) glow once the sun is down.
  float dark = 1.0 - smoothstep(.12, .9, uSunLight.g);
  // The lighthouse lantern (the only lamp above 60 m) shows one white flash every 5 seconds
  // (Fl W 5s) over a dim glow; the dock and cellhouse lamps burn steady and warm.
  float flash = exp(-pow(mod(uLandClock, 5.0) - .35, 2.0) * 14.0);
  float lantern = lamp * step(60.0, vHeight);
  col += lamp * dark * albedo * mix(9.0, 5.0 + 70.0 * flash, lantern);
  // Security floods and the city's glow keep the island's walls from going black at night.
  col += built * dark * albedo * vec3(.16, .13, .095);
  // The city's glow and the island's own lights pick out the rock: it reads as a shape, not a hole.
  col += (1.0 - built) * (1.0 - lamp) * dark * albedo * vec3(.035, .032, .03) * (1.0 - smoothstep(260.0, 420.0, length(vLandXZ - uIsle)));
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

export function* landformsSteps(shared, surveyedIsland = false) {
  const sw=local(37.803,-122.63), ne=local(37.958,-122.448);
  const cover=new T.TextureLoader().load(marinCoverUrl);
  cover.colorSpace=T.SRGBColorSpace;
  cover.anisotropy=4;
  const scan = { value: 0 };
  let pending = 2;
  const scanned = (url) => {
    if (typeof document === 'undefined') return null;  // node tests: vertex colours only
    const t = new T.TextureLoader().load(url, () => { if (--pending === 0) scan.value = 1; });
    t.colorSpace = T.SRGBColorSpace;
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  const road = [local(37.8290, -122.4830).x, local(37.8255, -122.4996).x];
  const uniforms = {
    ...shared,
    uLandScrub: { value: scanned(landScrubUrl) }, uLandRock: { value: scanned(landRockUrl) }, uLandScan: scan,
    uRoadCut: { value: new T.Vector4(road[0], road[1], 138, 266) },
    uMarinCover:{value:cover},
    uMarinExtent:{value:new T.Vector4(sw.x, sw.z, ne.x-sw.x, ne.z-sw.z)},
    ...fogUniforms(),
    uLandFit: { value: new T.Vector4(8500, 13300, EARTH_EFFECTIVE_RADIUS, 0) },
    uLandAir: { value: new T.Vector4(16000, 140, 1, 0.2) },
    uLandClock: { value: 0 },
    uIsle: { value: new T.Vector2(ALCATRAZ_CENTRE[0], ALCATRAZ_CENTRE[1]) },
    uLandHole: { value: new T.Vector4(0, 0, -1, -1) },
  };
  LAND_AIR.uniforms = uniforms;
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
  const mesh = new T.Mesh(yield* landGeometrySteps(masses), material);
  mesh.name = 'atmosphere-landforms';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000;
  mesh.matrixAutoUpdate = false;
  mesh.onBeforeRender = () => { uniforms.uLandClock.value = performance.now() / 1000; };
  attachAlcatrazClose(mesh, uniforms);
  return { mesh, uniforms };
}
