// The runs on the real city (the world the game builds: prepareWorld): the pickups and drops are on a curb by a
// drivable street of their name, dry, clear of buildings and in their district; then whole runs, driven by a simple
// driver along real routes through the real districts: a brisk drive earns an A, a slow one or long stops a C or worse,
// and a driver who only does what the card says does well. And the judge: points, grades, pay, XP, repeats, the lines.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { circleBlocked, groundWater } from '../../src/sim/world.ts';
import { prepareWorld } from '../world.mjs';
import { createNavigator } from '../playground/waypoint.mjs';
import { climate, createBreeze, districtAt } from './climate.mjs';
import { weatherLift } from './thermal.mjs';
import {
  BUMP_FLASH_S, CEO_CALLS, EVENTS, FIRST_JOLT_S, FLASH_S, GRADES, JOLT_EVERY_S, JOLT_S, LATE_S, PAY, REACH_M, REPEAT, RUNS, RUN_IDS, XP, bumpLine, buyId, endRun, eventLine, eventOf, flashLine, gameDay, gradeOf, orderLine, overLine, payId, repeatShare, runSeconds,
  sfDay, shownTemp, slicePrice, startRun, stepRun, timeLeft,
} from './runs.mjs';

const source = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { world, roads } = prepareWorld(source('world.colliders.bin'), JSON.parse(source('roads.json')), JSON.parse(source('boundary.json')));
const districts = JSON.parse(source('districts.json')).districts;
const nav = createNavigator(roads);
const breeze = createBreeze(roads);
const OFF_ROAD = new Set(['stairs', 'path', 'footway']);

/** The nearest drivable edge of street `name` to (x, z): { d (from its middle line), w (its width) }. */
function curbOf(name, x, z) {
  let best = null;
  for (const e of roads.edges) {
    if (e.name !== name || OFF_ROAD.has(e.kind)) continue;
    for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i];
      const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz;
      let t = L ? ((x - ax) * dx + (z - az) * dz) / L : 0; t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
      if (!best || d < best.d) best = { d, w: Number(e.widthM) || 10 };
    }
  }
  return best;
}

test('each pickup and drop: the stop on the street, the mark on its curb, dry, clear and in its district', () => {
  for (const r of Object.values(RUNS)) {
    for (const p of [r.pickup, r.drop]) {
      const what = r.id + ' ' + p.name;
      const stop = curbOf(p.street, p.x, p.z), mark = curbOf(p.street, p.mark.x, p.mark.z);
      assert.ok(stop && stop.d < stop.w / 2, what + ': the stop is on ' + p.street + ' (' + stop?.d.toFixed(1) + ' m from its middle)');
      assert.ok(mark.d > mark.w / 2 && mark.d < mark.w / 2 + 5, what + ': the mark is on the curb (' + mark.d.toFixed(1) + ' m, width ' + mark.w + ')');
      assert.ok(Math.hypot(p.mark.x - p.x, p.mark.z - p.z) < 8, what + ': the mark is by the stop');
      for (const q of [p, p.mark]) {
        assert.equal(groundWater(world, q.x, q.z), false, what + ' is dry');
        assert.equal(districtAt(districts, q.x, q.z), p.district, what + ' is in ' + p.district);
      }
      assert.equal(circleBlocked(world, p.x, p.z, 1.5), false, what + ': the stop is clear');
      assert.equal(circleBlocked(world, p.mark.x, p.mark.z, 0.5), false, what + ': the mark is clear');
    }
    // (the drop is a drive away, and the cab can get there)
    const way = nav.route({ x: r.pickup.x, z: r.pickup.z }, { x: r.drop.x, z: r.drop.z });
    assert.ok(way && way.points.length > 10, r.id + ': a route');
  }
  const d = RUNS.dough, b = RUNS.bricks;
  assert.ok(Math.hypot(d.drop.x - d.pickup.x, d.drop.z - d.pickup.z) > 3000, 'the Wharf to South Park');
  // (each run is a few minutes: the way there in the par time is 25 to 35 mph on average, stops included)
  for (const r of Object.values(RUNS)) {
    const mps = nav.route({ x: r.pickup.x, z: r.pickup.z }, { x: r.drop.x, z: r.drop.z }).length / r.par;
    assert.ok(r.par <= 360 && mps > 11 && mps < 15.7, r.id + ': ' + mps.toFixed(1) + ' m/s in ' + r.par + ' s');
  }
  assert.ok(Math.hypot(b.drop.x - b.pickup.x, b.drop.z - b.pickup.z) > 2000, 'Pier 30-32 to Pier 70');
  assert.ok(REACH_M >= 12 && REACH_M <= 20);
});

