// The sea monster's body from what it does (serpent-brain.mjs): one curve from the head down the neck into the surf and
// along the back in humps; every bone sits on that curve. Render only.
import * as T from 'three';
import { SEA } from './serpent-brain.mjs';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = (t) => t * t * (3 - 2 * t);
const N = 16;
/** How many times its model's size it is, and how high it holds its head over the water (m, before that). */
export const BIG = 1.7;
const HIGH = 34, LOW = -7;

export function createSerpentBody(animal, floor) {
  const { root, at, bones } = animal, link = at.get('s2').distanceTo(at.get('s1'));
  const pts = Array.from({ length: N + 2 }, () => new T.Vector3()), up = new T.Vector3(), back = new T.Vector3(), side = new T.Vector3(), m = new T.Matrix4();
  const head = new T.Vector3(0, LOW, 0), want = new T.Vector3(), face = new T.Vector3(1, 0, 0), look = new T.Vector3();
  const P = [0, 1, 2, 3].map(() => new T.Vector3()), curve = Array.from({ length: 41 }, () => new T.Vector3()), far = new Float32Array(41);
  let clock = 0, jaw = 0.1, coil = 0, ready = false;

  /**
   * s: the brain's state; p: whom it watches { x, y, z } or null; roar, puff (cheeks full): 0 to 1.
   * Frame: the root stands at the foot of the neck, level with the water.
   */
  function frame(dt, s, { look: p = null, roar = 0 } = {}) {
    clock += dt;
    root.position.set(s.x, 0, s.z); root.scale.setScalar(BIG);
    const rise = ease(clamp(s.up, 0, 1)), k = s.strike;
    // where the head wants to be: high over the surf, swaying; drawn back before a strike; on the sand after it
    const tx = p ? (p.x - s.x) / BIG : 40, tz = p ? (p.z - s.z) / BIG : 0, n = Math.hypot(tx, tz) || 1, fx = tx / n, fz = tz / n;
    coil += ((k?.phase === 'coil' || s.wind > 0 ? 1 : 0) - coil) * (1 - Math.exp(-dt * 4));
    const lean = 11 - 15 * coil;
    want.set(fx * lean + Math.sin(clock * 0.7) * 1.6, LOW + (HIGH - LOW) * rise + Math.sin(clock * 1.1) * 0.9 * rise - 3 * coil, fz * lean + Math.cos(clock * 0.6) * 2);
    let quick = 2.6;
    if (k && k.phase !== 'coil') { want.set((k.x - s.x) / BIG - fx * 5, floor(k.x, k.z) / BIG + 2.6, (k.z - s.z) / BIG - fz * 5); quick = k.phase === 'down' ? 9 : 14; }
    if (!ready) { head.copy(want); ready = true; }
    head.lerp(want, 1 - Math.exp(-dt * quick));
    // the neck: up out of the water in a swan's bend, over to the head
    const h = Math.max(0, head.y), flat = Math.hypot(head.x, head.z), hx = flat > 1 ? head.x / flat : fx, hz = flat > 1 ? head.z / flat : fz;
    P[0].set(0, -4, 0); P[1].set(-hx * 7 * rise, Math.max(-4, h * 0.62 + 6 * rise), -hz * 7 * rise);
    P[2].set(head.x - fx * (4 + 5 * rise), head.y + (3 + (k && k.phase !== 'coil' ? 14 : 2)) * rise, head.z - fz * (4 + 5 * rise)); P[3].copy(head);
    for (let i = 0; i <= 40; i++) {
      const t = 1 - i / 40, u = 1 - t, c = curve[i];
      c.set(0, 0, 0).addScaledVector(P[0], u * u * u).addScaledVector(P[1], 3 * u * u * t).addScaledVector(P[2], 3 * u * t * t).addScaledVector(P[3], t * t * t);
      far[i] = i ? far[i - 1] + c.distanceTo(curve[i - 1]) : 0;
    }
    const neck = far[40], way = s.way >= 0 ? 1 : -1;
    for (let j = 0, i = 1; j < pts.length; j++) {
      const d = j * link;
      if (d <= neck) {
        while (i < 40 && far[i] < d) i++;
        pts[j].lerpVectors(curve[i - 1], curve[i], clamp((d - far[i - 1]) / Math.max(1e-6, far[i] - far[i - 1]), 0, 1));
      } else {
        // the back: away from the way it swims, up and down through the water
        const q = d - neck, wave = q * 0.21 + clock * (0.9 + Math.abs(s.v) * 0.09);
        pts[j].set(-6 * Math.sin(q * 0.05), -4 * Math.exp(-q * 0.2) + (1 - Math.exp(-q * 0.2)) * (-2.7 + 4.6 * Math.sin(wave)), -way * q * 0.93);
      }
    }
    // the bones: each lies along the curve, its back side up (carried from the tail to the head, so nothing twists)
    up.set(0, 1, 0);
    for (let j = N; j >= 0; j--) {
      back.subVectors(pts[j + 1], pts[j]).normalize();
      up.addScaledVector(back, -up.dot(back));
      if (up.lengthSq() < 1e-4) up.set(-fx, 0, -fz);
      up.normalize(); side.crossVectors(up, back);
      const b = bones.get(j === N ? 'fan' : 's' + (j + 1));
      b.position.copy(pts[j]); b.quaternion.setFromRotationMatrix(m.makeBasis(side, up, back));
    }
    // the head looks at the player
    look.set(p ? tx - head.x : fx * 40, p ? (p.y + 1) / BIG - head.y : 0, p ? tz - head.z : fz * 40).normalize();
    if (k && k.phase !== 'coil') look.set(fx, k.phase === 'down' ? -0.9 : -0.12, fz).normalize();
    if (rise < 0.9) look.y = look.y * rise + 0.25 * (1 - rise);
    face.lerp(look, 1 - Math.exp(-dt * (k ? 12 : 3.5))).normalize();
    back.copy(face).negate(); side.set(0, 1, 0).cross(back).normalize(); up.crossVectors(back, side);
    const b = bones.get('head'); b.position.copy(head); b.quaternion.setFromRotationMatrix(m.makeBasis(side, up, back));
    jaw += (Math.max(0.1 + 0.05 * Math.sin(clock * 1.6), roar, k?.phase === 'coil' || k?.phase === 'down' ? 0.95 : 0, s.spat > 0 ? 0.9 : 0) - jaw) * (1 - Math.exp(-dt * 12));
    bones.get('jaw').quaternion.setFromAxisAngle(side.set(1, 0, 0), (1 - clamp(jaw, 0, 1.15)) * 0.4);
    root.updateMatrixWorld(true);
  }
  return { frame, /** Its mouth, in the game's frame. */ mouth: (out) => out.copy(head).addScaledVector(face, 6).multiplyScalar(BIG).add(root.position), head, pts, high: () => head.y * BIG, SEA };
}
