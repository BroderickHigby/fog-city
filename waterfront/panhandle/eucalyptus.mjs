// A tall Tasmanian blue gum (Eucalyptus globulus), the Panhandle's signature tree: a long pale
// trunk clear of branches for about a third of its height, three or four steep limbs, and an open,
// clumpy, drooping crown high up. Pure geometry (typed arrays), deterministic per variant, in
// metres for a tree of `height`, base at the origin. Bark uses the game's plane-tree scan (pale,
// peeling patches, public/textures/vegetation/bark-plane.webp); leaves use the slender-leaf cells
// of the broadleaf atlas (row 0), tinted grey-blue by vertex colour.
export const LEVELS = { hero: { ring: 9, seg: 1, clusters: 1, cards: 11 }, near: { ring: 5, seg: 0.45, clusters: 0.8, cards: 6 }, far: { ring: 4, seg: 0.3, clusters: 0.5, cards: 3 } };

function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let v = Math.imul(s ^ (s >>> 15), 1 | s); v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v; return ((v ^ (v >>> 14)) >>> 0) / 4294967296; }; }
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

class Mesh {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.i = []; }
  vert(p, n, uv, c) { this.p.push(...p); this.n.push(...n); this.uv.push(...uv); this.c.push(...c); return this.p.length / 3 - 1; }
  out() { return { position: new Float32Array(this.p), normal: new Float32Array(this.n), uv: new Float32Array(this.uv), color: new Float32Array(this.c), index: new Uint32Array(this.i) }; }
}

/** A tapered tube along a polyline of [x, y, z, radius] points. */
function tube(mesh, pts, ring, vScale) {
  let along = 0, prevRing = null, side = [1, 0, 0];
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k], q = pts[Math.min(k + 1, pts.length - 1)], o = pts[Math.max(k - 1, 0)];
    const dir = norm([q[0] - o[0], q[1] - o[1], q[2] - o[2]]);
    if (k) along += Math.hypot(p[0] - pts[k - 1][0], p[1] - pts[k - 1][1], p[2] - pts[k - 1][2]);
    let a = norm(cross(dir, side)); if (!isFinite(a[0])) a = [0, 0, 1];
    const b = norm(cross(a, dir)); side = b;
    const idx = [];
    for (let r = 0; r <= ring; r++) {
      const t = (r / ring) * Math.PI * 2, cs = Math.cos(t), sn = Math.sin(t);
      const nrm = [a[0] * cs + b[0] * sn, a[1] * cs + b[1] * sn, a[2] * cs + b[2] * sn];
      const shade = 0.82 + 0.18 * Math.min(1, p[1] / 6);
      idx.push(mesh.vert([p[0] + nrm[0] * p[3], p[1] + nrm[1] * p[3], p[2] + nrm[2] * p[3]], nrm, [r / ring * Math.max(1, Math.round(p[3] * 4)), along / vScale], [shade, shade, shade]));
    }
    if (prevRing) for (let r = 0; r < ring; r++) mesh.i.push(prevRing[r], prevRing[r + 1], idx[r + 1], prevRing[r], idx[r + 1], idx[r]);
    prevRing = idx;
  }
}

