// George R. Moscone Recreation Center: the Tudor Revival clubhouse on Chestnut St, the field house
// with its bleachers, four ball diamonds, tennis, pickleball and basketball courts, the play areas,
// the dog play area, the putting greens and driving cage, and the paths between them. Areas come
// from the Rec and Park survey (survey.mjs); the diamonds are measured on the photo (sites.mjs).
import { rgb, pointInRing, ringArea } from './geometry.js';
import { wallRect, sash, shade, gableRoof } from './parts.js';
import { SURVEY } from './survey.mjs';
import { CLUBHOUSE, CLUBHOUSE_FRAME as CF, FIELDHOUSE, DIAMONDS, BASE_PATH_M, PITCH_M } from './sites.mjs';
import { runSteps } from '../air-perf/steps.mjs';

const C = {
  turf: rgb(0x4e7d37),
  turfDark: rgb(0x416c2e),
  clay: rgb(0xae7a4f),
  clayDark: rgb(0x9a6a43),
  chalk: rgb(0xf1efe6),
  base: rgb(0xf7f6f0),
  tennisOut: rgb(0x3f6d52),
  tennisIn: rgb(0x2f5f8c),
  pickle: rgb(0x356a8e),
  pickleOut: rgb(0x497a5b),
  hoopCourt: rgb(0x5a6e64),
  line: rgb(0xf3f1ea),
  lineYellow: rgb(0xe8c64a),
  asphalt: rgb(0x55575a),
  concrete: rgb(0xb7b2a7),
  dirt: rgb(0x9c7a52),
  dg: rgb(0xc4ac84),
  rubber: rgb(0xb05a3f),
  rubberBlue: rgb(0x3f74a6),
  green: rgb(0x5da84a),
  post: rgb(0x6a6f73),
  stucco: rgb(0xe6d6b1),
  timber: rgb(0x4a3326),
  shingle: rgb(0x5b5f63),
  brick: rgb(0xa2533c),
  frameBrown: rgb(0x5a3a2a),
  concreteWall: rgb(0xcfc7b4),
  bench: rgb(0xb9bec2),
  playRed: rgb(0xc2402f),
  playYellow: rgb(0xe0b43b),
  playBlue: rgb(0x2f6fb0),
  net: rgb(0x22262a),
  flag: rgb(0xd23a2a),
  maint: rgb(0xd3c7a8),
  roofFlat: rgb(0x6f6d68),
};

const areas = (type, name = null) => SURVEY.areas.filter((a) => a.property === 'moscone' && a.type === type && (name === null || a.name === name));
const outer = (a) => a.polygons.map((p) => p[0]);
const centroid = (ring) => ring.reduce((m, p) => [m[0] + p[0] / ring.length, m[1] + p[1] / ring.length], [0, 0]);

/** Frame along a polygon's longest edge: `length` along it, `width` across, centred on the ring. */
export function polyFrame(ring) {
  let best = 0, dir = [1, 0];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l > best) { best = l; dir = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; }
  }
  const per = [-dir[1], dir[0]];
  const us = ring.map((p) => p[0] * dir[0] + p[1] * dir[1]), vs = ring.map((p) => p[0] * per[0] + p[1] * per[1]);
  const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
  const at = (u, v) => [dir[0] * u + per[0] * v, dir[1] * u + per[1] * v];
  const c = at((u0 + u1) / 2, (v0 + v1) / 2);
  return { dir, per, length: u1 - u0, width: v1 - v0, c, at: (a, b) => [c[0] + dir[0] * a + per[0] * b, c[1] + dir[1] * a + per[1] * b] };
}

function fence(near, ring, ground, h, { closed = true, posts = 3 } = {}) {
  const n = closed ? ring.length : ring.length - 1;
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const k = Math.max(1, Math.round(l / posts));
    for (let j = 0; j < k; j++) {
      const p = [a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k], q = [a[0] + ((b[0] - a[0]) * (j + 1)) / k, a[1] + ((b[1] - a[1]) * (j + 1)) / k];
      const yp = ground(...p), yq = ground(...q);
      near.fence.panel([p[0], yp, p[1]], [q[0], yq, q[1]], [q[0], yq + h, q[1]], [p[0], yp + h, p[1]], C.post);
      near.metal.rod([p[0], yp, p[1]], [p[0], yp + h + 0.05, p[1]], 0.04, C.post, 5);
    }
    near.metal.rod([a[0], ground(...a) + h, a[1]], [b[0], ground(...b) + h, b[1]], 0.03, C.post, 4);
  }
}

