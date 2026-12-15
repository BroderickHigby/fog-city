// Procedural surface textures for Fort Point, built in memory (no files, no network, no
// Math.random: a seeded generator keeps every page identical).
//
// Brick: Flemish bond (HSR "Exterior Elevations": every course alternates headers and
// stretchers, each header centred over the stretcher below). One tile covers 2.54 m x 2.336 m:
// a 0.3175 m stretcher-and-header period and 0.073 m courses.
import * as THREE from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';

/** World size (metres) one texture tile covers; materials set repeat = 1 / size. */
export const TILE_M = Object.freeze({
  brick: [2.54, 2.336],
  granite: [1.6, 1.6],
  ashlar: [2.44, 1.83],
  concrete: [3.2, 3.2],
  rail: [0.6, 0.6],
});

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Tileable value noise in [0, 1] on a period-p lattice. */
function valueNoise(x, y, p, seed) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const h = (i, j) => hash2(((i % p) + p) % p, ((j % p) + p) % p, seed);
  const a = h(x0, y0), b = h(x0 + 1, y0), c = h(x0, y0 + 1), d = h(x0 + 1, y0 + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function dataTexture(data, size, { srgb = true, repeat = [1, 1], anisotropy = roleAnisotropy('facade',8) } = {}) {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.repeat.set(1 / repeat[0], 1 / repeat[1]);
  tex.needsUpdate = true;
  return tex;
}

/** Height field to a tangent-space normal map (RGBA bytes). */
function normalsFrom(height, size, strength) {
  const out = new Uint8Array(size * size * 4);
  const at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
      // Texture rows run upward in UV space (DataTexture row 0 is v = 0).
      out[i] = Math.round((-dx / l * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round((-dy / l * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round((1 / l * 0.5 + 0.5) * 255);
      out[i + 3] = 255;
    }
  }
  return out;
}

const BRICK_COLOURS = [
  [148, 78, 56], [136, 70, 51], [158, 88, 64], [124, 64, 48], [166, 98, 72], [142, 82, 60], [116, 60, 46],
];

/** { map, normalMap } for Flemish-bond red brick with light lime mortar. */
export function brickTextures() {
  const size = 256, course = 8, period = 32, stretcher = 21, header = 9;
  const color = new Uint8Array(size * size * 4), height = new Float32Array(size * size), random = rng(1853);
  // One colour per brick, keyed by course and brick index.
  const tone = new Map();
  const brickTone = (row, id) => {
    const key = row * 64 + id;
    if (!tone.has(key)) {
      const base = BRICK_COLOURS[Math.floor(random() * BRICK_COLOURS.length)];
      const k = 0.88 + random() * 0.22, burnt = random() < 0.08 ? 0.72 : 1;
      tone.set(key, base.map((c) => c * k * burnt));
    }
    return tone.get(key);
  };
  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / course), inCourseY = y % course, shift = row % 2 ? 16 : 0;
    for (let x = 0; x < size; x++) {
      const px = (x + period * 8 - shift) % period, unit = Math.floor((x + period * 8 - shift) / period) % 8;
      // Stretcher [0, 21), joint, header [22, 31), joint.
      const isJoint = inCourseY === course - 1 || px === stretcher || px === period - 1;
      const i = (y * size + x) * 4, n = (hash2(x, y, 7) - 0.5) * 18;
      if (isJoint) {
        const m = 172 + n * 0.6;
        color[i] = m; color[i + 1] = m - 6; color[i + 2] = m - 16;
        height[y * size + x] = 0;
      } else {
        const id = unit * 2 + (px < stretcher ? 0 : 1);
        const [r, g, b] = brickTone(row, id), face = px >= stretcher + 1 && px < stretcher + 1 + header ? 0.94 : 1;
        color[i] = Math.max(0, Math.min(255, r * face + n));
        color[i + 1] = Math.max(0, Math.min(255, g * face + n * 0.8));
        color[i + 2] = Math.max(0, Math.min(255, b * face + n * 0.7));
        const edge = inCourseY === 0 || inCourseY === course - 2 || px === 0 || px === stretcher - 1 || px === stretcher + 1 || px === period - 2;
        height[y * size + x] = edge ? 0.6 : 1 + (hash2(x, y, 11) - 0.5) * 0.12;
      }
      color[i + 3] = 255;
    }
  }
  return {
    map: dataTexture(color, size, { repeat: TILE_M.brick }),
    normalMap: dataTexture(normalsFrom(height, size, 1.1), size, { srgb: false, repeat: TILE_M.brick }),
  };
}

/** Light warm granite (Folsom and Chinese granite trim): speckled, no joints. */
export function graniteTexture() {
  const size = 128, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const broad = valueNoise(x / 16, y / 16, 8, 3) * 0.6 + valueNoise(x / 4, y / 4, 32, 5) * 0.4;
      const speck = hash2(x, y, 9), dark = speck > 0.93 ? -34 : speck < 0.05 ? 18 : 0;
      const v = 172 + (broad - 0.5) * 26 + dark, i = (y * size + x) * 4;
      data[i] = v + 6; data[i + 1] = v + 1; data[i + 2] = v - 10; data[i + 3] = 255;
    }
  }
  return dataTexture(data, size, { repeat: TILE_M.granite });
}

