// Marina Green outdoor fitness: the square fitness court in the east triangle (survey corners, the
// blue court in the photo) with its central bar rig, feature wall and stations; the parallel bars
// beside it; the older concrete fitness pad; and the numbered par-course stations. Equipment forms
// are generic outdoor-gym pieces. The feature wall is blank: no program name or mark.
import { rgb } from './geometry.js';
import { SURVEY } from './survey.mjs';
import { FITNESS_COURT } from './sites.mjs';
import { clearOfStreets } from './streets.mjs';

const C = {
  court: rgb(0x2d64a8),
  courtInner: rgb(0x5d9bd0),
  ring: rgb(0xf1f3f4),
  steel: rgb(0x2e3437),
  accent: rgb(0x9cc43e),
  wall: rgb(0xe9eaea),
  wallFrame: rgb(0x263a5c),
  box: rgb(0x3b4246),
  pad: rgb(0xb9b4aa),
  timber: rgb(0x8a6440),
  sign: rgb(0x3f6b4a),
};

const area = (name) => SURVEY.areas.find((a) => a.property === 'marina-green' && a.name === name);

/** The court frame: origin the south corner, `a` toward the east corner, `b` toward the west. */
export function courtFrame() {
  const [e, , w, s] = FITNESS_COURT.corners;
  const ua = [e[0] - s[0], e[1] - s[1]], ub = [w[0] - s[0], w[1] - s[1]];
  const A = Math.hypot(...ua), B = Math.hypot(...ub);
  const u = [ua[0] / A, ua[1] / A], v = [ub[0] / B, ub[1] / B];
  return { A, B, u, v, at: (a, b) => [s[0] + u[0] * a + v[0] * b, s[1] + u[1] * a + v[1] * b] };
}

