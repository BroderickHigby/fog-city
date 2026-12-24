// The runs on the real city (the world the game builds: prepareWorld): the pickups and drops are on a curb by a
// drivable street of their name, dry, clear of buildings and in their district; then whole runs, driven by a simple
// driver along real routes through the real districts: the right way earns an A, the wrong way a C or worse, a slow
// drive with long stops in the sun loses the cargo. And the judge: points, grades, pay, XP, repeats, the lines.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { circleBlocked, groundWater } from '../../src/sim/world.ts';
import { prepareWorld } from '../world.mjs';
import { createNavigator } from '../playground/waypoint.mjs';
import { climate, createBreeze, districtAt } from './climate.mjs';
import { weatherLift } from './thermal.mjs';
import {
  BUMP_FLASH_S, CEO_CALLS, GRADES, LATE_S, PAY, REACH_M, REPEAT, RUNS, RUN_IDS, XP, bumpLine, buyId, crossLine, endRun, flashLine, gameDay, gradeOf, overLine, payId, repeatShare, runSeconds,
  sfDay, setupLine, shownTemp, slicePrice, startRun, stepRun, timeLeft,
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
  assert.ok(Math.hypot(d.drop.x - d.pickup.x, d.drop.z - d.pickup.z) > 5000, 'the Wharf to Dogpatch');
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
  // the dough: inland while the city is cool, then by the water where it is warm (Terry A Francois Blvd)
  doughRight: path([at(RUNS.dough.pickup), [-700, 800], [450, 2200], [640, 2700], at(RUNS.dough.drop)]),
  // the dough along the breezy Embarcadero all the way
  doughBay: path([at(RUNS.dough.pickup), [-1300, -1300], [-400, -400], [300, 1100], at(RUNS.dough.drop)]),
  // the dough the short way, inland all the way through the warm east
  doughShort: path([at(RUNS.dough.pickup), at(RUNS.dough.drop)]),
  // the chips by the water (Terry A Francois Blvd), and inland through Mission Bay and Potrero
  bricksRight: path([at(RUNS.bricks.pickup), [640, 2700], [660, 3300], at(RUNS.bricks.drop)]),
  bricksInland: path([at(RUNS.bricks.pickup), [-300, 2300], [-200, 3300], at(RUNS.bricks.drop)]),
};

/**
 * Drive run `id` along `route` with a simple driver: up to `cruise` m/s (3 m/s² up, `brake` m/s² down), 7 m/s through
 * sharp turns, a stop of `stopS` s every `stopEvery` m (lights). Steps of 6 ticks; the climate of the real district
 * and the breeze of the real street at each step. Returns endRun's result (or the ruined one).
 */
