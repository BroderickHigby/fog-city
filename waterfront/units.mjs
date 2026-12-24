// US units for every number a player reads (owner, 2026-12-24: "We don't need to put things in kilometers.
// We can put them in miles"). The game runs in metres inside; only the text changes. Speeds are mph already.
// Short ways read in feet (under a tenth of a mile), longer ones in miles.

export const FT_PER_M = 3.28084;
export const M_PER_MI = 1609.344;

/** "40 ft", "350 ft", "0.4 mi", "2.6 mi", "12 mi". */
export function distance(m) {
  const d = Math.max(0, m);
  if (d < M_PER_MI / 10) {
    const ft = d * FT_PER_M;
    return Math.max(0, ft < 100 ? Math.round(ft / 5) * 5 : Math.round(ft / 10) * 10) + ' ft';
  }
  const mi = d / M_PER_MI;
  return (mi < 9.95 ? mi.toFixed(1) : String(Math.round(mi))) + ' mi';
}

/** A length always in miles, for course and route lengths: "3.0 mi". */
export const miles = (m) => (Math.max(0, m) / M_PER_MI).toFixed(1) + ' mi';

/** A short length in whole feet, for gaps and jumps: "38 ft". */
export const feet = (m) => Math.round(Math.max(0, m) * FT_PER_M) + ' ft';
