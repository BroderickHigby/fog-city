// How many seconds two cars are apart, however fast they drive just now. Metres over the player's own speed said so before:
// with the player in a corner at 30 mph every rival who had just left it was three seconds ahead, waited there at 40 mph, and
// was hit by a player who came out with a boost. So the street has a timetable: how long a good car needs to each metre.
// Pure: no DOM, no clock.
//
//   const table = createTimetable(route), form = createForm();
//   form.step(table(now) - table(before), dt);  const seconds = (table(his) - table(mine)) / form.value;
import { speedFor } from './help.mjs';

export const TIMETABLE = Object.freeze({ step: 5, top: 47, grip: 15, away: 15, still: 62 }); // (m; m/s; m/s² in a corner and from a standstill; at `still` m/s it gains nothing more)

/** Returns time(s): the seconds a good car needs from the route's beginning to metre `s`. */
export function createTimetable(route, T = TIMETABLE) {
  const n = Math.ceil(route.length / T.step) + 1, at = new Float64Array(n);
  let v = T.top;
  for (let i = 1; i < n; i++) {
    const s = (i - 1) * T.step, was = v;
    v = Math.max(6, Math.min(T.top, speedFor(route, s, T.top, T.grip), Math.sqrt(v * v + 2 * T.away * Math.max(0, 1 - v / T.still) * T.step)));
    at[i] = at[i - 1] + T.step / ((v + was) / 2);
  }
  return (s) => { const t = Math.max(0, Math.min(n - 1.001, s / T.step)), i = Math.floor(t); return at[i] + (at[i + 1] - at[i]) * (t - i); };
}

export const FORM = Object.freeze({ seconds: 14, least: .4, most: 1.15 });

/** How a driver compares with the timetable over the last seconds: 1 as fast, .5 half as fast. One mistake changes it little. */
export function createForm(F = FORM) {
  let form = 1;
  return {
    /** `gained`: the seconds of the timetable he drove in the last `dt` seconds. */
    step(gained, dt) { form += (Math.max(0, gained) / dt - form) * dt / F.seconds; },
    get value() { return Math.max(F.least, Math.min(F.most, form)); },
  };
}
