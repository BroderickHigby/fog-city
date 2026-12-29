// The loose pieces inside one modeled group. A cafe row comes from the patio kit as a single mesh (tables,
// chairs, a heater), so struck as a whole it would tumble like one board. Parts that touch belong together
// (a chair's legs and seat), parts that do not are separate pieces, and a part that hangs in the air (a
// heater's hood) goes with the piece it hangs over. Pure: arrays in, triangle lists out.

const root = (p, i) => { while (p[i] !== i) i = p[i] = p[p[i]]; return i; };

/**
 * meshes: [{ position: Float32Array (x, y, z), index: array or null }], all in the group's own frame.
 * Returns [{ box: [x0, y0, z0, x1, y1, z1], share (of the group's bulk), triangles: [index list per mesh] }],
 * left to right; a single entry when nothing comes apart.
 */
export function splitPieces(meshes, { gap = 0.004, most = 24 } = {}) {
  const boxes = [], owner = [];
  for (const { position, index } of meshes) {
    const n = position.length / 3, p = new Int32Array(n).map((_, i) => i), at = new Map();
    // (a seam doubles its vertices: same place, same piece)
    for (let i = 0; i < n; i++) {
      const key = Math.round(position[i * 3] * 1000) + ',' + Math.round(position[i * 3 + 1] * 1000) + ',' + Math.round(position[i * 3 + 2] * 1000);
      const other = at.get(key);
      if (other === undefined) at.set(key, i); else p[root(p, i)] = root(p, other);
    }
    const count = index?.length ?? n, vertex = (k) => (index ? index[k] : k);
    for (let k = 0; k < count; k += 3) { const a = root(p, vertex(k)); p[root(p, vertex(k + 1))] = a; p[root(p, vertex(k + 2))] = a; }
    const ids = new Map(), of = new Int32Array(count / 3);
    for (let k = 0; k < count; k++) {
      const v = vertex(k), r = root(p, v);
      let id = ids.get(r);
      if (id === undefined) { ids.set(r, id = boxes.length); boxes.push([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity, 0]); }
      const b = boxes[id];
      for (let a = 0; a < 3; a++) { const q = position[v * 3 + a]; b[a] = Math.min(b[a], q); b[a + 3] = Math.max(b[a + 3], q); }
      b[6]++;
      if (k % 3 === 0) of[k / 3] = id;
    }
    owner.push(of);
  }
  const p = boxes.map((_, i) => i);
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a[0] - gap <= b[3] && b[0] - gap <= a[3] && a[1] - gap <= b[4] && b[1] - gap <= a[4] && a[2] - gap <= b[5] && b[2] - gap <= a[5]) p[root(p, i)] = root(p, j);
  }
  const gather = () => {
    const out = new Map();
    boxes.forEach((b, i) => {
      const r = root(p, i), g = out.get(r);
      if (!g) out.set(r, [...b]);
      else { for (let a = 0; a < 3; a++) { g[a] = Math.min(g[a], b[a]); g[a + 3] = Math.max(g[a + 3], b[a + 3]); } g[6] += b[6]; }
    });
    return out;
  };
  // What hangs in the air goes with the standing piece nearest under it.
  let groups = gather();
  const ground = Math.min(...boxes.map((b) => b[1]));
  const standing = [...groups].filter(([, b]) => b[1] < ground + 0.08);
  for (const [r, b] of groups) {
    if (b[1] < ground + 0.08 || !standing.length) continue;
    const cx = (b[0] + b[3]) / 2, cz = (b[2] + b[5]) / 2;
    const away = ([, s]) => Math.hypot(Math.max(s[0] - cx, 0, cx - s[3]), Math.max(s[2] - cz, 0, cz - s[5]));
    p[root(p, r)] = root(p, standing.reduce((a, s) => (away(s) < away(a) ? s : a))[0]);
  }
  groups = gather();
  const list = [...groups].sort((a, b) => a[1][0] - b[1][0] || a[1][2] - b[1][2]);
  const whole = list.length < 2 || list.length > most;
  const slot = new Map(whole ? [] : list.map(([r], i) => [r, i]));
  const bulk = (b) => Math.max(0.02, (b[3] - b[0]) * (b[4] - b[1]) * (b[5] - b[2]));
  const all = list.reduce((s, [, b]) => s + bulk(b), 0), corners = list.reduce((s, [, b]) => s + b[6], 0);
  const box = (b) => b.slice(0, 6);
  const pieces = whole
    ? [{ box: list.reduce((g, [, b]) => [0, 1, 2].map((a) => Math.min(g[a], b[a])).concat([3, 4, 5].map((a) => Math.max(g[a], b[a]))), [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]), share: 1, triangles: meshes.map(() => []) }]
    : list.map(([, b]) => ({ box: box(b), share: (bulk(b) / all + b[6] / corners) / 2, triangles: meshes.map(() => []) }));
  owner.forEach((of, m) => of.forEach((id, t) => {
    const to = pieces[whole ? 0 : slot.get(root(p, id))].triangles[m], { index } = meshes[m];
    for (let k = 0; k < 3; k++) to.push(index ? index[t * 3 + k] : t * 3 + k);
  }));
  return pieces;
}