function drive(id, route, weather, { cruise = 15, stopEvery = 450, stopS = 7, brake = 5 } = {}) {
  const s = startRun(id, { serial: 1 });
  const TK = 6, dt = TK / 60, cl = {}, env = {};
  let d = 0, v = 0, i = 0, nextStop = stopEvery * 0.6, stopLeft = 0, district = null, calls = 0;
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

test('the Mother Dough Run, driven: inland in the cool north and by the water in the warm east is an A', () => {
  for (const weather of ['clear', 'fog']) {
    const right = drive('dough', ROUTES.doughRight, weather, { cruise: 22, stopEvery: 900 });
    assert.equal(right.delivered, true, weather);
    assert.equal(right.grade, 'A', weather + ' the right way: ' + JSON.stringify(right));
    const bay = drive('dough', ROUTES.doughBay, weather, { cruise: 22, stopEvery: 900 });
    // (on a clear afternoon the breezy bay costs two grades; on a grey day, with little sun to lose, at least one)
    if (weather === 'clear') assert.ok(bay.grade === 'C' || bay.grade === 'D', weather + ' along the breezy bay: ' + JSON.stringify(bay));
    assert.ok(bay.points <= right.points - 15 && bay.inBand < right.inBand - 0.2, weather + ' along the breezy bay: ' + JSON.stringify(bay));
    const slow = drive('dough', ROUTES.doughShort, weather, { cruise: 15, stopS: 25 });
    assert.ok(slow.grade === 'D' || slow.why === 'ruined', weather + ' slow, with long stops in the sun: ' + JSON.stringify(slow));
    assert.ok(slow.temp > 27, weather + ': it went sour (' + slow.temp + ' \u00b0C at the end)');
  }
});

test('the Compute Brick Run, driven: by the water and moving is an A; inland with long stops shuts them down or throttles them', () => {
  for (const weather of ['clear', 'fog']) {
    const right = drive('bricks', ROUTES.bricksRight, weather, { cruise: 15 });
    assert.equal(right.grade, 'A', weather + ' by the water: ' + JSON.stringify(right));
    assert.equal(right.utilization, 100);
    const inland = drive('bricks', ROUTES.bricksInland, weather, { cruise: 15, stopS: 25 });
    // (on a grey day, with little sun, the long stops cost less: they still throttle the chips to a D)
    if (weather === 'clear' || inland.why === 'ruined') {
      assert.equal(inland.why, 'ruined', weather + ' inland with long stops: ' + JSON.stringify(inland));
      assert.equal(inland.cents, 0);
      assert.equal(inland.xp, 0);
    } else assert.ok(inland.grade === 'D' && inland.utilization < 90, weather + ' inland with long stops: ' + JSON.stringify(inland));
    // full-brake stops (16 m/s², the S key) on the inland way throttle them, and the CEO calls once; easing off costs
    // nothing
    const gentle = drive('bricks', ROUTES.bricksInland, weather, { cruise: 15 });
    const rough = drive('bricks', ROUTES.bricksInland, weather, { cruise: 15, brake: 16 });
    assert.ok(rough.calls === 1 || rough.why === 'ruined', weather + ' rough: ' + JSON.stringify(rough));
    assert.ok(rough.why === 'ruined' || rough.utilization < gentle.utilization, weather + ' rough ' + JSON.stringify(rough) + ' gentle ' + JSON.stringify(gentle));
    assert.ok(rough.temp > gentle.temp + 3, weather + ': the hard stops add up (' + gentle.temp + ' \u00b0C easy, ' + rough.temp + ' \u00b0C rough)');
  }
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

test('points, grades, pay and XP: all in band and on time is $90 and 300 XP; nothing in band and late is $30', () => {
  const best = endRun(ran('dough', { seconds: 400, inBand: 1 }), { delivered: true });
  assert.deepEqual([best.points, best.grade, best.cents, best.xp, best.price, best.late], [100, 'A', PAY.most, XP.most, 18, 0]);
  assert.equal(best.id, 'cold:dough-1');
  const worst = endRun(ran('dough', { seconds: 540 + LATE_S + 60, inBand: 0 }), { delivered: true });
  assert.deepEqual([worst.points, worst.grade, worst.cents, worst.xp], [0, 'D', PAY.least, XP.least]);
  assert.equal(worst.price, 18 + 5, 'five minutes late: $23 a slice');
  assert.match(worst.detail, /aged 5 min longer/);
  const mid = endRun(ran('bricks', { seconds: 285 + 120, inBand: 0.85 }), { delivered: true });
  assert.equal(mid.points, 75, 'two minutes late: half the on-time points');
  assert.equal(mid.grade, 'B');
  assert.equal(mid.cents % 100, 0, 'whole dollars');
  for (const [g, least] of GRADES) assert.equal(gradeOf(least), g);
  assert.equal(gradeOf(87), 'B');
  assert.equal(gradeOf(49), 'D');
  // every grade's line is a real line
  for (const id of RUN_IDS) for (const inBand of [1, 0.85, 0.6, 0]) {
    const r = endRun(ran(id, { seconds: 100, inBand }), { delivered: true });
    assert.ok(r.line.length > 10 && r.detail.length > 10, id + ' ' + r.grade);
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
  assert.match(endRun(ran('dough', { seconds: 300, inBand: 0.5, t: 14 }), { why: 'ruined' }).line, /cold start/);
  assert.match(endRun(ran('bricks', { seconds: 300, inBand: 0.5, t: 106 }), { why: 'ruined' }).line, /shutdown/i);
  for (const why of ['left', 'race', 'run']) for (const id of RUN_IDS) {
    const r = endRun(ran(id, { seconds: 60, inBand: 1 }), { why });
    assert.equal(r.why, why);
    assert.equal(r.cents, 0);
    assert.ok(r.line === overLine(id, why, r.temp) && r.line.length > 10);
  }
  assert.equal(endRun(ran('dough', { seconds: 60, inBand: 1 })).why, 'left', 'no reason given: left');
});

test('the run: its clock, the lines at a threshold, the CEO\u2019s call once, plain JSON', () => {
  const s = startRun('bricks', { serial: 3 });
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s);
  assert.equal(startRun('nothing'), null);
  const hot = { air: 22, sun: 1, wind: 0, speed: 0 };
  const lines = [];
  let calls = 0;
  for (let k = 0; k < 200 && s.zone !== 'throttle'; k++) { const e = stepRun(s, hot, 60); if (e?.line) lines.push(e.line); if (e?.call) calls++; }
  assert.deepEqual(lines, ['Running warm: keep the air moving.', 'Throttling: 100 % utilization.']);
  assert.equal(calls, 1);
  assert.equal(flashLine(s), 'Throttling: 100 % utilization.');
  assert.ok(CEO_CALLS.includes(CEO_CALLS[(3 - 1) % CEO_CALLS.length]));
  const cool = { air: 16, sun: 0, wind: 6, speed: 25 };
  for (let k = 0; k < 400 && s.zone !== 'cool'; k++) { const e = stepRun(s, cool, 60); if (e?.call) calls++; }
  for (let k = 0; k < 200 && s.zone !== 'throttle'; k++) { const e = stepRun(s, hot, 60); if (e?.call) calls++; }
  assert.equal(calls, 1, 'the CEO calls once a run');
  assert.ok(runSeconds(s) > 60);
  assert.equal(timeLeft(s), RUNS.bricks.par - runSeconds(s));
  // the dough's lines: up and down the band
  assert.equal(crossLine('dough', 'cold', 'asleep', 19), 'It\u2019s falling asleep: out of the breeze, ease off.');
  assert.equal(crossLine('dough', 'asleep', 'cold', 21), 'It\u2019s waking up.');
  assert.equal(crossLine('dough', 'good', 'cold', 23), 'Cooling off: stay inland, ease off.');
  assert.equal(crossLine('dough', 'warm', 'good', 25), 'Back in its band.');
  assert.equal(crossLine('dough', 'sour', 'warm', 29), 'Less sour now.');
  assert.equal(crossLine('dough', 'good', 'good', 25), null);
  assert.equal(crossLine('bricks', 'throttle', 'ruined', 106), null);
});

test('a knock shows on the card: a hard stop adds up over its frames; a crash; a threshold\u2019s line wins', () => {
  const s = startRun('bricks');
  const cruise = { air: 18, sun: 0.5, wind: 0, speed: 15 };
  stepRun(s, { ...cruise, accel: -6 }, 60);
  assert.equal(flashLine(s), null, 'easing off: no knock');
  for (const ticks of [6, 6, 6, 6, 6, 6, 6, 6, 6, 2.25]) stepRun(s, { ...cruise, accel: -16 }, ticks);
  assert.equal(flashLine(s), 'Hard stop: +1.8 \u00b0C, ease off sooner.');
  stepRun(s, cruise, BUMP_FLASH_S * 60 - 30);
  assert.equal(flashLine(s), 'Hard stop: +1.8 \u00b0C, ease off sooner.', 'it stays a few seconds');
  stepRun(s, cruise, 60);
  assert.equal(flashLine(s), null);
  // (a light dab under BUMP_SHOWN does not show; one more stop later is a new knock, not added to the first)
  stepRun(s, { ...cruise, accel: -16 }, 12);
  assert.equal(flashLine(s), null);
  stepRun(s, cruise, 120);
  stepRun(s, { ...cruise, hits: 1 }, 1);
  assert.equal(flashLine(s), 'Crash: +2.5 \u00b0C.');
  assert.equal(bumpLine('landing', 3), 'Hard landing: +3.0 \u00b0C.');
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s);
  // a threshold's line is not replaced by a knock
  const hot = startRun('bricks');
  for (let k = 0; k < 200 && hot.zone !== 'warm'; k++) stepRun(hot, { air: 22, sun: 1, wind: 0, speed: 0 }, 60);
  const warmLine = flashLine(hot);
  assert.ok(warmLine && !/Hard stop/.test(warmLine));
  stepRun(hot, { air: 22, sun: 1, wind: 0, speed: 15, accel: -16 }, 56.25);
  assert.equal(flashLine(hot), warmLine);
  // the dough takes no knock, so it never shows one
  const d = startRun('dough');
  stepRun(d, { ...cruise, accel: -16, hits: 2 }, 30);
  assert.equal(flashLine(d), null);
});

test('the card\u2019s words: °F for the dough, °C for the chips; the weather\u2019s line; the pay lines; the game day', () => {
  assert.equal(shownTemp('dough', 25), '77\u00b0F');
  assert.equal(shownTemp('bricks', 88.6), '89\u00b0C');
  assert.equal(shownTemp('dough', NaN), '');
  assert.equal(setupLine('dough', 'clear'), null);
  assert.equal(setupLine('dough', 'fog'), RUNS.dough.setup);
  assert.equal(setupLine('bricks', 'night'), RUNS.bricks.setup);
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
