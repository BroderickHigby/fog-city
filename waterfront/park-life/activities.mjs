// What park-life groups do. Each activity casts its members and gives, for a group clock t
// (seconds), every member's place in the group frame (metres; the group faces -z), heading, lift
// off the ground, a body pose (moves.mjs) and the props in use. Pure and deterministic: the same
// group and t give the same frame. Nobody is hurt, animals are never harmed, and the jokes point
// at tech and venture-capital culture (the stand-up meeting, the founder pitching to ducks, the
// phone call that keeps circling back).
import { TAU, clamp, mix, smooth, rand, bodyDims } from './rig.mjs';
import { stand, hang, walk, run, sit, sitBench, allFours, kneel, lie, laugh, wave, dance, blendPose, side, DANCES } from './moves.mjs';

const ease = smooth;
const ring = (n, r, i, a0 = 0) => { const a = a0 + (i / n) * TAU; return [Math.sin(a) * r, -Math.cos(a) * r, a]; };
/** Heading that faces from (x, z) toward (tx, tz) in the group frame. */
export const face = (x, z, tx, tz) => Math.atan2(tx - x, -(tz - z));
/** A group-frame point in a member's root frame. */
export function toMember(m, p) {
  const dx = p[0] - m.x, dz = p[2] - m.z, c = Math.cos(m.heading), s = Math.sin(m.heading);
  return [dx * c + dz * s, p[1] - (m.lift ?? 0), -dx * s + dz * c];
}
/** A member's root-frame point in the group frame. */
export function fromMember(m, p) {
  const c = Math.cos(m.heading), s = Math.sin(m.heading);
  return [m.x + p[0] * c - p[2] * s, p[1] + (m.lift ?? 0), m.z + p[0] * s + p[2] * c];
}
const shoulderOf = (d, s) => [s * d.shoulderHalf, d.hipY + d.torso - d.shoulderDrop, 0];
const cyc = (t, period) => ((t % period) + period) % period;
const pulse = (u, a, b, fade = 0.5) => clamp(Math.min((u - a) / fade, (b - u) / fade), 0, 1);
const adult = (role, o = {}) => ({ kind: 'adult', role, ...o });
const child = (role, o = {}) => ({ kind: 'child', role, ...o });

/** A walking member moving from p0 to p1 over [t0, t1] (group frame), with a matching gait. */
function stroll(d, u, t0, t1, p0, p1, o = {}) {
  const k = clamp((u - t0) / (t1 - t0), 0, 1), e = o.linear ? k : ease(k);
  const x = mix(p0[0], p1[0], e), z = mix(p0[1], p1[1], e);
  const dist = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  const moving = k > 0 && k < 1 && dist > 0.05;
  const heading = dist > 0.05 ? face(p0[0], p0[1], p1[0], p1[1]) : o.heading ?? 0;
  const stride = 0.58 * d.H / 1.72;
  const pose = moving ? walk(d, (dist * e) / (2 * stride) + (o.phase ?? 0), { stride }) : stand(d);
  return { x, z, heading, pose, moving };
}

// --- the catalog ---------------------------------------------------------------------------
export const ACTIVITIES = {};
const def = (key, spec) => { ACTIVITIES[key] = { key, ...spec }; };

def('drum-circle', {
  label: 'Drum circle with dancers', radius: 5.2, stare: 'look',
  cast: () => [...Array.from({ length: 6 }, (_, i) => adult('drummer', { seat: i })), adult('dancer', { style: 'sway' }), adult('dancer', { style: 'twist' }), adult('dancer', { style: 'armsUp', dizzy: true })],
  frame(g, t, ms) {
    const out = [], props = [], beat = t * 2.1;
    for (const m of ms) {
      const d = m.d;
      if (m.role === 'drummer') {
        const [x, z] = ring(6, 3.3, m.seat, 0.3);
        const pattern = [[0, 1], [0, 0.5, 1, 1.5], [0, 1, 1.5], [0.5, 1.5], [0, 0.75, 1.5], [0, 0.5, 1]][m.seat];
        const bar = cyc(beat + m.seat * 0.13, 2);
        // the pattern's strikes alternate hands; each hand rises between its own strikes
        const lift = (s) => {
          const mine = pattern.filter((_, k) => (k % 2 === 0) === (s < 0));
          if (!mine.length) return 0.05;
          let since = 9, gap = 2;
          mine.forEach((p, k) => { const dt = cyc(bar - p, 2); if (dt < since) { since = dt; gap = cyc((mine[(k + 1) % mine.length] - p), 2) || 2; } });
          return 0.15 * Math.sin(clamp(since / gap, 0, 1) * Math.PI);
        };
        const top = 0.56;
        const pose = { ...sit(d, 'knees', { bend: 0.28 }), footL: [-0.3, d.ankleY, -0.5], footR: [0.3, d.ankleY, -0.5], kneeL: [-1, 0.6, -0.2], kneeR: [1, 0.6, -0.2],
          handL: [-0.09, top + 0.02 + lift(-1), -0.43], handR: [0.09, top + 0.02 + lift(1), -0.43], elbowL: [-1, -0.3, 0.3], elbowR: [1, -0.3, 0.3],
          hNod: 0.25 + 0.12 * Math.abs(Math.sin(beat * Math.PI)), hTilt: 0.08 * Math.sin(beat * 0.5 + m.seat) };
        const heading = face(x, z, 0, 0);
        out.push({ x, z, heading, pose });
        const c = Math.cos(heading), s = Math.sin(heading);
        props.push({ type: 'djembe', x: x + 0.44 * s, y: 0, z: z - 0.44 * c, yaw: heading, pitch: 0.18 });
      } else {
        const k = ms.indexOf(m) - 6, ang = k * 2.1 + t * 0.12;
        const x = Math.sin(ang) * 1.15, z = -Math.cos(ang) * 1.15;
        let pose = dance(d, m.style, beat * 0.5 + k * 0.4);
        let heading = face(x, z, 0, 0) + Math.PI + (pose.turn ?? 0) + 0.6 * Math.sin(t * 0.21 + k);
        if (m.dizzy) {
          const u = cyc(t, 19);
          if (u > 12 && u < 14.5) { heading += ease((u - 12) / 2.5) * TAU * 2; pose = dance(d, 'armsUp', beat); }
          else if (u >= 14.5 && u < 17.5) { const w = (17.5 - u) / 3; pose = laugh(d, t, { ...stand(d), pLean: 0.22 * w * Math.sin(u * 5), cLean: -0.18 * w * Math.sin(u * 5 + 0.6), footL: [-0.2, d.ankleY, 0.05], footR: [0.2, d.ankleY, -0.05] }); }
        }
        out.push({ x, z, heading, pose });
      }
    }
    return { members: out, props };
  },
});

def('skate-ring', {
  label: 'Roller skaters dancing in a ring', radius: 8.5, stare: 'look', onRoad: true,
  cast: () => Array.from({ length: 7 }, (_, i) => adult('skater', { skates: true, slot: i })),
  frame(g, t, ms) {
    const out = [], a = 7.2, b = 3.3, speed = 2.3, per = TAU * Math.sqrt((a * a + b * b) / 2) / speed;
    for (const m of ms) {
      const d = m.d, i = m.slot, th = ((t + i * per / 7) / per) * TAU, x = Math.cos(th) * a, z = Math.sin(th) * b;
      const tx = -Math.sin(th) * a, tz = Math.cos(th) * b;
      let heading = Math.atan2(tx, -tz);
      const stroke = (t * 0.75 + i * 0.37) % 1, push = Math.sin(stroke * TAU), s = Math.sign(push);
      let pose = {
        hipY: d.hipY * 0.9, cBend: 0.28, pLean: -0.1 * push, cLean: 0.12 * push, hNod: -0.2,
        footL: [-d.hipHalf - (s < 0 ? 0.34 * -push : 0.02), d.ankleY + (s > 0 ? 0.05 * push : 0), s < 0 ? 0.25 * -push : -0.05],
        footR: [d.hipHalf + (s > 0 ? 0.34 * push : 0.02), d.ankleY + (s < 0 ? 0.05 * -push : 0), s > 0 ? 0.25 * push : -0.05],
        toeL: -0.35, toeR: 0.35,
        handL: side(-1, 0.35 + 0.1 * push, -0.2 + 0.15 * push, -0.1), handR: side(1, 0.35 - 0.1 * push, -0.2 - 0.15 * push, -0.1),
      };
      const u = cyc(t + i * 3.7, 16);
      if (u < 1.4) heading += ease(u / 1.4) * TAU; // a spin
      else if (i % 3 === 0 && u > 6 && u < 9) { // backwards, clapping
        heading += Math.PI;
        const clap = Math.abs(Math.sin(t * 7));
        pose = { ...pose, cBend: 0.15, handL: side(-1, -0.05 + 0.1 * clap, 0.35, -0.2), handR: side(1, -0.05 + 0.1 * clap, 0.35, -0.2) };
      } else if (i % 3 === 1 && u > 9 && u < 11) { // shoot the duck
        const k = pulse(u, 9, 11, 0.5);
        pose = blendPose(pose, { hipY: d.hipY * 0.42, cBend: 0.55, footL: [-0.1, d.ankleY, 0.12], footR: [0.12, d.ankleY + 0.18, -0.75], kneeL: [-0.3, 0.4, -1], handL: side(-1, 0.3, -0.25, -0.35), handR: side(1, 0.3, -0.25, -0.35), hNod: -0.4 }, k, d);
      } else if (i % 3 === 2 && u > 3 && u < 6) {
        pose = { ...pose, handL: side(-1, 0.25, 0.5, -0.1), handR: side(1, 0.25, 0.5, -0.1), hNod: -0.4 };
      }
      out.push({ x, z, heading, pose });
    }
    return { members: out, props: [{ type: 'speaker', x: 0, y: 0, z: 0, yaw: t * 0 }] };
  },
});

