// What the Playground's cards and the city map say, kept short (owner, 2026-12-24: "Way too much text and stuff going on
// on this screen. Remove whatever we don't need. Esp for a mobile game"). Pure: no DOM, no three.js, no clock.

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Why a run ended without a score, as the card says it: [headline, the rest or '']. "Out of time. A delivery robot took the
 * space." is "Out of time" over "A delivery robot took the space." (That there is no score needs no words.)
 */
export function whyEnded(reason) {
  const text = String(reason ?? '').replace(/\s*No score\.?\s*$/i, '').trim();
  const at = text.search(/[.:](\s|$)/);
  if (at < 0) return [text || 'Stopped', ''];
  return [text.slice(0, at), cap(text.slice(at + 1).trim())];
}

/** The `n` things nearest to `me` ({ x, z }) among those `shows(c)` lets through: [{ c, d }], d in metres. */
export function nearby(list, me, shows = () => true, n = 5) {
  if (!me) return [];
  return list.filter(shows).map((c) => ({ c, d: Math.hypot(c.start.x - me.x, c.start.z - me.z) })).sort((a, b) => a.d - b.d).slice(0, n);
}

/** The medals won, in words: "2 gold · 1 bronze"; '' before the first. */
export const medalsWon = (tally) => ['gold', 'silver', 'bronze'].filter((m) => tally?.[m] > 0).map((m) => `${tally[m]} ${m}`).join(' · ');

/** A picture of the city smaller than this (px) is a phone's: all of the city on it is a pile of pins. */
export const SMALL = Object.freeze({ width: 640, height: 400 });
const NEAR_M = 1300, PAD = 46, CLOSEST = 0.6;

/**
 * Where the map opens on a phone: the streets round the player, or the whole way to the waypoint. `points`: the way,
 * [[x, z], ...]. Returns { x, z, k } (k: pixels a metre), or null on a bigger picture and without a player: there the map
 * shows everything.
 */
export function firstView({ W, H, me, points = null }) {
  if (!me || !(W < SMALL.width || H < SMALL.height)) return null;
  if (!points?.length) return { x: me.x, z: me.z, k: Math.min(W, H) / (2 * NEAR_M) };
  let x0 = me.x, x1 = me.x, z0 = me.z, z1 = me.z;
  for (const [x, z] of points) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, k: Math.min(CLOSEST, (W - 2 * PAD) / Math.max(1, x1 - x0), (H - 2 * PAD) / Math.max(1, z1 - z0)) };
}
