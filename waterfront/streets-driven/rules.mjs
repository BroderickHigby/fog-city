// The numbers of the streets count (waterfront/streets-driven): the milestones, what they pay, which finished
// street is news, and how a percent and a distance read on the screen. Pure: no DOM, no clock.
//
// Cash comes only at milestones (COMMON pay scale: $50 to $1,000 each), every one paid once:
//   a district at 25, 50, 75 and 100%: by the district's size, $10 a kilometre of street for the whole district
//     ($100 to $1,000), a tenth, a fifth and three tenths of that on the way (at least $50 each);
//   the city at 1, 5, 10, 25, 50, 75 and 100%: $50 to $1,000.
// All of San Francisco pays about $31,000, over many hours of driving.

/** A district's milestones, percent of its drivable metres. */
export const DISTRICT_STEPS = Object.freeze([25, 50, 75, 100]);
/** The city's milestones, percent of all drivable metres. */
export const CITY_STEPS = Object.freeze([1, 5, 10, 25, 50, 75, 100]);
/** What each city milestone pays, cents. */
export const CITY_PAY = Object.freeze({ 1: 5_000, 5: 10_000, 10: 20_000, 25: 40_000, 50: 60_000, 75: 80_000, 100: 100_000 });
const DISTRICT_SHARE = Object.freeze({ 25: 0.1, 50: 0.2, 75: 0.3, 100: 1 });
const DISTRICT_FULL = Object.freeze({ centsPerKm: 1_000, min: 10_000, max: 100_000, round: 5_000 });
const STEP_MIN = 5_000, STEP_ROUND = 1_000;

/** What a district of `metres` of street pays for all of it, cents. */
export function districtFullPay(metres) {
  const raw = Math.round((Math.max(0, metres) / 1000) * DISTRICT_FULL.centsPerKm / DISTRICT_FULL.round) * DISTRICT_FULL.round;
  return Math.max(DISTRICT_FULL.min, Math.min(DISTRICT_FULL.max, raw));
}
/** What a district of `metres` of street pays at `step` (25, 50, 75 or 100), cents; 0 for no step. */
export function districtPay(metres, step) {
  const share = DISTRICT_SHARE[step];
  if (!share) return 0;
  const full = districtFullPay(metres);
  return step === 100 ? full : Math.max(STEP_MIN, Math.round((full * share) / STEP_ROUND) * STEP_ROUND);
}
/** What the city pays at `step`, cents; 0 for no step. */
export const cityPay = (step) => CITY_PAY[step] ?? 0;

/** A street with every block driven is news on the HUD only from this size: a one-block alley is not. */
export const STREET_NEWS = Object.freeze({ blocks: 3, metres: 300 });
/** "Close to done" on the panel page: a street already begun with at most this many blocks left... */
export const CLOSE_LEFT = 2;
/** ... within this distance of the player, m (a couple of minutes' drive); when none is, the nearest two anywhere. */
export const CLOSE_WITHIN_M = 3000;

/** The steps of `steps` passed between `was` (the last one told) and `percent`, lowest first. */
export function stepsPassed(steps, was, percent) {
  const out = [];
  for (const s of steps) if (s > was && percent >= s) out.push(s);
  return out;
}
/** The next step above `percent`, or null at the top. */
export const nextStep = (steps, percent) => steps.find((s) => s > percent) ?? null;

/**
 * A percent for the screen. Never "0%" once something is driven and never "100%" before all of it is:
 * 0.004 reads "0.01%" with two digits, 99.97 reads "99.9%" with one.
 */
export function percentText(percent, digits = 1) {
  if (!(percent > 0)) return '0%';
  if (percent >= 100) return '100%';
  const unit = 10 ** -digits;
  return Math.max(unit, Math.floor(percent / unit + 1e-9) * unit).toFixed(digits) + '%';
}
/** The city's percent: two digits while it is small (one block is 0.005% of San Francisco), then one. */
export const cityPercentText = (percent) => percentText(percent, percent < 10 ? 2 : 1);

const groups = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/** Metres as kilometres: "0.4", "48.4", "1,962" (no unit: the caller adds " km"). */
export function kmNumber(metres) {
  const km = Math.max(0, metres) / 1000;
  return km < 100 ? km.toFixed(1) : groups(Math.round(km));
}
/** "18.6 of 48.4 km". */
export const kmOf = (part, whole) => kmNumber(part) + ' of ' + kmNumber(whole) + ' km';
/** A distance to a place: "350 m" or "2.4 km" (as playground/waypoint.mjs metres()). */
export const awayText = (m) => (m < 950 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(1) + ' km');
