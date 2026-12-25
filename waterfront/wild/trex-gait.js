// The T. rex's body from what it does (trex-brain.mjs): feet that stay where they were put down, a body that rides on
// them, a tail that swings against the hips, a neck and jaw for the roar and the snap. Render only.
import * as T from 'three';
import { bend } from './animal.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = (t) => t * t * (3 - 2 * t);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function createGait(animal, floor) {
  const { at, root } = animal;
  const S = ['L', 'R'];
  const hip0 = at.get('hips'), len = (a, b) => at.get(a).distanceTo(at.get(b));
  const upper = len('thighL', 'shinL'), lower = len('shinL', 'footL'), shank = len('footL', 'toesL'), sole = at.get('toesL').y;
  const legs = S.map((n, i) => ({ n, side: i ? 1 : -1, hip: at.get('thigh' + n), foot: new T.Vector3(), from: new T.Vector3(), to: new T.Vector3(), up: false, lift: 0, k: 0, yaw: 0, yaw0: 0, down: false }));
  const g = { x: 0, z: 0, phase: 0, bob: 0, neckYaw: 0, neckPitch: 0, jaw: 0.1, roar: 0, tail: [0, 0, 0, 0, 0, 0], lastHeading: 0, turn: 0, fall: 0, breath: 0, reach: 0, y: 0, lean: 0 };
  const pole = new T.Vector3(0, 0.15, -1), knee = new T.Vector3(), ankle = new T.Vector3(), hip = new T.Vector3(), local = new T.Vector3(), lean = new T.Quaternion(), body = new T.Quaternion(), inv = new T.Quaternion(), e = new T.Euler();
  let ready = false;

  /** Where a foot belongs under the body now, `lead` m ahead. */
  function spot(s, leg, lead, out) {
    const fx = Math.sin(s.heading), fz = -Math.cos(s.heading), across = leg.side * (0.82 - 0.22 * clamp(s.speed / 14, 0, 1));
    out.set(s.x + fx * lead - fz * across, 0, s.z + fz * lead + fx * across);
    out.y = floor(out.x, out.z);
    return out;
  }

  /**
   * One frame. s: the brain's state; look: { x, y, z } what the head follows, or null; steps(foot, strength) is told of
   * each foot that comes down. roar (0 to 1), snap (-1 back .. 1 forward): from the caller.
   */
  function frame(dt, s, { look = null, roar = 0, snap = 0, onStep = null } = {}) {
    // (set down somewhere else: its feet go along)
    if (ready && Math.hypot(s.x - g.x, s.z - g.z) > 5) ready = false;
    g.x = s.x; g.z = s.z;
    if (!ready) { for (const l of legs) { spot(s, l, 0, l.foot); l.yaw = s.heading; } g.lastHeading = s.heading; ready = true; }
    const turn = dt > 0 ? wrap(s.heading - g.lastHeading) / dt : 0; g.lastHeading = s.heading;
    g.turn += (turn - g.turn) * (1 - Math.exp(-dt * 5));
    // the stride: longer and quicker with speed
    const v = Math.max(s.speed, Math.abs(turn) > 0.15 ? 1.6 : 0), run = clamp((v - 4) / 10, 0, 1);
    const stride = 3.6 + 0.42 * v, rate = v < 0.25 ? 0 : v / stride, swingShare = 0.36 + 0.24 * run;
    g.phase = (g.phase + rate * dt) % 1;
    for (let i = 0; i < 2; i++) {
      const l = legs[i], ph = (g.phase + i * 0.5) % 1, up = rate > 0 && ph < swingShare;
      const lead = (stride * (1 - swingShare)) / 2 + v * (swingShare * (1 - clamp(ph / swingShare, 0, 1))) / Math.max(rate, 0.05);
      if (up && !l.up) { l.from.copy(l.foot); l.yaw0 = l.yaw; }
      if (up) {
        l.k = ph / swingShare;
        spot(s, l, lead, l.to);
        l.foot.lerpVectors(l.from, l.to, ease(l.k));
        l.lift = Math.sin(Math.PI * Math.pow(l.k, 0.8)) * (0.55 + 0.75 * run);
        l.foot.y += l.lift;
        l.yaw = l.yaw0 + wrap(s.heading - l.yaw0) * l.k;
      } else {
        if (l.up) { l.foot.y = floor(l.foot.x, l.foot.z); l.lift = 0; onStep?.(l.foot, 0.45 + 0.55 * run); }
        // (standing still: a foot left far from the body steps back under it)
        if (rate === 0 && Math.hypot(l.foot.x - s.x, l.foot.z - s.z) > 2.6) { spot(s, l, 0, l.to); l.foot.lerp(l.to, 1 - Math.exp(-dt * 4)); l.foot.y = floor(l.foot.x, l.foot.z); l.yaw += wrap(s.heading - l.yaw) * (1 - Math.exp(-dt * 4)); }
        l.k = 0;
      }
      l.up = up;
    }
    // the body: over its feet, lowest when both carry, with the head low and the tail up at a run
    g.fall += ((s.mode === 'down' ? 1 : 0) - g.fall) * (1 - Math.exp(-dt * (s.mode === 'down' ? 4.5 : 2.2)));
    const fall = ease(clamp(g.fall, 0, 1));
    const y = (floor(s.x, s.z) + legs[0].foot.y - legs[0].lift + legs[1].foot.y - legs[1].lift) / 3;
    g.y = ready && g.y ? g.y + (y - g.y) * (1 - Math.exp(-dt * 8)) : y;
    const bob = rate > 0 ? Math.cos(g.phase * 4 * Math.PI + 0.9) * (0.10 + 0.13 * run) : 0;
    g.breath += dt;
    const breath = Math.sin(g.breath * 1.7) * 0.025;
    const pitch = -0.05 - 0.10 * run - roar * 0.06 + snap * 0.08, sway = rate > 0 ? Math.sin(g.phase * 2 * Math.PI) * (0.075 - 0.03 * run) : 0;
    g.lean += (clamp(-g.turn * v * 0.012, -0.16, 0.16) - g.lean) * (1 - Math.exp(-dt * 4));
    root.position.set(s.x, g.y - 0.32 - 0.22 * run + bob + breath, s.z);
    root.rotation.set(0, -s.heading, 0, 'YXZ');
    // (on its side after a hit on the leg: it turns about its feet's height and lies on the ribs)
    if (fall > 0.001) { root.rotation.z = -1.42 * fall; root.position.y += 1.05 * fall; const k = 2.4 * fall; root.position.x += -Math.cos(s.heading) * -k * 0.4; root.position.z += -Math.sin(s.heading) * -k * 0.4; }
    animal.turn('hips', pitch, sway * 0.7, g.lean + sway * 0.5);
    animal.turn('spine', 0.02, -sway * 0.5, -sway * 0.3);
    animal.turn('chest', 0.03 + breath, -sway * 0.8, -sway * 0.3);
    // the neck and head: toward what it watches, down and out for a snap, up for a roar
    let yaw = 0, nod = 0;
    if (look) {
      const dx = look.x - s.x, dz = look.z - s.z, d = Math.hypot(dx, dz);
      yaw = clamp(wrap(s.heading - Math.atan2(dx, -dz)), -1.35, 1.35);
      nod = clamp(Math.atan2(look.y + 0.8 - (root.position.y + 6.2), Math.max(4, d - 5)), -0.7, 0.3);
    }
    const kk = 1 - Math.exp(-dt * (snap ? 13 : 3.2));
    g.neckYaw += (yaw - g.neckYaw) * kk; g.neckPitch += (nod - g.neckPitch) * kk;
    g.reach += (snap - g.reach) * (1 - Math.exp(-dt * (snap > 0 ? 22 : 6)));
    g.jaw += (Math.max(0.05 + 0.03 * Math.sin(g.breath * 1.7), roar, Math.abs(snap) * 0.9) - g.jaw) * (1 - Math.exp(-dt * 14));
    const out = g.reach, shake = roar > 0.3 ? Math.sin(g.breath * 31) * 0.022 * roar : 0;
    const ny = g.neckYaw, np = g.neckPitch, low = 0.16 + 0.12 * run;
    animal.turn('neck1', -low - 0.34 * Math.max(0, out) + 0.32 * Math.max(0, -out) + np * 0.35 + roar * 0.10, ny * 0.38 - sway * 0.2, shake);
    animal.turn('neck2', -low - 0.2 * Math.max(0, out) + 0.25 * Math.max(0, -out) + np * 0.25 + roar * 0.12, ny * 0.34, shake * 1.5);
    animal.turn('head', low * 1.5 + 0.35 * Math.max(0, out) - 0.42 * Math.max(0, -out) + np * 0.2 + roar * 0.22, ny * 0.28, sway * 0.3 + shake * 2);
    // (the model's jaw hangs 27 degrees open: 0 shuts it)
    animal.turn('jaw', (1 - clamp(g.jaw, 0, 1.15)) * 0.45, 0, 0);
    // the tail swings after the hips and lies into the turns
    for (let i = 0; i < 6; i++) {
      const want = -g.turn * 0.10 + Math.sin(g.phase * 2 * Math.PI - i * 0.55) * (0.05 + 0.012 * i) * (rate > 0 ? 1 : 0) + Math.sin(g.breath * 0.9 - i * 0.6) * 0.035;
      g.tail[i] += (want - g.tail[i]) * (1 - Math.exp(-dt * (7 - i * 0.7)));
      animal.turn('tail' + (i + 1), i === 0 ? -pitch * 0.8 + 0.02 : -0.012, clamp(g.tail[i], -0.3, 0.3), 0);
    }
    // the arms twitch
    for (const l of legs) { animal.turn('arm' + l.n, -0.25 + 0.12 * Math.sin(g.breath * 3 + l.side) + roar * 0.5, 0, l.side * 0.1); animal.turn('hand' + l.n, 0.3 + roar * 0.4, 0, 0); }
    // the legs: hip to foot, knee ahead, heel behind
    inv.copy(root.quaternion.setFromEuler(root.rotation)).invert();
    for (const l of legs) {
      animal.joint('thigh' + l.n, hip);
      if (fall > 0.02) local.set(l.side * 0.9, hip0.y - 2.9 + Math.sin(g.breath * 9 + l.side * 1.6) * 0.5 * fall, -0.6 + Math.cos(g.breath * 9 + l.side * 1.6) * 0.8 * fall);
      if (fall < 0.98) { ankle.copy(l.foot).sub(root.position).applyQuaternion(inv); if (fall > 0.02) ankle.lerp(local, fall); } else ankle.copy(local);
      // (the toes' joint is over the foot; the heel stands behind and over it, higher as the foot leaves the ground)
      const kick = l.up ? Math.sin(Math.PI * clamp(l.k * 1.25, 0, 1)) : 0, tilt = 0.42 + 0.95 * kick * (0.6 + 0.4 * run);
      const tx = ankle.x, ty = ankle.y + sole, tz = ankle.z;
      ankle.set(tx, ty + shank * Math.cos(tilt), tz + shank * Math.sin(tilt));
      pole.set(l.side * 0.16, 0.2, -1);
      bend(hip, ankle, upper, lower, pole, knee);
      animal.aim('thigh' + l.n, knee.x - hip.x, knee.y - hip.y, knee.z - hip.z);
      animal.aim('shin' + l.n, ankle.x - knee.x, ankle.y - knee.y, ankle.z - knee.z);
      animal.aim('foot' + l.n, tx - ankle.x, ty - ankle.y, tz - ankle.z);
      animal.level('toes' + l.n, -0.9 * kick, wrap(s.heading - l.yaw), 0);
    }
    root.updateMatrixWorld(true);
  }
  /** Where the mouth is now (game frame). */
  const mouth = (out) => { const b = animal.bones.get('jaw'); return out.set(0, 0, -1.6).applyMatrix4(b.matrixWorld); };
  /** For tests: each foot, and whether it stands. */
  const feet = () => legs.map((l) => ({ x: l.foot.x, y: l.foot.y, z: l.foot.z, down: !l.up }));
  return { frame, mouth, feet, state: g, reset() { ready = false; } };
}
