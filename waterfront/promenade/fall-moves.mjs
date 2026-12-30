// How a person staggers, leaps, lands and gets up (tumble.mjs says when). Pure; joints as in skateboard/points.mjs.
//
// An "actor" is a body on or near its feet: the middle of the hips with a speed, a lean, two arms and two shoes. A shoe
// that stands stays where it is until it steps (nothing slides), the hips go no higher than the standing leg reaches, and
// in the air they fall as gravity says. A body that has lost its feet is the ragdoll's (skateboard/ragdoll.mjs); here it
// gets some life: hands that reach for the ground, a head held off it, knees that bend one way only.
import { DT } from '../../src/sim/contract.ts';
import { BODY, J, JOINTS, add, bend, cross, dot, len, mix, sub, unit } from '../skateboard/points.mjs';
import { startFall, THICK } from '../skateboard/ragdoll.mjs';

export const GRAVITY = 9.81;
const LEG = BODY.thigh + BODY.calf, REACH = LEG - .004, SIDE = .1, STAND = BODY.ankle + LEG * .985;
const LEFT = 0, RIGHT = 1;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const smooth = (t) => { const k = clamp(t, 0, 1); return k * k * (3 - 2 * k); };
const flat = (v) => { const l = Math.hypot(v[0], v[2]); return l > 1e-6 ? [v[0] / l, 0, v[2] / l] : null; };
const mid = (P, a, b) => mix(P[a], P[b], .5);
export const facing = (h) => [Math.sin(h), 0, -Math.cos(h)];
export const leftOf = (h) => [-Math.cos(h), 0, -Math.sin(h)];
const turnTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * The joints of a body: H (middle of the hips), S (the way of the spine), L (its left), hands and feet (wrists and
 * ankles, [left, right]), and the ways the knees and elbows point.
 */
export function figure({ H, S, L, hands, feet, knees, elbows, crown = null }) {
  const P = Array(JOINTS), s = unit(S), l = unit(add(L, s, -dot(L, s))), chest = add(H, s, BODY.torso);
  P[J.hipL] = add(H, l, BODY.hip); P[J.hipR] = add(H, l, -BODY.hip);
  P[J.shL] = add(chest, l, BODY.shoulder); P[J.shR] = add(chest, l, -BODY.shoulder);
  P[J.neck] = add(chest, s, BODY.neck); P[J.crown] = add(P[J.neck], crown ? unit(crown) : s, BODY.head);
  [P[J.knL], P[J.anL]] = bend(P[J.hipL], feet[0], BODY.thigh, BODY.calf, knees[0]);
  [P[J.knR], P[J.anR]] = bend(P[J.hipR], feet[1], BODY.thigh, BODY.calf, knees[1]);
  [P[J.elL], P[J.haL]] = bend(P[J.shL], hands[0], BODY.upperArm, BODY.foreArm, elbows[0]);
  [P[J.elR], P[J.haR]] = bend(P[J.shR], hands[1], BODY.upperArm, BODY.foreArm, elbows[1]);
  return P;
}

// ---- on the feet --------------------------------------------------------------------------------------------------

/** Hands as (out to the side, up, ahead) of the shoulder, metres. */
export const ARMS = Object.freeze({
  down: [[.05, -.53, .06], [.05, -.53, .06]], back: [[.16, -.36, -.34], [.16, -.36, -.34]], up: [[.3, .38, .14], [.3, .38, .14]],
  out: [[.47, .08, .1], [.47, .08, .1]], drive: [[.3, .22, .36], [.38, -.12, -.24]], ahead: [[.16, -.12, .48], [.16, -.12, .48]], guard: [[.2, -.02, .4], [.2, -.02, .4]],
});

/** A person who stands at (x, z), as an actor. */
export function createActor(x, z, heading, height) {
  const l = leftOf(heading), foot = (k) => { const s = k ? -SIDE : SIDE, fx = x + l[0] * s, fz = z + l[2] * s; return [fx, height(fx, fz) + BODY.ankle, fz]; };
  return { H: [x, height(x, z) + STAND, z], vy: 0, V: [0, 0], heading, tilt: [0, 0], arms: ARMS.down.map((a) => [...a]), feet: [foot(LEFT), foot(RIGHT)], swing: null, wave: 0 };
}

