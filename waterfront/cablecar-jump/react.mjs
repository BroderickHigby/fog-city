// Cable car riders who see a car fly over them (owner's trailer storyboard, 2026-11-30: "people hanging off
// of the side of the cable car and then gasp in panic"). Pure: no three.js, no DOM.
//
// The trigger. A body counts as flying over a cable car when it is off the ground, higher than the roof at
// its place (or no more than REACT.under under it, still climbing to it), and its path over the next
// REACT.ahead s passes over the car's footprint widened by REACT.margin. A car on the street, or one in the
// air away from the cable car, starts nothing. Nobody is touched: the flying car passes above the roof
// (cable-car/index.js drops the car's collision circles for a body over its roof).
//
// The reaction, per cable car: idle, then `look` (heads turn up toward the car), then `gasp` (mouth open,
// the free hand up to the head, a flinch down at the knees; the other hand keeps its pole) when the car is
// REACT.gaspEta s from overhead or right over it, then `after` (heads follow it on down the hill), then
// back to idle. A car is not started again for REACT.cool s.
import { clamp, mix } from '../park-life/rig.mjs';

export const REACT = Object.freeze({
  ahead: 1.4, margin: 2.5, under: 1.2, reach: 26,
  gaspEta: 0.35, lookMin: 0.12, gasp: 1.3, after: 1.6, cool: 2.5,
  /** Weight rates (1/s) in and out. */
  rise: 7, fall: 2.2,
});

/**
 * The flying body over cable car `car` ({ x, y: rail top, z, tx, tz }, half length hl, half width hw, height h),
 * of `bodies` ({ x, y, z, vx, vy, vz, grounded }), or null: { body, eta (s to overhead, 0 when over it), over }.
 */
export function flyover(car, bodies, { hl = 4.2, hw = 1.22, h = 3.2, P = REACT } = {}) {
  let best = null;
  for (const b of bodies) {
    if (!b || b.grounded !== false) continue;
    const dx0 = b.x - car.x, dz0 = b.z - car.z;
    if (Math.abs(dx0) > P.reach + 60 || Math.abs(dz0) > P.reach + 60) continue;
    const roof = car.y + h;
    // (sampled along the next `ahead` seconds of its flight)
    for (let k = 0; k <= 14; k++) {
      const t = (k / 14) * P.ahead;
      const x = b.x + (b.vx ?? 0) * t, z = b.z + (b.vz ?? 0) * t, y = b.y + (b.vy ?? 0) * t - 4.905 * t * t;
      const dx = x - car.x, dz = z - car.z;
      const along = dx * car.tx + dz * car.tz, across = -dx * car.tz + dz * car.tx;
      if (Math.abs(along) > hl + P.margin || Math.abs(across) > hw + P.margin) continue;
      if (y < roof - P.under) continue;
      if (!best || t < best.eta) best = { body: b, eta: t, over: t === 0 };
      break;
    }
  }
  return best;
}

export function restingReaction() { return { phase: 'idle', t: 0, w: 0, cool: 0, look: null, count: 0 }; }

/** One step of a cable car's reaction: threat from flyover() (or null), at: the flying body's position now. */
export function stepReaction(st, threat, dt, P = REACT) {
  let { phase, t, w, cool, look, count } = st ?? restingReaction();
  t += dt;
  cool = Math.max(0, cool - dt);
  if (threat) look = [threat.body.x, threat.body.y, threat.body.z];
  if (phase === 'idle' && threat && cool <= 0) { phase = 'look'; t = 0; count++; }
  else if (phase === 'look' && (t >= P.lookMin && (!threat || threat.eta <= P.gaspEta))) { phase = 'gasp'; t = 0; }
  else if (phase === 'gasp' && t >= P.gasp) { phase = 'after'; t = 0; }
  else if (phase === 'after' && t >= P.after) { phase = 'idle'; t = 0; cool = P.cool; }
  const want = phase === 'idle' ? 0 : 1;
  w += (want - w) * (1 - Math.exp(-dt * (want > w ? P.rise : P.fall)));
  if (phase === 'idle' && w < 0.01) { w = 0; look = null; }
  return { phase, t, w, cool, look, count };
}

