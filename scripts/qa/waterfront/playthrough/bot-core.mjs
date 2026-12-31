// The playthrough bot's pure parts: the driver (a pursuit of the path ahead with a speed plan from its
// bends), the gamepad it presses, and the watchdog that says when a car is stuck. No DOM, no game
// object: the page script (page.js) hands these the game's state and reads their answers. The same
// source runs in Node for the spec (bot-core.spec-node.mjs) and, with its `export`s taken off, in the
// page (session.mjs builds the init script).

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * How well a bot drives. `top` m/s on a straight street, `raceTop` in a race, `lat` m/s^2 of side grip it
 * dares in a bend, `brake` m/s^2 it plans its braking at, `react` sim ticks between its looks at the road,
 * `wobble` rad of steering error that comes and goes, `passes`: goes round a slower car, `patience` s it waits
 * in a queue of standing traffic before it pulls out round it, `rockets`: fires at a rival ahead.
 */
export const SKILLS = Object.freeze({
  // A first-time player: slow, late to react, wobbly.
  novice: Object.freeze({ top: 13, raceTop: 24, lat: 3.2, brake: 3.0, react: 12, wobble: .05, passes: false, drift: false, boost: false, rockets: false, patience: 20 }),
  // Most players.
  average: Object.freeze({ top: 16, raceTop: 31, lat: 5.0, brake: 4.5, react: 8, wobble: .025, passes: true, drift: false, boost: true, rockets: true, patience: 7 }),
  // Somebody who plays driving games.
  expert: Object.freeze({ top: 20, raceTop: 44, lat: 7.5, brake: 6.5, react: 4, wobble: 0, passes: true, drift: true, boost: true, rockets: true, patience: 1.5 }),
});

/** A seeded random number source: mulberry32. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A skill a little off its profile, so two bots of one profile do not drive the same line: +-`spread`. */
export function varySkill(skill, random, spread = .12) {
  const k = () => 1 + (random() * 2 - 1) * spread;
  return { ...skill, top: skill.top * k(), raceTop: skill.raceTop * k(), lat: skill.lat * k(), brake: skill.brake * k() };
}

/**
 * The speed the path ahead allows: the slowest bend within `reach` m, reached at the planned braking.
 * `path(d)` is the pose { x, z, heading } d metres ahead. The look reaches as far as the driver needs to stop
 * from `top` (an expert in a race car that does 98 mph needs 170 m).
 */
export function speedPlan(path, top, lat, brake, reach = Math.max(130, top * top / (2 * brake) + 20)) {
  let limit = top;
  for (let d = 6; d <= reach; d += d < 40 ? 6 : 12) {
    const a = path(d - 7), b = path(d + 7);
    if (!a || !b) break;
    const k = Math.abs(wrap(b.heading - a.heading)) / 14; // curvature, 1/m
    if (k < 8e-4) continue;
    const corner = Math.sqrt(lat / k);
    limit = Math.min(limit, Math.sqrt(corner * corner + 2 * brake * Math.max(0, d - 8)));
  }
  return limit;
}

/**
 * One look at the road and what the driver does about it.
 * car: { x, z, heading, speed, lateral, yawRate }. path(d): the pose d metres ahead on what the car follows.
 * skill: a SKILLS entry. opt: { top (speed cap now), offset (m to the right of the path to aim at), stop
 * ({ x, z, heading, along (m to it on the path, when the path is known that far) } to pull up at, or null),
 * noise (rad added to the aim), turn (how much harder than the first car this one turns: the driver moves the wheel that
 * much less, or the car weaves; waterfront/race/tune.mjs PLAYER_DRIVE) }.
 * Returns { throttle 0..1, brake 0..1, reverse 0..1, steer -1..1, arrived, limit (m/s), aim ({ x, z } steered at) }.
 */
