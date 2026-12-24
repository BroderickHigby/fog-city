// How park-life people react to the player. On foot and close, some wave and others look; a car
// nearby gets looks; a sports car rolling past makes the groups that can stop (ACTIVITIES[].stare
// === 'stop') pause, turn and stare: some point, some hold their heads, one takes a photograph.
// Pure: the caller keeps the smoothed weights on the member object it passes in.
import { clamp, rand } from './rig.mjs';
import { side, wave, blendPose } from './moves.mjs';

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
  if (o.stare > 0.02) { want = Math.max(want, o.stare); kind = 'stare'; }
  const k = 1 - Math.exp(-o.dt * (want > m.react ? 3 : 1.5));
  m.react += (want - m.react) * k;
  m.wave += ((kind === 'wave' ? 1 : 0) - m.wave) * k;
  m.cheer = (m.cheer ?? 0) + ((kind === 'cheer' ? 1 : 0) - (m.cheer ?? 0)) * k;
  return { weight: m.react, kind, bearing, wave: m.wave, cheer: m.cheer, distance: d, car: !!o.loud || !o.onFoot };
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
