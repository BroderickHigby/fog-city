// What stands in the stone square of Union Square: the tall column with its bronze figure, and the two glass kiosks.
// The column is after the public monument of 1903 (97 ft, a Corinthian shaft on a stepped granite base), our own shapes.
import { rgb, tone } from '../alamo-square/mesher.js';
import { PAT } from '../alamo-square/materials.js';

const GRANITE = rgb('#b9b4a8'), DARK = rgb('#8f8b82'), BRONZE = rgb('#5d6f5c'), GLASS = rgb('#6f858c'), FRAME = rgb('#a9adab'), INSIDE = rgb('#d8cdb8');

const middle = (ring) => ring.reduce((s, p) => [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length], [0, 0]);
/** The ring grown or shrunk about its middle to `k` times its size. */
const sized = (ring, k) => { const [cx, cz] = middle(ring); return ring.map(([x, z]) => [cx + (x - cx) * k, cz + (z - cz) * k]); };

/** A limb between two points: a tapered six-sided tube. */
function limb(m, a, b, r0, r1, col) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d), u = d.map((v) => v / l), ref = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let v = [u[1] * ref[2] - u[2] * ref[1], u[2] * ref[0] - u[0] * ref[2], u[0] * ref[1] - u[1] * ref[0]];
  const n = Math.hypot(...v); v = v.map((q) => q / n);
  const w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const at = (o, r, k) => { const t = k / 6 * Math.PI * 2; return o.map((q, i) => q + r * (v[i] * Math.cos(t) + w[i] * Math.sin(t))); };
  for (let k = 0; k < 6; k++) { const out = v.map((q, i) => q * Math.cos((k + 0.5) / 3 * Math.PI) + w[i] * Math.sin((k + 0.5) / 3 * Math.PI)); m.quadFacing(at(a, r0, k), at(a, r0, k + 1), at(b, r1, k + 1), at(b, r1, k), col, out); }
}

/** Base, pedestal, shaft, capital and figure; the figure's raised hand is the top, `high` over the ground. */
export function column(m, { ring, high }, ground) {
  const [x, z] = middle(ring), y = Math.max(...ring.map((p) => ground(...p))), P = m.paint;
  const slab = (k, y0, y1, col = GRANITE) => P.prism(sized(ring, k), y0, y1, col, PAT.stone);
  slab(2.1, y - 1, y + 0.22); slab(1.8, y + 0.22, y + 0.46); slab(1.5, y + 0.46, y + 0.72);
  slab(1.0, y + 0.72, y + 1.5, DARK); slab(0.86, y + 1.5, y + 5.6); slab(0.98, y + 5.6, y + 5.85); slab(1.06, y + 5.85, y + 6.15); slab(0.72, y + 6.15, y + 6.6);
  const foot = y + 6.6, top = y + high - 5.4, r = 1.22, rise = (t) => foot + 0.7 + (top - foot - 0.7) * t;
  P.lathe(x, z, [[1.62, foot], [1.62, foot + 0.2], [1.42, foot + 0.34], [1.5, foot + 0.52], [r, foot + 0.7]], GRANITE, 28, PAT.stone);
  // Flutes: every second strip of the shaft lies deeper and darker. The shaft swells a little, as an ancient one does.
  const N = 40, at = (k, t, deep) => { const a = k / N * Math.PI * 2, R = (r - 0.2 * t ** 1.7) - (deep ? 0.075 : 0); return [x + Math.cos(a) * R, rise(t), z + Math.sin(a) * R]; };
  for (let k = 0; k < N; k++) for (let i = 0; i < 6; i++) {
    const deep = k % 2 === 1, a = (k + 0.5) / N * Math.PI * 2;
    P.quadFacing(at(k, i / 6, deep), at(k + 1, i / 6, deep), at(k + 1, (i + 1) / 6, deep), at(k, (i + 1) / 6, deep), deep ? tone(GRANITE, 0.72) : GRANITE, [Math.cos(a), 0, Math.sin(a)], PAT.stone);
  }
  // Corinthian capital: two rings of leaves that lean out, under a square slab.
  P.lathe(x, z, [[1.0, top], [1.12, top + 0.1], [1.0, top + 0.22], [1.05, top + 0.9], [1.3, top + 1.35]], tone(GRANITE, 0.86), 24, PAT.relief);
  for (const [count, base, rise2, reach] of [[10, 0.2, 0.62, 1.32], [10, 0.6, 0.66, 1.5]]) for (let i = 0; i < count; i++) {
    const a = (i + (base > 0.3 ? 0.5 : 0)) / count * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), q = (R, w, h) => [x + c * R - s * w, top + base + h, z + s * R + c * w];
    for (const f of [1, -1]) { P.quadFacing(q(1.05, -0.26, 0), q(1.05, 0.26, 0), q(1.22, 0.24, rise2 * 0.7), q(1.22, -0.24, rise2 * 0.7), GRANITE, [c * f, 0, s * f]); P.quadFacing(q(1.22, -0.24, rise2 * 0.7), q(1.22, 0.24, rise2 * 0.7), q(reach, 0.1, rise2), q(reach, -0.1, rise2), tone(GRANITE, 1.08), [c * f * 0.5, f, s * f * 0.5]); }
  }
  slab(0.68, top + 1.32, top + 1.6); P.lathe(x, z, [[0.75, top + 1.6], [0.7, top + 1.85], [0.42, top + 2.0]], BRONZE, 16);
  // Victory: a robed woman on the ball of one foot, a wreath in one hand and a trident held high in the other.
  const h = top + 2.0, B = m.metal, to = [0.158, 0.987], side = [-to[1], to[0]], p = (across, up, ahead) => [x + side[0] * across + to[0] * ahead, h + up, z + side[1] * across + to[1] * ahead];
  B.lathe(x, z, [[0.12, h], [0.34, h + 0.12], [0.3, h + 0.55], [0.27, h + 1.0], [0.24, h + 1.28], [0.18, h + 1.5], [0.24, h + 1.82], [0.2, h + 2.02], [0.08, h + 2.1]], BRONZE, 14);
  B.lathe(...((q) => [q[0], q[2]])(p(0, 0, 0.03)), [[0.07, h + 2.08], [0.07, h + 2.18], [0.13, h + 2.26], [0.14, h + 2.38], [0.09, h + 2.5], [0.02, h + 2.54]], BRONZE, 10);
  limb(B, p(0.2, 1.93, 0), p(0.5, 2.28, 0.12), 0.075, 0.06, BRONZE); limb(B, p(0.5, 2.28, 0.12), p(0.58, 2.78, 0.2), 0.06, 0.05, BRONZE);
  limb(B, p(-0.2, 1.93, 0), p(-0.55, 1.75, 0.2), 0.075, 0.06, BRONZE); limb(B, p(-0.55, 1.75, 0.2), p(-0.85, 1.98, 0.42), 0.06, 0.05, BRONZE);
  limb(B, p(0.62, 1.5, 0.24), p(0.54, 3.1, 0.17), 0.028, 0.028, BRONZE);
  for (const k of [-0.14, 0, 0.14]) limb(B, p(0.54 + k, 3.02, 0.17), p(0.53 + k, 3.4, 0.17), 0.024, 0.01, BRONZE);
  for (let i = 0; i < 10; i++) { const q = (k) => p(-0.85 + Math.cos(k / 5 * Math.PI) * 0.2, 2.16 + Math.sin(k / 5 * Math.PI) * 0.2, 0.44); limb(B, q(i), q(i + 1), 0.03, 0.03, BRONZE); }
  // The robe blows back.
  for (const [a, b, c] of [[p(-0.16, 1.5, -0.12), p(0.16, 1.5, -0.12), p(0.05, 0.35, -0.72)], [p(0.16, 1.5, -0.12), p(0.28, 0.7, -0.2), p(0.05, 0.35, -0.72)], [p(-0.16, 1.5, -0.12), p(-0.28, 0.7, -0.2), p(0.05, 0.35, -0.72)]]) { B.tri(a, b, c, BRONZE); B.tri(c, b, a, tone(BRONZE, 0.7)); }
}