export function driveInput(car, path, skill, opt = {}) {
  const v = Math.hypot(car.speed, car.lateral ?? 0);
  const top = Math.min(opt.top ?? skill.top, skill.top * 4);
  let limit = speedPlan(path, top, skill.lat, skill.brake);
  const look = clamp(6 + .55 * v, 6, 26);
  // (far off the path, after an overshot turn or a reset: aim back at the path first, not at a point down it,
  // which takes the car across the corner between, over the curb and into the parked cars there)
  const at0 = path(0), off = at0 ? Math.hypot(at0.x - car.x, at0.z - car.z) : 0;
  let aim = path(Math.max(0, look - Math.max(0, off - OFF_PATH_M + 2)));
  // (coming back onto the path at an angle, from a side street or after an overshot turn: slow for the turn onto
  // it as for a street corner of that angle; the path's own bends, which speedPlan reads, do not have this one)
  if (at0 && off > 3) {
    const turn = Math.abs(wrap(at0.heading - car.heading));
    if (turn > .5) {
      const corner = Math.sqrt(skill.lat * 8 * (Math.PI / 2) / turn);
      limit = Math.min(limit, Math.sqrt(corner * corner + 2 * skill.brake * .6 * Math.max(0, off - 3)));
    }
  }
  const offset = opt.offset ?? 0;
  if (aim && offset) aim = { ...aim, x: aim.x + Math.cos(aim.heading) * offset, z: aim.z + Math.sin(aim.heading) * offset };
  let arrived = false, reverse = 0;
  const stop = opt.stop ?? null;
  if (stop) {
    const dx = stop.x - car.x, dz = stop.z - car.z, dist = Math.hypot(dx, dz);
    // (ahead of the car's nose, along the stop's own direction)
    const along = dx * Math.sin(stop.heading) - dz * Math.cos(stop.heading);
    const remaining = Number.isFinite(stop.along) ? stop.along : along;
    // (with the metres to it on the path, a stop that the path comes to later, round a block or back after a
    // U-turn, is not near while the car passes it on the way: the daily shift's beacon on California St is on the
    // far side of the street as the route first goes by, and the bot stood on the brakes there, backed into the
    // parked cars, and never went round the block. Without them, the stop is near when the car is.)
    const near = Number.isFinite(stop.along) ? remaining < look + 10 : remaining < look + 10 || dist < look + 10;
    // (the car's nose the stop's way: a car that faces the other way has the stop in front of it, not behind)
    const sameWay = Math.cos(wrap(car.heading - stop.heading)) > 0;
    if (near) {
      // Near: aim at the stop itself, come down to a walk, and stand on it.
      if (dist > 2.2) aim = { x: stop.x, z: stop.z, heading: stop.heading };
      limit = Math.min(limit, Math.sqrt(2 * 2.2 * Math.max(0, dist - 1.4)) + (dist > 4 ? 1 : 0));
      if (along < -5 && dist > 4 && sameWay) {
        // Gone past: back up to it.
        reverse = Math.abs(car.speed) > 2 && car.speed > 0 ? 0 : .5;
        limit = 0;
      } else if (dist < 3.2 || (along < 1.5 && dist < 7)) { limit = 0; arrived = Math.abs(car.speed) < .7; }
    } else if (remaining < 90) limit = Math.min(limit, Math.sqrt(2 * skill.brake * .6 * Math.max(0, remaining - look)) + 6);
  }
  let steer = 0;
  if (aim) {
    const bearing = Math.atan2(aim.x - car.x, -(aim.z - car.z));
    let error = wrap(bearing - car.heading + (opt.noise ?? 0));
    if (reverse) error = wrap(bearing - car.heading - Math.PI) * -1;
    steer = clamp((error * (1.9 + .1 * v) - (car.yawRate ?? 0) * .24) / (opt.turn ?? 1), -1, 1);
    if (Math.abs(error) > .9 && !reverse) limit = Math.min(limit, 5);
  }
  const over = car.speed - limit;
  const throttle = reverse || limit === 0 || over > 0 ? 0 : clamp(-over * .6 + .08, 0, 1); // (no gas under the brake at a stop)
  const brake = reverse ? (car.speed > 1 ? 1 : 0) : limit === 0 ? 1 : over > .8 ? clamp(over * .3, 0, 1) : 0;
  return { throttle, brake, reverse, steer, arrived, limit, aim: aim && { x: aim.x, z: aim.z } };
}

