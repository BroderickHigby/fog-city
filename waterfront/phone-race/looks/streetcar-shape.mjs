// The historic streetcar of The Embarcadero for the phone race: the full game's own model (waterfront/streetcar/model.js) as
// one shape, its overhead wire on poles, and its slow way up and down its track. Pure: no DOM, no clock.
import { buildCarParts, DOORS, LIVERY } from '../../streetcar/model.js';
import { LAYOUT, SPEC } from '../../streetcar/layout.mjs';

export const PAINT = 0, GLASS = 1, METAL = 2, LAMP = 3, SIGN = 4, BODY = 5, STRIPE = 6; // (BODY and STRIPE: each car has its own colors)
const same = (r, g, b, c) => Math.abs(r - c[0]) + Math.abs(g - c[1]) + Math.abs(b - c[2]) < 1e-3;

/** { position, normal, color, kind, index }: corners that are alike are stored once. */
export function joined(parts) {
  const out = { position: [], normal: [], color: [], kind: [], index: [] }, known = new Map();
  for (const { p, n, c, kind } of parts) for (let i = 0; i < p.length; i += 3) {
    const k = kind(c[i], c[i + 1], c[i + 2]), key = [p[i], p[i + 1], p[i + 2], n[i] * 40, n[i + 1] * 40, n[i + 2] * 40].map((v, j) => Math.round(j < 3 ? v * 500 : v)).join() + [k, c[i], c[i + 1], c[i + 2]].map((v) => Math.round(v * 99)).join();
    let at = known.get(key);
    if (at === undefined) {
      known.set(key, at = out.kind.length); out.kind.push(k);
      for (let d = 0; d < 3; d++) { out.position.push(p[i + d]); out.normal.push(n[i + d]); out.color.push(Math.min(1, Math.sqrt(c[i + d]))); }
    }
    out.index.push(at);
  }
  return out;
}

export function carShape() {
  const parts = buildCarParts(), all = [], leaf = { p: parts.door.p, n: parts.door.n, c: parts.door.c };
  const painted = (r, g, b) => (same(r, g, b, LIVERY.green) || same(r, g, b, LIVERY.skirt) ? BODY : same(r, g, b, LIVERY.stripe) ? STRIPE : same(r, g, b, LIVERY.leafGlass) ? GLASS : PAINT);
  const light = parts.paint.c.slice(); // (a cream roof, as in the photos)
  for (let i = 0; i < light.length; i += 3) if (same(light[i], light[i + 1], light[i + 2], LIVERY.roof)) LIVERY.cream.forEach((v, d) => { light[i + d] = v * .92; });
  all.push({ ...parts.paint, c: light, kind: painted }, { ...parts.glass, kind: () => GLASS }, { ...parts.metal, kind: () => METAL }, { ...parts.lights, kind: () => LAMP });
  for (const [z0, z1, side] of DOORS) for (const [z, way] of [[z0, 1], [z1, -1]]) { // (closed: two leaves meet in the middle)
    const p = [], n = [], c = [];
    for (let i = 0; i < leaf.p.length; i += 9) for (const j of way > 0 ? [0, 3, 6] : [0, 6, 3]) { p.push(side * (SPEC.car.width / 2 - .045) + leaf.p[i + j], leaf.p[i + j + 1], z + way * leaf.p[i + j + 2]); n.push(leaf.n[i + j], leaf.n[i + j + 1], way * leaf.n[i + j + 2]); c.push(...leaf.c.slice(i + j, i + j + 3)); }
    all.push({ p, n, c, kind: painted });
  }
  const [w, h] = parts.signSize, y0 = parts.signY - h / 2, y1 = parts.signY + h / 2;
  for (const end of [-1, 1]) { // the sign: its color says where on the picture a corner lies (squared: `joined` takes the root)
    const at = (u, v) => ({ q: [end * (u - .5) * w, v ? y1 : y0, end * (parts.signZ + .01)], uv: [u, v, 0] }), list = [at(0, 0), at(1, 0), at(1, 1), at(0, 0), at(1, 1), at(0, 1)];
    all.push({ p: list.flatMap(({ q }) => q), n: list.flatMap(() => [0, 0, end]), c: list.flatMap(({ uv }) => uv), kind: () => SIGN });
  }
  return joined(all);
}

/** Where a track runs beside the race: { x, z, heading } at metre `a` of the race and `d` metres to its right. */
export function beside(points, a, d) {
  const at = Math.max(0, Math.min(points.length - 1.001, a / 5)), i = Math.floor(at), t = at - i, p = points[i], q = points[i + 1], heading = p[3] + Math.atan2(Math.sin(q[3] - p[3]), Math.cos(q[3] - p[3])) * t;
  return { x: p[0] + (q[0] - p[0]) * t + Math.cos(heading) * d, z: p[1] + (q[1] - p[1]) * t + Math.sin(heading) * d, heading };
}