def('swing-class', {
  label: 'Swing dance class', radius: 7, stare: 'stop',
  cast: () => [adult('teacher', { lead: true, couple: 0 }), adult('teacher', { lead: false, couple: 0 }),
    ...[1, 2, 3].flatMap((c) => [adult('student', { lead: true, couple: c }), adult('student', { lead: false, couple: c })])],
  frame(g, t, ms) {
    const out = new Array(ms.length), spots = [[0, -4.2, Math.PI], [-3.3, 1], [0, 1.2], [3.3, 0.9]];
    for (let c = 0; c < 4; c++) {
      const lead = ms.find((m) => m.couple === c && m.lead), fol = ms.find((m) => m.couple === c && !m.lead);
      const late = c === 2 ? 0.35 : 0, beat = (t - late) * 2.3, count = cyc(beat, 8), [cx, cz] = spots[c];
      const bump = c === 2 && cyc(beat, 32) > 24 && cyc(beat, 32) < 31;
      const rock = count >= 6 ? Math.sin(((count - 6) / 2) * Math.PI) : 0;
      let gap = 1.05 + 0.28 * rock - (bump ? 0.45 * pulse(cyc(beat, 32), 24, 31, 1.5) : 0);
      const turn = count >= 2 && count < 5 ? ease((count - 2) / 3) : 0;
      const axis = 0.3 * Math.sin(t * 0.17 + c);
      const ax = Math.cos(axis), az = Math.sin(axis);
      const lx = cx - ax * gap / 2, lz = cz - az * gap / 2, fx = cx + ax * gap / 2, fz = cz + az * gap / 2;
      const step = (d, k) => {
        const tri = count < 6 ? Math.sin((count % 2) * Math.PI) * 0.06 : 0;
        return { hipY: d.hipY * (0.95 - 0.02 * Math.abs(Math.sin(beat * Math.PI))), cBend: -0.05 * rock + 0.05,
          footL: [-d.hipHalf * 1.2, d.ankleY + (count % 2 < 1 ? tri : 0), 0.05 * k], footR: [d.hipHalf * 1.2, d.ankleY + (count % 2 >= 1 ? tri : 0), -0.05 * k] };
      };
      const hold = [(lx + fx) / 2, 0, (lz + fz) / 2];
      const L = { x: lx, z: lz, heading: face(lx, lz, fx, fz) };
      const F = { x: fx, z: fz, heading: face(fx, fz, lx, lz) + turn * TAU };
      const handY = 0.95 + 0.85 * Math.sin(turn * Math.PI);
      const lp = { ...step(lead.d, 1), handL: toMember(L, [hold[0], handY, hold[2]]), elbowL: [-1, -0.5, 0.3], handR: turn > 0 ? side(1, 0.15, -0.35, -0.15) : toMember(L, [fx - az * 0.25, 1.05, fz + ax * 0.25]), hNod: 0.1 };
      const fp = { ...step(fol.d, -1), handR: toMember(F, [hold[0], handY, hold[2]]), elbowR: [1, -0.5, 0.3], handL: turn > 0 ? side(-1, 0.45, -0.1, 0) : side(-1, 0.2, -0.25, -0.15), hNod: 0.1 };
      out[ms.indexOf(lead)] = { ...L, pose: bump ? laugh(lead.d, t, lp, { hands: false }) : lp };
      out[ms.indexOf(fol)] = { ...F, pose: bump ? laugh(fol.d, t, fp, { hands: false }) : fp };
      if (c === 0) { for (const m of [lead, fol]) { const o = out[ms.indexOf(m)]; const x = o.x, z = o.z; o.x = spots[0][0] + (x - cx); o.z = spots[0][1] + (z - cz); } }
    }
    return { members: out, props: [{ type: 'speaker', x: 2.2, y: 0, z: -4.6, yaw: Math.PI }] };
  },
});

def('tai-chi', {
  label: 'Tai chi in slow unison', radius: 6.5, stare: 'stop',
  cast: () => [adult('teacher'), ...Array.from({ length: 6 }, (_, i) => adult('student', { slot: i, late: i === 4, watch: i === 1 }))],
  frame(g, t, ms) {
    const out = [];
    for (const m of ms) {
      const d = m.d, teacher = m.role === 'teacher';
      const x = teacher ? 0 : ((m.slot % 3) - 1) * 2.3, z = teacher ? -3.6 : 0.4 + Math.floor(m.slot / 3) * 2.3;
      const heading = teacher ? Math.PI : 0;
      const u = (t - (m.late ? 0.9 : 0)) / 9, ph = u * TAU, sw = Math.sin(ph);
      const wrong = m.late ? -1 : 1;
      const arm = (s, off) => side(s, 0.25 + 0.2 * Math.sin(ph * wrong + off), -0.05 + 0.32 * Math.cos(ph * wrong + off), -0.32 - 0.08 * Math.sin(ph + off));
      let pose = {
        hipY: d.hipY * (0.9 - 0.02 * Math.cos(2 * ph)), px: 0.12 * sw, pTurn: 0.25 * sw, cTurn: 0.12 * sw, hTurn: 0.2 * sw, hNod: 0.05,
        footL: [-0.3, d.ankleY, 0.03], footR: [0.3, d.ankleY, -0.03], toeL: -0.3, toeR: 0.3,
        handL: arm(-1, 0), handR: arm(1, Math.PI), elbowL: { c: [-1, -0.6, 0.2] }, elbowR: { c: [1, -0.6, 0.2] },
      };
      if (m.watch) {
        const k = pulse(cyc(t, 26), 18, 22, 0.7);
        pose = blendPose(pose, { ...pose, handL: side(-1, -0.12, -0.12, -0.34), elbowL: { c: [-1, -0.5, 0] }, hNod: 0.55, hTurn: -0.2 }, k, d);
      }
      out.push({ x, z, heading, pose });
    }
    return { members: out, props: [] };
  },
});

def('picnic', {
  label: 'Picnic', radius: 3.4, stare: 'look',
  cast: () => [adult('eater', { sitKind: 'cross', spot: 0 }), adult('eater', { sitKind: 'side', spot: 1 }), adult('eater', { sitKind: 'knees', spot: 2 }), adult('eater', { sitKind: 'legs', spot: 3 })],
  frame(g, t, ms) {
    const out = [], props = [{ type: 'blanket', x: 0, y: 0, z: 0, yaw: 0.2 }, { type: 'basket', x: 0.35, y: 0, z: -0.15, yaw: 0.9 }, { type: 'plate', x: -0.2, y: 0, z: 0.2, yaw: 0 }];
    const spots = [[-0.75, -0.55], [0.85, 0.5], [0.8, -0.65], [-0.75, 0.6]];
    const toast = pulse(cyc(t, 24), 17, 20, 0.6);
    ms.forEach((m, i) => {
      const d = m.d, [x, z] = spots[m.spot], heading = face(x, z, 0, 0);
      let pose = m.sitKind === 'side' ? { ...lie(d, 'side'), handL: [0.05, 0.25, 0.25] } : sit(d, m.sitKind);
      if (m.sitKind === 'side') { out.push({ x, z, heading: heading + Math.PI / 2, pose: { ...pose, hTurn: -0.5, hNod: 0.4 } }); return; }
      const eat = pulse(cyc(t + i * 2.3, 7), 2, 3.4, 0.5);
      const talk = 0.25 * Math.sin(t * 0.4 + i * 2);
      pose = { ...pose, hTurn: talk, handL: side(-1, 0.12, -0.45, -0.25), handR: side(1, 0.05 - 0.1 * eat, -0.42 + 0.5 * eat, -0.28 - 0.04 * eat) };
      if (toast) pose = blendPose(pose, { ...pose, handR: side(1, -0.05, 0.42, -0.35), hNod: -0.2 }, toast, d);
      if (cyc(t + i * 5, 31) < 3) pose = laugh(d, t, pose);
      out.push({ x, z, heading, pose });
      props.push({ type: 'cup', attach: { m: i, joint: 'wrR', offset: [0, 0.04, 0] } });
    });
    return { members: out, props };
  },
});