/**
 * The things near the car in the path's own frame. `path(d)`: the pose d metres ahead on what the car follows
 * (d = 0: beside the car). things: [{ x, z, heading, speed, r (half width), len (half length) }]. Each comes
 * back with `along` (m ahead on the path), `lat` (m right of it), `half` and `len` (its half size across and
 * along the path, from how it is turned), `va` and `vl` (its speed along the path and to the right), `same`
 * (it points the way the path goes).
 */
export function alongPath(path, things, reach, step = 3) {
  const poses = [];
  for (let d = -6; d <= reach + step; d += step) {
    const p = path(d);
    if (!p) break;
    poses.push({ d, x: p.x, z: p.z, heading: p.heading, sin: Math.sin(p.heading), cos: Math.cos(p.heading) });
  }
  const out = [];
  for (const o of things) {
    let best = null, bestD = Infinity;
    for (const p of poses) { const dd = (o.x - p.x) ** 2 + (o.z - p.z) ** 2; if (dd < bestD) { bestD = dd; best = p; } }
    if (!best) continue;
    const dx = o.x - best.x, dz = o.z - best.z, turn = (o.heading ?? best.heading) - best.heading;
    const c = Math.cos(turn), sn = Math.sin(turn), w = o.r ?? 1, l = o.len ?? 2.3, speed = o.speed ?? 0;
    out.push({ ...o, along: best.d + dx * best.sin - dz * best.cos, lat: dx * best.cos + dz * best.sin,
      half: Math.abs(c) * w + Math.abs(sn) * l, len: Math.abs(c) * l + Math.abs(sn) * w, va: speed * c, vl: speed * sn, same: c > .5 });
  }
  return out;
}

/**
 * Where to drive among the things on the road (alongPath's list), as a driver who looks ahead does it:
 * to the side of a parked car in the lane, not into a car that comes the other way, behind a car that goes
 * the same way (or round it, with `passes`), and not across the front of one that crosses.
 * car: { speed }. opt: { base (the offset the driver wants, m right of the path), now (the offset it drives at),
 * carLat (where the car is), min, max (the offsets the street has room for), top (m/s), brake (m/s^2), passes,
 * half (the car's half width), len (its half length), margin (m kept to a thing's side), reach (m: how far
 * ahead a standing thing counts; give alongPath 45 m more than this, for the ones that come the other way) }.
 * A thing with `queue: true` is one the driver waits behind (a queue at a light): no way round it is taken.
 * A thing with `push` (m/s) moves when a car runs into it (a burnt-out car in a race): with no way round it the
 * driver goes on at that speed, where the least of it is in his line.
 * Returns { offset, cap (the speed the things allow), free (a clear way was found), why, lead (the thing that
 * sets the speed, or null) }.
 */
