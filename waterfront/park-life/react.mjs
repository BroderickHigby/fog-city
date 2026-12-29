// How park-life people react to the player. On foot and close, some wave and others look; a car
// nearby gets looks; a sports car rolling past makes the groups that can stop (ACTIVITIES[].stare
// === 'stop') pause, turn and stare: some point, some hold their heads, one takes a photograph.
// Pure: the caller keeps the smoothed weights on the member object it passes in.
import { clamp, rand } from './rig.mjs';
import { side, walk, wave, blendPose } from './moves.mjs';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** How long people look at the place of a loud thing (s), and from how far (m) unless the caller says. */
export const LOUD_S = 3.5, LOUD_M = 45;
export const WAVE_M = 13, LOOK_M = 22, CAR_LOOK_M = 30, CAR_PASS_M = 40;

/**
 * Reaction of member m (with its current activity state st, group frame) to the player at
 * `target` (group frame [x, z]). Updates m.react / m.wave smoothing; returns { weight, kind, bearing }.
 */
export function reactTo(g, m, st, target, o) {
  const dx = target[0] - st.x, dz = target[1] - st.z, d = Math.hypot(dx, dz);
  const bearing = Math.atan2(dx, -dz);
  const waver = rand(m.seed, 'waver') < 0.38, looker = rand(m.seed, 'looker') < 0.82;
  let want = 0, kind = 'look';
  if (o.loud) { // a strike, a pop: all turn to it, and half of them cheer
    want = 1; kind = rand(m.seed, 'loud') < 0.5 ? 'cheer' : 'look';
  } else if (o.away) want = 0; // it is over: they turn back to what they do
  else if (o.onFoot) {
    if (d < WAVE_M && waver && !st.pose.ground) { want = 1; kind = 'wave'; }
    else if (d < LOOK_M && (looker || waver)) want = 1;
  } else if (d < CAR_PASS_M && (o.speed ?? 0) > 2.5 && !st.pose.ground) {
    // park-fun: a car rolls past on the park road. People turn to it; some wave, some cheer with both arms up.
    const fan = rand(m.seed, 'fan');
    want = 1; kind = fan < 0.32 ? 'wave' : fan < 0.5 ? 'cheer' : 'look';
  } else if (d < CAR_LOOK_M + (o.sports ? 12 : 0) && (looker || o.sports)) want = o.sports ? 1 : 0.8;
  if (o.talk) { want = 1; kind = 'talk'; } // the player on foot talks to them (small-talk/)
  else if (o.stare > 0.02) { want = Math.max(want, o.stare); kind = 'stare'; }
  const k = 1 - Math.exp(-o.dt * (want > m.react ? 3 : 1.5));
  m.react += (want - m.react) * k;
  m.wave += ((kind === 'wave' ? 1 : 0) - m.wave) * k;
  m.cheer = (m.cheer ?? 0) + ((kind === 'cheer' ? 1 : 0) - (m.cheer ?? 0)) * k;
  m.talk = (m.talk ?? 0) + ((o.talk ? 1 : 0) - (m.talk ?? 0)) * (1 - Math.exp(-o.dt * 5));
  m.words = (m.words ?? 0) + ((o.talk === 2 ? 1 : 0) - (m.words ?? 0)) * (1 - Math.exp(-o.dt * 5));
  return { weight: m.react, kind, bearing, talk: m.talk, words: m.words, wave: m.wave, cheer: m.cheer, distance: d, car: !!o.loud || !o.onFoot };
}

