// A pen for insides drawn in code: triangles with a surface each, and the light of day and evening in every corner.
// Pure numbers, so Node can test them; drawn.js makes the surfaces.
const WHITE = [1, 1, 1];
/** A color as the light sees it. */
export const hex = (h) => [(h >> 16) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255].map((c) => c ** 2.2);

/**
 * The light in a room from its windows ({ at: [u, y, v], out: unit vector, area }) and its lamps ({ at, size }), both lists by room.
 * `sunk`: what a corner far from all of them still gets, by room.
 */
export const roomLight = ({ windows, lamps, sunk }) => (room, [u, y, v], [nu, ny, nv]) => {
  let sky = 0, lamp = 0;
  for (const { at, out, area } of windows[room] ?? []) {
    const du = at[0] - u, dy = at[1] - y, dv = at[2] - v, d2 = du * du + dy * dy + dv * dv + .05, d = Math.sqrt(d2);
    const here = (du * nu + dy * ny + dv * nv) / d * .8 + .2, there = (du * out[0] + dy * out[1] + dv * out[2]) / d;
    if (here > 0 && there > 0) sky += (area * here * there) / (Math.PI * d2 + area);
  }
  for (const l of lamps[room] ?? []) {
    const du = l.at[0] - u, dy = l.at[1] - y, dv = l.at[2] - v, d2 = du * du + dy * dy + dv * dv, cos = (du * nu + dy * ny + dv * nv) / Math.sqrt(d2 + .01);
    lamp += ((l.size ?? 1) * (.45 + .55 * cos)) / (1 + d2 * .16);
  }
  const base = sunk[room] + .05 * ny, day = Math.min(.8, sky * 1.35), night = .13 + Math.min(.85, lamp * .62), l = Math.min(1, lamp);
  return [base * 1.04 + day * .98 + .1 * l, base * .97 + day * 1 + .08 * l, base * .86 + day * 1.03 + .05 * l, night * 1.08, night * .82, night * .56];
};

/**
 * `light(room, point, normal)` gives [day r, g, b, evening r, g, b]; `shade(point, normal)` darkens both (0 to 1).
 * `set({ mat, tint, room, bright })` picks what the next faces are made of; `bright` is for lamps and panes: their own light, or
 * [by day, in the evening].
 */
