// Draws park-ground.webp, the Alamo Square ground image (v2: without the paths, which the shader draws), from park-classes.png and park-plan.mjs. Every pixel is
// painted here (turf, asphalt paths, grove floor, bare ground, the playground, the tennis court, the flower bed):
// no photograph is copied. Run by hand after the survey changes (needs ImageMagick for PNG in and WebP out):
//   node waterfront/alamo-square/paint-ground.mjs
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PLAYGROUND, RESTROOM, TENNIS, BEDS, gridLocal, keptCrowns, inPolygon, POSTCARD } from './park-plan.mjs';

const here = (f) => fileURLToPath(new URL(f, import.meta.url));
const survey = JSON.parse(readFileSync(here('./park-survey.json'), 'utf8'));
const g = survey.grid;
const raw = execFileSync('magick', [here('./park-classes.png'), '-depth', '8', 'gray:-'], { maxBuffer: 1 << 26 });
const classes = Uint8Array.from(raw, (v) => Math.round(v / 32));
export const GROUND_IMAGE = { x0: g.x0, z0: g.z0, x1: g.x0 + g.nx * g.cell, z1: g.z0 + g.nz * g.cell, width: 2048, height: Math.round(2048 * g.nz / g.nx) };
const { x0, z0, x1, z1, width: W, height: H } = GROUND_IMAGE;

// Value noise in metres.
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y) => {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, h = y - j, u = f * f * (3 - 2 * f), v = h * h * (3 - 2 * h);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
};
const fbm = (x, y) => noise(x, y) * 0.5 + noise(x * 2.1, y * 2.1) * 0.27 + noise(x * 4.3, y * 4.3) * 0.15 + noise(x * 8.7, y * 8.7) * 0.08;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const C = {
  turfA: hex('#56763a'), turfB: hex('#6b8845'), dry: hex('#a09a68'), asphalt: hex('#7b7a74'), asphaltB: hex('#6a6964'), edge: hex('#5f5d57'),
  duff: hex('#6b5b42'), ivy: hex('#4e6032'), needles: hex('#857050'), bare: hex('#8f7d5d'),
  rubber: hex('#a65a43'), rubberB: hex('#5f7480'), sand: hex('#c8b38a'), courtIn: hex('#3d6f8e'), courtOut: hex('#4f7d5a'), line: hex('#eeeeea'),
  mulch: hex('#4a3727'), concrete: hex('#a9a59c'),
};
// Grove floor and bare ground only where a kept crown shades it; elsewhere (a dropped crown, the postcard
// lawn) the ground is turf, so no bare patch shows without its tree.
const kept = keptCrowns(survey.crowns);
for (let k = 0; k < g.nz; k++) for (let i = 0; i < g.nx; i++) {
  const at = k * g.nx + i, c = classes[at];
  if (c !== 5 && c !== 4) continue;
  const x = g.x0 + (i + 0.5) * g.cell, z = g.z0 + (k + 0.5) * g.cell;
  if (inPolygon(x, z, POSTCARD) || !kept.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r * 1.25 + 1)) classes[at] = 1;
}
const cls = (i, k) => (i < 0 || k < 0 || i >= g.nx || k >= g.nz ? 0 : classes[k * g.nx + i]);