// ---------------------------------------------------------------- whole runs on real routes
function path(points) {
  const pts = [];
  for (let i = 1; i < points.length; i++) {
    const r = nav.route({ x: points[i - 1][0], z: points[i - 1][1] }, { x: points[i][0], z: points[i][1] });
    assert.ok(r, 'a route ' + i);
    pts.push(...r.points);
  }
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, length: cum.at(-1) };
}
const at = (p) => [p.x, p.z];
const ROUTES = {
  // the dough the way the game's line goes
  dough: path([at(RUNS.dough.pickup), at(RUNS.dough.drop)]),
  // the chips the way the game's line goes, and inland through Mission Bay and Potrero
  bricks: path([at(RUNS.bricks.pickup), at(RUNS.bricks.drop)]),
  bricksInland: path([at(RUNS.bricks.pickup), [-300, 2300], [-200, 3300], at(RUNS.bricks.drop)]),
};

/**
 * Drive run `id` along `route` with a simple driver: up to `cruise` m/s (3 m/s² up, `brake` m/s² down), 7 m/s through
 * sharp turns, a stop of `stopS` s every `stopEvery` m (lights); with `orders`, the speed the card's line asks for.
 * Steps of 6 ticks; the climate of the real district
 * and the breeze of the real street at each step. Returns endRun's result (or the ruined one).
 */
function drive(id, route, weather, { cruise = 15, stopEvery = 450, stopS = 7, brake = 5, orders = false, serial = 1 } = {}) {
  const s = startRun(id, { serial });
  const TK = 6, dt = TK / 60, cl = {}, env = {};
  let d = 0, v = 0, i = 0, nextStop = stopEvery * 0.6, stopLeft = 0, district = null, calls = 0, told = cruise, said = '';
  const where = (dd) => {
    while (i < route.cum.length - 2 && route.cum[i + 1] < dd) i++;
    const a = route.pts[i], b = route.pts[i + 1], L = route.cum[i + 1] - route.cum[i], f = L > 0 ? (dd - route.cum[i]) / L : 0;
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  };
  const sharpAhead = (dd) => {
    for (let k = i + 1; k < Math.min(route.pts.length - 1, i + 6); k++) {
      if (route.cum[k] - dd > 40) break;
      const a = route.pts[k - 1], b = route.pts[k], c = route.pts[k + 1];
      let dh = Math.abs(Math.atan2(c[0] - b[0], c[1] - b[1]) - Math.atan2(b[0] - a[0], b[1] - a[1]));
      if (dh > Math.PI) dh = 2 * Math.PI - dh;
      if (dh > 0.8) return true;
    }
    return false;
  };
  while (d < route.length) {
    let target = cruise;
    if (orders) {
      // ("Cooling down" and "Warming up" say that it works: keep at it)
      const say = said = orderLine(id, s.cargo.t, s.cargo.rate, v, said);
      told = /Speed up|bay/.test(say) ? 27 : /Slow down/.test(say) ? 9 : /Cooling|Warming/.test(say) ? told : cruise;
      target = told;
    }
    if (stopLeft > 0) target = 0;
    else if (d >= nextStop) { target = 0; if (v < 0.5) { stopLeft = stopS; nextStop = d + stopEvery; } }
    else if (sharpAhead(d)) target = 7;
    const was = v;
    v = v < target ? Math.min(target, v + 3 * dt) : Math.max(target, v - brake * dt);
    if (stopLeft > 0 && v < 0.5) { stopLeft -= dt; v = 0; }
    d += v * dt;
    const [x, z] = where(Math.min(d, route.length - 0.01));
    district = districtAt(districts, x, z, district);
    climate(district, breeze.at(x, z), weather, cl);
    env.air = cl.air; env.sun = cl.sun; env.wind = cl.wind; env.speed = v; env.accel = (v - was) / dt; env.lift = weatherLift(RUNS[id].cargo, weather, cl.belt);
    const e = stepRun(s, env, TK);
    if (e?.call) calls++;
    if (e?.ruined) return { ...endRun(s, { delivered: false, why: 'ruined' }), calls };
  }
  return { ...endRun(s, { delivered: true }), calls };
}