/** Granite ashlar, 18 in. courses in running bond (courtyard first tier, stair tower bases). */
export function ashlarTexture() {
  const size = 128, data = new Uint8Array(size * size * 4), courses = 4, perCourse = size / courses;
  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / perCourse), shift = row % 2 ? size / 4 : 0;
    for (let x = 0; x < size; x++) {
      const sx = (x + shift) % (size / 2);
      const joint = y % perCourse === perCourse - 1 || sx === 0;
      const stone = hash2(Math.floor((x + shift) / (size / 2)), row, 21);
      const broad = valueNoise(x / 8, y / 8, 16, 4);
      const v = joint ? 118 : 160 + (stone - 0.5) * 22 + (broad - 0.5) * 18 + (hash2(x, y, 2) - 0.5) * 10;
      const i = (y * size + x) * 4;
      data[i] = v + 6; data[i + 1] = v + 1; data[i + 2] = v - 9; data[i + 3] = 255;
    }
  }
  return dataTexture(data, size, { repeat: TILE_M.ashlar });
}

/** Weathered concrete (barbette deck, parade floor, ramps). */
export function concreteTexture() {
  const size = 128, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = 170 + (valueNoise(x / 16, y / 16, 8, 8) - 0.5) * 24 + (hash2(x, y, 4) - 0.5) * 12;
      const i = (y * size + x) * 4;
      data[i] = v + 2; data[i + 1] = v; data[i + 2] = v - 5; data[i + 3] = 255;
    }
  }
  return dataTexture(data, size, { repeat: TILE_M.concrete });
}

/** Honeycomb cast-iron railing infill (alpha mask; the vertex colour paints it). */
export function railTexture() {
  const size = 64, data = new Uint8Array(size * size * 4);
  // Flat-topped hexagon lattice: cells 16 px wide; bars about 2 px.
  const w = 16, h = w * Math.sqrt(3) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Distance to the nearest hexagon edge via the three axial directions.
      let best = Infinity;
      for (let r = -1; r <= 2; r++) {
        for (let q = -1; q <= 5; q++) {
          const cx = q * w * 0.75 + w / 2, cy = r * h * 2 + (q % 2 ? h : 0) + h / 2;
          const dx = Math.abs(x - cx), dy = Math.abs(y - cy);
          const edge = Math.max(dy, dx * Math.sqrt(3) / 2 + dy / 2);
          best = Math.min(best, Math.abs(edge - h / 2 * 0.98) );
        }
      }
      const top = y < 3 || y > size - 4, i = (y * size + x) * 4;
      const on = top || best < 1.15;
      // alphaMap reads the green channel.
      data[i] = data[i + 1] = data[i + 2] = on ? 255 : 0;
      data[i + 3] = 255;
    }
  }
  const tex = dataTexture(data, size, { srgb: false, repeat: TILE_M.rail, anisotropy: roleAnisotropy('prop',4) });
  tex.repeat.set(1 / TILE_M.rail[0], 1 / TILE_M.rail[1]);
  return tex;
}