/** The joints of the actor now. */
export function drawActor(a) {
  const L = leftOf(a.heading), F = facing(a.heading), t = Math.min(.96, Math.hypot(...a.tilt)), k = t / (Math.hypot(...a.tilt) || 1);
  const S = [a.tilt[0] * k, Math.sqrt(1 - t * t), a.tilt[1] * k], l = unit(add(L, S, -dot(L, S))), front = cross(l, S);
  const hands = [LEFT, RIGHT].map((i) => {
    const side = i ? -1 : 1, sh = add(add(a.H, S, BODY.torso), l, BODY.shoulder * side), [out, up, ahead] = a.arms[i];
    return add(add(add(sh, l, out * side), [0, 1, 0], up), front, ahead);
  });
  const elbows = [1, -1].map((side) => add(add([0, -.5, 0], front, -.8), l, side * .5));
  // (the head stays nearer to level than the chest)
  return figure({ H: a.H, S, L: l, hands, feet: a.feet, knees: [add(F, l, .12), add(F, l, -.12)], elbows, crown: add(S, [0, 1, 0], .5) });
}

/** Arms and lean go toward what they should be, quickly and without a jump. */
export function carry(a, arms, tilt, rate = 9) {
  const k = 1 - Math.exp(-rate * DT);
  a.arms = a.arms.map((v, i) => mix(v, arms[i], k));
  a.tilt = a.tilt.map((v, i) => v + (tilt[i] - v) * k);
}
/** Arms that wheel for balance, `much` 0..1. */
export function wheel(a, base, much, side = 1) {
  a.wave += DT * 13;
  return base.map(([out, up, ahead], i) => { const q = a.wave + i * 2.6; return [out + .06 * much * Math.sin(q * .7), up + .26 * much * Math.sin(q), ahead + .2 * much * Math.cos(q) * side]; });
}

/**
 * One tick on the feet: the hips go on with their speed, a shoe that is left behind steps to where it is needed next, and
 * the hips sink or rise to `up` metres above the ground as far as the standing leg lets them.
 */