export function planAround(car, things, opt = {}) {
  const v = Math.max(0, car.speed);
  const half = opt.half ?? 1, own = opt.len ?? 2.3, margin = opt.margin ?? .55;
  const base = opt.base ?? 0, now = opt.now ?? base, carLat = opt.carLat ?? now;
  const min = Math.min(opt.min ?? -4, base), max = Math.max(opt.max ?? 2, base);
  const reach = opt.reach ?? clamp(14 + 2.4 * v, 16, 70), brake = opt.brake ?? 4.5, top = opt.top ?? 99;
  const walls = [], leads = [], crossers = [];
  for (const t of things) {
    if (t.along < -(t.len + own + 1)) continue;
    const sp = Math.hypot(t.va, t.vl);
    // (a thing that comes the other way counts by the seconds until it is here, however far it is now)
    if (sp >= .6 && t.va < -.5 * sp) { if (t.along > 0 && (t.along - t.len - own) / (v - t.va) < 4.5) walls.push(t); continue; }
    if (t.along > reach) continue;
    if (sp < .6) walls.push(t);
    else if (t.va > .5 * sp) { if (t.along > 0) leads.push(t); } // goes the same way
    else crossers.push(t);
  }
  const width = (t) => (t.queue ? Infinity : t.half + half + margin);
  // (a slower car the same way that the car is coming up to: with `passes` the driver looks for a way round it)
  const slow = opt.passes ? leads.filter((t) => t.va < Math.min(top, Math.max(v, 6)) - 2 && t.along - t.len - own < 6 + v * 2.5) : [];
  const solid = walls.concat(slow);
  const first = (c, list) => {
    let b = null;
    for (const t of list) if (Math.abs(t.lat - c) < width(t) && t.along + t.len > -own && (!b || t.along < b.along)) b = t;
    return b;
  };
  // (the room up to a thing that comes the other way is the way to where the two meet)
  const roomTo = (t) => (t.along - t.len - own) * (t.va < -.3 ? v / (v - t.va) : 1);
  let pick = null;
  const consider = (c) => {
    const b = first(c, solid), room = b ? roomTo(b) : Infinity, far = room + (b?.push ? 40 : 0); // (it gives way: no wall)
    const cost = Math.abs(c - base) + .35 * Math.abs(c - now) + (b?.push ? 3 * (width(b) - Math.abs(b.lat - c)) : 0);
    const better = !pick ? true
      : far === Infinity ? pick.far !== Infinity || cost < pick.cost - 1e-9
      : pick.far !== Infinity && (far > pick.far + .5 || (Math.abs(far - pick.far) <= .5 && cost < pick.cost - 1e-9));
    if (better) pick = { c, room, far, cost, block: b };
  };
  // (the lane and the last offset only inside the bounds: a road that narrows must not keep an old offset in the
  // parked row or across the middle, CodeRabbit on PR 249)
  const inside = (c) => Math.min(max, Math.max(min, c));
  consider(inside(base));
  consider(inside(now));
  for (let c = Math.ceil(min * 2) / 2; c <= max + 1e-6; c += .5) consider(c);
  // (and just clear of each thing's sides: the half-metre steps miss a way past that is only a little wider than
  // the car, as past the taxi in the middle of a street 7.8 m wide)
  for (const t of solid) for (const c of [t.lat - width(t) - .05, t.lat + width(t) + .05]) if (c >= min && c <= max) consider(c);
  let cap = top, lead = null, why = null;
  if (pick.room !== Infinity) {
    // No way round within reach: come up behind the first thing in the way, and stand there (or follow it).
    const b = pick.block, dist = pick.room - 2.5, its = Math.max(0, b.va);
    cap = Math.min(top, Math.max(b.push ?? 0, dist <= 0 ? its : its + Math.sqrt(2 * brake * .7 * dist)));
    lead = b; why = b.queue ? 'in a queue' : b.push ? 'pushing' : 'no way round';
  } else {
    // A way round: be across before the thing that stands in the car's present line.
    const near = first(carLat, solid);
    if (near && Math.abs(pick.c - carLat) > .3) {
      const dist = near.along - near.len - own, time = .7 + .45 * Math.abs(pick.c - carLat);
      cap = Math.min(cap, Math.max(2.5, dist / time));
      lead = near; why = 'going round';
    }
  }
  // A car the same way that is not passed: follow it at a gap.
  for (const t of leads) {
    if (Math.abs(t.lat - pick.c) >= width(t)) continue;
    const follow = Math.max(t.push ?? 0, t.va + (t.along - t.len - own - (2.5 + .5 * v)) * .7);
    if (follow < cap) { cap = follow; lead = t; why = 'following'; }
  }
  // A thing that crosses the car's line: let it go first.
  for (const t of crossers) {
    if (t.along < 0 || t.push) continue;
    const w = width(t) + .6, a = (pick.c - w - t.lat) / t.vl, b = (pick.c + w - t.lat) / t.vl;
    const t1 = Math.max(0, Math.min(a, b)), t2 = Math.max(a, b); // the seconds from now it is in the car's line
    if (t2 < 0 || t1 > 4) continue;
    const far = t.along + t.va * t1;
    if (v * t1 > far + t.len + own + 1) continue; // the car is past before it comes
    const front = far - t.len - own - 1.5;
    const allow = front <= 0 ? 0 : front / Math.max(t2, .4);
    if (allow < cap) { cap = Math.max(0, allow); lead = t; why = 'giving way'; }
  }
  return { offset: pick.c, cap: Math.max(0, cap), free: pick.room === Infinity, why,
    lead: lead && { id: lead.id ?? null, kind: lead.kind ?? null, along: +lead.along.toFixed(1), lat: +lead.lat.toFixed(1), speed: +lead.va.toFixed(1) } };
}

