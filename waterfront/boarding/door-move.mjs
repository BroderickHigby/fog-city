// The fare getting into and out of an open car through its real door, as one move in real time:
// the hand on the handle, the door swings out on its hinge, a step into the opening, sit, one leg
// in and then the other, and the door pulled shut. Getting out is the same path in reverse.
//
// Everything is measured from the car (driver-door/script.mjs layout(): the hinge, the swing, the
// door's length, the sill, the seat), so the four-seat taxi's rear door and a two-seat car's front
// door use the same keys. The seated body and the shoes come from the rider's own seated pose.
// Pure data and maths: no three.js, DOM, clock or Math.random.
import { fill } from './choreography.mjs';
import { side, stanceOf } from '../driver-door/choreography.mjs';
import { layout } from '../driver-door/script.mjs';
import { DOOR_IN, DOOR_OUT } from './door-times.mjs';

/**
 * The move for a car: `door` {hinge, openAngle, length, beltY, thickness, sillY} of the curb-side
 * door (driver-door/index.js readDoors) and `hip` [x, y, z] of the seat it serves. Returns the
 * points the passenger's state machine walks to and from (car frame, headings relative to the
 * car's), or null when the door cannot be used.
 */
export function doorMove(door, hip) {
  const which = door?.hinge[0] < 0 ? 'L' : 'R';
  const lay = door && hip ? layout({ doors: { [which]: door }, driverSide: which, seat: hip }, which) : null;
  if (!lay || lay.gap < 0.6) return null;
  // the walker stands behind the shut door's rear edge, outside its sweep, an arm from the handle
  lay.end = { u: lay.uBody + 0.5, z: lay.zr + (lay.zr - lay.zh > 1.1 ? 0.28 : 0.2), out: -0.45 };
  // both shoes stand behind the open door's card
  lay.stand = { u: lay.uBody + 0.26, z: Math.min(lay.zr - 0.2, Math.max(lay.stand.z, lay.zh + 0.56, lay.zr - 0.55)) };
  lay.seatY = hip[1];
  // the facing on the cushion's edge: a rear door's card is close to the knees, so the rider turns past it
  lay.face = lay.zs - lay.zh < 0.5 ? 1.84 : 1.47;
  // shoes cross the sill well behind the door's front shut line
  lay.cross = Math.max(lay.zh + 0.33, lay.zs - 0.42);
  const at = Object.freeze([lay.sx * lay.end.u, 0, lay.end.z]);
  return Object.freeze({ layout: lay, stance: at, heading: lay.sx * lay.end.out, exit: at, exitHeading: lay.sx * AWAY,
    enter: DOOR_IN, leave: DOOR_OUT });
}
/** The facing (outward) the rider leaves with. */
const AWAY = 1.05;

const hand = (w, at = null, curl = 0) => ({ w, at, curl });
const IDLE = hand(0), STAND = { ref: 'stand' };
const mix = (a, b, k) => ({ u: a.u + (b.u - a.u) * k, z: a.z + (b.z - a.z) * k });

/** The points both directions share: where the shoes stand in the opening and cross the sill. */
function path(lay) {
  const S = side(lay), A = lay.stand, uB = lay.uBody, y = lay.sillY + 0.2, c = lay.cross;
  return { S, A,
    // (O: the limb on the door's side while seated, the rear one while facing out)
    onO: S.gf(A.u + 0.02, A.z + 0.08), onI: S.gf(A.u + 0.03, A.z - 0.09),
    // up beside the sill, over it, and forward inside it
    upI: S.bf(uB + 0.13, y - 0.06, c + 0.12), overI: S.bf(uB - 0.04, y + 0.01, c), insideI: S.bf(uB - 0.16, y - 0.01, c - 0.24),
    upO: S.bf(uB + 0.2, y - 0.1, c + 0.25), overO: S.bf(uB + 0.06, y, c + 0.18), insideO: S.bf(uB - 0.1, y + 0.03, c - 0.06) };
}

