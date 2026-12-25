// What the runaway cable car of California Street does. Pure: no three.js, no clock, no Math.random.
//
//   wait     it stands at the top by Powell Street and rocks on its brake
//   run      somebody drives there: the brake lets go and it rolls down the hill, as quick as a car in town. It waits a
//            little for a chaser who falls behind. What stands in its way it jumps over: cars, people, the player
//   caught   the player stayed beside it long enough to pull the brake (or bumped it to a stop)
//   over     or it ran out of hill at the foot of the street
//   Then it rests, and when nobody looks it is back at the top.
// line: { length, at(s): { x, z, dx, dz } } from the top to the foot, and nearest(x, z): { s, off }.

export const RUN = Object.freeze({
  slow: 11, cruise: 16.5, quick: 20, gain: 5, brake: 7,
  /** It is off when the player is this near its street, and this far down it at most (m). */
  aside: 32, last: 620, wake: 230,
  /** Beside it: this far along and across from its middle (m). How long to hold on, and how fast the grip is lost. */
  along: 9, across: 7, hold: 3.2, slip: 0.25,
  half: 4.6, wide: 1.35, look: 15, jump: 9.4, fall: 11, clear: 2.1, rest: 40, far: 260 });
export const PAY = Object.freeze({ caught: 150, chased: 30 });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createRunaway(line) {
  const s = { mode: 'wait', t: 0, s: 6, v: 0, up: 0, vy: 0, grip: 0, best: 0, rest: 0, hops: 0, over: false, touch: 0, warned: false };
  const events = [], say = (type, more) => events.push({ type, ...more });
  const enter = (mode) => { s.mode = mode; s.t = 0; };

  /** One step. p as in trex-brain.mjs; near(x, z): what stands around a point, as circles { x, z, r, person }. */
  function step(dt, p, near = () => []) {
    events.length = 0;
    s.t += dt; s.rest = Math.max(0, s.rest - dt); s.touch = Math.max(0, s.touch - dt);
    const at = line.at(s.s), rx = p ? p.x - at.x : Infinity, rz = p ? p.z - at.z : Infinity, d = Math.hypot(rx, rz);
    const along = p ? rx * at.dx + rz * at.dz : Infinity, across = p ? -rx * at.dz + rz * at.dx : Infinity, mine = Boolean(p?.free && p.car);
    if (s.mode === 'wait') {
      s.v = 0;
      if (mine && s.rest <= 0) { const n = line.nearest(p.x, p.z); if (d < RUN.wake && Math.abs(n.off) < RUN.aside && n.s < RUN.last) { enter('run'); s.grip = s.best = s.hops = 0; say('off'); } }
      return events;
    }
    if (s.mode === 'run') {
      // (a chaser far behind is waited for; one that is ahead makes it hurry)
      const want = !p ? RUN.cruise : clamp(RUN.cruise + (along + 5) * 0.16, RUN.slow, RUN.quick), left = line.length - s.s;
      const most = Math.sqrt(Math.max(0.2, 2 * 3.2 * Math.max(0, left - 2)));
      s.v += clamp(Math.min(want, most) - s.v, -RUN.brake * dt, RUN.gain * dt);
      jumpOver(at, mine ? { along, across, car: true } : null, near);
      if (mine) {
        const beside = Math.abs(along) < RUN.along && Math.abs(across) < RUN.across;
        s.grip = clamp(s.grip + (beside ? dt / RUN.hold : -dt * RUN.slip), 0, 1);
        if (beside && !s.warned) { s.warned = true; say('beside'); }
        s.best = Math.max(s.best, s.grip);
        if (s.grip >= 1) { enter('caught'); say('caught', { dollars: PAY.caught, hops: s.hops }); }
      }
      if (s.mode === 'run' && left < 3) { enter('over'); say('over', { dollars: mine && d < 200 && s.best > 0.3 ? PAY.chased : 0, hops: s.hops }); }
    } else {
      s.v = Math.max(0, s.v - RUN.brake * dt);
      // (back at the top when nobody is near enough to see it go)
      if (s.v === 0 && s.up === 0 && d > RUN.far && s.t > 6 && Math.hypot(p.x - line.at(6).x, p.z - line.at(6).z) > RUN.far) { enter('wait'); s.s = 6; s.rest = RUN.rest; s.warned = false; return events; }
    }
    s.s = Math.min(line.length - 1, s.s + s.v * dt);
    if (s.up > 0 || s.vy > 0) {
      s.vy -= RUN.fall * dt; s.up += s.vy * dt;
      if (s.up <= 0) { s.up = 0; s.vy = 0; say('land'); }
    }
    // its sides are hard: a car that leans on it is pushed off, and that slows it
    if (mine && !p.up && s.up < 1.2 && s.touch <= 0 && Math.abs(along) < RUN.half + 1.6 && Math.abs(across) < RUN.wide + 1) {
      const side = Math.sign(across) || 1; s.touch = 0.5;
      if (s.mode === 'run') { s.grip = Math.min(1, s.grip + 0.12); s.v *= 0.9; }
      say('kick', { x: -at.dz * side * 5, z: at.dx * side * 5, up: 0, roll: 0, hold: 0.97 }); say('bump');
    }
    return events;
  }
  function jumpOver(at, player, near) {
    if (s.up > 0 || s.vy > 0) return;
    // (the time to be as high as a roof)
    const reach = RUN.half + 0.6 + s.v * 0.3, x = at.x + at.dx * reach, z = at.z + at.dz * reach;
    const blocks = (a, c, r) => a > 0 && a < reach + r && Math.abs(c) < RUN.wide + r + 0.25;
    let who = player && blocks(player.along, player.across, 1.2) ? 'player' : null;
    if (!who) for (const o of near(x, z)) {
      const ox = o.x - at.x, oz = o.z - at.z;
      if (blocks(ox * at.dx + oz * at.dz, -ox * at.dz + oz * at.dx, o.r ?? 0.5)) { who = o.person ? 'person' : 'thing'; break; }
    }
    if (!who) return;
    if (s.v < 5) { s.v = 0; return; } // (too slow to jump: it waits behind)
    // high enough to be over it until its tail is past, however slow it rolls
    const T = (reach + RUN.half + 2.4) / s.v + 0.1;
    s.vy = Math.min(14, Math.max(RUN.jump, RUN.clear / T + (RUN.fall / 2) * T)); s.up = 0.01; s.hops++; say('hop', { who });
  }
  return { state: s, step, line };
}

/** A line through points [[x, z], ...], `side` metres to its right. */
export function lineOf(points, side = 0) {
  const seg = [];
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], l = Math.hypot(bx - ax, bz - az);
    if (l < 0.01) continue;
    const dx = (bx - ax) / l, dz = (bz - az) / l;
    seg.push({ x: ax - dz * side, z: az + dx * side, dx, dz, s: length, l }); length += l;
  }
  const at = (s) => {
    let k = seg.length - 1;
    while (k > 0 && seg[k].s > s) k--;
    const g = seg[k], u = clamp(s - g.s, 0, g.l);
    return { x: g.x + g.dx * u, z: g.z + g.dz * u, dx: g.dx, dz: g.dz };
  };
  return { length, at, nearest(x, z) {
    let best = { s: 0, off: Infinity };
    for (const g of seg) { const a = clamp((x - g.x) * g.dx + (z - g.z) * g.dz, 0, g.l), off = Math.hypot(g.x + g.dx * a - x, g.z + g.dz * a - z); if (off < Math.abs(best.off)) best = { s: g.s + a, off }; }
    return best;
  } };
}
