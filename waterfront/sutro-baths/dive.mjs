// The divers of the tower: from the board through the air into the water, back to the ladder and up again.
// A pure function of the clock, like the lanes. Lengths in metres in the baths' frame, times in seconds.
import { crouch, turnOver, between, moved } from './joints.mjs';
import { clamp, mix, smooth, solvePose } from '../park-life/rig.mjs';
import { hang, stand, walk } from '../park-life/moves.mjs';
import { TOWER } from './fittings.mjs';
import { crawl } from './stroke.mjs';

/** One dive each `EVERY` seconds. Each of the `TEAM` goes in turn, from the lower and the upper board by turns. */
export const TEAM = 5, EVERY = 11;
const CYCLE = TEAM * EVERY, SURFACE = -.34, G = 9.81, SOUTH = Math.PI;
/** By turns from the lower (even) and the upper board (odd). */
export const KINDS = ['swan', 'tuck', 'flop', 'jack', 'cannonball', 'swan', 'jack', 'tuck'];
const kindOf = n => KINDS[((n % KINDS.length) + KINDS.length) % KINDS.length];
const levelOf = n => Math.abs(n % 2);

const { x: TX, z: TZ, floors, board, ladder } = TOWER;
const TIP = TZ + board.tip - .16, FOOT = TZ + 1.5;
/** Where a diver waits, two to a floor. */
const SPOTS = [[TX - .92, TZ + 1.4], [TX + .55, TZ - .3]];
const spotOf = n => SPOTS[Math.abs(Math.floor(n / 2) % 2)];
const floorOf = n => floors[levelOf(n)];

const OVERHEAD = d => d.torso + d.upperArm + d.forearm - .1;
// How each kind leaves the board, how it turns (radians about the hips when it meets the water) and how high the hips are then.
const FLIGHT = {
  swan: { up: 2.7, turn: 2.96, reach: OVERHEAD },
  jack: { up: 3.0, turn: 2.98, reach: OVERHEAD },
  tuck: { up: 3.1, turn: 2.98 + 2 * Math.PI, reach: OVERHEAD },
  flop: { up: 2.2, turn: 1.62, reach: () => .12 },
  cannonball: { up: 2.8, turn: -.22, reach: () => .30 },
};

/** Dive number `n` by a body `d`: when and where it meets the water. */
export function flight(n, d) {
  const kind = kindOf(n), { up, turn, reach } = FLIGHT[kind], level = levelOf(n);
  const from = floors[level] + board.top + d.hipY, to = SURFACE + reach(d);
  const air = (up + Math.sqrt(up * up + 2 * G * (from - to))) / G;
  const ahead = level ? 1.35 : 1.75;
  return { n, kind, up, turn, from, to, air, ahead, start: n * EVERY, z: TIP + ahead * air, speed: G * air - up };
}

