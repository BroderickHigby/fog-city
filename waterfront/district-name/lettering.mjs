// The lettering of each district's name (owner, 2026-12-25: "make all the different fonts unique to that place"): its
// font, its color and how large it stands. Pure. lettering.json has the choice, fits.json the measures of each name
// (scripts/assets/district-fonts.py makes the fonts and the measures).
import TABLE from './lettering.json' with { type: 'json' };
import FITS from './fits.json' with { type: 'json' };

/** "Castro/Upper Market" is castro-upper-market in the names of its files. */
export const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** { family, color, glow, stroke, fit: { width, cap, small } (em) } of a district in the city's list; null for no district. */
export function lettering(name) {
  const l = name && FITS[name] ? TABLE[name] : null;
  return l ? { family: 'district ' + slug(name), color: l.color, glow: l.glow ?? null, stroke: l.stroke ?? 0, fit: FITS[name] } : null;
}

/** The size (px) of a name on a screen of w by h: all names look equally tall, and each fits in one line (`room`: px free for it, when less than the screen is). */
export function nameSize({ width, cap, small }, w, h, room = w) {
  const tall = Math.min(80, Math.max(28, h * .075));
  return Math.min(tall / ((cap + small) / 2), w * .84 / width, room / width);
}