function diamond(kit, near, d, field, ground) {
  const [hx, hz] = d.home, [cx, cz] = d.centre;
  const l = Math.hypot(cx - hx, cz - hz), u = [(cx - hx) / l, (cz - hz) / l], r = [-u[1], u[0]];
  const S = BASE_PATH_M, k = Math.SQRT1_2;
  const P = (a, b) => [hx + u[0] * a + r[0] * b, hz + u[1] * a + r[1] * b];
  const bases = [P(0, 0), P(S * k, S * k), P(S * 2 * k, 0), P(S * k, -S * k)];
  // Skinned infield with the grass square inside the base paths cut out of it, then the mound and
  // the home plate circle on top. The field's turf shows through the cut-out.
  const q = P(S * k, 0);
  const grass = bases.map(([x, z]) => [q[0] + (x - q[0]) * 0.74, q[1] + (z - q[1]) * 0.74]);
  const circle = [];
  for (let i = 0; i < 40; i++) { const t = (i / 40) * Math.PI * 2; circle.push([cx + Math.cos(t) * d.radius, cz + Math.sin(t) * d.radius]); }
  near.paint.drape(circle, ground, 0.07, C.clay, 3, [grass]);
  const m = P(PITCH_M, 0);
  near.paint.disc(m[0], m[1], 0, 2.74, ground, 0.11, C.clayDark, 16);
  near.paint.disc(hx, hz, 0, 3.96, ground, 0.12, C.clayDark, 16);
  // Bases, the pitching plate and home plate.
  for (const [i, [x, z]] of bases.entries()) {
    const y = ground(x, z);
    if (i === 0) near.paint.disc(x, z, 0, 0.3, ground, 0.13, C.base, 5);
    else near.matte.box(x, y + 0.02, z, 0.38, 0.38, 0.09, Math.atan2(u[0], -u[1]) + Math.PI / 4, C.base);
  }
  near.matte.box(m[0], ground(...m) + 0.18, m[1], 0.15, 0.61, 0.05, Math.atan2(u[0], -u[1]), C.base);
  // Foul lines to the edge of the field.
  for (const sgn of [1, -1]) {
    const dir = [u[0] * k + r[0] * k * sgn, u[1] * k + r[1] * k * sgn];
    let len = 0;
    while (len < 90 && pointInRing(hx + dir[0] * (len + 1), hz + dir[1] * (len + 1), field)) len += 1;
    near.paint.stripe([hx, hz], [hx + dir[0] * len, hz + dir[1] * len], 0.1, ground, 0.11, C.chalk, 3);
  }
  // Batter's boxes.
  for (const sgn of [1, -1]) near.paint.outline([P(-0.9, sgn * 0.45), P(0.9, sgn * 0.45), P(0.9, sgn * 1.67), P(-0.9, sgn * 1.67)], 0.07, ground, 0.14, C.chalk);
  // Backstop: a chain-link arc behind home plate.
  const arc = [];
  for (let i = 0; i <= 8; i++) { const t = Math.PI * (0.62 + (0.76 * i) / 8); arc.push([hx + u[0] * 1.2 + (u[0] * Math.cos(t) + r[0] * Math.sin(t)) * 8.5, hz + u[1] * 1.2 + (u[1] * Math.cos(t) + r[1] * Math.sin(t)) * 8.5]); }
  fence(near, arc, ground, 6.5, { closed: false, posts: 3 });
}