/** A kiosk: glass between thin steel posts on a granite foot, under a flat roof that stands out. */
export function kiosk(m, { ring, high }, ground) {
  const heights = ring.map((p) => ground(...p)), low = Math.min(...heights) - 0.4, floor = Math.max(...heights), top = Math.max(floor + 3.1, low + 0.4 + high - 1.1);
  const wall = sized(ring, 0.86), [cx, cz] = middle(ring), P = m.paint;
  P.prism(sized(ring, 0.9), low, floor + 0.32, GRANITE, PAT.stone);
  wall.forEach((a, i) => {
    const b = wall[(i + 1) % wall.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(2, Math.round(l / 1.5)), out = [(a[0] + b[0]) / 2 - cx, 0, (a[1] + b[1]) / 2 - cz], o = Math.hypot(out[0], out[2]);
    const at = (t, y, d = 0) => [a[0] + (b[0] - a[0]) * t + out[0] / o * d, y, a[1] + (b[1] - a[1]) * t + out[2] / o * d];
    m.glass.quadFacing(at(0, floor + 0.32), at(1, floor + 0.32), at(1, top), at(0, top), GLASS, out, PAT.plain, 1);
    // A counter and a row of shelves behind the glass, seen as a pale band and a dark one.
    P.quadFacing(at(0.04, floor + 0.32, 0.015), at(0.96, floor + 0.32, 0.015), at(0.96, floor + 1.25, 0.015), at(0.04, floor + 1.25, 0.015), INSIDE, out, PAT.plain);
    for (let k = 0; k <= n; k++) { const e = 0.045 / l, t = Math.min(1 - e, Math.max(e, k / n)); m.metal.quadFacing(at(t - e, floor + 0.32, 0.05), at(t + e, floor + 0.32, 0.05), at(t + e, top, 0.05), at(t - e, top, 0.05), FRAME, out); }
    for (const y of [floor + 0.32, floor + 2.35, top - 0.1]) m.metal.quadFacing(at(0, y, 0.04), at(1, y, 0.04), at(1, y + 0.09, 0.04), at(0, y + 0.09, 0.04), FRAME, out);
  });
  P.prism(ring, top, top + 0.28, tone(GRANITE, 1.05), PAT.plain, { bottom: true, topCol: DARK });
}
