// The depth of the house fronts as plain numbers: a cornice along each roof line, and a step with a small roof or an awning at
// each front door. The places are in house-fronts.json (scripts/assets/phone-house-fronts.mjs). The shade under a cornice is
// in the tones of its corners, so it costs no shadow. No three.js here, so it is tested in node.

const CREAM = [.60, .57, .50], STONE = [.34, .32, .29], CLOTH = [[.030, .085, .060], [.150, .028, .030], [.030, .050, .105], [.42, .38, .28]], DARK = [.05, .047, .042];
/** A cornice from the wall outward, seen in section: [out from the wall, up from the roof line, tone]. */
export const CORNICE = [[.03, -.92, .92], [.03, -.62, .80], [.09, -.60, .95], [.09, -.36, .55], [.34, -.20, .50], [.42, -.17, 1.04], [.42, .03, 1.08], [.36, .10, 1.12], [-.25, .10, .95]];

/** corner(x, y, z, normal, color) goes into `position`, `normal` and `color`, three corners a triangle. */
function maker() {
  const position = [], normal = [], color = [];
  const face = (points, tones) => {
    const [a, b, c] = points, e = [0, 1, 2].map((i) => b[i] - a[i]), f = [0, 1, 2].map((i) => c[i] - a[i]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n); if (!(l > 1e-6)) return;
    for (let i = 1; i + 1 < points.length; i++) for (const k of [0, i, i + 1]) { position.push(...points[k]); normal.push(n[0] / l, n[1] / l, n[2] / l); color.push(...tones[k]); }
  };
  return { position, normal, color, face };
}
const times = (c, t) => c.map((v) => v * t), mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** A cornice along the corners of one roof line. */
function cornice(k, [, y, r, g, b, nx, nz, flat]) {
  const pts = []; for (let i = 0; i < flat.length; i += 2) { const p = [flat[i], flat[i + 1]], q = pts.at(-1); if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > .05) pts.push(p); }
  if (pts.length < 2) return;
  const out = pts.slice(1).map((q, i) => { const p = pts[i], l = Math.hypot(q[0] - p[0], q[1] - p[1]); return [(q[1] - p[1]) / l, -(q[0] - p[0]) / l]; });
  const turned = out[0][0] * nx + out[0][1] * nz < 0; if (turned) out.forEach((n) => { n[0] *= -1; n[1] *= -1; });
  // (at a corner the two walls' cornices meet on the line between them)
  const lean = pts.map((_, i) => { const a = out[Math.max(0, i - 1)], c = out[Math.min(out.length - 1, i)], d = Math.max(.45, 1 + a[0] * c[0] + a[1] * c[1]); return [(a[0] + c[0]) / d, (a[1] + c[1]) / d]; });
  const paint = mix(CREAM, [r / 255, g / 255, b / 255], .22), at = (i, [far, up]) => [pts[i][0] + lean[i][0] * far, y + up, pts[i][1] + lean[i][1] * far], tones = CORNICE.map((c) => times(paint, c[2]).map((v, d) => v * (c[2] < .6 ? [.92, 1.08, 1.3][d] : 1))); // (the street throws brown light up here)
  for (let i = 0; i + 1 < pts.length; i++) for (let j = 0; j + 1 < CORNICE.length; j++) {
    const q = [at(i, CORNICE[j]), at(i + 1, CORNICE[j]), at(i + 1, CORNICE[j + 1]), at(i, CORNICE[j + 1])], t = [tones[j], tones[j], tones[j + 1], tones[j + 1]]; k.face(turned ? q : q.reverse(), turned ? t : t.reverse());
  }
  for (const [i, first] of [[0, true], [pts.length - 1, false]]) { const q = CORNICE.map((c) => at(i, c)), t = tones.map((c) => c); const flip = first === turned; k.face(flip ? q.reverse() : q, flip ? t.reverse() : t); }
}