function tennis(kit, near, ring, ground) {
  const f = polyFrame(ring);
  near.paint.drape(ring, ground, 0.05, C.tennisOut, 3);
  const L = 23.77, Wd = 10.97, Ws = 8.23;
  const R = (a0, a1, b0, b1) => [f.at(a0, b0), f.at(a1, b0), f.at(a1, b1), f.at(a0, b1)];
  near.paint.drape(R(-L / 2 - 1, L / 2 + 1, -Wd / 2 - 1, Wd / 2 + 1), ground, 0.08, C.tennisIn, 3);
  const g = ground, ln = (a, b) => near.paint.stripe(a, b, 0.05, g, 0.11, C.line, 3);
  near.paint.outline(R(-L / 2, L / 2, -Wd / 2, Wd / 2), 0.05, g, 0.11, C.line);
  for (const s of [-1, 1]) ln(f.at(-L / 2, s * Ws / 2), f.at(L / 2, s * Ws / 2));
  for (const s of [-1, 1]) ln(f.at(s * 6.4, -Ws / 2), f.at(s * 6.4, Ws / 2));
  ln(f.at(-6.4, 0), f.at(6.4, 0));
  // Net.
  const a = f.at(0, -Wd / 2 - 0.9), b = f.at(0, Wd / 2 + 0.9);
  const ya = ground(...a), yb = ground(...b);
  near.metal.rod([a[0], ya, a[1]], [a[0], ya + 1.07, a[1]], 0.05, C.net, 6);
  near.metal.rod([b[0], yb, b[1]], [b[0], yb + 1.07, b[1]], 0.05, C.net, 6);
  near.fence.panel([a[0], ya + 0.1, a[1]], [b[0], yb + 0.1, b[1]], [b[0], yb + 0.95, b[1]], [a[0], ya + 1.07, a[1]], C.net);
  near.matte.beam(a[0], ya + 1.0, a[1], b[0], yb + 0.88, b[1], 0.06, 0.07, C.line);
}

function pickleball(kit, near, ring, ground) {
  const f = polyFrame(ring);
  near.paint.drape(ring, ground, 0.05, C.pickleOut, 3);
  const L = 13.41, Wd = 6.1, K = 2.13;
  const R = (a0, a1, b0, b1) => [f.at(a0, b0), f.at(a1, b0), f.at(a1, b1), f.at(a0, b1)];
  near.paint.drape(R(-L / 2, L / 2, -Wd / 2, Wd / 2), ground, 0.08, C.pickle, 3);
  near.paint.outline(R(-L / 2, L / 2, -Wd / 2, Wd / 2), 0.05, ground, 0.11, C.line);
  for (const s of [-1, 1]) near.paint.stripe(f.at(s * K, -Wd / 2), f.at(s * K, Wd / 2), 0.05, ground, 0.11, C.line);
  for (const s of [-1, 1]) near.paint.stripe(f.at(s * K, 0), f.at(s * L / 2, 0), 0.05, ground, 0.11, C.line);
  const a = f.at(0, -Wd / 2 - 0.3), b = f.at(0, Wd / 2 + 0.3), ya = ground(...a), yb = ground(...b);
  near.metal.rod([a[0], ya, a[1]], [a[0], ya + 0.91, a[1]], 0.04, C.net, 5);
  near.metal.rod([b[0], yb, b[1]], [b[0], yb + 0.91, b[1]], 0.04, C.net, 5);
  near.fence.panel([a[0], ya + 0.05, a[1]], [b[0], yb + 0.05, b[1]], [b[0], yb + 0.86, b[1]], [a[0], ya + 0.91, a[1]], C.net);
}

function basketball(kit, near, ring, ground) {
  const f = polyFrame(ring);
  near.paint.drape(ring, ground, 0.05, C.hoopCourt, 3);
  const L = Math.min(28, f.length - 1.2), Wd = Math.min(15, f.width - 1.2);
  const R = (a0, a1, b0, b1) => [f.at(a0, b0), f.at(a1, b0), f.at(a1, b1), f.at(a0, b1)];
  near.paint.outline(R(-L / 2, L / 2, -Wd / 2, Wd / 2), 0.05, ground, 0.11, C.line);
  near.paint.stripe(f.at(0, -Wd / 2), f.at(0, Wd / 2), 0.05, ground, 0.11, C.line);
  const circle = [];
  for (let i = 0; i < 20; i++) { const t = (i / 20) * Math.PI * 2; circle.push(f.at(Math.cos(t) * 1.8, Math.sin(t) * 1.8)); }
  near.paint.outline(circle, 0.05, ground, 0.11, C.line);
  for (const s of [-1, 1]) {
    near.paint.outline(R(s * L / 2, s * (L / 2 - 5.8), -2.45, 2.45), 0.05, ground, 0.11, C.line);
    const arc = [];
    for (let i = 0; i <= 16; i++) { const t = -Math.PI / 2 + (Math.PI * i) / 16; arc.push(f.at(s * (L / 2 - 1.575) - s * Math.cos(t) * 6.75, Math.sin(t) * Math.min(6.75, Wd / 2 - 0.4))); }
    near.paint.outline(arc, 0.05, ground, 0.11, C.line, false);
    // Hoop: pole behind the baseline, arm, backboard and rim.
    const p = f.at(s * (L / 2 + 0.6), 0), yp = ground(...p);
    near.metal.rod([p[0], yp, p[1]], [p[0], yp + 3.5, p[1]], 0.1, C.post, 6);
    const bb = f.at(s * (L / 2 - 1.2), 0);
    near.metal.rod([p[0], yp + 3.4, p[1]], [bb[0], yp + 3.4, bb[1]], 0.06, C.post, 5);
    const b0 = f.at(s * (L / 2 - 1.2), -0.9), b1 = f.at(s * (L / 2 - 1.2), 0.9);
    near.matte.panel([b0[0], yp + 2.9, b0[1]], [b1[0], yp + 2.9, b1[1]], [b1[0], yp + 3.95, b1[1]], [b0[0], yp + 3.95, b0[1]], C.line);
    const rim = f.at(s * (L / 2 - 1.575), 0);
    const rr = [];
    for (let i = 0; i <= 10; i++) { const t = (i / 10) * Math.PI * 2; rr.push([rim[0] + Math.cos(t) * 0.23, yp + 3.05, rim[1] + Math.sin(t) * 0.23]); }
    for (let i = 0; i < 10; i++) near.metal.rod(rr[i], rr[i + 1], 0.012, C.flag, 3);
  }
}