/** Getting in from `start` ({u, z, out}: where the walker stands), ending in the exact seated pose. */
export function doorInKeys(lay, start = lay.end) {
  const { S, A, onO, onI, upI, overI, insideI, upO, overO, insideO } = path(lay), F0 = lay.face;
  const B = { u: start.u, z: start.z }, P = mix(B, A, 0.5), stood = S.g(B);
  const STILL = { ref: 'stand', at: { x: stood.x, z: stood.z, yaw: S.yaw(start.out) } };
  return fill([
    { t: 0, phase: 'reach', hips: S.g(B), yaw: S.yaw(start.out), lean: 0, side: 0, twist: 0, nod: 0, look: 0, seat: 0, exact: 0, splay: 1,
      feet: S.feet(STILL, STILL), hands: S.hands(IDLE, IDLE) },
    { t: 0.36, phase: 'pull', hips: S.g({ u: B.u - 0.13, z: B.z - 0.13 }, 0.03), yaw: S.yaw(lay.end.out), lean: 0.22, nod: 0.16, twist: S.toward(-0.22), side: S.toward(-0.08), hands: S.hands(null, hand(1, 'handle', 0.8)) },
    { t: 0.52, hips: S.g({ u: B.u - 0.1, z: B.z - 0.14 }, 0.01), lean: 0.14, nod: 0.08, side: 0, hands: S.hands(null, hand(0.72, 'handle', 0.4)) },
    { t: 0.72, hips: S.g(mix(B, A, 0.07)), yaw: S.yaw(-0.35), lean: 0.06, hands: S.hands(null, hand(0, 'handle', 0)) },
    // the door swings on by itself while the rider walks into the opening, turning the back to the seat
    { t: 0.9, phase: 'step-in', hips: S.g(mix(B, A, 0.18)), yaw: S.yaw(-0.1), lean: 0.04, twist: 0, nod: 0.04,
      feet: S.feet(null, S.gf(P.u - 0.08, P.z + 0.04, 0.07)) },
    { t: 1.16, hips: S.g(mix(B, A, 0.62)), yaw: S.yaw(0.55), feet: S.feet(S.gf(A.u + 0.1, A.z + 0.18, 0.08)) },
    { t: 1.42, phase: 'sit', hips: S.g(mix(B, A, 0.97), 0.05), yaw: S.yaw(F0 * 0.86), lean: 0.14, feet: S.feet(null, { ...onI, lift: 0.06 }) },
    { t: 1.56, hips: S.g(A, 0.17, 0.18), yaw: S.yaw(F0), lean: 0.38, nod: 0.12, seat: 0.18, splay: 0.4, feet: S.feet({ ...onO, lift: 0.03 }),
      hands: S.hands(hand(0.8, 'knee', 0.2), hand(0.4, 'cushion', 0)) },
    // the weight goes onto the cushion's edge, a hand on it and one on the thigh
    { t: 1.8, phase: 'leg-in', hips: S.seat(0.19, 0.02, -0.02), yaw: S.yaw(F0), lean: 0.34, nod: 0.14, seat: 0.55, splay: 0, twist: S.toward(-0.26),
      hands: S.hands(hand(1, 'knee', 0.2), hand(0.8, 'cushion', 0)) },
    // a pivot on the cushion: the legs go in over the sill, the one nearer the front first
    { t: 1.94, hips: S.seat(0.16, 0.02, -0.06), yaw: S.yaw(F0 * 0.95), toes: S.yaw(1.35), splay: -0.6, feet: S.feet(null, upI) },
    { t: 2.12, hips: S.seat(0.15, 0.02, -0.07), yaw: S.yaw(F0 * 0.82), lean: 0.24, nod: 0.08, seat: 0.6, toes: S.yaw(0.6), feet: S.feet(upO, overI),
      hands: S.hands(hand(0.6, 'knee', 0.2), hand(0.7, 'cushion', 0)) },
    { t: 2.32, phase: 'second-leg', hips: S.seat(0.13, 0.01, -0.06), yaw: S.yaw(F0 * 0.6), lean: 0.16, twist: 0, nod: 0.02, seat: 0.7, toes: S.yaw(0.1), feet: S.feet(overO, insideI),
      hands: S.hands(IDLE, hand(0.3, 'cushion', 0)) },
    { t: 2.54, phase: 'close', hips: S.seat(0.1, 0, -0.03), yaw: S.yaw(F0 * 0.28), lean: 0.08, side: S.toward(0.1), twist: S.toward(0.08), look: S.toward(0.35), seat: 0.85, splay: 0.4,
      toes: S.yaw(0), feet: S.feet(insideO, S.sf(0.03)), hands: S.hands(hand(0.8, 'pullShut', 0.5), IDLE) },
    { t: 2.76, hips: S.seat(0.04), yaw: S.yaw(0.12), side: S.toward(0.16), seat: 1, splay: 1, toes: null,
      feet: S.feet(S.sf()), hands: S.hands(hand(1, 'pullShut', 0.7)) },
    { t: DOOR_IN.shut, phase: 'settle', hips: S.seat(0.01), yaw: 0, side: S.toward(0.04), twist: 0, lean: 0.03, look: S.toward(0.1), hands: S.hands(hand(0.9, 'pullShut', 0.5)) },
    { t: DOOR_IN.duration, hips: S.seat(), side: 0, lean: 0, look: 0, exact: 1, hands: S.hands(IDLE) },
  ]);
}

