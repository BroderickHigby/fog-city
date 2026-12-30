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

const across = (b, c, x, z) => { const L = Math.hypot(c[0] - b[0], c[1] - b[1]), dx = (c[0] - b[0]) / L, dz = (c[1] - b[1]) / L; return { L, along: (x - b[0]) * dx + (z - b[1]) * dz, off: (z - b[1]) * dx - (x - b[0]) * dz }; };
/** Edges with nothing on them, looked at every half metre: no barrier of any line within a metre, and no other line's road
 *  going on beside it. Left out: flat ramps at the toll plaza and their mouths, and where a line runs out into a street or a city road
 *  (`plan`: street, join). Returns the pieces, from station i to the next. */
export function openEdges(lines, plan) {
  const open = [];
  for (const line of lines) {
    const p = plan.get(line.id), n = line.at.length; if (p.ground) continue;
    const loose = i => p.street && (p.street === 'end' ? n - 1 - i : i) < 6 || p.join && (p.join === 'end' ? n - 1 - i : i) < 10;
    for (let i = 0; i < n - 1; i++) {
      if (loose(i) || loose(i + 1)) continue;
      const a = line.at[i], b = line.at[i + 1], L = len(a, b), dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L;
      const near = []; for (const l of lines) for (let k = 0; k < l.at.length - 1; k++) { const q = l.at[k]; if (Math.abs(q[2] - a[2]) < 1.6 && Math.abs(q[0] - a[0]) + Math.abs(q[1] - a[1]) < 45) near.push([l, q, l.at[k + 1], l.at[k - 1], l.at[k + 2]]); }
      for (const side of [-1, 1]) for (let t = .05; t < 1; t += .1) {
        const half = mix(side < 0 ? a[3] : a[4], side < 0 ? b[3] : b[4], t), spot = o => [mix(a[0], b[0], t) - dz * side * o, mix(a[1], b[1], t) + dx * side * o], edge = spot(half), out = spot(half + .5);
        const held = near.some(([l, q, r, before, after]) => {
          const e = across(q, r, ...edge), on = across(q, r, ...out);
          const at = (c, v) => mix(q[v], r[v], Math.min(1, Math.max(0, c.along / c.L)));
          // (at a bend the pieces of one barrier meet a little beside their ends)
          for (const [flag, w] of [[1, -at(e, 3)], [2, at(e, 4)]]) if (q[9] & r[9] & flag && Math.abs(e.off - w) < 1 && e.along > (before?.[9] & flag ? -.5 : 0) && e.along < e.L + (after?.[9] & flag ? .5 : 0)) return true;
          const mouth = plan.get(l.id).ground ? 6 : 0; // (the flat ramps at the toll plaza open into the road)
          return l !== line && on.along > -.3 - mouth && on.along < on.L + .3 + mouth && on.off < at(on, 4) + mouth && on.off > -at(on, 3) - mouth;
        });
        if (!held) { open.push({ line: line.id, i, side }); break; }
      }
    }
  }
  return open;
}