function clubhouse(kit, near, ground) {
  const fp = CLUBHOUSE.footprint;
  const base = Math.min(...fp.map(([x, z]) => ground(x, z)));
  kit.matte.prism(fp, base - 0.5, base + CLUBHOUSE.wall, C.stucco, { top: false });
  // Brick-capped plinth.
  kit.matte.prism(fp, base - 0.5, base + 0.55, C.brick, { top: false });
  // Half-timbering on the upper wall: a rail at the window heads, a plate under the eaves and
  // studs between them, round every footprint wall.
  {
    const r = ringArea(fp) > 0 ? fp : [...fp].reverse();
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 1.5) continue;
      const out = [(b[1] - a[1]) / l, 0, -(b[0] - a[0]) / l];
      const side = { at: (s, o = 0) => [a[0] + ((b[0] - a[0]) * s) / l + out[0] * o, a[1] + ((b[1] - a[1]) * s) / l + out[2] * o], out };
      wallRect(near.matte, side, 0, l, base + 3.25, base + 3.42, C.timber, 0.03);
      wallRect(near.matte, side, 0, l, base + CLUBHOUSE.wall - 0.18, base + CLUBHOUSE.wall, C.timber, 0.03);
      const n = Math.max(1, Math.round(l / 1.25));
      for (let k = 0; k <= n; k++) { const s = (l * k) / n; wallRect(near.matte, side, Math.max(0, s - 0.08), Math.min(l, s + 0.08), base + 3.4, base + CLUBHOUSE.wall - 0.18, C.timber, 0.03); }
    }
  }
  for (const b of CLUBHOUSE.blocks) {
    const [s0, s1, t0, t1] = b.rect;
    const f = b.ridgeAlong === 't'
      ? { at: (a, bb) => CF.at(s0 + a, t0 + bb), W: s1 - s0, L: t1 - t0 }
      : { at: (a, bb) => CF.at(s0 + bb, t0 + a), W: t1 - t0, L: s1 - s0 };
    const ring = [f.at(0, 0), f.at(f.W, 0), f.at(f.W, f.L), f.at(0, f.L)];
    kit.matte.prism(ring, base + 0.2, base + b.eave, C.stucco, { top: false });
    // Gable ends with half-timbering.
    for (const bb of [0, f.L]) {
      kit.matte.extrude([[0, base + b.eave], [f.W, base + b.eave], [f.W / 2, base + b.ridge]], (a, y, k) => { const q = f.at(a, bb - 0.12 + 0.24 * k); return [q[0], y, q[1]]; }, C.stucco);
      const out = bb === 0 ? -1 : 1;
      const dir = (() => { const p = f.at(f.W / 2, bb), q = f.at(f.W / 2, bb + out); return [q[0] - p[0], 0, q[1] - p[1]]; })();
      const side = { at: (s, o = 0) => f.at(s, bb + out * (0.13 + o)), out: dir };
      const n = Math.max(3, Math.round(f.W / 1.6));
      for (let i = 1; i < n; i++) {
        const s = (f.W * i) / n, top = base + b.eave + (b.ridge - b.eave) * (1 - Math.abs(s - f.W / 2) / (f.W / 2)) - 0.25;
        if (top - (base + b.eave) > 0.4) wallRect(near.matte, side, s - 0.09, s + 0.09, base + b.eave, top, C.timber, 0.02);
      }
      wallRect(near.matte, side, 0.1, f.W - 0.1, base + b.eave - 0.1, base + b.eave + 0.15, C.timber, 0.02);
      for (let i = 0; i <= 10; i++) {
        const s = (f.W * i) / 10;
        wallRect(near.matte, side, s - 0.08, s + 0.08, base + b.eave - 1.6, base + b.eave - 0.1, C.timber, 0.02);
      }
    }
    gableRoof(kit.matte, f, { a0: -0.55, a1: f.W + 0.55, b0: -0.5, b1: f.L + 0.5, eave: base + b.eave - 0.25, ridge: base + b.ridge + 0.15, thick: 0.22, col: C.shingle });
  }
  // Windows: multi-light wood casements in groups, dark brown frames.
  const sides = [
    { at: (s, o = 0) => CF.at(s, -o), out: [-CF.n[0], 0, -CF.n[1]], from: -7.6, to: 27, y: [1.1, 3.4] },
    { at: (s, o = 0) => CF.at(-8.3 - o, s), out: [-CF.e[0], 0, -CF.e[1]], from: 2.5, to: 23, y: [1.1, 3.2] },
    { at: (s, o = 0) => CF.at(31.15 + o, s), out: [CF.e[0], 0, CF.e[1]], from: 5, to: 15, y: [1.3, 3.6] },
  ];
  for (const side of sides) {
    for (let s = side.from; s + 2.2 <= side.to; s += 3.4) {
      if (side === sides[0] && Math.abs(s + 1.1 - CLUBHOUSE.entrance.s) < 2.2) continue;
      sash(near, side, s, s + 2.2, base + side.y[0], base + side.y[1], C.frameBrown, { cols: 3, rows: 3, bar: 0.06 });
    }
  }
  // Entrance: recessed door, brick steps and ramp.
  {
    const e = CLUBHOUSE.entrance, side = sides[0];
    wallRect(near.matte, side, e.s - 1.0, e.s + 1.0, base + 0.55, base + 2.9, C.frameBrown, 0.03);
    const ring = [CF.at(e.s - 4, -0.1), CF.at(e.s + 4, -0.1), CF.at(e.s + 4, -3.2), CF.at(e.s - 4, -3.2)];
    near.matte.prism(ring, base - 0.2, base + 0.5, C.brick);
  }
  // Chimney.
  { const c = CLUBHOUSE.chimney, [x, z] = CF.at(c.s, c.t); kit.matte.box(x, base, z, c.size, c.size, c.top, CF.sHeading, C.brick); }
  return base;
}

