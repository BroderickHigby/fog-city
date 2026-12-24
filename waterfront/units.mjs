// Distances in the words the player reads: feet, then miles (owner, 2026-12-24: "miles, never kilometers").
// The world, the rules, the saves and the wire stay in metres; only what is shown goes through here.
// Pure: no DOM.

export const FOOT = 0.3048; // m
export const MILE = 1609.344; // m

const num = (v) => (Number.isFinite(v) ? v : 0);
const groups = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/** Whole feet: "82", "1,250". */
export const feet = (m) => groups(Math.round(Math.max(0, num(m)) / FOOT));
/** Miles to a tenth (whole from 100 on): "0.4", "48.4", "1,962". */
export function miles(m) {
  const mi = Math.max(0, num(m)) / MILE;
  return mi < 99.95 ? mi.toFixed(1) : groups(Math.round(mi));
}
/** A distance to a place, rounded so it does not pretend to aim: "15 ft", "60 ft", "450 ft", "0.3 mi", "12 mi". */
export function distanceText(m) {
  const ft = Math.max(0, num(m)) / FOOT;
  if (ft < 475) return (ft < 30 ? Math.round(ft / 5) * 5 : ft < 100 ? Math.round(ft / 10) * 10 : Math.round(ft / 50) * 50) + ' ft';
  const mi = ft * FOOT / MILE;
  return (mi < 9.95 ? mi.toFixed(1) : groups(Math.round(mi))) + ' mi';
}
/** A distance that counts down while you drive ("camera in 340 ft"): whole feet to 10 under 1,000 ft, else miles. */
export function countdownText(m) {
  const ft = Math.max(0, num(m)) / FOOT;
  return ft < 1000 ? Math.round(ft / 10) * 10 + ' ft' : distanceText(m);
}
/** A reach the player has to be inside of ("Get within 390 ft"): rounded down, so the words never promise too much. */
export function withinText(m) {
  const ft = Math.max(0, num(m)) / FOOT;
  return ft < 1000 ? Math.floor(ft / 10) * 10 + ' ft' : Math.floor((ft * FOOT / MILE) * 10) / 10 + ' mi';
}
/** An exact short length: "82 ft". */
export const feetText = (m) => feet(m) + ' ft';
/** A part of a whole: "11.6 of 30.1 mi". */
export const milesOf = (part, whole) => miles(part) + ' of ' + miles(whole) + ' mi';