// The body in the air, `s` from 0 (board) to 1 (water): solved upright, then turned over about the hips.
function airborne(kind, s, turn, d, t) {
  const arm = d.upperArm + d.forearm, up = d.hipY + d.torso;
  const overhead = side => [side * .07, up + arm * .97, -.05], low = (side, k) => [side * k, 0, 0];
  let fold = 0, tuck = 0, hands, spin;
  const ease = (a, b) => smooth((s - a) / (b - a));
  if (kind === 'swan') {
    const open = ease(.05, .35) * (1 - ease(.62, .9));
    spin = turn * (.42 * ease(-.1, .5) + .58 * ease(.38, 1.02));
    hands = side => [mix(side * .07, side * (d.shoulderHalf + arm * .93), open), mix(up + arm * .97, up - .02, open), mix(-.05, .16, open)];
  } else if (kind === 'jack') {
    fold = 1.75 * ease(.1, .45) * (1 - ease(.52, .86));
    spin = turn * (.80 * ease(-.05, .5) + .20 * ease(.5, 1));
    hands = overhead;
  } else if (kind === 'tuck') {
    tuck = ease(.06, .24) * (1 - ease(.62, .84));
    spin = turn * (.10 * ease(-.1, .2) + .76 * clamp((s - .12) / .62, 0, 1) + .14 * ease(.6, 1));
    hands = side => overhead(side);
  } else if (kind === 'flop') {
    spin = turn * (.35 * s + .65 * ease(0, .85));
    // It goes wrong halfway: the arms wave and the legs kick.
    const wave = 7.5 * s;
    hands = side => [side * (d.shoulderHalf + arm * .74), up + arm * (.38 + .42 * Math.sin(wave * 1.9 + side)), -.12 + .3 * Math.cos(wave * 1.9 + side)];
  } else {
    tuck = .92 * ease(.12, .42);
    spin = turn * s;
    hands = overhead;
  }
  const bend = fold + tuck * .95;
  const pose = { hipY: d.hipY, pBend: bend, cBend: .25 * bend, hNod: kind === 'swan' ? -.45 * (1 - ease(.55, .9)) : tuck * .5, ground: true, pointL: 1, pointR: 1 };
  const kick = kind === 'flop' ? .22 * Math.sin(11 * s) : 0;
  const leg = d.hipY - d.ankleY;
  for (const [side, S] of [[-1, 'L'], [1, 'R']]) {
    pose['foot' + S] = [side * mix(d.hipHalf * .55, d.hipHalf * .9, tuck), mix(d.ankleY, d.hipY - .30 * leg, tuck), mix(side * kick, -.36 * leg, tuck)];
    pose['knee' + S] = [side * .1, .3 * tuck, -1];
    // Overhead goes with the folded trunk; a tucked body holds its shins.
    let h = hands(side);
    if (bend) {
      const q = [h[0], h[1] - d.hipY, h[2]], c = Math.cos(1.2 * bend), n = Math.sin(1.2 * bend);
      h = [q[0], d.hipY + q[1] * c + q[2] * n, q[2] * c - q[1] * n];
    }
    const shin = [side * .13, d.hipY - .05 * leg, -.52 * leg];
    pose['hand' + S] = h.map((v, k) => mix(v, shin[k], Math.min(1, 1.15 * tuck)));
    pose['elbow' + S] = [side, .15, .25];
  }
  return turnOver(solvePose(d, pose), spin);
}

const standing = (d, t, look = 0) => solvePose(d, stand(d, { hTurn: look + .28 * Math.sin(.6 * t), hNod: .16, cBend: .03 + .03 * Math.sin(1.1 * t), cTurn: .07 * Math.sin(.47 * t),
  handL: hang(d, -1), handR: hang(d, 1) }));

// The swim home: past the west side of the tower to its ladder at the back.
const HOME = [[-32.3, -42.4], [-32.75, -45.2], [-32.72, -48.4], [-32.1, -50.05], [ladder.x, ladder.at(-1.5) - .62]];
function road(from) {
  const p = [[from[0], from[1]], [from[0] - .55, from[1] + .75], [from[0] - 1.7, from[1] + .55], ...HOME], out = [];
  const at = i => p[clamp(i, 0, p.length - 1)];
  for (let i = 0; i < p.length - 1; i++) for (let k = 0; k < 12; k++) {
    const t = k / 12, [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    out.push([0, 1].map(q => .5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - e[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + e[q]) * t ** 3)));
  }
  out.push(p.at(-1));
  const long = [0];
  for (let i = 1; i < out.length; i++) long.push(long[i - 1] + Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]));
  return { out, long, length: long.at(-1) };
}
function along({ out, long, length }, s) {
  s = clamp(s, 0, length);
  let i = 1;
  while (i < long.length - 1 && long[i] < s) i++;
  const k = (s - long[i - 1]) / (long[i] - long[i - 1] || 1);
  return [0, 1].map(q => mix(out[i - 1][q], out[i][q], k));
}
const bearing = (a, b) => Math.atan2(b[0] - a[0], a[1] - b[1]);
const swing = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

const SWIM = 1.15, CLIMB = .56, WALK = .85, UNDER = 2.1, LOW = -1.42;

function upTheLadder(y, d) {
  const pose = { hipY: d.hipY * .95, pz: .10, cBend: .10, hNod: -.25, ground: true };
  for (const [side, S, off] of [[-1, 'L', 0], [1, 'R', .5]]) {
    const rung = (o, top, z) => {
      const c = (y + .3) / .6 + o, q = c - Math.floor(c), swinging = smooth((q - .5) / .5);
      return [side * .15, top + (q < .5 ? -.6 * q : -.3 + .3 * swinging), z + (q < .5 ? 0 : .10 * Math.sin(Math.PI * swinging))];
    };
    const f = rung(off, .3, -.17), h = rung(off + .5, 1.2, -.33);
    pose['foot' + S] = [f[0], f[1] + d.ankleY, f[2]];
    pose['hand' + S] = [side * .2, h[1], h[2]];
    pose['elbow' + S] = [side * .5, -.6, .4];
    pose['knee' + S] = [side * .45, .2, -1];
  }
  return solvePose(d, pose);
}