const WEATHERS = ['clear', 'golden', 'fog', 'night'], SERIALS = [1, 2, 3];
/** The points of that drive (0 when the cargo is lost) in every weather, for each of `serials`: { least, most, mean, all }. */
function points(id, route, how, serials = SERIALS) {
  const all = WEATHERS.flatMap((weather) => serials.map((serial) => drive(id, route, weather, { ...how, serial }))).map((r) => (r.delivered ? r.points : 0));
  return { least: Math.min(...all), most: Math.max(...all), mean: all.reduce((a, b) => a + b) / all.length, all: all.join(' ') };
}
test('the Mother Dough Run, driven: who answers the card gets a better grade than who does not; slow, or long stops, is a D', () => {
  // (no stops: a steady 40 mph is a B; the same driver who does what the card says is near an A)
  const six = [1, 2, 3, 4, 5, 6]; // (what happens on the way differs from run to run: some are kind to who does nothing)
  const steady = points('dough', ROUTES.dough, { cruise: 18, stopEvery: 9999 }, six), told = points('dough', ROUTES.dough, { cruise: 18, stopEvery: 9999, orders: true }, six);
  assert.ok(told.mean >= 83 && told.most >= 88 && told.mean > steady.mean + 5, 'by the card: ' + told.all + ', steady: ' + steady.all);
  // (with a red light every 450 m: brisk is a B, slower a C, and there too the card is worth a grade)
  const brisk = points('dough', ROUTES.dough, { cruise: 22 }), idle = points('dough', ROUTES.dough, { cruise: 15 }), lights = points('dough', ROUTES.dough, { cruise: 18, orders: true });
  assert.ok(brisk.mean >= 72 && lights.mean >= 70 && lights.mean > idle.mean + 12, 'brisk: ' + brisk.all + ', by the card: ' + lights.all + ', 35 mph: ' + idle.all);
  const slow = points('dough', ROUTES.dough, { cruise: 9 }), stops = points('dough', ROUTES.dough, { cruise: 15, stopS: 20 });
  assert.ok(slow.most < 50 && stops.most < 50, 'slow: ' + slow.all + ', long stops: ' + stops.all);
  // (a sprint without one stop is too cold: the game is not only "faster")
  const sprint = points('dough', ROUTES.dough, { cruise: 28, stopEvery: 9999 });
  assert.ok(sprint.mean < steady.mean, 'a sprint: ' + sprint.all);
});

test('the Compute Brick Run, driven: moving is an A; hard stops cost a grade; slow with long stops cooks them', () => {
  const brisk = points('bricks', ROUTES.bricks, { cruise: 22 }), told = points('bricks', ROUTES.bricks, { cruise: 18, orders: true });
  assert.ok(brisk.least >= 88 && told.least >= 88, 'brisk: ' + brisk.all + ', by the card: ' + told.all);
  // full-brake stops (16 m/s², the S key) throttle them, and the CEO shouts once; easing off costs nothing
  const rough = points('bricks', ROUTES.bricks, { cruise: 22, brake: 16 });
  assert.ok(rough.most < 88 && rough.least >= 50, 'hard stops: ' + rough.all);
  assert.equal(drive('bricks', ROUTES.bricks, 'clear', { cruise: 22, brake: 16 }).calls, 1);
  const slow = points('bricks', ROUTES.bricks, { cruise: 11, stopS: 20 }), inland = points('bricks', ROUTES.bricksInland, { cruise: 15 });
  assert.equal(slow.most, 0, 'slow, with long stops, they shut down: ' + slow.all);
  assert.ok(inland.most < 72 && inland.least > 0, 'the long way round, inland: ' + inland.all);
});

