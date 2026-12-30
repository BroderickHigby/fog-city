// People who fool around on the sidewalks all over the city: roller skaters in a train, a conga line, silly walks, a
// chase after a giant banana, a duel with loaves of bread. Two sizes of place: a SPOT is the strip of town-acts.mjs, a
// RUN is a longer and narrower strip that they go up and down. Same rules as activities.mjs, which adds them to its
// catalog; the group faces -z, the street. Everybody has fun: nobody is hurt and nobody is laughed at who did not start it.
import { rand, mix, clamp } from './rig.mjs';
import { stand, walk, run, dance, laugh, side, blendPose, wayOf } from './moves.mjs';
import { TOWN_ACT } from './town-acts.mjs';

/** Half the length and half the depth (m) of each kind of place, arms and props included. */
export const SILLY_SPOT = TOWN_ACT, SILLY_RUN = Object.freeze({ half: 9, deep: 1.05 });
/** The kinds, in the order in which places get them (place-silly-acts.mjs), so that neighbours differ. */
export const SILLY_SPOTS = ['silly-moves', 'silly-disco', 'silly-duel', 'silly-banana', 'silly-limbo', 'silly-mime', 'silly-hoops'];
export const SILLY_RUNS = ['silly-skaters', 'silly-chase', 'silly-walks', 'silly-duck', 'silly-conga', 'silly-copycat', 'silly-flamingos'];

const WHEELS = 0.075; // how far roller skates lift a person (m)
const TURN_R = 0.5, REACH = SILLY_RUN.half - 1.3; // a run turns in a half circle at each end

/** Where somebody is who has gone `s` metres along a run: up on the street side, back along the wall. */
export function lap(s, half = REACH, r = TURN_R) {
  const turn = Math.PI * r, all = 4 * half + 2 * turn, u = ((s % all) + all) % all;
  if (u < 2 * half) return { x: -half + u, z: -r, heading: Math.PI / 2 };
  if (u < 2 * half + turn) { const a = (u - 2 * half) / r; return { x: half + r * Math.sin(a), z: -r * Math.cos(a), heading: Math.PI / 2 + a }; }
  if (u < 4 * half + turn) return { x: half - (u - 2 * half - turn), z: r, heading: Math.PI * 1.5 };
  const a = (u - 4 * half - turn) / r;
  return { x: -half - r * Math.sin(a), z: r * Math.cos(a), heading: Math.PI * 1.5 + a };
}

/**
 * Arms that swing past shoulder height go round the front: straight out to both sides they look like a figure that
 * has no pose at all. Smooth, so nothing jumps.
 */
export function roundTheFront(pose) {
  const l = pose.handL?.c, r = pose.handR?.c;
  if (!l || !r) return pose;
  const out = (x) => clamp((Math.abs(x) - 0.12) / 0.1, 0, 1), level = (y) => clamp((0.32 - Math.abs(y)) / 0.14, 0, 1);
  const k = out(l[0]) * out(r[0]) * level(l[1]) * level(r[1]);
  if (!k) return pose;
  const front = ([x, y, z]) => ({ c: [x * (1 - 0.35 * k), y, mix(z, Math.min(z, -0.45), k)] });
  return { ...pose, handL: { ...pose.handL, ...front(l) }, handR: { ...pose.handR, ...front(r) } };
}

