// Lofted ship hulls, masts, yards and rigging for the Hyde Street Pier fleet.
// Pure geometry on top of the shared Builder (vertex colours). Rigging lines are returned
// as flat [x,y,z, x,y,z, ...] segment lists for one LineSegments mesh.
import {shipPoint, WATER_Y} from './berths.mjs';

/** Plan half-width factor (0..1) at u (-1 stern .. 1 bow). */
export function planWidth(u, form) {
  const a = Math.abs(u);
  if (form.ends === 'square') return Math.pow(Math.max(0, 1 - Math.pow(a, 7)), .16) * (1 - .18 * a * a);
  if (u >= 0) return Math.pow(Math.max(0, 1 - Math.pow(a, form.bowPow ?? 2.1)), .62);
  return Math.pow(Math.max(0, 1 - Math.pow(a, form.sternPow ?? 3.2)), form.sternFull ?? .42);
}
/** Section width factor at height y (below the waterline the hull draws in to the keel). */
export function sectionWidth(y, form) {
  if (y >= 0) return 1 + (form.flare ?? .03) * Math.min(1, y / form.free);
  const t = Math.min(1, -y / form.draft);
  return form.ends === 'square' ? 1 - .25 * t * t : Math.max(.12, Math.pow(1 - Math.pow(t, 2.4), .55));
}
export function sheerAt(u, form) {
  const rise = u >= 0 ? form.sheerBow ?? form.sheerRise : form.sheerRise;
  return form.free + rise * u * u;
}
function halfLength(u, y, form) {
  const h = (y + form.draft) / (sheerAt(u, form) + form.draft);
  const rake = u >= 0 ? form.bowRake ?? 1 : form.sternRake ?? .6;
  return form.length / 2 - rake * (1 - Math.min(1, Math.max(0, h)));
}

/** Bulwark depth at u: raised poop and forecastle decks (form.raised metres) near the ends. */
export function bulwarkAt(u, form) {
  const a = Math.abs(u), r = form.raised ?? 0;
  if (!r) return form.bulwark;
  const lo = u >= 0 ? .80 : .74, t = Math.min(1, Math.max(0, (a - lo) / .05));
  return form.bulwark - r * t * t * (3 - 2 * t);
}