/** A car this far (m) from its path is off it: back from an overshot turn or a reset (nosePlan, driveInput). */
export const OFF_PATH_M = 10;

/**
 * What stands in the way when the car is far off its path (it overshot a turn, it is on a sidewalk or in the
 * parked row): the path's frame says nothing then about what is round the car (a parked car beside it shows
 * up 20 m to the side of the path, in the car's line there), so only what is in front of its own nose counts,
 * and driveInput aims it back at the path. The car comes up behind a thing in its line and follows or waits
 * for it; a parked car it creeps up to (`creep` m/s), so that it touches it, stands and backs off round it as
 * when it is stuck, and does not stand behind it until a jam is called. A person who keeps standing there it creeps
 * up to as well, once the driver has waited (`creepPeople`): people step out of the way of a slow car, and a rider
 * who waits for this one stands in front of it as long as it stands. car: { x, z, heading, speed }.
 * things: othersNear's { x, z, heading, speed, r (half width), len (half length), kind } in the world.
 * opt: { top, brake, half, len, margin, creep, creepPeople }. Returns planAround's { offset, cap, free, why, lead }.
 */
export function nosePlan(car, things, opt = {}) {
  const half = opt.half ?? 1, own = opt.len ?? 2.3, margin = opt.margin ?? .55, brake = opt.brake ?? 4.5, top = opt.top ?? 99;
  const creep = opt.creep ?? 1.6;
  const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
  let cap = top, lead = null;
  for (const t of things) {
    const dx = t.x - car.x, dz = t.z - car.z, along = dx * fx + dz * fz, lat = dx * -fz + dz * fx;
    const turn = (t.heading ?? car.heading) - car.heading, c = Math.cos(turn), sn = Math.sin(turn), w = t.r ?? 1, l = t.len ?? 2.3;
    const across = Math.abs(c) * w + Math.abs(sn) * l, deep = Math.abs(c) * l + Math.abs(sn) * w; // (its half size across and along the nose)
    if (along + deep < 0 || Math.abs(lat) > across + half + margin) continue; // (behind the nose, or beside its line)
    const its = Math.max(0, (t.speed ?? 0) * c), room = along - deep - own - 2.5; // (stands 2.5 m short, as planAround)
    let allow = its + (room <= 0 ? 0 : Math.sqrt(2 * brake * .7 * room));
    if ((t.kind === 'parked' || t.kind === 'kerb' || (t.kind === 'person' && opt.creepPeople)) && allow < creep) allow = creep;
    if (t.push && allow < t.push) allow = t.push; // (planAround: it moves when a car runs into it)
    if (allow < cap) { cap = allow; lead = { t, along, lat, its }; }
  }
  return { offset: 0, cap: Math.max(0, cap), free: !lead, why: lead ? 'in the way back' : 'back to the path',
    lead: lead && { id: lead.t.id ?? null, kind: lead.t.kind ?? null, along: +lead.along.toFixed(1), lat: +lead.lat.toFixed(1), speed: +lead.its.toFixed(1) } };
}

/**
 * The rival a driver fires a rocket at: ahead of his nose, `near` to `far` m away and within `cone` rad of it (a player
 * waits until the rival is in the middle of the picture), the nearest of them; null when there is none.
 * c: { x, z, heading }; rivals: [{ key, x, z }] still in the race.
 */
export function rocketTarget(c, rivals, { near = 24, far = 60, cone = .1 } = {}) {
  let best = null, bestAt = Infinity;
  for (const r of rivals) {
    const dx = r.x - c.x, dz = r.z - c.z, d = Math.hypot(dx, dz);
    if (d < near || d > far || d >= bestAt || Math.abs(wrap(Math.atan2(dx, -dz) - c.heading)) > cone) continue;
    best = r; bestAt = d;
  }
  return best;
}

