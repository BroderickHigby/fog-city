// taxi-wins (S36): the preset, the taxi's driver, the rivals' script and the race hooks it uses (node --test).
// The drive itself (the race car pipeline on the city's colliders) is in the take's probe: work/taxi-wins/tools/probe2.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PRESETS, trailerFrom, cameraPose, pathAhead, outOfRace, TAXI_WINS_LANE } from './presets.mjs';
import { finishInput, createRivals, packAt, lineAt, knotValue } from './finish.mjs';
import { padForRace } from './drift-line.mjs';

const P = PRESETS['taxi-wins'];
const NOS = P.taxi.nos;
const plan = { ...P.taxi, finishAlong: P.finishAlong, go: P.go };

test('taxi-wins: a race preset at the Marina line, S36, three angles, golden-hour ready, Dax out of it', () => {
  const sel = trailerFrom(new URLSearchParams('trailer=taxi-wins&angle=wide'));
  assert.equal(sel.id, 'taxi-wins');
  assert.equal(sel.angle, 'wide');
  assert.equal(trailerFrom(new URLSearchParams('trailer=taxi-wins')).angle, 'line');
  assert.deepEqual(Object.keys(P.angles), ['line', 'nos', 'wide', 'line24']);
  assert.equal(P.kind, 'finish');
  assert.equal(P.tune, 'race');
  assert.equal(P.course, 'north');
  // (Dax wrecked in S28: out of the race in S36)
  assert.deepEqual(outOfRace(P.scene), ['dax']);
  // (two rivals, neither of them Dax, a lane (3 m or more) either side of the taxi's lane)
  const L = TAXI_WINS_LANE;
  assert.equal(P.rivals.length, 2);
  assert.ok(P.rivals.every((r) => r.key !== 'race:dax'));
  assert.ok(P.rivals.some((r) => r.lane < L - 3) && P.rivals.some((r) => r.lane > L + 3));
  // (scout 2: the kerb corner of Marina Green Dr at Scott St stands 3.9 m right of the shot line: every car's right side clear of it)
  assert.ok(Math.max(L, ...P.rivals.map((r) => r.lane)) + 1.1 < 3.9);
  // (and the taxi's line runs on its lane down the stretch)
  for (const a of [200, 500, 800]) assert.ok(Math.abs(pathAhead(P.centre, ...((p) => [p.x, p.z])(lineAt(P.taxi.lane, a, 0)), 0).across - L) < .1, a);
});

test('the shot line runs down Marina Blvd westbound; the line is the course\'s own (route metre 5954.6 at 816.8 m)', () => {
  // (the route's finish point, route.at(5954.6, 0) at the Broderick St node: on the line, 2.9 m left of the carriageway's middle)
  const f = pathAhead(P.centre, -4575.54, -1095.33, 0);
  assert.ok(Math.abs(f.along - P.finishAlong) < .2, f.along);
  assert.ok(Math.abs(f.across + 2.87) < .2, f.across);
  // westbound: the heading is about west by north-west (-99 deg) the whole stretch, and the line is smooth (no step over 1 deg in 5 m)
  let last = null;
  for (let a = 60; a < 1000; a += 5) {
    const h = lineAt(P.centre, a, 0).heading * 180 / Math.PI;
    assert.ok(h < -94 && h > -103, a + ' ' + h);
    if (last !== null) assert.ok(Math.abs(h - last) < 1, a);
    last = h;
  }
});