export function stepFeet(a, env, up, pace = 1) {
  const height = env.height, L = leftOf(a.heading), nx = a.H[0] + a.V[0] * DT, nz = a.H[2] + a.V[1] * DT, speed = Math.hypot(...a.V);
  if (speed > .05 && env.wall(nx + a.V[0] / speed * .25, nz + a.V[1] / speed * .25)) a.V = [0, 0];
  else { a.H[0] = nx; a.H[2] = nz; }
  const spot = (i, ahead) => { const s = i ? -SIDE : SIDE, x = a.H[0] + L[0] * s + a.V[0] * ahead, z = a.H[2] + L[2] * s + a.V[1] * ahead; return [x, height(x, z) + BODY.ankle, z]; };
  if (a.swing) {
    const w = a.swing; w.t += DT;
    const u = Math.min(1, w.t / w.time), k = smooth(u);
    a.feet[w.i] = mix(w.from, w.to, k); a.feet[w.i][1] += w.lift * Math.sin(Math.PI * u);
    if (u >= 1) { a.feet[w.i] = [...w.to]; a.swing = null; a.steps = (a.steps ?? 0) + 1; }
  }
  if (!a.swing) {
    const off = [LEFT, RIGHT].map((i) => { const h = spot(i, .06); return Math.hypot(a.feet[i][0] - h[0], a.feet[i][2] - h[2]); }), i = off[0] > off[1] ? LEFT : RIGHT;
    if (off[i] > (speed > .5 ? .14 : .07)) {
      const time = clamp(.34 - speed * .035, .15, .32) / pace, ahead = Math.min(time * 1.45, time + .36 / Math.max(.5, speed));
      a.swing = { i, t: 0, time, from: [...a.feet[i]], to: spot(i, ahead), lift: .08 + Math.min(.06, speed * .02) };
      const long = Math.hypot(a.swing.to[0] - a.swing.from[0], a.swing.to[2] - a.swing.from[2]), most = Math.max(5.6, speed * 1.9) * time;
      if (long > most) { const to = mix(a.swing.from, a.swing.to, most / long); to[1] = height(to[0], to[2]) + BODY.ankle; a.swing.to = to; }
      a.swing.time = Math.max(time, Math.min(long, most) * .16);
    }
  }
  // (faster than anybody runs: the shoe that is left behind comes off the ground and trails)
  if (speed > 3) for (const i of [LEFT, RIGHT]) if (a.swing?.i !== i) {
    const f = a.feet[i], dx = f[0] - a.H[0], dz = f[2] - a.H[2], d = Math.hypot(dx, dz), y = height(f[0], f[2]) + BODY.ankle;
    if (d > .46) { const to = Math.max(.46, d - .1) / d; f[0] = a.H[0] + dx * to; f[2] = a.H[2] + dz * to; f[1] = Math.min(y + .14, f[1] + 1.8 * DT); }
  }
  // The hips: a spring in the knees, held by the leg that stands.
  const ground = height(a.H[0], a.H[2]);
  a.vy += ((ground + up - a.H[1]) * 95 - a.vy * 15) * DT;
  a.H[1] += a.vy * DT;
  for (const i of [LEFT, RIGHT]) if (a.swing?.i !== i) {
    const f = a.feet[i], s = i ? -BODY.hip : BODY.hip, d = Math.hypot(a.H[0] + L[0] * s - f[0], a.H[2] + L[2] * s - f[2]), top = f[1] + Math.sqrt(Math.max(.09, REACH * REACH - d * d));
    if (a.H[1] > top) { a.H[1] = Math.max(top, a.H[1] - 2.4 * DT); a.vy = Math.min(a.vy, 0); }
  }
}
export function turnActor(a, to, rate) { const d = turnTo(a.heading, to); a.heading += clamp(d, -rate * DT, rate * DT); return Math.abs(d); }

/** The actor's hips fly at V, vy. The shoes go from where they left the ground to where they come down. */
export function takeOff(a, V, vy, lead, height, both = false) {
  const ground = height(a.H[0], a.H[2]);
  // (they come down with bent knees)
  const flight = (y) => (vy + Math.sqrt(Math.max(0, vy * vy + 2 * GRAVITY * (a.H[1] - y)))) / GRAVITY;
  let down = ground + STAND - (both ? .1 : .13), time = flight(down);
  // (on a slope they come down on the ground where they land)
  for (let k = 0; k < 2; k++) { down = height(a.H[0] + V[0] * time, a.H[2] + V[1] * time) + STAND - (both ? .1 : .13); time = flight(down); }
  a.V = V; a.vy = vy; a.swing = null;
  const L = leftOf(a.heading), speed = Math.hypot(...V) || 1, dir = [V[0] / speed, 0, V[1] / speed], end = [a.H[0] + V[0] * time, 0, a.H[2] + V[1] * time];
  const land = [LEFT, RIGHT].map((i) => {
    const s = i ? -SIDE : SIDE, on = both ? (i === lead ? .16 : .06) : i === lead ? .3 : -.42, x = end[0] + L[0] * s + dir[0] * on, z = end[2] + L[2] * s + dir[2] * on;
    return [x, height(x, z) + BODY.ankle + (both || i === lead ? 0 : .16), z];
  });
  const hip = [end[0], down, end[2]];
  a.fly = { t: 0, time, lead, from: a.feet.map((f) => sub(f, a.H)), to: land.map((f) => sub(f, hip)), at: [...a.H], both };
}
/** One tick in the air. True when the shoes are down. */
export function fly(a) {
  const f = a.fly; f.t += DT;
  const t = Math.min(f.t, f.time), u = t / f.time, k = smooth(u);
  a.H = [f.at[0] + a.V[0] * t, f.at[1] + a.vy * t - GRAVITY * t * t / 2, f.at[2] + a.V[1] * t];
  a.feet = f.from.map((v, i) => { const p = add(a.H, mix(v, f.to[i], k)); p[1] += Math.sin(Math.PI * u) * (f.both ? .2 : i === f.lead ? .16 : .05); return p; });
  if (f.t < f.time) return false;
  a.vy -= GRAVITY * f.time; a.fly = null;
  // (the shoe that is still behind steps on at once)
  if (!f.both) { const i = 1 - f.lead, L = leftOf(a.heading), s = i ? -SIDE : SIDE, x = a.H[0] + a.V[0] * .36 + L[0] * s, z = a.H[2] + a.V[1] * .36 + L[2] * s; a.swing = { i, t: 0, time: .26, from: [...a.feet[i]], to: [x, a.feet[f.lead][1], z], lift: .06 }; }
  return true;
}

