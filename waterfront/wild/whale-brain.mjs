// What the giant whale under the Golden Gate Bridge does. Pure: no three.js, no clock, no Math.random.
//
//   swim    round and round under the bridge, its back out of the water, a spout now and then, and every so often a jump
//   come    somebody drives along the seawall: it swims there
//   rise    it is under the water beside the wall: a dark shape and bubbles. The warning
//   leap    out of the water, all of it, over on its back and down
//   wave    and that throws a wave over the wall. On the road it lifts the car: ride it, or be gone before it comes
//   bye     its tail waves, and it goes home
// Where somebody on foot stands it jumps further out and no wave comes over the wall.

import { lineOf } from './runaway-brain.mjs';

/** The seawall of Marine Drive from Crissy Field to Fort Point (public/tiles/sf/boundary.json); the Bay is on its right. */
export const WALL = Object.freeze([[-6800, -1466], [-6865, -1492], [-6920, -1506], [-6975, -1516], [-7100, -1516], [-7155, -1528], [-7222, -1556], [-7256, -1590], [-7266, -1650], [-7280, -1696]]);
export const WHALE = Object.freeze({ home: { x: -7370, z: -1850 }, circle: 45,
  sees: 640, loses: 760, road: 60, cruise: 9, fast: 34, gain: 12,
  off: 40, away: 85, ahead: 1.1, before: 78, ready: 26, wait: 5,
  rise: 1.7, leap: 3.9, high: 27, deep: 10, span: 40,
  wave: 21, reach: 112, band: 5, lift: 6.6, rounds: 3, between: 3.5, bye: 4, rest: 45, show: [7, 12] });
