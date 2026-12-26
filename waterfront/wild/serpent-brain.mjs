// What the sea monster off Ocean Beach does. Pure: no three.js, no clock, no Math.random.
//
//   swim    it swims along the surf, its back in humps over the water
//   rise    somebody drives along the beach: the neck comes up, as high as a ten-floor house
//   play    it keeps up with the car. Every few seconds it fills its cheeks (`wind`, the warning) and spits a ball of
//           water where the car will be: brake, turn or floor it. A car near the water it strikes at with its head; a
//           miss leaves the head on the sand for a moment, and then the car may ram it
//   dive    it had enough hits, was rammed, or the player is gone: down with a splash, and quiet for a while
// It aims at the car only. Somebody on foot is looked at and nothing more.

/** The waterline of Ocean Beach: [z, x] from north to south (public/tiles/sf/boundary.json). */
export const SHORE = Object.freeze([[2550, -10560], [2820, -10580], [3010, -10515], [3310, -10545], [3490, -10525], [3640, -10470], [3750, -10420], [3950, -10475], [4060, -10405], [4270, -10455], [4400, -10382], [4600, -10385], [4830, -10295], [5000, -10240], [5200, -10255]]);
export const SEA = Object.freeze({ north: 2700, south: 4950,
  /** It swims this far out, and comes in this far past the waterline to play (m). */
  out: 60, surf: 4,
  sees: 480, loses: 640, cruise: 7, fast: 38, ahead: 270, gain: 11,
  rise: 2.6, dive: 3, rest: 45, play: 80, hits: 3,
  wind: 1.1, fly: 2.5, between: [2.6, 4.4], splash: 5.5, near: 16,
  /** Its head reaches a car this near the waterline (m); the strike's warning, its time, and how long the head lies there. */
  reach: 44, strikeWind: 1.1, strike: 0.38, lies: 2, bite: 4.6, ram: 7 });
export const PAY = Object.freeze({ dodge: 15, near: 5, ram: 100, most: 300 });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** The waterline's x at z. */
export function shoreX(z) {
  const p = SHORE;
  if (z <= p[0][0]) return p[0][1];
  for (let i = 1; i < p.length; i++) if (z <= p[i][0]) return p[i - 1][1] + ((p[i][1] - p[i - 1][1]) * (z - p[i - 1][0])) / (p[i][0] - p[i - 1][0]);
  return p.at(-1)[1];
}
/** (smoothed over 160 m: it swims a calm line) */
const line = (z) => (shoreX(z - 80) + shoreX(z - 40) + shoreX(z) + shoreX(z + 40) + shoreX(z + 80)) / 5;

