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

// Gradient directions on an integer lattice that repeats every `period` cells.
function lattice(period, seed) {
  const gx = new Float32Array(period * period), gy = new Float32Array(period * period);
  for (let j = 0; j < period; j++) for (let i = 0; i < period; i++) {
    const a = hash(i, j, seed) * Math.PI * 2;
    gx[j * period + i] = Math.cos(a); gy[j * period + i] = Math.sin(a);
  }
  return { gx, gy };
}

// Tileable fBm over the unit square, one value for each pixel of a size x size picture: octave k has 2^k * base
// cells and repeats exactly. What a column or a row has in common is worked out once for it.
function periodicFbm(size, base, octaves, seed, { billow = false, gain = 0.5 } = {}) {
  const sum = new Float64Array(size * size);
  const cell = new Int32Array(size), next = new Int32Array(size), part = new Float64Array(size), eased = new Float64Array(size);
  let amp = 1, norm = 0;
  for (let o = 0; o < octaves; o++) {
    const period = base << o, { gx, gy } = lattice(period, seed + o * 101);
    for (let i = 0; i < size; i++) {
      const x = i / size * period, xi = Math.floor(x);
      cell[i] = xi % period; next[i] = (cell[i] + 1) % period; part[i] = x - xi; eased[i] = fade(x - xi);
    }
    for (let j = 0; j < size; j++) {
      const row = cell[j] * period, below = next[j] * period, yf = part[j], v = eased[j];
      for (let i = 0; i < size; i++) {
        const xf = part[i], u = eased[i], x0 = cell[i], x1 = next[i];
        const a = gx[row + x0] * xf + gy[row + x0] * yf, b = gx[row + x1] * (xf - 1) + gy[row + x1] * yf;
        const c = gx[below + x0] * xf + gy[below + x0] * (yf - 1), e = gx[below + x1] * (xf - 1) + gy[below + x1] * (yf - 1);
        let n = a + (b - a) * u + (c - a) * v + (a - b - c + e) * u * v;
        if (billow) n = Math.abs(n) * 2 - 0.5;
        sum[j * size + i] += n * amp;
      }
    }
    norm += amp; amp *= gain;
  }
  for (let p = 0; p < sum.length; p++) sum[p] /= norm;
  return sum;
}

// Write one channel, stretched to the full 0..255 range so coverage thresholds mean the same thing.
function writeChannel(data, channel, values) {
  let lo = Infinity, hi = -Infinity;
  for (let p = 0; p < values.length; p++) { const v = values[p]; if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = hi - lo || 1;
  for (let p = 0; p < values.length; p++) data[p * 4 + channel] = Math.round((values[p] - lo) / span * 255);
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
  const data = new Uint8Array(size * size * 4);
  [
    periodicFbm(size, 4, 5, 11),
    periodicFbm(size, 8, 4, 23),
    periodicFbm(size, 16, 3, 37, { billow: true }),
    periodicFbm(size, 32, 3, 53),
  ].forEach((values, channel) => writeChannel(data, channel, values));
  return texture(data, size, anisotropy);
}

/** Wave slopes (d height / du, d height / dv), encoded 0..255 around 128. RG and BA differ. */
export function waterSlopeTexture(anisotropy = 4, size = 256) {
  const fields = [periodicFbm(size, 4, 5, 71, { gain: 0.46 }), periodicFbm(size, 6, 4, 89, { gain: 0.55 })];
  const data = new Uint8Array(size * size * 4);
  fields.forEach((field, layer) => {
    const h = Float32Array.from(field);
    let max = 1e-6;
    const sx = new Float32Array(size * size), sy = new Float32Array(size * size);
    for (let j = 0; j < size; j++) {
      const row = j * size, above = ((j + 1) % size) * size, below = ((j + size - 1) % size) * size;
      for (let i = 0; i < size; i++) {
        const p = row + i;
        sx[p] = h[row + (i + 1) % size] - h[row + (i + size - 1) % size];
        sy[p] = h[above + i] - h[below + i];
        max = Math.max(max, Math.abs(sx[p]), Math.abs(sy[p]));
      }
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

// The same for a whole cell, with its four corners side by side: the points of one cell come one after the other.
const cellAt = new Int32Array(KEPT * 3).fill(0x7fffffff), cellTo = new Float64Array(KEPT * 8);
function corners(ix, iz, seed) {
  const slot = (Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663) ^ Math.imul(seed, 83492791)) & (KEPT - 1), at = slot * 3, to = slot * 8;
  if (cellAt[at] !== ix || cellAt[at + 1] !== iz || cellAt[at + 2] !== seed) {
    cellAt[at] = ix; cellAt[at + 1] = iz; cellAt[at + 2] = seed;
    for (let k = 0; k < 4; k++) { const c = corner(ix + (k & 1), iz + (k >> 1), seed); cellTo[to + k * 2] = keptX[c]; cellTo[to + k * 2 + 1] = keptZ[c]; }
  }
  return to;
}

/** Non-periodic gradient noise, about -0.7..0.7, for the landform heightfields. */
export function noise2(x, z, seed = 7) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi, k = corners(xi, zi, seed);
  const u = fade(xf), v = fade(zf);
  const a = cellTo[k] * xf + cellTo[k + 1] * zf, b = cellTo[k + 2] * (xf - 1) + cellTo[k + 3] * zf;
  const c = cellTo[k + 4] * xf + cellTo[k + 5] * (zf - 1), e = cellTo[k + 6] * (xf - 1) + cellTo[k + 7] * (zf - 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + e) * u * v;
}

/** fBm of noise2, about -1..1. */
export function fbm2(x, z, octaves = 4, seed = 7) {
  let sum = 0, amp = 1, norm = 0, f = 1;
  for (let o = 0; o < octaves; o++) { sum += noise2(x * f, z * f, seed + o * 31) * amp; norm += amp; amp *= 0.5; f *= 2.03; }
  return (sum / norm) * 1.6;
}
