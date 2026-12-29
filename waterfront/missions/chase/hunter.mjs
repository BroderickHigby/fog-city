// One car that hunts the player: how it drives, how it takes a hit. It runs along the player's own way (track.mjs) at metre `s`, `d` to
// the right of it, as fast as it needs to and its tires allow; over a crest it flies like any car. Struck by the player it is a loose
// body for a moment: it slides, spins and may roll over. Pure: numbers in, numbers out.
const G = 9.81, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** most: its top speed (112 mph); up, down: how it speeds up and brakes, m/s²; catchUp: so much faster than the player when it is far
 *  behind; upBeside: how it speeds up on its way beside the player, whose own car does 12; grip: m/s² in a bend; slide: what the street takes from a loose one;
 *  side: how fast it moves across its own nose besides what it steers for (m/s); away: how fast it moves out, away from the player (m/s);
 *  react: how late it sees the player turn (s). */
export const HUNT = Object.freeze({ most: 50, up: 8.5, upBeside: 14, down: 12, catchUp: 11, grip: 11, slide: 6.5, across: 14, turn: 4.5, side: 2.5, away: 1.2, react: 0.35 });

export const makeHunter = (o = {}) => ({ mode: 'drive', s: 0, d: 0, v: 0, vd: 0, x: 0, z: 0, y: 0, heading: 0, pitch: 0, roll: 0, steer: 0, vy: 0, air: false, airS: 0, hits: 0, t: 0, vx: 0, vz: 0, spin: 0, rollRate: 0, ...o });

const here = { x: 0, z: 0, heading: 0 };
/** On the ground, or in the air over a crest: y and vy; the way the car leans with the street. Returns the seconds in the air on landing. */
function rest(h, ground, dt, along) {
  const s = Math.sin(h.heading), c = Math.cos(h.heading), g = ground(h.x, h.z);
  const front = ground(h.x + s * 1.4, h.z - c * 1.4), back = ground(h.x - s * 1.4, h.z + c * 1.4);
  const right = ground(h.x + c * 0.85, h.z + s * 0.85), left = ground(h.x - c * 0.85, h.z - s * 0.85);
  const slope = (front - back) / 2.8, climb = slope * along;
  let landed = 0;
  if (h.air) {
    h.vy -= G * dt; h.y += h.vy * dt; h.airS += dt;
    // (in the air the nose comes down slowly, on its own)
    h.pitch = Math.max(h.pitch - 0.35 * dt, -0.3);
    if (h.y <= g) { h.air = false; landed = h.airS; h.airS = 0; h.y = g; }
  } else if (g < h.y + h.vy * dt - 0.5 * G * dt * dt - 0.05 && along > 7) { h.air = true; h.airS = 0; h.y += h.vy * dt; }
  else { h.y = g; h.vy = climb; }
  if (!h.air) {
    const k = Math.min(1, dt * 14);
    h.pitch += (Math.atan(slope) - h.pitch) * k;
    if (!h.rollRate) h.roll += (-Math.atan((right - left) / 1.7) - h.roll) * k;
  }
  return landed;
}

/**
 * A tick at the wheel. want: { speed (the player's), gap (m behind the player), d, vd (the most across, m/s), catchUp, most, up, real }.
 * `real`: it drives as a car beside a player does (no sliding sideways, tires' yaw, sees a turn late, is not pushed away): the hunters.
 * hands: { ground }. Returns the seconds it was in the air when it lands in this tick, else 0.
 */
export function drive(h, want, track, hands, dt) {
  h.t += dt;
  const gap = track.car() - h.s;
  let wish = want.speed + clamp((gap - want.gap) * 1.1, -10, want.catchUp ?? HUNT.catchUp);
  // (it brakes for a bend before it is in it)
  for (const look of [4, h.v * 0.35 + 4, h.v * 0.8 + 6]) {
    const k = Math.abs(track.bend(h.s + look));
    if (k > 0.004) wish = Math.min(wish, Math.sqrt(HUNT.grip / k) + look * 0.12);
  }
  wish = clamp(wish, 0, Math.min(HUNT.most, want.most ?? HUNT.most));
  if (!h.air) h.v += clamp(wish - h.v, -HUNT.down * dt, (want.up ?? HUNT.up) * dt);
  const across = want.vd ?? 2.6;
  // (out, away from the player's line, only slowly while it is level with the player: one that the player comes at is met, not dodged)
  let vd = clamp((want.d - h.d) * 3.2, -across, across);
  if (want.real && h.d && Math.sign(vd) === Math.sign(h.d) && Math.abs(gap) < 6) vd = clamp(vd, -HUNT.away, HUNT.away);
  vd *= Math.min(1, h.v / 6);
  h.vd += clamp(vd - h.vd, -HUNT.across * dt, HUNT.across * dt);
  h.s += h.v * dt; h.d += h.vd * dt;
  track.at(h.s, here);
  const c = Math.cos(here.heading), s = Math.sin(here.heading);
  // (the way beside a car that turns on the spot swings round it: whoever is there goes to its new place, it does not jump)
  const dx = here.x + c * h.d - h.x, dz = here.z + s * h.d - h.z, far = Math.hypot(dx, dz), most = (h.v * 1.3 + 3) * dt, k = far > most ? most / far : 1;
  // A car does not slide sideways: what its place beside the player asks across its own nose it gets at most `HUNT.side` m/s. (The way ahead
  // of the player turns with the player: one that followed it at once turned away the moment the player steered into it, and was never hit.)
  const fs = Math.sin(h.heading), fc = Math.cos(h.heading);
  let along = (dx * fs - dz * fc) * k, aside = (dx * fc + dz * fs) * k;
  const side = (Math.abs(h.vd) + HUNT.side) * dt;
  if (want.real) aside = clamp(aside, -side, side);
  h.x += fs * along + fc * aside; h.z += -fc * along + fs * aside;
  // (where it really is, beside the way: the player who swerves at it closes the gap)
  const off = (h.x - here.x) * c + (h.z - here.z) * s;
  if (want.real && Math.abs(off - h.d) > 0.05) h.d = clamp(off, -14, 14);
  // (level with the player or ahead of it, where the way is the player's own nose, it sees a turn of the player's `HUNT.react` s late,
  // as a driver does: it does not turn the moment the player turns. Behind, on the streets the player drove, it knows the way)
  let aim = here.heading + Math.atan2(h.vd, Math.max(6, h.v)) * 0.8;
  const late = (h.late ??= []);
  late.push(aim);
  if (late.length > Math.round(HUNT.react / dt)) late.shift();
  if (want.real && gap < 8) aim = late[0];
  const turn = angle(aim - h.heading);
  // (and it turns no faster than its tires hold at its speed: one level with a player who swerves at it cannot swerve as fast)
  const yaw = want.real ? Math.min(HUNT.turn, HUNT.grip / Math.max(4, h.v)) : HUNT.turn;
  h.heading = angle(h.heading + clamp(turn, -yaw * dt, yaw * dt));
  h.steer = clamp(turn * 2, -0.5, 0.5);
  h.vx = s * h.v + c * h.vd; h.vz = -c * h.v + s * h.vd;
  return rest(h, hands.ground, dt, h.v);
}

