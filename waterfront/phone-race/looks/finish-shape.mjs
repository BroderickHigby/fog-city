// The finish arch as plain numbers, in metres: two truss towers on ballast blocks and a truss beam with a banner. No three.js here.
// Local frame: x to the right of the course, -z forward, so the driver sees the +z side. y = 0 is the foot of the arch.
// Its back says START: the way back begins under it (way-back.mjs).
export const BANNER = { low: 4.9, high: 6.5, band: .44 }, TOWER_M = .4;
const PLAIN = 0, CHECKERED = 1, CLOTH = 2, LETTER = 3, BALLAST = 4;
export const KIND = { PLAIN, CHECKERED, CLOTH, LETTER, BALLAST };

// Strokes of the letters on a field 4 wide and 7 high: [x0, y0, x1, y1] bars and [x0, y0, x1, y1, width] slants.
const LETTERS = {
  F: [[0, 0, 1, 7], [1, 6, 4, 7], [1, 3.1, 3.4, 4.1]], I: [[0, 0, 1, 7]], N: [[0, 0, 1, 7], [3.2, 0, 4.2, 7], [1, 7, 3.2, 0, 1.25]],
  S: [[0, 0, 4, 1], [3, 1, 4, 3], [0, 3, 4, 4], [0, 4, 1, 6], [0, 6, 4, 7]], H: [[0, 0, 1, 7], [3, 0, 4, 7], [1, 3, 3, 4]],
  T: [[0, 6, 4, 7], [1.5, 0, 2.5, 6]], A: [[0, 0, 1, 7], [3, 0, 4, 7], [1, 6, 3, 7], [1, 2.6, 3, 3.6]], R: [[0, 0, 1, 7], [1, 6, 4, 7], [3, 3.9, 4, 6], [1, 2.9, 4, 3.9], [1.9, 2.9, 3.75, 0, 1.25]],
};
const WIDE = { F: 4, I: 1, N: 4.2, S: 4, H: 4, T: 4, A: 4, R: 4 }, GAP = 1.15;

/** half: metres from the middle of the road to the middle of a tower. Returns { position, normal, kind, index }. */
export function arch(half) {
  const position = [], normal = [], kind = [], index = [];
  const quad = (a, b, c, d, k) => { // (counterclockwise from outside)
    const e = b.map((v, i) => v - a[i]), f = d.map((v, i) => v - a[i]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n), i = position.length / 3;
    position.push(...a, ...b, ...c, ...d); for (let j = 0; j < 4; j++) { normal.push(...n.map((v) => v / l)); kind.push(k); } index.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  const tube = (a, b, r, sides) => {
    const d = b.map((v, i) => v - a[i]), l = Math.hypot(...d), t = d.map((v) => v / l), s = Math.abs(t[1]) > .9 ? [1, 0, 0] : [0, 1, 0];
    const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], u = cross(t, s), ul = Math.hypot(...u), e = u.map((v) => v / ul), g = cross(t, e), from = position.length / 3;
    for (let i = 0; i < sides; i++) for (const p of [a, b]) { const w = i / sides * Math.PI * 2, n = e.map((v, k) => v * Math.cos(w) + g[k] * Math.sin(w)); position.push(...p.map((v, k) => v + n[k] * r)); normal.push(...n); kind.push(PLAIN); }
    for (let i = 0; i < sides; i++) { const p = from + i * 2, q = from + (i + 1) % sides * 2; index.push(p, q, q + 1, p, q + 1, p + 1); }
  };
  // a square truss from a to b along one axis, with its bays
  const truss = (at, along, from, to, bay) => {
    const other = [0, 1, 2].filter((k) => k !== along), h = TOWER_M / 2, corner = [[-h, -h], [h, -h], [h, h], [-h, h]].map(([p, q]) => (v) => { const c = [...at]; c[other[0]] += p; c[other[1]] += q; c[along] = v; return c; });
    for (const c of corner) tube(c(from), c(to), .026, 6);
    const n = Math.round((to - from) / bay);
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const v0 = from + (to - from) * i / n, v1 = from + (to - from) * (i + 1) / n, flip = (i + k) % 2; tube(corner[k](flip ? v1 : v0), corner[(k + 1) % 4](flip ? v0 : v1), .013, 3); }
  };
  const mid = (BANNER.low + BANNER.high) / 2, h = TOWER_M / 2;
  for (const side of [-1, 1]) {
    truss([side * half, 0, 0], 1, 0, BANNER.high, .6);
    const x0 = side * half - .5, x1 = side * half + .5, y = .42, z = .62;
    quad([x0, 0, z], [x1, 0, z], [x1, y, z], [x0, y, z], BALLAST); quad([x1, 0, -z], [x0, 0, -z], [x0, y, -z], [x1, y, -z], BALLAST);
    quad([x1, 0, z], [x1, 0, -z], [x1, y, -z], [x1, y, z], BALLAST); quad([x0, 0, -z], [x0, 0, z], [x0, y, z], [x0, y, -z], BALLAST); quad([x0, y, z], [x1, y, z], [x1, y, -z], [x0, y, -z], BALLAST);
  }
  truss([0, BANNER.high - h, 0], 0, -half + h, half - h, .8); truss([0, BANNER.low + h, 0], 0, -half + h, half - h, .8);
  // the banner on the front and the back: cloth between two checkered bands
  const w = half + h + .05, z = h + .05;
  for (const [y0, y1, k] of [[BANNER.low, BANNER.low + BANNER.band, CHECKERED], [BANNER.low + BANNER.band, BANNER.high - BANNER.band / 2, CLOTH], [BANNER.high - BANNER.band / 2, BANNER.high, CHECKERED]]) {
    quad([-w, y0, z], [w, y0, z], [w, y1, z], [-w, y1, z], k); quad([w, y0, -z], [-w, y0, -z], [-w, y1, -z], [w, y1, -z], k);
  }
  for (const [word, side] of [['FINISH', 1], ['START', -1]]) { // (side -1: the same, turned round)
    const text = [...word], unit = .74 / 7, total = text.reduce((sum, c) => sum + WIDE[c] + GAP, -GAP), low = mid + BANNER.band / 4 - .37;
    let x = -total / 2;
    for (const c of text) {
      const at = (p, q) => [(x + p) * unit * 1.25 * side, low + q * unit, (z + .05) * side];
      for (const [x0, y0, x1, y1, slant] of LETTERS[c]) slant ? quad(at(x1 - slant + .25, y1), at(x1 + .25, y1), at(x0 + slant - .25, y0), at(x0 - .25, y0), LETTER) : quad(at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1), LETTER);
      x += WIDE[c] + GAP;
    }
  }
  return { position, normal, kind, index };
}

/** A checkered line over the road. half: metres to each side; height(x, z): local ground. Returns { position, index }; its checks come from x and z. */
export function line(half, height, deep = 1.5) {
  const position = [], index = [], n = 10, m = 2;
  for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) { const x = -half + 2 * half * i / n, z = deep / 2 - deep * j / m; position.push(x, height(x, z), z); }
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + n + 1; index.push(a, a + 1, b + 1, a, b + 1, b); }
  return { position, index };
}