export function createSerpent({ seed = 5, z = 3600 } = {}) {
  let r = seed >>> 0 || 1;
  const rand = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 4294967296; };
  const s = { mode: 'swim', t: 0, x: line(z) - SEA.out, z, v: SEA.cruise, way: 1, up: 0, rest: 0, next: 0, wind: 0, strike: null, balls: [], hits: 0, earned: 0, dodges: 0, played: 0 };
  let dry = () => false; // (somebody stands here: no water)
  const events = [], say = (type, more) => events.push({ type, ...more });
  const enter = (mode) => { s.mode = mode; s.t = 0; s.wind = 0; };
  const pay = (d) => { const got = Math.min(d, PAY.most - s.earned); s.earned += Math.max(0, got); return got; };

  function swim(dt, to, most) {
    const want = clamp((to - s.z) * 0.8, -most, most);
    s.v += clamp(want - s.v, -SEA.gain * dt, SEA.gain * dt);
    s.z = clamp(s.z + s.v * dt, SEA.north, SEA.south);
    if (Math.abs(s.v) > 1) s.way = Math.sign(s.v);
    const x = line(s.z) - SEA.out + (SEA.out + SEA.surf) * s.up;
    s.x += clamp(x - s.x, -30 * dt, 30 * dt);
  }
  function dive(why) { say('dive', { why, dollars: Math.round(s.earned), dodges: s.dodges }); s.earned = 0; s.strike = null; s.rest = SEA.rest; enter('dive'); }

  /** One step; p as in trex-brain.mjs; people(x, z): somebody on foot stands there, so no water goes there. Events: rise, roar, wind, spit, land { x, z, hit }, dodge, coil, strike, bitten, missed, rammed, kick, dive. */
  function step(dt, p, people = () => false) {
    events.length = 0; dry = people;
    s.t += dt; s.rest = Math.max(0, s.rest - dt);
    const d = p ? Math.hypot(p.x - s.x, p.z - s.z) : Infinity, along = p && p.z > SEA.north - 60 && p.z < SEA.south + 60;
    if (s.mode === 'swim') {
      s.up = Math.max(0, s.up - dt);
      if (s.z >= SEA.south - 30) s.way = -1; else if (s.z <= SEA.north + 30) s.way = 1;
      // (it stays off the part of the beach where somebody is)
      const to = p && d < 900 ? clamp(p.z + ahead(p) + s.way * 60, SEA.north, SEA.south) : s.z + s.way * 60;
      if (p && d < 900 && Math.abs(to - s.z) < 12) s.way = -s.way;
      swim(dt, to, d < 900 && Math.abs(s.z - (p?.z ?? 0)) > 200 ? SEA.fast : SEA.cruise);
      if (p?.free && along && d < SEA.sees && s.rest <= 0) { enter('rise'); s.hits = s.dodges = s.played = s.earned = 0; say('rise'); }
    } else if (s.mode === 'rise') {
      s.up = Math.min(1, s.t / SEA.rise);
      swim(dt, clamp((p ?? s).z + ahead(p), SEA.north, SEA.south), SEA.fast);
      if (s.t - dt < 1.5 && s.t >= 1.5) say('roar');
      if (s.t >= SEA.rise) { enter('play'); s.next = 1.4; }
    } else if (s.mode === 'play') play(dt, p, d, along);
    else if (s.mode === 'dive') {
      s.up = Math.max(0, 1 - s.t / SEA.dive);
      swim(dt, s.z + s.way * 20, SEA.cruise);
      if (s.t >= SEA.dive) enter('swim');
    }
    balls(dt, p);
    return events;
  }

  /** From the road it is far off to the side: it swims so far ahead of the car that its driver has it in the picture. */
  function ahead(p) {
    if (!p) return 0;
    const south = -Math.cos(p.heading), off = clamp((p.x - shoreX(p.z) - SEA.reach) / 120, 0, 1);
    return Math.abs(south) < 0.35 ? 0 : Math.sign(south) * Math.min(1, (Math.abs(south) - 0.35) * 2.5) * SEA.ahead * off;
  }
  function play(dt, p, d, along) {
    s.played += dt;
    if (!p?.free || !along || d > SEA.loses) { if (!s.strike) return dive('away'); }
    const lead = p ? clamp(-Math.cos(p.heading) * p.speed, -30, 30) : 0;
    if (s.strike) return strike(dt, p);
    swim(dt, clamp((p?.z ?? s.z) + lead * 0.9 + ahead(p), SEA.north, SEA.south), SEA.fast);
    if (!p.car) return; // (it only looks)
    if (s.wind > 0) {
      s.wind -= dt;
      if (s.wind <= 0) {
        const k = 0.72 + 0.4 * rand(), v = Math.max(0, p.speed);
        const to = { x: p.x + Math.sin(p.heading) * v * SEA.fly * k, z: p.z - Math.cos(p.heading) * v * SEA.fly * k };
        if (dry(to.x, to.z)) { s.next = 0.8; return; }
        s.balls.push({ t: 0, to }); say('spit', { to });
        s.next = SEA.between[0] + rand() * (SEA.between[1] - SEA.between[0]);
      }
      return;
    }
    if (s.hits >= SEA.hits || s.played > SEA.play) { if (!s.balls.length) dive(s.hits >= SEA.hits ? 'fun' : 'time'); return; }
    s.next -= dt;
    if (s.next > 0) return;
    if (p.x < shoreX(p.z) + SEA.reach && Math.abs(p.z - s.z) < 40) { s.strike = { phase: 'coil', t: 0, x: p.x, z: p.z }; say('coil'); } else { s.wind = SEA.wind; say('wind'); }
  }

  function strike(dt, p) {
    const k = s.strike;
    k.t += dt;
    if (k.phase === 'coil') {
      // (it follows the car until just before it comes down)
      if (p && k.t < SEA.strikeWind - 0.45) { const v = p.speed * 0.55; k.x = p.x + Math.sin(p.heading) * v; k.z = p.z - Math.cos(p.heading) * v; }
      k.x = Math.min(k.x, shoreX(k.z) + SEA.reach);
      if (k.t >= SEA.strikeWind) { k.phase = 'down'; k.t = 0; say('strike'); }
    } else if (k.phase === 'down' && k.t >= SEA.strike) {
      const off = p?.car ? Math.hypot(p.x - k.x, p.z - k.z) : Infinity;
      k.phase = 'lies'; k.t = 0; say('thud', { x: k.x, z: k.z });
      if (off < SEA.bite) { s.hits++; say('kick', { x: 13, z: (p.z - k.z) * 0.8, up: 6, roll: 2.4, hold: 0.5 }); say('bitten'); } else if (off < 40) { s.dodges++; pay(PAY.dodge); say('missed'); }
      k.can = off >= SEA.bite;
    } else if (k.phase === 'lies') {
      if (k.can && p?.car && Math.hypot(p.x - k.x, p.z - k.z) < SEA.bite && Math.abs(p.speed) > SEA.ram) {
        pay(PAY.ram); say('rammed'); say('kick', { x: 4, z: 0, up: 1.5, roll: 0, hold: 0.35 }); s.strike = null; return dive('rammed');
      }
      if (k.t > SEA.lies) { s.strike = null; s.next = 2; }
    }
  }

  function balls(dt, p) {
    for (const b of s.balls) {
      b.t += dt;
      if (b.t < SEA.fly) continue;
      const off = p?.car ? Math.hypot(p.x - b.to.x, p.z - b.to.z) : Infinity, hit = off < SEA.splash && p.free;
      say('land', { x: b.to.x, z: b.to.z, hit });
      if (hit) { s.hits++; const n = off || 1; say('kick', { x: ((p.x - b.to.x) / n) * 6 + 2, z: ((p.z - b.to.z) / n) * 6, up: 5.2, roll: (rand() < 0.5 ? -1 : 1) * 1.6, hold: 0.75 }); } else if (off < SEA.near * 2.5 && p.speed > 3) { s.dodges++; pay(off < SEA.near ? PAY.dodge : PAY.near); say('dodge', { close: off < SEA.near, dodges: s.dodges }); }
    }
    s.balls = s.balls.filter((b) => b.t < SEA.fly);
  }
  return { state: s, step };
}