// A throw: flight time, positions and a curve.
function discFlight(p0, p1, u, curve) {
  const k = clamp(u, 0, 1), x = mix(p0[0], p1[0], k), z = mix(p0[2], p1[2], k);
  const dx = p1[0] - p0[0], dz = p1[2] - p0[2], l = Math.hypot(dx, dz) || 1, bend = curve * Math.sin(k * Math.PI);
  return [x - (dz / l) * bend, mix(p0[1], p1[1], k) + 1.1 * Math.sin(k * Math.PI), z + (dx / l) * bend];
}
def('frisbee', {
  label: 'Frisbee', radius: 9, stare: 'stop',
  cast: () => [adult('player', { slot: 0 }), adult('player', { slot: 1 }), adult('player', { slot: 2 })],
  frame(g, t, ms) {
    const per = 3.2, n = Math.floor(t / per), u = (t - n * per) / per;
    const base = ms.map((m) => ring(3, 6.5, m.slot, 0.4));
    const thrower = n % 3, catcher = (n + 1) % 3, wild = rand(g.seed, n) < 0.22;
    const tgt = base[catcher], tp = [tgt[0], 1.1, tgt[1]];
    if (wild) { const away = [-tgt[0] * 0.45, 0, -tgt[1] * 0.45]; tp[0] = tgt[0] - away[0]; tp[2] = tgt[1] - away[2]; tp[1] = 0.05; }
    const thr = base[thrower], hp = [thr[0], 1.0, thr[1]];
    const flight = clamp((u - 0.2) / 0.62, 0, 1);
    const disc = u < 0.2 ? null : discFlight(hp, tp, flight, (rand(g.seed, n, 2) - 0.5) * 3);
    const out = [];
    for (const m of ms) {
      const d = m.d, [bx, bz] = base[m.slot];
      let x = bx, z = bz, heading = face(bx, bz, 0, 0), pose = stand(d, { hNod: 0.05 });
      const role = m.slot === thrower ? 'throw' : m.slot === catcher ? 'catch' : 'watch';
      if (role === 'throw') {
        heading = face(bx, bz, tp[0], tp[2]);
        const w = u < 0.2 ? ease(u / 0.2) : 1 - ease((u - 0.2) / 0.25);
        pose = { ...stand(d), cTurn: 0.7 * w - 0.4 * (1 - w) * (u > 0.2 ? 1 : 0), cBend: 0.1, hipY: d.hipY * 0.95,
          footL: [-0.2, d.ankleY, -0.15], footR: [0.22, d.ankleY, 0.15], handR: u < 0.2 ? side(1, -0.45 * w, -0.15, -0.15) : side(1, 0.55, 0.05, -0.25 + 0.2 * w), hTurn: -0.3 * w };
      } else if (role === 'catch') {
        heading = face(bx, bz, disc ? disc[0] : thr[0], disc ? disc[2] : thr[1]);
        if (wild && flight > 0) {
          const chase = ease(clamp((u - 0.25) / 0.6, 0, 1));
          x = mix(bx, tp[0], chase); z = mix(bz, tp[2], chase);
          const mv = chase > 0.02 && chase < 0.98;
          pose = mv ? run(d, t * 1.6) : stand(d);
          if (u > 0.85) pose = { ...stand(d), hipY: d.hipY * 0.6, cBend: 0.9, handR: side(1, 0.05, -0.55, -0.3), hNod: 0.6 };
          heading = face(bx, bz, tp[0], tp[2]);
        } else {
          const r = ease(clamp((flight - 0.6) / 0.4, 0, 1));
          pose = { ...stand(d), hipY: d.hipY * 0.94, handR: side(1, 0.2, -0.1 + 0.55 * r, -0.4), handL: side(-1, 0.15, -0.3, -0.2) };
        }
      } else pose = { ...stand(d), cTurn: 0.1 * Math.sin(t), handL: side(-1, 0.12, -0.5, 0), hTurn: 0.2 };
      if (wild && role === 'watch' && u > 0.7) pose = laugh(d, t, pose);
      out.push({ x, z, heading, pose });
    }
    let props;
    if (disc) props = [{ type: 'frisbee', x: disc[0], y: disc[1], z: disc[2], yaw: t * 12, pitch: 0.1 }];
    else props = [{ type: 'frisbee', attach: { m: ms.findIndex((m) => m.slot === thrower), joint: 'wrR', offset: [0, 0, 0] } }];
    if (wild && u > 0.85) props = [{ type: 'frisbee', attach: { m: ms.findIndex((m) => m.slot === catcher), joint: 'wrR', offset: [0, -0.02, 0] } }];
    return { members: out, props };
  },
});

def('juggler', {
  label: 'A juggler who drops everything', radius: 4, stare: 'look',
  cast: () => [adult('juggler'), child('fan', { slot: 0 }), child('fan', { slot: 1 }), child('fan', { slot: 2 })],
  frame(g, t, ms) {
    const per = 21, u = cyc(t, per), d = ms[0].d, out = [], props = [];
    const handY = d.hipY + 0.2, jz = -1.1;
    // 0-10 juggle, 10-11.4 drop, 11.4-13 shrug, 13-19 pick up, 19-21 bow.
    let jpose, jx = 0, jzz = jz, jh = Math.PI;
    const ballSpots = [[-0.7, 0.4], [0.5, 0.9], [0.9, -0.3]];
    if (u < 10) {
      const q = u / 0.36, beat = Math.floor(q), f = q - beat;
      const lh = Math.sin((q / 2) * TAU), rh = Math.sin((q / 2) * TAU + Math.PI);
      jpose = { ...stand(d), hNod: -0.35, handL: side(-1, -0.02 + 0.06 * lh, -0.33 + 0.05 * Math.max(0, lh), -0.32), handR: side(1, -0.02 + 0.06 * rh, -0.33 + 0.05 * Math.max(0, rh), -0.32) };
      for (let b = 0; b < 3; b++) {
        const k = beat - b, throwN = Math.floor(k / 3) * 3 + b, ff = ((q - throwN) / 3) * 1; // each ball in the air for 2 beats, held for 1
        const s = (Math.floor((beat - b) / 3) + b) % 2 ? 1 : -1;
        const phase = cyc(q - b, 3) / 3;
        let x, y;
        if (phase < 2 / 3) { const a = phase * 1.5; x = mix(-0.24 * s, 0.24 * s, a); y = handY + 0.75 * 4 * a * (1 - a); }
        else { x = 0.24 * s; y = handY - 0.03; }
        props.push({ type: 'ball', x: jx - x, y, z: jz - 0.32, color: b });
        void ff; void f;
      }
    } else {
      const fall = clamp((u - 10) / 1.4, 0, 1);
      for (let b = 0; b < 3; b++) {
        const picked = u > 13 + b * 2 + 1.2;
        if (picked) { props.push({ type: 'ball', attach: { m: 0, joint: b === 1 ? 'wrL' : 'wrR', offset: [0, 0.03, 0] }, color: b }); continue; }
        const [bx, bz] = ballSpots[b], h = Math.max(0, handY + 0.5 - 4.9 * (fall * 1.4) ** 2);
        const bounce = fall >= 1 ? 0 : Math.abs(Math.sin(fall * 9)) * 0.25 * (1 - fall);
        props.push({ type: 'ball', x: mix(0, bx, fall), y: Math.max(0.035, Math.min(h, h + bounce)) + 0.035 * (h <= 0 ? 1 : 0), z: mix(jz - 0.3, jz + bz, fall), color: b });
      }
      if (u < 11.4) jpose = { ...stand(d), hNod: -0.5 + 0.8 * fall, handL: side(-1, 0.25, -0.05, -0.3), handR: side(1, 0.25, -0.05, -0.3), mouth: 0.8 };
      else if (u < 13) { const k = pulse(u, 11.4, 13, 0.3); jpose = { ...stand(d), cLean: 0.05, hTilt: 0.25 * k, hNod: 0.1, handL: side(-1, 0.35 * k + 0.05, -0.25 + 0.1 * k, -0.25), handR: side(1, 0.35 * k + 0.05, -0.25 + 0.1 * k, -0.25), elbowL: { c: [-0.5, -1, 0] }, elbowR: { c: [0.5, -1, 0] } }; }
      else if (u < 19) {
        const b = clamp(Math.floor((u - 13) / 2), 0, 2), k = cyc(u - 13, 2), [bx, bz] = ballSpots[b];
        const prev = b === 0 ? [0, jz] : [ballSpots[b - 1][0] * 0.6, jz + ballSpots[b - 1][1] * 0.6];
        const tgt = [bx * 0.6, jz + bz * 0.6];
        const w = stroll(d, k, 0, 0.8, prev, tgt);
        jx = w.x; jzz = w.z; jh = w.heading;
        jpose = k > 0.8 && k < 1.6 ? { ...stand(d), hipY: d.hipY * 0.55, cBend: 0.75, handR: side(1, 0.05, -0.5, -0.32), hNod: 0.5, footL: [-0.18, d.ankleY, 0.1], footR: [0.18, d.ankleY, -0.1] } : w.pose;
      } else { const k = pulse(u, 19, 21, 0.5); const w = stroll(d, u, 19, 19.6, [ballSpots[2][0] * 0.6, jz + ballSpots[2][1] * 0.6], [0, jz]); jx = w.x; jzz = w.z; jh = u > 19.6 ? Math.PI : w.heading; jpose = u > 19.6 ? { ...stand(d), cBend: 0.6 * k, hNod: 0.3 * k, handL: side(-1, 0.3, -0.2, -0.1) } : w.pose; }
    }
    out.push({ x: jx, z: jzz, heading: jh, pose: jpose });
    for (let i = 1; i < ms.length; i++) {
      const c = ms[i].d, x = (i - 2) * 0.85, z = 1.4;
      let pose = sit(c, 'cross');
      if (u < 10) { const clap = Math.abs(Math.sin(t * 5 + i)); pose = { ...pose, handL: side(-1, -0.06 + 0.08 * clap, -0.12, -0.3), handR: side(1, -0.06 + 0.08 * clap, -0.12, -0.3), hNod: -0.25 }; }
      else if (u < 15) pose = laugh(c, t + i, pose);
      else pose = { ...pose, hNod: -0.15, handL: side(-1, 0.05, -0.4, -0.25), handR: side(1, 0.05, -0.4, -0.25) };
      out.push({ x, z, heading: face(x, z, jx, jzz), pose });
    }
    return { members: out, props };
  },
});

def('hula-hoops', {
  label: 'Hula hoops', radius: 4.5, stare: 'look',
  cast: () => [adult('hooper', { style: 'waist', slot: 0 }), adult('hooper', { style: 'arm', slot: 1 }), adult('hooper', { style: 'drop', slot: 2 })],
  frame(g, t, ms) {
    const out = [], props = [];
    for (const m of ms) {
      const d = m.d, x = (m.slot - 1) * 2.6, z = m.slot === 1 ? -0.8 : 0.3, heading = 0.4 * (m.slot - 1);
      const w = TAU * 2.1, a = t * w + m.slot, waist = d.hipY + 0.1;
      let pose = { ...stand(d), px: 0.05 * Math.cos(a), pz: 0.05 * Math.sin(a), cLean: -0.05 * Math.cos(a), hipY: d.hipY * 0.96, footL: [-0.17, d.ankleY, 0.06], footR: [0.17, d.ankleY, -0.06],
        handL: side(-1, 0.3, 0.05, -0.15), handR: side(1, 0.3, 0.05, -0.15), elbowL: { c: [-1, -0.2, 0] }, elbowR: { c: [1, -0.2, 0] } };
      let hy = waist, off = 0.33, tilt = 0.18;
      if (m.style === 'arm') {
        pose = { ...stand(d), handR: side(1, 0.05, 0.62, -0.05), handL: side(-1, 0.15, -0.4, -0.1), hTurn: 0.3 };
        // the hoop spins around the raised right forearm
        props.push({ type: 'hoop', attach: { m: ms.indexOf(m), joint: 'wrR', offset: [Math.cos(a * 1.3) * 0.3, -0.12, Math.sin(a * 1.3) * 0.3] }, pitch: 1.2, roll: 0.3, color: m.slot });
        out.push({ x, z, heading, pose });
        continue;
      }
      if (m.style === 'drop') {
        const u = cyc(t, 9);
        if (u > 5.5 && u < 6.5) { hy = mix(waist, 0.06, ease(u - 5.5)); off = mix(0.33, 0.05, ease(u - 5.5)); tilt = mix(0.18, 0, ease(u - 5.5)); pose = { ...stand(d), hNod: 0.5, handL: side(-1, 0.25, -0.15, -0.25), handR: side(1, 0.25, -0.15, -0.25), mouth: 0.6 }; }
        else if (u >= 6.5 && u < 8.5) { hy = mix(0.06, waist, ease((u - 7.6) / 0.9)); off = 0.05; tilt = 0; const k = pulse(u, 6.5, 7.8, 0.4); pose = { ...stand(d), hipY: mix(d.hipY, d.hipY * 0.6, k), cBend: 0.8 * k, hNod: 0.4, handL: side(-1, 0.25, -0.5 * k - 0.2, -0.3), handR: side(1, 0.25, -0.5 * k - 0.2, -0.3) }; if (u > 7.8) { pose = { ...stand(d), handL: side(-1, 0.35, -0.05, -0.2), handR: side(1, 0.35, -0.05, -0.2) }; } }
      }
      const c = Math.cos(heading), s = Math.sin(heading);
      const ox = -Math.cos(a) * off, oz = -Math.sin(a) * off;
      props.push({ type: 'hoop', x: x + ox * c - oz * s, y: hy, z: z + ox * s + oz * c, yaw: a, pitch: tilt, color: m.slot });
      out.push({ x, z, heading, pose });
    }
    return { members: out, props };
  },
});

