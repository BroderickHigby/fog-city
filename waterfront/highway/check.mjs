// What a real road must pass: how steep, how smooth, and how much room where roads cross.
const cross = (a, b, c, d) => {
  const rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1], q = rx * sz - rz * sx;
  if (!q) return null;
  const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / q, u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / q;
  return t >= 0 && t < 1 && u >= 0 && u < 1 ? [t, u] : null;
};
const mix = (a, b, t) => a + (b - a) * t;
const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Steepest grade and sharpest change of grade (over 10 m) of a line. */
export function shape(line) {
  let steep = 0, bend = 0, at = null, atBend = null, s = 0;
  const p = line.at, grade = i => (p[i][2] - p[i - 1][2]) / len(p[i - 1], p[i]);
  for (let i = 1; i < p.length; i++) {
    s += len(p[i - 1], p[i]);
    if (Math.abs(grade(i)) > steep) { steep = Math.abs(grade(i)); at = Math.round(s); }
    if (i > 1 && Math.abs(grade(i) - grade(i - 1)) > bend) { bend = Math.abs(grade(i) - grade(i - 1)); atBend = Math.round(s); }
  }
  return { steep, at, bend, atBend, length: s };
}

/** Every place where two highway lines cross: how far apart they are in height. */
export function lineCrossings(lines) {
  const out = [];
  for (let a = 0; a < lines.length; a++) for (let b = a + 1; b < lines.length; b++) {
    const A = lines[a].at, B = lines[b].at;
    for (let i = 1; i < A.length; i++) for (let k = 1; k < B.length; k++) {
      const c = cross(A[i - 1], A[i], B[k - 1], B[k]); if (!c) continue;
      const ya = mix(A[i - 1][2], A[i][2], c[0]), yb = mix(B[k - 1][2], B[k][2], c[1]);
      out.push({ a: lines[a].id, b: lines[b].id, x: mix(A[i - 1][0], A[i][0], c[0]), z: mix(A[i - 1][1], A[i][1], c[0]), over: ya - yb, kinds: [A[i][8], B[k][8]] });
    }
  }
  return out;
}

/** Every place where a street crosses the highway: the highway's height over the street's. */
export function streetCrossings(lines, edges, ground) {
  const out = [];
  for (const e of edges) for (const { id, at: A } of lines) for (let i = 1; i < A.length; i++) for (let k = 1; k < e.points.length; k++) {
    const c = cross(A[i - 1], A[i], e.points[k - 1], e.points[k]); if (!c) continue;
    const x = mix(A[i - 1][0], A[i][0], c[0]), z = mix(A[i - 1][1], A[i][1], c[0]), y = mix(A[i - 1][2], A[i][2], c[0]);
    out.push({ line: id, i, street: e.id, name: e.name, x, z, y, kind: A[i][8], over: y - ground(x, z) });
  }
  return out;
}
