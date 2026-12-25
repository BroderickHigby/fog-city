// Lines of stations: [{ x, z, s }], every STEP metres.
export const STEP = 5;
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

export function joined(edges, ids) {
  const out = [];
  for (const id of ids) for (const p of edges.get(id).points) if (!out.length || dist(out.at(-1), p) > .01) out.push([p[0], p[1]]);
  return out;
}

export function lengths(points) {
  const s = [0];
  for (let i = 1; i < points.length; i++) s.push(s[i - 1] + dist(points[i - 1], points[i]));
  return s;
}

/** A point every `step` metres (the last one at the end of the line). */
export function resample(points, step = STEP) {
  const s = lengths(points), total = s.at(-1), n = Math.max(1, Math.round(total / step)), out = [];
  for (let k = 0, i = 1; k <= n; k++) {
    const at = total * k / n;
    while (i < points.length - 1 && s[i] < at) i++;
    const t = (at - s[i - 1]) / (s[i] - s[i - 1] || 1), a = points[i - 1], b = points[i];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

/** Round the corners of a surveyed line: each point the mean of those within `reach` metres; the ends stay. */
export function rounded(points, reach = 20) {
  const fine = resample(points, 1), n = fine.length;
  const sum = [[0, 0]]; for (const p of fine) sum.push([sum.at(-1)[0] + p[0], sum.at(-1)[1] + p[1]]);
  return fine.map((_, i) => {
    const r = Math.min(reach, i, n - 1 - i), a = sum[i - r], b = sum[i + r + 1];
    return [(b[0] - a[0]) / (2 * r + 1), (b[1] - a[1]) / (2 * r + 1)];
  });
}

/** Height at s of straight grades between `pvi`, joined by vertical curves `curve` metres long. */
export function profileAt(pvi, s, curve = 60) {
  const line = v => {
    let i = 1; while (i < pvi.length - 1 && pvi[i][0] < v) i++;
    const [a, ya] = pvi[i - 1], [b, yb] = pvi[i];
    return ya + (yb - ya) * (v - a) / (b - a);
  };
  // (the mean of a broken line over a window is a parabola at each break)
  let y = 0; const n = 24;
  for (let i = 0; i < n; i++) y += line(s + curve * ((i + .5) / n - .5));
  return y / n;
}

/** Nearest place on a line of stations: { d, i, t, side (+ right of travel) }. */
export function nearest(points, x, z) {
  let best = { d: Infinity };
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i], b = points[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)), d = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
    if (d < best.d) best = { d, i, t, side: Math.sign((x - a[0]) * -dz + (z - a[1]) * dx) || 1, end: (i === 0 && t === 0) || (i === points.length - 2 && t === 1) };
  }
  return best;
}
/** Unit direction of travel at station i. */
export function heading(points, i) {
  const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)], l = dist(a, b) || 1;
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
}
export const smooth = v => { const t = Math.max(0, Math.min(1, v)); return t * t * (3 - 2 * t); };