// Closed loop for the conga line: a rounded rectangle traced at constant speed.
function loopPoint(s, a, b) {
  const per = 2 * Math.PI * Math.sqrt((a * a + b * b) / 2), th = (cyc(s, per) / per) * TAU;
  const x = Math.sin(th) * a * (1 + 0.08 * Math.cos(2 * th)), z = -Math.cos(th) * b;
  const dx = Math.cos(th) * a, dz = Math.sin(th) * b;
  return [x, z, Math.atan2(dx, -dz)];
}
def('conga', {
  label: 'Conga line', radius: 8.5, stare: 'stop',
  cast: () => Array.from({ length: 8 }, (_, i) => adult(i ? 'dancer' : 'leader', { slot: i })),
  frame(g, t, ms) {
    const out = [], speed = 0.55, beat = t * 2.0, bar = cyc(beat, 4), kick = bar >= 3 ? Math.sin((bar - 3) * Math.PI) : 0, kickSide = Math.floor(beat / 4) % 2 ? 1 : -1;
    const places = ms.map((m) => loopPoint(t * speed - m.slot * 0.78, 6.2, 3.6));
    ms.forEach((m, i) => {
      const d = m.d, [x, z, heading] = places[i];
      const step = bar < 3 ? Math.sin(bar * Math.PI) : 0;
      let pose = { hipY: d.hipY * (0.95 - 0.02 * step), pLean: 0.1 * Math.sin(beat * Math.PI / 2), cBend: 0.08, hNod: 0.05 + 0.1 * kick,
        footL: [kickSide < 0 && kick ? -0.45 * kick - 0.12 : -0.12, d.ankleY + (kickSide < 0 ? 0.25 * kick : 0) + (bar < 3 && Math.floor(bar) % 2 === 0 ? 0.05 * step : 0), -0.05],
        footR: [kickSide > 0 && kick ? 0.45 * kick + 0.12 : 0.12, d.ankleY + (kickSide > 0 ? 0.25 * kick : 0) + (bar < 3 && Math.floor(bar) % 2 === 1 ? 0.05 * step : 0), 0.05] };
      const me = { x, z, heading };
      if (i === 0) pose = { ...pose, handR: side(1, 0.15 + 0.1 * Math.sin(t * 6), 0.55, -0.1), handL: side(-1, 0.1, -0.35, 0.05), mouth: 0.6 * Math.abs(Math.sin(t * 2)) };
      else {
        const front = places[i - 1], fd = ms[i - 1].d, F = { x: front[0], z: front[1], heading: front[2] };
        const sh = (s) => fromMember(F, [s * fd.shoulderHalf * 0.9, fd.hipY + fd.torso - fd.shoulderDrop - 0.03, 0.05]);
        pose = { ...pose, handL: toMember(me, sh(-1)), handR: toMember(me, sh(1)), elbowL: [-1, -0.5, 0], elbowR: [1, -0.5, 0] };
      }
      out.push({ x, z, heading, pose });
    });
    return { members: out, props: [] };
  },
});

def('silent-disco', {
  label: 'Silent disco', radius: 5.5, stare: 'look',
  cast: () => Array.from({ length: 8 }, (_, i) => adult('dancer', { slot: i, phones: true, move: DANCES[i % DANCES.length] })),
  frame(g, t, ms) {
    const out = [], props = [];
    const drop = pulse(cyc(t, 26), 20, 22.2, 0.4), dropBeat = cyc(t, 26) - 20;
    ms.forEach((m, i) => {
      const d = m.d, [x0, z0] = ring(7, 2.6, i % 7, 0.2), x = i === 7 ? 0 : x0 + 0.3 * Math.sin(t * 0.3 + i), z = i === 7 ? 0 : z0 + 0.3 * Math.cos(t * 0.27 + i);
      const tempo = [2.1, 1.7, 2.4, 2.0, 1.9, 2.6, 1.5, 2.2][i];
      let pose = dance(d, m.move, t * tempo + i);
      let heading = face(x, z, 0, 0) + Math.PI + 0.8 * Math.sin(t * 0.23 + i * 1.7) + (pose.turn ?? 0);
      let lift = 0;
      if (i === 3) pose = { ...pose, handR: side(1, -0.12, -0.05, -0.28), mouth: 0.5 + 0.5 * Math.abs(Math.sin(t * 5)), hNod: -0.3 }; // sings along, loudly, alone
      if (drop > 0) {
        const jump = Math.max(0, Math.sin(clamp(dropBeat / 1.1, 0, 2) * Math.PI)) * (dropBeat < 2.2 ? 1 : 0);
        lift = 0.32 * jump;
        pose = blendPose(pose, { hipY: d.hipY * (0.96 - 0.1 * (1 - jump)), handL: side(-1, 0.15, 0.6, -0.05), handR: side(1, 0.15, 0.6, -0.05), footL: [-0.14, d.ankleY + 0.05 * jump, 0.05], footR: [0.14, d.ankleY + 0.05 * jump, 0.05], hNod: -0.4, mouth: 1 }, drop, d);
      }
      out.push({ x, z, heading, lift, pose });
      props.push({ type: 'headphones', attach: { m: i, joint: 'head', offset: [0, 0.01, 0] }, color: i % 4 });
    });
    return { members: out, props };
  },
});

def('pyramid', {
  label: 'Human pyramid that sinks into a laughing heap', radius: 4.8, stare: 'look',
  cast: () => [0, 1, 2, 3, 4, 5].map((i) => adult(i < 3 ? 'base' : i < 5 ? 'middle' : 'top', { slot: i })),
  frame(g, t, ms) {
    const per = 26, u = cyc(t, per), out = [];
    const heap = [[-1.1, 0.4, 1.9], [0.9, 0.6, -2.3], [0.2, -0.3, 0.8], [-0.4, 1.1, 2.8], [1.3, -0.5, -0.9], [-0.2, 0.15, 0.3]];
    const wob = u > 15 && u < 17 ? Math.sin((u - 15) * 9) * (u - 15) * 0.06 : 0;
    ms.forEach((m) => {
      const d = m.d, i = m.slot;
      const tier = i < 3 ? 0 : i < 5 ? 1 : 2;
      const px = tier === 0 ? (i - 1) * 0.82 : tier === 1 ? (i - 3.5) * 0.82 : 0;
      const backY = tier === 0 ? 0 : tier === 1 ? d.thigh + 0.06 + 0.05 : 2 * (d.thigh + 0.06) + 0.12;
      const lineup = [(i - 2.5) * 0.8, 2.4];
      const climb0 = [0, 3.2, 5.6, 8.2][tier + (tier === 2 ? 0 : 0)] , climb1 = climb0 + (tier === 0 ? 1.6 : 2.2);
      let x = px, z = 0, heading = 0, lift = 0, pose;
      const fours = { ...allFours(d), hNod: tier === 2 ? -0.6 : -0.9 };
      if (u < 2.6) { pose = { ...stand(d), handL: side(-1, 0.2, 0.3 * (i % 2), -0.1), handR: side(1, 0.2, 0.3 * ((i + 1) % 2), -0.1) }; x = lineup[0]; z = lineup[1]; }
      else if (u < climb0) { const w = stroll(d, u, 2.6, Math.min(climb0, 2.6 + 1.2 + tier * 0.6), lineup, [px, 0.9 + tier * 0.25]); x = w.x; z = w.z; heading = w.moving ? w.heading : 0; pose = w.pose; }
      else if (u < climb1) {
        const k = ease((u - climb0) / (climb1 - climb0));
        x = px; z = mix(0.9 + tier * 0.25, 0, k); lift = backY * Math.sin(k * Math.PI / 2) + (tier ? 0.15 * Math.sin(k * Math.PI) : 0);
        pose = blendPose(stand(d), fours, k, d);
      } else if (u < 16.6) {
        lift = backY; pose = fours;
        if (tier === 2 && u > 11.5 && u < 15.5) pose = { ...kneel(d), handL: side(-1, 0.2, 0.55, -0.05), handR: side(1, 0.2, 0.55, -0.05), hNod: -0.3, mouth: 0.7 };
        pose = { ...pose, pLean: (pose.pLean ?? 0) + wob * (tier + 1), px: (pose.px ?? 0) + wob * tier * 2 };
        if (u > 15.6) pose = { ...pose, mouth: 0.8, hNod: (pose.hNod ?? 0) + 0.2 };
      } else if (u < 22) {
        const k = ease((u - 16.6) / 1.1), [hx, hz, hh] = heap[i];
        x = mix(px, hx, k); z = mix(0, hz, k); heading = mix(0, hh, k); lift = backY * (1 - k) * (1 - k);
        const lying = laugh(d, t + i, lie(d, i % 2 ? 'back' : 'side', { kneesUp: 0.3 * Math.sin(t * 3 + i), kickL: 0.08 * Math.max(0, Math.sin(t * 4 + i)) }), { hands: i % 2 === 0, fold: 0.6 });
        pose = blendPose(fours, lying, k, d);
      } else {
        const k = ease((u - 22) / 1.6), [hx, hz, hh] = heap[i];
        const w = stroll(d, u, 23.6, 26, [hx, hz], lineup);
        x = u < 23.6 ? hx : w.x; z = u < 23.6 ? hz : w.z; heading = u < 23.6 ? hh : w.heading;
        pose = u < 23.6 ? blendPose(lie(d, i % 2 ? 'back' : 'side'), { ...stand(d), cBend: 0.4, handL: side(-1, 0.1, -0.5, -0.3), handR: side(1, 0.1, -0.5, -0.3) }, k, d) : w.pose;
      }
      out.push({ x, z, heading, lift, pose, ground: pose.ground });
    });
    return { members: out, props: [] };
  },
});

