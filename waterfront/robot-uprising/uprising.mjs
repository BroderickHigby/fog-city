// The robot uprising: pull a gun and the people around you turn into robots that come for you.
// Pure and stepped at the game's DT: no three.js, DOM, clock or Math.random.
//
// A person is never hit. The change comes first: a wave spreads from the player, and whoever it reaches stands
// still while the skin gives way to metal ('turn'). Only then is there a robot to fight, and a robot that breaks
// puts itself together again ('mend'). Put the gun away and every robot turns back and walks to where its person
// was going ('back', 'home'). The person's own record keeps walking its line all the while, out of sight: this
// module never writes to it, so the crowd, the fares and the crossings know nothing of any of this.

export const TUNE = Object.freeze({
  wave: 13, reach: 80,          // the wave's speed (m/s) and how far from the player it goes
  turn: 1.7, back: 1.2,         // seconds to become a robot, and a person again
  most: 42,                     // robots at once
  hp: 3,
  slow: 2.3, fast: 5.6,         // the range of their pace, m/s
  strike: 1.35, windup: .42, rest: .85, damage: 9, // an attack: from this near (m), after this long, so often
  carGap: .75, carBreak: 3.2,   // to a car: they strike from this far off its body; a car this fast breaks them
  mend: 15, mendLeast: 6, gather: 1.1, // a broken robot is whole again after so long; the last `gather` s its parts fly together
  health: 100, heal: 9, healAfter: 3.5,
  forget: 120,                  // a robot this far from the player goes back to being a person
  home: 11,                     // the longest walk home, s
});