test('what happens on the way: each half minute a jolt, the same for the same run; the starter\u2019s come cold and hot, never three of a side', () => {
  for (const id of RUN_IDS) for (const serial of [1, 2, 7]) {
    for (let n = 0; n < 12; n++) {
      const e = eventOf(id, serial, n);
      assert.deepEqual(e, eventOf(id, serial, n));
      assert.ok(e.wait >= JOLT_EVERY_S[0] && e.wait <= JOLT_EVERY_S[1]);
      assert.ok(e.words.split(' ').length <= 3 && e.words.length <= 14, e.words);
      if (id === 'dough') assert.ok(new Set([0, 1, 2].map((k) => Math.sign(eventOf(id, serial, n + k).heat))).size === 2, 'three of a side');
      else assert.ok(e.heat > 0);
    }
  }
  assert.ok(Object.values(EVENTS).every((sides) => sides.flat().length >= 4));
  // the first one: its words, then its heat, all of it within JOLT_S
  const s = startRun('dough', { serial: 2 }), calm = { air: 20, sun: 0, wind: 0, speed: 0 }, first = eventOf('dough', 2, 0);
  while (s.events === 0) stepRun(s, calm, 6);
  assert.equal(s.ticks, FIRST_JOLT_S * 60);
  assert.ok(flashLine(s).startsWith(first.words), flashLine(s));
  assert.equal(flashLine(s), eventLine('dough', first.words, first.heat));
  assert.match(flashLine(s), /! [\u2212+][45]\u00b0$/);
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s);
  const plain = startRun('dough', { serial: 2 });
  plain.next = Infinity; plain.cargo.t = s.cargo.t - (s.push ? first.heat * (6 / (JOLT_S * 60)) : 0);
  for (let k = 0; k < 40; k++) { stepRun(s, calm, 6); stepRun(plain, calm, 6); }
  assert.ok(Math.abs(s.cargo.t - plain.cargo.t - first.heat) < 0.1, (s.cargo.t - plain.cargo.t).toFixed(2) + ' of ' + first.heat);
  assert.equal(s.push, null);
});

// ---------------------------------------------------------------- the judge
const ran = (id, { seconds, inBand, serial = 1, repeat = 0, t = null }) => {
  const s = startRun(id, { serial, repeat });
  s.ticks = Math.round(seconds * 60);
  s.good = Math.round(s.ticks * inBand);
  if (t !== null) s.cargo.t = t;
  if (id === 'bricks') s.utilSum = 100 * s.ticks;
  return s;
};

/** At most five words and 24 letters: read at a glance. */
const short = (line) => line.length > 3 && line.length <= 24 && line.split(' ').length <= 5;

test('points, grades, pay and XP: all in band and on time is $90 and 300 XP; nothing in band and late is $30', () => {
  const best = endRun(ran('dough', { seconds: 300, inBand: 1 }), { delivered: true });
  assert.deepEqual([best.points, best.grade, best.cents, best.xp, best.price, best.late], [100, 'A', PAY.most, XP.most, 18, 0]);
  assert.equal(best.id, 'cold:dough-1');
  const worst = endRun(ran('dough', { seconds: RUNS.dough.par + LATE_S + 60, inBand: 0 }), { delivered: true });
  assert.deepEqual([worst.points, worst.grade, worst.cents, worst.xp], [0, 'D', PAY.least, XP.least]);
  assert.equal(worst.price, 18 + 5, 'five minutes late: $23 a slice');
  assert.match(worst.detail, /\$23 a slice/);
  const mid = endRun(ran('bricks', { seconds: RUNS.bricks.par + 120, inBand: 0.85 }), { delivered: true });
  assert.equal(mid.points, 75, 'two minutes late: half the on-time points');
  assert.equal(mid.grade, 'B');
  assert.equal(mid.cents % 100, 0, 'whole dollars');
  for (const [g, least] of GRADES) assert.equal(gradeOf(least), g);
  assert.equal(gradeOf(87), 'B');
  assert.equal(gradeOf(49), 'D');
  // every grade has its line: a few words
  for (const id of RUN_IDS) for (const inBand of [1, 0.85, 0.6, 0]) {
    const r = endRun(ran(id, { seconds: 100, inBand }), { delivered: true });
    assert.ok(short(r.line) && short(r.detail), id + ' ' + r.grade + ': ' + r.line);
    assert.ok(r.cents >= PAY.least && r.cents <= PAY.most && r.xp >= XP.least && r.xp <= XP.most);
  }
});

