// What the T. rex of the bison paddock does. Pure: no three.js, no clock, no Math.random.
//
//   graze   it walks round the paddock
//   notice  somebody came close: it stops, turns and roars
//   chase   it runs at the side of the car, so the player sees it. Every few seconds it draws its head back (`wind`,
//           the warning) and snaps: swerve, brake or floor it, and the snap misses
//   gloat   it got the car (the car flies) and roars
//   down    the car ran into its leg at speed: it falls over, and gets up angry
//   home    the player got away, or left the park: it walks back
// It never touches people: on foot it comes near, roars and that is all.
export const PADDOCK = Object.freeze({ x: -9190, z: 2846, rx: 72, rz: 30 });
export const TREX = Object.freeze({
  /** It sees the player this near (m), and lets go this far away or this far from the paddock. */
  sees: 95, loses: 125, leash: 620,
  /** The park's edges it never crosses (z of Fulton St's and Lincoln Way's gardens, m). */
  north: 2660, south: 3440,
  walk: 2.3, run: 23, sprint: 31, burst: 6, turn: 1.5, gain: 9,
  /** (m/s; it sprints for `burst` seconds in all of a chase, to catch up with a car that has a start.)
   * Where it runs: beside the car and a little behind its middle. */
  // (between two snaps it runs a little ahead, in the player's view; to snap it falls back until its head is at the car)
  beside: 6.4, behind: 1.5, ahead: 5,
  /** After this many bites in one chase it has had its fun, and leaves the player alone for a while (s). */
  bites: 2, full: 45,
  wind: 0.95, snap: 0.3, between: [3.2, 5.2],
  /** Its head reaches this far from the hips (m); a snap gets a car within `bite` of where it lands. */
  reach: 6.6, bite: 3.2,
  /** Its legs: half the distance between them, and how near a foot the car touches it (m). A hit this fast fells it (m/s). */
  leg: 0.82, foot: 1.5, fells: 10,
  notice: 1.7, gloat: 3.2, down: 4.2,
});
export const PAY = Object.freeze({ second: 4, dodge: 10, under: 40, fell: 80, away: 40, most: 300 });

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Ways round something in its path: this far to either side (rad), the nearest first. */
const ROUND = [0.4, 0.8, 1.2, 1.7, 2.3, -0.4, -0.8, -1.2, -1.7, -2.3];