const roads = new Map();

/**
 * Diver `k` (0 to TEAM - 1) with body `d` at `seconds`: { position, heading, joints, stage, n }.
 * `joints` are solved (rig.mjs), because a body that turns over has no feet on the ground.
 */
export function diver(k, seconds, d) {
  const n = k + TEAM * Math.floor((seconds / EVERY - k) / TEAM), t = seconds - n * EVERY;
  const f = flight(n, d), x = TX + board.x, next = n + TEAM;
  if (t < f.air) {
    const hip = f.from + f.up * t - .5 * G * t * t;
    return { n, stage: 'air', heading: SOUTH, position: [x, hip - d.hipY, TIP + f.ahead * t], joints: between(springing(d), airborne(f.kind, t / f.air, f.turn, d, t), smooth(t / .14)) };
  }
  const under = t - f.air, up = f.z + 1.5;
  const stroke = seconds * 3.1 + k, prone = moved(solvePose(d, crawl(stroke)), SURFACE);
  if (under < UNDER) {
    // Water takes the speed away; then the body levels out and comes up.
    const deepest = f.kind === 'flop' ? -.62 : -1.35, drop = f.to - deepest, sink = f.to - drop * (1 - Math.exp(-under * f.speed / drop));
    const rise = smooth((under - .5) / (UNDER - .7));
    const hip = mix(sink, SURFACE - .17, rise);
    const level = f.kind === 'cannonball' ? 1.36 : f.turn > 4 ? 1.36 + 2 * Math.PI : 1.36;
    const spin = mix(f.turn, level, smooth((under - .1) / 1.1));
    const straight = solvePose(d, { hipY: d.hipY, ground: true, pointL: 1, pointR: 1, handL: [-.09, d.hipY + d.torso + .55, -.05], handR: [.09, d.hipY + d.torso + .55, -.05] });
    const shape = between(moved(airborne(f.kind, 1, f.turn, d, t), hip - d.hipY), moved(turnOver(straight, spin), hip - d.hipY), smooth(under / .5));
    return { n, stage: 'under', heading: SOUTH, position: [x, 0, mix(f.z, up, 1 - Math.exp(-2.2 * under))], joints: between(shape, moved(prone, hip - SURFACE + .17), smooth((under - 1.1) / .9)) };
  }
  const key = `${f.kind}${levelOf(n)}${d.H}`;
  if (!roads.has(key)) roads.set(key, road([x, mix(f.z, up, 1 - Math.exp(-2.2 * UNDER))]));
  const path = roads.get(key), swim = t - f.air - UNDER, wet = path.length / SWIM;
  const bottom = [ladder.x, ladder.at(LOW) - .34];
  const treadY = LOW, floor = floorOf(next), spot = spotOf(next);
  if (swim < wet) {
    const s = SWIM * swim, at = along(path, s), ahead = along(path, s + .35), behind = along(path, s - .35);
    const near = smooth((s - path.length + 1.5) / 1.4), course = bearing(behind, ahead);
    const heading = swing(swing(SOUTH, course, smooth(swim / .8)), SOUTH, smooth((s - path.length + 1.0) / 1.0));
    return { n, stage: 'swim', heading, position: [at[0], 0, at[1]], joints: between(prone, moved(upTheLadder(LOW, d), LOW), near) };
  }
  let u = swim - wet;
  const start = path.out.at(-1), REACH = .7;
  if (u < REACH) {
    const k = smooth(u / REACH);
    return { n, stage: 'ladder', heading: SOUTH, position: [mix(start[0], bottom[0], k), treadY, mix(start[1], bottom[1], k)], joints: upTheLadder(LOW, d) };
  }
  u -= REACH;
  const climb = (floor - LOW) / CLIMB;
  if (u < climb) {
    const y = LOW + CLIMB * u;
    return { n, stage: 'ladder', heading: SOUTH, position: [ladder.x, y, ladder.at(y) - .34], joints: upTheLadder(y, d) };
  }
  u -= climb;
  // Sideways off the ladder through the gap in the rail, then to the waiting place.
  const top = [ladder.x, ladder.at(floor) - .34], gap = [ladder.x + .77, TZ - 1.02], STEP = 1.5;
  if (u < STEP) {
    const k = smooth(u / STEP), out = [mix(top[0], gap[0], smooth(u / STEP * 1.35)), mix(top[1], gap[1], smooth((u / STEP - .3) / .7))];
    const e = smooth((1 - k) / .4), pace = walk(d, .9 * k + .25, { stride: .5 * e, lift: .085 * e });
    return { n, stage: 'step', heading: SOUTH, position: [out[0], floor, out[1]], joints: between(upTheLadder(floor, d), solvePose(d, pace), smooth(k * 1.6)) };
  }
  u -= STEP;
  const wait = CYCLE - t;
  // Up to the board when it is their turn: the foot of the board, its tip, a breath, and away.
  const base = [x, FOOT], tip = [x, TIP], POISE = 1.7;
  const a = Math.hypot(spot[0] - base[0], spot[1] - base[1]) / WALK, b = (TIP - FOOT) / WALK;
  const onBoard = z => floor + board.top * smooth((z - (TZ + board.from) + .25) / .3);
  const step = (from, to, share, time) => {
    const at = [mix(from[0], to[0], share), mix(from[1], to[1], share)], long = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const e = smooth(Math.min(share, 1 - share) * time / .3), pace = solvePose(d, walk(d, share * long / 1.1, { stride: .55 * e, lift: .085 * e }));
    return { at, pace, course: bearing(from, to) };
  };
  if (wait > POISE + a + b) {
    const long = Math.hypot(gap[0] - spot[0], gap[1] - spot[1]) / WALK, share = clamp(u / long, 0, 1);
    const { at, pace, course } = step(gap, spot, share, long);
    const settle = smooth((u - long + .1) / .6);
    const leaving = smooth((POISE + a + b + .6 - wait) / .6);
    const heading = swing(swing(swing(SOUTH, course, smooth(u / .4)), SOUTH, settle), bearing(spot, base), leaving);
    return { n, stage: share < 1 ? 'walk' : 'wait', heading, position: [at[0], floor, at[1]], joints: between(pace, standing(d, seconds + 3 * k, .35 - .7 * (k % 2)), settle * (1 - .6 * leaving)) };
  }
  if (wait > POISE + b) {
    const { at, pace, course } = step(spot, base, 1 - (wait - POISE - b) / a, a);
    return { n, stage: 'walk', heading: swing(course, SOUTH, smooth(1 - (wait - POISE - b) / .4)), position: [at[0], onBoard(at[1]), at[1]], joints: pace };
  }
  if (wait > POISE) {
    const { at, pace } = step(base, tip, 1 - (wait - POISE) / b, b);
    return { n, stage: 'board', heading: SOUTH, position: [at[0], onBoard(at[1]), at[1]], joints: pace };
  }
  const still = standing(d, seconds), ready = POISE - wait;
  const lift = smooth(ready / .8), bend = smooth((ready - .85) / .45), spring = smooth((ready - 1.42) / .28);
  const joints = between(between(between(still, crouch(d, 0, 1), lift), crouch(d, 1, -.4), bend), springing(d), spring);
  return { n, stage: 'poise', heading: SOUTH, position: [x, floor + board.top, TIP], joints };
}

const springing = d => crouch(d, -.06, 1);

/** The last splash before `seconds`: { n, age, x, z, size, kind }. `dims(k)` gives the body of diver k. */
export function splash(seconds, dims) {
  let n = Math.floor(seconds / EVERY), f;
  for (;; n--) {
    f = flight(n, dims(((n % TEAM) + TEAM) % TEAM));
    if (seconds >= f.start + f.air) break;
  }
  const size = { flop: 3.2, cannonball: 2.2 }[f.kind] ?? 1.1;
  return { n, kind: f.kind, age: seconds - f.start - f.air, x: TX + board.x, z: f.z + .15, size: size * (levelOf(n) ? 1.1 : .95) };
}
