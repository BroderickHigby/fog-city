// Alcatraz close detail: pure geometry (no three.js, no DOM) for the layer that draws the island
// at 50 to 900 m, from a boat or a drone. waterfront/art/alcatraz.js keeps the far island (one
// draw with the other landforms); these parts add what needs textures or motion:
//   cellhouse facades   recessed tall windows with steel sash and bars, pilasters, cornice
//   dock sign           the white panel on Building 64 ("Indians Welcome", United States Penitentiary)
//   tower lettering     the 1969 occupation words round the water tower tank
//   surf                a foam band where the bay meets the rock, all round the island
//   gulls and fog puffs placements
// Every builder returns plain arrays: position, normal, uv, color (0..1), index.
import { ALCATRAZ_FRAME, ALCATRAZ_SHORE, alcatrazGround, alcatrazShore, WATER_TOWER } from '../art/alcatraz.js';

const { toWorld, axis: [AX, AZ], across: [PX, PZ] } = ALCATRAZ_FRAME;
const toW = (n) => [AX * n[0] + PX * n[2], n[1], AZ * n[0] + PZ * n[2]];

/** A mesh under construction: island-frame quads in, world arrays out. */
export function meshData() {
  const d = { position: [], normal: [], uv: [], color: [], index: [] };
  const vert = ([u, y, v], n, [s, t], c) => {
    const [x, z] = toWorld(u, v);
    d.position.push(x, y, z); d.normal.push(...toW(n)); d.uv.push(s, t); d.color.push(...c);
    return d.position.length / 3 - 1;
  };
  /** Quad a, b, c, d (counter-clockwise seen from the side n faces), uv per corner, colour per corner. */
  d.quad = (pts, n, uvs, cols) => {
    const ids = pts.map((p, k) => vert(p, n, uvs[k], Array.isArray(cols[0]) ? cols[k] : cols));
    // Wind so the face looks along its world normal.
    const P = d.position, A = ids[0] * 3, B = ids[1] * 3, C = ids[2] * 3, nw = toW(n);
    const e1 = [P[B] - P[A], P[B + 1] - P[A + 1], P[B + 2] - P[A + 2]], e2 = [P[C] - P[A], P[C + 1] - P[A + 1], P[C + 2] - P[A + 2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    if (cr[0] * nw[0] + cr[1] * nw[1] + cr[2] * nw[2] >= 0) d.index.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
    else d.index.push(ids[0], ids[2], ids[1], ids[0], ids[3], ids[2]);
  };
  return d;
}

const WHITE = [1, 1, 1];

/**
 * One facade: a wall face of length `run` along the island direction `dir` (unit [du, dv]),
 * outward normal `out` ([nu, nv]), starting at island point `from` = [u, v]; bays of windows.
 * Writes the wall (world-scale uv for the concrete), the recessed glass (uv into one of four
 * window variants), the reveals and the pilasters. Returns nothing; fills wall and glass.
 */
function facade(wall, glass, lit, { from, dir, out, off, run, y0, y1, bays, win, storeys, pilaster = 1.1, seed = 1, cornice }) {
  const P = (s, y, d) => [from[0] + dir[0] * s + out[0] * (off + d), y, from[1] + dir[1] * s + out[1] * (off + d)];
  const N = [out[0], 0, out[1]], A = [dir[0], 0, dir[1]];
  const wuv = (s, y) => [(s + seed * 3.7) / 8, y / 8];
  const pitch = run / bays;
  let rnd = seed * 7919;
  const r = () => { rnd = (Math.imul(rnd, 1664525) + 1013904223) >>> 0; return rnd / 4294967296; };
  const tone = (y, under) => { const k = 1 - .4 * under; return [k, k * .99, k * .97]; };
  const wallQuad = (s0, ya, s1, yb, under = [0, 0]) =>
    wall.quad([P(s0, ya, 0), P(s1, ya, 0), P(s1, yb, 0), P(s0, yb, 0)], N, [wuv(s0, ya), wuv(s1, ya), wuv(s1, yb), wuv(s0, yb)],
      [tone(ya, under[0]), tone(ya, under[0]), tone(yb, under[1]), tone(yb, under[1])]);
  const reveal = (pa, pb, n, depth) => {
    const [sa, ya] = pa, [sb, yb] = pb;
    wall.quad([P(sa, ya, 0), P(sb, yb, 0), P(sb, yb, -depth), P(sa, ya, -depth)], n, [wuv(sa, ya), wuv(sb, yb), wuv(sb + depth, yb), wuv(sa + depth, ya)], [.78, .76, .72]);
  };
  const depth = .42;
  for (let b = 0; b < bays; b++) {
    const s0 = b * pitch, s1 = s0 + pitch, sc = s0 + pitch / 2, w0 = sc - win.w / 2, w1 = sc + win.w / 2;
    let yCursor = y0;
    for (let k = 0; k < storeys.length; k++) {
      const [sill, head] = storeys[k];
      // Wall below this window (darker under the previous window: rust and rain streaks).
      wallQuad(s0, yCursor, s1, sill, [k ? .35 : .15, 0]);
      wallQuad(s0, sill, w0, head); wallQuad(w1, sill, s1, head);
      reveal([w0, sill], [w0, head], A, depth);
      reveal([w1, head], [w1, sill], A.map((x) => -x), depth);
      reveal([w1, sill], [w0, sill], [0, 1, 0], depth);
      reveal([w0, head], [w1, head], [0, -1, 0], depth);
      // The glass, set back in the opening. Four variants; one in nine burns at night.
      const on = r() < .11, variant = on ? 3 : Math.floor(r() * 3);
      const g0 = variant / 4, g1 = g0 + .25, gv = Math.min(1, (head - sill) / 8.4);
      const target = on ? lit : glass;
      target.quad([P(w0, sill, -depth), P(w1, sill, -depth), P(w1, head, -depth), P(w0, head, -depth)], N,
        [[g0, 0], [g1, 0], [g1, gv], [g0, gv]], WHITE);
      yCursor = head;
    }
    wallQuad(s0, yCursor, s1, y1, [.2, 0]);
  }
  // Pilasters: shallow piers on every bay line, the full height of the wall.
  for (let b = 0; b <= bays; b++) {
    const s = b * pitch, h = pilaster / 2, p = .32;
    const sa = Math.max(0, s - h), sb = Math.min(run, s + h);
    wall.quad([P(sa, y0, p), P(sb, y0, p), P(sb, y1, p), P(sa, y1, p)], N, [wuv(sa, y0), wuv(sb, y0), wuv(sb, y1), wuv(sa, y1)], [1.04, 1.03, 1]);
    if (s > 0) wall.quad([P(sa, y0, 0), P(sa, y0, p), P(sa, y1, p), P(sa, y1, 0)], A.map((x) => -x), [wuv(sa, y0), wuv(sa + p, y0), wuv(sa + p, y1), wuv(sa, y1)], [.84, .83, .8]);
    if (s < run) wall.quad([P(sb, y0, p), P(sb, y0, 0), P(sb, y1, 0), P(sb, y1, p)], A, [wuv(sb, y0), wuv(sb + p, y0), wuv(sb + p, y1), wuv(sb, y1)], [.84, .83, .8]);
  }
  if (!cornice) return;
  // The cornice: a projecting band with a shadowed soffit, its top level with the landform wall.
  const [ca, cb, co] = cornice;
  wall.quad([P(-.5, ca, co), P(run + .5, ca, co), P(run + .5, cb, co), P(-.5, cb, co)], N, [wuv(0, ca), wuv(run, ca), wuv(run, cb), wuv(0, cb)], [1.02, 1.01, .98]);
  wall.quad([P(-.5, ca, 0), P(run + .5, ca, 0), P(run + .5, ca, co), P(-.5, ca, co)], [0, -1, 0], [wuv(0, ca), wuv(run, ca), wuv(run, ca + co), wuv(0, ca + co)], [.6, .58, .55]);
  wall.quad([P(-.5, cb, co), P(run + .5, cb, co), P(run + .5, cb, 0), P(-.5, cb, 0)], [0, 1, 0], [wuv(0, cb), wuv(run, cb), wuv(run, cb + co), wuv(0, cb + co)], [.9, .88, .85]);
}

/**
 * The cellhouse (1912) as the boat sees it: the two long cell-block fronts with 24 tall barred
 * windows each, and the three-storey administration end that faces the lighthouse.
 * Positions match the far block in alcatraz.js (centre u 18, 134 m by 46 m, wall top 54.5 m).
 */
export function cellhouseFacades() {
  const wall = meshData(), glass = meshData(), lit = meshData();
  const main = { y0: 39.4, y1: 53.3, bays: 24, win: { w: 2.6 }, storeys: [[43.6, 52.0]], cornice: [53.25, 54.65, .7] };
  facade(wall, glass, lit, { ...main, from: [85, 23], dir: [-1, 0], out: [0, 1], off: .72, run: 134, seed: 1 });
  facade(wall, glass, lit, { ...main, from: [-49, -23], dir: [1, 0], out: [0, -1], off: .72, run: 134, seed: 2 });
  const admin = { y0: 39.4, y1: 54.3, win: { w: 1.5 }, storeys: [[42.6, 45.0], [46.8, 49.2], [51.0, 53.4]], pilaster: .9, cornice: [54.25, 55.65, .6] };
  facade(wall, glass, lit, { ...admin, from: [-49, 23], dir: [-1, 0], out: [0, 1], off: .72, run: 16, bays: 4, seed: 3 });
  facade(wall, glass, lit, { ...admin, from: [-65, -23], dir: [1, 0], out: [0, -1], off: .72, run: 16, bays: 4, seed: 4 });
  facade(wall, glass, lit, { ...admin, from: [-65, 23.55], dir: [0, -1], out: [-1, 0], off: .72, run: 47.1, bays: 13, seed: 5 });
  return { wall, glass, lit };
}

/** The sign panel on Building 64 at the dock: box faces plus the painted front (uv 0..1). */
export const DOCK_SIGN = Object.freeze({ u: -21, v: 83.5, w: 7.4, d: 3.4, y0: 8.6, y1: 15.5 });
export function dockSign() {
  const body = meshData(), front = meshData();
  const { u, v, w, d, y0, y1 } = DOCK_SIGN, hw = w / 2, v0 = v - d / 2, v1 = v + d / 2;
  const c = [.93, .92, .88], uv = (a, b) => [[0, 0], [a, 0], [a, b], [0, b]];
  front.quad([[u - hw, y0, v1], [u + hw, y0, v1], [u + hw, y1, v1], [u - hw, y1, v1]], [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]], WHITE);
  body.quad([[u - hw, y0, v0], [u - hw, y0, v1], [u - hw, y1, v1], [u - hw, y1, v0]], [-1, 0, 0], uv(d / 8, (y1 - y0) / 8), c);
  body.quad([[u + hw, y0, v1], [u + hw, y0, v0], [u + hw, y1, v0], [u + hw, y1, v1]], [1, 0, 0], uv(d / 8, (y1 - y0) / 8), c);
  body.quad([[u - hw, y1, v1], [u + hw, y1, v1], [u + hw, y1, v0], [u - hw, y1, v0]], [0, 1, 0], uv(w / 8, d / 8), [.8, .79, .76]);
  return { body, front };
}

/**
 * The band round the water tower tank that carries the 1969 lettering: an open cylinder just
 * outside the tank. u runs once round (u = 0.5 faces the dock), v from the band's foot to its top.
 */
export function towerBand(segments = 48) {
  const d = meshData(), { u: wu, v: wv, tank, band } = WATER_TOWER;
  const base = alcatrazGround(wu, wv), r = tank + .09, y0 = base + band[0] + .15, y1 = base + band[1] - .1;
  // The dock lies west-north-west of the tower in the island frame; centre the words on it.
  const face = Math.atan2(100 - wv, -40 - wu);
  for (let k = 0; k < segments; k++) {
    const t0 = k / segments, t1 = (k + 1) / segments;
    const a0 = face + Math.PI - t0 * Math.PI * 2, a1 = face + Math.PI - t1 * Math.PI * 2, am = (a0 + a1) / 2;
    const p = (a, y) => [wu + r * Math.cos(a), y, wv + r * Math.sin(a)];
    d.quad([p(a0, y0), p(a1, y0), p(a1, y1), p(a0, y1)], [Math.cos(am), 0, Math.sin(am)], [[t0, 0], [t1, 0], [t1, 1], [t0, 1]], WHITE);
  }
  return d;
}

/**
 * Where the bay meets the rock: walk out along each shore normal to the first dry ground, then lay
 * a foam band from just under the rock to 6 to 13 m out. uv.x = metres along the shore, uv.y = 0 at
 * the rock and 1 at the outer edge; color.r = exposure (the west and south faces take the swell).
 */
export function surfBand() {
  const d = meshData(), S = ALCATRAZ_SHORE, n = S.length;
  let along = 0;
  const rows = [];
  for (let i = 0; i < n; i++) {
    const a = S[(i - 1 + n) % n], b = S[(i + 1) % n], p = S[i];
    let tu = b[0] - a[0], tv = b[1] - a[1];
    const l = Math.hypot(tu, tv); tu /= l; tv /= l;
    // Outward normal: the side where the shore distance falls.
    let nu = tv, nv = -tu;
    if (alcatrazShore(p[0] + nu * 3, p[1] + nv * 3) > alcatrazShore(p[0] - nu * 3, p[1] - nv * 3)) { nu = -nu; nv = -nv; }
    let t = -16;
    while (t < 14 && alcatrazGround(p[0] - nu * t, p[1] - nv * t) < .05) t += .5;   // t > 0 is inland
    const wet = [p[0] - nu * (t + 1.5), p[1] - nv * (t + 1.5)], line = [p[0] - nu * (t - .3), p[1] - nv * (t - .3)];
    const exposure = Math.max(0, Math.min(1, .35 + .65 * (-nv * .8 + Math.max(0, -nu) * .4)));
    const reach = 7 + 8 * exposure;
    const outer = [p[0] - nu * (t - reach), p[1] - nv * (t - reach)];
    if (i) along += Math.hypot(p[0] - S[i - 1][0], p[1] - S[i - 1][1]);
    rows.push({ wet, line, outer, along, exposure });
  }
  const total = along + Math.hypot(S[0][0] - S[n - 1][0], S[0][1] - S[n - 1][1]);
  const Y = .16;
  for (let i = 0; i < n; i++) {
    const A = rows[i], B = rows[(i + 1) % n], bAlong = i + 1 < n ? B.along : total;
    const ca = [A.exposure, 0, 0], cb = [B.exposure, 0, 0];
    // Under the rock to the waterline: solid wash (v < 0); waterline to the outer edge: v 0 to 1.
    d.quad([[A.wet[0], Y, A.wet[1]], [B.wet[0], Y, B.wet[1]], [B.line[0], Y, B.line[1]], [A.line[0], Y, A.line[1]]], [0, 1, 0],
      [[A.along, -.1], [bAlong, -.1], [bAlong, 0], [A.along, 0]], [ca, cb, cb, ca]);
    d.quad([[A.line[0], Y, A.line[1]], [B.line[0], Y, B.line[1]], [B.outer[0], Y, B.outer[1]], [A.outer[0], Y, A.outer[1]]], [0, 1, 0],
      [[A.along, 0], [bAlong, 0], [bAlong, 1], [A.along, 1]], [ca, cb, cb, ca]);
  }
  return d;
}

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

/**
 * Western gulls and Brandt's cormorants: circling birds (world centre x, z, height, radius, speed,
 * phase) and birds standing on the cliff tops and roof edges (world x, y, z, heading).
 */
export function seabirds(flying = 44, perched = 36) {
  const r = rng(41), fly = [], sit = [];
  for (let k = 0; k < flying; k++) {
    const u = -220 + 440 * r(), v = -120 + 240 * r(), [x, z] = toWorld(u, v);
    fly.push({ x, z, y: 18 + 70 * r() * r() + 12, radius: 14 + 60 * r(), speed: (.12 + .22 * r()) * (r() < .5 ? -1 : 1), phase: r() * Math.PI * 2, bob: r() * 6 });
  }
  let guard = 0;
  while (sit.length < perched && guard++ < 4000) {
    const u = -250 + 500 * r(), v = -110 + 220 * r(), d = alcatrazShore(u, v);
    if (d < 2 || d > 30) continue;
    const y = alcatrazGround(u, v);
    if (y < 3) continue;
    const [x, z] = toWorld(u, v);
    sit.push({ x, y: y + .15, z, heading: r() * Math.PI * 2 });
  }
  return { fly, sit };
}

/** Fog puffs ring the island on fog days: world x, z, base height, width, height, drift phase. */
export function fogRing(count = 26) {
  const r = rng(97), S = ALCATRAZ_SHORE, out = [];
  for (let k = 0; k < count; k++) {
    const p = S[Math.floor(k / count * S.length + r() * 3) % S.length];
    const len = Math.hypot(p[0], p[1] * 2.2) || 1, push = 18 + 55 * r();
    const u = p[0] + p[0] / len * push, v = p[1] + p[1] * 2.2 / len * push;
    const [x, z] = toWorld(u, v);
    out.push({ x, z, y: 6 + 14 * r(), w: 80 + 70 * r(), h: 34 + 26 * r(), phase: r() * Math.PI * 2 });
  }
  return out;
}