function court(kit, near, ground) {
  const f = courtFrame();
  const y0 = Math.min(...FITNESS_COURT.corners.map(([x, z]) => ground(x, z)));
  // The court is a level pad: its surface sits on the highest corner, with a low concrete edge.
  const top = Math.max(...FITNESS_COURT.corners.map(([x, z]) => ground(x, z))) + 0.08;
  const flat = () => top;
  kit.matte.prism(FITNESS_COURT.corners, y0 - 0.2, top - 0.01, rgb(0xa9a49a), { top: C.court });
  near.paint.drape([f.at(2.2, 2.2), f.at(f.A - 2.2, 2.2), f.at(f.A - 2.2, f.B - 2.2), f.at(2.2, f.B - 2.2)], flat, 0.008, C.courtInner, 3);
  // Station rings round the edge and the agility ladder.
  for (const [a, b] of [[1.6, f.B - 1.6], [f.A / 2, f.B - 1.3], [f.A - 1.6, f.B - 1.6], [f.A - 1.4, f.B / 2], [f.A - 1.6, 1.6], [f.A / 2, 1.3], [1.6, 1.6]]) {
    const [x, z] = f.at(a, b);
    near.paint.disc(x, z, 0.95, 1.08, flat, 0.012, C.ring, 20);
  }
  for (let i = 0; i <= 8; i++) near.paint.stripe(f.at(3 + i * 0.9, f.B - 3.1), f.at(3 + i * 0.9, f.B - 2.3), 0.06, flat, 0.012, C.ring);
  near.paint.stripe(f.at(3, f.B - 3.1), f.at(10.2, f.B - 3.1), 0.06, flat, 0.012, C.ring);
  near.paint.stripe(f.at(3, f.B - 2.3), f.at(10.2, f.B - 2.3), 0.06, flat, 0.012, C.ring);
  const P = (a, b, h) => { const [x, z] = f.at(a, b); return [x, top + h, z]; };
  const rod = (p, q, r = 0.045, col = C.steel) => near.metal.rod(p, q, r, col, 6);
  // Feature wall on the south-west edge.
  {
    const a0 = 0.35, a1 = 0.65;
    near.matte.extrude([[a0, 0], [a1, 0], [a1, 2.5], [a0, 2.5]], (a, h, k) => P(a, 1.2 + (f.B - 2.4) * k, h), C.wall, { capColor: C.wallFrame });
    near.matte.extrude([[a0 - 0.05, 2.5], [a1 + 0.05, 2.5], [a1 + 0.05, 2.72], [a0 - 0.05, 2.72]], (a, h, k) => P(a, 1.1 + (f.B - 2.2) * k, h), C.wallFrame);
    // Abstract colour panels on the court face (no program name or mark).
    const face = (b0, b1, h0, h1, col) => near.matte.quadFacing(P(a1 + 0.02, b0, h0), P(a1 + 0.02, b1, h0), P(a1 + 0.02, b1, h1), P(a1 + 0.02, b0, h1), col, [f.u[0], 0, f.u[1]]);
    face(1.6, 4.4, 0.3, 2.2, C.court);
    face(4.6, 7.4, 0.3, 2.2, C.accent);
    face(7.6, f.B - 1.6, 0.3, 2.2, C.wallFrame);
    // A pull-up bar and a step on the wall's court face.
    rod(P(a1 + 0.5, 3, 2.3), P(a1 + 0.5, 5, 2.3), 0.025);
    for (const b of [3, 5]) rod(P(a1, b, 2.3), P(a1 + 0.5, b, 2.3), 0.035);
    near.matte.box(...(() => { const [x, z] = f.at(a1 + 0.35, f.B - 3.2); return [x, top, z]; })(), 0.7, 1.6, 0.45, Math.atan2(f.v[0], -f.v[1]), C.box);
  }
  // Central rig: two frames with monkey-bar rungs, pull-up bars at three heights, rings.
  const bm = f.B / 2, a0 = 3.6, a1 = 9.6;
  for (const b of [bm - 1.05, bm + 1.05]) {
    for (const a of [a0, (a0 + a1) / 2, a1]) rod(P(a, b, 0), P(a, b, 2.6), 0.06);
    rod(P(a0, b, 2.55), P(a1, b, 2.55), 0.045);
  }
  for (let a = a0 + 0.35; a < a1 - 0.2; a += 0.42) rod(P(a, bm - 1.05, 2.5), P(a, bm + 1.05, 2.5), 0.02, C.accent);
  for (const [b, h] of [[bm - 1.85, 1.95], [bm + 1.85, 2.25]]) {
    rod(P(a0, b, h), P((a0 + a1) / 2, b, h), 0.025, C.accent);
    for (const a of [a0, (a0 + a1) / 2]) rod(P(a, Math.sign(b - bm) * 1.05 + bm, h), P(a, b, h), 0.035);
  }
  rod(P(a1, bm, 2.55), P(a1 + 1.6, bm, 2.55), 0.045);
  rod(P(a1 + 1.6, bm, 0), P(a1 + 1.6, bm, 2.6), 0.06);
  for (const o of [-0.25, 0.25]) {
    const p = P(a1 + 1.0, bm + o, 2.55), q = P(a1 + 1.0, bm + o, 1.5);
    near.metal.rod(p, q, 0.012, C.box, 3);
    near.metal.rod([q[0] - 0.12, q[1], q[2]], [q[0] + 0.12, q[1] - 0.05, q[2]], 0.03, C.accent, 5);
  }
  // Dip bars, push-up handles, plyo boxes and a sit-up bench.
  for (const b of [2.0, 2.6]) { rod(P(11.0, b, 1.2), P(12.0, b, 1.2), 0.03, C.accent); for (const a of [11.0, 12.0]) rod(P(a, b, 0), P(a, b, 1.2), 0.04); }
  for (const b of [f.B - 1.4, f.B - 0.9]) { rod(P(5.2, b, 0.35), P(5.8, b, 0.35), 0.025, C.accent); for (const a of [5.2, 5.8]) rod(P(a, b, 0), P(a, b, 0.35), 0.03); }
  for (const [a, b, h] of [[11.3, f.B - 2.6, 0.6], [12.1, f.B - 2.6, 0.45]]) { const [x, z] = f.at(a, b); near.matte.box(x, top, z, 0.7, 0.7, h, Math.atan2(f.u[0], -f.u[1]), C.box); }
  {
    const p = P(6, 1.0, 0.25), q = P(7.9, 1.0, 0.75), r = P(7.9, 1.6, 0.75), s = P(6, 1.6, 0.25);
    near.matte.quadFacing(p, q, r, s, C.box, [0, 1, 0]);
    for (const pt of [p, q]) rod([pt[0], top, pt[2]], pt, 0.04);
  }
  return { top, area: +(f.A * f.B).toFixed(1) };
}

function parallelBars(near, ground) {
  const a = area('Parallel Bars');
  if (!a) return;
  const r = a.polygons[0][0];
  const m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  // Long sides r0-r1 and r2-r3; the bars run along them, inset half a metre.
  const ends = [[m(r[0], r[3]), m(r[1], r[2])]];
  for (const [p, q] of ends) {
    const d = [q[0] - p[0], q[1] - p[1]], l = Math.hypot(...d), u = [d[0] / l, d[1] / l], n = [-u[1], u[0]];
    for (const o of [-0.25, 0.25]) {
      const A = [p[0] + n[0] * o + u[0] * 0.4, p[1] + n[1] * o + u[1] * 0.4], B = [q[0] + n[0] * o - u[0] * 0.4, q[1] + n[1] * o - u[1] * 0.4];
      const ya = ground(...A), yb = ground(...B);
      near.metal.rod([A[0], ya + 1.15, A[1]], [B[0], yb + 1.15, B[1]], 0.025, C.steel, 6);
      for (const [P, y] of [[A, ya], [B, yb]]) near.metal.rod([P[0], y, P[1]], [P[0], y + 1.15, P[1]], 0.04, C.steel, 6);
    }
  }
}

