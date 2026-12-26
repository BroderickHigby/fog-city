// Procedural noise made on the CPU at start-up: no image files, no network, deterministic seeds.
//   cloudNoiseTexture(): 256 px tileable RGBA, four noise scales in one fetch (clouds, fog wisps).
//   waterSlopeTexture(): 256 px tileable wave slopes, two independent fields (RG and BA).
//   noise2(x, z): non-periodic gradient noise for the distant landforms' ridges and gullies.
import * as T from 'three';

function hash(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

// Gradient noise on an integer lattice that repeats every `period` cells. Range about -0.7..0.7.
function makePeriodic(period, seed) {
  const gx = new Float32Array(period * period), gy = new Float32Array(period * period);
  for (let j = 0; j < period; j++) for (let i = 0; i < period; i++) {
    const a = hash(i, j, seed) * Math.PI * 2;
    gx[j * period + i] = Math.cos(a); gy[j * period + i] = Math.sin(a);
  }
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const x0 = ((xi % period) + period) % period, y0 = ((yi % period) + period) % period;
    const x1 = (x0 + 1) % period, y1 = (y0 + 1) % period;
    const d = (ix, iy, dx, dy) => gx[iy * period + ix] * dx + gy[iy * period + ix] * dy;
    const u = fade(xf), v = fade(yf);
    const a = d(x0, y0, xf, yf), b = d(x1, y0, xf - 1, yf), c = d(x0, y1, xf, yf - 1), e = d(x1, y1, xf - 1, yf - 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + e) * u * v;
  };
}

// Tileable fBm over the unit square: octave k has 2^k * base cells and repeats exactly.
function periodicFbm(base, octaves, seed, { billow = false, gain = 0.5 } = {}) {
  const layers = [];
  for (let o = 0; o < octaves; o++) layers.push(makePeriodic(base << o, seed + o * 101));
  return (u, v) => {
    let sum = 0, amp = 1, norm = 0;
    for (let o = 0; o < octaves; o++) {
      const f = base << o;
      let n = layers[o](u * f, v * f);
      if (billow) n = Math.abs(n) * 2 - 0.5;
      sum += n * amp; norm += amp; amp *= gain;
    }
    return sum / norm;
  };
}

// Stretch each channel to the full 0..255 range so coverage thresholds mean the same thing.
function normalise(values) {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = hi - lo || 1;
  return values.map((v) => (v - lo) / span);
}

function texture(data, size, anisotropy) {
  const tex = new T.DataTexture(data, size, size, T.RGBAFormat, T.UnsignedByteType);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  tex.colorSpace = T.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** R: banks (4 cells), G: lumps (8), B: billows (16), A: wisps (32). All tile on [0,1). */
export function cloudNoiseTexture(anisotropy = 4, size = 256) {
  const fields = [
    periodicFbm(4, 5, 11),
    periodicFbm(8, 4, 23),
    periodicFbm(16, 3, 37, { billow: true }),
    periodicFbm(32, 3, 53),
  ];
  const channels = fields.map((f) => {
    const out = new Array(size * size);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) out[j * size + i] = f(i / size, j / size);
    return normalise(out);
  });
  const data = new Uint8Array(size * size * 4);
  for (let p = 0; p < size * size; p++) for (let c = 0; c < 4; c++) data[p * 4 + c] = Math.round(channels[c][p] * 255);
  return texture(data, size, anisotropy);
}

/** Wave slopes (d height / du, d height / dv), encoded 0..255 around 128. RG and BA differ. */
export function waterSlopeTexture(anisotropy = 4, size = 256) {
  const fields = [periodicFbm(4, 5, 71, { gain: 0.46 }), periodicFbm(6, 4, 89, { gain: 0.55 })];
  const data = new Uint8Array(size * size * 4);
  fields.forEach((f, layer) => {
    const h = new Float32Array(size * size);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) h[j * size + i] = f(i / size, j / size);
    let max = 1e-6;
    const sx = new Float32Array(size * size), sy = new Float32Array(size * size);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
      sx[j * size + i] = at(i + 1, j) - at(i - 1, j);
      sy[j * size + i] = at(i, j + 1) - at(i, j - 1);
      max = Math.max(max, Math.abs(sx[j * size + i]), Math.abs(sy[j * size + i]));
    }
    for (let p = 0; p < size * size; p++) {
      data[p * 4 + layer * 2] = Math.round(128 + 127 * sx[p] / max);
      data[p * 4 + layer * 2 + 1] = Math.round(128 + 127 * sy[p] / max);
    }
  });
  return texture(data, size, anisotropy);
}

// The directions at the lattice's corners, kept: the points of a heightfield ask for the same few corners again and again.
const KEPT = 4096, keptAt = new Int32Array(KEPT * 3).fill(0x7fffffff), keptX = new Float64Array(KEPT), keptZ = new Float64Array(KEPT);
function corner(ix, iz, seed) {
  const slot = (Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663) ^ Math.imul(seed, 83492791)) & (KEPT - 1), at = slot * 3;
  if (keptAt[at] !== ix || keptAt[at + 1] !== iz || keptAt[at + 2] !== seed) {
    const a = hash(ix, iz, seed) * Math.PI * 2;
    keptAt[at] = ix; keptAt[at + 1] = iz; keptAt[at + 2] = seed;
    keptX[slot] = Math.cos(a); keptZ[slot] = Math.sin(a);
  }
  return slot;
}

/** Non-periodic gradient noise, about -0.7..0.7, for the landform heightfields. */
export function noise2(x, z, seed = 7) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const d = (ix, iz, dx, dz) => { const k = corner(ix, iz, seed); return keptX[k] * dx + keptZ[k] * dz; };
  const u = fade(xf), v = fade(zf);
  const a = d(xi, zi, xf, zf), b = d(xi + 1, zi, xf - 1, zf), c = d(xi, zi + 1, xf, zf - 1), e = d(xi + 1, zi + 1, xf - 1, zf - 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + e) * u * v;
}

/** fBm of noise2, about -1..1. */
export function fbm2(x, z, octaves = 4, seed = 7) {
  let sum = 0, amp = 1, norm = 0, f = 1;
  for (let o = 0; o < octaves; o++) { sum += noise2(x * f, z * f, seed + o * 31) * amp; norm += amp; amp *= 0.5; f *= 2.03; }
  return (sum / norm) * 1.6;
}
