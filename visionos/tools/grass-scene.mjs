// The game's grass blades near the cab for the scene (export-scene.mjs): the tufts capture-turf-tufts.mjs
// took from the game's page, each given its leaf colour, and the blades' finish and colours.
//
// The game colours every blade in its fragment shader from the photographed ground under its tuft
// (blades.js FRAGMENT_COLOR on coastal-shader.mjs turfColor; core/grass-blades.mjs has the same sums):
// a leaf colour a tuft, darker at a blade's root and lighter at its tip, by a variation of its own. The
// app's material reads one picture instead: its columns are the tufts' leaf colours (LEAVES of them, the
// game's leaf colours gathered by k-means in sRGB, each tuft given its nearest) by VARIATIONS steps of a
// blade's variation, its rows ROWS steps up the blade (its texels the game's colour there, in the
// drive's wetness); a blade reads its column, and its height up the picture's rows, filtered between
// rows. The finish is the game's: rough .88, no metal, its specular light off ("Grass is a diffuse
// surface"), drawn on the side the eye sees (the app winds each blade toward the eye; the game draws both).
//
//   grass.fcm          the material and its colour picture (no nodes: the app makes the blades)
//   grass-tufts.bin    the tufts, TUFT_BYTES each as the capture keeps them, the spare byte the tuft's leaf
import { deflateSync, crc32 } from 'node:zlib';
import { readTurf, TUFT_BYTES, TUFT_STRIDE, TUFT_UNITS } from './capture-turf-tufts.mjs';
import { writeFCMesh } from './fcmesh.mjs';
import { leafColour, bladeColour, clumpBlades } from '../core/grass-blades.mjs';

/** The picture's columns: leaf colours by variation steps; its rows: steps up the blade. */
export const LEAVES = 256;
export const VARIATIONS = 16;
export const ROWS = 16;
export const GRASS_FILE = 'grass.fcm';
export const GRASS_TUFTS_FILE = 'grass-tufts.bin';
/** The game's blade finish (blades.js createBladeField: MeshStandardMaterial roughness .88, metalness 0; FRAGMENT_LIGHT's specular off). */
export const GRASS_FINISH = Object.freeze({ roughness: 0.88, metallic: 0, specular: 0 });

const encode = (c) => Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)));
const srgb = (c) => { const v = Math.min(1, Math.max(0, c)); return v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055; };

function png(width, height, rgb) {
  const row = width * 3, raw = Buffer.alloc((row + 1) * height);
  for (let y = 0; y < height; y++) { raw[y * (row + 1)] = 0; Buffer.from(rgb.buffer, rgb.byteOffset + y * row, row).copy(raw, y * (row + 1) + 1); }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]), crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/**
 * The tufts' leaf colours gathered into `k` (k-means in sRGB, every tuft weighted alike, from a fixed
 * start): the palette (linear), each tuft's place in it, and how far a tuft's leaf is from its own
 * (8-bit sRGB steps, largest and mean).
 */
export function leafPalette(leaves, k = LEAVES) {
  // (one point per distinct leaf colour, with how many tufts have it)
  const index = new Map(), points = [], weight = [], of = new Uint32Array(leaves.length);
  leaves.forEach((c, i) => {
    const key = c.join(',');
    let j = index.get(key);
    if (j === undefined) { j = points.length; index.set(key, j); points.push(c.map(srgb)); weight.push(0); }
    weight[j]++;
    of[i] = j;
  });
  const n = points.length, d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  // (k-means++ from a fixed seed)
  let seed = 0x9e3779b9;
  const random = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const centres = [points[weight.indexOf(Math.max(...weight))]];
  const near = points.map((p) => d2(p, centres[0]));
  while (centres.length < Math.min(k, n)) {
    let total = 0;
    for (let j = 0; j < n; j++) total += near[j] * weight[j];
    let pick = random() * total, j = 0;
    for (; j < n - 1; j++) { pick -= near[j] * weight[j]; if (pick <= 0) break; }
    centres.push(points[j]);
    for (let q = 0; q < n; q++) near[q] = Math.min(near[q], d2(points[q], points[j]));
  }
  const nearest = new Uint16Array(n);
  for (let round = 0; round < 24; round++) {
    let moved = 0;
    for (let j = 0; j < n; j++) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < centres.length; c++) { const d = d2(points[j], centres[c]); if (d < bd) { bd = d; best = c; } }
      if (nearest[j] !== best) moved++;
      nearest[j] = best;
    }
    const sum = centres.map(() => [0, 0, 0, 0]);
    for (let j = 0; j < n; j++) { const s = sum[nearest[j]]; for (let a = 0; a < 3; a++) s[a] += points[j][a] * weight[j]; s[3] += weight[j]; }
    sum.forEach((s, c) => { if (s[3] > 0) centres[c] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
    if (round > 0 && moved === 0) break;
  }
  let worst = 0, mean = 0;
  for (let j = 0; j < n; j++) { const e = Math.sqrt(d2(points[j], centres[nearest[j]])) * 255; worst = Math.max(worst, e); mean += e * weight[j]; }
  const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return {
    palette: centres.map((c) => c.map(linear)),
    leafOf: Uint8Array.from(of, (j) => nearest[j]),
    error: { worst: +worst.toFixed(2), mean: +(mean / leaves.length).toFixed(3) },
  };
}