function fieldhouse(kit, near, ground) {
  const fp = FIELDHOUSE.footprint;
  const base = Math.min(...fp.map(([x, z]) => ground(x, z)));
  const top = base + FIELDHOUSE.height;
  kit.matte.prism(fp, base - 0.4, top, C.concreteWall, { top: C.concrete });
  // Bleacher steps on the roof, rising away from the field.
  const [fx, fz] = FIELDHOUSE.faces;
  const c = centroid(fp), d = Math.hypot(fx - c[0], fz - c[1]), u = [(fx - c[0]) / d, (fz - c[1]) / d];
  const proj = fp.map(([x, z]) => (x - c[0]) * u[0] + (z - c[1]) * u[1]);
  const pmin = Math.min(...proj), pmax = Math.max(...proj);
  const steps = 6, rise = 0.42;
  for (let i = 1; i <= steps; i++) {
    const lim = pmax - ((pmax - pmin) * i) / (steps + 1.5);
    const ring = clipHalf(fp, c, u, lim);
    if (ring.length >= 3) kit.matte.prism(ring, top + (i - 1) * rise, top + i * rise, C.concrete, { top: shade(C.concrete, i % 2 ? 1 : 0.92) });
  }
  // Rail along the front edge.
  const front = clipHalf(fp, c, u, pmax - (pmax - pmin) / (steps + 1.5));
  if (front.length >= 3) {
    for (let i = 0; i < front.length; i++) {
      const a = front[i], b = front[(i + 1) % front.length];
      const ma = (a[0] - c[0]) * u[0] + (a[1] - c[1]) * u[1], mb = (b[0] - c[0]) * u[0] + (b[1] - c[1]) * u[1];
      if (ma > pmax - (pmax - pmin) / (steps + 1.5) - 0.2 && mb > pmax - (pmax - pmin) / (steps + 1.5) - 0.2) near.metal.rod([a[0], top + 1.05, a[1]], [b[0], top + 1.05, b[1]], 0.03, C.post, 4);
    }
  }
  return base;
}

