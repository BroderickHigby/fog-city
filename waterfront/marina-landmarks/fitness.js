// Marina Green outdoor fitness: the square fitness court in the east triangle (survey corners, the
// blue court in the photo, drawn in fitness-court.js); the parallel bars beside it; the older concrete
// fitness pad; and the numbered par-course stations. Equipment forms are generic outdoor-gym pieces.
import { rgb } from './geometry.js';
import { buildCourt } from './fitness-court.js';
import { SURVEY } from './survey.mjs';
import { FITNESS_COURT } from './sites.mjs';
import { clearOfStreets } from './streets.mjs';

const C = {
  steel: rgb(0x2e3437),
  accent: rgb(0x9cc43e),
  box: rgb(0x3b4246),
  pad: rgb(0xb9b4aa),
  timber: rgb(0x8a6440),
  sign: rgb(0x3f6b4a),
};

const area = (name) => SURVEY.areas.find((a) => a.property === 'marina-green' && a.name === name);

/** The survey corners, moved off the bike path. */
function drawnCorners() {
  const { corners, offPath } = FITNESS_COURT, [, , w, s] = corners, l = Math.hypot(w[0] - s[0], w[1] - s[1]);
  return corners.map(([x, z]) => [x - (w[0] - s[0]) / l * offPath, z - (w[1] - s[1]) / l * offPath]);
}

/** The court as drawn: origin the south corner, `a` toward the east corner, `b` toward the west (the street). */
export function courtFrame() {
  const [e, , w, s] = drawnCorners();
  const ua = [e[0] - s[0], e[1] - s[1]], ub = [w[0] - s[0], w[1] - s[1]];
  const A = Math.hypot(...ua), B = Math.hypot(...ub);
  const u = [ua[0] / A, ua[1] / A], v = [ub[0] / B, ub[1] / B];
  return { A, B, u, v, at: (a, b) => [s[0] + u[0] * a + v[0] * b, s[1] + u[1] * a + v[1] * b] };
}

function court(kit, near, ground) {
  const f = courtFrame(), corners = drawnCorners(), y0 = Math.min(...corners.map(([x, z]) => ground(x, z)));
  // The court is a level pad: its surface sits on the highest corner, with a low concrete edge.
  const top = Math.max(...corners.map(([x, z]) => ground(x, z))) + 0.08;
  buildCourt(kit, near, f, corners, y0, top);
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