test('the same run again on the same game day pays 75 %, then 50 %; XP the same share, 60 at least', () => {
  assert.deepEqual([0, 1, 2, 3, 9, -1, NaN].map(repeatShare), [1, 0.75, 0.5, 0.5, 0.5, 1, 1]);
  assert.deepEqual(REPEAT, [1, 0.75, 0.5]);
  const first = endRun(ran('bricks', { seconds: 200, inBand: 1 }), { delivered: true });
  const second = endRun(ran('bricks', { seconds: 200, inBand: 1, repeat: 1 }), { delivered: true });
  const third = endRun(ran('bricks', { seconds: 200, inBand: 1, repeat: 2 }), { delivered: true });
  assert.deepEqual([first.cents, second.cents, third.cents], [9000, 6800, 4500]);
  assert.deepEqual([first.xp, second.xp, third.xp], [300, 225, 150]);
  const poor = endRun(ran('bricks', { seconds: 900, inBand: 0, repeat: 2 }), { delivered: true });
  assert.deepEqual([poor.cents, poor.xp], [1500, 60]);
});

test('a run not delivered pays nothing: ruined hot or cold, left in the cab, a race, a Playground run', () => {
  const sour = endRun(ran('dough', { seconds: 300, inBand: 0.5, t: 36 }), { why: 'ruined' });
  assert.deepEqual([sour.delivered, sour.grade, sour.cents, sour.xp], [false, null, 0, 0]);
  assert.match(sour.line, /sour/i);
  assert.match(endRun(ran('dough', { seconds: 300, inBand: 0.5, t: 14 }), { why: 'ruined' }).line, /asleep/);
  assert.match(endRun(ran('bricks', { seconds: 300, inBand: 0.5, t: 106 }), { why: 'ruined' }).line, /shutdown/i);
  for (const why of ['left', 'race', 'run']) for (const id of RUN_IDS) {
    const r = endRun(ran(id, { seconds: 60, inBand: 1 }), { why });
    assert.equal(r.why, why);
    assert.equal(r.cents, 0);
    assert.ok(r.line === overLine(id, why, r.temp) && short(r.line), r.line);
  }
  assert.equal(endRun(ran('dough', { seconds: 60, inBand: 1 })).why, 'left', 'no reason given: left');
});

test('the run: its clock, its first line, the CEO\u2019s shout once, plain JSON', () => {
  const s = startRun('bricks', { serial: 3, say: true });
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s);
  assert.equal(startRun('nothing'), null);
  assert.equal(flashLine(startRun('bricks')), null);
  assert.equal(flashLine(s), RUNS.bricks.go);
  const hot = { air: 22, sun: 1, wind: 0, speed: 0 };
  const zones = [];
  let calls = 0;
  for (let k = 0; k < 200 && s.zone !== 'throttle'; k++) { const e = stepRun(s, hot, 60); if (e && e.zone !== zones.at(-1)) zones.push(e.zone); if (e?.call) calls++; if (k === FLASH_S) assert.equal(flashLine(s), null, 'the first line goes'); }
  assert.deepEqual(zones, ['warm', 'throttle']);
  assert.equal(calls, 1);
  assert.equal(flashLine(s), 'CEO: \u201c' + CEO_CALLS[2] + '\u201d');
  const cool = { air: 16, sun: 0, wind: 6, speed: 25 };
  for (let k = 0; k < 400 && s.zone !== 'cool'; k++) { const e = stepRun(s, cool, 60); if (e?.call) calls++; }
  for (let k = 0; k < 200 && s.zone !== 'throttle'; k++) { const e = stepRun(s, hot, 60); if (e?.call) calls++; }
  assert.equal(calls, 1, 'the CEO shouts once a run');
  assert.ok(runSeconds(s) > 60);
  assert.equal(timeLeft(s), RUNS.bricks.par - runSeconds(s));
});

