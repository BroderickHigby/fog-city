// What Bigfoot in the Presidio does. Pure: no three.js, no clock, no Math.random.
//
//   away     nobody sees him
//   peek     somebody drives along his road: he stands at the edge of the woods ahead and stares
//   cross    he runs over the road in front of the car
//   run      and along the verge beside it, a little ahead. A car that gets near enough gets a picture of him
//   ride     the last time he has had enough of it: he jumps on the back of the car and drums on it
//   vanish   into the trees, in a puff of leaves
// Three sightings, then he is gone for a while. He never touches anybody on foot, and he jumps over what is in his way.
// line: runaway-brain.mjs lineOf() of his road. off: metres to the right of its middle.

export const BIG = Object.freeze({
  road: 14, ahead: [62, 84], edge: 13, verge: 8.5, woods: 27, stare: 38, look: 9,
  run: 17, cross: 9.5, gain: 14, lead: 15, long: 13, near: 17, snap: 0.7,
  leap: 11, up: 8.2, fall: 14, ride: 6.5, rounds: 3, between: 7, rest: 45 });
export const PAY = Object.freeze({ photo: 40, ride: 60 });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createBigfoot(line, { seed = 9 } = {}) {
  let r = seed >>> 0 || 1;
  const rand = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 4294967296; };
  const s = { mode: 'away', t: 0, x: 0, z: 0, heading: 0, speed: 0, s: 0, off: 0, side: 1, way: 1, up: 0, vy: 0, next: 1.5, round: 0, shots: 0, near: 0, taken: false, earned: 0 };
  const events = [], say = (type, more) => events.push({ type, ...more });
  const enter = (mode) => { s.mode = mode; s.t = 0; };
  const place = (a, off) => { const q = line.at(a); return { x: q.x - q.dz * off, z: q.z + q.dx * off, dx: q.dx, dz: q.dz }; };
  function vanish() { enter('vanish'); }

  /** One step. p as in trex-brain.mjs. blocked(x, z): no room there; near(x, z): circles { x, z, r } of what stands there. */
  function step(dt, p, { blocked = () => false, near = () => [] } = {}) {
    events.length = 0;
    s.t += dt;
    const mine = Boolean(p?.free && p.car), d = p ? Math.hypot(p.x - s.x, p.z - s.z) : Infinity;
    if (s.mode === 'away') {
      if (!mine) return events;
      s.next -= dt;
      if (s.next > 0) return events;
      const n = line.nearest(p.x, p.z), q = line.at(n.s);
      if (n.off > BIG.road) return events;
      const way = Math.sin(p.heading) * q.dx - Math.cos(p.heading) * q.dz >= 0 ? 1 : -1, at = n.s + way * (BIG.ahead[0] + rand() * (BIG.ahead[1] - BIG.ahead[0]));
      if (at < 30 || at > line.length - 30) return events;
      for (const side of rand() < 0.5 ? [1, -1] : [-1, 1]) {
        const a = place(at, side * BIG.edge), b = place(at + way * 6, -side * BIG.verge);
        if (blocked(a.x, a.z) || blocked(b.x, b.z)) continue;
        Object.assign(s, { s: at, off: side * BIG.edge, side, way, x: a.x, z: a.z, up: 0, vy: 0, speed: 0, near: 0, taken: false });
        if (s.round === 0) s.shots = s.earned = 0;
        s.heading = Math.atan2(p.x - s.x, -(p.z - s.z));
        enter('peek'); say('peek', { first: s.round === 0 }); break;
      }
      if (s.mode === 'away') s.next = 0.4;
      return events;
    }
    if (s.mode === 'ride') {
      if (!mine || s.t > BIG.ride) { const q = line.nearest(s.x, s.z), c = line.at(q.s); s.s = q.s; s.off = -(s.x - c.x) * c.dz + (s.z - c.z) * c.dx; s.up = 1.4; s.vy = 5; s.earned += PAY.ride; say('off', { dollars: PAY.ride }); vanish(); return events; }
      s.x = p.x; s.z = p.z; s.heading = p.heading; s.speed = p.speed;
      return events;
    }
    // where he wants to be: along the road (a) and across it (b), in m/s
    const q = line.at(s.s), along = p ? ((p.x - q.x) * q.dx + (p.z - q.z) * q.dz) * s.way : -Infinity;
    let a = 0, b = 0;
    if (s.mode === 'peek') {
      if (!mine) vanish(); else if (d < BIG.stare || s.t > BIG.look) { enter('cross'); say('cross'); }
    } else if (s.mode === 'cross') {
      a = 4; b = -s.side * BIG.cross;
      // (something in the way for this long: back into the trees)
      if (!mine || s.t > 7) vanish(); else if (s.off * s.side <= -BIG.verge) { s.side = -s.side; enter('run'); }
    } else if (s.mode === 'run') {
      // (he keeps a little ahead of the car, and lets it come nearer the longer it goes on)
      a = clamp((p?.speed ?? 0) + (along + BIG.lead * (1 - s.t / BIG.long)) * 0.7, 5, BIG.run); b = (s.side * BIG.verge - s.off) * 1.5;
      if (!mine || along < -70 || s.s < 20 || s.s > line.length - 20) vanish();
      else if (s.t > BIG.long) { if (s.round === BIG.rounds - 1 && d < BIG.leap * 2.2) { enter('ride'); say('ride'); return events; } vanish(); }
    } else { a = 6; b = s.side * 9; if (s.t > 2.1 || Math.abs(s.off) > BIG.woods) { say('gone'); enter('away'); s.round++; s.next = BIG.between; if (s.round >= BIG.rounds) { s.round = 0; s.next = BIG.rest; } return events; } }
    if (mine && !s.taken && s.mode !== 'peek') {
      s.near = d < BIG.near ? s.near + dt : 0;
      if (s.near > BIG.snap) { s.taken = true; s.shots++; s.earned += PAY.photo; say('photo', { dollars: PAY.photo, shots: s.shots }); }
    }
    move(dt, q, a, b, p, blocked, near);
    return events;
  }
  function move(dt, q, a, b, p, blocked, near) {
    let vx = (q.dx * a * s.way) - q.dz * b, vz = (q.dz * a * s.way) + q.dx * b;
    const v = Math.hypot(vx, vz);
    if (v > 0.5) {
      // (no room ahead: back toward the road; something low ahead, or somebody: over it)
      const ux = vx / v, uz = vz / v;
      if (Math.abs(s.off) > 5 && blocked(s.x + ux * 3, s.z + uz * 3)) { const b2 = -Math.sign(s.off) * 6; vx = q.dx * a * s.way - q.dz * b2; vz = q.dz * a * s.way + q.dx * b2; if (s.mode === 'vanish') s.t += dt * 2; }
      if (s.up <= 0 && s.vy <= 0) {
        const hit = (o, r) => { const ox = o.x - s.x, oz = o.z - s.z, f = ox * ux + oz * uz; return f > -0.5 && f < 1 + r + s.speed * 0.3 && Math.abs(ox * uz - oz * ux) < r + 0.8; };
        if ((p?.car && hit(p, 1.6)) || near(s.x + ux * 4, s.z + uz * 4).some((o) => hit(o, o.r ?? 0.5))) { s.vy = BIG.up; s.up = 0.01; say('hop'); }
      }
    }
    const want = Math.hypot(vx, vz), dv = clamp(want - s.speed, -BIG.gain * dt, BIG.gain * dt);
    s.speed = Math.max(0, s.speed + dv);
    const k = want > 0.01 ? s.speed / want : 0;
    // (never into a wall or the water: along the road then, or back to it, or not at all)
    const free = (x, z) => !blocked(s.x + x * k * dt, s.z + z * k * dt), along = vx * q.dx + vz * q.dz, back = -Math.sign(s.off) * 5;
    if (!free(vx, vz) && !blocked(s.x, s.z)) { if (free(q.dx * along, q.dz * along)) { vx = q.dx * along; vz = q.dz * along; } else if (free(-q.dz * back, q.dx * back)) { vx = -q.dz * back; vz = q.dx * back; } else vx = vz = s.speed = 0; }
    s.x += vx * k * dt; s.z += vz * k * dt;
    if (want > 0.5) { const h = Math.atan2(vx, -vz), t = Math.atan2(Math.sin(h - s.heading), Math.cos(h - s.heading)); s.heading += clamp(t, -9 * dt, 9 * dt); } else if (p) { const h = Math.atan2(p.x - s.x, -(p.z - s.z)), t = Math.atan2(Math.sin(h - s.heading), Math.cos(h - s.heading)); s.heading += clamp(t, -3 * dt, 3 * dt); }
    const n = line.nearest(s.x, s.z), c = line.at(n.s);
    s.s = n.s; s.off = -(s.x - c.x) * c.dz + (s.z - c.z) * c.dx;
    if (s.up > 0 || s.vy > 0) { s.vy -= BIG.fall * dt; s.up += s.vy * dt; if (s.up <= 0) { s.up = 0; s.vy = 0; say('land'); } }
  }
  return { state: s, step, line };
}
