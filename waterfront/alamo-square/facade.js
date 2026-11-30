// Facade parts for the Queen Anne houses, drawn on a vertical face: a wall plane with an origin, a direction
// along it and an outward normal. Face coordinates: a along the face (metres from its left end as seen from
// outside), y up, d outward from the wall surface. Every part keeps its back to the wall, so nothing behind a
// wall is drawn.
import { PAT } from './materials.js';
import { tone } from './mesher.js';

export class Face {
  /** A face from (ox, oz) running along (tx, tz) (unit, horizontal); outward normal (-tz, tx). */
  constructor(m, ox, oz, tx, tz, length) {
    this.m = m; this.ox = ox; this.oz = oz; this.tx = tx; this.tz = tz; this.nx = -tz; this.nz = tx; this.length = length;
  }
  pt(a, y, d = 0) { return [this.ox + this.tx * a + this.nx * d, y, this.oz + this.tz * a + this.nz * d]; }

  /** A flat rectangle facing outward at depth d. */
  rect(key, a0, a1, y0, y1, d, col, pat = PAT.plain, light = 0) {
    if (a1 - a0 < 1e-4 || y1 - y0 < 1e-4) return;
    this.m[key].quad(this.pt(a0, y0, d), this.pt(a1, y0, d), this.pt(a1, y1, d), this.pt(a0, y1, d), col, pat, light);
  }

  /** A box between a0..a1, y0..y1, d0..d1 (d1 outward). skip: 'back' (toward the wall), 'top', 'bottom', 'left', 'right'. */
  box(key, a0, a1, y0, y1, d0, d1, col, pat = PAT.plain, skip = 'back', topCol = col) {
    if (a1 - a0 < 1e-4 || y1 - y0 < 1e-4 || d1 - d0 < 1e-4) return;
    const m = this.m[key], p = (a, y, d) => this.pt(a, y, d);
    m.quad(p(a0, y0, d1), p(a1, y0, d1), p(a1, y1, d1), p(a0, y1, d1), col, pat);
    if (!skip.includes('back')) m.quad(p(a1, y0, d0), p(a0, y0, d0), p(a0, y1, d0), p(a1, y1, d0), col, pat);
    if (!skip.includes('left')) m.quad(p(a0, y0, d0), p(a0, y0, d1), p(a0, y1, d1), p(a0, y1, d0), col, pat);
    if (!skip.includes('right')) m.quad(p(a1, y0, d1), p(a1, y0, d0), p(a1, y1, d0), p(a1, y1, d1), col, pat);
    if (!skip.includes('top')) m.quad(p(a0, y1, d1), p(a1, y1, d1), p(a1, y1, d0), p(a0, y1, d0), topCol, pat);
    if (!skip.includes('bottom')) m.quad(p(a0, y0, d0), p(a1, y0, d0), p(a1, y0, d1), p(a0, y0, d1), col, pat);
  }

  /** A wall from a0..a1, y0..y1 at depth 0 with rectangular holes [a0, a1, y0, y1]. */
  wall(a0, a1, y0, y1, holes, col, pat) {
    const xs = new Set([a0, a1]), ys = new Set([y0, y1]);
    for (const h of holes) { xs.add(Math.max(a0, Math.min(a1, h[0]))); xs.add(Math.max(a0, Math.min(a1, h[1]))); ys.add(Math.max(y0, Math.min(y1, h[2]))); ys.add(Math.max(y0, Math.min(y1, h[3]))); }
    const X = [...xs].sort((p, q) => p - q), Y = [...ys].sort((p, q) => p - q);
    // Merge cells into horizontal runs per row to keep the triangle count down.
    for (let j = 0; j < Y.length - 1; j++) {
      const cy = (Y[j] + Y[j + 1]) / 2;
      let start = null;
      for (let i = 0; i <= X.length - 1; i++) {
        const open = i < X.length - 1 && !holes.some((h) => (X[i] + X[i + 1]) / 2 > h[0] && (X[i] + X[i + 1]) / 2 < h[1] && cy > h[2] && cy < h[3]);
        if (open && start === null) start = X[i];
        if (!open && start !== null) { this.rect('paint', start, X[i], Y[j], Y[j + 1], 0, col, pat); start = null; }
      }
    }
  }
}

