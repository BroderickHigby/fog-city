// Rounded numbers without the text (2026-12-24).
//
// `+x.toFixed(2)` writes a number as text and reads it back. The start of the game did that for five numbers of every
// street lamp and for every corner of a draped pavement: 0.3 s on a slow computer. These give the same numbers: a
// division gives the number nearest to n / 100, as reading the text does. Near a tie (12.345) the text still decides.

const UNIT = [1, 10, 100, 1e3, 1e4, 1e5, 1e6];

/** x in whole units (100: hundredths), or NaN where only the text can tell. */
function whole(x, unit) {
  const v = x * unit, n = Math.round(v);
  return Math.abs(v - n) < .499 && n < 1e12 && n > -1e12 ? n : NaN;
}

/** What `+x.toFixed(digits)` gives, up to 6 digits. */
export function fixed(x, digits) {
  const unit = UNIT[digits], n = whole(x, unit);
  return n === 0 ? (x < 0 ? -0 : 0) : n === n ? n / unit : +x.toFixed(digits);
}

const millimeters = (x) => { const n = whole(x, 1000); return n === n ? n : Math.round(+x.toFixed(3) * 1000); };
/** One number for a point on the ground, the same for points that agree to the millimeter (up to 50 km from the origin). */
export const pointKey = (x, z) => millimeters(x) * 1e8 + millimeters(z);
