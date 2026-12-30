// The robots come in waves: each has more of them, and faster and tougher ones, and the next begins a few seconds after the
// last robot of this one is beaten. People near the player are the first of a wave (the change, uprising.mjs); scrap that puts
// itself together makes up the number. Pure and seeded: no three.js, DOM, clock or Math.random.
import { TUNE, coming, raid, warn } from './uprising.mjs';

export const WAVE = Object.freeze({
  first: 7, more: 4,            // robots in wave 1, and how many more in each one after it
  at: 6, atMore: 2, most: 26,   // how many at once, and the most there ever are
  pace: .12, tougher: .16, toughFrom: 3, toughest: 4, // added to their pace; to their strength from wave 3 on
  every: .7, quicker: .92,      // s between two that arrive, and how much shorter that gets each wave
  rest: 5.2,                    // s from the last robot beaten to the next wave
  near: 26, far: 58,           // m from the player where scrap comes together: never nearer than 85 ft, so that he sees them run
  front: .7,                    // this share of them comes together where he looks: seen from the first moment
  ahead: Object.freeze({ speed: 6, near: 42, far: 75, wide: .3 }), // in a car that moves: on the way it goes
  warn: 3.4,                    // s that they stand and stare before each attack, once the people near him have changed
  reach: 45,                    // m from the player: from here the first ones are taken
  change: 5, apart: .36,        // a wave opens with so many people at most who change in front of him, s apart
  nobody: .7, longest: 6.5,     // s after which it goes on when nobody (more) is near; and at the latest
  scrap: .5,                    // s into the stare: then scrap begins to make up the number
  firstId: 9200000,
});
/** Wave n (from 1): all robots in it, how many at once, their pace and strength. */
export function waveOf(n) {
  return { all: WAVE.first + WAVE.more * (n - 1), at: Math.min(WAVE.most, WAVE.at + WAVE.atMore * n), pace: Math.min(.6, WAVE.pace * (n - 1)), hp: Math.min(WAVE.toughest, TUNE.hp + Math.max(0, n - WAVE.toughFrom + 1) * WAVE.tougher), every: WAVE.every * WAVE.quicker ** (n - 1) };
}
/** n: the wave (0: no fight). phase: 'off', 'change' (people turn, nobody attacks), 'fight' or 'rest'. sent: how many of it have come. events: {type: 'wave', n}, {type: 'held', n}. */
export const createWaves = (seed = 1) => ({ n: 0, phase: 'off', t: 0, sent: 0, due: 0, serial: 0, rng: seed | 0, events: [] });

export function random(w) {
  w.rng = (w.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(w.rng ^ (w.rng >>> 15), w.rng | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
/** A free place round the player, or on the way a car goes; null when this try found none. */
export function place(w, { player, car, ground, solid, sees, view: ctxView }) {
  const A = WAVE.ahead, ahead = car && Math.abs(car.speed) > A.speed;
  for (let i = 0; i < 8; i++) {
    const a = ahead ? car.heading + (car.speed < 0 ? Math.PI : 0) + (random(w) - .5) * 2 * A.wide : ctxView === undefined || random(w) > WAVE.front ? random(w) * Math.PI * 2 : ctxView + (random(w) - .5) * 2.4;
    const [from, to] = ahead ? [A.near, A.far] : [WAVE.near, WAVE.far], d = from + random(w) * (to - from);
    const x = player.x + Math.sin(a) * d, z = player.z - Math.cos(a) * d, low = ground(x, z, player.y), y = Number.isFinite(low) ? ground(x, z, low + 1) : low;
    // (asked again from a meter over what was found: a plaza that lies more than half a meter over the street is no roof, he stands on it and not in it)
    if (!Number.isFinite(y) || Math.abs(y - player.y) > 3 + d * .16 || solid(x, z, y)) continue;
    // (with a way to the player: behind a wall only when nothing else is found)
    if (i < 6 && sees && !sees({ x, y: y + 1, z }, { x: player.x, y: player.y + 1, z: player.z })) continue;
    return { x, z, y, heading: Math.atan2(player.x - x, -(player.z - z)) };
  }
  return null;
}
function begin(w, s, n) { w.n = n; w.phase = 'change'; w.t = 0; w.sent = 0; w.last = 0; s.takes = s.strays = 0; s.apart = WAVE.apart; s.wave = Math.max(s.wave, WAVE.reach); w.events.push({ type: 'wave', n }); }

/** One tick, before uprising.mjs step(). ctx: as there. */
export function stepWaves(w, s, dt, ctx) {
  if (!s.on) { if (w.n) { w.n = 0; w.phase = 'off'; } return; }
  if (!s.spread) { s.taking = 0; return; } // (the gun is away: those who are here, and no more)
  w.t += dt;
  if (w.phase === 'off') begin(w, s, 1);
  if (w.phase === 'rest') { s.taking = 0; if (w.t >= WAVE.rest) begin(w, s, w.n + 1); return; }
  const wave = waveOf(w.n);
  // (one that was left behind or found no way is not beaten: another comes for it)
  if (s.takes) w.last = w.t;
  w.sent += s.takes - s.strays; s.takes = s.strays = 0; s.grade = wave;
  const here = coming(s), room = Math.min(wave.all - w.sent, wave.at - here);
  s.taking = Math.max(0, room);
  if (w.phase === 'change') {
    // First the people round him change, one after the other, and nobody touches him. Then all of them stare.
    const some = Math.min(WAVE.change, wave.all), moving = ctx.car && Math.abs(ctx.car.speed) > WAVE.ahead.speed;
    s.taking = Math.max(0, Math.min(room, some - w.sent)); s.quietTo = Math.max(s.quietTo, s.t + 2 * dt);
    const quiet = w.sent >= some || w.t - w.last > WAVE.nobody; if (quiet) s.taking = 0;
    if (!(quiet && ![...s.robots.values()].some((r) => r.phase === 'turn')) && w.t < (moving ? WAVE.longest / 2 : WAVE.longest)) return;
    w.phase = 'fight'; w.due = WAVE.scrap; warn(s, WAVE.warn);
  }
  if (w.sent >= wave.all && !here) { w.phase = 'rest'; w.t = 0; s.taking = 0; w.events.push({ type: 'held', n: w.n }); return; }
  if ((w.due -= dt) > 0 || room <= 0) return;
  const p = place(w, ctx);
  if (!p) { w.due = .15; return; }
  if (raid(s, { id: WAVE.firstId + w.serial++, ...p })) w.sent++;
  w.due = wave.every * (.6 + random(w) * .8);
}
