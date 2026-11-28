// Building parts shared by the landmark builders: rectangle frames, wall openings and roofs.
import { rgb } from './geometry.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const len = (a) => Math.hypot(a[0], a[1]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };

/**
 * Frame of a footprint rectangle given by its corners {nw, ne, se, sw}: `a` runs west to east
 * across the building (0..W), `b` south to north along it (0..L).
 */
export function rectFrame({ nw, ne, se, sw }) {
  const u = unit([(ne[0] - nw[0] + se[0] - sw[0]) / 2, (ne[1] - nw[1] + se[1] - sw[1]) / 2]);
  const v = unit([(nw[0] - sw[0] + ne[0] - se[0]) / 2, (nw[1] - sw[1] + ne[1] - se[1]) / 2]);
  const W = (len(sub(ne, nw)) + len(sub(se, sw))) / 2, L = (len(sub(nw, sw)) + len(sub(ne, se))) / 2;
  const at = (a, b) => [sw[0] + u[0] * a + v[0] * b, sw[1] + u[1] * a + v[1] * b];
  const sides = {
    west: { length: L, at: (s, o = 0) => at(-o, s), out: [-u[0], 0, -u[1]] },
    east: { length: L, at: (s, o = 0) => at(W + o, s), out: [u[0], 0, u[1]] },
    south: { length: W, at: (s, o = 0) => at(s, -o), out: [-v[0], 0, -v[1]] },
    north: { length: W, at: (s, o = 0) => at(s, L + o), out: [v[0], 0, v[1]] },
  };
  return { u, v, W, L, at, sides, centre: at(W / 2, L / 2) };
}

/** A rectangle on a wall side: along s0..s1, heights y0..y1, `o` metres proud of the wall. */
export function wallRect(builder, side, s0, s1, y0, y1, col, o = 0.04) {
  const p0 = side.at(s0, o), p1 = side.at(s1, o);
  builder.quadFacing([p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]], col, side.out);
}

/**
 * A steel sash window: dark glazing and a frame grid (`cols` x `rows` lights). The glass goes on
 * `kit.glass`, the frame on `kit.metal`.
 */
export function sash(kit, side, s0, s1, y0, y1, frame, { cols = 3, rows = 2, bar = 0.07 } = {}) {
  wallRect(kit.glass, side, s0, s1, y0, y1, GLASS, 0.03);
  const f = kit.metal;
  wallRect(f, side, s0 - bar, s1 + bar, y0 - bar, y0, frame, 0.06);
  wallRect(f, side, s0 - bar, s1 + bar, y1, y1 + bar, frame, 0.06);
  wallRect(f, side, s0 - bar, s0, y0, y1, frame, 0.06);
  wallRect(f, side, s1, s1 + bar, y0, y1, frame, 0.06);
  for (let i = 1; i < cols; i++) { const s = s0 + ((s1 - s0) * i) / cols; wallRect(f, side, s - bar / 2, s + bar / 2, y0, y1, frame, 0.07); }
  for (let j = 1; j < rows; j++) { const y = y0 + ((y1 - y0) * j) / rows; wallRect(f, side, s0, s1, y - bar / 2, y + bar / 2, frame, 0.07); }
}

/** A roll-up door: slatted panel with a head box. */
export function rollDoor(kit, side, s0, s1, y0, y1, col) {
  wallRect(kit.metal, side, s0, s1, y0, y1, col, 0.05);
  const slat = shade(col, 0.82);
  for (let y = y0 + 0.45; y < y1 - 0.2; y += 0.45) wallRect(kit.metal, side, s0, s1, y, y + 0.05, slat, 0.065);
  wallRect(kit.metal, side, s0 - 0.12, s1 + 0.12, y1, y1 + 0.35, shade(col, 0.7), 0.12);
}

/** A colour scaled toward black. */
export function shade(col, k) {
  return [col[0] * k, col[1] * k, col[2] * k];
}

/** Gable (or lean-to) roof slab over a frame's a0..a1 x b0..b1, ridge along b at aRidge. */
export function gableRoof(builder, f, { a0, a1, b0, b1, aRidge = (a0 + a1) / 2, eave, ridge, thick = 0.28, col }) {
  const profile = [[a0, eave], [aRidge, ridge], [a1, eave], [a1, eave + thick], [aRidge, ridge + thick], [a0, eave + thick]];
  builder.extrude(profile, (a, y, k) => { const p = f.at(a, b0 + (b1 - b0) * k); return [p[0], y, p[1]]; }, col);
}

/**
 * Hip roof over a frame rectangle expanded by `over`: the ridge runs along b, inset by half the
 * width at each end.
 */
export function hipRoof(builder, f, { a0, a1, b0, b1, eave, ridge, col, over = 0 }) {
  const A0 = a0 - over, A1 = a1 + over, B0 = b0 - over, B1 = b1 + over;
  const half = (A1 - A0) / 2, am = (A0 + A1) / 2;
  const r0 = Math.min(B0 + half, (B0 + B1) / 2), r1 = Math.max(B1 - half, (B0 + B1) / 2);
  const P = (a, b, y) => { const p = f.at(a, b); return [p[0], y, p[1]]; };
  const c = [P(A0, B0, eave), P(A1, B0, eave), P(A1, B1, eave), P(A0, B1, eave)];
  const ra = P(am, r0, ridge), rb = P(am, r1, ridge);
  const up = [0, 1, 0];
  const dirOf = (a, b) => { const q = f.at(a, b), m = f.at(am, (B0 + B1) / 2); return [q[0] - m[0], 1.5, q[1] - m[1]]; };
  builder.quadFacing(c[0], c[3], rb, ra, col, dirOf(A0, (B0 + B1) / 2)); // west slope
  builder.quadFacing(c[1], c[2], rb, ra, col, dirOf(A1, (B0 + B1) / 2)); // east slope
  builder.triFacing(c[0], c[1], ra, col, dirOf(am, B0)); // south hip
  builder.triFacing(c[3], c[2], rb, col, dirOf(am, B1)); // north hip
  // Soffit under the overhang.
  builder.quadFacing(c[0], c[1], c[2], c[3], shade(col, 0.55), up.map((v) => -v));
}

export const GLASS = rgb(0x26303a);