test('the order on the card: what to do now, a few seconds before the cargo leaves the green; that it works, once it does', () => {
  const C = (f) => ((f - 32) * 5) / 9;
  // the dough: in the green and steady; about to leave it; out of it; coming back; too hot at speed already
  assert.equal(orderLine('dough', C(77), 0, 14), 'Just right');
  assert.equal(orderLine('dough', C(80.5), 8, 0), 'Speed up');
  assert.equal(orderLine('dough', C(74.5), -8, 28), 'Slow down');
  assert.equal(orderLine('dough', C(83), 5, 5), 'Hot! Speed up');
  assert.equal(orderLine('dough', C(83), 5, 25), 'Go by the bay');
  assert.equal(orderLine('dough', C(83), -5, 25), 'Cooling down');
  assert.equal(orderLine('dough', C(72), -5, 28), 'Cold! Slow down');
  assert.equal(orderLine('dough', C(72), 5, 5), 'Warming up');
  // (an order holds until the needle is near the middle of the green)
  assert.equal(orderLine('dough', C(80), -5, 27, 'Hot! Speed up'), 'Cooling down');
  assert.equal(orderLine('dough', C(80), 2, 10, 'Cooling down'), 'Speed up');
  assert.equal(orderLine('dough', C(77.6), -5, 27, 'Cooling down'), 'Just right');
  assert.equal(orderLine('dough', C(75), 2, 5, 'Cold! Slow down'), 'Warming up');
  assert.equal(orderLine('dough', C(75), -2, 18, 'Warming up'), 'Slow down');
  assert.equal(orderLine('dough', C(77), 2, 5, 'Warming up'), 'Just right');
  // the chips
  assert.equal(orderLine('bricks', 70, 0, 20), 'Nice and cool');
  assert.equal(orderLine('bricks', 85, 5, 5), 'Speed up');
  assert.equal(orderLine('bricks', 85, 5, 25), 'Go by the bay');
  assert.equal(orderLine('bricks', 85, -5, 20), 'Cooling down');
  assert.equal(orderLine('bricks', 93, 5, 0), 'Hot! Speed up');
  // (every line the card can show is a few words)
  for (const id of RUN_IDS) {
    for (let t = 10; t < 110; t += 0.5) for (const rate of [-20, -2, 0, 2, 20]) for (const v of [0, 10, 25]) assert.ok(short(orderLine(id, t, rate, v)));
    const r = RUNS[id];
    for (const line of [r.card, r.go, r.button, r.short]) assert.ok(short(line), line);
  }
  // (on a phone held upright the strip has room for 16 characters beside the temperature and the clock: nothing is cut)
  const strip = [...CEO_CALLS.map((call) => 'CEO: \u201c' + call + '\u201d'), ...['stop', 'landing', 'crash', 'pothole'].map((kick) => bumpLine(kick, 12.4))];
  for (const id of RUN_IDS) {
    strip.push(RUNS[id].go, ...EVENTS[id].flat().map(([words, heat]) => eventLine(id, words, heat)));
    for (let t = 10; t < 110; t += 0.5) for (const rate of [-20, 0, 20]) for (const v of [0, 25]) strip.push(orderLine(id, t, rate, v));
  }
  for (const line of new Set(strip)) assert.ok(line.length <= 16, line + ': ' + line.length);
});