/** What stands at a front door: 'awning', 'roof' or 'step' (the step alone). */
export const doorKind = (own) => { const t = own * 7.31 % 1; return t < .3 ? 'awning' : t < .72 ? 'roof' : 'step'; };
function door(k, [, x, y, z, nx, nz, own, r, g, b]) {
  // across: to the right for someone in front of the door
  const at = (across, up, far) => [x + nz * across + nx * far, y + up, z - nx * across + nz * far];
  const box = (w, y0, y1, d0, d1, c, under = .45) => {
    const p = (a, u, f) => at(a, u, f), one = [c, c, c, c], low = times(c, under), shade = [low, low, low, low], side = [times(c, .9), times(c, .9), times(c, .9), times(c, .9)];
    k.face([p(-w, y0, d1), p(w, y0, d1), p(w, y1, d1), p(-w, y1, d1)], one); k.face([p(-w, y1, d1), p(w, y1, d1), p(w, y1, d0), p(-w, y1, d0)], one);
    k.face([p(w, y0, d1), p(w, y0, d0), p(w, y1, d0), p(w, y1, d1)], side); k.face([p(-w, y0, d0), p(-w, y0, d1), p(-w, y1, d1), p(-w, y1, d0)], side); if (y0 > 1) k.face([p(-w, y0, d0), p(w, y0, d0), p(w, y0, d1), p(-w, y0, d1)], shade);
  };
  box(.80, -.35, .15, 0, .34, STONE);
  const kind = doorKind(own), trim = mix(CREAM, [r / 255, g / 255, b / 255], .2);
  if (kind === 'roof') { box(.92, 2.62, 2.74, 0, .62, trim); box(.82, 2.50, 2.62, 0, .48, times(trim, .8)); for (const s of [-1, 1]) k.face([at(s * .72, 2.08, .02), at(s * .72, 2.5, .40), at(s * .72, 2.5, .02)], [trim, trim, trim]); }
  if (kind === 'awning') {
    const c = CLOTH[Math.floor(own * 97) % CLOTH.length], deep = times(c, .62), light = times(c, 1.15), w = .88, a = [2.98, .03], b_ = [2.52, .86], e = [2.32, .86];
    k.face([at(-w, b_[0], b_[1]), at(w, b_[0], b_[1]), at(w, a[0], a[1]), at(-w, a[0], a[1])], [light, light, c, c]); k.face([at(-w, e[0], e[1]), at(w, e[0], e[1]), at(w, b_[0], b_[1]), at(-w, b_[0], b_[1])], [c, c, c, c]);
    for (const s of [-1, 1]) k.face([at(s * w, a[0], a[1]), at(s * w, e[0], a[1]), at(s * w, e[0], e[1]), at(s * w, b_[0], b_[1])], [c, deep, c, c]);
    k.face([at(-w, b_[0] - .02, b_[1]), at(-w, a[0] - .02, a[1]), at(w, a[0] - .02, a[1]), at(w, b_[0] - .02, b_[1])], [deep, DARK, DARK, deep]);
  }
}

/** All of it in the order of the race: { position, normal, color, pieces: [{ s, start, count, box }] }, a piece for every `step` metres. */
export function houseTrim({ roofs, doors }, step = 40) {
  const k = maker(), all = [...roofs.map((row) => [row[0], cornice, row]), ...doors.map((row) => [row[0], door, row])].sort((a, b) => a[0] - b[0]), pieces = [];
  for (const [s, make, row] of all) {
    const start = k.position.length / 3; make(k, row); const count = k.position.length / 3 - start; if (!count) continue;
    let it = pieces.at(-1); if (!it || it.s !== Math.floor(s / step)) pieces.push(it = { s: Math.floor(s / step), start, count: 0, box: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity] });
    it.count += count; for (let i = start * 3; i < k.position.length; i += 3) for (let d = 0; d < 3; d++) { const v = k.position[i + d]; it.box[d] = Math.min(it.box[d], v); it.box[d + 3] = Math.max(it.box[d + 3], v); }
  }
  return { position: k.position, normal: k.normal, color: k.color, pieces };
}