def('kite', {
  label: 'Kite flying', radius: 5, stare: 'look',
  cast: () => [child('flier'), adult('parent')],
  frame(g, t, ms) {
    const fig8 = [Math.sin(t * 0.35) * 9, 22 + 3 * Math.sin(t * 0.7), -26 + 2 * Math.cos(t * 0.35)];
    const runback = pulse(cyc(t, 17), 9, 13, 1.2);
    const c = ms[0].d, cz = 1.2 * runback, cx = 0;
    const kid = { x: cx, z: cz, heading: face(cx, cz, fig8[0], fig8[2]) };
    const pull = 0.06 * Math.sin(t * 2.3);
    const hand = toMember(kid, [fig8[0] * 0.02 + cx, c.hipY + c.torso * 0.85, cz - 0.4]);
    let kp = { ...stand(c), cBend: -0.1, handL: [hand[0] - 0.06, hand[1] + pull, hand[2]], handR: [hand[0] + 0.06, hand[1] + pull, hand[2]], hNod: -0.5 };
    if (runback > 0.05 && runback < 0.95) kp = { ...run(c, t * 1.4, { arms: 0 }), handL: kp.handL, handR: kp.handR, cBend: -0.05 };
    const p = ms[1].d, px = 1.3, pz = 0.6;
    const pp = cyc(t, 12) < 4 ? { ...stand(p), handR: side(1, 0.15, 0.45, -0.4), hNod: -0.45 } : { ...stand(p), handL: side(-1, -0.05, -0.2, -0.3), handR: side(1, -0.05, -0.2, -0.3), hNod: -0.4 };
    const tail = [fig8[0], fig8[1] - 2.5, fig8[2] + 0.5];
    return {
      members: [{ ...kid, pose: kp }, { x: px, z: pz, heading: face(px, pz, fig8[0], fig8[2]), pose: { ...pp, hTurn: -0.2 } }],
      props: [{ type: 'kite', x: fig8[0], y: fig8[1], z: fig8[2], yaw: 0.3 * Math.sin(t * 0.35), pitch: -0.5, roll: 0.5 * Math.cos(t * 0.35) },
        { type: 'kite-tail', x: tail[0], y: tail[1], z: tail[2], yaw: 0, pitch: 0, roll: 0.3 * Math.sin(t * 2) },
        { type: 'line', from: { m: 0, joint: 'wrR' }, to: fig8 }],
    };
  },
});

// Bubbles: one every BUBBLE_EVERY seconds from the wand, drifting downwind (+x), popping later.
const BUBBLE_EVERY = 1.9, BUBBLE_LIFE = 5.2;
export function bubbleAt(g, n, t) {
  const born = n * BUBBLE_EVERY, age = t - born;
  if (age < 0 || age > BUBBLE_LIFE) return null;
  const r = 0.22 + 0.3 * rand(g.seed, n, 1), drift = 0.55 + 0.25 * rand(g.seed, n, 2), sway = rand(g.seed, n, 3) * TAU;
  const grow = clamp(age / 0.7, 0, 1);
  return { n, age, r: r * (0.4 + 0.6 * grow), x: -2.2 + age * drift + 0.4 * Math.sin(age * 0.9 + sway), y: 1.5 + age * 0.18 + 0.25 * Math.sin(age * 1.3 + sway), z: -0.3 + 1.6 * Math.sin(sway) * (age / BUBBLE_LIFE) + 0.3 * Math.cos(age * 0.7 + sway) };
}
def('bubbles', {
  label: 'Bubble maker with children chasing bubbles', radius: 7.5, stare: 'look',
  cast: () => [adult('maker'), child('chaser', { slot: 0 }), child('chaser', { slot: 1 }), child('chaser', { slot: 2 }), child('chaser', { slot: 3 })],
  frame(g, t, ms) {
    const out = [], props = [];
    const d = ms[0].d, sweep = cyc(t, BUBBLE_EVERY) / BUBBLE_EVERY, sw = Math.sin(sweep * Math.PI);
    out.push({ x: -2.6, z: -0.2, heading: Math.PI / 2 - 0.3, pose: { ...stand(d), cTurn: -0.4 + 0.8 * sweep, handL: side(-1, 0.25, -0.05 + 0.35 * sw, -0.4), handR: side(1, 0.25, -0.05 + 0.35 * sw, -0.4), hNod: -0.2 } });
    props.push({ type: 'wand', attach: { m: 0, joint: 'wrR', offset: [0, 0, 0] }, pitch: -0.6 + 0.9 * sw });
    const nNow = Math.floor(t / BUBBLE_EVERY);
    for (let n = nNow - 3; n <= nNow; n++) { const b = bubbleAt(g, n, t); if (b) props.push({ type: 'bubble', x: b.x, y: b.y, z: b.z, s: b.r }); }
    for (let i = 1; i < ms.length; i++) {
      const c = ms[i].d, k = i - 1;
      // child k chases bubbles n with n % 4 == k; each chase starts where the last bubble popped
      const nk = Math.floor((t / BUBBLE_EVERY - k) / 4) * 4 + k;
      const cur = bubbleAt(g, nk, t), prevB = bubbleAt(g, nk - 4, (nk - 4) * BUBBLE_EVERY + BUBBLE_LIFE) ?? { x: -0.5 + k, z: 2 + k * 0.4 };
      const from = [prevB.x, prevB.z + 0.6];
      let x = from[0], z = from[1], heading = 0.5, pose = stand(c, { handL: side(-1, 0.1, -0.3, -0.1) }), lift = 0;
      if (cur) {
        const target = [cur.x, cur.z + 0.6], k2 = ease(clamp(cur.age / 3.2, 0, 1));
        x = mix(from[0], target[0], k2); z = mix(from[1], target[1], k2);
        heading = face(from[0], from[1], target[0], target[1]);
        const moving = k2 < 0.98;
        pose = moving ? run(c, t * 2.2 + k) : { ...stand(c), handL: side(-1, 0.15, 0.5, -0.1), handR: side(1, 0.15, 0.5, -0.1), hNod: -0.5 };
        if (cur.age > BUBBLE_LIFE - 0.5) { lift = 0.25 * Math.sin(((cur.age - BUBBLE_LIFE + 0.5) / 0.5) * Math.PI); pose = { ...stand(c), handL: side(-1, 0.1, 0.55, -0.15), handR: side(1, 0.1, 0.55, -0.15), hNod: -0.6, mouth: 1 }; }
      } else pose = laugh(c, t + k, stand(c), { k: 0.6 });
      out.push({ x, z, heading, lift, pose });
    }
    return { members: out, props };
  },
});

def('dog-circles', {
  label: 'A dog that runs circles round its owner', radius: 5, stare: 'look',
  cast: () => [adult('owner'), { kind: 'dog', role: 'dog' }],
  frame(g, t, ms) {
    const per = 30, u = cyc(t, per), d = ms[0].d;
    let ang, dogR = 2.3, dog, owner;
    const circ = (k) => k * 2.7;
    if (u < 9) { ang = circ(u); const dz = (Math.sin(ang * 0.5) > 0 ? 1 : 1); void dz; }
    if (u < 9) {
      const x = Math.sin(ang) * dogR, z = -Math.cos(ang) * dogR;
      dog = { x, z, heading: ang + Math.PI / 2, creature: { gait: 'run', phase: t * 3.2 } };
      const lag = ang - 0.9, w = clamp((u - 5) / 3, 0, 1);
      owner = { x: 0, z: 0, heading: lag, pose: { ...stand(d), pLean: 0.15 * w * Math.sin(u * 4), cLean: -0.12 * w * Math.sin(u * 4 + 0.5), hTurn: 0.4, hTilt: 0.2 * w, handL: side(-1, 0.25 * w, -0.4, -0.05), handR: side(1, 0.25 * w, -0.4, -0.05) } };
    } else if (u < 14) {
      // dizzy: sits down on the grass laughing, the dog wags in front
      const k = ease((u - 9) / 1.2);
      owner = { x: 0, z: 0, heading: circ(9) - 0.9, pose: blendPose(stand(d), laugh(d, t, sit(d, 'legs')), k, d) };
      const h = owner.heading, x = Math.sin(h) * 1.1, z = -Math.cos(h) * 1.1;
      dog = { x, z, heading: h + Math.PI, creature: { gait: 'sit', phase: t, wag: 1 } };
    } else if (u < 16) {
      const k = ease((u - 14) / 1.4);
      owner = { x: 0, z: 0, heading: circ(9) - 0.9, pose: blendPose(sit(d, 'legs'), stand(d), k, d) };
      const h = owner.heading;
      dog = { x: Math.sin(h) * 1.1, z: -Math.cos(h) * 1.1, heading: h + Math.PI, creature: { gait: 'stand', phase: t, wag: 1 } };
    } else {
      // throws the ball; the dog fetches it and comes back
      const h = circ(9) - 0.9, out = 12, v = u - 16;
      const throwK = pulse(v, 0, 1, 0.3);
      owner = { x: 0, z: 0, heading: h, pose: { ...stand(d), handR: side(1, 0.15, -0.2 + 0.8 * throwK, -0.2 - 0.2 * throwK), hNod: -0.1 } };
      const fx = Math.sin(h) * out, fz = -Math.cos(h) * out;
      let s;
      if (v < 1) s = 1.1; else if (v < 5) s = mix(1.1, out, ease((v - 1) / 4)); else if (v < 9) s = mix(out, 1.6, ease((v - 5) / 4)); else s = 1.6;
      const back = v >= 5;
      dog = { x: Math.sin(h) * s, z: -Math.cos(h) * s, heading: back ? h + Math.PI : h, creature: { gait: v < 1 || v > 9 ? 'stand' : 'run', phase: t * 3.2, wag: 1 } };
      const ballProps = [];
      if (v > 0.5 && v < 4) { const k = clamp((v - 0.5) / 1.6, 0, 1); ballProps.push({ type: 'tennis', x: fx * k, y: Math.max(0.04, 1.6 + 5 * k - 6.5 * k * k), z: fz * k }); }
      else if (v >= 4) ballProps.push({ type: 'tennis', x: dog.x + Math.sin(dog.heading) * 0.42, y: 0.38, z: dog.z - Math.cos(dog.heading) * 0.42 });
      return { members: [owner, dog], props: ballProps };
    }
    return { members: [owner, dog], props: [] };
  },
});