/** blocked(x, z): true where a building or deep water leaves no room for it. */
export function createTrex({ seed = 7, home = PADDOCK, blocked = () => false } = {}) {
  let r = seed >>> 0 || 1;
  const rand = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 4294967296; };
  const s = { mode: 'graze', t: 0, x: home.x + home.rx, z: home.z, heading: Math.PI, speed: 0, way: 0, side: 1, wind: 0, snap: 0, pace: 0, burst: 0, next: 0, felt: 0,
    chased: 0, earned: 0, dodges: 0, bites: 0, stuck: 0, round: 0, veer: 0, under: false, wasUnder: false, look: 0, rest: 0 };
  const events = [];
  const say = (type, more) => events.push({ type, ...more });
  const enter = (mode) => { s.mode = mode; s.t = 0; s.wind = s.snap = 0; };
  const pay = (dollars) => { const d = Math.min(dollars, PAY.most - s.earned); s.earned += Math.max(0, d); };

  /** Turn and walk toward a point; returns its distance. */
  function go(x, z, want, dt, turn = TREX.turn) {
    const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz);
    let way = Math.atan2(dx, -dz);
    // (it looks as far ahead as it needs to turn, and goes round what stands there)
    if (want > 0) {
      const free = (a, m) => !blocked(s.x + Math.sin(a) * m, s.z - Math.cos(a) * m), look = Math.min(d, 6 + s.speed * 0.9);
      let ahead = [0.8, 2.5, look / 2, look];
      const open = (a) => ahead.every((m) => free(a, m));
      s.veer = Math.max(0, s.veer - dt);
      if (!open(way)) {
        // (the side that is shorter, and then that side until it is past)
        if (!s.veer) { const [a, b] = [1, -1].map((k) => ROUND.findIndex((q) => q > 0 && open(way + q * k))); s.round = b < 0 || (a >= 0 && a <= b) ? 1 : -1; }
        s.veer = 4;
        let a = ROUND.find((q) => open(way + q * s.round));
        // (a tight corner: the first way with room for a step)
        if (a === undefined) { ahead = [0.8, 2.5]; a = ROUND.find((q) => open(way + q * s.round)); }
        way += (a ?? Math.PI) * s.round;
      }
    }
    const off = wrap(way - s.heading);
    s.heading = wrap(s.heading + clamp(off * 3, -turn, turn) * dt);
    // (a sharp turn is taken slowly: it is as long as a truck)
    const v = want * clamp(1.25 - Math.abs(off) * 0.7, 0.12, 1);
    s.speed += clamp(v - s.speed, -14 * dt, TREX.gain * dt);
    const nx = s.x + Math.sin(s.heading) * s.speed * dt, nz = clamp(s.z - Math.cos(s.heading) * s.speed * dt, TREX.north, TREX.south);
    // (never into a wall, whatever the chase wants; out of one is always allowed)
    if (blocked(nx, nz) && !blocked(s.x, s.z)) { s.speed = 0; s.stuck += dt; } else { s.x = nx; s.z = nz; s.stuck = Math.max(0, s.stuck - dt * 0.5); }
    return d;
  }
  const stand = (dt) => go(s.x + Math.sin(s.heading) * 9, s.z - Math.cos(s.heading) * 9, 0, dt);
  /** Where its head comes down, `out` (0 to 1) of the way over to the car's side. */
  const head = (p, out) => {
    const fx = Math.sin(s.heading), fz = -Math.cos(s.heading), hx = s.x + fx * TREX.reach, hz = s.z + fz * TREX.reach;
    const dx = p.x - hx, dz = p.z - hz, d = Math.hypot(dx, dz) || 1, m = Math.min(4.2, d) * out;
    return { x: hx + (dx / d) * m, z: hz + (dz / d) * m };
  };

  /**
   * One step. p: the player { x, z, heading, speed, car: at the wheel, free: may be chased now }, or null (nobody near).
   * Returns the events of this step: spot, roar, wind, snap, kick { x, z, up, roll, hold }, bitten, dodge, under, fell, away.
   */
  function step(dt, p) {
    events.length = 0;
    s.t += dt;
    const d = p ? Math.hypot(p.x - s.x, p.z - s.z) : Infinity;
    const far = (q) => Math.hypot(q.x - home.x, q.z - home.z) > TREX.leash || q.z < TREX.north - 25 || q.z > TREX.south + 25;
    s.rest = Math.max(0, s.rest - dt);
    if (s.mode === 'graze' || s.mode === 'home') {
      if (s.mode === 'home') {
        // (it found no way back: it is home the next time somebody looks)
        if (s.stuck > 5 && d > 220) { s.x = home.x; s.z = home.z; s.stuck = 0; }
        if (go(home.x, home.z, 6, dt) < home.rx * 0.7) { enter('graze'); s.way = Math.atan2((s.z - home.z) / home.rz, (s.x - home.x) / home.rx); }
      } else {
        const x = home.x + Math.cos(s.way) * home.rx, z = home.z + Math.sin(s.way) * home.rz;
        if (blocked(x, z) || go(x, z, TREX.walk, dt, 0.6) < 9) s.way = wrap(s.way + 0.35);
      }
      if (p?.free && d < TREX.sees && s.rest <= 0 && !far(p)) { enter('notice'); s.earned = s.chased = s.dodges = s.bites = 0; s.burst = TREX.burst; s.under = false; say('spot'); }
    } else if (s.mode === 'notice') {
      s.speed *= Math.exp(-dt * 4);
      if (p) s.heading = wrap(s.heading + clamp(wrap(Math.atan2(p.x - s.x, -(p.z - s.z)) - s.heading) * 3, -1.4, 1.4) * dt);
      if (s.t - dt < 0.35 && s.t >= 0.35) say('roar', { big: true });
      if (s.t > TREX.notice) { enter('chase'); s.next = 2.2; s.felt = 0; }
    } else if (s.mode === 'chase') chase(dt, p, d, !p || !p.free || far(p));
    else if (s.mode === 'gloat') {
      stand(dt);
      if (s.t - dt < 0.5 && s.t >= 0.5) say('roar', { big: true });
      if (s.t > TREX.gloat) { if (p?.free && s.bites < TREX.bites && d < TREX.loses && !far(p)) { enter('chase'); s.next = 3; } else { leave(false); if (s.bites >= TREX.bites) s.rest = TREX.full; } }
    } else if (s.mode === 'down') {
      s.speed *= Math.exp(-dt * 5);
      if (s.t > TREX.down) { enter('notice'); }
    }
    if (p?.car && s.mode !== 'down') legs(p, dt);
    return events;
  }

  function leave(away) {
    if (away) { pay(PAY.away); say('away', { dollars: Math.round(s.earned), seconds: s.chased, dodges: s.dodges }); }
    else if (s.earned >= 1) say('over', { dollars: Math.round(s.earned) });
    s.earned = 0; s.rest = 8;
    enter('home');
  }

  function chase(dt, p, d, gone) {
    if (gone) return leave(Boolean(p) && s.chased > 4 && Boolean(p.free));
    s.chased += dt;
    if (!p.car) { // (somebody on foot: near, never at them)
      if (d > 11) go(p.x, p.z, 5, dt); else { stand(dt); s.heading = wrap(s.heading + clamp(wrap(Math.atan2(p.x - s.x, -(p.z - s.z)) - s.heading), -1, 1) * dt); }
      s.next -= dt;
      if (s.next <= 0 && d < 18) { say('roar', { big: false }); s.next = 5; }
      if (d > TREX.loses) leave(false);
      return;
    }
    pay(PAY.second * dt);
    if (d > TREX.loses) return leave(true);
    const fx = Math.sin(p.heading), fz = -Math.cos(p.heading), rx = -fz, rz = fx;
    const along = (s.x - p.x) * fx + (s.z - p.z) * fz, across = (s.x - p.x) * rx + (s.z - p.z) * rz;
    if (s.wind <= 0 && s.snap <= 0 && Math.abs(across) > 2) s.side = Math.sign(across);
    const speed = Math.max(0, p.speed), slow = speed < 3;
    if (s.wind > 0 || s.snap > 0) {
      // (it has made up its mind: it keeps its pace and its line, so braking or a swerve gets the car out of the way)
      if (slow) s.pace = Math.min(s.pace, Math.max(0, (d - 6.5) * 2)); // (a car that stands is not walked over)
      go(s.x + Math.sin(s.heading) * 9, s.z - Math.cos(s.heading) * 9, s.pace, dt);
    } else if (slow) {
      // (a car that stands: it comes up to it and looks down at it)
      if (d > 8.5) go(p.x, p.z, clamp((d - 6.5) * 1.1, 2, 14), dt, 2.1);
      else { s.speed *= Math.exp(-dt * 5); s.heading = wrap(s.heading + clamp(wrap(Math.atan2(p.x - s.x, -(p.z - s.z)) - s.heading) * 3, -1.6, 1.6) * dt); }
    } else {
      // (the way beside the car's own: it steers for a point ahead on that line, and holds its place along it by its pace.
      // The way out is to go faster than it runs)
      const sprint = s.burst > 0 && along < -10;
      if (sprint) s.burst -= dt;
      const ahead = Math.max(7, s.speed * 0.8), way = along + ahead;
      go(p.x + fx * way + rx * s.side * TREX.beside, p.z + fz * way + rz * s.side * TREX.beside, clamp(speed + ((s.next > 0.6 ? TREX.ahead : -TREX.behind) - along) * 0.9, 3, sprint ? TREX.sprint : TREX.run), dt, 2.1);
    }
    const h = head(p, 1), near = Math.hypot(p.x - h.x, p.z - h.z);
    if (s.snap > 0) {
      s.snap -= dt;
      if (s.snap <= 0) {
        if (near < TREX.bite) {
          const a = slow ? s.heading : p.heading + s.side * -1.1, v = slow ? 13 : 9;
          say('kick', { x: Math.sin(a) * v, z: -Math.cos(a) * v, up: slow ? 5.2 : 6, roll: s.side * -2.6, hold: 0.7 });
          s.bites++; say('bitten'); enter('gloat');
        } else { s.dodges++; pay(PAY.dodge); say('dodge', { dodges: s.dodges }); s.next = TREX.between[0] + rand() * (TREX.between[1] - TREX.between[0]); }
      }
    } else if (s.wind > 0) {
      s.wind -= dt;
      if (s.wind <= 0) { s.snap = TREX.snap; say('snap'); }
    } else {
      s.next -= dt;
      if (s.next <= 0 && near < TREX.bite) { s.wind = TREX.wind; s.pace = s.speed; say('wind'); }
    }
  }

  /** The car and its legs: between them it passes under the belly; into one at speed fells it. */
  function legs(p, dt) {
    s.felt = Math.max(0, s.felt - dt);
    const fx = Math.sin(s.heading), fz = -Math.cos(s.heading), rx = -fz, rz = fx;
    const along = (p.x - s.x) * fx + (p.z - s.z) * fz, across = (p.x - s.x) * rx + (p.z - s.z) * rz;
    const cx = Math.sin(p.heading), cz = -Math.cos(p.heading);
    // (the car's middle to its body: 2.2 m along, 0.95 m across)
    const lie = Math.abs(cx * fx + cz * fz), half = { a: 2.2 * lie + 0.95 * (1 - lie), c: 0.95 * lie + 2.2 * (1 - lie) };
    let hit = 0;
    for (const side of [-1, 1]) if (Math.abs(along) < half.a + 0.5 && Math.abs(across - side * TREX.leg * 1.35) < half.c + 0.35) hit = side;
    const under = Math.abs(along) < 3 && Math.abs(across) < 1.1 + half.c;
    const vx = cx * p.speed - fx * s.speed, vz = cz * p.speed - fz * s.speed, closing = Math.hypot(vx, vz);
    if (hit && s.felt <= 0) {
      s.felt = 1.2;
      if (closing > TREX.fells) {
        pay(PAY.fell); say('fell', { closing }); say('kick', { x: -vx * 0.35, z: -vz * 0.35, up: 2.2, roll: 0, hold: 1 }); enter('down');
      } else if (closing > 1.5) say('kick', { x: rx * hit * 3 * Math.sign(across - hit * TREX.leg || 1), z: rz * hit * 3 * Math.sign(across - hit * TREX.leg || 1), up: 0, roll: 0, hold: 0.8 });
    }
    if (under && !s.wasUnder && s.mode !== 'gloat' && !p.up && Math.abs(p.speed) > 5 && !s.under) { s.under = true; pay(PAY.under); say('under'); }
    s.wasUnder = under;
  }
  return { state: s, step, home };
}