/** The part of a ring on the low side of the line (p - c) . u = lim (Sutherland-Hodgman). */
function clipHalf(ring, c, u, lim) {
  const f = (p) => (p[0] - c[0]) * u[0] + (p[1] - c[1]) * u[1] - lim;
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], fa = f(a), fb = f(b);
    if (fa <= 0) out.push(a);
    if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) { const t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return out;
}

function bleachers(near, ring, ground, faces) {
  const f = polyFrame(ring);
  // Rows step up away from the field they face.
  const c = f.c, toward = [faces[0] - c[0], faces[1] - c[1]];
  const sgn = toward[0] * f.per[0] + toward[1] * f.per[1] > 0 ? 1 : -1;
  const rows = Math.max(2, Math.min(6, Math.floor(f.width / 0.75)));
  const base = Math.min(...ring.map(([x, z]) => ground(x, z)));
  for (let i = 0; i < rows; i++) {
    const b0 = sgn * (f.width / 2 - (i + 1) * (f.width / rows)), b1 = sgn * (f.width / 2 - i * (f.width / rows));
    const y = base + 0.45 + i * 0.4;
    const ring2 = [f.at(-f.length / 2 + 0.2, b0), f.at(f.length / 2 - 0.2, b0), f.at(f.length / 2 - 0.2, b1), f.at(-f.length / 2 + 0.2, b1)];
    near.metal.prism(ring2, y - 0.06, y, C.bench);
    for (const a of [-f.length / 2 + 0.4, 0, f.length / 2 - 0.4]) { const p = f.at(a, (b0 + b1) / 2); near.metal.rod([p[0], base, p[1]], [p[0], y, p[1]], 0.04, C.post, 4); }
  }
}

function playground(kit, near, ring, ground) {
  const f = polyFrame(ring);
  near.paint.drape(ring, ground, 0.05, C.rubber, 3);
  const y = (a, b) => ground(...f.at(a, b));
  // Blue surfacing patch under the swings.
  const sw = f.length / 4;
  near.paint.drape([f.at(sw - 4, -3), f.at(sw + 4, -3), f.at(sw + 4, 3), f.at(sw - 4, 3)], ground, 0.08, C.rubberBlue, 3);
  // Swing set: A-frames and a top bar, four swings.
  {
    const a = f.at(sw - 3.5, 0), b = f.at(sw + 3.5, 0), ya = y(sw - 3.5, 0), yb = y(sw + 3.5, 0);
    for (const [p, yy, s] of [[a, ya, sw - 3.5], [b, yb, sw + 3.5]]) for (const o of [-1.2, 1.2]) { const q = f.at(s, o); near.metal.rod([q[0], y(s, o), q[1]], [p[0], yy + 2.6, p[1]], 0.06, C.playBlue, 6); }
    near.metal.rod([a[0], ya + 2.6, a[1]], [b[0], yb + 2.6, b[1]], 0.07, C.playBlue, 6);
    for (const s of [-2.5, -0.9, 0.9, 2.5]) {
      const p = f.at(sw + s, 0), yy = y(sw + s, 0);
      near.metal.rod([p[0] - 0.2, yy + 2.6, p[1]], [p[0] - 0.2, yy + 0.55, p[1]], 0.012, C.post, 3);
      near.metal.rod([p[0] + 0.2, yy + 2.6, p[1]], [p[0] + 0.2, yy + 0.55, p[1]], 0.012, C.post, 3);
      near.matte.box(p[0], yy + 0.5, p[1], 0.55, 0.22, 0.05, f.dir ? Math.atan2(f.dir[0], -f.dir[1]) : 0, C.net);
    }
  }
  // Play structure: two decks on posts with roofs, a slide and a climbing wall.
  const ps = -f.length / 5;
  for (const [a, b, h] of [[ps - 2, -1.2, 1.5], [ps + 1.4, 0.8, 2.1]]) {
    const yy = y(a, b);
    const ring2 = [f.at(a - 1.1, b - 1.1), f.at(a + 1.1, b - 1.1), f.at(a + 1.1, b + 1.1), f.at(a - 1.1, b + 1.1)];
    near.matte.prism(ring2, yy + h - 0.12, yy + h, C.playYellow);
    for (const p of ring2) near.metal.rod([p[0], yy, p[1]], [p[0], yy + h + 1.9, p[1]], 0.06, C.playRed, 6);
    const top = ring2.map((p) => [p[0], yy + h + 1.9, p[1]]);
    const apex = [(top[0][0] + top[2][0]) / 2, yy + h + 2.7, (top[0][2] + top[2][2]) / 2];
    for (let i = 0; i < 4; i++) near.matte.triFacing(top[i], top[(i + 1) % 4], apex, C.playBlue, [0, 1, 0]);
  }
  {
    const a = f.at(ps + 2.5, 0.8), b = f.at(ps + 6.5, 0.8), c0 = f.at(ps + 2.5, 1.5), c1 = f.at(ps + 6.5, 1.5);
    const ya = y(ps + 2.5, 0.8) + 2.1, yb = y(ps + 6.5, 0.8) + 0.3;
    near.matte.quadFacing([a[0], ya, a[1]], [b[0], yb, b[1]], [c1[0], yb, c1[1]], [c0[0], ya, c0[1]], C.playYellow, [0, 1, 0]);
  }
}