/**
 * The joints P, none farther than `most` metres from where it was a tick ago: a knee or an elbow that would flip over as
 * a limb comes straight swings round. The shoes keep their place unless `all`.
 */
export function follow(before, P, most, all = false) {
  return P.map((p, i) => { if (!all && (i === J.anL || i === J.anR)) return p; const d = sub(p, before[i]), l = len(d); return l > most ? add(before[i], d, most / l) : p; });
}

// ---- off the feet -------------------------------------------------------------------------------------------------

/** The ragdoll of a body with the joints P that goes on as it moved since `before` (one tick ago). */
export function letGo(P, before) {
  const body = startFall(P, { vx: 0, vy: 0, vz: 0, nx: 0, nz: 0, why: 'wall' });
  body.was = P.map((p, i) => mix(p, before[i], .5));
  return body;
}
/** The ragdoll of a body thrown at `v` that turns at `w` (rad/s, about the middle of its weight). */
export function thrown(P, v, w, about = .4) {
  const body = startFall(P, { vx: 0, vy: 0, vz: 0, nx: 0, nz: 0, why: 'wall' }), m = mix(mid(P, J.hipL, J.hipR), mid(P, J.shL, J.shR), about), dt = DT / 2;
  body.was = P.map((p) => sub(p, add(v, cross(w, sub(p, m))).map((c) => c * dt)));
  return body;
}

/** A tick of life in a body that falls. `reach` 0..1: how much the arms look for the ground. */
export function brace(body, height, reach) {
  const { p, was } = body, shift = (i, to, most) => { const d = sub(to, p[i]), l = len(d), k = l > most ? most / l : 1; for (let a = 0; a < 3; a++) { p[i][a] += d[a] * k; was[i][a] += d[a] * k; } };
  const H = mid(p, J.hipL, J.hipR), C = mid(p, J.shL, J.shR), S = unit(sub(C, H)), L = unit(sub(p[J.hipL], p[J.hipR])), F = unit(cross(L, S));
  const over = C[1] - height(C[0], C[2]), going = flat([p[J.hipL][0] - was[J.hipL][0], 0, p[J.hipL][2] - was[J.hipL][2]]) ?? [0, 0, 0], lean = flat(S) ?? going;
  if (reach > 0 && over > .16) {
    // Both hands to where the chest will come down, a little apart.
    const way = unit([going[0] * .3 + lean[0] * .55, -.75, going[2] * .3 + lean[2] * .55]);
    for (const [sh, el, ha, side] of [[J.shL, J.elL, J.haL, 1], [J.shR, J.elR, J.haR, -1]]) {
      const to = add(add(p[sh], way, .5), L, side * .1); to[1] = Math.max(to[1], height(to[0], to[2]) + .06);
      const [e, h] = bend(p[sh], to, BODY.upperArm, BODY.foreArm, add(add([0, .3, 0], L, side * .8), F, -.4));
      shift(el, e, .05 * reach); shift(ha, h, .065 * reach);
    }
  }
  // Arms that hold: the chest comes down more softly over a hand on the ground.
  const held = [J.haL, J.haR].some((i) => p[i][1] - height(p[i][0], p[i][2]) < .1);
  if (held && over < .55 && over > .12) for (const i of [J.shL, J.shR, J.neck, J.crown]) { const down = was[i][1] - p[i][1]; if (down > 0) was[i][1] -= down * .16; }
  // The chin stays off the street, and no knee bends the wrong way.
  if (reach > 0 && over < .9) shift(J.crown, add(p[J.neck], unit(add(S, [0, 1, 0], .75)), BODY.head), .012);
  for (const [h, k, a] of [[J.hipL, J.knL, J.anL], [J.hipR, J.knR, J.anR]]) { const off = dot(sub(p[k], mix(p[h], p[a], .5)), F); if (off < .02) shift(k, add(p[k], F, .02 - off), .014); }
}
/** Takes speed out of a body that has come to rest, until it lies still. */
export function settle(body, k = .12) { for (let i = 0; i < JOINTS; i++) body.was[i] = mix(body.was[i], body.p[i], k); }