/**
 * The rider's pose with the reaction in. base: the rider's own pose (park-life/rig.mjs solvePose input);
 * hold: 'L' or 'R', the hand on the pole; rel: the flying car in the rider's root frame [x, y, z] (or null);
 * st: the car's reaction; seed: 0..1 per rider (each reacts a little differently); d: body dims.
 */
export function reactionPose(base, hold, rel, st, seed, d) {
  const w = clamp(st?.w ?? 0, 0, 1);
  if (w <= 0.001 || !rel) return base;
  const free = hold === 'L' ? 'R' : 'L', s = free === 'R' ? 1 : -1;
  // (the head and chest turn to the car and the head tips back to look up at it)
  const bearing = Math.atan2(rel[0], -rel[2]), flat = Math.hypot(rel[0], rel[2]);
  const up = Math.atan2(rel[1] - d.hipY - d.torso, Math.max(0.5, flat));
  const turn = clamp(bearing, -1.4, 1.4), nod = -clamp(up, -0.2, 1.1);
  const gasp = st.phase === 'gasp' ? Math.min(1, st.t / 0.18) * (1 - Math.max(0, (st.t - 1.0) / 0.3)) : st.phase === 'after' ? Math.max(0, 0.35 - st.t * 0.25) : 0;
  const style = seed < 0.45 ? 'head' : seed < 0.8 ? 'mouth' : 'shield';
  // the free hand: to the top of the head, over the mouth, or up as a shield against the car
  const hand = style === 'head' ? { c: [s * -0.1, 0.42, 0.1] } : style === 'mouth' ? { c: [s * -0.16, 0.2, -0.2] } : { c: [s * 0.08, 0.38, -0.32] };
  const elbow = { c: [s * 1, style === 'shield' ? 0 : 0.25, 0] };
  const out = { ...base };
  out.hTurn = mix(base.hTurn ?? 0, turn * 0.6, w);
  out.cTurn = mix(base.cTurn ?? 0, turn * 0.25, w);
  out.hNod = mix(base.hNod ?? 0, nod * 0.75, w);
  out.cBend = mix(base.cBend ?? 0, -0.12 * w + 0.1 * gasp, 1);
  out.hipY = (base.hipY ?? d.hipY) - 0.06 * gasp; // (a flinch down at the knees)
  out.mouth = Math.max(base.mouth ?? 0, w * (0.35 + 0.65 * gasp));
  const k = clamp(w * (0.25 + 0.75 * Math.max(gasp, st.phase === 'look' ? 0.3 : 0)), 0, 1);
  const rest = base['hand' + free] ?? { c: [s * 0.04 * d.H, -(d.upperArm + d.forearm) * 0.97, 0.03] };
  out['hand' + free] = rest.c ? { c: [mix(rest.c[0], hand.c[0], k), mix(rest.c[1], hand.c[1], k), mix(rest.c[2], hand.c[2], k)] } : hand;
  out['elbow' + free] = elbow;
  return out;
}

// ---------------------------------------------------------------- the crowd moment (trailer requests R2)
// In the trailer preset only (index.js crowd()): before the jump the riders with a phone hold it up in the free
// hand and film the taxi (the others watch it), and after the landing they cheer, the free fist up and pumping,
// mouths open; one rider (`keep`) goes on filming. The pole hand never lets go.
export const CROWD = Object.freeze({ rise: 3.2, fall: 2.4, reach: 0.5, faceUp: 0.12 });

/** Smoothed crowd weights: st { film, cheer } (0..1) toward want { film, cheer } (booleans) over dt. */
export function stepCrowd(st, want, dt, P = CROWD) {
  const k = (w, on) => w + ((on ? 1 : 0) - w) * (1 - Math.exp(-dt * (on ? P.rise : P.fall)));
  return { film: k(st?.film ?? 0, want?.film), cheer: k(st?.cheer ?? 0, want?.cheer) };
}