const out = Buffer.alloc(W * H * 4);
for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
  const x = x0 + (px + 0.5) / W * (x1 - x0), z = z0 + (py + 0.5) / H * (z1 - z0);
  // Soft class weights: a 2 x 2 bilinear blend of the cells around the pixel.
  const fi = (x - g.x0) / g.cell - 0.5, fk = (z - g.z0) / g.cell - 0.5, i = Math.floor(fi), k = Math.floor(fk), ti = fi - i, tk = fk - k;
  const w = [0, 0, 0, 0, 0, 0];
  w[cls(i, k)] += (1 - ti) * (1 - tk); w[cls(i + 1, k)] += ti * (1 - tk); w[cls(i, k + 1)] += (1 - ti) * tk; w[cls(i + 1, k + 1)] += ti * tk;
  const n1 = fbm(x * 0.21, z * 0.21), n2 = fbm(x * 1.3 + 17, z * 1.3), n3 = noise(x * 6.5, z * 6.5);
  const turf = mix(mix(C.turfA, C.turfB, n1), C.dry, Math.max(0, n2 - 0.46) * 1.5 * (0.6 + 0.4 * n1));
  const path = mix(mix(C.asphalt, C.asphaltB, n2), C.edge, 0) .map((v) => v * (0.94 + 0.1 * n3));
  const grove = mix(mix(C.duff, C.ivy, Math.max(0, n1 - 0.35) * 1.6), C.needles, n3 * 0.35);
  const bare = mix(C.bare, C.dry, n2 * 0.5).map((v) => v * (0.92 + 0.12 * n3));
  // v2: the paving is drawn crisply by the ground shader from park-paths.png; under it the image carries turf.
  const palette = [[0, 0, 0], turf.map((v) => v * (0.93 + 0.1 * n3)), turf.map((v) => v * 0.97), grove, bare, grove];
  let col = [0, 0, 0], sum = 0;
  for (let c = 1; c < 6; c++) if (w[c] > 0) { col = col.map((v, j) => v + palette[c][j] * w[c]); sum += w[c]; }
  if (sum > 0) col = col.map((v) => v / sum);
  // Paths get a darker margin where they meet turf (worn edge and shade of the grass).
  void path;
  let alpha = Math.min(1, sum * 1.6);
  // Built features painted over the survey.
  const dp = Math.hypot(x - PLAYGROUND.x, z - PLAYGROUND.z);
  if (dp < PLAYGROUND.r + 0.5) {
    const [a, b] = gridLocal(PLAYGROUND.x, PLAYGROUND.z, x, z);
    // Poured rubber in two colours in soft blobs, a sand pit, a concrete rim.
    const blob = fbm(a * 0.18 + 3, b * 0.18 + 7), sandPit = fbm(a * 0.12 + 11, b * 0.12) + (b > 1 ? 0.18 : -0.1);
    let c = sandPit > 0.62 ? C.sand.map((v) => v * (0.9 + 0.15 * n3)) : mix(C.rubber, C.rubberB, blob > 0.5 ? 1 : 0).map((v) => v * (0.95 + 0.07 * n3));
    if (dp > PLAYGROUND.r - 0.6) c = C.concrete;
    col = dp < PLAYGROUND.r ? c : mix(c, col, (dp - PLAYGROUND.r) / 0.5); alpha = 1;
  }
  {
    const [a, b] = gridLocal(TENNIS.x, TENNIS.z, x, z), hl = TENNIS.length / 2, hw = TENNIS.width / 2;
    if (Math.abs(a) < hl && Math.abs(b) < hw) {
      const cl = 23.77 / 2, cw = 10.97 / 2, sw = 8.23 / 2, svc = 6.40, lw = 0.05;
      let c = Math.abs(a) < cl + 1.5 && Math.abs(b) < cw + 1.2 ? C.courtIn : C.courtOut;
      const onLine = (Math.abs(Math.abs(a) - cl) < lw && Math.abs(b) <= cw) || (Math.abs(Math.abs(b) - cw) < lw && Math.abs(a) <= cl)
        || (Math.abs(Math.abs(b) - sw) < lw && Math.abs(a) <= cl) || (Math.abs(Math.abs(a) - svc) < lw && Math.abs(b) <= sw)
        || (Math.abs(b) < lw && Math.abs(a) <= svc) || (Math.abs(a) < lw * 2 && Math.abs(b) <= cw + 0.9);
      col = (onLine ? C.line : c).map((v) => v * (0.96 + 0.05 * n3)); alpha = 1;
    }
  }
  {
    const [a, b] = gridLocal(RESTROOM.x, RESTROOM.z, x, z);
    if (Math.abs(a) < RESTROOM.d / 2 + 2.2 && Math.abs(b) < RESTROOM.w / 2 + 2.2) { col = C.concrete.map((v) => v * (0.93 + 0.08 * n3)); alpha = 1; }
  }
  for (const bed of BEDS) {
    const d = Math.hypot(x - bed.x, z - bed.z);
    if (d < bed.r) {
      const flower = noise(x * 3.1, z * 3.1) > 0.58 ? (noise(x * 1.7 + 9, z * 1.7) > 0.5 ? hex('#e2c13a') : hex('#c9579a')) : null;
      col = flower ?? C.mulch.map((v) => v * (0.85 + 0.3 * n3));
      if (d > bed.r - 0.35) col = C.concrete;
      alpha = 1;
    }
  }
  const o = (py * W + px) * 4;
  out[o] = Math.max(0, Math.min(255, col[0])); out[o + 1] = Math.max(0, Math.min(255, col[1])); out[o + 2] = Math.max(0, Math.min(255, col[2])); out[o + 3] = Math.round(alpha * 255);
}
const tmp = here('./park-ground.rgba.tmp');
writeFileSync(tmp, out);
execFileSync('magick', ['-size', `${W}x${H}`, '-depth', '8', 'rgba:' + tmp, '-define', 'webp:alpha-quality=60', '-quality', '86', here('./park-ground.webp')]);
unlinkSync(tmp);
console.log('park-ground.webp', W, H, JSON.stringify(GROUND_IMAGE));
