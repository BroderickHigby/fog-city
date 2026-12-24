// Bakes waterfront/cloud-strip/cumulus.webp: a half circle of fair-weather cumulus seen from the street,
// with its light stored apart from its colour, so one picture serves every time of day.
//
//   node waterfront/cloud-strip/bake.mjs            (about a minute; needs python3 with Pillow for the WebP)
//   node waterfront/cloud-strip/bake.mjs --png out.png --scale 0.5      (a quick look)
//
// Channels: R how much light a point keeps when the sun is to the left, G to the right, B above;
// A how much of the sky the cloud covers. waterfront/cloud-strip/shader.js mixes them by the sun's direction.
//
// How: each cloud is a heap of round puffs on a flat base with noise eaten into its surface, sampled on a
// grid that follows the view (bearing, height angle, distance). In that grid "left", "right" and "up" are
// the grid's own axes, so the shade is a running sum along each axis and needs no ray marching.
import { writeFileSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { deflateSync, crc32 } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { STRIP } from './layout.mjs';

const arg = (name) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : null; };
const SCALE = Number(arg('scale') ?? 1);
const W = Math.round(STRIP.width * SCALE), H = Math.round(STRIP.height * SCALE);
const DAZ = STRIP.span / W, DEL = STRIP.top / H;           // radians a texel

let seed = 20261223;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const between = (a, b) => a + (b - a) * rnd();

// ---- tileable 3D noise: billows (rounded lumps with sharp creases between them)
const N = 64, noise = new Float32Array(N * N * N);
{
  const lattice = (cells) => Array.from({ length: cells ** 3 }, () => [rnd(), rnd(), rnd()]);
  for (const [cells, amp] of [[4, 0.5], [8, 0.3], [16, 0.2]]) {
    const pts = lattice(cells);
    for (let z = 0, k = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, k++) {
      const px = x / N * cells, py = y / N * cells, pz = z / N * cells, cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
      let best = 9;
      for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const p = pts[(((cz + c + cells) % cells) * cells + (cy + b + cells) % cells) * cells + (cx + a + cells) % cells];
        const dx = cx + a + p[0] - px, dy = cy + b + p[1] - py, dz = cz + c + p[2] - pz;
        best = Math.min(best, dx * dx + dy * dy + dz * dz);
      }
      noise[k] += amp * (0.55 - Math.sqrt(best));
    }
  }
}
function billow(x, y, z) {
  x = ((x % 1) + 1) % 1 * N; y = ((y % 1) + 1) % 1 * N; z = ((z % 1) + 1) % 1 * N;
  const x0 = x | 0, y0 = y | 0, z0 = z | 0, fx = x - x0, fy = y - y0, fz = z - z0;
  const x1 = (x0 + 1) & (N - 1), y1 = ((y0 + 1) & (N - 1)) * N, z1 = ((z0 + 1) & (N - 1)) * N * N, ya = (y0 & (N - 1)) * N, za = (z0 & (N - 1)) * N * N, xa = x0 & (N - 1);
  const m = (a, b, t) => a + (b - a) * t;
  return m(m(m(noise[za + ya + xa], noise[za + ya + x1], fx), m(noise[za + y1 + xa], noise[za + y1 + x1], fx), fy),
    m(m(noise[z1 + ya + xa], noise[z1 + ya + x1], fx), m(noise[z1 + y1 + xa], noise[z1 + y1 + x1], fx), fy), fz);
}