/** The free hand holding a phone up toward rel ([x, y, z], root frame), relative to the shoulder (solvePose { c }). */
export function phoneHand(rel, d, s, P = CROWD) {
  const sh = [s * d.shoulderHalf, d.hipY + d.torso - d.shoulderDrop, 0];
  let v = rel ? [rel[0] - sh[0], rel[1] - sh[1], rel[2] - sh[2]] : [0, 0.3, -1];
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  v = v.map((x) => x / l);
  // (out in front of the face, never behind the shoulder, the screen at eye height or above)
  const c = [v[0] * P.reach, Math.max(P.faceUp, v[1] * P.reach + 0.18), Math.min(-0.22, v[2] * P.reach)];
  c[0] = Math.max(-0.35, Math.min(0.35, c[0] + s * 0.06));
  return c;
}

function headTo(out, base, rel, d, w) {
  if (!rel || w <= 0) return;
  const bearing = Math.atan2(rel[0], -rel[2]), up = Math.atan2(rel[1] - d.hipY - d.torso, Math.max(0.5, Math.hypot(rel[0], rel[2])));
  out.hTurn = mix(base.hTurn ?? 0, clamp(bearing, -1.4, 1.4) * 0.6, w);
  out.cTurn = mix(base.cTurn ?? 0, clamp(bearing, -1.4, 1.4) * 0.25, w);
  out.hNod = mix(base.hNod ?? 0, -clamp(up, -0.2, 1.1) * 0.6, w);
}

/** Before the jump: phone up toward the taxi (phone true) or just watching; w: crowd.film weight. */
export function filmPose(base, hold, rel, w, phone, d) {
  if (w <= 0.001) return base;
  const free = hold === 'L' ? 'R' : 'L', s = free === 'R' ? 1 : -1;
  const out = { ...base };
  headTo(out, base, rel, d, w * 0.85);
  if (phone) {
    const rest = base['hand' + free]?.c ?? [s * 0.04 * d.H, -(d.upperArm + d.forearm) * 0.97, 0.03];
    const c = phoneHand(rel, d, s);
    out['hand' + free] = { c: rest.map((v, i) => mix(v, c[i], w)) };
    out['elbow' + free] = { c: [s * 0.9, -0.5, 0.1] };
  }
  return out;
}

/** After the landing: a cheer (free fist up and pumping, mouth open, a bounce at the knees), or still filming (keep). */
export function cheerPose(base, hold, rel, w, keep, seed, d, clock) {
  if (w <= 0.001) return base;
  const free = hold === 'L' ? 'R' : 'L', s = free === 'R' ? 1 : -1;
  const out = { ...base };
  headTo(out, base, rel, d, w * (keep ? 0.9 : 0.6));
  const beat = Math.sin(clock * (7.5 + seed * 2) + seed * 6.3);
  if (keep) {
    const c = phoneHand(rel, d, s), rest = base['hand' + free]?.c ?? c;
    out['hand' + free] = { c: rest.map((v, i) => mix(v, c[i], w)) };
    out['elbow' + free] = { c: [s * 0.9, -0.5, 0.1] };
    out.mouth = Math.max(base.mouth ?? 0, w * 0.35);
    return out;
  }
  const c = [s * 0.12, 0.6 + 0.07 * beat, -0.06], rest = base['hand' + free]?.c ?? c;
  out['hand' + free] = { c: rest.map((v, i) => mix(v, c[i], w)) };
  out['elbow' + free] = { c: [s * 1, 0.1, 0] };
  out.mouth = Math.max(base.mouth ?? 0, w * (0.55 + 0.35 * Math.abs(beat)));
  out.hipY = (base.hipY ?? d.hipY) - 0.025 * w * Math.max(0, beat);
  out.cBend = mix(base.cBend ?? 0, -0.1, w);
  return out;
}

/** A camera flash on rider k's phone at clock (s): true for 0.06 s about every 1.1 to 2.3 s, each rider its own beat. */
export function flashAt(k, clock) {
  const period = 1.1 + ((k * 0.618) % 1) * 1.2, phase = (k * 0.37) % 1;
  return ((clock / period + phase) % 1) * period < 0.06;
}