/** The member's pose and heading with the reaction blended in. */
export function reactionPose(m, st, r, t) {
  const d = m.d, w = clamp(r.weight, 0, 1);
  let pose = st.pose, heading = st.heading;
  const rel = wrap(r.bearing - heading);
  const ground = !!pose.ground;
  if (r.kind === 'stare' && !ground) {
    // stop and turn to the car
    heading = heading + rel * 0.85 * w;
    const rel2 = wrap(r.bearing - heading);
    const style = Math.floor(rand(m.seed, 'stare') * 4);
    const whoa = style === 0 ? { handR: side(1, 0.25, 0.35, -0.55), hNod: -0.1 } // points at it
      : style === 1 ? { handL: side(-1, -0.12, 0.42, 0.12), handR: side(1, -0.12, 0.42, 0.12), elbowL: { c: [-1, 0.2, 0] }, elbowR: { c: [1, 0.2, 0] }, mouth: 0.9 } // hands on the head
      : style === 2 ? { handL: side(-1, -0.12, 0.1, -0.32), handR: side(1, -0.12, 0.1, -0.32), hNod: -0.05 } // a photo
      : { handL: side(-1, -0.18, -0.25, -0.2), handR: side(1, -0.18, -0.22, -0.18), hNod: 0.12 * Math.sin(t * 3) }; // arms crossed, nodding
    const base = { hipY: d.hipY * 0.995, footL: [-d.hipHalf, d.ankleY, 0], footR: [d.hipHalf, d.ankleY, 0] };
    pose = blendPose(pose, { ...base, ...whoa, hTurn: clamp(rel2, -1, 1) * 0.7, cTurn: clamp(rel2, -1, 1) * 0.3 }, w, d);
    return { pose, heading };
  }
  if ((r.talk ?? 0) > 0.02 && !ground && !pose.seated) {
    // they turn all the way to the player who talks to them, and one hand talks too
    const turn = clamp(rel, -Math.PI, Math.PI) * r.talk;
    const stand = { hipY: d.hipY * 0.995, footL: [-d.hipHalf, d.ankleY, 0], footR: [d.hipHalf, d.ankleY, 0], hTurn: 0, cTurn: 0,
      handR: side(1, 0.06, -0.3 + 0.1 * Math.sin(t * 6) * r.words, -0.3 * r.words), hNod: 0.06 * Math.sin(t * 5) * r.words };
    return { pose: blendPose(pose, stand, clamp(r.talk, 0, 1) * 0.9, d), heading: heading + turn };
  }
  // a car going by: people on their feet turn half round to it (the seated keep their seat and turn the head)
  if (r.car && !ground && !pose.seated && st.turnable !== false) heading += clamp(rel, -1.6, 1.6) * 0.55 * w;
  const rel3 = wrap(r.bearing - heading);
  const look = clamp(r.car ? rel3 : rel, -1.25, 1.25) * w;
  pose = { ...pose, hTurn: (pose.hTurn ?? 0) * (1 - w) + look * (ground ? 0.8 : 0.65), cTurn: (pose.cTurn ?? 0) + (ground ? 0 : look * 0.35) };
  if (r.wave > 0.05 && !ground) pose = blendPose(pose, wave(d, t + (m.seed % 7), pose, 1), clamp(r.wave, 0, 1), d);
  if ((r.cheer ?? 0) > 0.05 && !ground) {
    const c = Math.abs(Math.sin(t * 8 + (m.seed % 5)));
    pose = blendPose(pose, { ...pose, handL: side(-1, 0.16 + 0.04 * c, 0.55, -0.08), handR: side(1, 0.16 + 0.04 * c, 0.55, -0.08), elbowL: undefined, elbowR: undefined, mouth: 0.9, hNod: -0.2 }, clamp(r.cheer, 0, 1), d);
  }
  return { pose, heading };
}

/** People keep this far from a car on their lawn (m), and back away from it at this speed (m/s). */
export const BACK_OFF_M = 5.5, BACK_STEP = 1.7;
const mix3 = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
/** Hips lower than this (m) belong to somebody who sits on the ground. */
const SITS = 0.4;
/** Where the player is for the people around: on foot the car stands somewhere else. */
export const playerSpot = ({ car, player, onFoot }) => (onFoot ? player : car) ?? player ?? car ?? null;

/**
 * A car stands or rolls on the lawn next to member m, who would be at (x, z) (world): they walk backwards until it has
 * its room, and return when it is gone (car null). m.back keeps how far they went. Gives the place and the pose with the steps.
 */
export function backOff(m, x, z, car, dt, pose) {
  // (who sits or lies does not slide over the grass)
  if (!m.back && (pose.ground || pose.seated || pose.hipY < SITS)) return { x, z, pose };
  const b = m.back ??= [0, 0], away = Math.hypot(b[0], b[1]), step = BACK_STEP * dt;
  let walking = false;
  if (car) {
    const cx = x + b[0] - car.x, cz = z + b[1] - car.z, cd = Math.hypot(cx, cz), room = Math.min(1, Math.max(0, BACK_OFF_M - cd));
    if (room > 0.02 && cd > 1e-3) { b[0] += (cx / cd) * room * step; b[1] += (cz / cd) * room * step; walking = room > 0.1; }
  } else if (away > 0) {
    const k = Math.min(1, step / away);
    b[0] -= b[0] * k; b[1] -= b[1] * k; walking = away > 0.1;
  }
  m.backing = clamp((m.backing ?? 0) + (walking ? 5 : -3) * dt, 0, 1);
  if (m.backing > 0 && !pose.ground && !pose.seated) {
    m.steps = (m.steps ?? 0) - step / 1.1;
    const w = walk(m.d, m.steps, { stride: 0.5 });
    pose = { ...pose, footL: mix3(pose.footL ?? w.footL, w.footL, m.backing), footR: mix3(pose.footR ?? w.footR, w.footR, m.backing) };
  }
  const at = { x: x + b[0], z: z + b[1], pose };
  if (!car && m.backing === 0 && Math.hypot(b[0], b[1]) < 0.01) m.back = null;
  return at;
}
