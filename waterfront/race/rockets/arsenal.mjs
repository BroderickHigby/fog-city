// Rockets in a race (owner, 2026-12-23: "add rocket launchers to the user's car ... so it can blow up
// other cars and make them explode"). A launcher on the roof fires a rocket that flies straight, bends a
// little toward the car it locked on to, and bursts on a car, a wall or the ground. The blast throws the
// cars near it loose (waterfront/physics/engine.mjs): the one it struck and any within BLAST.explode m
// explode, the others near it flip or get shoved. Rivals carry launchers too and fire at the car ahead.
//
// People are never hurt (CLAUDE.md, App Store 13+ rating): a blast moves only cars; a rocket that would
// burst within ROCKET.peopleClear m of a person turns into a harmless confetti pop instead; drivers of an
// exploding car eject on a parachute and walk away (the view draws it). Pure: no three.js, no DOM, no
// clock, no Math.random (a seeded sequence), so a race replays the same.
import { segmentBlocked } from '../../../src/sim/world.ts';

export const ROCKET = Object.freeze({
  /** m/s on top of the shooter's own speed, and the most seconds a rocket flies. */
  speed: 52, life: 3.2,
  /** Lock-on: the nearest car within `lockCone` rad of the nose and `lockRange` m; the rocket turns toward it at `turn` rad/s. */
  lockCone: .2, lockRange: 160, turn: 1.4,
  /** Where it leaves the car: m above the car's ground y, m ahead of its middle. */
  up: 1.75, ahead: 1.4,
  /** A car's box is grown by this much (m) for the hit test. */
  grow: .35,
  /** No burst within this many metres of a person: a confetti pop instead. */
  // (14 m turned 9 of 12 bursts on the Embarcadero to confetti: the crowd lines the course. The thrown car is kept off people by index.js)
  peopleClear: 7,
  /** The player's launcher: rounds, the most rounds, seconds to regain one, seconds between launches. */
  // (Mac runs, 2026-12-24: a rocket every 3 s blew up 8 to 11 of 23 rivals in 45 s; one back every 9 s kept a full field longer.
  // Owner, 2026-12-28 (issue 712): "it should be more than three rounds to shoot". Eight now, one back every 5 s: OUT below still
  // keeps two thirds of the field in the race, so more rockets mean more hits and flips, not an empty course)
  player: Object.freeze({ rounds: 8, most: 8, reload: 5, gap: .35 }),
  /** A rival's launcher (it fires only at the car ahead, now and then). */
  // (a 24-car field: .35 a second each blew up 14 cars in the first 20 s of the opening race, 2026-12-23)
  rival: Object.freeze({ rounds: 1, most: 1, reload: 30, gap: 10, range: [14, 75], cone: .1, chance: .05, after: 10 }),
  /** s after a blast on the player's car in which no rival aims at it (five hits in one race cost him 24 s, 2026-12-24). */
  spare: 20,
});
export const BLAST = Object.freeze({
  /** m: cars this close explode; cars within `reach` flip (or, far out, get shoved). */
  // (2.6 m took out 8 of 24 cars in the first minute of the opening race: a bunched pack; now the struck car and one touching it)
  explode: 1.2, reach: 8.5, flipFrom: .3,
  /** kg: the car the speeds below are for (loose-cars.mjs BODY); another takes them by its weight. */
  mass: 1400,
  /** m/s given to a car at the burst's middle: up and away; the spin, rad/s. */
  up: Object.freeze({ explode: 9.5, flip: 6.2 }), away: Object.freeze({ explode: 6.5, flip: 6 }), spin: Object.freeze({ explode: 3.4, flip: 2.6 }),
});

/** Who is out of a race after a blast: at most `most` of the rivals, and a rival's rocket only at a car's `hits`th direct hit. */
// (every direct hit put its car out: 12 to 16 of 23 rivals in each of 14 bot races, 2026-12-24, so a place was won by staying
// whole. Now most hits cost a rival the seconds of a flip and the way back up; a race of 24 loses 7 cars at most)
export const OUT = Object.freeze({ most: 1 / 3, hits: 2 });
/**
 * The blast as the race takes it: an 'explode' stays one when it puts the car out, else it is a 'flip' (as hard a throw, but he
 * drives on). `taken`: direct hits the car took before this one, `out` rivals out so far, `field` the rivals at the start.
 */
export function verdict(b, { taken = 0, out = 0, field = 0 } = {}) {
  if (b.outcome !== 'explode' || b.key === 'player') return b;
  const last = b.struck && (b.by === 'player' || taken + 1 >= OUT.hits) && out < Math.max(1, Math.floor(field * OUT.most));
  return last ? b : { ...b, outcome: 'flip' };
}