/**
 * The controller's button for what a player wants (standard mapping; the game's own table: waterfront/pad-buttons.mjs, the owner's
 * buttons of 2026-12-25). Every robot presses these, so a new layout is one change here. `pad-bindings` reads the help screen instead.
 */
export const HAND = Object.freeze({ boost: 0, jump: 0, choose: 0, drift: 1, close: 1, fare: 2, door: 3, rocket: 3, other: 3, fireCar: 4, handbrake: 5,
  brake: 6, gas: 7, fireFoot: 7, race: 8, menu: 9, lookBack: 10, horn: 11, run: 11, route: 12, gunKind: 12, gunAway: 13, chapter: 13, gunBefore: 14, gun: 15 });

/**
 * The gamepad for a driver's input, as main.js manualInput reads a pad (0.1 dead zone on the stick, RT gas, LT
 * brake then reverse, RB handbrake, A the boost) or, with `race`, as race/input.mjs raceKeys reads it (stick dead zone .1 to
 * .95 with a 1.5 response, triggers with a .05 dead zone, LT brake, B drift, A boost, Y a rocket).
 * `speed` is the car's speed along its nose, below 0 when it rolls backwards.
 * Returns { axes: [steer, 0, 0, 0], buttons: { index: value } }.
 */
export function padFor(input, race = false, speed = 0) {
  const s = clamp(input.steer ?? 0, -1, 1);
  if (race) {
    const axis = s === 0 ? 0 : Math.sign(s) * (.1 + .85 * Math.pow(Math.abs(s), 2 / 3));
    const trig = (x) => (x > 0 ? .05 + .95 * clamp(x, 0, 1) : 0);
    // (LT held at a standstill for 0.3 s is reverse, until LT lets go: a wanted reverse holds it; a wanted stop lets
    // go below a crawl, and the gas stops a car that rolls backwards)
    const lt = input.reverse ? trig(input.reverse) : input.brake > 0 && speed > .6 ? trig(input.brake) : 0;
    const gas = !input.reverse && input.brake > 0 && speed < -.6 ? input.brake : input.throttle ?? 0;
    return { axes: [axis, 0, 0, 0], buttons: { [HAND.boost]: input.boost ? 1 : 0, [HAND.drift]: input.drift ? 1 : 0, [HAND.rocket]: input.rocket ? 1 : 0, [HAND.brake]: lt, [HAND.gas]: lt ? 0 : trig(gas) } };
  }
  const axis = s === 0 ? 0 : Math.sign(s) * (.1 + .9 * Math.abs(s));
  // LT is the signed pedal: it brakes a car that rolls forward and then reverses it. To stand still, and to stop a car
  // that rolls backwards, the bot pulls the handbrake. (Between two looks a braked car begins to reverse: the bot took
  // that for a rolling car, held LT, and backed down the street at 34 mph.)
  const rolling = speed > .5;
  const lt = input.reverse ? clamp(input.reverse, 0, 1) : input.brake > 0 && rolling ? clamp(input.brake, 0, 1) : 0;
  const handbrake = !input.reverse && input.brake > 0 && !rolling ? 1 : 0;
  // (A is the taxi's boost: more pull at full gas, as Shift on the keys; main.js)
  const kickdown = input.kickdown && !lt && (input.throttle ?? 0) > 0 ? 1 : 0;
  return { axes: [axis, 0, 0, 0], buttons: { [HAND.boost]: kickdown, [HAND.handbrake]: handbrake, [HAND.brake]: lt, [HAND.gas]: lt ? 0 : clamp(input.throttle ?? 0, 0, 1) } };
}

/**
 * The stuck watch: a car that is asked to go and does not. step(state, { want (the driver asks for speed),
 * speed, x, z, dt }) returns { state, event }: event 'stuck' once the car has stood (under `still` m/s) for
 * `after` s while asked to go, and has not moved `free` m from where that began.
 */