export class Hull {
  constructor(berth, form) {
    this.berth = berth;
    this.form = {length: berth.length, beam: berth.beam, ...form};
  }
  /** World point for hull fraction u, height y (water = 0) and side -1 (port) / 1 (starboard). */
  at(u, y, side, inset = 1) {
    const f = this.form, w = planWidth(u, f) * sectionWidth(y, f) * f.beam / 2 * inset;
    const [x, z] = shipPoint(this.berth, u * halfLength(u, y, f), side * w);
    return [x, WATER_Y + y, z];
  }
  /** World point in the ship frame: along (to the bow), y above water, across (to starboard). */
  p(along, y, across = 0) {
    const [x, z] = shipPoint(this.berth, along, across);
    return [x, WATER_Y + y, z];
  }
  deckY(along) {
    const u = along / (this.form.length / 2);
    const c = Math.max(-1, Math.min(1, u));
    return sheerAt(c, this.form) - bulwarkAt(c, this.form);
  }
  build(kit, near) {
    const f = this.form, n = near ? 44 : 10;
    const us = [];
    for (let i = 0; i <= n; i++) us.push(-1 + 2 * Math.pow(i / n, 1));
    // Levels: keel, bilge, then the paint band edges, then the sheer (per station).
    const bands = f.bands; // [[yTop, colour], ...] ascending; last band runs to the sheer
    const levels = f.base !== undefined ? [f.base] : near ? [-f.draft, -f.draft * .55, -f.draft * .18] : [-f.draft, -f.draft * .3];
    for (const [top] of bands.slice(0, -1)) if (top > levels[levels.length - 1]) levels.push(top);
    const colourOf = (j) => {
      const mid = j + 1 < levels.length ? (levels[j] + levels[j + 1]) / 2 : levels[j] + .01;
      return (bands.find(([top]) => mid < top) ?? bands[bands.length - 1])[1];
    };
    const y = (i, j) => (j < levels.length ? levels[j] : sheerAt(us[i], f));
    const J = levels.length;
    for (const side of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < J; j++) {
          const a = this.at(us[i], y(i, j), side), b = this.at(us[i + 1], y(i + 1, j), side);
          const c = this.at(us[i + 1], y(i + 1, j + 1), side), d = this.at(us[i], y(i, j + 1), side);
          const m = this.p(0, 0), q = [(a[0] + c[0]) / 2 - m[0], 0, (a[2] + c[2]) / 2 - m[2]];
          // Outward: away from the ship's axis line at this station.
          const axis = this.p(((us[i] + us[i + 1]) / 2) * f.length / 2, 0);
          const dir = [(a[0] + c[0]) / 2 - axis[0], 0, (a[2] + c[2]) / 2 - axis[2]];
          if (Math.hypot(dir[0], dir[2]) < 1e-3) dir[0] = q[0], dir[2] = q[2];
          kit.quadFacing(a, b, c, d, colourOf(j), dir);
        }
      }
    }
    // Square ends (scow bow and transom sterns): close them with flat end plates.
    for (const end of f.ends === 'square' ? [0, n] : f.transom ? [0] : []) {
      const out = end === 0 ? -1 : 1, fwd = this.p(out * f.length, 0), c0 = this.p(0, 0);
      const dir = [fwd[0] - c0[0], 0, fwd[2] - c0[2]];
      for (let j = 0; j < J; j++) {
        kit.quadFacing(this.at(us[end], y(end, j), -1), this.at(us[end], y(end, j), 1),
          this.at(us[end], y(end, j + 1), 1), this.at(us[end], y(end, j + 1), -1), colourOf(j), dir);
      }
    }
    // Deck, bulwark inner face and rail cap.
    const inset = (f.beam / 2 - .22) / (f.beam / 2);
    for (let i = 0; i < n; i++) {
      const u0 = us[i], u1 = us[i + 1];
      const d0 = sheerAt(u0, f) - bulwarkAt(u0, f), d1 = sheerAt(u1, f) - bulwarkAt(u1, f);
      kit.quadFacing(this.at(u0, d0, -1, inset), this.at(u1, d1, -1, inset), this.at(u1, d1, 1, inset), this.at(u0, d0, 1, inset), f.deck, [0, 1, 0]);
      if (f.bulwark > 0) for (const side of [-1, 1]) {
        const s0 = sheerAt(u0, f), s1 = sheerAt(u1, f);
        const axis = this.p(((u0 + u1) / 2) * f.length / 2, 0), o = this.at((u0 + u1) / 2, s0, side);
        const inward = [axis[0] - o[0], 0, axis[2] - o[2]];
        kit.quadFacing(this.at(u0, d0, side, inset), this.at(u1, d1, side, inset), this.at(u1, s1, side, inset), this.at(u0, s0, side, inset), f.bulwarkInside ?? f.rail, inward);
        kit.quadFacing(this.at(u0, s0 + .02, side, inset), this.at(u1, s1 + .02, side, inset), this.at(u1, s1 + .02, side, 1.01), this.at(u0, s0 + .02, side, 1.01), f.rail, [0, 1, 0]);
      }
    }
  }
}

/** A vertical box on deck in the ship frame (a deckhouse, a hatch). */
export function house(kit, hull, along, across, length, width, y0, h, wall, roof) {
  const [x, z] = shipPoint(hull.berth, along, across);
  kit.box(x, WATER_Y + y0, z, length, width, h, hull.berth.bow, wall, {top: roof});
}
/** Round spar between two ship-frame points [along, y, across]. */
export function spar(kit, hull, a, b, r, col, sides = 6) {
  kit.rod(hull.p(...a), hull.p(...b), r, col, sides);
}
/** Push one rigging segment between two ship-frame points. */
export function line(lines, hull, a, b) {
  lines.push(...hull.p(...a), ...hull.p(...b));
}
