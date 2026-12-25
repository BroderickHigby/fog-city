// What a race's finish looks and sounds like (issue 560). Pure: no DOM, no WebAudio. index.js shows it.
import { cue } from '../street-events/sounds.mjs';

/** How long the place stands (s); the next game waits for it (sticky/index.js). */
export const SHOW_S = 3.2;

const suffix = (n) => { const t = n % 100; return t > 10 && t < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'; };

// A crowd: bands of noise that rise together and die away one after another, the highest (whistles, claps) first.
const crowd = (gain, seconds) => [
  { wave: 'noise', hz: 700, gain, attack: 0.12, hold: seconds * 0.45, release: seconds * 0.55, filter: { type: 'bandpass', hz: 700, to: 950, q: 0.7 } },
  { wave: 'noise', hz: 1500, gain: gain * 0.7, attack: 0.2, hold: seconds * 0.3, release: seconds * 0.6, filter: { type: 'bandpass', hz: 1500, to: 1900, q: 0.9 } },
  { wave: 'noise', hz: 3200, gain: gain * 0.28, attack: 0.05, hold: seconds * 0.2, release: seconds * 0.5, filter: { type: 'bandpass', hz: 3200, q: 1.2 } },
];
const brass = (at, hz, hold, gain = 0.5) => ({ at, wave: 'sawtooth', hz, gain, attack: 0.015, hold, release: 0.22, unison: 9, filter: { type: 'lowpass', hz: 900, to: 2600, q: 0.7 } });

/** In D major, like every other cue: three quick calls and the whole chord, over a crowd. */
export const TRIUMPH = cue('finish-triumph', 0.34, [
  brass(0, 293.66, 0.07), brass(0.13, 369.99, 0.07), brass(0.26, 440, 0.07), brass(0.42, [293.66, 440, 587.33], 0.75, 0.62),
  { at: 0.42, wave: 'triangle', hz: 1174.66, gain: 0.35, attack: 0.01, hold: 0.6, release: 0.5 },
  ...crowd(0.8, 3),
]);
export const PODIUM = cue('finish-podium', 0.28, [brass(0, 369.99, 0.08), brass(0.16, [293.66, 440], 0.5, 0.55), ...crowd(0.75, 2.4)]);
export const HOME = cue('finish-home', 0.2, [
  { wave: 'triangle', hz: 440, attack: 0.01, hold: 0.06, release: 0.16 }, { at: 0.14, wave: 'triangle', hz: 587.33, attack: 0.01, hold: 0.16, release: 0.4 }, ...crowd(0.7, 1.7),
]);

const PARTY = Object.freeze(['#ffd23e', '#ff5a7a', '#3ec9ff', '#8df0b0', '#ffffff', '#ff9d2e']);
const LOOKS = Object.freeze({
  1: { color: '#ffd23e', pieces: 90, score: TRIUMPH, colors: ['#ffd23e', '#ffe99a', '#ffb300', '#ffffff', '#ff5a7a'] },
  2: { color: '#dfe7ee', pieces: 64, score: PODIUM, colors: ['#dfe7ee', '#ffffff', '#9fb4c4', '#3ec9ff'] },
  3: { color: '#f0a266', pieces: 56, score: PODIUM, colors: ['#f0a266', '#ffd9b8', '#d9793a', '#ffffff'] },
});

/** `place`: 1 to the last. { number, suffix, color, pieces (of confetti), colors, score, rank ('top' or 'home') }. */
export function finishLook(place, { small = false } = {}) {
  const top = LOOKS[place], look = top ?? { color: '#ffffff', pieces: 34, score: HOME, colors: PARTY };
  return { number: String(place), suffix: suffix(place), ...look, pieces: Math.round(look.pieces * (small ? 0.6 : 1)), rank: top ? 'top' : 'home' };
}

/** What stands under the place: what it paid, or nothing. `cents`: reward, purse and prize together. */
export const payLine = (cents) => (cents > 0 ? '+$' + Math.round(cents / 100).toLocaleString('en-US') : '');

/** Is this race event a finish to celebrate? (Not one that was given up or ran out of time.) */
export const celebrates = (e) => Number.isInteger(e?.position) && e.position > 0 && e.how === 'line';

// ---------------------------------------------------------------- the car after the line
/** So long after the line a car that nobody drives slows down by itself (s). */
export const EASE_S = 6;
/** The player's input, or while nobody touches the controls after the line: a firm brake, down to walking pace, along the street (`bend`). */
export function easeOff(input, speed, bend = 0) {
  if (Math.abs(input.throttle ?? 0) > 0.05 || Math.abs(input.steer ?? 0) > 0.05 || (input.brake ?? 0) > 0.05 || input.boost) return input;
  return speed > 1.5 ? { ...input, throttle: -0.75, steer: bend } : input;
}

const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** The place on a line nearest to a point: { x, z, heading, off (m right of the line) }. */
function nearestOn(points, x, z) {
  let best = null, least = Infinity;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], dx = points[i][0] - ax, dz = points[i][1] - az, l = Math.hypot(dx, dz);
    if (!l) continue;
    const k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (l * l))), px = ax + dx * k, pz = az + dz * k, d = Math.hypot(x - px, z - pz);
    if (d < least) { least = d; best = { x: px, z: pz, heading: Math.atan2(dx, -dz), off: ((x - px) * -dz + (z - pz) * dx) / l }; }
  }
  return best;
}
/**
 * How to steer (-1 to 1, right +) so that the car stays on its street where this bends, as far from the middle as it is now.
 * wayAt(x, z, heading, reach): the directed street there, { points }, or null (traffic.mjs). 0 where there is none.
 */
export function followStreet({ x, z, heading, speed }, wayAt) {
  const here = wayAt(x, z, heading, 18), on = here && nearestOn(here.points, x, z);
  if (!on) return 0;
  const lead = 8 + Math.abs(speed) * 0.7, ax = x + Math.sin(heading) * lead, az = z - Math.cos(heading) * lead;
  const far = wayAt(ax, az, heading, 25), to = nearestOn((far ?? here).points, ax, az), off = Math.max(-6, Math.min(6, on.off));
  const tx = to.x + Math.cos(to.heading) * off, tz = to.z + Math.sin(to.heading) * off;
  return Math.max(-0.6, Math.min(0.6, 2.2 * turn(Math.atan2(tx - x, -(tz - z)) - heading)));
}
