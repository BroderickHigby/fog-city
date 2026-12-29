// What the silly things of one place do. Pure: no three.js, no clock, no Math.random.
//
// Garden gnomes of glazed clay (they are hollow, they bounce, they get up and complain), balloons, and a small hot air
// balloon with a gnome on its rope. Nothing here is a person, nothing stops the car, and nothing is broken for good.
//
//   march      gnomes in step along the curb        tower   six of them on each other's heads: three, two, one
//   ring       seven around a toadstool             crossing  a row of them that takes its time over the street
//   bunch      one with too many balloons           arch    an arch of balloons over the street
//   rope       a hot air balloon over the street with a gnome on its rope
//
// An item is { kind, x, y, z, yaw, tip, roll, size, tone, hide }: gnome, stool, balloon, string, basket, envelope, flame.
// `car` everywhere is { x, y, z, heading, speed, mine }.

export const GNOME = Object.freeze({ tall: 1.3, r: 0.36, fall: 12.5, bounce: 0.46, hop: 2.3, run: 2.7, lie: 1.1, most: 24 });
/** Their size against the model (1.05 m): to be seen from the wheel. */
const BIG = 1.24;
/** The player's car, half its width and length (m). */
const HALF = Object.freeze({ w: 1.02, l: 2.35 });
const TAU = Math.PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Where (x, z) is seen from the car: `f` metres ahead of its middle, `r` to its right. */
function seenFrom(car, x, z) { const s = Math.sin(car.heading), c = Math.cos(car.heading), dx = x - car.x, dz = z - car.z; return { f: dx * s - dz * c, r: dx * c + dz * s }; }
/** Seconds until the car is at (x, z), if it goes on as it does and comes within `side` metres of it; else Infinity. */
export function comesIn(car, x, z, side = 2.4) {
  const q = seenFrom(car, x, z), v = car.speed, f = v >= 0 ? q.f : -q.f;
  if (Math.abs(v) < 1.5 || f < -HALF.l || Math.abs(q.r) > side + Math.max(0, f) * 0.06) return Infinity;
  return Math.max(0, f - HALF.l) / Math.abs(v);
}
/** How many gnomes each kind of place has: what the city's count of gnomes adds up (index.js, issue 723). */
export const GNOMES_IN = Object.freeze({ march: 6, crossing: 6, tower: 6, ring: 7, bunch: 1, arch: 0, rope: 1 });
/**
 * What of each shape may touch the ground (shapes.js, at size 1, feet at 0): rings [r, y] around its upright axis, and
 * points [x, y, z]. A thing on its side lies on these, never through the road (owner, 2026-12-29: "the mushroom
 * shouldn't go through the ground").
 */
const HULL = Object.freeze({
  // (rings by heights of 8 cm, each as wide as the widest point in it, at the bottom and the top of its band; the arms a box)
  gnome: [[0.23, -0.01], [0.23, 0.08], [0.22, 0.09], [0.22, 0.16], [0.21, 0.18], [0.21, 0.21], [0.29, 0.25], [0.29, 0.38], [0.22, 0.43], [0.22, 0.48], [0.28, 0.48], [0.28, 0.56], [0.25, 0.56], [0.25, 0.64],
    [0.23, 0.64], [0.23, 0.72], [0.22, 0.72], [0.22, 0.8], [0.14, 0.8], [0.14, 0.86], [0.11, 0.95], [0.1, 1.04], [0.1, 1.08], ...[-1, 1].flatMap((s) => [0.28, 0.44].flatMap((x) => [0.36, 0.62].flatMap((y) => [-0.1, 0.03].map((z) => [s * x, y, z]))))],
  stool: [[0.21, 0], [0.18, 0.11], [0.14, 0.34], [0.63, 0.52], [0.64, 0.56], [0.64, 0.72], [0.62, 0.73], [0.62, 0.8], [0.58, 0.8], [0.58, 0.88], [0.52, 0.88], [0.52, 0.96], [0.29, 0.96], [0.29, 0.99]],
});
/** How high above the ground its feet must be so that, tipped and rolled as the stage draws it, none of it is under (m). */
export function rest(kind, tip = 0, roll = 0, size = 1) {
  const h = HULL[kind];
  if (!h || (!tip && !roll)) return 0;
  // (the stage turns it by Euler(-tip, -yaw, roll, 'YXZ'): its height is (x sin roll + y cos roll) cos tip + z sin tip)
  const ct = Math.cos(tip), st = Math.sin(tip), cr = Math.cos(roll), sr = Math.sin(roll), w = Math.hypot(sr * ct, st);
  let low = 0;
  for (const p of h) low = Math.min(low, p.length === 2 ? p[1] * cr * ct - p[0] * w : (p[0] * sr + p[1] * cr) * ct + p[2] * st);
  return -low * size;
}
const touches = (car, o, r) => { if (Math.abs(o.y - car.y) > 1.7) return null; const q = seenFrom(car, o.x, o.z); return Math.abs(q.r) < HALF.w + r && Math.abs(q.f) < HALF.l + r ? q : null; };

