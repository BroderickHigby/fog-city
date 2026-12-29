// When things happen in the move through an open car's own door (door-move.mjs), and the door's swing
// over it. The passenger's state machine, the door and its sounds, and the pose read the same numbers.
// Pure: no three.js, DOM, clock or Math.random.
import { swingTo } from '../driver-door/script.mjs';

/** Times (s, real time) of getting in. */
export const DOOR_IN = Object.freeze({ duration: 3.4,
  contact: 0.38, // the hand is on the handle
  latch: 0.42, // the door unlatches
  open: 1.14, // on its stop
  close: 2.62, // the hand on the armrest starts to pull
  shut: 3.12, // the door meets its seal
});
/** Times (s, real time) of getting out. */
export const DOOR_OUT = Object.freeze({ duration: 3.1,
  contact: 0.34, latch: 0.38, open: 1.08, close: 2.3, shut: 2.86 });

/** The door closing: pulled from rest, still moving when it meets the seal. */
const closing = (t, E) => { const x = (t - E.close) / (E.shut - E.close); return x <= 0 ? 1 : x >= 1 ? 0 : 1 - x * x * (1.65 - 0.65 * x); };
const track = (E) => (t) => (!(t > E.latch) || t >= E.shut ? 0 : t < E.close ? swingTo((t - E.latch) / (E.open - E.latch)) : closing(t, E));
export const doorIn = track(DOOR_IN), doorOut = track(DOOR_OUT);

/**
 * How fast the move plays at time t: [t, rate]. A person does not drop onto a seat or bounce up from it, so the move
 * slows where the hips or the head would go faster than about 1.5 m/s (measured on the drawn body, boarding.spec-node.mjs).
 */
const PACE_IN = [[0.1, 1.12], [0.15, 0.75], [0.18, 0.5], [0.25, 0.5], [0.3, 0.92], [0.5, 0.86], [0.58, 0.6], [0.62, 0.66], [0.67, 1], [0.93, 1.1], [1.04, 0.79],
  [1.12, 0.84], [1.24, 0.9], [1.32, 1.05], [1.46, 0.95], [1.55, 0.66], [1.6, 0.36], [1.64, 0.31], [1.7, 0.31], [1.74, 0.42], [1.8, 1.12],
  [2.72, 1.12], [2.8, 0.62], [2.88, 0.75], [2.96, 1.12]];
const PACE_OUT = [[1.52, 1.12], [1.58, 0.8], [1.63, 0.43], [1.7, 0.36], [1.75, 0.38], [1.8, 0.6], [1.86, 0.88], [1.95, 1.08], [2.06, 0.94], [2.14, 0.77],
  [2.36, 0.87], [2.46, 0.95], [2.5, 0.72], [2.6, 0.75], [2.68, 1.12]];
export function doorPace(t, leaving = false) {
  const P = leaving ? PACE_OUT : PACE_IN;
  let i = 0;
  while (i < P.length && P[i][0] <= t) i++;
  if (!i || i === P.length) return P[i ? i - 1 : 0][1];
  const [a, ra] = P[i - 1], [b, rb] = P[i];
  return ra + (rb - ra) * (t - a) / (b - a);
}