function pumpTrack(kit, near, ring, ground) {
  const f = polyFrame(ring);
  near.paint.drape(ring, ground, 0.05, C.dirt, 3);
  // Rollers around an oval loop.
  const n = 12, ra = f.length / 2 - 2.5, rb = f.width / 2 - 2;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const p = f.at(Math.cos(t) * ra, Math.sin(t) * rb), tan = [-Math.sin(t) * ra, Math.cos(t) * rb];
    const l = Math.hypot(...tan), dir = [(f.dir[0] * tan[0] + f.per[0] * tan[1]) / l, (f.dir[1] * tan[0] + f.per[1] * tan[1]) / l];
    const yy = ground(...p);
    const prof = [];
    for (let j = 0; j <= 6; j++) { const s = -1.6 + (3.2 * j) / 6; prof.push([s, 0.55 * Math.cos((s / 1.6) * (Math.PI / 2))]); }
    near.matte.extrude([...prof, [1.6, -0.1], [-1.6, -0.1]], (s, h, k) => [p[0] + dir[0] * s + -dir[1] * (k - 0.5) * 2.4, yy + h, p[1] + dir[1] * s + dir[0] * (k - 0.5) * 2.4], C.dirt);
  }
}

function golf(kit, near, ground) {
  for (const a of areas('Golf Facility')) {
    for (const ring of outer(a)) {
      if (a.subtype === 'Putting Green') {
        near.paint.drape(ring, ground, 0.05, C.green, 2.5);
        const f = polyFrame(ring);
        for (const [u, v] of [[-f.length / 4, 0], [f.length / 5, f.width / 6]]) {
          const [x, z] = f.at(u, v), y = ground(x, z);
          near.paint.disc(x, z, 0, 0.06, ground, 0.09, C.net, 8);
          near.metal.rod([x, y, z], [x, y + 2.1, z], 0.012, C.base, 3);
          near.matte.panel([x, y + 1.7, z], [x + 0.45, y + 1.8, z], [x + 0.45, y + 2.05, z], [x, y + 2.1, z], C.flag);
        }
      } else {
        // Driving cages: tall poles with netting on every side.
        near.paint.drape(ring, ground, 0.05, C.turfDark, 3);
        fence(near, ring, ground, 6.2, { posts: 4.5 });
      }
    }
  }
}