const TOURIST_POSES = ['jump', 'flex', 'point', 'heart', 'karate'];
function touristPose(d, kind, k, t) {
  const p = stand(d);
  switch (kind) {
    case 'flex': return { ...p, handL: side(-1, 0.3, 0.12, 0.02), handR: side(1, 0.3, 0.12, 0.02), elbowL: { c: [-1, -0.5, 0] }, elbowR: { c: [1, -0.5, 0] }, mouth: 0.4 * k, hNod: -0.1 };
    case 'point': return { ...p, handR: side(1, 0.25, 0.48, -0.32), handL: side(-1, 0.05, -0.38, 0.05), hTurn: 0.4, hNod: -0.4, pTurn: 0.2 };
    case 'heart': return { ...p, handL: side(-1, -0.12, 0.45, -0.1), handR: side(1, -0.12, 0.45, -0.1), elbowL: { c: [-1, 0.3, 0] }, elbowR: { c: [1, 0.3, 0] }, hTilt: 0.2 };
    case 'karate': return { ...p, cTurn: 0.4, footR: [0.25, 0.75, -0.35], kneeR: [0.3, 0.2, -1], handL: side(-1, 0.1, 0.0, -0.4), handR: side(1, -0.25, 0.05, -0.3), hTurn: -0.3 };
    default: return { ...p, handL: side(-1, 0.3, 0.52, -0.05), handR: side(1, 0.3, 0.52, -0.05), footL: [-0.14, d.ankleY + 0.32, 0.22], footR: [0.14, d.ankleY + 0.32, 0.22], mouth: 0.8 };
  }
}
def('tourist-photo', {
  label: 'Tourists who all take the same pose for a photograph', radius: 6, stare: 'stop',
  cast: () => [...Array.from({ length: 5 }, (_, i) => adult('tourist', { slot: i })), adult('photographer')],
  frame(g, t, ms) {
    const per = 8, n = Math.floor(t / per), u = t - n * per, kind = TOURIST_POSES[n % TOURIST_POSES.length], out = [];
    const shot = 3.0, phX = 0, phZ = 4.6;
    ms.forEach((m) => {
      const d = m.d;
      if (m.role === 'photographer') {
        const count = u > 1.5 && u < shot ? Math.floor((u - 1.5) * 2) : -1;
        const pose = u < 3.6 ? { ...stand(d), hipY: d.hipY * 0.66, cBend: 0.25, footL: [-0.2, d.ankleY, 0.15], footR: [0.22, d.ankleY, -0.2], handL: side(-1, -0.12, 0.08, -0.3), handR: count >= 0 ? side(1, 0.3, 0.35, -0.2) : side(1, -0.12, 0.08, -0.3) } : { ...stand(d), handL: side(-1, -0.1, -0.15, -0.3), handR: side(1, -0.1, -0.15, -0.3), hNod: 0.6 };
        out.push({ x: phX, z: phZ, heading: Math.PI, pose });
        return;
      }
      const i = m.slot, home = [(i - 2) * 1.05, 0], huddle = [phX + (i - 2) * 0.42, phZ - 0.75 - 0.15 * (i % 2)];
      const late = i === 3 ? 0.55 : 0;
      let x = home[0], z = home[1], heading = Math.PI, pose, lift = 0;
      if (u < shot + 0.6) {
        const k = ease(clamp((u - 0.6 - late) / 0.8, 0, 1));
        pose = blendPose(stand(d), touristPose(d, kind, k, t), k, d);
        if (kind === 'jump') { const j = clamp((u - (shot - 0.25) - late) / 0.6, 0, 1); lift = 0.45 * Math.sin(j * Math.PI); pose = blendPose(stand(d), touristPose(d, 'jump', 1, t), Math.sin(j * Math.PI), d); }
      } else if (u < 6.6) {
        const w = stroll(d, u, shot + 0.6, shot + 1.8, home, huddle);
        x = w.x; z = w.z; heading = w.moving ? w.heading : Math.PI; pose = w.moving ? w.pose : { ...stand(d), cBend: 0.15, hNod: 0.55 };
        if (!w.moving && u > 5.3 && u < 6.4) pose = laugh(d, t + i, pose, { k: 0.7 });
      } else {
        const w = stroll(d, u, 6.6, 7.9, huddle, home);
        x = w.x; z = w.z; heading = w.moving ? w.heading : Math.PI; pose = w.pose;
      }
      out.push({ x, z, heading, lift, pose });
    });
    return { members: out, props: [{ type: 'phone', attach: { m: 5, joint: 'wrL', offset: [0.06, 0.04, 0] } }] };
  },
});

def('standup', {
  label: 'A start-up stand-up meeting in a circle on the lawn', radius: 4.5, stare: 'stop',
  cast: () => Array.from({ length: 6 }, (_, i) => adult('teammate', { slot: i, vest: i % 2 === 0, laptop: i === 2, coffee: i === 4, headset: i === 5 })),
  frame(g, t, ms) {
    const out = [], props = [{ type: 'easel', x: 2.7, y: 0, z: -1.2, yaw: face(2.7, -1.2, 0, 0) }];
    const per = 42, u = cyc(t, per), speaker = Math.floor(u / 6) % 6, huddle = u > 36;
    ms.forEach((m, i) => {
      const d = m.d, [x, z] = ring(6, 1.55, i, 0.25), heading = face(x, z, 0, 0);
      let pose = { ...stand(d), hTurn: 0.35 * Math.sin(t * 0.3 + i), hNod: 0.05 * Math.sin(t * 2.1 + i) };
      if (i === speaker && !huddle) {
        const g1 = Math.sin(t * 3.1), g2 = Math.sin(t * 2.3 + 1);
        pose = { ...pose, handL: side(-1, 0.1 + 0.12 * g1, -0.2 + 0.1 * g2, -0.33), handR: side(1, 0.1 + 0.12 * g2, -0.15 + 0.12 * g1, -0.35), hTurn: 0.6 * Math.sin(t * 0.7), mouth: 0.4 * Math.abs(Math.sin(t * 7)) };
      } else if (m.laptop) pose = { ...pose, handL: side(-1, -0.05, -0.28, -0.28), handR: side(1, -0.05, -0.28, -0.28), hNod: 0.5 };
      else if (m.coffee) { const sip = pulse(cyc(t, 9), 5, 6.5, 0.4); pose = { ...pose, handR: side(1, -0.05, -0.3 + 0.42 * sip, -0.25 - 0.05 * sip), hNod: -0.25 * sip }; }
      else if (m.headset) pose = { ...pose, hTurn: 1.1 * Math.sin(t * 0.5), hNod: -0.3 + 0.3 * Math.sin(t * 0.37), handR: side(1, 0.2, -0.2 + 0.2 * Math.sin(t * 1.3), -0.4), handL: side(-1, 0.25, -0.1, -0.35) };
      else if (i % 2) pose = { ...pose, hNod: 0.12 + 0.12 * Math.max(0, Math.sin(t * 3.4 + i)) };
      if (huddle) {
        const v = u - 36, hands = pulse(v, 0.3, 3.8, 0.6), up = pulse(v, 3.8, 5.7, 0.3);
        const centre = toMember({ x, z, heading }, [0, 1.0, 0]);
        pose = { ...pose, cBend: 0.25 * hands, handR: up ? side(1, 0.1, 0.6, -0.1) : [centre[0] * 0.75, centre[1] - 0.02 * i, centre[2] * 0.72], mouth: up ? 1 : 0, hNod: up ? -0.4 : 0.4 * hands };
        if (up) pose.handL = side(-1, 0.15, 0.55, -0.1);
      }
      out.push({ x, z, heading, pose });
      if (m.laptop) props.push({ type: 'laptop', attach: { m: i, joint: 'wrR', offset: [-0.18, 0.02, -0.05] } });
      if (m.coffee) props.push({ type: 'cup', attach: { m: i, joint: 'wrR', offset: [0, 0.04, 0] } });
      if (m.headset) props.push({ type: 'headset', attach: { m: i, joint: 'head', offset: [0, 0, 0] } });
    });
    return { members: out, props };
  },
});