// ---- up again -----------------------------------------------------------------------------------------------------

const poseOf = (P) => {
  const H = mid(P, J.hipL, J.hipR), S = unit(sub(mid(P, J.shL, J.shR), H)), l0 = unit(add(unit(sub(P[J.hipL], P[J.hipR])), unit(sub(P[J.shL], P[J.shR])))), L = unit(add(l0, S, -dot(l0, S))), F = cross(L, S);
  const pole = (a, m, b, or) => { const line = unit(sub(P[b], P[a])), v = sub(P[m], P[a]), o = add(v, line, -dot(v, line)); return len(o) > .03 ? unit(o) : or; };
  return { H, S, L, hands: [P[J.haL], P[J.haR]], feet: [P[J.anL], P[J.anR]], knees: [pole(J.hipL, J.knL, J.anL, F), pole(J.hipR, J.knR, J.anR, F)],
    elbows: [pole(J.shL, J.elL, J.haL, add(F, L, -.5).map((c) => -c)), pole(J.shR, J.elR, J.haR, add(F, L, .5).map((c) => -c))], crown: unit(sub(P[J.crown], P[J.neck])) };
};
/** Two ways as one, `k` of the way round (never through nothing). */
function swingTo(a, b, k) {
  const c = clamp(dot(a, b), -1, 1), angle = Math.acos(c);
  if (angle < .02) return unit(mix(a, b, k));
  let side = add(b, a, -c);
  side = len(side) < .05 ? unit(cross(a, Math.abs(a[1]) < .8 ? [0, 1, 0] : [1, 0, 0])) : unit(side);
  return add(a.map((v) => v * Math.cos(angle * k)), side, Math.sin(angle * k));
}
/** Turns the pair (spine, left) as one body. */
function turnBody(a, b, k) {
  const S = swingTo(a.S, b.S, k), l = swingTo(a.L, b.L, k), L = add(l, S, -dot(l, S));
  return { S, L: len(L) > .05 ? unit(L) : unit(cross(S, [0, 0, 1])) };
}

/**
 * Getting up from the joints P: over on the hands and knees (who lies on the front or the side) or up to sitting (on the
 * back), then one knee with a hand on the other, and up on that leg. The shoe that is set down stays there. Returns
 * { heading (the way they face when they stand), x, z, at(u) -> joints, u 0..1 }.
 */