test('the taxi waits for Go, holds its lane, presses NOS once at 110 m, full throttle to the line, then brakes and slides left', () => {
  const st = { released: new Set(), nosT: null };
  const at = (along, speed, t, lateral = 0) => { const p = lineAt(P.taxi.lane, along, 0); return { x: p.x, z: p.z, heading: p.heading, speed, lateral, yawRate: 0 }; };
  // before Go: nothing on the pedals (no wheelspin penalty in the countdown)
  const w = finishInput(at(P.taxi.startAlong, 0), 1, plan, st);
  assert.equal(w.throttle, 0); assert.equal(w.boost, false);
  // cruising on the stretch: no NOS, no drift, near-zero steer
  const c = finishInput(at(500, 38), 15, plan, st);
  assert.equal(c.boost, false); assert.equal(c.drift, false); assert.ok(Math.abs(c.steer) < .05);
  // the NOS: pressed at 110 m for 0.25 s, then let go (one burst: one blue flash)
  const n0 = finishInput(at(P.finishAlong - 109, 39), 20, plan, st);
  assert.equal(n0.boost, true); assert.equal(n0.throttle, 1);
  assert.equal(finishInput(at(P.finishAlong - 104, 40), 20.15, plan, st).boost, true);
  assert.equal(finishInput(at(P.finishAlong - 95, 42), 20.4, plan, st).boost, false);
  assert.equal(st.nosT, 20);
  // past the line: braking toward the slide's entry speed
  const b = finishInput(at(P.finishAlong + 30, 40), 23, plan, st);
  assert.ok(b.brake > .5 && b.throttle === 0, JSON.stringify(b));
  // the slide: the drift button held and the steer thrown left
  const k = P.taxi.drift.keys[0];
  const d = finishInput(at(k.from + 1, 20), 26, plan, st);
  assert.equal(d.drift, true); assert.ok(d.steer < -.5);
  // the pad gives the race key map its NOS (LB) and drift (RB) buttons
  const pad = padForRace({ throttle: 1, steer: 0, brake: 0, drift: false, boost: true });
  assert.equal(pad.buttons[4], 1);
});

test('the rivals: abreast on the grid, beside the taxi down the stretch, nose to nose at the NOS, then on their own and behind at the line', () => {
  const R = createRivals({ ...P, nos: plan.nos });
  // a taxi that runs the stretch at 38 m/s from Go, then +7 m/s from the NOS (as the race taxi does: probe2.mjs)
  let along = P.taxi.startAlong, v = 0, tick = 0, cross = null, nos = null;
  const rows = [];
  for (; tick < 36 * 60; tick++) {
    const t = tick / 60, d = P.finishAlong - along;
    if (t >= P.go) v = Math.min(d > NOS.at ? 38 : 45, v + (d > NOS.at ? 4 : 7) / 60);
    if (d <= NOS.at && nos === null) nos = tick;
    R.step(tick, { along, v, t });
    if (tick === 0) for (const r of P.rivals) assert.ok(Math.abs(R.pose(r.key).along - along) < 1e-6, 'abreast on the grid');
    if (nos === tick) for (const r of P.rivals) rows.push(Math.abs(R.pose(r.key).along - along));
    along += v / 60;
    if (along >= P.finishAlong && !cross) cross = P.rivals.map((r) => P.finishAlong - R.pose(r.key).along);
  }
  // nose to nose at the NOS (within a metre and a half)
  assert.ok(rows.every((g) => g < 1.5), JSON.stringify(rows));
  // the taxi crosses first, a car length (4.7 m) or more clear of each
  assert.ok(cross.every((g) => g > 4.7), JSON.stringify(cross));
  // (retakes-v1) two clear car lengths and more at the line (centres 4.7 + 9.4 m apart), as the NOS camera shows
  assert.ok(cross.every((g) => g > 14.1), JSON.stringify(cross));
  // the script is the same every run
  const run = () => { const q = createRivals({ ...P, nos: plan.nos }); for (let i = 0; i < 600; i++) q.step(i, { along: 100 + i * .6, v: 36, t: 4 + i / 60 }); return JSON.stringify(q.info()); };
  assert.equal(run(), run());
  // the pack's middle lies between them, on the taxi's lane
  const pk = packAt(P, R, 0);
  assert.ok(Number.isFinite(pk.x) && Number.isFinite(pk.along));
});

test('the rivals hold the gap past the line while the taxi brakes for its slide (retakes-v1: no car on its bumper)', () => {
  const R = createRivals({ ...P, nos: plan.nos });
  // the taxi of the takes: 38 m/s, 44.8 from the NOS, then a 15 m/s^2 brake to 20 m/s from the line to the slide
  let along = P.taxi.startAlong, v = 0, least = Infinity, atLine = null;
  for (let tick = 0; tick < 40 * 60 && along < P.holdUntil; tick++) {
    const t = tick / 60, d = P.finishAlong - along;
    if (t >= P.go) v = d > NOS.at ? Math.min(38, v + 4 / 60) : d > 0 ? Math.min(44.8, v + 7 / 60) : Math.max(20, v - 15 / 60);
    R.step(tick, { along, v, t });
    along += v / 60;
    if (d <= 0) {
      const gaps = P.rivals.map((r) => along - R.pose(r.key).along);
      atLine ??= gaps;
      least = Math.min(least, ...gaps);
    }
  }
  assert.ok(atLine.every((g) => g > 14.1), JSON.stringify(atLine));
  // never nearer than each one's `hold` (and never nearer than at the line by more than a metre)
  assert.ok(least >= Math.min(...P.rivals.map((r) => r.hold)) - 1e-6, String(least));
  assert.ok(least > Math.min(...atLine) - 1, least + ' ' + JSON.stringify(atLine));
  for (const r of P.rivals) { assert.ok(r.push <= 0, 'no more speed after the NOS'); assert.ok(r.hold >= 14); }
});