// ---- the clouds: where each stands and the puffs it is made of
function puffsOf(width, height) {
  const puffs = [], n = 4 + Math.round(width / 420);
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5 + between(-0.35, 0.35)) / n * 2 - 1;             // -1 .. 1 across
    const crown = Math.max(0.16, (1 - u * u) * between(0.6, 1));
    const r = width / n * between(0.9, 1.3);
    const layers = Math.max(1, Math.round(height * crown / (r * 0.8)));
    for (let j = 0; j < layers; j++) {
      const k = 1 - j / (layers + 0.8) * 0.55;
      puffs.push([u * width * 0.42 * (1 - 0.32 * j / layers) + between(-0.2, 0.2) * r, r * 0.35 + j * r * 0.8, between(-0.35, 0.35) * width * 0.34 * k, r * k]);
    }
  }
  for (let round = 0, from = 0; round < 2; round++) {                   // smaller heads grow on the bigger ones
    const to = puffs.length;
    for (let i = from; i < to; i++) for (let c = 0; c < (round ? 3 : 5); c++) {
      const [x, y, z, r] = puffs[i], a = rnd() * 6.283, up = between(-0.1, 0.95), s = Math.sqrt(1 - up * up);
      puffs.push([x + Math.cos(a) * s * r * 0.85, y + up * r * 0.85, z + Math.sin(a) * s * r * 0.85, r * between(0.4, 0.62)]);
    }
    from = to;
  }
  return puffs;
}
const clouds = [];
const place = (count, near, far, wide, tall) => {
  for (let i = 0; i < count; i++) {
    const width = between(...wide);
    clouds.push({ az: (i + between(0.12, 0.88)) / count * STRIP.span, dist: near * (far / near) ** rnd(), width, height: width * between(...tall), base: between(1050, 1300) });
  }
};
place(4, 4600, 6400, [1500, 2900], [0.3, 0.5]);
place(7, 7600, 12000, [1400, 3800], [0.24, 0.5]);
place(5, 9000, 14000, [600, 1100], [0.25, 0.4]);
place(10, 15000, 24000, [2200, 5600], [0.22, 0.45]);
place(13, 28000, 46000, [4500, 11000], [0.18, 0.34]);
clouds.sort((a, b) => b.dist - a.dist);