/** Getting out from the exact seated pose, ending in the standing idle at the exit, facing the curb. */
export function doorOutKeys(lay) {
  const { S, A, onO, onI, upI, overI, insideI, upO, overO, insideO } = path(lay), F0 = lay.face;
  const E = lay.end, P = mix(A, E, 0.55), F = stanceOf(lay, E, AWAY);
  return fill([
    { t: 0, phase: 'open', hips: S.seat(), yaw: 0, lean: 0, side: 0, twist: 0, nod: 0, look: 0, seat: 1, exact: 1, splay: 1,
      feet: S.feet(S.sf(), S.sf()), hands: S.hands(IDLE, IDLE) },
    { t: 0.19, exact: 0, look: S.toward(0.35), hands: S.hands(hand(0.5, 'pushOpen', 0.1)) },
    { t: 0.36, hips: S.seat(0.03), yaw: S.yaw(0.08), side: S.toward(0.1), twist: S.toward(0.1), hands: S.hands(hand(1, 'pushOpen', 0.4)) },
    { t: 0.54, hips: S.seat(0.06, 0, -0.01), yaw: S.yaw(0.2), hands: S.hands(hand(0.5, 'pushOpen', 0.1)) },
    // the pivot on the cushion: the legs come out over the sill, the one nearer the door first
    { t: 0.76, phase: 'leg-out', hips: S.seat(0.1, 0, -0.03), yaw: S.yaw(F0 * 0.28), lean: 0.08, side: 0, seat: 0.85, splay: 0.4, toes: S.yaw(0),
      feet: S.feet(insideO, S.sf(0.03)), hands: S.hands(hand(0, 'pushOpen', 0)) },
    { t: 0.98, hips: S.seat(0.13, 0.01, -0.06), yaw: S.yaw(F0 * 0.6), lean: 0.16, twist: 0, look: S.toward(0.1), seat: 0.7, splay: -0.6, toes: S.yaw(0.1), feet: S.feet(overO, insideI), hands: S.hands(hand(0.4, 'knee', 0.1)) },
    { t: 1.18, phase: 'second-leg', hips: S.seat(0.15, 0.02, -0.07), yaw: S.yaw(F0 * 0.82), lean: 0.24, nod: 0.08, look: 0, seat: 0.6, toes: S.yaw(0.6), feet: S.feet(upO, overI),
      hands: S.hands(hand(0.9, 'knee', 0.2), hand(0.7, 'cushion', 0)) },
    { t: 1.36, hips: S.seat(0.17, 0.02, -0.06), yaw: S.yaw(F0 * 0.95), lean: 0.34, toes: S.yaw(1.35), feet: S.feet(onO, upI) },
    { t: 1.56, phase: 'stand', twist: S.toward(-0.26), hips: S.seat(0.24, 0.04, -0.02), yaw: S.yaw(F0), lean: 0.5, nod: 0.16, seat: 0.5, splay: 0.4, toes: null,
      feet: S.feet(null, onI), hands: S.hands(hand(1, 'knee', 0.3), hand(0.8, 'cushion', 0)) },
    { t: 1.82, twist: 0, hips: S.g(A, 0.17, 0.17), lean: 0.4, nod: 0.1, seat: 0.15, hands: S.hands(hand(0.4, 'knee', 0.2), IDLE) },
    // up, and out past the door's rear edge; the hand on its top brings it round
    { t: 2.0, phase: 'step-out', hips: S.g(mix(A, E, 0.08), 0.02), yaw: S.yaw(1.3), lean: 0.1, nod: 0.03, seat: 0, splay: 1, hands: S.hands(IDLE) },
    { t: 2.24, phase: 'shut', hips: S.g(mix(A, E, 0.5)), yaw: S.yaw(0.75), lean: 0.06, look: S.toward(-0.3), feet: S.feet(S.gf(P.u + 0.1, P.z + 0.16, 0.07)),
      hands: S.hands(null, hand(0.5, 'topEnd', 0.3)) },
    { t: 2.48, hips: S.g(mix(A, E, 0.9)), yaw: S.yaw(0.25), lean: 0.1, twist: S.toward(-0.1), feet: S.feet(null, S.gf(F.I.u, F.I.z, 0.07)), hands: S.hands(null, hand(0.7, 'topEnd', 0.4)) },
    { t: 2.7, hips: S.g(E), yaw: S.yaw(0.25), hands: S.hands(null, hand(0, 'topEnd', 0)) },
    { t: 2.88, feet: S.feet(S.gf(F.O.u, F.O.z, 0.05)), yaw: S.yaw(0.65), lean: 0.03, twist: 0, look: 0 },
    { t: DOOR_OUT.duration, phase: 'walk', hips: S.g(E), yaw: S.yaw(AWAY), lean: 0, feet: S.feet(STAND, STAND) },
  ]);
}