/** One eucalyptus at a level ('hero', 'near', 'far'), for a tree of `height` metres. */
export function eucalyptus(variant = 0, level = 'hero', height = 36) {
  const L = LEVELS[level], R = rng(0xe0ca1 + variant * 7919), bark = new Mesh(), leaves = new Mesh();
  const h = height, clear = h * (0.34 + 0.08 * R()), lean = (R() - 0.5) * 0.06, leanDir = R() * Math.PI * 2;
  const trunk = [];
  const steps = Math.max(3, Math.round(10 * L.seg));
  for (let k = 0; k <= steps; k++) {
    const t = k / steps, y = clear * t;
    const off = lean * y + 0.25 * Math.sin(t * 3 + variant);
    const r = h * 0.024 * (1 - 0.35 * t) + (t < 0.08 ? h * 0.012 * (1 - t / 0.08) : 0);
    trunk.push([Math.cos(leanDir) * off, y, Math.sin(leanDir) * off, r]);
  }
  tube(bark, trunk, L.ring, 2.4);
  const top = trunk.at(-1), crown = [];
  const limbs = 3 + Math.floor(R() * 2);
  for (let l = 0; l < limbs; l++) {
    const az = (l / limbs) * Math.PI * 2 + R() * 0.8, tilt = 0.28 + R() * 0.32, len = h * (0.3 + 0.18 * R());
    const pts = [], n = Math.max(3, Math.round(8 * L.seg));
    for (let k = 0; k <= n; k++) {
      const t = k / n, bend = tilt * (1 - 0.45 * t);
      const x = top[0] + Math.cos(az) * Math.sin(bend) * len * t + 0.4 * Math.sin(t * 4 + l), z = top[2] + Math.sin(az) * Math.sin(bend) * len * t;
      pts.push([x, top[1] + Math.cos(bend) * len * t, z, top[3] * (0.7 - 0.5 * t)]);
    }
    tube(bark, pts, Math.max(3, L.ring - 2), 2);
    // sub-branches along the limb carry the foliage
    const subs = 2 + Math.floor(R() * 2);
    for (let s = 0; s < subs; s++) {
      const at = pts[Math.min(pts.length - 1, Math.floor((0.45 + 0.5 * (s / subs)) * pts.length))];
      const az2 = az + (R() - 0.5) * 2.2, tilt2 = 0.5 + R() * 0.5, len2 = h * (0.1 + 0.1 * R());
      const end = [at[0] + Math.cos(az2) * Math.sin(tilt2) * len2, at[1] + Math.cos(tilt2) * len2, at[2] + Math.sin(az2) * Math.sin(tilt2) * len2];
      if (level !== 'far') tube(bark, [at, [(at[0] + end[0]) / 2, (at[1] + end[1]) / 2 + 0.3, (at[2] + end[2]) / 2, at[3] * 0.45], [...end, at[3] * 0.18]], 3, 2);
      crown.push(end);
    }
    crown.push(pts.at(-1).slice(0, 3));
  }
  // foliage clusters: drooping clumps of slender leaf cards around each branch end
  const centre = crown.reduce((m, p) => [m[0] + p[0] / crown.length, m[1] + p[1] / crown.length, m[2] + p[2] / crown.length], [0, 0, 0]);
  const cells = [[0, 0], [0, 1], [0, 3], [1, 0]]; // ficus spray a/b, ficus bough, pear spray: slender leaves
  for (const end of crown) {
    const clusters = Math.max(1, Math.round((4 + R() * 3) * L.clusters));
    for (let c = 0; c < clusters; c++) {
      const cp = [end[0] + (R() - 0.5) * h * 0.13, end[1] - R() * h * 0.09, end[2] + (R() - 0.5) * h * 0.13];
      const size = h * (0.065 + 0.035 * R()) * (level === 'far' ? 2.1 : level === 'near' ? 1.35 : 1);
      const cards = L.cards;
      for (let k = 0; k < cards; k++) {
        const yaw = R() * Math.PI * 2, droop = 0.35 + R() * 0.5;
        const ax = [Math.cos(yaw), 0, Math.sin(yaw)];
        const down = [Math.sin(yaw) * Math.sin(droop) * 0.6, -Math.cos(droop), -Math.cos(yaw) * Math.sin(droop) * 0.6];
        const o = [cp[0] + (R() - 0.5) * size * 0.6, cp[1] + (R() - 0.2) * size * 0.5, cp[2] + (R() - 0.5) * size * 0.6];
        const [row, col] = cells[Math.floor(R() * cells.length)];
        const u0 = col / 4, u1 = (col + 1) / 4, v0 = row / 4, v1 = (row + 1) / 4;
        const nrm = norm([o[0] - centre[0], (o[1] - centre[1]) * 0.6 + size * 0.3, o[2] - centre[2]]);
        const tint = 0.78 + 0.22 * R(), col3 = [0.72 * tint, 0.84 * tint, 0.82 * tint];
        const corner = (sx, sy) => [o[0] + ax[0] * sx * size * 0.5 - down[0] * sy * size, o[1] - down[1] * sy * size, o[2] + ax[2] * sx * size * 0.5 - down[2] * sy * size];
        const a = leaves.vert(corner(-1, 0.15), nrm, [u0, v0], col3), b = leaves.vert(corner(1, 0.15), nrm, [u1, v0], col3);
        const d = leaves.vert(corner(-1, -0.85), nrm, [u0, v1], col3), e = leaves.vert(corner(1, -0.85), nrm, [u1, v1], col3);
        leaves.i.push(a, d, b, b, d, e);
      }
    }
  }
  return { bark: bark.out(), leaves: leaves.out(), height: h };
}