export function createStuck() { return { t: 0, x: 0, z: 0, fired: false }; }
export function stepStuck(state, { want, speed, x, z, dt }, { after = 1.5, still = .8, free = 2.5 } = {}) {
  if (!want || Math.abs(speed) > still) return { state: { t: 0, x, z, fired: false }, event: null };
  if (state.t === 0) state = { ...state, x, z };
  if (Math.hypot(x - state.x, z - state.z) > free) return { state: { t: 0, x, z, fired: false }, event: null };
  const t = state.t + dt;
  if (t >= after && !state.fired) return { state: { ...state, t, fired: true }, event: 'stuck' };
  return { state: { ...state, t }, event: null };
}

/**
 * The progress watch: something that must keep growing (metres along a route, a course) and does not.
 * step(state, value, dt, held) returns { state, event }: event 'no-progress' when `value` has not grown by
 * `step` in `within` seconds that were not `held` (a red light, a rider boarding, the menu).
 */
export function createProgress() { return { best: -Infinity, t: 0, fired: false }; }
export function stepProgress(state, value, dt, held = false, { step = 12, within = 45 } = {}) {
  if (!Number.isFinite(value)) return { state, event: null };
  if (value > state.best + step || value < state.best - 200) return { state: { best: value, t: 0, fired: false }, event: null };
  if (held) return { state, event: null };
  const t = state.t + dt;
  if (t >= within && !state.fired) return { state: { ...state, t, fired: true }, event: 'no-progress' };
  return { state: { ...state, t }, event: null };
}

/**
 * A shift's total when the game says it in a short note and not on a card (waterfront/sticky/index.js endShift:
 * the taxi moves, a fare is ahead, or Ride along drives): "Shift total $43.20" over "3 fares · New best!".
 * Returns { cents, fares } (fares null when the note does not say), or null for any other note.
 */
export function shiftTotal(title, line = '') {
  const money = /^Shift total \$([\d,]+(?:\.\d+)?)$/.exec(String(title).trim());
  if (!money) return null;
  const fares = /^(\d+) fares?\b/.exec(String(line).trim());
  return { cents: Math.round(Number(money[1].replaceAll(',', '')) * 100), fares: fares ? Number(fares[1]) : null };
}

// (each game loop books its pay on the meter under its own id: `gig:dmngts:2`, `rank:3`, `streets:district:marina:25`; the browser
//  tests have the same list, LOOP_LINE, and a unit test compares the two)
const LOOP_PAY = /^(rank|gig|flow|streets|relic|relic-set|request|happening|regular|lost|grip|viewer|angel|cold|pitch|discovery|humbled|mixer|bigtip):/;
/**
 * The meter without what the game's loops pay while the player drives (a new rank, a gig, flow tips, new streets, a rider's
 * request ...), so that a check of a fare's or a race's money still holds when one of them pays at the same time.
 * earnings: the game's { cents, rides, recent: { booking id: cents } }. `seen` (a Map) keeps the loops' bookings, because
 * `recent` holds only the last 128. Returns the earnings with `cents` without the loops, `total` (the wallet as the game
 * shows it) and `loops` (what they paid).
 */
export function withoutLoopPay(earnings, seen) {
  if (!earnings) return earnings;
  for (const [id, cents] of Object.entries(earnings.recent ?? {})) if (LOOP_PAY.test(id)) seen.set(id, cents);
  let loops = 0;
  for (const cents of seen.values()) loops += cents;
  return { ...earnings, cents: earnings.cents - loops, total: earnings.cents, loops };
}

/**
 * A press of a pad button. The game reads the pad at each step of its clock, but a card and a menu read it once a frame, after
 * the frame's steps. So a press lasts for `polls` reads and for one whole frame of the game at least: a shorter one came and went
 * between two looks of the results card ("A on the results card did not start the race again"). `frame`: the frames so far.
 */
export const pressFor = (polls, frame) => ({ left: polls, frame });
/** One more read of the pad: is the button still down? `counts` false: the game runs on the real clock, without counted frames. */
export function pressHeld(press, frame, counts = true) {
  press.left--;
  return press.left >= 0 || (counts && frame < press.frame + 2);
}