/**
 * spot: spots.mjs near(). at: how far to the side of the street's middle it stands (m, + is right of its direction).
 * floor(x, z): the ground. blocked(x, z): a wall or water there.
 */
export function createTroupe(spot, { at = 0, floor = () => 0, blocked = () => false } = {}) {
  let r = Math.floor(spot.h * 4294967295) >>> 0 || 7;
  const rand = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 4294967296; };
  const events = [], say = (type, o, more) => events.push({ type, x: o.x, y: o.y, z: o.z, ...more });
  const { dx, dz } = spot, nx = -dz, nz = dx, base = Math.atan2(dx, -dz); // (n: to the right of the street's direction)
  const place = (a, off) => ({ x: spot.x + dx * a + nx * off, z: spot.z + dz * a + nz * off });
  const items = [], gnomes = [], balloons = [], strings = [];
  const s = { kind: spot.kind, t: rand() * 9, alarm: 0, mode: 'play', since: 0, hits: 0, popped: 0, paid: false, still: false, x: spot.x, z: spot.z };
  const add = (kind, o) => { const it = { kind, x: 0, y: 0, z: 0, yaw: 0, tip: 0, roll: 0, size: 1, tone: 0, hide: false, ...o }; items.push(it); return it; };
  function gnome(a, off, o = {}) {
    const p = place(a, off), g = add('gnome', { ...p, y: floor(p.x, p.z), yaw: base, tone: gnomes.length + Math.floor(spot.h * 5), size: BIG * (0.92 + 0.2 * rand()), mode: 'play', t: 0, vx: 0, vy: 0, vz: 0, va: 0, vb: 0, a, off, up: 0, beat: rand(), nerve: 0.08 + 0.62 * rand(), way: rand() < 0.5 ? -1 : 1, bounces: 0, ...o });
    gnomes.push(g); return g;
  }
  const balloon = (o) => { const b = add('balloon', { tone: balloons.length * 3 + Math.floor(spot.h * 9), size: 0.95 + 0.25 * rand(), mode: 'tied', vx: 0, vy: 0, vz: 0, sway: rand() * TAU, ...o }); balloons.push(b); return b; };

  // ---------------------------------------------------------------- the cast
  let stool = null, holder = null, ship = null;
  const span = spot.width / 2 + 0.7;
  if (spot.kind === 'march') for (let i = 0; i < 6; i++) gnome(-3.75 + i * 1.5, at);
  else if (spot.kind === 'crossing') for (let i = 0; i < 6; i++) gnome((i - 2.5) * 1.15, -span);
  else if (spot.kind === 'tower') {
    for (const [n, row] of [[3, 0], [2, 1], [1, 2]]) for (let i = 0; i < n; i++) gnome((i - (n - 1) / 2) * 0.96, at, { size: BIG, row, up: row * GNOME.tall * 0.8 });
  } else if (spot.kind === 'ring') {
    const p = place(0, at); stool = add('stool', { ...p, y: floor(p.x, p.z), size: 1, mode: 'play', vx: 0, vy: 0, vz: 0, va: 0, vb: 0, bounces: 0, t: 0 });
    for (let i = 0; i < 7; i++) gnome(0, at, { turn: (i / 7) * TAU });
  } else if (spot.kind === 'bunch') {
    holder = gnome(0, at, { size: BIG * 1.08 });
    for (let i = 0; i < 9; i++) { const a = i * 2.4, k = i === 0 ? 0 : 0.45 + 0.32 * (i % 3); balloon({ ox: Math.sin(a) * k, oz: Math.cos(a) * k, oy: 2.95 + 0.42 * ((i * 5) % 4) - k * 0.35 }); strings.push(add('string', { of: balloons[i] })); }
  } else if (spot.kind === 'arch') {
    // (as many to a metre of the legs as of the top)
    const rise = 6.4, high = (u) => rise * (1 - Math.abs(u) ** 3.2), way = [0];
    for (let i = 1; i <= 200; i++) way.push(way[i - 1] + Math.hypot(span / 100, high(i / 100 - 1) - high((i - 1) / 100 - 1)));
    const n = Math.round(way[200] / 0.56);
    for (let i = 0, k = 0; i <= n; i++) { while (k < 200 && way[k] < (way[200] * i) / n - 1e-9) k++; const u = k / 100 - 1, p = place(0, u * span), y = high(u); balloon({ ...p, base: y, u, size: 1.5 + 0.18 * (i % 2), tone: i }); }
    const y0 = Math.min(floor(balloons[0].x, balloons[0].z), floor(balloons[n].x, balloons[n].z)), mid = floor(spot.x, spot.z);
    for (const b of balloons) { b.y = b.home = Math.max(mid, y0) + 0.45 + b.base; b.hx = b.x; b.hz = b.z; }
  } else if (spot.kind === 'rope') {
    const p = place(0, at), y = floor(p.x, p.z);
    ship = { x: p.x, z: p.z, y: y + 8.6, hx: p.x, hz: p.z, hy: y + 8.6, vx: 0, vy: 0, vz: 0, mode: 'hang', t: 0, puff: 0, flame: 0 };
    ship.basket = add('basket', { x: p.x, y: ship.y, z: p.z, yaw: base }); ship.envelope = add('envelope', { x: p.x, y: ship.y, z: p.z, tone: Math.floor(spot.h * 97) }); ship.fire = add('flame', { hide: true });
    ship.pilot = add('gnome', { tone: 1, size: 1 }); ship.rope = add('string', {}); holder = gnome(0, at, { size: BIG, mode: 'rope' });
  }
  const home = { gnomes: gnomes.length, balloons: balloons.length };

  // ---------------------------------------------------------------- what they do
  /** Hit by a car, or by what stood under them going away. */
  function throwIt(g, vx, vy, vz) { const n = Math.hypot(vx, vz), k = n > GNOME.most ? GNOME.most / n : 1; g.mode = 'fly'; g.t = 0; g.bounces = 0; g.vx = vx * k; g.vz = vz * k; g.vy = Math.min(10.5, vy); g.va = (rand() - 0.5) * 16; g.vb = 5 + rand() * 9; }
  function struck(g, car, q) {
    const v = car.speed, sin = Math.sin(car.heading), cos = Math.cos(car.heading), side = (q.r >= 0 ? 1 : -1) * (0.6 + rand() * (1.2 + Math.abs(v) * 0.14)), f = v * (0.85 + 0.4 * rand());
    throwIt(g, sin * f + cos * side, 2.6 + Math.abs(v) * (0.2 + 0.16 * rand()), -cos * f + sin * side);
    // (out of the bumper at once)
    if (car.mine) { s.hits++; knocked(g); }
    say('bonk', g, { mine: car.mine, v: Math.abs(v), of: g.kind });
  }
  /** The leap out of the way: to the side the car is not on. */
  function leap(g, car, far) {
    const q = seenFrom(car, g.x, g.z), wrong = car.mine && rand() < 0.35, side = (q.r >= 0 ? 1 : -1) * (wrong ? -1 : 1), v = far ? 4.6 : GNOME.run * (0.7 + 0.6 * rand());
    g.mode = 'flee'; g.t = 0; g.vx = Math.cos(car.heading) * side * v; g.vz = Math.sin(car.heading) * side * v; g.vy = far ? 3.6 : GNOME.hop + rand(); g.y += 0.02; g.long = far ? 0.8 : 1.1 + rand() * 0.8;
  }
  /** The first time the player knocks this gnome: one more for the count. */
  function knocked(g) { if (g.kind !== 'gnome' || g.knocked) return; g.knocked = true; say('gnome', g, { n: gnomes.indexOf(g) }); }
  function pop(b) { if (b.hide) return; b.hide = true; s.popped++; say('pop', b, { tone: b.tone }); }
  const loose = (b, vx = 0, vz = 0) => { b.mode = 'loose'; b.vx = vx * (0.2 + 0.25 * rand()) + (rand() - 0.5) * 2; b.vz = vz * (0.2 + 0.25 * rand()) + (rand() - 0.5) * 2; b.vy = 1.4 + rand() * 1.8; };

  /** Falling, bouncing, getting up, complaining, going back. */
  function tumble(g, dt) {
    g.t += dt;
    if (g.mode === 'fly') {
      g.vy -= GNOME.fall * dt;
      let x = g.x + g.vx * dt, z = g.z + g.vz * dt;
      if (blocked(x, z)) { g.vx *= -0.45; g.vz *= -0.45; x = g.x; z = g.z; say('clink', g, { v: 3 }); }
      g.x = x; g.z = z; g.y += g.vy * dt; g.tip += g.vb * dt; g.roll += g.va * dt;
      const y = floor(g.x, g.z) + rest(g.kind, g.tip, g.roll, g.size);
      if (g.y < y) g.y = y;
      if (g.y <= y && g.vy < 0) {
        g.bounces++;
        if (g.vy < -1.6 && g.bounces < 6) { say('clink', g, { v: -g.vy }); g.vy *= -GNOME.bounce; g.vx *= 0.68; g.vz *= 0.68; g.va *= 0.7; g.vb = Math.hypot(g.vx, g.vz) * 1.4 + 1; }
        else { g.mode = 'lie'; g.t = 0; g.vx = g.vy = g.vz = 0; g.tip = wrap(g.tip); g.roll = wrap(g.roll); }
      }
    } else if (g.mode === 'lie') {
      // (settles on its side)
      // (a gnome flat on its side; the toadstool on the rim of its cap and its foot, the stalk up in the air)
      const side = g.kind === 'stool' ? 0.89 : 1.45, want = g.tip >= 0 ? side : -side; g.tip += (want - g.tip) * Math.min(1, dt * 10); g.roll += (0 - g.roll) * Math.min(1, dt * 10);
      g.y = floor(g.x, g.z) + rest(g.kind, g.tip, g.roll, g.size);
      if (g.t > GNOME.lie + g.nerve && g.kind === 'gnome') { g.mode = 'rise'; g.t = 0; g.vy = 3.4; say('grumble', g); }
    } else if (g.mode === 'rise') {
      g.vy -= GNOME.fall * dt; g.y += g.vy * dt; g.tip += (0 - g.tip) * Math.min(1, dt * 9); g.roll += (0 - g.roll) * Math.min(1, dt * 9);
      const y = floor(g.x, g.z) + rest(g.kind, g.tip, g.roll, g.size); if (g.y < y) g.y = y; if (g.y <= y && g.vy < 0) { g.y = y; g.mode = 'cross'; g.t = 0; g.tip = g.roll = 0; }
    } else if (g.mode === 'cross') { // three angry jumps at whoever did it
      g.y = floor(g.x, g.z) + Math.abs(Math.sin(g.t * 9)) * 0.32; g.roll = Math.sin(g.t * 18) * 0.12;
      if (g.t > 1.4) { g.mode = 'back'; g.t = 0; g.roll = 0; }
    }
  }
  function hopAlong(g, tx, tz, v, dt) {
    const x = tx - g.x, z = tz - g.z, d = Math.hypot(x, z);
    g.beat = (g.beat + dt * 2.6) % 1;
    if (d > 0.05) { const k = Math.min(d, v * dt) / d; if (!blocked(g.x + x * k, g.z + z * k)) { g.x += x * k; g.z += z * k; } g.yaw += wrap(Math.atan2(x, -z) - g.yaw) * Math.min(1, dt * 9); }
    g.y = floor(g.x, g.z) + Math.abs(Math.sin(g.beat * Math.PI)) * 0.16; g.roll = Math.sin(g.beat * TAU) * 0.14;
    return d;
  }
  /** Where this one belongs now, when nobody disturbs it. */
  function part(g, i, dt) {
    const t = s.t;
    if (s.kind === 'march') { // up and down the curb: ten steps, and about turn
      const lap = 9, u = (t / 14) % 1, k = u < 0.5 ? u * 2 : 2 - u * 2, a = g.a + (k - 0.5) * lap, p = place(a, g.off), beat = t * 2.1;
      g.yaw += wrap(base + (u < 0.5 ? 0 : Math.PI) - g.yaw) * Math.min(1, dt * 6);
      return { ...p, up: Math.abs(Math.sin(beat * Math.PI)) * 0.13, roll: Math.sin(beat * Math.PI) * 0.13, tip: 0 };
    }
    if (s.kind === 'crossing') {
      // (one behind the other over the street: the first is half way when the last sets off)
      const walk = clamp((s.walk ?? 0) - i * 1.1, 0, span * 2), p = place(g.a, g.off + walk), beat = t * 2 + i * 0.5, go = s.walking && walk > 0 && walk < span * 2 ? 1 : 0.3;
      g.yaw += wrap(base + Math.PI / 2 - g.yaw) * Math.min(1, dt * 6);
      return { ...p, up: Math.abs(Math.sin(beat * Math.PI)) * 0.14 * go, roll: Math.sin(beat * Math.PI) * 0.14 * go, tip: 0 };
    }
    if (s.kind === 'ring') {
      const a = g.turn + t * (0.55 + 2.2 * s.alarm), p = place(Math.cos(a) * 1.75, at + Math.sin(a) * 1.75), beat = t * (1.7 + 2 * s.alarm) + i;
      g.yaw = Math.atan2(spotX() - p.x, -(spotZ() - p.z));
      return { ...p, up: Math.abs(Math.sin(beat * Math.PI)) * 0.24, roll: Math.sin(beat * Math.PI) * 0.1, tip: 0 };
    }
    if (s.kind === 'tower') {
      const p = place(g.a, g.off), w = (0.02 + 0.13 * s.alarm) * Math.sin(t * (1.6 + 8 * s.alarm)), k = g.up;
      g.yaw += wrap(base + (s.face ?? 0) - g.yaw) * Math.min(1, dt * 4);
      return { x: p.x + nx * w * k, z: p.z + nz * w * k, up: k + (s.alarm > 0.2 ? Math.abs(Math.sin(t * 11 + i)) * 0.05 : 0), roll: w, tip: 0 };
    }
    const p = place(g.a, g.off), beat = t * (1.3 + 3 * s.alarm);
    return { ...p, up: Math.abs(Math.sin(beat * Math.PI)) * (0.05 + 0.25 * s.alarm), roll: Math.sin(beat * Math.PI) * 0.08, tip: 0 };
  }
  const mid = place(0, at), spotX = () => mid.x, spotZ = () => mid.z;

  /** One step. cars: everything on wheels near by; free: the player may play (else they only live there). */
  function step(dt, cars = [], { free: may = true } = {}) {
    events.length = 0; s.t += dt; s.since += dt;
    const mine = cars.find((c) => c.mine) ?? null;
    const reach = mine ? comesIn(mine, mid.x, mid.z, s.kind === 'arch' || s.kind === 'crossing' ? spot.width / 2 + 1 : 4) : Infinity;
    const was = s.alarm;
    s.alarm += ((reach < 1.9 ? 1 : 0) - s.alarm) * Math.min(1, dt * (reach < 1.9 ? 7 : 1.5));
    if (was < 0.3 && s.alarm >= 0.3) { s.alarmed = (s.alarmed ?? 0) + 1; say('alarm', { x: mid.x, y: floor(mid.x, mid.z), z: mid.z }, { kind: s.kind }); }
    if (s.kind === 'crossing') {
      // (they set off when somebody comes, with the worst timing there is, and stop dead in the middle when they see how fast)
      const d = mine ? Math.hypot(mine.x - spot.x, mine.z - spot.z) : Infinity;
      if (!s.walking && !s.over && d < 120 && may) s.walking = true;
      if (s.walking && s.alarm < 0.5) { const walk = s.walk ?? 0, eta = mine && reach < 12 ? reach - 1.5 : 0; s.walk = walk + dt * (eta > 0 && walk < span + 2.7 ? clamp((span + 2.7 - walk) / eta, 0.7, 3) : 1.75); if (s.walk > span * 2 + 7) { s.walking = false; s.over = true; } }
    }
    if (s.kind === 'tower' && mine) s.face = wrap(Math.atan2(mine.x - mid.x, -(mine.z - mid.z)) - base);
    gnomes.forEach((g, i) => {
      if (g.mode === 'gone' || g.mode === 'rope' || g.mode === 'sail') return;
      if (g.mode === 'fly' || g.mode === 'lie' || g.mode === 'rise' || g.mode === 'cross') { tumble(g, dt); if (g.mode !== 'fly') { const c = mine && Math.abs(mine.speed) > 3 ? touches(mine, g, GNOME.r) : null; if (c) struck(g, mine, c); } return; }
      for (const car of cars) {
        if (Math.abs(car.speed) > 1.2) { const q = touches(car, g, GNOME.r); if (q && (car.mine || g.mode !== 'flee')) { if (car.mine && g === holder) { sail(car); return; } if (car.mine) { struck(g, car, q); return; } leap(g, car, true); return; } }
        if (g.mode === 'flee' || s.kind === 'tower' || g === holder) continue;
        // (for the traffic they are always in time; for the player they make up their minds a little late)
        if (comesIn(car, g.x, g.z, 1.7) < (car.mine ? g.nerve : 1.3)) { leap(g, car, !car.mine); say('eek', g); return; }
      }
      if (g.mode === 'flee') {
        g.t += dt; g.vy -= GNOME.fall * dt;
        const x = g.x + g.vx * dt, z = g.z + g.vz * dt; if (!blocked(x, z)) { g.x = x; g.z = z; }
        g.y += g.vy * dt; g.yaw += wrap(Math.atan2(g.vx, -g.vz) - g.yaw) * Math.min(1, dt * 14); g.roll = Math.sin(g.t * 22) * 0.2;
        const y = floor(g.x, g.z) + rest(g.kind, g.tip, g.roll, g.size); if (g.y <= y) { g.y = y; g.vy = GNOME.hop; if (g.t > g.long) { g.mode = 'cross'; g.t = 0.5; } }
        return;
      }
      const p = part(g, i, dt);
      if (g.mode === 'back') { // home on foot; too far away it makes itself at home there
        const d = Math.hypot(p.x - g.x, p.z - g.z);
        if (d > 22 || s.kind === 'tower' || s.kind === 'crossing') { g.y = floor(g.x, g.z) + Math.abs(Math.sin(s.t * 3 + i)) * 0.06; g.roll = Math.sin(s.t * 3 + i) * 0.06; return; }
        if (hopAlong(g, p.x, p.z, 2.6, dt) < 0.25) g.mode = 'play';
        return;
      }
      g.x = p.x; g.z = p.z; g.y = floor(p.x, p.z) + p.up; g.roll = p.roll; g.tip = p.tip;
    });
    if (s.kind === 'tower' && !s.fell && gnomes.some((g) => g.row === 0 && g.mode !== 'play')) {
      s.fell = true; say('crash', { x: mid.x, y: floor(mid.x, mid.z) + 1, z: mid.z });
      const v = mine ? mine.speed * 0.35 : 0, hx = mine ? Math.sin(mine.heading) : 0, hz = mine ? -Math.cos(mine.heading) : 0;
      for (const g of gnomes) if (g.mode === 'play') { throwIt(g, hx * v + (rand() - 0.5) * 3, 2 + rand() * 2.5, hz * v + (rand() - 0.5) * 3); if (mine) { s.hits++; knocked(g); } }
    }
    if (stool) { if (stool.mode === 'play') { stool.tip = 0; const q = mine && Math.abs(mine.speed) > 1.2 ? touches(mine, stool, 0.42) : null; if (q) struck(stool, mine, q); } else if (stool.mode === 'fly' || stool.mode === 'lie') tumble(stool, dt); }
    if (s.kind === 'bunch') bunch(dt); else if (s.kind === 'arch') arch(dt, mine); else if (ship) fly(dt, mine);
    const all = s.kind === 'tower' ? s.fell && s.hits >= 6 : s.kind === 'ring' || s.kind === 'march' || s.kind === 'crossing' ? s.hits >= 3 : false;
    if (all && !s.paid) { s.paid = true; say('score', { x: mid.x, y: floor(mid.x, mid.z), z: mid.z }, { dollars: s.kind === 'tower' ? 25 : 15 }); }
    return events;
  }
  // --- the one with too many balloons: a push, and they carry it off
  function sail(car) {
    const g = holder; g.mode = 'sail'; g.t = 0; g.vx = Math.sin(car.heading) * car.speed * 0.45; g.vz = -Math.cos(car.heading) * car.speed * 0.45; g.vy = 3.4;
    s.hits++; knocked(g); for (let i = 0; i < 3; i++) pop(balloons[i * 3]);
    say('bonk', g, { mine: true, v: Math.abs(car.speed), of: 'gnome' }); say('sail', g);
    if (!s.paid) { s.paid = true; say('score', g, { dollars: 10 }); }
  }
  function bunch(dt) {
    const g = holder;
    if (g.mode === 'sail') {
      g.t += dt; const k = Math.exp(-dt * 0.9); g.vx = g.vx * k + 1.2 * dt; g.vz = g.vz * k + 0.4 * dt; g.vy += (4.2 - g.vy) * Math.min(1, dt * 1.2);
      const x = g.x + g.vx * dt, z = g.z + g.vz * dt; if (blocked(x, z) && g.y < floor(x, z) + 14) { g.vx *= -0.4; g.vz *= -0.4; } else { g.x = x; g.z = z; }
      g.y += g.vy * dt; g.roll = Math.sin(g.t * 3.1) * 0.5; g.tip = Math.sin(g.t * 2.3) * 0.4; g.yaw += dt * 1.1;
      if (g.t > 26) { g.mode = 'gone'; g.hide = true; for (const b of balloons) b.hide = true; }
    }
    const lean = clamp(Math.hypot(g.vx, g.vz) * 0.05, 0, 0.6), n = Math.hypot(g.vx, g.vz) || 1, bob = s.t * (1.4 + 4 * s.alarm);
    balloons.forEach((b, i) => {
      const w = 0.12 + 0.2 * s.alarm;
      b.x = g.x + b.ox + Math.sin(bob + b.sway) * w - (g.vx / n) * lean * b.oy; b.z = g.z + b.oz + Math.cos(bob * 0.8 + b.sway) * w - (g.vz / n) * lean * b.oy; b.y = g.y + b.oy + Math.sin(bob * 1.3 + b.sway) * 0.05;
      const c = strings[i]; c.hide = b.hide; c.from = { x: g.x + Math.cos(g.yaw) * 0.42, y: g.y + 0.72, z: g.z + Math.sin(g.yaw) * 0.42 }; c.to = { x: b.x, y: b.y - 0.42 * b.size, z: b.z };
    });
  }
  // --- the arch: it shivers when you come, and what the roof touches goes off
  function arch(dt, mine) {
    if (mine && !s.through) {
      const q = seenFrom({ x: spot.x, z: spot.z, heading: base }, mine.x, mine.z), side = Math.sign(q.f) || 1;
      if (s.side && side !== s.side && Math.abs(q.r) < span && Math.abs(q.f) < 12 && Math.abs(mine.speed) > 1.2) {
        s.through = true; s.hits++; const vx = Math.sin(mine.heading) * mine.speed, vz = -Math.cos(mine.heading) * mine.speed;
        for (const b of balloons) { const near = Math.abs(b.u * span - q.r); b.fuse = near < 3.4 ? 0.02 + near * 0.05 + rand() * 0.1 : rand() < 0.3 ? 0.3 + rand() * 1.2 : Infinity; loose(b, vx, vz); }
        say('confetti', { x: mine.x, y: mine.y + 3.5, z: mine.z }, { vx, vz }); s.paid = true; say('score', { x: spot.x, y: 0, z: spot.z }, { dollars: 10 });
      }
      s.side = side;
    }
    for (const b of balloons) {
      if (b.hide) continue;
      if (b.mode === 'tied') { const w = (0.05 + 0.3 * s.alarm) * (b.base / 6.4), a = s.t * (1.2 + 5 * s.alarm) + b.u * 3; b.x = b.hx + dx * Math.sin(a) * w; b.z = b.hz + dz * Math.sin(a) * w; b.y = b.home + Math.sin(a * 1.3) * w * 0.3; } else free(b, dt);
    }
  }
  function free(b, dt) {
    if (b.fuse !== undefined) { b.fuse -= dt; if (b.fuse <= 0) { pop(b); return; } }
    b.t = (b.t ?? 0) + dt; const k = Math.exp(-dt * 1.1); b.vx = b.vx * k + 1.1 * dt; b.vz = b.vz * k + 0.4 * dt; b.vy += (3.8 - b.vy) * Math.min(1, dt);
    b.x += (b.vx + Math.sin(s.t * 2 + b.sway) * 0.5) * dt; b.z += b.vz * dt; b.y += b.vy * dt;
    if (b.t > 24) b.hide = true;
  }
  // --- the hot air balloon on its rope
  function fly(dt, mine) {
    const g = holder; ship.t += dt; ship.flame = Math.max(0, ship.flame - dt);
    if (ship.mode === 'hang') {
      if (s.alarm > 0.5 && !ship.scared) { ship.scared = true; ship.flame = 0.9; say('burn', ship); }
      if (s.alarm < 0.1) ship.scared = false;
      const q = mine && Math.abs(mine.speed) > 1.2 ? touches(mine, { x: g.x, y: g.y, z: g.z }, 0.7) : null;
      if (q) { ship.mode = 'tow'; ship.t = 0; ship.flame = 1.6; s.hits++; knocked(g); say('grab', g, { mine: true }); say('burn', ship); if (!s.paid) { s.paid = true; say('score', g, { dollars: 20 }); } }
    }
    if (ship.mode === 'tow') {
      if (!mine || ship.t > 2.6) { ship.mode = 'free'; ship.t = 0; ship.flame = 1.4; ship.vy = 5; say('burn', ship); say('eek', g); }
      else { const k = 9; ship.vx += ((mine.x - ship.x) * k - ship.vx * 2.4) * dt; ship.vz += ((mine.z - ship.z) * k - ship.vz * 2.4) * dt; ship.vy += ((mine.y + 7.6 - ship.y) * 5 - ship.vy * 2) * dt; }
    } else if (ship.mode === 'free') { const d = Math.exp(-dt * 0.8); ship.vx = ship.vx * d + 0.9 * dt; ship.vz = ship.vz * d + 0.3 * dt; ship.vy += ((ship.t < 14 ? 3.2 : 1.2) - ship.vy) * Math.min(1, dt * 0.8); if (ship.t % 5 < dt) { ship.flame = 0.8; say('burn', ship); } }
    else { const lift = s.alarm * 0.35; ship.vx += ((ship.hx + Math.sin(s.t * 0.5) * 0.5 - ship.x) * 2 - ship.vx * 1.6) * dt; ship.vz += ((ship.hz + Math.cos(s.t * 0.41) * 0.5 - ship.z) * 2 - ship.vz * 1.6) * dt; ship.vy += ((ship.hy + Math.sin(s.t * 0.7) * 0.25 + lift - ship.y) * 3 - ship.vy * 2) * dt; }
    const v = Math.hypot(ship.vx, ship.vz); if (v > 30) { ship.vx *= 30 / v; ship.vz *= 30 / v; }
    ship.x += ship.vx * dt; ship.y += ship.vy * dt; ship.z += ship.vz * dt;
    const a = clamp(ship.vx * 0.03, -0.4, 0.4), b = clamp(ship.vz * 0.03, -0.4, 0.4), e = ship.envelope, k = ship.basket;
    Object.assign(k, { x: ship.x, y: ship.y, z: ship.z }); Object.assign(e, { x: ship.x - a * 2, y: ship.y, z: ship.z - b * 2, leanX: a, leanZ: b });
    Object.assign(ship.pilot, { x: ship.x, y: ship.y + 0.35 + Math.abs(Math.sin(s.t * (2 + 6 * s.alarm))) * 0.1, z: ship.z, yaw: mine ? Math.atan2(mine.x - ship.x, -(mine.z - ship.z)) : 0 });
    Object.assign(ship.fire, { x: ship.x, y: ship.y + 2.1, z: ship.z, hide: ship.flame <= 0, size: 0.8 + 0.4 * Math.sin(s.t * 40) });
    if (ship.mode === 'tow' && mine) { const f = -0.4; g.x = mine.x + Math.sin(mine.heading) * f; g.z = mine.z - Math.cos(mine.heading) * f; g.y = mine.y + 1.45 + Math.abs(Math.sin(s.t * 13)) * 0.2; g.roll = Math.sin(s.t * 17) * 0.3; }
    else { const l = 8.35, u = s.t * 1.5, w = 0.35 + 0.35 * s.alarm + (ship.mode === 'free' ? 1.5 : 0); g.x = ship.x + Math.sin(u) * w; g.z = ship.z + Math.cos(u * 0.8) * w * 0.6; g.y = Math.max(ship.y - l, ship.mode === 'hang' ? floor(g.x, g.z) + 0.25 : -1e9); g.roll = Math.sin(u) * 0.3; g.yaw = u * 0.6; }
    ship.rope.from = { x: ship.x, y: ship.y + 0.1, z: ship.z }; ship.rope.to = { x: g.x, y: g.y + 1.2, z: g.z }; ship.rope.thick = 2.2;
    if (ship.y > floor(ship.x, ship.z) + 95) for (const i of [k, e, ship.fire, ship.pilot, ship.rope, g]) i.hide = true;
  }
  return { state: s, spot, items, gnomes, balloons, ship, stool, step, home, mid };
}
/** The points of the ground that a place needs free: circles { x, z, r }. */
export function needs(spot, at) {
  const nx = -spot.dz, nz = spot.dx, p = (a, off, r) => ({ x: spot.x + spot.dx * a + nx * off, z: spot.z + spot.dz * a + nz * off, r });
  if (spot.kind === 'march') return [-8, -4, 0, 4, 8].map((a) => p(a, at, 0.7));
  if (spot.kind === 'crossing') return [...[-1, 1].flatMap((k) => [-2.6, 0, 2.6].map((a) => p(a, k * (spot.width / 2 + 0.7), 0.6))), p(0, 0, 0.6)];
  if (spot.kind === 'arch') return [p(0, -spot.width / 2 - 0.7, 0.7), p(0, spot.width / 2 + 0.7, 0.7)];
  if (spot.kind === 'ring') return [p(0, at, 2.3)];
  if (spot.kind === 'tower') return [p(0, at, 1.6)];
  return [p(0, at, 0.9)];
}
/** Where beside the street's middle it can stand: the curb of its side, the other curb, the middle. */
export function sides(spot) {
  const w = spot.width / 2;
  if (spot.kind === 'crossing' || spot.kind === 'arch') return [0];
  if (spot.kind === 'rope') return [spot.side * w * 0.45, -spot.side * w * 0.45];
  const off = w - (spot.kind === 'ring' ? 2.3 : 1.4);
  return [spot.side * off, -spot.side * off, ...(spot.kind === 'ring' ? [] : [0])];
}
