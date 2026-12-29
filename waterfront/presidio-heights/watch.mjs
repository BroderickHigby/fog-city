// What the Presidio Terrace guard does, frame by frame. Pure (node specs run it): plain numbers in and out.
//
// At rest he faces the road, turned a little toward Arguello where cars come from, hands together in front. A car
// or walker within WATCH_M: his body turns toward it (at most TURN_MAX from rest; the head takes the rest of the
// way, up to HEAD_MAX). Within WAVE_M and slower than WAVE_SPEED: he raises his right hand and waves, for at least
// WAVE_HOLD seconds, then not again for WAVE_REST seconds after he lowers it.
import { ACROSS, ALONG, GUARD, gatePoint } from './site.mjs';

export const WATCH_M = 35, WAVE_M = 15, WAVE_SPEED = 6, WAVE_HOLD = 2.4, WAVE_REST = 6;
export const TURN_MAX = 1.2, HEAD_MAX = 1.1, TURN_RATE = 2.2;

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** Heading of a facing direction (x, z): clockwise from north, as the crowd bodies take it (they face -z at 0). */
export const headingOf = (fx, fz) => Math.atan2(fx, -fz);

/** Where he stands and which way he faces at rest. */
export function guardPlan(ground) {
  const [x, z] = gatePoint(GUARD.u, GUARD.t);
  // facing the road (south of the curb), a third of the way toward Arguello (east)
  const fx = -ACROSS[0] * 0.95 - ALONG[0] * 0.32, fz = -ACROSS[1] * 0.95 - ALONG[1] * 0.32;
  return { feet: { x, y: ground(x, z), z }, rest: headingOf(fx, fz) };
}

/** One step. state: null the first time; player: { x, z, speed } or null; dt in seconds. */
export function stepGuard(state, plan, player, dt) {
  const s = state ?? { heading: plan.rest, look: 0, wave: 0, waveFor: 0, rest: 0, time: 0, watching: false };
  const time = s.time + dt;
  let want = plan.rest, look = 0, watching = false, close = false;
  if (player && Number.isFinite(player.x) && Number.isFinite(player.z)) {
    const dx = player.x - plan.feet.x, dz = player.z - plan.feet.z, d = Math.hypot(dx, dz);
    if (d < WATCH_M && d > 0.5) {
      watching = true;
      const toward = wrap(headingOf(dx, dz) - plan.rest);
      const body = Math.max(-TURN_MAX, Math.min(TURN_MAX, toward));
      want = plan.rest + body;
      look = Math.max(-HEAD_MAX, Math.min(HEAD_MAX, toward - body));
      close = d < WAVE_M && Math.hypot(player.speed ?? 0, player.lateral ?? 0) < WAVE_SPEED; // (ground speed: a sideways slide is not slow)
    }
  }
  const turn = wrap(want - s.heading), step = TURN_RATE * dt;
  const heading = wrap(s.heading + Math.max(-step, Math.min(step, turn)));
  const lookNow = s.look + (look - s.look) * Math.min(1, dt * 5);
  // the wave: raised while someone close and slow is there (and for WAVE_HOLD at least), then a rest
  let { wave, waveFor, rest } = s;
  const raising = waveFor > 0 || (close && rest <= 0);
  if (raising) {
    waveFor = close ? Math.max(waveFor, 0.001) + dt : waveFor + dt;
    if (!close && waveFor > WAVE_HOLD) { waveFor = 0; rest = WAVE_REST; }
  } else rest = Math.max(0, rest - dt);
  wave += ((waveFor > 0 ? 1 : 0) - wave) * Math.min(1, dt * 6);
  return { heading, look: lookNow, wave, waveFor, rest, time, watching, pose: poseOf(wave, lookNow, time) };
}

/** The pose for the rig (park-life/rig.mjs solvePose): hands together in front, or the right hand up and waving. */
export function poseOf(wave, look, time) {
  const sway = Math.sin(time * 0.9) * 0.015;
  const rest = { handL: { c: [0.13, -0.43, -0.2] }, handR: { c: [-0.13, -0.42, -0.21] } };
  const w = Math.max(0, Math.min(1, wave)), side = Math.sin(time * 7.5) * 0.09 * w;
  const up = [0.2 + side, 0.36, -0.14];
  const handR = { c: rest.handR.c.map((v, i) => v + (up[i] - v) * w) };
  return { hipY: undefined, cBend: 0.02, cTurn: sway, hTurn: look, hNod: 0.04, handL: rest.handL, handR, elbowR: w > 0.2 ? { c: [0.9, -0.2, 0.1] } : undefined };
}