/**
 * A double-hung window in an opening a0..a1, y0..y1 of a face's wall: reveals, sash, glass (light: lit at
 * night), casing, sill, and optionally a hood, a transom of coloured glass and a pediment.
 */
export function windowUnit(f, a0, a1, y0, y1, c, o = {}) {
  const depth = o.depth ?? 0.16, w = a1 - a0;
  // Reveals.
  f.m.paint.quad(f.pt(a0, y0, 0), f.pt(a0, y0, -depth), f.pt(a0, y1, -depth), f.pt(a0, y1, 0), c.trimShade, PAT.plain);
  f.m.paint.quad(f.pt(a1, y0, -depth), f.pt(a1, y0, 0), f.pt(a1, y1, 0), f.pt(a1, y1, -depth), c.trimShade, PAT.plain);
  f.m.paint.quad(f.pt(a0, y1, 0), f.pt(a0, y1, -depth), f.pt(a1, y1, -depth), f.pt(a1, y1, 0), c.trimShade, PAT.plain);
  f.m.paint.quad(f.pt(a0, y0, -depth), f.pt(a0, y0, 0), f.pt(a1, y0, 0), f.pt(a1, y0, -depth), c.trim, PAT.plain);
  // Glass and sash.
  const gd = -depth + 0.02, tr = o.transom ? Math.min(0.5, (y1 - y0) * 0.2) : 0;
  const glassTop = y1 - tr;
  f.rect('glass', a0, a1, y0, glassTop, gd, o.curtain ? c.curtain : c.pane, PAT.plain, o.lit ? 1 : 0);
  if (tr) {
    f.rect('glass', a0, a1, glassTop, y1, gd, c.stained, PAT.plain, o.lit ? 1 : 0);
    f.box('paint', a0, a1, glassTop - 0.03, glassTop + 0.03, gd, gd + 0.04, c.sash);
  }
  const s = 0.055, mid = y0 + (glassTop - y0) * 0.52;
  f.box('paint', a0, a0 + s, y0, y1, gd, gd + 0.05, c.sash, PAT.plain, 'back');
  f.box('paint', a1 - s, a1, y0, y1, gd, gd + 0.05, c.sash, PAT.plain, 'back');
  f.box('paint', a0 + s, a1 - s, y1 - s, y1, gd, gd + 0.05, c.sash, PAT.plain, 'back');
  f.box('paint', a0 + s, a1 - s, y0, y0 + s * 1.4, gd, gd + 0.05, c.sash, PAT.plain, 'back');
  f.box('paint', a0 + s, a1 - s, mid - 0.03, mid + 0.03, gd + 0.02, gd + 0.07, c.sash, PAT.plain, 'back');
  if (w > 1.05 && !o.wide) f.box('paint', (a0 + a1) / 2 - 0.025, (a0 + a1) / 2 + 0.025, y0, glassTop, gd, gd + 0.04, c.sash);
  // Casing, sill, apron.
  const cw = o.casing ?? 0.1, cd = 0.03;
  if (cw > 0) {
    f.box('paint', a0 - cw, a0, y0, y1 + cw, 0, cd, c.trim, PAT.plain, 'back bottom');
    f.box('paint', a1, a1 + cw, y0, y1 + cw, 0, cd, c.trim, PAT.plain, 'back bottom');
    f.box('paint', a0, a1, y1, y1 + cw, 0, cd, c.trim, PAT.plain, 'back left right bottom');
  }
  f.box('paint', a0 - cw - 0.04, a1 + cw + 0.04, y0 - 0.06, y0, 0, 0.08, c.trim, PAT.plain, 'back');
  if (o.apron) f.box('paint', a0, a1, y0 - 0.32, y0 - 0.06, 0, 0.02, c.accent2 ?? c.trim, PAT.panel, 'back');
  // Hood: a moulded cap on two small brackets; or a pediment.
  if (o.hood) {
    const hy = y1 + cw;
    f.box('paint', a0 - cw - 0.06, a1 + cw + 0.06, hy, hy + 0.10, 0, 0.09, c.accent, PAT.relief, 'back');
    f.box('paint', a0 - cw - 0.12, a1 + cw + 0.12, hy + 0.10, hy + 0.17, 0, 0.16, c.trim, PAT.plain, 'back');
    for (const a of [a0 - cw - 0.02, a1 + cw - 0.05]) f.box('paint', a, a + 0.07, hy - 0.22, hy, 0, 0.08, c.trim);
    if (o.pediment) {
      const top = hy + 0.17, half = w / 2 + cw + 0.12, peak = top + half * 0.42, ca = (a0 + a1) / 2;
      f.m.paint.fan([f.pt(ca - half, top, 0.12), f.pt(ca + half, top, 0.12), f.pt(ca, peak, 0.12)], c.accent2 ?? c.trim, PAT.relief);
      rake(f, ca - half - 0.04, top, ca, peak + 0.06, 0.08, 0.15, c.trim);
      rake(f, ca, peak + 0.06, ca + half + 0.04, top, 0.08, 0.15, c.trim);
    }
  }
}

