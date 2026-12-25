// Bigfoot's body from what he does (bigfoot-brain.mjs): feet that stay where they were put down, long arms that swing
// against the legs, a head that looks at the player. Render only.
import * as T from 'three';
import { bend } from './animal.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = (t) => t * t * (3 - 2 * t), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** Where he sits on the car: over the ground under it, and behind its middle (m). */
/** How many times his model's size he is (the model is 9 feet tall; here he is 12, to be seen from down the road). */
export const BIG = 1.35;
export const SEAT = Object.freeze({ up: 1.0, back: 1.15 });

export function createBigfootBody(animal, floor) {
  const { root, at } = animal, len = (a, b) => at.get(a).distanceTo(at.get(b));
  const upper = len('thighL', 'shinL'), lower = len('shinL', 'footL'), sole = at.get('footL').y;
  const legs = ['L', 'R'].map((n, i) => ({ n, side: i ? 1 : -1, foot: new T.Vector3(), from: new T.Vector3(), to: new T.Vector3(), up: false, k: 0, lift: 0 }));
  for (const l of legs) animal.aimed('fore' + l.n, 0.02 * l.side, -1, -0.2);
  const hip = new T.Vector3(), ankle = new T.Vector3(), knee = new T.Vector3(), pole = new T.Vector3(), inv = new T.Quaternion();
  let phase = 0, y = null, look = 0, nod = 0, t = 0, ready = false, px = 0, pz = 0, sit = 0;
  const spot = (s, l, lead, out) => { const fx = Math.sin(s.heading), fz = -Math.cos(s.heading); out.set(s.x + fx * lead - fz * l.side * 0.17 * BIG, 0, s.z + fz * lead + fx * l.side * 0.17 * BIG); out.y = floor(out.x, out.z); return out; };

  /** car: { y, grounded } while he rides; p: whom he looks at; onStep(foot) as each foot comes down. */
  function frame(dt, s, { look: p = null, onStep = null } = {}) {
    t += dt;
    if (ready && Math.hypot(s.x - px, s.z - pz) > 5) ready = false;
    px = s.x; pz = s.z;
    if (!ready) { for (const l of legs) spot(s, l, 0, l.foot); y = floor(s.x, s.z); ready = true; }
    const ride = s.mode === 'ride', run = clamp((s.speed - 2.5) / 7, 0, 1), v = s.speed, air = clamp(s.up * 1.5, 0, 1);
    sit += ((ride ? 1 : 0) - sit) * (1 - Math.exp(-dt * 12));
    // the stride: a big man's, longer with speed
    const stride = 1.5 * BIG + 0.23 * v, rate = ride || v < 0.2 ? 0 : v / stride, share = 0.42 + 0.22 * run;
    phase = (phase + rate * dt) % 1;
    legs.forEach((l, i) => {
      const ph = (phase + i * 0.5) % 1, up = rate > 0 && ph < share;
      if (up && !l.up) l.from.copy(l.foot);
      if (up) {
        l.k = ph / share;
        spot(s, l, (stride * (1 - share)) / 2 + (v * share * (1 - l.k)) / rate, l.to);
        l.foot.lerpVectors(l.from, l.to, ease(l.k)); l.lift = Math.sin(Math.PI * l.k) * (0.16 + 0.3 * run); l.foot.y += l.lift;
      } else {
        if (l.up) { l.lift = 0; l.foot.y = floor(l.foot.x, l.foot.z); if (s.up <= 0) onStep?.(l.foot, run); }
        if (rate === 0 && Math.hypot(l.foot.x - s.x, l.foot.z - s.z) > 0.45) { spot(s, l, 0, l.to); l.foot.lerp(l.to, 1 - Math.exp(-dt * 8)); }
        l.k = 0;
      }
      l.up = up;
    });
    const want = floor(s.x, s.z); y += (want - y) * (1 - Math.exp(-dt * 14)); if (Math.abs(want - y) > 1.5) y = want;
    const fx = Math.sin(s.heading), fz = -Math.cos(s.heading), bob = rate > 0 ? Math.cos(phase * 4 * Math.PI + 0.8) * (0.03 + 0.05 * run) : Math.sin(t * 1.6) * 0.008;
    root.rotation.set(0, -s.heading, 0, 'YXZ'); root.scale.setScalar(BIG);
    if (ride) root.position.set(s.x - fx * SEAT.back, (p?.y ?? y) + SEAT.up - 1.16 * BIG + Math.abs(Math.sin(t * 8)) * 0.06, s.z - fz * SEAT.back);
    else root.position.set(s.x, y + s.up - 0.07 - 0.07 * run + bob, s.z);
    const lean = -0.05 - 0.26 * run * (1 - sit) + 0.1 * air, sway = rate > 0 ? Math.sin(phase * 2 * Math.PI) : 0;
    animal.turn('hips', lean * 0.5, sway * 0.12, sway * 0.03);
    animal.turn('spine', lean * 0.4, -sway * 0.1, -sway * 0.03);
    animal.turn('chest', lean * 0.4 + 0.012 * Math.sin(t * 1.6), -sway * 0.22, 0);
    // he looks at the player over his shoulder as he goes: the picture everybody knows
    let yaw = 0, up = 0;
    if (p && !ride) { yaw = clamp(wrap(s.heading - Math.atan2(p.x - s.x, -(p.z - s.z))), -1.5, 1.5); up = clamp(-0.25 + 0.01 * Math.hypot(p.x - s.x, p.z - s.z), -0.25, 0.05); }
    if (ride) { yaw = Math.sin(t * 2.2) * 0.8; up = 0.15; }
    const k = 1 - Math.exp(-dt * 7); look += (yaw - look) * k; nod += (up - nod) * k;
    animal.turn('neck', -lean * 0.5 + nod * 0.4, look * 0.42 + sway * 0.08, 0); animal.turn('head', -lean * 0.6 + nod * 0.6, look * 0.5, sway * 0.03);
    animal.turn('jaw', ride ? 0.3 + 0.2 * Math.sin(t * 9) : 0.03 + 0.12 * run, 0, 0);
    inv.setFromEuler(root.rotation).invert();
    for (const [i, l] of legs.entries()) {
      // arms: against the leg on the other side, bent when he runs; up in the air in a jump; on the car two drumsticks
      const swing = -Math.cos((phase + i * 0.5) * 2 * Math.PI) * (rate > 0 ? 0.42 + 0.5 * run : 0.03), drum = Math.sin(t * 15 + i * Math.PI);
      let ax = l.side * (0.2 + 0.1 * run + 0.7 * air), ay = -1 + 1.3 * air, az = -swing, bx = l.side * 0.04, by = -1 + 0.75 * run + 0.6 * air, bz = -0.16 - swing * 0.4 - 0.75 * run;
      if (sit > 0.01) { ax += (l.side * 0.55 - ax) * sit; ay += (-0.15 + 0.45 * drum - ay) * sit; az += (-0.75 - az) * sit; bx += (l.side * -0.15 - bx) * sit; by += (0.1 + 0.8 * drum - by) * sit; bz += (-0.7 - bz) * sit; }
      animal.aim('arm' + l.n, ax, ay, az); animal.aim('fore' + l.n, bx, by, bz); animal.turn('hand' + l.n, 0, 0, 0);
      animal.joint('thigh' + l.n, hip);
      ankle.copy(l.foot).sub(root.position).applyQuaternion(inv).divideScalar(BIG);
      const kick = l.up ? Math.sin(Math.PI * clamp(l.k * 1.3, 0, 1)) * run : 0;
      ankle.y += sole; ankle.z += 0.3 * kick;
      if (s.up > 0) ankle.set(l.side * 0.2, sole + 0.32, l.side * 0.35);                 // (a jump: one knee up)
      if (sit > 0.01) ankle.lerp(knee.set(l.side * 0.48, hip.y - 0.42, hip.z - 0.62), sit);
      pole.set(l.side * 0.15, 0.1, -1);
      bend(hip, ankle, upper, lower, pole, knee);
      animal.aim('thigh' + l.n, knee.x - hip.x, knee.y - hip.y, knee.z - hip.z);
      animal.aim('shin' + l.n, ankle.x - knee.x, ankle.y - knee.y, ankle.z - knee.z);
      animal.level('foot' + l.n, -0.9 * kick, 0, 0);
    }
  }
  return { frame, feet: () => legs.map((l) => ({ x: l.foot.x, z: l.foot.z, y: l.foot.y, down: !l.up })) };
}