test('a knock shows on the card: a hard stop adds up over its frames; a crash; the CEO\u2019s shout wins', () => {
  const s = startRun('bricks');
  const cruise = { air: 18, sun: 0.5, wind: 0, speed: 15 };
  stepRun(s, { ...cruise, accel: -6 }, 60);
  assert.equal(flashLine(s), null, 'easing off: no knock');
  for (const ticks of [6, 6, 6, 6, 6, 6, 6, 6, 6, 2.25]) stepRun(s, { ...cruise, accel: -16 }, ticks);
  assert.equal(flashLine(s), 'Hard stop! +1\u00b0');
  stepRun(s, cruise, BUMP_FLASH_S * 60 - 30);
  assert.equal(flashLine(s), 'Hard stop! +1\u00b0', 'it stays a few seconds');
  stepRun(s, cruise, 60);
  assert.equal(flashLine(s), null);
  // (a light dab under BUMP_SHOWN does not show; one more stop later is a new knock, not added to the first)
  stepRun(s, { ...cruise, accel: -16 }, 12);
  assert.equal(flashLine(s), null);
  stepRun(s, cruise, 120);
  stepRun(s, { ...cruise, hits: 1 }, 1);
  assert.equal(flashLine(s), 'Crash! +3\u00b0');
  assert.equal(bumpLine('landing', 3), 'Landing! +3\u00b0');
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s);
  // the CEO's shout is not replaced by a knock
  const hot = startRun('bricks');
  for (let k = 0; k < 200 && hot.zone !== 'throttle'; k++) stepRun(hot, { air: 22, sun: 1, wind: 0, speed: 0 }, 60);
  const shout = flashLine(hot);
  assert.match(shout, /^CEO: /);
  stepRun(hot, { air: 22, sun: 1, wind: 0, speed: 15, accel: -16 }, 56.25);
  assert.equal(flashLine(hot), shout);
  // the dough takes no knock, so it never shows one
  const d = startRun('dough');
  stepRun(d, { ...cruise, accel: -16, hits: 2 }, 30);
  assert.equal(flashLine(d), null);
});

test('the card\u2019s numbers: °F for the dough, °C for the chips; the pay lines; the game day', () => {
  assert.equal(shownTemp('dough', 25), '77\u00b0F');
  assert.equal(shownTemp('bricks', 88.6), '89\u00b0C');
  assert.equal(shownTemp('dough', NaN), '');
  assert.equal(payId('dough', 4), 'cold:dough-4');
  assert.equal(buyId('dough', 4), 'cold:dough-4-buy');
  assert.deepEqual([0, 59, 60, 179, 600].map(slicePrice), [18, 18, 19, 20, 28]);
  // the San Francisco day: 07:59 UTC on Dec 24 is still Dec 23 there
  assert.equal(sfDay(Date.UTC(2026, 11, 24, 7, 59)), '2026-12-23');
  assert.equal(sfDay(Date.UTC(2026, 11, 24, 8, 1)), '2026-12-24');
  assert.equal(gameDay(Date.UTC(2026, 11, 24, 8, 1)) - gameDay(Date.UTC(2026, 11, 24, 7, 59)), 1);
  // (summer time: 07:01 UTC is past midnight in July)
  assert.equal(sfDay(Date.UTC(2026, 6, 4, 7, 1)), '2026-07-04');
});

test('the names: invented from the name parts, never a banned pair', () => {
  const parts = JSON.parse(readFileSync(new URL('../../content/name-parts.json', import.meta.url))).pools;
  const banned = JSON.parse(readFileSync(new URL('../../content/banned-pairs.json', import.meta.url)));
  const rows = Object.values(banned).find(Array.isArray);
  for (const [head, tail] of [['Brioche', 'Labs'], ['Cauldron', 'Mind']]) {
    const h = parts.startupHead.find((x) => x.text === head), t = parts.startupTail.find((x) => x.text === tail);
    assert.ok(h && t, head + ' ' + tail + ' are name parts');
    assert.equal(rows.some((r) => r.kind === 'startup' && r.a === h.id && (r.b === t.id || r.b.startsWith(t.id + '-'))), false, head + ' ' + tail + ' is not banned');
  }
  const all = JSON.stringify(RUNS) + CEO_CALLS.join(' ');
  assert.match(all, /Brioche Labs/);
  assert.match(all, /Cauldron Mind/);
});