def('duck-pitch', {
  label: 'A founder who pitches to a row of ducks', radius: 5.5, stare: 'look',
  cast: () => [adult('founder', { vest: true }), ...Array.from({ length: 6 }, (_, i) => ({ kind: 'duck', role: 'investor', slot: i, drake: i % 2 === 0 }))],
  frame(g, t, ms) {
    const out = [], d = ms[0].d, per = 14, n = Math.floor(t / per), u = t - n * per, quitter = 1 + (n % 6);
    const leaving = u > 6 && u < 13;
    let fx = 1.1 * Math.sin(t * 0.45), fz = -2.2, fh = Math.PI, fpose;
    const g1 = Math.sin(t * 2.7), g2 = Math.sin(t * 1.9 + 1);
    const phase = cyc(t, 5.5);
    if (phase < 1.6) fpose = { ...stand(d), handL: side(-1, 0.55, 0.05 + 0.05 * g1, -0.05), handR: side(1, 0.55, 0.05 + 0.05 * g2, -0.05), mouth: 0.7 }; // "huge market"
    else if (phase < 3) fpose = { ...stand(d), cTurn: 0.5, handR: side(1, 0.55, 0.25, 0.05), hTurn: 0.6, mouth: 0.5 }; // points at the hockey stick
    else if (phase < 3.6) fpose = { ...stand(d), handR: side(1, 0.05, 0.55, -0.1), handL: side(-1, 0.1, -0.35, -0.1), mouth: 1 }; // fist up
    else fpose = { ...walk(d, t * 0.9), handL: side(-1, 0.1 + 0.1 * g1, -0.15, -0.35), handR: side(1, 0.1 + 0.1 * g2, -0.1, -0.35), mouth: 0.4 * Math.abs(Math.sin(t * 6)) };
    if (leaving && u > 7.5 && u < 11) { // follows the duck that passed, pleading
      const qx = (quitter - 3.5) * 0.75, k = pulse(u, 7.5, 11, 0.8);
      fx = mix(fx, qx * 1.3, k); fz = mix(-2.2, 2.0, k * 0.6);
      fh = face(fx, fz, qx * 1.6, 3.6);
      fpose = { ...stand(d), cBend: 0.3, handL: side(-1, -0.15, -0.12, -0.3), handR: side(1, -0.15, -0.12, -0.3), hNod: 0.2, mouth: 0.5 };
    }
    out.push({ x: fx, z: fz, heading: fh, pose: fpose });
    for (let i = 1; i < ms.length; i++) {
      const bx = (i - 3.5) * 0.75, bz = 1.1;
      let x = bx, z = bz, heading = face(bx, bz, fx, fz), gait = 'stand';
      if (i === quitter && leaving) {
        const k = u < 9 ? ease((u - 6) / 3) : u < 11 ? 1 : 1 - ease((u - 11) / 2);
        x = bx * 1.6; z = bz + 2.6 * k; x = mix(bx, bx * 1.6, k);
        heading = u < 11 ? Math.PI * 1.0 + 0.3 : face(x, z, bx, bz);
        gait = k > 0.02 && k < 0.98 ? 'waddle' : 'stand';
      }
      out.push({ x, z, heading, creature: { gait, phase: t * 2.2 + i * 0.7, quack: cyc(t + i * 1.7, 4.3) < 0.4 ? 1 : 0, bob: Math.sin(t * 3 + i) } });
    }
    return { members: out, props: [{ type: 'easel', x: 1.6, y: 0, z: -2.9, yaw: face(1.6, -2.9, 0, 1.1) }] };
  },
});

def('basketball', {
  label: 'Basketball on the Panhandle courts', radius: 9, stare: 'look', court: true,
  cast: () => [adult('baller', { slot: 0, sport: true }), adult('baller', { slot: 1, sport: true }), adult('baller', { slot: 2, sport: true }), adult('baller', { slot: 3, sport: true })],
  frame(g, t, ms) {
    const half = (g.length ?? 26) / 2, rim = [0, 3.05, -half + 1.45], per = 9, n = Math.floor(t / per), u = t - n * per;
    const offense = n % 2 ? [0, 1] : [2, 3], defense = n % 2 ? [2, 3] : [0, 1];
    const handler = offense[0], make = rand(g.seed, n) < 0.55;
    const out = new Array(4), props = [];
    const route = (k) => [Math.sin(k * 1.3 + n) * 3.2, -half + 6.5 + Math.cos(k * 0.9 + n) * 1.5];
    const shootAt = 5.5;
    const hp = u < shootAt ? route(u) : route(shootAt);
    for (let i = 0; i < 4; i++) {
      const d = ms[i].d;
      let x, z, heading, pose;
      if (i === handler) {
        [x, z] = hp; heading = face(x, z, rim[0], rim[2]);
        if (u < shootAt) {
          const bounce = Math.abs(Math.sin(t * Math.PI * 2.2));
          pose = { ...walk(d, t * 1.4, { crouch: 0.08 }), handR: side(1, 0.15, -0.38 + 0.1 * bounce, -0.25) };
          props.push({ type: 'basketball', attach: { m: i, joint: 'wrR', offset: [0, -0.12 - 0.62 * bounce, 0] } });
        } else {
          const j = clamp((u - shootAt) / 0.8, 0, 1);
          pose = { ...stand(d), handL: side(-1, -0.05, 0.25 + 0.35 * j, -0.25), handR: side(1, -0.05, 0.25 + 0.4 * j, -0.2), hNod: -0.4 };
          out[i] = { x, z, heading, lift: 0.4 * Math.sin(j * Math.PI), pose };
          continue;
        }
      } else if (i === offense[1]) {
        x = 4.5 * (n % 2 ? -1 : 1); z = -half + 3 + Math.sin(t * 0.6) * 1.5; heading = face(x, z, hp[0], hp[1]);
        pose = { ...stand(d), handR: side(1, 0.2, 0.3, -0.25), hNod: -0.05 };
      } else {
        const mark = i === defense[0] ? hp : [4.5 * (n % 2 ? -1 : 1), -half + 3];
        x = mark[0] * 0.85; z = mark[1] - 1.3 + (i === defense[0] ? 0 : 0.6); heading = face(x, z, mark[0], mark[1] + 1);
        const sh = Math.sin(t * 3 + i);
        pose = { ...stand(d), hipY: d.hipY * 0.86, cBend: 0.2, footL: [-0.32, d.ankleY, 0.05 * sh], footR: [0.32, d.ankleY, -0.05 * sh], handL: side(-1, 0.4, -0.05, -0.15), handR: side(1, 0.4, -0.05 + (u > shootAt ? 0.6 : 0), -0.15) };
      }
      out[i] = { x, z, heading, pose };
    }
    if (u >= shootAt) {
      const k = clamp((u - shootAt - 0.35) / 1.1, 0, 1), hx = hp[0], hz = hp[1];
      if (u < shootAt + 0.35) props.push({ type: 'basketball', attach: { m: handler, joint: 'wrR', offset: [0, 0.12, 0] } });
      else if (k < 1) {
        const y = mix(2.6, rim[1] + 0.25, k) + 2.2 * Math.sin(k * Math.PI);
        props.push({ type: 'basketball', x: mix(hx, rim[0], k), y, z: mix(hz, rim[2], k) });
      } else {
        const v = u - shootAt - 1.45, ox = make ? 0 : 0.6 * Math.sin(n), oz = make ? 0.1 : 0.9;
        const y = make ? Math.max(0.12, rim[1] - 4.9 * v * v - 0.1) : Math.max(0.12, rim[1] + 2 * v - 4.9 * v * v);
        const bounce = y <= 0.12 ? Math.abs(Math.sin(v * 7)) * 0.6 * Math.exp(-v) : 0;
        props.push({ type: 'basketball', x: rim[0] + ox * v * 1.5, y: y + bounce, z: rim[2] + oz * v * 1.5 });
        if (!make && v > 0.3) for (const i of offense) out[i].pose = laugh(ms[i].d, t, out[i].pose, { k: 0.5, hands: false });
      }
    }
    return { members: out, props };
  },
});

def('run-club', {
  label: 'Run club with strollers on the car-free park road', radius: 6, stare: 'stop', path: true, onRoad: true,
  cast: () => Array.from({ length: 6 }, (_, i) => adult('runner', { slot: i, stroller: i < 3, sport: true })),
  frame(g, t, ms) {
    const path = g.path ?? [[-40, 0], [40, 0]], total = pathLength(path), speed = 2.6, lap = (2 * total) / speed;
    const out = [], props = [];
    ms.forEach((m, i) => {
      const d = m.d, row = Math.floor(i / 2), col = i % 2;
      const s0 = cyc(t * speed - row * 2.4, 2 * total), back = s0 > total, s = back ? 2 * total - s0 : s0;
      const [px, pz, dir] = alongPath(path, s), lateral = (col - 0.5) * 1.5 * (back ? -1 : 1);
      const heading = back ? dir + Math.PI : dir;
      const x = px + Math.cos(heading) * lateral, z = pz + Math.sin(heading) * lateral;
      const turnaround = Math.min(s0 % total, total - (s0 % total)) < 1.5;
      let pose = run(d, t * 1.45 + i * 0.31, { arms: m.stroller ? 0 : 1 });
      if (m.stroller) pose = { ...pose, cBend: 0.22, handL: side(-1, -0.02, -0.3, -0.42), handR: side(1, -0.02, -0.3, -0.42) };
      if (i === 5 && cyc(t, 14) < 2) pose = { ...pose, handL: side(-1, -0.1, -0.15, -0.3), hNod: 0.5 }; // checks the watch
      if (turnaround) pose = walk(d, t * 1.2);
      out.push({ x, z, heading, pose });
      if (m.stroller) props.push({ type: 'stroller', x: x + Math.sin(heading) * 0.95, y: 0, z: z - Math.cos(heading) * 0.95, yaw: heading, kid: i });
      void lap;
    });
    return { members: out, props };
  },
});
export function pathLength(path) { let l = 0; for (let i = 1; i < path.length; i++) l += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); return l; }
export function alongPath(path, s) {
  for (let i = 1; i < path.length; i++) {
    const [ax, az] = path[i - 1], [bx, bz] = path[i], l = Math.hypot(bx - ax, bz - az);
    if (s <= l || i === path.length - 1) { const k = clamp(s / (l || 1), 0, 1); return [mix(ax, bx, k), mix(az, bz, k), Math.atan2(bx - ax, -(bz - az))]; }
    s -= l;
  }
  return [path[0][0], path[0][1], 0];
}