/** A sloped board from (a0, y0) to (a1, y1) on a face: width w (perpendicular to its run), out to depth d. */
export function rake(f, a0, y0, a1, y1, w, d, col, pat = PAT.plain, d0 = 0) {
  const len = Math.hypot(a1 - a0, y1 - y0), na = -(y1 - y0) / len * w, ny = (a1 - a0) / len * w;
  const p = [[a0, y0], [a1, y1], [a1 + na, y1 + ny], [a0 + na, y0 + ny]];
  const m = f.m.paint, out = [f.nx, 0, f.nz];
  const P = (i, dd) => f.pt(p[i][0], p[i][1], dd);
  m.quadFacing(P(0, d), P(1, d), P(2, d), P(3, d), col, out, pat);
  // The two long edges, each turned away from the board's middle line.
  const side = (i, j, k) => {
    const mid = [(p[i][0] + p[j][0]) / 2 - (p[k][0] + p[(k + 1) % 4][0]) / 2, (p[i][1] + p[j][1]) / 2 - (p[k][1] + p[(k + 1) % 4][1]) / 2];
    const dir = [f.tx * mid[0], mid[1], f.tz * mid[0]];
    m.quadFacing(P(i, d0), P(j, d0), P(j, d), P(i, d), tone(col, 0.9), dir, pat);
  };
  side(0, 1, 2); side(2, 3, 0);
}

/** A turned column standing at face position a, from y0 to y1, centred d out from the wall. */
export function column(f, a, y0, y1, d, r, col, capCol = col) {
  const [x, , z] = f.pt(a, 0, d), h = y1 - y0;
  const prof = [[r * 1.45, y0], [r * 1.45, y0 + 0.08], [r * 1.15, y0 + 0.12], [r * 1.05, y0 + 0.2], [r, y0 + 0.25], [r * 0.82, y0 + h * 0.55],
    [r * 1.0, y0 + h * 0.6], [r * 0.78, y0 + h * 0.64], [r * 0.75, y1 - 0.25], [r * 1.0, y1 - 0.2], [r * 1.2, y1 - 0.12], [r * 1.45, y1 - 0.08], [r * 1.45, y1]];
  f.m.paint.lathe(x, z, prof, col, 8);
  f.box('paint', a - r * 1.5, a + r * 1.5, y1, y1 + 0.06, d - r * 1.5, d + r * 1.5, capCol, PAT.plain, '');
}

