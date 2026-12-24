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