def('phone-pacer', {
  label: 'A founder on a call who keeps circling back', radius: 3, stare: 'look',
  cast: () => [adult('caller', { vest: true })],
  frame(g, t, ms) {
    const d = ms[0].d, per = 16, u = cyc(t, per), r = 1.6;
    const walking = u < 11, a = (Math.min(u, 11) / 11) * TAU * 1.5;
    const x = Math.sin(a) * r, z = -Math.cos(a) * r;
    let pose, heading = a + Math.PI / 2;
    if (walking) pose = { ...walk(d, (a * r) / 1.16), handL: side(-1, -0.1, 0.12, -0.12), elbowL: { c: [-1, -0.6, 0] }, handR: side(1, 0.15 + 0.1 * Math.sin(t * 2.4), -0.25, -0.32), mouth: 0.4 * Math.abs(Math.sin(t * 6)) };
    else if (u < 13) pose = { ...stand(d), handL: side(-1, -0.1, 0.12, -0.12), elbowL: { c: [-1, -0.6, 0] }, handR: side(1, -0.05, -0.12 + 0.18 * Math.abs(Math.sin(t * 6)), -0.4), mouth: 0.6 }; // "let's take this offline"
    else pose = { ...stand(d), handL: side(-1, 0.3, 0.5, -0.05), handR: side(1, 0.3, 0.5, -0.05), hNod: -0.5, cBend: -0.1, mouth: 1 }; // throws both hands up
    return { members: [{ x, z, heading, pose }], props: [] };
  },
});


// --- v2: the Music Concourse audience and stage, and the Alamo Square postcard lawn ---------

/** The keynote's clock: the audience claps on the same beats. */
const KEYNOTE = 24;
def('keynote', {
  label: 'A demo-day keynote on the bandshell stage', radius: 6, stare: 'none', stage: true,
  cast: () => [adult('founder', { vest: true }), adult('cofounder', { vest: true })],
  frame(g, t, ms) {
    const u = cyc(t, KEYNOTE), d = ms[0].d, c = ms[1].d;
    // the founder paces the stage and sells; at 11 s "one more thing", at 14 s the co-founder demos "the AI" as a robot dance
    const pace = Math.sin(t * 0.32) * 2.6, walking = Math.abs(Math.cos(t * 0.32)) > 0.25 && u < 11;
    let fp, fx = pace, fh = Math.PI + (walking ? Math.sign(Math.cos(t * 0.32)) * 1.2 : 0);
    if (u < 11) fp = walking ? { ...walk(d, t * 0.55), handR: side(1, 0.15 + 0.1 * Math.sin(t * 2.2), -0.05, -0.35), mouth: 0.5 * Math.abs(Math.sin(t * 6)) } : { ...stand(d), handL: side(-1, 0.5, 0.05, -0.1), handR: side(1, 0.5, 0.05, -0.1), mouth: 0.7 };
    else if (u < 14) { fx = Math.sin(11 * 0.32 + Math.floor(t / KEYNOTE) * 0) * 0.5; fh = Math.PI; fp = { ...stand(d), handR: side(1, 0.05, 0.58, -0.12), handL: side(-1, 0.05, -0.38, 0), hNod: -0.15, mouth: 0.6 }; }
    else if (u < 19) { fh = Math.PI - 0.9; fp = { ...stand(d), cTurn: -0.4, handL: side(-1, 0.5, 0.1, -0.2), hTurn: -0.5, mouth: 0.3 }; }
    else fp = { ...stand(d), cBend: 0.55 * pulse(u, 19.5, 23, 0.6), handL: side(-1, 0.3, -0.25, -0.1), handR: side(1, 0.3, -0.25, -0.1) }; // takes a bow
    const demo = u > 14 && u < 19;
    const cp = demo ? dance(c, 'robot', (u - 14) * 3) : { ...stand(c), handL: side(-1, -0.1, -0.25, -0.3), handR: side(1, -0.1, -0.25, -0.3), hNod: 0.3 };
    return {
      members: [{ x: fx, z: 0, heading: fh, pose: fp }, { x: -3.2 + (demo ? 1.2 : 0), z: 1.2, heading: Math.PI + (demo ? 0.3 : 0.5), pose: cp }],
      props: [{ type: 'easel', x: 3.4, y: 0, z: 0.8, yaw: Math.PI - 0.4 }],
    };
  },
});

def('bench-audience', {
  label: 'An audience on the benches facing the bandshell', radius: 3, stare: 'look', benches: true,
  cast: (g) => Array.from({ length: Math.min(5, (g.seats ?? []).length) }, (_, i) => adult('listener', { slot: i, phone: i === 1, sleepy: i === 3 })),
  frame(g, t, ms) {
    const u = cyc(t, KEYNOTE), clap = (u > 13.4 && u < 15.4) || u > 20.5, laughNow = u > 15 && u < 17.5;
    const out = [], props = [];
    const look = g.look ?? [0, -30];
    ms.forEach((m, i) => {
      const free = g.seats.length > ms.length ? g.seats.filter((_, k) => k !== g.seed % g.seats.length) : g.seats, d = m.d, [x, z, heading] = free[i];
      let pose = sitBench(d);
      const toStage = Math.atan2(look[0] - x, -(look[1] - z)) - heading;
      pose.hTurn = Math.atan2(Math.sin(toStage), Math.cos(toStage)) * 0.8;
      if (m.phone) { pose = { ...pose, cBend: 0.25, hNod: 0.6, hTurn: 0, handL: [-0.06, 0.78, -0.3], handR: [0.06, 0.78, -0.3] }; props.push({ type: 'phone', attach: { m: i, joint: 'wrL', offset: [0.06, 0.03, 0] }, pitch: -1.0 }); }
      else if (m.sleepy) pose = { ...pose, cBend: 0.18 + 0.02 * Math.sin(t * 1.3), hNod: 0.75, hTilt: 0.25, hTurn: 0 };
      else if (clap) { const k = Math.abs(Math.sin(t * 9 + i)); pose = { ...pose, handL: side(-1, -0.06 + 0.07 * k, -0.18, -0.32), handR: side(1, -0.06 + 0.07 * k, -0.18, -0.32) }; }
      else if (laughNow && i % 2 === 0) pose = laugh(d, t + i, pose, { k: 0.7, hands: false });
      out.push({ x, z, heading, pose });
    });
    return { members: out, props };
  },
});

def('lawn-sitters', {
  label: 'Friends on the lawn looking at the view, one takes a selfie', radius: 3.2, stare: 'look',
  cast: () => [adult('friend', { slot: 0 }), adult('friend', { slot: 1 }), adult('friend', { slot: 2 }), adult('friend', { slot: 3 })],
  frame(g, t, ms) {
    const out = [], props = [];
    const kinds = ['cross', 'knees', 'legs', 'knees'], spots = [[-1.6, 0.1], [-0.55, -0.1], [0.55, 0.05], [1.6, -0.05]];
    const selfie = pulse(cyc(t, 15), 7, 12, 0.6);
    ms.forEach((m, i) => {
      const d = m.d, [x, z] = spots[i];
      let pose = sit(d, kinds[i]);
      pose = { ...pose, hTurn: 0.35 * Math.sin(t * 0.37 + i * 1.7), handL: side(-1, 0.18, -0.48, 0.1), handR: side(1, 0.18, -0.48, 0.1) };
      if (i === 1 && selfie) { pose = blendPose(pose, { ...pose, handR: side(1, 0.0, 0.32, -0.45), hTilt: -0.3, hTurn: -0.1, mouth: 0.6 }, selfie, d); props.push({ type: 'phone', attach: { m: i, joint: 'wrR', offset: [0, 0.03, 0] }, yaw: Math.PI }); }
      if (i === 2 && cyc(t + 3, 11) < 3) pose = { ...pose, handR: side(1, 0.2, 0.25, -0.5), hNod: -0.1 }; // points out a house
      if (i === 0 && selfie > 0.5) pose = { ...pose, hTurn: 0.6, handL: side(-1, 0.12, 0.35, -0.1) }; // leans into the selfie with a peace sign
      out.push({ x, z, heading: 0.12 * Math.sin(i * 2.1), pose });
    });
    return { members: out, props };
  },
});

def('row-photos', {
  label: 'Tourists photographing the row of houses', radius: 3.5, stare: 'look',
  cast: () => [adult('tourist', { slot: 0 }), adult('tourist', { slot: 1 }), adult('tourist', { slot: 2 })],
  frame(g, t, ms) {
    const out = [], props = [];
    ms.forEach((m, i) => {
      const d = m.d, x = (i - 1) * 1.5 + 0.4 * Math.sin(t * 0.2 + i), z = 0.3 * (i % 2);
      // phones up toward the row; the middle one sweeps a panorama, slowly turning
      const sweep = i === 1 ? 0.6 * Math.sin(t * 0.25) : 0.1 * Math.sin(t * 0.4 + i);
      let pose = { ...stand(d), handL: side(-1, -0.12, 0.12, -0.42), handR: side(1, -0.12, 0.14, -0.42), hNod: -0.05, cTurn: sweep * 0.5 };
      if (i === 2 && cyc(t, 13) < 4) pose = { ...stand(d), handR: side(1, 0.3, 0.4, -0.3), handL: side(-1, 0.05, -0.35, 0) }; // waves at someone across the street
      out.push({ x, z, heading: sweep * 0.5, pose });
      props.push({ type: 'phone', attach: { m: i, joint: 'wrR', offset: [-0.05, 0.05, 0] }, yaw: 0 });
    });
    return { members: out, props };
  },
});

export const ACTIVITY_KEYS = Object.keys(ACTIVITIES);

/** Build a member list for a group: dims and looks from the group seed. */
export function castGroup(g) {
  const spec = ACTIVITIES[g.activity];
  return spec.cast(g).map((m, i) => {
    const seed = (g.seed + i * 7919) >>> 0;
    if (m.kind === 'dog' || m.kind === 'duck') return { ...m, i, seed };
    const kid = m.kind === 'child';
    const height = kid ? 1.05 + 0.3 * rand(seed, 1) : 1.56 + 0.32 * rand(seed, 1);
    const d = bodyDims({ height, build: (rand(seed, 2) - 0.45) * 1.6, child: kid });
    return { ...m, i, seed, d };
  });
}
export { mix, ease, hang, cyc };