/** A seeded sequence in [0, 1) (mulberry32). */
export function seq(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const fwd = (heading) => ({ x: Math.sin(heading), z: -Math.cos(heading) });
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const placed = (c) => Number.isFinite(c.x + c.z + c.heading + (c.speed ?? 0));

/** A launcher: { rounds, most, reload (s to the next round), gap (s to the next launch) }. */
export const launcher = (kind) => ({ rounds: ROCKET[kind].rounds, most: ROCKET[kind].most, reload: ROCKET[kind].reload, gap: 0, kind });

export function createArsenal({ seed = 1 } = {}) {
  return { tick: 0, racingTicks: 0, next: 1, rockets: [], launchers: {}, rand: seed >>> 0, launches: 0, bursts: 0, pops: 0 };
}

/** The car ahead that a rocket locks on to (or null): cars [{ key, x, z, ... }]. */
export function lockOn(from, cars, cone = ROCKET.lockCone, range = ROCKET.lockRange) {
  const f = fwd(from.heading);
  let best = null, bestD = Infinity;
  for (const c of cars) {
    if (c.key === from.key || c.ghost) continue;
    const dx = c.x - from.x, dz = c.z - from.z, d = Math.hypot(dx, dz);
    if (d < 3 || d > range) continue;
    const off = Math.abs(wrap(Math.atan2(dx, -dz) - from.heading));
    if (off > cone || dx * f.x + dz * f.z <= 0) continue;
    if (d < bestD) { best = c; bestD = d; }
  }
  return best;
}

/** Fires from car `from` ({ key, x, y, z, heading, speed }): the new arsenal, or the same one when the launcher is empty or not ready. */
export function fire(a, from, cars, kind = 'player') {
  const l = a.launchers[from.key] ?? launcher(kind);
  if (l.rounds < 1 || l.gap > 0) return a;
  const f = fwd(from.heading), target = lockOn(from, cars);
  const v = ROCKET.speed + Math.max(0, from.speed ?? 0);
  const rocket = {
    id: a.next, by: from.key, target: target?.key ?? null, t: 0,
    x: from.x + f.x * ROCKET.ahead, y: from.y + ROCKET.up, z: from.z + f.z * ROCKET.ahead,
    vx: f.x * v, vy: 0, vz: f.z * v, heading: from.heading,
  };
  return { ...a, next: a.next + 1, launches: a.launches + 1, rockets: [...a.rockets, rocket], launchers: { ...a.launchers, [from.key]: { ...l, rounds: l.rounds - 1, gap: ROCKET[kind].gap } } };
}

/** Nearest approach of segment p->q to car c's grown box, in the car's frame; true when it passes through. */
function crosses(p, q, c) {
  const h = c.half ?? { x: .95, y: .75, z: 2.3 }, g = ROCKET.grow;
  const s = Math.sin(c.heading), co = Math.cos(c.heading);
  // (car frame: +x right, +z back; forward is -z)
  const local = (pt) => { const dx = pt.x - c.x, dz = pt.z - c.z; return { x: dx * co + dz * s, y: pt.y - (c.y ?? 0) - h.y, z: -dx * s + dz * co }; };
  const a = local(p), b = local(q);
  // (slab test of the segment against the box)
  let t0 = 0, t1 = 1;
  for (const ax of ['x', 'y', 'z']) {
    const d = b[ax] - a[ax], lim = h[ax] + g;
    if (Math.abs(d) < 1e-9) { if (Math.abs(a[ax]) > lim) return null; continue; }
    let u = (-lim - a[ax]) / d, w = (lim - a[ax]) / d;
    if (u > w) [u, w] = [w, u];
    t0 = Math.max(t0, u); t1 = Math.min(t1, w);
    if (t0 > t1) return null;
  }
  return t0;
}

/**
 * One tick. ctx: { dt, cars: [{ key, x, y, z, heading, speed, half, mass, loose?, ghost? }], ground(x, z),
 * world (the sim's, for walls; optional), people(point) ([{ x, z }] near a point; optional), fire:
 * { [key]: true } (who pulls the trigger this tick: the player's button), rivals: [keys] (who may
 * choose to fire), racing, spare (no rival aims at the player now) }. Returns { arsenal, events: [{ type: 'fire' | 'burst' | 'pop', ... }],
 * blasts: [{ key, outcome: 'explode' | 'flip' | 'shove', kick: { x, y, z } (m/s), spin: { x, y, z } (rad/s), by }] }.
 */
export function stepArsenal(a0, ctx) {
  // (a car whose place is no number neither fires nor is a target: its rocket would burst nowhere and move every car there is)
  const dt = ctx.dt ?? 1 / 60, cars = (ctx.cars ?? []).filter(placed), events = [], blasts = [];
  const rand = seq((a0.rand + a0.tick * 2654435761) >>> 0);
  let a = { ...a0, tick: a0.tick + 1, racingTicks: (a0.racingTicks ?? 0) + (ctx.racing ? 1 : 0), launchers: { ...a0.launchers } };
  // (launchers reload and cool)
  for (const [k, l] of Object.entries(a.launchers)) {
    const kind = ROCKET[l.kind] ?? ROCKET.player;
    let { rounds, reload } = l;
    if (rounds < l.most) { reload -= dt; if (reload <= 0) { rounds++; reload = kind.reload; } } else reload = kind.reload;
    a.launchers[k] = { ...l, rounds, reload, gap: Math.max(0, l.gap - dt) };
  }
  if (ctx.racing) {
    const byKey = new Map(cars.map((c) => [c.key, c]));
    for (const k of Object.keys(ctx.fire ?? {})) {
      const c = byKey.get(k);
      if (!c || c.loose) continue;
      const before = a.launches;
      a = fire(a, c, cars, 'player');
      if (a.launches > before) events.push({ type: 'fire', by: k, rocket: a.rockets[a.rockets.length - 1].id });
    }
    // (a rival fires now and then at a car close ahead in its sights)
    const r = ROCKET.rival, marks = ctx.spare ? cars.filter((c) => c.key !== 'player') : cars;
    // (not in the opening seconds, while the whole field is still bunched up)
    for (const k of a.racingTicks * dt >= r.after ? ctx.rivals ?? [] : []) {
      const c = byKey.get(k);
      if (!c || c.loose || c.ghost) continue;
      const l = a.launchers[k] ?? launcher('rival');
      a.launchers[k] = l;
      if (l.rounds < 1 || l.gap > 0) continue;
      const t = lockOn(c, marks, r.cone, r.range[1]);
      if (!t || Math.hypot(t.x - c.x, t.z - c.z) < r.range[0]) continue;
      // (a chance per second, so a car in its sights is not hit at once)
      if (rand() > r.chance * dt) continue;
      a = fire(a, c, marks, 'rival');
      events.push({ type: 'fire', by: k, rocket: a.rockets[a.rockets.length - 1].id, at: t.key });
    }
  }
  // (rockets fly)
  const flying = [];
  for (const r0 of a.rockets) {
    let r = { ...r0, t: r0.t + dt };
    const target = r.target && cars.find((c) => c.key === r.target && !c.ghost);
    if (target) {
      const want = Math.atan2(target.x - r.x, -(target.z - r.z)), turn = Math.max(-ROCKET.turn * dt, Math.min(ROCKET.turn * dt, wrap(want - r.heading)));
      const v = Math.hypot(r.vx, r.vz), h = r.heading + turn, f = fwd(h);
      // (and drops or climbs toward the target's middle)
      const dy = (target.y ?? 0) + (target.half?.y ?? .7) - r.y;
      r = { ...r, heading: h, vx: f.x * v, vz: f.z * v, vy: Math.max(-6, Math.min(6, dy * 3)) };
    }
    const p = { x: r.x, y: r.y, z: r.z }, q = { x: r.x + r.vx * dt, y: r.y + r.vy * dt, z: r.z + r.vz * dt };
    let hit = null, tHit = 2;
    for (const c of cars) {
      if (c.key === r.by && r.t < .3) continue; // (not its own car as it leaves)
      if (c.ghost) continue;
      if (Math.abs(c.x - p.x) > 60 || Math.abs(c.z - p.z) > 60) continue;
      const u = crosses(p, q, c);
      if (u !== null && u < tHit) { tHit = u; hit = c; }
    }
    let at = null, on = null;
    const hitAt = hit && { x: p.x + (q.x - p.x) * tHit, y: p.y + (q.y - p.y) * tHit, z: p.z + (q.z - p.z) * tHit };
    // (a wall before the car takes the rocket: no direct hit through a wall)
    const wallTo = hitAt ?? q;
    if (ctx.world && segmentBlocked(ctx.world, p.x, p.z, wallTo.x, wallTo.z, { bottom: wallTo.y - .2, top: wallTo.y + .2 })) at = lastClear(ctx.world, p, wallTo);
    else if (hit) { at = hitAt; on = hit.key; }
    else if (ctx.ground && q.y <= ctx.ground(q.x, q.z)) at = { ...q, y: ctx.ground(q.x, q.z) };
    else if (r.t >= ROCKET.life) at = q;
    if (!at) { flying.push({ ...r, ...q }); continue; }
    // (the burst: no blast near a person; confetti instead)
    const people = ctx.people?.(at) ?? [];
    if (people.some((m) => Math.hypot(m.x - at.x, m.z - at.z) < ROCKET.peopleClear)) {
      a.pops++;
      events.push({ type: 'pop', rocket: r.id, by: r.by, x: at.x, y: at.y, z: at.z });
      continue;
    }
    a.bursts++;
    events.push({ type: 'burst', rocket: r.id, by: r.by, on, x: at.x, y: at.y, z: at.z, air: r.t >= ROCKET.life && !on });
    blasts.push(...blastAt(at, cars, on, r.by, rand));
  }
  a.rockets = flying;
  return { arsenal: a, events, blasts };
}

/** The last open point of a segment that runs into a wall: where the rocket bursts. */
function lastClear(world, p, q) {
  let open = 0, shut = 1;
  for (let i = 0; i < 5; i++) {
    const u = (open + shut) / 2, y = p.y + (q.y - p.y) * u;
    if (segmentBlocked(world, p.x, p.z, p.x + (q.x - p.x) * u, p.z + (q.z - p.z) * u, { bottom: y - .2, top: y + .2 })) shut = u; else open = u;
  }
  return { x: p.x + (q.x - p.x) * open, y: p.y + (q.y - p.y) * open, z: p.z + (q.z - p.z) * open };
}

/**
 * What a burst at `at` does to the cars near it (m/s and rad/s):
 * [{ key, outcome, kick, spin, by }]. `struck`: the car it hit, which always explodes.
 */
export function blastAt(at, cars, struck = null, by = null, rand = seq(1)) {
  const out = [];
  for (const c of cars) {
    if (c.ghost) continue;
    const dx = c.x - at.x, dz = c.z - at.z, centre = Math.hypot(dx, dz);
    // (from the burst to the nearest side of the car, roughly)
    const d = Math.max(0, centre - (c.half?.x ?? .95));
    if (c.key !== struck && d > BLAST.reach) continue;
    const k = c.key === struck ? 1 : 1 - d / BLAST.reach;
    const outcome = c.key === struck || d < BLAST.explode ? 'explode' : k >= BLAST.flipFrom ? 'flip' : 'shove';
    if (outcome === 'shove' && k < .05) continue;
    const ux = centre > .2 ? dx / centre : Math.sin(c.heading + 1.2), uz = centre > .2 ? dz / centre : -Math.cos(c.heading + 1.2);
    const kind = outcome === 'explode' ? 'explode' : 'flip', s = outcome === 'shove' ? .45 : 1;
    const up = BLAST.up[kind] * (.65 + .35 * k) * s, away = BLAST.away[kind] * (.6 + .4 * k) * s;
    // (the same burst gives a heavy car less speed than a light one; BLAST is for a race car)
    const light = Math.max(.4, Math.min(1.5, BLAST.mass / (c.mass ?? BLAST.mass)));
    // (the spin: mostly a roll about the car's nose (the side the blast came from goes up), some pitch, a little yaw)
    const f = fwd(c.heading), side = Math.sign(ux * -f.z + uz * f.x) || 1, w = BLAST.spin[kind] * s * (.75 + .5 * rand());
    const roll = side * w, pitch = (rand() - .5) * w * .9, yaw = (rand() - .5) * w * .6;
    // (a roll is about the forward axis, a pitch about the right axis: world vectors)
    const rx = -f.z, rz = f.x;
    out.push({ key: c.key, outcome, by, d, struck: c.key === struck,
      kick: { x: ux * away * light, y: up * light, z: uz * away * light },
      spin: { x: (f.x * roll + rx * pitch) * light, y: yaw * light, z: (f.z * roll + rz * pitch) * light } });
  }
  return out;
}

/**
 * A blast on the player's own car. His own rocket, and any within ROCKET.spare s of the last one that threw him, only shoves
 * it: a rocket fired at the green light threw him over at 1 s, and a rival's next door again 6 s after the last (2026-12-24).
 */
export function playerBlast(b, spared) {
  if (b.outcome === 'shove' || !(spared || b.by === 'player')) return b;
  const k = Math.min(1, .45 * BLAST.up.flip / Math.max(.1, b.kick.y)), by = (v) => ({ x: v.x * k, y: v.y * k, z: v.z * k });
  return { ...b, outcome: 'shove', kick: by(b.kick), spin: by(b.spin) };
}

/** The player's launcher for the HUD: { rounds, most, reload (0 to 1 toward the next round), ready }. */
export function launcherHud(a, key = 'player') {
  const l = a.launchers[key] ?? launcher('player');
  const kind = ROCKET[l.kind] ?? ROCKET.player;
  return { rounds: l.rounds, most: l.most, reload: l.rounds >= l.most ? 1 : 1 - l.reload / kind.reload, ready: l.rounds > 0 && l.gap <= 0 };
}
