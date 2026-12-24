// The mixer's rules (waterfront/mixer): the call clock, how far the guests see in each weather, what a run pays, and
// the result a run ends with. The guests themselves are guests.mjs. Pure: no DOM.
//
// Numbers a player meets:
//   the call clock      35 s plus 0.55 s a metre from the bar to the cab, rounded to 5 s, kept between 60 and 120 s
//                       (the cab on Laguna St, 115 m away: 100 s; the walk there at the game's walking pace,
//                       1.8 m/s, takes about 70 s, a sprint a third of that)
//   sight               fog 6 m, dusk, blue hour and night 9 m, clear and morning 14 m, in a 60 degree cone; a
//                       guest in a conversation sees about half as far, one on a call 60 %, one walking 85 %
//   corners             three and the run is over ("You're in a quick sync now")
//   pay                 unseen (nobody called out "!") $50 plus up to $30 for the time left; seen but never cornered
//                       $35 plus up to $20; one corner $25 plus up to $15; two corners $20 plus up to $10. Caught,
//                       late or gone: nothing
//   XP                  unseen 150 to 250, seen 100 to 160, one corner 70 to 110, two corners 50 to 80 (the career
//                       keeps 50 to 250)
import { ENDS, pick } from './lines.mjs';
import { distanceText } from '../units.mjs';

export const TICKS_PER_S = 60;
/** The guests' simulation steps every this many sim ticks (10 steps a second; the views ease between steps). */
export const STEP_TICKS = 6;
export const STEP_S = STEP_TICKS / TICKS_PER_S;
export const STEPS_PER_S = TICKS_PER_S / STEP_TICKS;

/** How far a guest sees (m), by the game's weather (art/presets.js WEATHER_CHOICES). */
export const SIGHT = Object.freeze({ fog: 6, dusk: 9, 'blue-hour': 9, night: 9, clear: 14, morning: 14 });
export const sightFor = (weather) => SIGHT[weather] ?? SIGHT.clear;
/** What the card says about the weather (the fog helps). */
export function weatherLine(weather) {
  const r = sightFor(weather);
  if (weather === 'fog') return 'Fog: they see only ' + distanceText(r);
  if (r < SIGHT.clear) return 'Low light: they see ' + distanceText(r);
  return 'Clear: they see ' + distanceText(r);
}

export const CORNERS_MAX = 3;
/** The farthest the cab may be from the bar for the mixer to start (m, straight line). */
export const CAB_MAX_M = 160;
/** The game's walking and running paces on foot (m/s: on-foot.js walks at 0.52 and runs at 0.78 of src/sim/foot.ts 3.5 and 8). */
export const WALK_MS = 1.82;
export const RUN_MS = 6.24;

/** The call clock (s) for a cab `metres` from the bar: the walk there at WALK_MS and some 35 s to spare. */
export function clockFor(metres) {
  const s = 35 + 0.55 * Math.max(0, metres);
  return Math.max(60, Math.min(120, Math.round(s / 5) * 5));
}

/** The pay tiers: unseen, seen, one corner, two corners. */
export const PAY = Object.freeze([
  Object.freeze({ base: 5000, bonus: 3000, xp: 150, xpBonus: 100 }),
  Object.freeze({ base: 3500, bonus: 2000, xp: 100, xpBonus: 60 }),
  Object.freeze({ base: 2500, bonus: 1500, xp: 70, xpBonus: 40 }),
  Object.freeze({ base: 2000, bonus: 1000, xp: 50, xpBonus: 30 }),
]);
export const PAY_MOST = 8000;
export const PAY_LEAST = 2000;

/** The tier of a run that got out: 0 unseen, 1 seen, 2 one corner, 3 two corners. */
export const tierOf = (cornered, spotted) => (cornered > 0 ? Math.min(3, 1 + cornered) : spotted > 0 ? 1 : 0);

/**
 * What a run pays. `escaped`: in the cab in time with corners to spare; `cornered` 0..3; `spotted` how many guests
 * called out; `seconds` from the start to the cab; `clock` the call clock (s). Returns { cents, xp } (both 0 when not
 * escaped).
 */
export function payFor({ escaped, cornered, spotted = 0, seconds, clock }) {
  if (!escaped || cornered >= CORNERS_MAX) return { cents: 0, xp: 0 };
  const p = PAY[tierOf(cornered | 0, spotted | 0)];
  const left = Math.max(0, Math.min(1, 1 - seconds / Math.max(1, clock)));
  // (whole dollars: $54, not $54.37)
  return { cents: p.base + Math.round((p.bonus * left) / 100) * 100, xp: p.xp + Math.round(p.xpBonus * left) };
}

const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : n + ' times');

/**
 * A run's result. how: 'escaped' | 'caught' | 'late' | 'left'. Returns { id, serial, how, escaped, clean (out, never
 * cornered), unseen (out, nobody called out), cornered, spotted, seconds, clock, cents, xp, line, title }.
 */
export function resultOf({ serial, how, cornered, spotted = 0, seconds, clock, u = 0 }) {
  const escaped = how === 'escaped';
  const { cents, xp } = payFor({ escaped, cornered, spotted, seconds, clock });
  const clean = escaped && cornered === 0, unseen = clean && spotted === 0;
  const kind = escaped ? (unseen ? 'unseen' : clean ? 'clean' : 'escaped') : how;
  const s = Math.round(seconds * 10) / 10;
  return {
    id: 'mixer:' + serial, serial, how, escaped, clean, unseen, cornered, spotted, seconds: s, clock, cents, xp,
    line: pick(ENDS[kind] ?? ENDS.left, u),
    title: escaped
      ? 'Out ' + (unseen ? 'unseen ' : '') + 'in ' + clockText(s) + (cornered ? ', cornered ' + times(cornered) : spotted ? ', spotted ' + times(spotted) : '')
      : how === 'caught' ? 'Cornered three times' : how === 'late' ? 'The call started' : 'Left the mixer',
  };
}

/** Seconds as m:ss ("1:05"); tenths dropped. */
export function clockText(seconds) {
  const s = Math.max(0, Math.ceil(seconds - 1e-9));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