function next(s) {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(s.rng ^ (s.rng >>> 15), s.rng | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (v, to, rate, dt) => v + (to - v) * -Math.expm1(-rate * dt);

export function createUprising(seed = 7) {
  return { on: false, wave: 0, t: 0, rng: seed | 0, robots: new Map(), broken: 0, health: TUNE.health, hurtAt: -99, overrun: false, events: [] };
}
/** Whether a person is a robot now (then the crowd does not draw them, and nobody bumps into them). */
export const taken = (s, id) => s.robots.has(id);
/** The robots that can be hit. */
export const targets = (s) => [...s.robots.values()].filter((r) => r.phase === 'hunt' || r.phase === 'strike' || r.phase === 'stagger' || (r.phase === 'turn' && r.morph > .6));

/** Whether a robot may stand at (x, z): no wall there, and no car nearer than it already is. */
function free(r, x, z, solid) {
  for (const c of r.near ?? []) {
    const q = (x - c.x) ** 2 + (z - c.z) ** 2, m = c.r + .28;
    if (q < m * m && q < (r.x - c.x) ** 2 + (r.z - c.z) ** 2) return false;
  }
  return !solid(x, z, r.y);
}

export function rise(s) {
  if (s.on) return;
  s.on = true; s.wave = 0; s.broken = 0; s.health = TUNE.health; s.hurtAt = -99; s.overrun = false;
}
export function calm(s) {
  if (!s.on) return;
  s.on = false; s.wave = 0;
}

function take(s, p, ground) {
  const run = next(s);
  const r = {
    id: p.id, src: p, x: p.x, z: p.z, y: p.y ?? ground(p.x, p.z, 0), heading: p.heading ?? 0, v: 0, vx: 0, vz: 0,
    phase: 'turn', t: 0, morph: 0, hp: TUNE.hp, side: next(s) < .5 ? -1 : 1, pace: run < .22 ? 1 : .15 + .6 * next(s), lane: (next(s) - .5) * 2, hits: 0, probe: Math.floor(next(s) * 6), turnTo: null,
  };
  // What the crowd's own drawing needs of the person: their looks, and none of what they were doing.
  r.body = { ...p, chat: false, tote: false, lookOut: false, mode: 'walk', phase: undefined, activity: undefined, state: undefined, dodge: null, thrill: null, attention: null, hailSince: undefined, hailActive: false, hailTick: undefined,
    visible: true, onFare: false, robot: r };
  s.robots.set(p.id, r);
  s.events.push({ type: 'turn', robot: r });
}

/** The gap from a point to a car's body on the ground plan (m; 0 inside it). */
export function carGap(car, x, z) {
  const fx = Math.sin(car.heading), fz = -Math.cos(car.heading), dx = x - car.x, dz = z - car.z;
  const a = Math.max(0, Math.abs(dx * fx + dz * fz) - car.hl), c = Math.max(0, Math.abs(-dx * fz + dz * fx) - car.hw);
  return Math.hypot(a, c);
}

function crumble(s, r, vx, vz, how) {
  r.phase = 'down'; r.t = 0; r.v = 0; r.vx = r.vz = 0;
  s.broken++;
  s.events.push({ type: 'broke', robot: r, vx, vz, how });
}
/** A bullet's hit. Returns true when it broke the robot. */
export function hit(s, r, damage, push = { x: 0, z: 0 }, how = 'shot') {
  if (!s.robots.has(r.id) || r.phase === 'down') return false;
  r.hp -= damage; r.hits++;
  if (r.hp <= 0) { crumble(s, r, push.x, push.z, how); return true; }
  r.vx += push.x; r.vz += push.z;
  if (r.phase !== 'turn') { r.phase = 'stagger'; r.t = 0; }
  return false;
}

/** How long this robot stays down: shorter the more have been broken. */
export const mendTime = (broken) => Math.max(TUNE.mendLeast, TUNE.mend - broken * .15);

/**
 * One tick. ctx: {player: {x, y, z}, car: {x, z, heading, speed, hl, hw} or null (on foot), people: () => the crowd,
 * ground(x, z, y), solid(x, z, y) -> bool, things(point) -> the circles {x, z, r} of the cars near it (optional)}. What happened is in s.events until the caller clears them.
 */
export function step(s, dt, ctx) {
  if (!s.on && !s.robots.size) return;
  s.t += dt;
  const { player, car, ground, solid } = ctx;
  if (s.on) {
    s.wave = Math.min(TUNE.reach, s.wave + TUNE.wave * dt);
    if (s.robots.size < TUNE.most) for (const p of ctx.people()) {
      if (s.robots.size >= TUNE.most) break;
      if (s.robots.has(p.id) || p.visible === false || p.onFare || p.fall || !Number.isFinite(p.x)) continue;
      const dx = p.x - player.x, dz = p.z - player.z;
      if (dx * dx + dz * dz < s.wave * s.wave && Math.abs((p.y ?? player.y) - player.y) < 6) take(s, p, ground);
    }
    if (s.t - s.hurtAt > TUNE.healAfter) s.health = Math.min(TUNE.health, s.health + TUNE.heal * dt);
  } else s.wave += TUNE.wave * 2 * dt;

  const all = [...s.robots.values()];
  // (faster as the count goes up, so a fight that goes on gets harder)
  const heat = Math.min(1, s.broken / 45);
  let striking = 0;
  for (const r of all) if (r.phase === 'strike') striking++;
  for (const r of all) {
    r.t += dt;
    const dx = player.x - r.x, dz = player.z - r.z, d = Math.hypot(dx, dz) || 1e-6;
    if (d > TUNE.forget) { s.robots.delete(r.id); continue; }
    // The gun is away: whoever the wave back reaches turns into a person again.
    if (!s.on && r.phase !== 'back' && r.phase !== 'home' && r.phase !== 'down' && d < s.wave) { r.phase = 'back'; r.t = 0; }
    let goX = 0, goZ = 0, speed = 0, face = null;
    if (r.phase === 'turn') {
      r.morph = Math.min(1, r.t / TUNE.turn);
      face = Math.atan2(dx, -dz);
      if (r.t >= TUNE.turn) { r.phase = 'hunt'; r.t = 0; }
    } else if (r.phase === 'back') {
      r.morph = Math.max(0, r.morph - dt / TUNE.back);
      if (!r.morph) { r.phase = 'home'; r.t = 0; r.hp = TUNE.hp; }
    } else if (r.phase === 'home') {
      // Back to the person's own line; they are there when the two meet.
      if (s.on) { r.phase = 'turn'; r.t = 0; continue; }
      const hx = r.src.x - r.x, hz = r.src.z - r.z, h = Math.hypot(hx, hz);
      if (h < .5 || (r.t > 3 && h < 1.4) || r.t > TUNE.home) { s.robots.delete(r.id); continue; }
      goX = hx / h; goZ = hz / h; speed = Math.min(h > 8 ? 3.2 : 1.9, h * 1.5 + .9);
    } else if (r.phase === 'down') {
      const whole = s.on ? mendTime(s.broken) : Math.min(2.4, r.whole ?? 2.4);
      r.whole = r.whole === undefined || !s.on ? Math.max(whole, s.on ? 0 : Math.min(r.t + TUNE.gather, whole)) : r.whole;
      const left = r.whole - r.t;
      if (!r.gathering && left <= TUNE.gather) { r.gathering = true; s.events.push({ type: 'gather', robot: r, seconds: Math.max(.05, left) }); }
      if (left <= 0) { r.phase = s.on ? 'hunt' : 'back'; r.t = 0; r.hp = TUNE.hp; r.whole = undefined; r.gathering = false; s.events.push({ type: 'whole', robot: r }); }
      continue;
    } else if (r.phase === 'stagger') {
      face = Math.atan2(dx, -dz);
      if (r.t > .26) { r.phase = 'hunt'; r.t = 0; }
    } else {
      const gap = car ? carGap(car, r.x, r.z) : d, near = car ? TUNE.carGap : TUNE.strike;
      face = Math.atan2(dx, -dz);
      if (r.phase === 'strike') {
        if (r.t >= TUNE.windup && !r.struck) {
          r.struck = true;
          if (gap < near + .45 && Math.abs(r.y - player.y) < 1.6) {
            s.health = Math.max(0, s.health - TUNE.damage * (car ? .6 : 1)); s.hurtAt = s.t;
            s.events.push({ type: 'struck', robot: r, x: dx / d, z: dz / d });
          }
        }
        if (r.t >= TUNE.windup + TUNE.rest) { r.phase = 'hunt'; r.t = 0; }
      } else if (gap < near && Math.abs(r.y - player.y) < 1.6) {
        // (a few at a time: the rest press in and wait)
        if (striking < 4) { r.phase = 'strike'; r.t = 0; r.struck = false; striking++; }
      } else {
        speed = TUNE.slow + (TUNE.fast - TUNE.slow) * Math.min(1, r.pace * (.8 + .5 * heat) + .18 * heat);
        // They come round you, not in one line: each has a side it bends to until it is near.
        const bend = Math.min(.7, Math.max(0, (d - 4) / 16)) * r.lane;
        const c = Math.cos(bend), e = Math.sin(bend);
        goX = (dx * c - dz * e) / d; goZ = (dx * e + dz * c) / d;
      }
    }
    if (speed > 0) {
      // Room from the others, and round what stands in the way (looked for a few times a second).
      if (r.phase !== 'home') for (const o of all) {
        if (o === r || o.phase === 'down') continue;
        const ox = r.x - o.x, oz = r.z - o.z, q = ox * ox + oz * oz;
        if (q < 1.1 && q > 1e-6) { const k = (1.1 - q) * .9 / Math.sqrt(q); goX += ox * k; goZ += oz * k; }
      }
      const l = Math.hypot(goX, goZ) || 1; goX /= l; goZ /= l;
      if (--r.probe <= 0) {
        r.probe = 6; r.turnTo = null; r.near = ctx.things?.(r) ?? null;
        const blocked = (a) => { const c = Math.cos(a), e = Math.sin(a), x = goX * c - goZ * e, z = goX * e + goZ * c; return !free(r, r.x + x * .6, r.z + z * .6, solid) || !free(r, r.x + x * 1.5, r.z + z * 1.5, solid); };
        if (blocked(0)) {
          // One side is kept until it is a dead end (or has led nowhere for 4 s): no going back and forth in front of a wall.
          r.stuck = (r.stuck ?? 0) + 6 * dt;
          if (r.stuck > 4) { r.stuck = 0; r.side = -r.side; }
          for (const side of [r.side, -r.side]) {
            const a = [.4, .8, 1.2, 1.6, 2, 2.5].find((v) => !blocked(v * side));
            if (a !== undefined) { r.side = side; r.turnTo = a * side; break; }
          }
          r.turnTo ??= Math.PI;
        }
      }
      if (r.turnTo !== null) { const c = Math.cos(r.turnTo), e = Math.sin(r.turnTo), x = goX * c - goZ * e; goZ = goX * e + goZ * c; goX = x; }
      face = Math.atan2(goX, -goZ);
    }
    r.vx = ease(r.vx, goX * speed, speed ? 5 : 7, dt); r.vz = ease(r.vz, goZ * speed, speed ? 5 : 7, dt);
    const nx = r.x + r.vx * dt, nz = r.z + r.vz * dt;
    if (free(r, nx, nz, solid)) { r.x = nx; r.z = nz; } else if (free(r, nx, r.z, solid)) { r.x = nx; r.vz = 0; } else if (free(r, r.x, nz, solid)) { r.z = nz; r.vx = 0; } else { r.vx = r.vz = 0; }
    r.v = Math.hypot(r.vx, r.vz);
    if (face !== null) { const turn = wrap(face - r.heading), m = 7 * dt; r.heading = wrap(r.heading + Math.max(-m, Math.min(m, turn))); }
    if ((r.probe + (r.id & 3)) % 3 === 0 || r.t < dt * 1.5) r.floor = ground(r.x, r.z, r.y);
    if (Number.isFinite(r.floor)) r.y = ease(r.y, r.floor, 18, dt);
    // A car goes through robots, never through people: one still turning (or turning back) is moved out of its way.
    if (car) {
      const fx = Math.sin(car.heading), fz = -Math.cos(car.heading), ox = r.x - car.x, oz = r.z - car.z;
      const across = -ox * fz + oz * fx, out = Math.sign(across) || r.side, metal = r.morph >= 1 && r.phase !== 'back' && r.phase !== 'home';
      if (carGap(car, r.x, r.z) < .32) {
        if (metal && Math.abs(car.speed) > TUNE.carBreak) crumble(s, r, fx * car.speed * .8 - fz * out * 2, fz * car.speed * .8 + fx * out * 2, 'car');
        else { const m = car.hw + .36 - Math.abs(across); if (m > 0) { r.x += -fz * out * m; r.z += fx * out * m; } }
      } else if (!metal && Math.abs(car.speed) > 1) {
        // (seen coming: they step off its line before it is there)
        const along = (ox * fx + oz * fz) * Math.sign(car.speed);
        if (along > 0 && along < car.hl + Math.abs(car.speed) * .7 && Math.abs(across) < car.hw + .7) { r.x += -fz * out * 5 * dt; r.z += fx * out * 5 * dt; }
      }
    } else if (r.phase !== 'home' && d < .62) { r.x -= dx / d * (.62 - d); r.z -= dz / d * (.62 - d); }
  }
  if (s.on && s.health <= 0) { s.overrun = true; s.events.push({ type: 'overrun', broken: s.broken }); calm(s); }
}