/** The colour picture: LEAVES x VARIATIONS columns, ROWS rows (root at the top), sRGB bytes. */
export function grassPicture(palette, wet) {
  const width = palette.length * VARIATIONS, rgb = new Uint8Array(width * ROWS * 3);
  palette.forEach((leaf, k) => {
    for (let v = 0; v < VARIATIONS; v++)
      for (let r = 0; r < ROWS; r++) {
        const c = bladeColour(leaf, r / (ROWS - 1), (v + 0.5) / VARIATIONS, wet), o = (r * width + k * VARIATIONS + v) * 3;
        for (let a = 0; a < 3; a++) rgb[o + a] = encode(c[a]);
      }
  });
  return { width, height: ROWS, png: png(width, ROWS, rgb) };
}

/** The scene's grass: its files and its entry in scene.json; null when the turf was never captured. */
export function exportGrass() {
  const turf = readTurf();
  if (!turf) return null;
  const { record, raw, rasters } = turf;
  // (each tuft's leaf colour, as the game's fragment shader makes it from its photographed colour)
  const leaves = [];
  for (const r of rasters) for (const c of r.chunks) for (let i = 0; i < c.tufts.length; i += TUFT_STRIDE) leaves.push(leafColour([c.tufts[i + 8], c.tufts[i + 9], c.tufts[i + 10]]));
  const { palette, leafOf, error } = leafPalette(leaves);
  const picture = grassPicture(palette, record.wet);
  // (the capture's tufts as they are, the spare byte of each its leaf; the rasters' chunks by where they start)
  const bin = Buffer.alloc(leaves.length * TUFT_BYTES);
  let o = 12 + 0, t = 0;
  const views = [];
  for (const r of rasters) {
    o += 4 + Buffer.byteLength(r.id, 'utf8') + 32 + 4;
    const chunks = [];
    for (const c of r.chunks) {
      const n = c.tufts.length / TUFT_STRIDE;
      o += 16;
      raw.copy(bin, t * TUFT_BYTES, o, o + n * TUFT_BYTES);
      for (let i = 0; i < n; i++) bin[(t + i) * TUFT_BYTES + 27] = leafOf[t + i];
      chunks.push([c.cx, c.cz, t, n]);
      o += n * TUFT_BYTES;
      t += n;
    }
    views.push({ id: r.id, bounds: r.bounds, chunks });
  }
  if (o !== raw.length || t !== leaves.length) throw new Error('grass: the capture\'s tufts file is not laid out as it was read');
  const materials = [{
    name: 'grass-blades', base: [1, 1, 1, 1], baseTex: 0, roughness: GRASS_FINISH.roughness, metallic: GRASS_FINISH.metallic,
    specular: GRASS_FINISH.specular, wrap: 'clamp', filter: 'linear',
  }];
  const fcm = writeFCMesh({ materials, images: [{ name: 'grass-colours', bytes: picture.png, mime: 'image/png' }], nodes: [], meta: { kind: 'grass' } });
  const blades = clumpBlades(record.geometry);
  return {
    files: [[GRASS_FILE, fcm], [GRASS_TUFTS_FILE, bin]],
    view: {
      file: GRASS_FILE, source: 'waterfront/landscape/blades.js createBladeField on turf.mjs chunkTufts (visionos/tools/capture-turf-tufts.mjs)',
      tufts: { file: GRASS_TUFTS_FILE, count: leaves.length, bytes: TUFT_BYTES, units: TUFT_UNITS },
      rasters: views,
      spec: record.spec, lookLevel: record.lookLevel, rebuildM: record.rebuildM, keepM: record.keepM, chunkM: record.chunkM, wet: record.wet,
      blades: blades.map((b) => ({ corners: b.corners, blade: b.blade, lean: b.lean, triangles: b.triangles })),
      picture: { leaves: palette.length, variations: VARIATIONS, rows: ROWS, width: picture.width, height: picture.height, leafError: error },
    },
  };
}