/** `kit`: activities.mjs def, ACTIVITIES, adult, cyc, pulse, face, skateStride. */
export function addSillyActs({ def, ACTIVITIES, adult, cyc, pulse, face, skateStride }) {
  const act = (key, label, half, cast, frame) => def(key, { label, radius: half, stare: 'look', fixed: true, silly: true, cast, frame: (...a) => { const f = frame(...a); for (const st of f.members) st.pose = roundTheFront(st.pose); return f; } });
  const spot = (key, label, cast, frame) => act(key, label, SILLY_SPOT.half, cast, frame);
  const route = (key, label, cast, frame) => act(key, label, SILLY_RUN.half, cast, frame);
  const many = (role, n, o = {}) => Array.from({ length: n }, (_, i) => adult(role, { slot: i, ...o }));
  const idle = (m, t) => { const r = (k) => rand(m.seed, k), s = Math.sin(t * (0.45 + 0.3 * r('w')) + 6 * r('p')); return { ...stand(m.d), pLean: 0.03 * s, cLean: -0.025 * s, hTurn: 0.3 * Math.sin(t * (0.2 + 0.15 * r('h')) + 6 * r('q')) }; };
  const clap = (m, t) => { const c = Math.abs(Math.sin(t * 5.4 + 3 * rand(m.seed, 'c'))); return { ...idle(m, t), hTurn: 0, handL: side(-1, -0.06 + 0.08 * c, -0.1, -0.32), handR: side(1, -0.06 + 0.08 * c, -0.1, -0.32), mouth: 0.4 }; };
  const film = (m, t) => ({ ...idle(m, t), hTurn: 0, handL: side(-1, -0.12, 0.28, -0.34), handR: side(1, -0.12, 0.3, -0.34) });
  const phone = (i) => ({ type: 'phone', attach: { m: i, joint: 'wrR', offset: [-0.05, -0.015, 0] } });
  const skates = (i, color) => ['anL', 'anR'].map((joint, k) => ({ type: 'skate', color, attach: { m: i, joint, offset: [0, 0, 0], foot: k ? 1 : -1 } }));
  const strideOf = (d) => 0.58 * d.H / 1.72;
  /** The dance `move`; its turn of the whole body goes to the heading. */
  const danced = (m, move, b) => { const { turn = 0, ...pose } = dance(m.d, move, b); return [pose, turn]; };
  /** The dance of this eight beats, out of the one before it within a beat or so. */
  const inTurn = (m, moves, n, into, b) => {
    const pick = (k) => danced(m, moves[((k % moves.length) + moves.length) % moves.length], b), k = clamp(into, 0, 1);
    if (k === 1) return pick(n);
    const [p0, t0] = pick(n - 1), [p1, t1] = pick(n);
    return [blendPose(p0, p1, k * k * (3 - 2 * k), m.d), mix(t0, t1, k)];
  };
  const at = (s, pose, more = {}) => ({ ...lap(s), pose, turnable: false, ...more });

  route('silly-skaters', 'Four roller skaters in a train, who take turns to show off', () => many('skater', 4, { skates: true }), (g, t, ms) => {
    const speed = 2.3, props = [];
    const out = ms.map((m, i) => {
      const s = t * speed - i * 1.15, ph = t * 0.7, u = cyc(t - i * 4, 16);
      let pose = skateStride(m.d, ph);
      if (i) pose = { ...pose, handL: [-0.17, m.d.H * 0.79, -0.62], handR: [0.17, m.d.H * 0.79, -0.62] }; // on the shoulders in front
      const p = at(s, pose, { lift: WHEELS });
      // The first one spins, the last one waves; in the middle they bob to the beat.
      if (i === 0) p.pose = { ...pose, handL: side(-1, 0.4, 0.12 + 0.2 * Math.sin(t * 2), 0), handR: side(1, 0.4, 0.12 - 0.2 * Math.sin(t * 2), 0), mouth: 0.5 };
      if (!i && u < 1.6) p.heading += (0.5 - 0.5 * Math.cos((u / 1.6) * Math.PI)) * Math.PI * 2;
      if (i === 3) p.pose = blendPose(pose, { ...pose, handR: [0.46 + 0.12 * Math.sin(t * 8), m.d.H * 1.12, -0.12], hTurn: 0.8 }, pulse(u, 0.2, 6, 0.6), m.d);
      props.push(...skates(i, g.seed + i));
      return p;
    });
    return { members: out, props };
  });

  route('silly-chase', 'Two friends chase a third who took their giant banana', () => many('friend', 3), (g, t, ms) => {
    const speed = 3.3, props = [];
    const out = ms.map((m, i) => {
      // (the gap opens and closes, they never get it)
      const s = t * speed - [0, 2.0 + 0.45 * Math.sin(t * 0.7), 4.3 + 0.8 * Math.sin(t * 0.43 + 1)][i], stride = 0.95 * m.d.H / 1.72, pose = run(m.d, s / (2 * stride) + i * 0.3, { stride });
      if (i === 0) return at(s, { ...pose, handL: side(-1, -0.02, 0.42, -0.1), handR: side(1, -0.02, 0.42, -0.1), elbowL: { c: [-1, 0, 0] }, elbowR: { c: [1, 0, 0] }, hTurn: 0.7 * Math.sin(t * 0.9), mouth: 0.7 });
      const w = Math.sin(t * 9 + i * 2);
      return at(s, { ...pose, handL: i === 1 ? side(-1, 0.04, 0.12 + 0.08 * w, -0.5) : pose.handL, handR: side(1, 0.06, 0.2 - 0.08 * w, i === 1 ? -0.5 : -0.35), mouth: 0.4 + 0.3 * w });
    });
    const p = out[0];
    props.push({ type: 'big-banana', x: p.x, y: ms[0].d.H + 0.2, z: p.z, yaw: p.heading + Math.PI / 2, roll: 0.12 * Math.sin(t * 7), rider: 0 });
    return { members: out, props };
  });

  // Silly walks: each of them has an own way to go.
  const WALKS = [
    (d, ph) => { const a = ph * Math.PI * 2, kick = (q) => Math.max(0, Math.cos(q)) ** 1.5, p = walk(d, ph, { arms: 2.2 }); p.footL = [p.footL[0], p.footL[1] + 0.52 * kick(a), p.footL[2] - 0.5 * kick(a)]; p.footR = [p.footR[0], p.footR[1] + 0.52 * kick(a + Math.PI), p.footR[2] - 0.5 * kick(a + Math.PI)]; return { ...p, cBend: -0.14, hNod: -0.1 }; },
    (d, ph) => { const s = Math.sin(ph * Math.PI * 2); return { ...walk(d, ph, { crouch: 0.2 * d.hipY, lift: 0.16 }), pLean: 0.2 * s, cLean: -0.3 * s, handL: side(-1, 0.42, 0.05 + 0.25 * s, 0), handR: side(1, 0.42, 0.05 - 0.25 * s, 0), hTilt: 0.25 * s }; },
    (d, ph) => { const p = walk(d, ph, { lift: 0.2 }), n = 0.12 * Math.sin(ph * Math.PI * 4); return { ...p, cBend: 0.3 + n, hNod: -0.45 - 2 * n, handL: side(-1, 0.06, -0.12, 0.14), handR: side(1, 0.06, -0.12, 0.14), elbowL: { c: [-1, -0.1, 0.5] }, elbowR: { c: [1, -0.1, 0.5] } }; },
  ];
  route('silly-walks', 'Three friends, each with a sillier walk than the one before', () => many('friend', 3), (g, t, ms) => ({
    members: ms.map((m, i) => { const s = t * 1.05 - i * 2.1, k = (i + g.seed) % WALKS.length; return at(s, { ...WALKS[k](m.d, s / (2 * strideOf(m.d)) + i * 0.21), mouth: 0.3 }); }), props: [],
  }));

  route('silly-duck', 'Two people carry a giant rubber duck, and a third shows the way', () => [...many('carrier', 2), adult('guide')], (g, t, ms) => {
    const speed = 0.95, s0 = t * speed, bob = 0.03 * Math.sin(t * 5);
    const out = ms.map((m, i) => {
      const s = s0 + [0.95, -0.95, 3.1][i], stride = strideOf(m.d) * 0.85, pose = walk(m.d, s / (2 * stride) + i * 0.4, { stride });
      if (i === 2) { const w = Math.sin(t * 3); return at(s, { ...pose, handL: side(-1, 0.3 + 0.12 * w, 0.4, -0.15), handR: side(1, 0.3 - 0.12 * w, 0.4, -0.15), hTurn: 0.9 * Math.sin(t * 0.8), mouth: 0.5 }); }
      const back = i === 0 ? 1 : -1; // the first one holds the duck behind the back
      return at(s, { ...pose, cBend: i ? -0.08 : 0.12, handL: [-0.3, m.d.hipY + 0.06 + bob, 0.33 * back], handR: [0.3, m.d.hipY + 0.06 + bob, 0.33 * back], hTurn: 0.5 * Math.sin(t * 0.6 + i * 2) });
    });
    const p = lap(s0);
    return { members: out, props: [{ type: 'rubber-duck', x: p.x, y: ms[0].d.hipY - 0.12 + bob, z: p.z, yaw: p.heading, roll: 0.06 * Math.sin(t * 2.5), rider: 1 }] };
  });

  route('silly-conga', 'A conga line of five', () => many('dancer', 5), (g, t, ms) => ({
    // One, two, three, kick: the kick goes to the side, left and right in turn.
    members: ms.map((m, i) => {
      // (and it runs down the line: each has it a moment after the one in front)
      const beat = t * 2.1 - i * 0.17, w = wayOf(m.d), bar = beat / 4, k = pulse(cyc(beat, 4), 2.75, 3.95, 0.45), s = Math.floor(bar) % 2 ? 1 : -1, d = m.d, dist = t * 0.62 - i * 0.92;
      const pose = walk(d, beat / 4 + 0.25, { stride: 0.34, lift: 0.1 }), foot = s > 0 ? 'footR' : 'footL';
      pose[foot] = [mix(pose[foot][0], s * 0.48, k), mix(pose[foot][1], d.ankleY + 0.26, k), mix(pose[foot][2], -0.1, k)];
      Object.assign(pose, { px: 0.035 * w.aside, pLean: -0.12 * s * k, cLean: 0.16 * s * k + 0.05 * w.lean, cBend: (pose.cBend ?? 0) + 0.05 * w.back, pTurn: 0.2 * Math.sin(beat * Math.PI / 2) + 0.08 * w.turn, mouth: 0.4 * k });
      if (i) Object.assign(pose, { handL: [-0.17, d.H * 0.79, -0.5], handR: [0.17, d.H * 0.79, -0.5] });
      else Object.assign(pose, { handL: side(-1, 0.3, 0.42 + 0.1 * Math.sin(beat * Math.PI), -0.1), handR: side(1, 0.3, 0.42 - 0.1 * Math.sin(beat * Math.PI), -0.1) });
      return at(dist, pose);
    }), props: [],
  }));

  route('silly-copycat', 'Someone copies a friend who looks at the phone, and stands very still when the friend looks back', () => many('friend', 2), (g, t, ms) => {
    // Eight steps, a stop, a look over the shoulder; behind, the other one creeps, freezes and looks at the sky.
    const per = 11, go = 7.4, u = cyc(t, per), n = Math.floor(t / per), v = 1.1;
    const gone = n * v * (go - 0.5) + v * (u < 0.5 ? u * u : u < go - 0.5 ? u - 0.25 : u < go ? go - 0.5 - 0.25 + 0.25 - (go - u) ** 2 : go - 0.5);
    const still = clamp(u < 0.5 ? 1 - u / 0.5 : (u - go + 0.5) / 0.5, 0, 1), look = pulse(u, 8.3, 10.3, 0.35), a = ms[0], b = ms[1];
    const lead = { ...blendPose(walk(a.d, gone / (2 * strideOf(a.d))), stand(a.d), still, a.d), handR: side(1, -0.06, -0.04, -0.32), hNod: 0.35 * (1 - look), hTurn: 1.15 * look, cTurn: 0.55 * look };
    const creep = { ...walk(b.d, gone / (2 * strideOf(b.d)), { lift: 0.26, crouch: 0.08 }), cBend: 0.34, hNod: -0.3, handL: side(-1, 0.02, -0.02, -0.36), handR: side(1, 0.02, -0.02, -0.36), mouth: 0.3 };
    const innocent = { ...stand(b.d), cBend: -0.05, hNod: -0.5, hTilt: 0.15, handL: side(-1, -0.12, -0.46, 0.2), handR: side(1, -0.12, -0.46, 0.2), mouth: 0.35 };
    return { members: [at(gone, lead), at(gone - 1.15, blendPose(creep, innocent, clamp((u < 0.7 ? 0.7 - u : u - 7.3) / 0.6, 0, 1), b.d))], props: [phone(0)] };
  });

  route('silly-flamingos', 'Three people skip down the street with pink swim rings on', () => many('friend', 3), (g, t, ms) => {
    const props = [];
    const out = ms.map((m, i) => {
      // A skip: a step and a hop on the same foot, then the other foot.
      const s = t * 1.9 - i * 1.75, ph = s / 1.9 + i * 0.37, hop = Math.abs(Math.sin(ph * Math.PI * 2)), pose = run(m.d, ph, { stride: 0.75, lean: 0.02 }), w = Math.sin(ph * Math.PI * 2);
      const p = at(s, { ...pose, handL: side(-1, 0.42, -0.02 + 0.22 * w, -0.02), handR: side(1, 0.42, -0.02 - 0.22 * w, -0.02), hTilt: 0.12 * w, mouth: 0.5 }, { lift: 0.13 * hop * hop });
      props.push({ type: 'flamingo', x: p.x, y: p.lift + m.d.hipY + 0.04, z: p.z, yaw: p.heading, roll: 0.09 * w, rider: i, color: g.seed + i });
      return p;
    });
    return { members: out, props };
  });

  const FAN = [[1.75, 0.3], [2.3, -0.35]];
  spot('silly-moves', 'Four friends do the same dance, one of them always the wrong way round', () => [adult('dancer', { slot: 0 }), ...many('friend', 3)], (g, t, ms) => {
    const beat = t * 1.95, n = Math.floor(beat / 8), MOVES = ['raiseRoof', 'point', 'shuffle', 'sprinkler', 'robot', 'twist', 'airGuitar', 'armsUp'], odd = n % 4;
    const out = ms.map((m, i) => {
      const [pose, turn] = inTurn(m, MOVES, n + g.seed % 8, cyc(beat, 8) / 1.5, beat * 0.5 + 0.02 * i);
      return { x: -1.5 + i * 1.05, z: i % 2 ? 0.32 : -0.3, heading: turn + (i === odd ? Math.PI * pulse(cyc(beat, 8), 0, 7.6, 0.8) : 0), pose: { ...pose, mouth: 0.3 } };
    });
    return { members: out, props: [{ type: 'speaker', x: -2.4, y: 0, z: 0.6, yaw: 0.2 }] };
  });

  spot('silly-disco', 'Roller skaters dance on the spot around a speaker', () => many('skater', 3, { skates: true }), (g, t, ms) => {
    const props = [{ type: 'speaker', x: 0, y: 0, z: 0, yaw: 0 }];
    const out = ms.map((m, i) => {
      const th = t * 0.95 + (i / 3) * Math.PI * 2, x = Math.sin(th) * 1.8, z = -Math.cos(th) * 0.72, u = cyc(t + i * 3.1, 9.3), spin = u < 1.5 ? (0.5 - 0.5 * Math.cos((u / 1.5) * Math.PI)) * Math.PI * 2 : 0, w = Math.sin(t * 6);
      let pose = skateStride(m.d, t * 0.72 + i * 0.3);
      pose = blendPose(pose, { ...pose, handL: side(-1, 0.3, 0.42 + 0.08 * w, -0.05), handR: side(1, 0.3, 0.42 - 0.08 * w, -0.05), mouth: 0.4 }, pulse(u, 1.4, 5.4, 0.6), m.d);
      pose = blendPose(pose, { ...pose, handL: side(-1, 0.02, -0.12, -0.3), handR: side(1, 0.02, -0.12, -0.3) }, Math.max(pulse(u, -0.5, 1.7, 0.5), pulse(u, 8.8, 9.8, 0.5)), m.d);
      props.push(...skates(i, g.seed + i));
      return { x, z, heading: Math.atan2(Math.cos(th) * 1.8, -Math.sin(th) * 0.72) + spin, lift: WHEELS, pose, turnable: false };
    });
    return { members: out, props };
  });

  spot('silly-duel', 'Two friends duel with long loaves of bread; two more cheer', () => [...many('duelist', 2), ...many('listener', 2)], (g, t, ms) => {
    const u = cyc(t, 12), bow = pulse(u, 10, 11.8, 0.5), step = 0.22 * Math.sin(t * 1.5) * (1 - bow), hit = Math.sin(t * 5.2), props = [];
    const out = ms.map((m, i) => {
      if (i > 1) { const [x, z] = FAN[i - 2]; return { x, z, heading: face(x, z, -1, 0), pose: i === 2 ? clap(m, t) : blendPose(film(m, t), laugh(m.d, t, idle(m, t)), bow, m.d) }; }
      const s = i ? 1 : -1, h = s * hit, d = m.d;
      const fence = { ...stand(d), hipY: d.hipY * 0.9, cTurn: -0.35, footL: [-0.12, d.ankleY, 0.3], footR: [0.12, d.ankleY, -0.34 + 0.06 * h], handR: side(1, 0.12, 0.02 + 0.2 * h, -0.42), handL: side(-1, 0.24, 0.32, 0.18), mouth: 0.3 };
      const p = { x: -0.95 + s * 0.88 + step, z: 0, heading: -s * Math.PI / 2, pose: blendPose(fence, { ...stand(d), cBend: 0.75, hNod: 0.2, handR: side(1, 0.3, -0.35, -0.1), handL: side(-1, -0.1, -0.2, -0.25) }, bow, d) };
      props.push({ type: 'baguette', attach: { m: i, joint: 'wrR', offset: [0, 0, 0] }, pitch: mix(0.5 + 0.35 * h, -0.4, bow), roll: 0 });
      return p;
    });
    props.push(phone(3));
    return { members: out, props };
  });

  spot('silly-banana', 'Somebody dressed as a banana dances, and friends take turns to pose', () => [adult('banana', { suit: true }), ...many('friend', 3)], (g, t, ms) => {
    const beat = t * 1.8, n = Math.floor(t / 7), u = cyc(t, 7), [pose, turn] = inTurn(ms[0], ['armsUp', 'shuffle', 'point'], n, u, beat * 0.6), who = 1 + (n % 2), props = [phone(3)];
    const suit = { x: -0.9, z: 0.1, heading: 0.45 * turn, pose: { ...pose, cBend: 0, cLean: 0, cTurn: 0, pLean: 0.08 * Math.sin(beat * Math.PI * 0.6), pBend: 0 } };
    props.push({ type: 'banana-suit', x: suit.x, y: 0.42 * ms[0].d.H, z: suit.z, yaw: suit.heading, roll: -suit.pose.pLean, s: ms[0].d.H / 1.72, rider: 0 });
    const out = [suit, ...ms.slice(1).map((m, k) => {
      const i = k + 1;
      if (i === 3) return { x: 1.9, z: -0.3, heading: face(1.9, -0.3, -0.9, 0.1), pose: film(m, t) };
      const x = i === 1 ? -1.85 : 0.1, z = 0.15, up = i === who ? pulse(u, 0.8, 6, 0.6) : 0;
      return { x, z, heading: 0.5 * (i === 1 ? 1 : -1) * (1 - up) + 0.6 * up, pose: blendPose(clap(m, t), { ...danced(m, 'raiseRoof', beat * 0.6)[0], mouth: 0.6 }, up, m.d) };
    })];
    return { members: out, props };
  });

  spot('silly-limbo', 'Two people hold a pole and the others go under it', () => many('friend', 4), (g, t, ms) => {
    const n = Math.floor(t / 7), u = cyc(t, 7), low = 1.18 - 0.1 * (n % 3), cross = clamp((u - 1.2) / 4.2, 0, 1), props = [{ type: 'pole', x: 0, y: low, z: 0, yaw: 0 }];
    const out = ms.map((m, i) => {
      const d = m.d;
      if (i < 2) { const s = i ? 1 : -1; return { x: 0.12 * s, z: 0.74 * s, heading: i ? 0 : Math.PI, pose: { ...idle(m, t), hTurn: 0.4 * Math.sin(t + i), handL: [-0.12, low, -0.3], handR: [0.12, low, -0.3], mouth: 0.3 } }; }
      // They go one after the other, then both come back the same way.
      const j = i - 2, way = (k) => (k ? 2.2 : -2.2), step = ((n % 4) + 4) % 4, mine = step % 2 === j, there = way(step > j && step <= j + 2 ? 1 : 0), zEnd = j ? 0.4 : -0.4;
      const from = there, k = mine ? cross : 0, x = mix(from, -from, k), z = zEnd * Math.min(1, Math.abs(x) / 1.7);
      const under = mine ? clamp((1.25 - Math.abs(x)) / 0.55, 0, 1) : 0, stride = 0.2, w = walk(d, (k * 4.4) / (2 * stride), { stride, arms: 0.5 });
      const limbo = { ...w, hipY: d.hipY * 0.62, pBend: -0.55, cBend: -0.5, hNod: 0.55, pz: -0.22, handL: side(-1, 0.45, -0.1, 0.05), handR: side(1, 0.45, -0.1, 0.05), mouth: 0.4 };
      // (who is over there turns round to the pole)
      const turned = mine ? pulse(u, 5.4, 9, 1) : 0, go = mine ? pulse(cross, 0, 1, 0.08) : 0;
      return { x, z, heading: -Math.sign(from) * Math.PI / 2 + turned * Math.PI, pose: blendPose(blendPose(clap(m, t), w, go, d), limbo, under, d), turnable: false };
    });
    return { members: out, props };
  });

  spot('silly-mime', 'A mime behind a wall that is not there; a friend tries to find it too', () => many('mime', 4), (g, t, ms) => {
    const u = cyc(t, 16), pull = pulse(u, 9, 15.4, 0.6), p1 = Math.sin(t * 2.2), tug = Math.sin(t * 2.6), out = ms.map((m, i) => {
      const d = m.d;
      if (i > 1) { const [x, z] = [[1.35, 0.35], [2.15, -0.3]][i - 2]; return { x, z, heading: face(x, z, -1, -0.1), pose: i === 2 ? laugh(d, t, idle(m, t), { k: 0.35 + 0.35 * Math.sin(t * 0.5) }) : film(m, t) }; }
      const lag = i ? 0.8 : 0, a = Math.sin((t - lag) * 2.2), wall = { ...stand(d), cLean: 0.06 * a, footL: [-d.hipHalf * 1.3, d.ankleY, 0.05], footR: [d.hipHalf * 1.3, d.ankleY, -0.05], handL: side(-1, 0.12 + 0.14 * Math.max(0, -a), 0.1 + 0.2 * Math.max(0, p1), -0.42), handR: side(1, 0.12 + 0.14 * Math.max(0, a), 0.1 + 0.2 * Math.max(0, -p1), -0.42), hTilt: 0.12 * a };
      const rope = { ...stand(d), pBend: -0.12 - 0.08 * tug, hipY: d.hipY * 0.9, footL: [-0.14, d.ankleY, -0.32], footR: [0.14, d.ankleY, 0.28], handL: side(-1, -0.1, -0.14, -0.42 + 0.14 * tug), handR: side(1, -0.14, -0.14, -0.22 + 0.14 * tug), mouth: 0.4 };
      return { x: -1.6 + i * 1.35, z: 0.12 * i, heading: mix(0, i ? -Math.PI / 2 : Math.PI / 2, pull), pose: blendPose(wall, rope, pull, d) };
    });
    return { members: out, props: [phone(3)] };
  });

  spot('silly-hoops', 'Three people see who can keep a hoop up the longest', () => [...many('friend', 3), adult('judge')], (g, t, ms) => {
    const props = [], beat = t * 1.9;
    const out = ms.map((m, i) => {
      if (i === 3) return { x: 2.25, z: -0.2, heading: face(2.25, -0.2, 0, 0), pose: blendPose(film(m, t), clap(m, t), clamp(0.5 + 3 * Math.sin(t * 0.4), 0, 1), m.d) };
      const a = beat * Math.PI * 2 * (0.8 + 0.05 * i) + i * 2, d = m.d, x = -1.95 + i * 1.25, z = i % 2 ? 0.25 : -0.15;
      props.push({ type: 'hoop', x: x + 0.13 * Math.sin(a), y: d.hipY + 0.1, z: z - 0.13 * Math.cos(a), pitch: 0.12 * Math.cos(a), roll: 0.12 * Math.sin(a), color: g.seed + i, rider: i });
      const w = Math.sin(t * 2.2 + i * 2);
      return { x, z, heading: 0.12 * Math.sin(t * 0.3 + i), pose: { ...stand(d), hipY: d.hipY * 0.97, px: -0.05 * Math.sin(a), pz: 0.05 * Math.cos(a), pLean: 0.09 * Math.sin(a), cLean: -0.09 * Math.sin(a), footL: [-d.hipHalf * 1.4, d.ankleY, 0.03], footR: [d.hipHalf * 1.4, d.ankleY, -0.03], handL: side(-1, 0.32, 0.25 + 0.12 * w, -0.05), handR: side(1, 0.32, 0.25 - 0.12 * w, -0.05), mouth: 0.3 } };
    });
    // (the hoop belongs to the figure's waist; the judge holds a phone while filming)
    if (Math.sin(t * 0.4) < -0.17) props.push(phone(3));
    return { members: out, props };
  });
}
