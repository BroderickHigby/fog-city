// The Bay's shore as a distance field, baked from the sim's own shore lines
// (public/tiles/sf/boundary.json, `shore`: land on the left of travel, sea level y = 0).
//
// One 8-bit grey PNG (shore-distance.png, beside this file) covers SHORE_FIELD. A texel holds
// sqrt(min(d, DMAX) / DMAX) * 255, where d is the distance in metres to the nearest shore line,
// so the first metres (the foam line) keep most of the precision. Outside the field, or on land,
// the water shader reads it as open water (the terrain hides the water on land anyway).
//
// Pure Node (no three.js): `node waterfront/bay-water/bake-shore.mjs` writes the PNG, and the
// spec checks the boat lanes against the same lines.
import { deflateSync } from 'node:zlib';
import { SHORE_FIELD } from './shore-field.js';

export { SHORE_FIELD };

/** Shore lines as segments [ax, az, bx, bz, nx, nz] (n: unit normal toward land). */
export function shoreSegments(boundary) {
  const out = [];
  for (const line of boundary.shore ?? []) {
    const pts = line.points;
    const n = pts.length, last = line.closed ? n : n - 1;
    for (let i = 0; i < last; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % n];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-6) continue;
      // Land on the left of travel in a +x east, +z south frame: left of (ux, uz) is (uz, -ux).
      const ux = (bx - ax) / len, uz = (bz - az) / len;
      out.push([ax, az, bx, bz, uz, -ux]);
    }
  }
  return out;
}

/** Signed distance from (x, z) to the nearest shore segment: + on land, - on the water. */
export function signedShoreDistance(segments, x, z) {
  let best = Infinity, sign = -1;
  for (const [ax, az, bx, bz, nx, nz] of segments) {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    const px = ax + dx * t, pz = az + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) { best = d; sign = (x - px) * nx + (z - pz) * nz > 0 ? 1 : -1; }
  }
  return best * sign;
}

/**
 * The distance field (unsigned, metres) on an N x N grid over SHORE_FIELD, row j = z, column i = x.
 * Seeds every metre along each line, then a two-pass nearest-seed propagation (8 neighbours),
 * which is within a fraction of a texel of the true Euclidean distance.
 */
export function bakeShoreDistance(boundary, field = SHORE_FIELD) {
  const { x0, z0, size, texels: N } = field;
  const cell = size / N;
  const sx = new Float32Array(N * N).fill(NaN), sz = new Float32Array(N * N).fill(NaN);
  const dist = new Float32Array(N * N).fill(Infinity);
  const centre = (k) => [x0 + ((k % N) + 0.5) * cell, z0 + (Math.floor(k / N) + 0.5) * cell];
  const offer = (k, px, pz) => {
    const [cx, cz] = centre(k);
    const d = Math.hypot(cx - px, cz - pz);
    if (d < dist[k]) { dist[k] = d; sx[k] = px; sz[k] = pz; }
  };
  for (const [ax, az, bx, bz] of shoreSegments(boundary)) {
    const len = Math.hypot(bx - ax, bz - az), steps = Math.max(1, Math.ceil(len / 1));
    for (let s = 0; s <= steps; s++) {
      const px = ax + ((bx - ax) * s) / steps, pz = az + ((bz - az) * s) / steps;
      const i = Math.floor((px - x0) / cell), j = Math.floor((pz - z0) / cell);
      if (i < 0 || j < 0 || i >= N || j >= N) continue;
      offer(j * N + i, px, pz);
    }
  }
  const pass = (forward) => {
    const nb = forward ? [[-1, -1], [0, -1], [1, -1], [-1, 0]] : [[1, 1], [0, 1], [-1, 1], [1, 0]];
    for (let jj = 0; jj < N; jj++) {
      const j = forward ? jj : N - 1 - jj;
      for (let ii = 0; ii < N; ii++) {
        const i = forward ? ii : N - 1 - ii, k = j * N + i;
        for (const [di, dj] of nb) {
          const ni = i + di, nj = j + dj;
          if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
          const q = nj * N + ni;
          if (Number.isNaN(sx[q])) continue;
          offer(k, sx[q], sz[q]);
        }
      }
    }
  };
  pass(true); pass(false); pass(true); pass(false);
  return dist;
}

/** Metres to the stored byte and back (the shader decodes with the same curve). */
export const encodeDistance = (d, dmax = SHORE_FIELD.dmax) => Math.round(255 * Math.sqrt(Math.min(Math.max(d, 0), dmax) / dmax));
export const decodeDistance = (v, dmax = SHORE_FIELD.dmax) => (v / 255) ** 2 * dmax;

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(type, 4, 'ascii');
  const tail = Buffer.alloc(4); tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}

/** An 8-bit greyscale PNG (filter "up" on every row). */
export function encodeGreyPng(bytes, width, height) {
  const raw = Buffer.alloc((width + 1) * height);
  for (let j = 0; j < height; j++) {
    raw[j * (width + 1)] = 2;
    for (let i = 0; i < width; i++) {
      const v = bytes[j * width + i], up = j ? bytes[(j - 1) * width + i] : 0;
      raw[j * (width + 1) + 1 + i] = (v - up) & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