// ---- each cloud on its own grid, laid over the strip from far to near
const light = new Float32Array(W * H * 3), cover = new Float32Array(W * H);
for (const c of clouds) {
  const puffs = puffsOf(c.width, c.height);
  let hi = 0, half = 0, deep = 0;
  for (const [x, y, z, r] of puffs) { hi = Math.max(hi, y + r); half = Math.max(half, Math.abs(x) + r); deep = Math.max(deep, Math.abs(z) + r); }
  const near = c.dist - deep, i0 = -Math.ceil(half / near / DAZ) - 2, i1 = -i0;
  const j0 = Math.max(0, Math.floor(Math.atan(c.base * 0.92 / (c.dist + deep)) / DEL)), j1 = Math.min(H - 1, Math.ceil(Math.atan((c.base + hi) / near) / DEL) + 1);
  const nx = i1 - i0 + 1, ny = j1 - j0 + 1, nz = Math.min(72, Math.max(20, Math.round(nx * 0.5))), ds = 2 * deep / nz;
  if (ny < 2) continue;
  const field = new Float32Array(nx * ny * nz).fill(-9);
  const at = (i, j, k) => (k * ny + j) * nx + i;
  for (const [px, py, pz, r] of puffs) for (let k = Math.max(0, Math.floor((pz - r + deep) / ds)); k <= Math.min(nz - 1, (pz + r + deep) / ds); k++) {
    const s = near + (k + 0.5) * ds, z = s - c.dist;
    const a0 = Math.max(0, Math.floor((px - r) / s / DAZ - i0)), a1 = Math.min(nx - 1, Math.ceil((px + r) / s / DAZ - i0));
    const b0 = Math.max(0, Math.floor(Math.atan((c.base + py - r) / s) / DEL) - j0), b1 = Math.min(ny - 1, Math.ceil(Math.atan((c.base + py + r) / s) / DEL) - j0);
    for (let j = b0; j <= b1; j++) {
      const y = s * Math.tan((j + j0 + 0.5) * DEL) - c.base;
      for (let i = a0; i <= a1; i++) {
        const x = s * (i + i0) * DAZ, d = 1 - Math.sqrt((x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2) / r, q = at(i, j, k);
        // metres inside the surface, so small heads and big ones meet at the same edge
        if (d * r > field[q]) field[q] = d * r;
      }
    }
  }
  // the noise, the flat base, and the density
  const lump = c.width / 9 * Math.min(1, 9000 / c.dist + 0.35), sigma = 40 / c.width, off = rnd() * 7;
  for (let k = 0; k < nz; k++) {
    const s = near + (k + 0.5) * ds, z = s - c.dist;
    for (let j = 0; j < ny; j++) {
      const y = s * Math.tan((j + j0 + 0.5) * DEL) - c.base;
      for (let i = 0; i < nx; i++) {
        const q = at(i, j, k); let f = field[q];
        if (f < -8) { field[q] = 0; continue; }
        const x = s * (i + i0) * DAZ, n = billow(x / lump / 5 + off, y / lump / 5, z / lump / 5), m = billow(x / lump / 1.6, y / lump / 1.6 + off, z / lump / 1.6);
        const fine = billow(x / lump * 1.7 + off, y / lump * 1.7, z / lump * 1.7);
        f += (n * 0.62 + m * 0.42 + fine * 0.16) * lump - lump * 0.04;
        const floor = Math.min(1, Math.max(0, (y + n * lump * 0.25) / (lump * 0.35)));
        field[q] = Math.min(1, Math.max(0, f / (lump * 0.3))) * floor;
      }
    }
  }
  // light that reaches a point after `t` of cloud: the direct part plus a softer, deeper scattered part
  const pass = (t) => 0.68 * Math.exp(-t) + 0.32 * Math.exp(-t * 0.17);
  const L = new Float32Array(field.length), R = new Float32Array(field.length), U = new Float32Array(field.length);
  for (let k = 0; k < nz; k++) {
    const s = near + (k + 0.5) * ds, sx = s * DAZ * sigma, sy = s * DEL * sigma;
    for (let j = 0; j < ny; j++) {
      let t = 0; for (let i = 0; i < nx; i++) { const q = at(i, j, k); t += field[q] * sx * 0.5; L[q] = pass(t); t += field[q] * sx * 0.5; }
      t = 0; for (let i = nx - 1; i >= 0; i--) { const q = at(i, j, k); t += field[q] * sx * 0.5; R[q] = pass(t); t += field[q] * sx * 0.5; }
    }
    for (let i = 0; i < nx; i++) { let t = 0; for (let j = ny - 1; j >= 0; j--) { const q = at(i, j, k); t += field[q] * sy * 0.5; U[q] = pass(t); t += field[q] * sy * 0.5; } }
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let through = 1, l = 0, r = 0, u = 0;
    for (let k = 0; k < nz && through > 0.004; k++) {
      const q = at(i, j, k); if (field[q] <= 0) continue;
      const a = 1 - Math.exp(-field[q] * sigma * ds * 1.6), w = through * a;
      l += w * L[q]; r += w * R[q]; u += w * U[q]; through *= 1 - a;
    }
    const a = 1 - through; if (a < 0.002) continue;
    const X = ((Math.round(c.az / DAZ) + i + i0) % W + W) % W, p = (H - 1 - (j + j0)) * W + X;
    light[p * 3] = l + light[p * 3] * through; light[p * 3 + 1] = r + light[p * 3 + 1] * through; light[p * 3 + 2] = u + light[p * 3 + 2] * through;
    cover[p] = a + cover[p] * through;
  }
}

// ---- unpremultiply, and carry the light a few texels past each edge so filtering never picks up black
let rgb = new Float32Array(W * H * 3), have = new Uint8Array(W * H);
for (let p = 0; p < W * H; p++) if (cover[p] > 0.01) { have[p] = 1; for (let c = 0; c < 3; c++) rgb[p * 3 + c] = light[p * 3 + c] / cover[p]; }
for (let step = 0; step < 24; step++) {
  const next = rgb.slice(), got = have.slice();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x; if (have[p]) continue;
    let n = 0, s = [0, 0, 0];
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const yy = y + dy; if (yy < 0 || yy >= H) continue;
      const q = yy * W + (x + dx + W) % W; if (!have[q]) continue;
      n++; for (let c = 0; c < 3; c++) s[c] += rgb[q * 3 + c];
    }
    if (n) { got[p] = 1; for (let c = 0; c < 3; c++) next[p * 3 + c] = s[c] / n; }
  }
  rgb = next; have = got;
}
const raw = Buffer.alloc(H * (W * 4 + 1));
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const p = y * W + x, o = y * (W * 4 + 1) + 1 + x * 4;
  for (let c = 0; c < 3; c++) raw[o + c] = Math.round(255 * Math.min(1, have[p] ? rgb[p * 3 + c] : 0.6));
  raw[o + 3] = Math.round(255 * Math.min(1, cover[p]));
}
const chunk = (type, data) => { const b = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), crc = Buffer.alloc(4); n.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(b)); return Buffer.concat([n, b, crc]); };
const head = Buffer.alloc(13); head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head[8] = 8; head[9] = 6;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
const out = arg('png') ?? fileURLToPath(new URL('./cumulus.tmp.png', import.meta.url));
writeFileSync(out, png);
if (!arg('png')) {
  const webp = fileURLToPath(new URL('./cumulus.webp', import.meta.url));
  execFileSync('python3', ['-c', 'import sys; from PIL import Image; Image.open(sys.argv[1]).save(sys.argv[2], quality=86, method=6, exact=True)', out, webp]);
  unlinkSync(out);
}
console.log(`${clouds.length} clouds, ${W} x ${H}, ${(cover.reduce((a, b) => a + b, 0) / cover.length * 100).toFixed(1)} % covered`);