const DWELL = 14, ACCEL = .9;
/** A car that goes from metre a to metre b, waits, changes ends and comes back: { a, way, speed } after `t` seconds. */
export function shuttle({ from, to, speed, start }, t) {
  const way = Math.abs(to - from), ramp = speed / ACCEL, run = way / speed + ramp, all = 2 * (run + DWELL), now = (((t + start) % all) + all) % all, back = now >= run + DWELL, u = Math.min(run, now - (back ? run + DWELL : 0));
  const gone = u < ramp ? ACCEL * u * u / 2 : u > run - ramp ? way - ACCEL * (run - u) ** 2 / 2 : speed * (u - ramp / 2), dir = Math.sign(to - from) * (back ? -1 : 1);
  return { a: (back ? to : from) + dir * gone, way: dir, speed: u >= run ? 0 : ACCEL * Math.min(u, run - u, ramp) };
}

/** The two tracks and their cars. The race starts at metre 60: one car comes toward the grid, the other leads the way. */
export const CARS = [
  { d: LAYOUT.sb, from: 352, to: 104, speed: 6.5, start: 9, body: '#55a57c', stripe: '#d8822f' },
  { d: LAYOUT.nb, from: 128, to: 300, speed: 5.5, start: 4, body: '#9dbbaa', stripe: '#a5261d' },
];

/** The wire over both tracks and the poles with their arms, as { p, n, c, kind }. place(a, d): { x, z, y, heading }. */
export function wireParts(place) {
  const p = [], n = [], c = [], DARK = [.012, .013, .014], POLE = [.035, .085, .10];
  const stick = (a, b, r, sides, color, r2 = r) => {
    const u = [0, 1, 2].map((d) => b[d] - a[d]), l = Math.hypot(...u), e = Math.abs(u[1]) < l * .9 ? [0, 1, 0] : [1, 0, 0], cross = (s, t) => [s[1] * t[2] - s[2] * t[1], s[2] * t[0] - s[0] * t[2], s[0] * t[1] - s[1] * t[0]], unit = (v) => { const s = Math.hypot(...v); return v.map((w) => w / s); };
    const v = unit(cross(u, e)), w = unit(cross(u, v)), ring = (k) => { const t = k / sides * 2 * Math.PI; return [0, 1, 2].map((d) => v[d] * Math.cos(t) + w[d] * Math.sin(t)); };
    for (let k = 0; k < sides; k++) { const s = ring(k), t = ring(k + 1), q = (o, m, size) => [0, 1, 2].map((d) => o[d] + m[d] * size); for (const [o, m, size] of [[a, s, r], [a, t, r], [b, t, r2], [a, s, r], [b, t, r2], [b, s, r2]]) { p.push(...q(o, m, size)); n.push(...m); c.push(...color); } }
  };
  const { wire, arm, offset, at } = LAYOUT.poles, up = (a, d, y) => { const q = place(a, d); return [q.x, q.y + y, q.z]; };
  for (const a of at) {
    stick(up(a, offset, 0), up(a, offset, .9), .16, 8, POLE, .13); stick(up(a, offset, .9), up(a, offset, 7.2), .10, 8, POLE, .07);
    stick(up(a, offset, 6.0), up(a, offset + arm + 1, 6.05), .035, 4, POLE); stick(up(a, offset, 7.0), up(a, offset + arm * .6, 6.05), .012, 3, DARK);
    for (const d of [LAYOUT.nb, LAYOUT.sb]) stick(up(a, d, 6.05), up(a, d, wire), .015, 3, DARK);
  }
  for (const d of [LAYOUT.nb, LAYOUT.sb]) for (let a = LAYOUT.south; a < LAYOUT.north; a += 16) stick(up(a, d, wire), up(Math.min(LAYOUT.north, a + 16), d, wire), .014, 3, DARK);
  return { p, n, c, kind: () => METAL };
}

/** The paved bed of both tracks: { position, road, index }; road holds metres to the right of the race and metres along it. */
export function bedShape(place) {
  const position = [], road = [], index = [], across = [LAYOUT.sb - 1.62, LAYOUT.sb, (LAYOUT.sb + LAYOUT.nb) / 2, LAYOUT.nb, SPEC.slabEast], N = across.length;
  for (let a = LAYOUT.south, row = 0; a <= LAYOUT.north; a += 4, row++) across.forEach((d, i) => {
    const { x, y, z } = place(a, d); position.push(x, y, z); road.push(d, a);
    if (row && i) { const k = row * N + i; index.push(k - N - 1, k - N, k, k - N - 1, k, k - 1); } // (seen from above)
  });
  return { position, road, index };
}
