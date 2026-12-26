// FOG CITY on the plate of a car some metres away, as flat dark bars in place of a picture: they join the car's one shape
// (one-shape.js), so they cost no draw and stay sharp. Pure: no three.js.
const T = .26, S = .17; // the width of an upright bar and the height of a level one, in a letter's box
const BARS = Object.freeze({ // [x0, y0, x1, y1] in the letter's box, y up
  F: [[0, 0, T, 1], [T, 1 - S, 1, 1], [T, .44, .82, .44 + S]],
  O: [[0, 0, T, 1], [1 - T, 0, 1, 1], [T, 0, 1 - T, S], [T, 1 - S, 1 - T, 1]],
  G: [[0, 0, T, 1], [T, 0, 1, S], [T, 1 - S, 1, 1], [1 - T, S, 1, .52], [.52, .52 - S, 1 - T, .52]],
  C: [[0, 0, T, 1], [T, 0, 1, S], [T, 1 - S, 1, 1]],
  I: [[0, 0, T, 1]],
  T: [[.5 - T / 2, 0, .5 + T / 2, 1 - S], [0, 1 - S, 1, 1]],
  Y: [[0, .5, T, 1], [1 - T, .5, 1, 1], [0, .5 - S, 1, .5], [.5 - T / 2, 0, .5 + T / 2, .5 - S]],
});
const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], unit = (v) => { const long = Math.hypot(...v); return v.map((x) => x / long); };
/** A plate's corners from the lower left round, as one sees it, from its `points` in any order and the way it looks (`normal`). */
export function plateCorners(points, normal) {
  const n = unit(normal), right = unit(cross([0, 1, 0], n)), up = cross(n, right), middle = [0, 1, 2].map((i) => points.reduce((sum, p) => sum + p[i], 0) / points.length);
  const half = (way) => Math.max(...points.map((p) => Math.abs(p.reduce((sum, v, i) => sum + (v - middle[i]) * way[i], 0)))), w = half(right), h = half(up);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => middle.map((v, i) => v + right[i] * w * x + up[i] * h * y));
}

const wide = (letter) => (letter === 'I' ? T : letter === ' ' ? .55 : 1), GAP = .3;

/**
 * `corners`: the plate's four corners [x, y, z], from the lower left round to the upper left as one sees it. Returns
 * { position, normal, index }: the letters `off` metres before the plate, in its middle part.
 */
export function plateLetters(corners, text = 'FOG CITY', { from = .09, to = .91, low = .2, high = .74, off = .004 } = {}) {
  const [a, b, c, d] = corners, minus = (p, q) => p.map((v, i) => v - q[i]), right = minus(b, a), up = minus(d, a);
  const n = [right[1] * up[2] - right[2] * up[1], right[2] * up[0] - right[0] * up[2], right[0] * up[1] - right[1] * up[0]], long = Math.hypot(...n), normal = n.map((v) => v / long);
  const at = (u, v) => a.map((_, i) => (a[i] * (1 - u) + b[i] * u) * (1 - v) + (d[i] * (1 - u) + c[i] * u) * v + normal[i] * off);
  const all = [...text], total = all.reduce((sum, letter) => sum + wide(letter), 0) + GAP * (all.length - 1), scale = (to - from) / total;
  const position = [], turn = [], index = []; let x = 0;
  for (const letter of all) {
    for (const [x0, y0, x1, y1] of BARS[letter] ?? []) {
      const base = position.length / 3;
      for (const [u, v] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) { position.push(...at(from + (x + u) * scale, low + v * (high - low))); turn.push(...normal); }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    x += wide(letter) + GAP;
  }
  return { position: Float32Array.from(position), normal: Float32Array.from(turn), index };
}
