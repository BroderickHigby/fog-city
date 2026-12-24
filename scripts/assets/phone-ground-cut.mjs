// Cuts the packed ground along the shore, so that the game need not test every ground pixel against the shore picture
// (a pixel that may be thrown away also keeps the graphics chip from skipping what lies behind something nearer).
// The same three areas and the same picture as waterfront/fishermans-wharf/shore.js.
import fs from 'node:fs';
import zlib from 'node:zlib';

const AREAS = [[-2580, -1840, -1645, -1300, 0], [-352, -563, 122, -95, 1], [-1645, -1840, -1177, -1340, 2]], PX = 2, FINE_M = 3;

/** picture: { width, height, data } with three bytes a pixel. Returns dry(x, z): below 0 in the water, up to .5 on land. */
export function shore({ width, height, data }) {
  const at = (i, j, c) => data[(Math.max(0, Math.min(height - 1, j)) * width + Math.max(0, Math.min(width - 1, i))) * 3 + c] / 255;
  return (x, z) => {
    const area = AREAS.find(([x0, z0, x1, z1]) => x > x0 && x < x1 && z > z0 && z < z1);
    if (!area) return .5;
    const u = (x - area[0]) * PX - .5, v = (z - area[1]) * PX - .5, i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, c = area[4];
    return (at(i, j, c) * (1 - s) + at(i + 1, j, c) * s) * (1 - t) + (at(i, j + 1, c) * (1 - s) + at(i + 1, j + 1, c) * s) * t - .5;
  };
}
const near = (x0, z0, x1, z1) => AREAS.some((a) => x1 > a[0] && x0 < a[2] && z1 > a[1] && z0 < a[3]);

/**
 * tri: three corners, each an array of numbers whose first three are x, y, z. Gives the dry triangles.
 * A triangle that is dry or wet all over stays whole or goes; the others are halved along their longest side down to FINE_M, then cut.
 */
export function cut(tri, dry) {
  const [a, b, c] = tri, x0 = Math.min(a[0], b[0], c[0]), x1 = Math.max(a[0], b[0], c[0]), z0 = Math.min(a[2], b[2], c[2]), z1 = Math.max(a[2], b[2], c[2]);
  if (!near(x0, z0, x1, z1)) return [tri];
  let wet = 0, land = 0; const n = Math.max(2, Math.ceil(Math.max(x1 - x0, z1 - z0)));
  for (let i = 0; i <= n && !(wet && land); i++) for (let j = 0; i + j <= n; j++) { const u = i / n, v = j / n, w = 1 - u - v; dry(a[0] * w + b[0] * u + c[0] * v, a[2] * w + b[2] * u + c[2] * v) < 0 ? wet++ : land++; }
  if (!wet) return [tri]; if (!land) return [];
  const mix = (p, q, t) => p.map((v, i) => v + (q[i] - v) * t), long = [[a, b, c], [b, c, a], [c, a, b]].map(([p, q, r]) => [Math.hypot(p[0] - q[0], p[2] - q[2]), p, q, r]).sort((p, q) => q[0] - p[0])[0];
  if (long[0] > FINE_M) { const [, p, q, r] = long, m = mix(p, q, .5); return [...cut([p, m, r], dry), ...cut([m, q, r], dry)]; }
  const side = tri.map((p) => dry(p[0], p[2])), out = [];
  for (let i = 0; i < 3; i++) { const j = (i + 1) % 3; if (side[i] >= 0) out.push(tri[i]); if (side[i] >= 0 !== side[j] >= 0) out.push(mix(tri[i], tri[j], side[i] / (side[i] - side[j]))); }
  return out.length < 3 ? [] : out.length === 3 ? [out] : [[out[0], out[1], out[2]], [out[0], out[2], out[3]]];
}

/** A PNG with three 8-bit channels, unpacked: { width, height, data }. */
export function readPicture(file) {
  const png = fs.readFileSync(file), width = png.readUInt32BE(16), height = png.readUInt32BE(20), parts = [];
  if (png[24] !== 8 || png[25] !== 2 || png[28]) throw new Error('the shore picture must be plain 8-bit RGB');
  for (let at = 8; at < png.length;) { const n = png.readUInt32BE(at); if (png.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + n)); at += n + 12; }
  const raw = zlib.inflateSync(Buffer.concat(parts)), row = width * 3, data = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    const kind = raw[y * (row + 1)];
    for (let i = 0; i < row; i++) {
      const a = i < 3 ? 0 : data[y * row + i - 3], b = y ? data[(y - 1) * row + i] : 0, c = y && i >= 3 ? data[(y - 1) * row + i - 3] : 0, p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      data[y * row + i] = raw[y * (row + 1) + 1 + i] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][kind];
    }
  }
  return { width, height, data };
}