function oldPad(kit, near, ground, gap) {
  const a = SURVEY.areas.filter((x) => x.property === 'marina-green' && x.type === 'Adult Fitness Area' && x.name === 'Fitness Area')
    .find((x) => Math.hypot(x.polygons[0][0][0][0] - FITNESS_COURT.corners[0][0], x.polygons[0][0][0][1] - FITNESS_COURT.corners[0][1]) > 30);
  if (!a) return;
  // The pad meets Marina Green Dr; the drawn carriageway is wider than the survey's, so the pad
  // is pulled in to stay off it.
  const ring = gap ? clearOfStreets(a.polygons[0][0], gap) : a.polygons[0][0];
  if (!ring) return 'skipped: the drawn Marina Green Dr crosses it';
  near.paint.drape(ring, ground, 0.05, C.pad, 2);
  const c = ring.reduce((m, p) => [m[0] + p[0] / ring.length, m[1] + p[1] / ring.length], [0, 0]);
  const y = ground(...c);
  // A pull-up frame and a sit-up bench.
  for (const dx of [-1.2, 1.2]) near.metal.rod([c[0] + dx, y, c[1] - 1.5], [c[0] + dx, y + 2.3, c[1] - 1.5], 0.05, C.steel, 6);
  near.metal.rod([c[0] - 1.2, y + 2.25, c[1] - 1.5], [c[0] + 1.2, y + 2.25, c[1] - 1.5], 0.025, C.accent, 6);
  near.matte.quadFacing([c[0] - 0.9, y + 0.3, c[1] + 1.4], [c[0] + 0.9, y + 0.7, c[1] + 1.4], [c[0] + 0.9, y + 0.7, c[1] + 2.0], [c[0] - 0.9, y + 0.3, c[1] + 2.0], C.box, [0, 1, 0]);
}

function parcourse(near, ground) {
  for (const a of SURVEY.areas.filter((x) => x.property === 'marina-green' && x.type === 'Adult Fitness Area' && /^\d+ /.test(x.name ?? ''))) {
    const r = a.polygons[0][0];
    const c = r.reduce((m, p) => [m[0] + p[0] / r.length, m[1] + p[1] / r.length], [0, 0]);
    const y = ground(...c);
    const e = [r[1][0] - r[0][0], r[1][1] - r[0][1]], l = Math.hypot(...e), u = [e[0] / l, e[1] / l];
    const at = (s, o = 0) => [c[0] + u[0] * s - u[1] * o, c[1] + u[1] * s + u[0] * o];
    if (/Balance Beam/.test(a.name)) {
      const p = at(-l / 2 + 0.6), q = at(l / 2 - 0.6);
      near.matte.beam(p[0], y + 0.3, p[1], q[0], ground(...q) + 0.3, q[1], 0.12, 0.12, C.timber);
      for (const s of [-l / 2 + 0.8, 0, l / 2 - 0.8]) { const pt = at(s); near.matte.box(pt[0], ground(...pt), pt[1], 0.2, 0.2, 0.3, 0, C.timber); }
    } else if (/Hop Kick/.test(a.name)) {
      for (const s of [-0.9, 0, 0.9]) { const pt = at(s); near.matte.cylinder(pt[0], ground(...pt), pt[1], 0.12, 0.45, C.timber, 7); }
    } else if (/Leg Raise/.test(a.name)) {
      const p = at(-0.8), q = at(0.8);
      near.matte.beam(p[0], y + 0.45, p[1], q[0], y + 0.45, q[1], 0.4, 0.08, C.timber);
      for (const pt of [p, q]) near.matte.box(pt[0], y, pt[1], 0.12, 0.4, 0.45, 0, C.timber);
    } else {
      // Sit and reach: a box with a footplate.
      near.matte.box(c[0], y, c[1], 0.9, 0.4, 0.35, Math.atan2(u[0], -u[1]), C.timber);
    }
    // Station marker post with a blank panel.
    const s = at(0, 1.4);
    near.matte.cylinder(s[0], ground(...s), s[1], 0.06, 1.3, C.timber, 6);
    near.matte.box(s[0], ground(...s) + 1.0, s[1], 0.5, 0.05, 0.35, Math.atan2(u[0], -u[1]), C.sign);
  }
}

/** Builds the Marina Green fitness pieces. Returns a report. */
export function buildFitness(kit, near, { ground, streetGap = null }) {
  const report = court(kit, near, ground);
  parallelBars(near, ground);
  report.oldPad = oldPad(kit, near, ground, streetGap);
  parcourse(near, ground);
  return report;
}
