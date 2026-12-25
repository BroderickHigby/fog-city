// How the rider stands on the board: left foot ahead, chest to the right of the street, knees soft, arms out. Every
// number of the stance follows the ride (lean, tuck, air, landing), so it never sits still. Pure: a set of joints
// (../bail/points.mjs) for a board in the world.
import { BODY, JOINTS, add, bend, cross, turn, unit } from '../bail/points.mjs';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const smooth = (u) => { const t = clamp(u, 0, 1); return t * t * (3 - 2 * t); };
/** The deck's top over the ground (m), and half the distance between the feet (m). */
export const DECK = 0.115, STANCE = 0.27;

/** The board's axes in the world for its heading, pitch (up positive) and roll (leaning right positive): { f, r, u }. */
export function boardAxes(heading, pitch = 0, roll = 0) {
  const flat = [Math.sin(heading), 0, -Math.cos(heading)], right = [Math.cos(heading), 0, Math.sin(heading)];
  const f = turn(flat, right, pitch);
  const r = turn(right, f, roll);
  return { f, r, u: unit(cross(r, f)) };
}

/**
 * The joints of a rider. board: { x, y, z (the ground under it), heading, pitch }. how: { lean (rad, right positive),
 * crouch 0..1, tuck 0..1, air 0..1 (in the air), push (s into a kick, or 0), t (s, for the small sway) }.
 */
export function stance(board, how) {
  const { f } = boardAxes(board.heading, board.pitch), r = [Math.cos(board.heading), 0, Math.sin(board.heading)];
  const lean = clamp(how.lean ?? 0, -0.6, 0.6), tuck = how.tuck ?? 0, air = how.air ?? 0, t = how.t ?? 0;
  // (the body leans into a turn about the line of travel, more upright than the pull of the turn alone would have it)
  const up = turn([0, 1, 0], f, lean * 0.85), side = turn(r, f, lean * 0.85);
  const at = [board.x, board.y, board.z], P = Array(JOINTS);
  const crouch = clamp((how.crouch ?? 0) * 0.55 + 0.22 + tuck * 0.42 + air * 0.3, 0, 0.86);
  const lift = add([0, 0, 0], up, DECK + BODY.ankle);
  let footL = add(add(at, f, STANCE), lift), footR = add(add(at, f, -STANCE), lift);
  if (how.push > 0) {
    // The back foot swings down beside the board and pushes the street behind.
    const u = (how.push * 1.35) % 1, down = u < 0.6, w = down ? u / 0.6 : (u - 0.6) / 0.4;
    const along = down ? 0.35 - 0.95 * w : -0.6 + 0.95 * w;
    footR = add(add(add(at, f, along), side, 0.24), [0, 1, 0], BODY.ankle + (down ? 0.02 : 0.3 * Math.sin(Math.PI * w)));
  }
  const legs = BODY.thigh + BODY.calf, hipsUp = DECK + BODY.ankle + legs * (0.985 - 0.62 * crouch);
  // Hips over the board, back a little as the knees bend; the chest leans over them.
  const sway = Math.sin(t * 2.1) * 0.012;
  const hips = add(add(add(at, up, hipsUp), side, -0.05 - 0.2 * crouch + sway), f, 0.02 + tuck * 0.05);
  const fold = 0.16 + crouch * 0.95, spine = turn(turn(up, f, fold), side, -(0.1 + tuck * 0.3));
  const hipAxis = unit(add(f, side, -0.35)), shAxis = unit(add(f, side, -0.55 - tuck * 0.3));
  const chest = add(hips, spine, BODY.torso);
  P[4] = add(hips, hipAxis, BODY.hip); P[5] = add(hips, hipAxis, -BODY.hip);
  P[2] = add(chest, shAxis, BODY.shoulder); P[3] = add(chest, shAxis, -BODY.shoulder);
  P[1] = add(chest, spine, BODY.neck);
  // The head stays up and looks down the street.
  P[0] = add(P[1], unit(add(up, spine, 0.35)), BODY.head);
  const kneeOut = unit(add(side, f, 0.35)), kneeIn = unit(add(side, f, -0.25));
  [P[10], P[11]] = bend(P[4], footL, BODY.thigh, BODY.calf, kneeOut);
  [P[12], P[13]] = bend(P[5], footR, BODY.thigh, BODY.calf, kneeIn);
  // Arms: out for balance; in a tuck one ahead and one along the back; in the air up, the back hand to the board.
  const wave = Math.sin(t * 3.3) * 0.04;
  const wideL = add(add(add(P[2], f, 0.4), up, -0.12 + wave - lean * 0.35 + air * 0.4), side, 0.12);
  const wideR = add(add(add(P[3], f, -0.42), up, -0.1 - wave + lean * 0.35 + air * 0.2), side, 0.05);
  const tuckL = add(add(add(P[2], f, 0.36), up, -0.24), side, 0.16), tuckR = add(add(add(P[3], f, -0.36), up, 0.02), side, -0.14);
  const grab = add(add(at, side, 0.16), up, DECK + 0.02);
  const m = smooth(tuck), g = smooth((air - 0.45) / 0.5);
  const handL = wideL.map((v, i) => v + (tuckL[i] - v) * m), backR = wideR.map((v, i) => v + (tuckR[i] - v) * m), handR = backR.map((v, i) => v + (grab[i] - v) * g);
  const elbow = unit(add([0, -1, 0], side, -0.5));
  [P[6], P[7]] = bend(P[2], handL, BODY.upperArm, BODY.foreArm, elbow);
  [P[8], P[9]] = bend(P[3], handR, BODY.upperArm, BODY.foreArm, elbow);
  return P;
}