/** A balustrade along a face from a0 to a1: base rail, turned balusters, top rail, at y0 (floor) to y0 + h. */
export function balustrade(f, a0, a1, y0, h, d, c, spacing = 0.13) {
  f.box('paint', a0, a1, y0, y0 + 0.07, d - 0.05, d + 0.05, c.trim, PAT.plain, '');
  f.box('paint', a0, a1, y0 + h - 0.06, y0 + h, d - 0.06, d + 0.06, c.trim, PAT.plain, '');
  const n = Math.max(1, Math.round((a1 - a0) / spacing));
  for (let i = 0; i < n; i++) {
    const a = a0 + (i + 0.5) * (a1 - a0) / n, [x, , z] = f.pt(a, 0, d), b = y0 + 0.07, t = y0 + h - 0.06, k = t - b;
    f.m.paint.lathe(x, z, [[0.022, b], [0.022, b + k * 0.12], [0.034, b + k * 0.3], [0.016, b + k * 0.55], [0.02, b + k * 0.8], [0.022, t]], c.trim, 5);
  }
}

/** A row of dentils under a cornice: blocks w wide, every pitch, from a0 to a1 at y0..y1, depth d. */
export function dentils(f, a0, a1, y0, y1, d, col, pitch = 0.11, w = 0.055) {
  const n = Math.floor((a1 - a0) / pitch);
  const off = a0 + ((a1 - a0) - n * pitch) / 2;
  for (let i = 0; i < n; i++) { const a = off + i * pitch + (pitch - w) / 2; f.box('paint', a, a + w, y0, y1, 0, d, col, PAT.plain, 'back top'); }
}

/** Scroll brackets under a projecting cornice: at each a, from y0 to y1, reaching out to d. */
export function brackets(f, list, y0, y1, d, col, w = 0.08) {
  for (const a of list) {
    // A scroll as three stacked blocks that step out toward the top.
    const h = y1 - y0;
    f.box('paint', a - w / 2, a + w / 2, y0, y0 + h * 0.35, 0, d * 0.35, col, PAT.plain, 'back');
    f.box('paint', a - w / 2, a + w / 2, y0 + h * 0.35, y0 + h * 0.7, 0, d * 0.7, col, PAT.plain, 'back');
    f.box('paint', a - w / 2, a + w / 2, y0 + h * 0.7, y1, 0, d, col, PAT.plain, 'back');
    // The drop below the scroll.
    const [x, , z] = f.pt(a, 0, d * 0.25);
    f.m.paint.lathe(x, z, [[0.0, y0 - 0.16], [0.03, y0 - 0.12], [0.022, y0 - 0.05], [0.03, y0]], col, 5);
  }
}

/** A moulded cornice run: frieze band (pattern), bed moulding, dentils, corona and crown. */
export function cornice(f, a0, a1, y, c, o = {}) {
  const fr = o.frieze ?? 0.42, proj = o.proj ?? 0.32;
  // Frieze band on the wall (relief or panels in the accent colour, framed by trim).
  f.box('paint', a0, a1, y - fr, y - 0.06, 0, 0.03, o.friezeCol ?? c.accent2, o.friezePat ?? PAT.relief, 'back');
  f.box('paint', a0, a1, y - fr - 0.05, y - fr, 0, 0.06, c.trim, PAT.plain, 'back');
  f.box('paint', a0, a1, y - 0.06, y, 0, 0.08, c.trim, PAT.plain, 'back');
  if (o.dentils !== false) dentils(f, a0 + 0.04, a1 - 0.04, y, y + 0.09, 0.13, o.dentilCol ?? c.trim);
  f.box('paint', a0 - 0.05, a1 + 0.05, y + 0.09, y + 0.15, 0, 0.17, c.accent, PAT.plain, 'back');
  f.box('paint', a0 - 0.1, a1 + 0.1, y + 0.15, y + 0.27, 0, proj, c.trim, PAT.plain, 'back', c.trimShade);
  f.box('paint', a0 - 0.12, a1 + 0.12, y + 0.27, y + 0.33, 0, proj + 0.04, c.accent, PAT.plain, 'back');
  if (o.brackets) brackets(f, o.brackets, y - fr + 0.02, y + 0.15, proj - 0.04, c.trim, 0.09);
}