export function createPen({ light, shade = () => 1, start = '' }) {
  const parts = {};
  let mat = 'plain', tint = WHITE, room = start, T = null, bright = null;
  const set = (o) => { ({ mat = mat, tint = tint, room = room, bright = null } = o); };
  const part = () => (parts[mat] ??= { position: [], uv: [], day: [], night: [] });
  function corner(p, n, uv) {
    const at = T ? T.point(p) : p, dir = T ? T.turn(n) : n, to = part();
    to.position.push(...at); to.uv.push(...uv);
    if (bright !== null) { const [day, night] = [bright].flat(); to.day.push(...tint.map((c) => c * day)); to.night.push(...tint.map((c) => c * (night ?? day))); return; }
    const l = light(room, at, dir), k = T ? 1 : shade(at, dir);
    to.day.push(tint[0] * l[0] * k, tint[1] * l[1] * k, tint[2] * l[2] * k); to.night.push(tint[0] * l[3] * k, tint[1] * l[4] * k, tint[2] * l[5] * k);
  }
  /** Four corners (in order round the face), seen from the side `n` points to; cut in cells for the light. */
  function quad(a, b, c, d, n, { cell = 1e9, uv = null, size = 1 } = {}) {
    const mix = (p, q, t) => p.map((x, i) => x + (q[i] - x) * t), len = (p, q) => Math.hypot(...p.map((x, i) => x - q[i]));
    const nx = Math.max(1, Math.ceil(Math.max(len(a, b), len(d, c)) / cell)), ny = Math.max(1, Math.ceil(Math.max(len(a, d), len(b, c)) / cell));
    const e1 = b.map((x, i) => x - a[i]), e2 = d.map((x, i) => x - a[i]), e3 = c.map((x, i) => x - a[i]);
    const side = (p, q) => (p[1] * q[2] - p[2] * q[1]) * n[0] + (p[2] * q[0] - p[0] * q[2]) * n[1] + (p[0] * q[1] - p[1] * q[0]) * n[2];
    const flip = side(e1, e3) + side(e3, e2) < 0;
    const at = (i, j) => mix(mix(a, b, i / nx), mix(d, c, i / nx), j / ny);
    const map = (p, i, j) => (uv ? [uv[0] + (uv[2] - uv[0]) * (i / nx), uv[1] + (uv[3] - uv[1]) * (j / ny)] : Math.abs(n[1]) > .6 ? [p[0] / size, p[2] / size] : [(Math.abs(n[0]) > .7 ? p[2] : p[0]) / size, p[1] / size]);
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const q = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([k, m]) => { const p = at(k, m); return [p, map(p, k, m)]; });
      for (const t of flip ? [[0, 2, 1], [0, 3, 2]] : [[0, 1, 2], [0, 2, 3]]) for (const k of t) corner(q[k][0], n, q[k][1]);
    }
  }
  const flat = (u0, v0, u1, v1, y, up, o) => quad([u0, y, v0], [u1, y, v0], [u1, y, v1], [u0, y, v1], [0, up, 0], o);
  /** A box from its middle and half sizes; `skip` names faces nobody sees (x X y Y z Z). */
  function box(u, y, v, a, h, b, skip = '', o) {
    const p = (i, j, k) => [u + i * a, y + j * h, v + k * b];
    if (!skip.includes('X')) quad(p(1, -1, -1), p(1, -1, 1), p(1, 1, 1), p(1, 1, -1), [1, 0, 0], o);
    if (!skip.includes('x')) quad(p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1), [-1, 0, 0], o);
    if (!skip.includes('Y')) quad(p(-1, 1, -1), p(1, 1, -1), p(1, 1, 1), p(-1, 1, 1), [0, 1, 0], o);
    if (!skip.includes('y')) quad(p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1), [0, -1, 0], o);
    if (!skip.includes('Z')) quad(p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1), [0, 0, 1], o);
    if (!skip.includes('z')) quad(p(-1, -1, -1), p(1, -1, -1), p(1, 1, -1), p(-1, 1, -1), [0, 0, -1], o);
  }
  /** Turned on a lathe: [[radius, height], ...] from the bottom up. */
  function lathe(u, v, profile, n = 10, pleat = 0) {
    for (let k = 1; k < profile.length; k++) for (let i = 0; i < n; i++) {
      const [r0, y0] = profile[k - 1], [r1, y1] = profile[k], a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832, m = (a + b) / 2, l = Math.hypot(r1 - r0, y1 - y0) || 1;
      const fold = (j) => 1 + (j % 2 ? pleat : -pleat), p = (r, t, y, j) => [u + r * fold(j) * Math.cos(t), y, v + r * fold(j) * Math.sin(t)], nr = (y1 - y0) / l, ny = (r0 - r1) / l, N = [Math.cos(m) * nr, ny, Math.sin(m) * nr];
      if (r0 < 1e-4) tri(p(r1, a, y1, i), p(r1, b, y1, i + 1), p(0, a, y0, 0), N); else if (r1 < 1e-4) tri(p(r0, a, y0, i), p(r0, b, y0, i + 1), p(0, a, y1, 0), N);
      else quad(p(r0, a, y0, i), p(r0, b, y0, i + 1), p(r1, b, y1, i + 1), p(r1, a, y1, i), N);
    }
  }
  function tri(a, b, c, n) {
    const e = b.map((x, i) => x - a[i]), f = c.map((x, i) => x - a[i]), s = (e[1] * f[2] - e[2] * f[1]) * n[0] + (e[2] * f[0] - e[0] * f[2]) * n[1] + (e[0] * f[1] - e[1] * f[0]) * n[2];
    for (const p of s < 0 ? [a, c, b] : [a, b, c]) corner(p, n, [p[0], p[2]]);
  }
  /** A square bar from a to b. */
  function bar(a, b, w, h = w) {
    const d = b.map((x, i) => x - a[i]), l = Math.hypot(...d), e = d.map((x) => x / l), s = Math.abs(e[1]) > .95 ? [1, 0, 0] : [-e[2], 0, e[0]].map((x) => x / Math.hypot(e[0], e[2]));
    const t = [e[1] * s[2] - e[2] * s[1], e[2] * s[0] - e[0] * s[2], e[0] * s[1] - e[1] * s[0]], p = (o, i, j) => o.map((x, k) => x + (s[k] * i * w) / 2 + (t[k] * j * h) / 2);
    for (const [i, j, k, m, n] of [[1, -1, 1, 1, s], [-1, -1, -1, 1, s.map((x) => -x)], [-1, 1, 1, 1, t], [-1, -1, 1, -1, t.map((x) => -x)]]) quad(p(a, i, j), p(a, k, m), p(b, k, m), p(b, i, j), n);
  }
  /** `draw` with everything moved to [u, v] on `floor` and turned (radians, 0 looks along -v); one in another adds up. */
  function place({ at: [u, v], turn = 0, floor = 0 }, draw) {
    const c = Math.cos(turn), s = Math.sin(turn), was = T, here = { point: ([x, y, z]) => [u + x * c - z * s, floor + y, v + x * s + z * c], turn: ([x, y, z]) => [x * c - z * s, y, x * s + z * c] };
    T = was ? { point: (p) => was.point(here.point(p)), turn: (n) => was.turn(here.turn(n)) } : here;
    draw(); T = was;
  }
  function disc(u, v, r, y, n = 8, up = 1) { for (let k = 0; k < n; k++) { const a = (k / n) * 6.2832, b = ((k + 1) / n) * 6.2832; tri([u, y, v], [u + r * Math.cos(a), y, v + r * Math.sin(a)], [u + r * Math.cos(b), y, v + r * Math.sin(b)], [0, up, 0]); } }
  /** The numbers as they go to the graphics card, a part at a time. */
  function* packed() {
    const out = {};
    for (const [name, p] of Object.entries(parts)) { out[name] = {}; for (const [k, a] of Object.entries(p)) { out[name][k] = new Float32Array(a); yield; } }
    return out;
  }
  return { set, corner, quad, flat, box, lathe, tri, bar, disc, place, packed };
}