test('knots: smooth between, held at the ends', () => {
  const k = [[700, 0], [400, 6], [110, 1]];
  assert.equal(knotValue(k, 900), 0);
  assert.equal(knotValue(k, 400), 6);
  assert.equal(knotValue(k, 50), 1);
  assert.ok(Math.abs(knotValue(k, 550) - 3) < 1e-9);
});

test('the cameras: a low lens past the line looking back at it, the pack camera, the wide one at Baker St', () => {
  const line = cameraPose(P.angles.line, { t: 0, car: { x: 0, y: 0, z: 0, heading: 0 }, ground: () => 3 }, P.duration);
  const f = lineAt(P.centre, P.finishAlong, 0);
  // past the line (on the far side of it for the cars), looking back east down the boulevard, under 1 m up
  assert.ok(pathAhead(P.centre, line.eye[0], line.eye[2], 0).along > P.finishAlong + 10);
  assert.ok(line.eye[1] - 3 < 1);
  const look = Math.atan2(line.target[0] - line.eye[0], -(line.target[2] - line.eye[2]));
  assert.ok(Math.abs(Math.atan2(Math.sin(look - (f.heading + Math.PI)), Math.cos(look - (f.heading + Math.PI)))) < .25);
  // (retakes-v1) a long lens further back: 60 m and more past the line, 7 degrees or less down the stretch and at the line,
  // opening as the taxi passes; nobody stands at the lens (`eye` and `target` for finish.js peopleZones); the first lens is kept
  assert.ok(pathAhead(P.centre, line.eye[0], line.eye[2], 0).along > P.finishAlong + 60);
  assert.ok(line.fov <= 7 && cameraPose(P.angles.line, { t: 25.8 }, P.duration).fov <= 7 && cameraPose(P.angles.line, { t: 29 }, P.duration).fov >= 20);
  assert.deepEqual(P.angles.line.eye, P.angles.line.keys[0].eye);
  assert.equal(P.angles.line24.fov, 24);
  // the NOS camera rides with the pack, not the taxi
  const pack = { x: 10, y: 0, z: 0, heading: -1.7 }, car = { x: 30, y: 0, z: 0, heading: -1.7 };
  const a = cameraPose(P.angles.nos, { t: 1, car, pack, pathHeading: -1.7 }, P.duration);
  assert.ok(Math.hypot(a.eye[0] - 10, a.eye[2]) < 10);
  // the wide one looks north-west (the Golden Gate Bridge's way from the corner)
  const wide = cameraPose(P.angles.wide, { t: 0, car, ground: () => 3 }, P.duration);
  const wb = Math.atan2(wide.target[0] - wide.eye[0], -(wide.target[2] - wide.eye[2])) * 180 / Math.PI;
  assert.ok(wb < -30 && wb > -70, wb);
});

test('the race hooks the shot uses are in race/index.js (fieldKeep, fieldPin, boostFill, nosFlash; Dax off the standings when gone)', () => {
  const src = fs.readFileSync(new URL('../race/index.js', import.meta.url), 'utf8');
  for (const k of ['fieldKeep', 'fieldPin: fpin', 'boostFill', 'nosFlash']) assert.ok(src.includes(k), k);
  // (no Presidio chase after the line with Dax off the course: scout 3, the chase put the taxi back at the line)
  assert.ok(src.includes('&& !daxOut && !daxGone && !inTaxi && !stolen) story.arm('));
  assert.ok(src.includes("if (dax && !daxGone) out.push({ key: 'race:dax'"));
  // (the game's own gate faces the road's way, not the node's jump)
  assert.ok(src.includes('const pa = route.at(s - 15), pb = route.at(s + 15);'));
  const idx = fs.readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  assert.ok(idx.includes("preset.kind === 'finish'") && idx.includes("createFinish("));
});