function* paths(kit, near, ground) {
  for (const a of areas('Path')) for (const ring of outer(a)) near.paint.drape(ring, ground, 0.045, a.subtype === 'Concrete' ? C.concrete : C.asphalt, 3);
  yield;
  for (const a of areas('Multi-Use Turf')) for (const ring of outer(a)) near.paint.drape(ring, ground, 0.045, C.turf, 4);
  yield;
  for (const a of areas('Multi-Use Paved')) for (const ring of outer(a)) {
    near.paint.drape(ring, ground, 0.05, C.hoopCourt, 3);
    // Practice backboard along the long side.
    const f = polyFrame(ring), p = f.at(-5, f.width / 2 - 0.4), q = f.at(5, f.width / 2 - 0.4);
    const yp = ground(...p), yq = ground(...q);
    near.matte.panel([p[0], yp, p[1]], [q[0], yq, q[1]], [q[0], yq + 3.6, q[1]], [p[0], yp + 3.6, p[1]], C.tennisOut);
    near.paint.stripe([p[0], p[1]], [q[0], q[1]], 0.05, (x, z) => ground(x, z) + 0.91, 0, C.line);
  }
  yield;
  for (const a of areas('Maintenance Yard')) for (const ring of outer(a)) { near.paint.drape(ring, ground, 0.05, C.asphalt, 3); fence(near, ring, ground, 2.4); }
  yield;
  for (const a of areas('Maintenance Structure')) for (const ring of outer(a)) {
    const base = Math.min(...ring.map(([x, z]) => ground(x, z)));
    kit.matte.prism(ring, base - 0.3, base + 3.2, C.maint, { top: C.roofFlat });
  }
  yield;
  for (const a of areas('Dog Play Area')) for (const ring of outer(a)) { near.paint.drape(ring, ground, 0.05, C.dg, 3); fence(near, ring, ground, 1.3); }
}

/** Builds the recreation center. Returns a report. */
export function* mosconeSteps(kit, near, { ground }) {
  const report = { diamonds: [], courts: 0 };
  // Fields: natural turf, then the measured diamonds on top.
  const fields = [...areas('Baseball'), ...areas('Softball')];
  for (const a of fields) for (const ring of outer(a)) kit.ground.drape(ring, ground, 0.04, C.turf, 4);
  for (const d of DIAMONDS) {
    yield;
    const a = fields.find((f) => f.name === d.field);
    if (!a) continue;
    diamond(kit, near, d, outer(a)[0], ground);
    report.diamonds.push(d.field);
  }
  const dfaces = (ring) => {
    const c = centroid(ring);
    return DIAMONDS.map((d) => d.centre).sort((p, q) => Math.hypot(p[0] - c[0], p[1] - c[1]) - Math.hypot(q[0] - c[0], q[1] - c[1]))[0];
  };
  yield;
  for (const a of areas('Tennis Court')) for (const ring of outer(a)) { tennis(kit, near, ring, ground); report.courts++; }
  for (const a of areas('Pickleball Court')) for (const ring of outer(a)) { pickleball(kit, near, ring, ground); report.courts++; }
  yield;
  for (const a of areas('Basketball Court')) for (const ring of outer(a)) { basketball(kit, near, ring, ground); report.courts++; }
  yield;
  // Fences round the tennis and pickleball block and each tennis pair.
  for (const name of ['Tennis Court 1', 'Tennis Court 2', 'Tennis Court 3', 'Tennis Court 4']) {
    const a = areas('Tennis Court', name)[0];
    if (a) fence(near, outer(a)[0], ground, 3.2, { posts: 3 });
  }
  yield;
  for (const a of areas('Dugout')) for (const ring of outer(a)) {
    const base = Math.min(...ring.map(([x, z]) => ground(x, z)));
    kit.matte.prism(ring, base - 0.3, base + 2.3, C.concreteWall, { top: C.roofFlat });
  }
  for (const a of areas('Bleachers')) for (const ring of outer(a)) bleachers(near, ring, ground, dfaces(ring));
  yield;
  for (const a of areas('Childrens Play Area')) for (const ring of outer(a)) {
    if (/Pump/.test(a.facility ?? '')) pumpTrack(kit, near, ring, ground); else playground(kit, near, ring, ground);
  }
  yield;
  golf(kit, near, ground);
  yield;
  yield* paths(kit, near, ground);
  yield;
  report.clubhouseBase = +clubhouse(kit, near, ground).toFixed(2);
  yield;
  report.fieldhouseBase = +fieldhouse(kit, near, ground).toFixed(2);
  return report;
}
/** buildMoscone, all its steps at once. */
export function buildMoscone(...args) { return runSteps(mosconeSteps(...args)); }