export const PAY = Object.freeze({ ride: 30, dry: 15 });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function createWhale({ seed = 4 } = {}) {
  const line = lineOf(WALL);
  let r = seed >>> 0 || 1;
  const rand = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 4294967296; };
  const s = { mode: 'swim', t: 0, x: WHALE.home.x + WHALE.circle, z: WHALE.home.z, y: 0, heading: 0, pitch: 0, v: WHALE.cruise, k: 0, a: 0, next: 3, rest: 0, round: 0, earned: 0, wave: null, far: false, from: null, to: null, blow: 2 };
  const events = [], say = (type, more) => events.push({ type, ...more });
  const enter = (mode) => { s.mode = mode; s.t = 0; };
  /** A place `off` metres out from the wall at its metre a. */
  const out = (a, off) => { const q = line.at(clamp(a, 0, line.length)); return { x: q.x - q.dz * off, z: q.z + q.dx * off }; };

  function swim(dt, x, z, most) {
    const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz), want = clamp(d * 0.9, 1.5, most);
    s.v += clamp(want - s.v, -WHALE.gain * dt, WHALE.gain * dt);
    if (d > 1) s.heading += clamp(wrap(Math.atan2(dx, -dz) - s.heading), -1.5 * dt, 1.5 * dt);
    s.x += Math.sin(s.heading) * s.v * dt; s.z -= Math.cos(s.heading) * s.v * dt;
    // (never nearer to the wall than its own width)
    const n = line.nearest(s.x, s.z);
    if (n.s > 0 && n.s < line.length) { const q = line.at(n.s), side = -(s.x - q.x) * q.dz + (s.z - q.z) * q.dx; if (side < 20) { const by = (20 - side) * (1 - Math.exp(-dt * 6)); s.x -= q.dz * by; s.z += q.dx * by; } }
    return d;
  }
  const surface = (dt, y) => { s.y += (y - s.y) * (1 - Math.exp(-dt * 1.6)); s.pitch *= Math.exp(-dt * 3); };
  function leap(heading, home) {
    s.from = { x: s.x, z: s.z }; s.heading = heading; s.home = home;
    s.to = { x: s.x + Math.sin(heading) * WHALE.span, z: s.z - Math.cos(heading) * WHALE.span };
    enter('leap'); say('leap', { home });
  }

  /** One step; p as in trex-brain.mjs; people(x, z): somebody on foot is there. */
  function step(dt, p, people = () => false) {
    events.length = 0;
    s.t += dt; s.rest = Math.max(0, s.rest - dt);
    const n = p ? line.nearest(p.x, p.z) : null, mine = Boolean(p?.free && p.car && n.off < WHALE.road), d = p ? Math.hypot(p.x - s.x, p.z - s.z) : Infinity;
    if (s.mode !== 'leap' && s.mode !== 'rise') { s.blow -= dt; if (s.blow <= 0) { s.blow = 4 + rand() * 4; say('blow'); } }
    if (s.mode === 'swim') {
      s.a += (dt * WHALE.cruise) / WHALE.circle; surface(dt, 0.1);
      swim(dt, WHALE.home.x + Math.cos(s.a) * WHALE.circle, WHALE.home.z + Math.sin(s.a) * WHALE.circle, WHALE.cruise * 1.4);
      s.next -= dt;
      const shown = s.shows ?? 0;
      if (mine && d < WHALE.sees && s.rest <= 0 && shown > 0) { s.shows = 0; enter('come'); s.round = s.earned = 0; }
      else if (s.next <= 0 && Math.hypot(s.x - WHALE.home.x, s.z - WHALE.home.z) < WHALE.circle * 1.4) { s.shows = shown + 1; s.next = WHALE.show[0] + rand() * (WHALE.show[1] - WHALE.show[0]); leap(s.heading, true); }
    } else if (s.mode === 'come') {
      if (!mine || d > WHALE.loses) { enter('swim'); s.next = 6; return wave(dt, p, mine); }
      // to the place beside the wall that the driver will have before them
      const q = line.at(n.s), way = Math.sin(p.heading) * q.dx - Math.cos(p.heading) * q.dz, at = n.s + way * clamp(p.speed, 0, 26) * (WHALE.rise + WHALE.ahead) + Math.sign(way) * WHALE.before;
      const to = out(at, WHALE.off);
      surface(dt, s.t < WHALE.between ? 0.1 : -1.5);
      if (swim(dt, to.x, to.z, WHALE.fast) < WHALE.ready && s.t > WHALE.between) {
        const foot = out(at, -6); s.far = people(foot.x, foot.z); s.at = at; enter('rise'); say('rise', { far: s.far });
      }
    } else if (s.mode === 'rise') {
      surface(dt, -WHALE.deep);
      const to = out(s.at, s.far ? WHALE.away : WHALE.off);
      s.x += (to.x - s.x) * (1 - Math.exp(-dt * 1.5)); s.z += (to.z - s.z) * (1 - Math.exp(-dt * 1.5));
      // (along the wall, so that its whole side shows; toward a car that waits for it)
      if (s.t >= WHALE.rise) { const q = line.at(clamp(s.at, 0, line.length)), way = (p && Math.sin(p.heading) * q.dx - Math.cos(p.heading) * q.dz < 0 ? -1 : 1) * (p && p.speed < 5 ? -1 : 1); leap(Math.atan2(q.dx * way, -q.dz * way), false); }
    } else if (s.mode === 'leap') {
      const k = s.k = clamp(s.t / WHALE.leap, 0, 1);
      s.x = s.from.x + (s.to.x - s.from.x) * k; s.z = s.from.z + (s.to.z - s.from.z) * k;
      s.y = -WHALE.deep + (WHALE.high + WHALE.deep) * 4 * k * (1 - k);
      s.pitch = Math.atan2(((WHALE.high + WHALE.deep) * 4 * (1 - 2 * k)) / WHALE.leap, WHALE.span / WHALE.leap);
      if (k >= 0.2 && k - dt / WHALE.leap < 0.2) say('out');
      if (k >= 0.82 && k - dt / WHALE.leap < 0.82) { say('splash', { home: s.home }); if (!s.home && !s.far) s.wave = { x: s.x, z: s.z, r: 8, done: false, close: false }; }
      if (k >= 1) {
        s.k = 0; s.v = 5;
        if (s.home) enter('swim'); else { s.round++; enter(s.round >= WHALE.rounds ? 'bye' : 'come'); if (s.mode === 'bye') say('bye'); }
      }
    } else { // bye: head down, tail up
      s.y += ((s.t < WHALE.bye ? -5 : -1) - s.y) * (1 - Math.exp(-dt * 1.5)); s.pitch += ((s.t < WHALE.bye - 0.8 ? -1.2 : 0) - s.pitch) * (1 - Math.exp(-dt * 2));
      if (s.t > WHALE.bye) { enter('swim'); s.rest = WHALE.rest; s.shows = 0; }
    }
    return wave(dt, p, mine);
  }
  function wave(dt, p, mine) {
    const w = s.wave;
    if (!w) return events;
    w.r += WHALE.wave * dt;
    if (mine) {
      const off = Math.hypot(p.x - w.x, p.z - w.z), near = off - w.r;
      if (off < WHALE.reach + 25) w.close = true;
      if (!w.done && !p.up && Math.abs(near) < WHALE.band && w.r < WHALE.reach) {
        w.done = true; s.earned += PAY.ride;
        const k = 1 - (0.45 * w.r) / WHALE.reach, u = off || 1;
        say('kick', { x: ((p.x - w.x) / u) * 7 * k, z: ((p.z - w.z) / u) * 7 * k, up: WHALE.lift * k, roll: (rand() < 0.5 ? -1 : 1) * 0.8, hold: 1 }); say('surf', { dollars: PAY.ride });
      }
    }
    if (w.r >= WHALE.reach) { if (!w.done && w.close && mine) { s.earned += PAY.dry; say('dry', { dollars: PAY.dry }); } s.wave = null; }
    return events;
  }
  return { state: s, step, line, out };
}