export function gettingUp(P, height) {
  const lie = poseOf(P), F = cross(lie.L, lie.S), y = (x, z, up = 0) => height(x, z) + up, on = (p, up) => [p[0], y(p[0], p[2], up), p[2]];
  const prone = F[1] < .3, d = (Math.abs(lie.S[1]) > .9 ? flat(F) : flat(lie.S)?.map((c) => (prone ? c : -c))) ?? [0, 0, -1];
  const heading = Math.atan2(d[0], -d[2]), L = leftOf(heading), at = (from, ahead, side, up) => on(add(add(from, d, ahead), L, side), up);
  const down = (k) => add([0, -1, 0], L, k), knee = [add(d, L, .15), add(d, L, -.15)], back = [add(d.map((c) => -c), L, .5), add(d.map((c) => -c), L, -.5)];
  const spine = (lean) => [d[0] * Math.sin(lean), Math.cos(lean), d[2] * Math.sin(lean)], G = on(lie.H, 0), keys = [[0, lie]];
  let base;
  if (prone) {
    // Hands and knees.
    base = G;
    const hands = [at(base, .56, .2, .05), at(base, .56, -.2, .05)];
    keys.push([.36, { H: at(base, 0, 0, .47), S: spine(1.5), L, hands, feet: [at(base, -.38, .1, .08), at(base, -.38, -.1, .08)], knees: [add(down(.1), d, .3), add(down(-.1), d, .3)], elbows: back, crown: spine(1.15) }]);
  } else {
    // Sitting, the knees drawn up, the hands on the ground behind.
    base = add(G, d, .12);
    keys.push([.34, { H: at(G, 0, 0, .14), S: spine(.12), L, hands: [at(G, -.12, .32, .05), at(G, -.12, -.32, .05)], feet: [at(G, .52, .1, BODY.ankle), at(G, .46, -.12, BODY.ankle)], knees: [[0, 1, 0], [0, 1, 0]], elbows: back, crown: spine(.3) }]);
  }
  // On one knee; from here the left shoe stands.
  const plant = at(base, .4, .1, BODY.ankle), over = add(plant, L, -.1), behind = at(base, -.36, -.12, .09);
  keys.push([.62, { H: at(base, .04, 0, .5), S: spine(.5), L, hands: [add(add(plant, d, -.02), [0, 1, 0], .4), at(base, .5, -.24, prone ? .06 : .3)], feet: [plant, behind], knees: [d, add(down(-.1), d, .5)], elbows: back, crown: spine(.2) }]);
  // Up over that leg, a hand pushing off the knee, the other shoe coming along.
  keys.push([.82, { H: at(over, -.12, 0, .68), S: spine(.62), L, hands: [add(add(plant, d, .02), [0, 1, 0], .47), at(over, .12, -.3, .55)], feet: [plant, at(over, -.2, -.1, BODY.ankle + .09)], knees: knee, elbows: back, crown: spine(.3) }]);
  const top = at(over, 0, 0, STAND), sh = (side) => add(add(top, [0, 1, 0], BODY.torso), L, side * BODY.shoulder);
  keys.push([1, { H: top, S: [0, 1, 0], L, hands: [1, -1].map((s) => add(add(add(sh(s), L, s * .05), [0, 1, 0], -.53), d, .06)), feet: [plant, at(over, 0, -.1, BODY.ankle)], knees: knee, elbows: back, crown: [0, 1, 0] }]);
  const drawn = (a, b, k) => {
    const both = (key, i) => mix(a[key][i], b[key][i], k), ways = (key, i) => swingTo(unit(a[key][i]), unit(b[key][i]), k);
    return figure({ H: mix(a.H, b.H, k), ...turnBody(a, b, k), hands: [both('hands', 0), both('hands', 1)], feet: [both('feet', 0), both('feet', 1)], knees: [ways('knees', 0), ways('knees', 1)], elbows: [ways('elbows', 0), ways('elbows', 1)], crown: swingTo(unit(a.crown), unit(b.crown), k) });
  };
  // (each joint stays its body's thickness over the ground, as on the ground before it: a hip or a knee 5 cm up went
  // 8 cm into the street while getting up)
  const rest = drawn(lie, lie, 0).map((p, i) => sub(P[i], p));
  return { heading, x: top[0], z: top[2], prone, at(u) {
    let i = 0; while (i < keys.length - 2 && u > keys[i + 1][0]) i++;
    const [from, a] = keys[i], [to, b] = keys[i + 1], q = drawn(a, b, smooth((u - from) / (to - from))), left = 1 - smooth(u * 4);
    return q.map((p, j) => { const v = left > 0 ? add(p, rest[j], left) : p; const thick = THICK[j] ?? .05; v[1] = Math.max(v[1], height(v[0], v[2]) + (u < .02 ? Math.min(thick, P[j][1] - height(v[0], v[2])) : thick)); return v; });
  } };
}