/** Struck: it goes off with { vx, vz } (m/s), turning at `spin` rad/s, and rolls over with `over` rad/s (0: stays on its wheels). */
export function loose(h, { vx, vz, spin = 0, over = 0, hop = 0 }) {
  Object.assign(h, { mode: 'loose', t: 0, vx, vz, spin, rollRate: over, rolled: 0, v: 0, vd: 0 });
  if (hop > 0) { h.air = true; h.airS = 0; h.vy = hop; }
}
/** A tick as a loose body. hands: { ground, blocked, clear(x, z): nobody stands there }. True once it has come to rest. */
export function slide(h, hands, dt) {
  h.t += dt;
  const speed = Math.hypot(h.vx, h.vz);
  if (speed > 0.05 && !h.air) { const k = Math.max(0, speed - HUNT.slide * dt) / speed; h.vx *= k; h.vz *= k; }
  let x = h.x + h.vx * dt, z = h.z + h.vz * dt;
  if (speed > 0.3 && !hands.clear(x, z)) { h.vx = h.vz = 0; x = h.x; z = h.z; } // (never into a person: it stops short)
  else if (speed > 0.3 && hands.blocked(x, z, 1.05)) {
    // (a wall: along it, with a small bounce)
    if (!hands.blocked(x, h.z, 1.05)) { h.vz *= -0.25; z = h.z; } else if (!hands.blocked(h.x, z, 1.05)) { h.vx *= -0.25; x = h.x; } else { h.vx *= -0.25; h.vz *= -0.25; x = h.x; z = h.z; }
    h.wall = Math.max(h.wall ?? 0, speed);
  }
  h.x = x; h.z = z;
  h.heading = angle(h.heading + h.spin * dt);
  h.spin -= h.spin * Math.min(1, (h.air ? 0.2 : 1.7) * dt);
  if (h.rollRate) {
    // (once round and back on its wheels: it stops at a full turn)
    const step = h.rollRate * dt; h.roll += step; h.rolled += Math.abs(step);
    if (h.rolled >= Math.PI * 2) { h.rollRate = 0; h.roll = 0; }
  }
  const s = Math.sin(h.heading), c = Math.cos(h.heading);
  h.v = 0; h.steer = clamp(h.spin * 0.2, -0.5, 0.5);
  rest(h, hands.ground, dt, h.air ? 0 : h.vx * s - h.vz * c);
  return !h.air && !h.rollRate && Math.hypot(h.vx, h.vz) < 0.5 && Math.abs(h.spin) < 0.35;
}
/** Back at the wheel after it has been loose: on the player's way again from where it stands. */
export function resume(h, track) {
  const car = track.car(), at = track.nearest(h.x, h.z, car - 260, car);
  if (!at) return false;
  Object.assign(h, { mode: 'drive', late: [], s: at.s, d: clamp(at.d, -9, 9), v: Math.max(0, h.vx * Math.sin(h.heading) - h.vz * Math.cos(h.heading)), vd: 0, spin: 0, rollRate: 0, t: 0 });
  return true;
}
/** So high a car of half width `w` and height `tall` has to be lifted, rolled by `roll` about the middle of its lowest line, to stay over the
 *  street (m). */
export function lift(roll, w = 0.95, tall = 1.65) {
  const sn = Math.sin(roll), cs = Math.cos(roll);
  return Math.max(0, -Math.min(w * sn, -w * sn, w * sn + tall * cs, -w * sn + tall * cs));
}
/** What the game draws and what a car that meets it feels (a car's state of src/sim). */
export function writeState(h, state) {
  const s = Math.sin(h.heading), c = Math.cos(h.heading);
  // (one that rolls over turns about its wheels' line on the street: lifted so that its roof and doors stay above the road)
  h.lift = lift(h.roll);
  state.x = h.x; state.z = h.z; state.y = h.y + h.lift; state.heading = h.heading; state.pitch = h.pitch; state.roll = h.roll; state.steer = h.steer;
  state.speed = s * h.vx - c * h.vz; state.lateral = c * h.vx + s * h.vz; state.yawRate = h.mode === 'loose' ? h.spin : 0; state.grounded = !h.air;
  return state;
}
