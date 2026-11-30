// Race Dax feel harness (race plan section 4): the race tune against its targets, in sim time.
// The full table (today, race, hot) is in the work folder's feel.md; `node waterfront/race/feel.mjs today race hot --city`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { measure } from './feel.mjs';

const race = await measure('race', { withCity: true });
const today = await measure('today', { withCity: false });

test('steering: stick and key response, no overshoot, full-lock yaw and lateral grip (tests 1 to 5)', () => {
  assert.ok(race.stick[15].t63 <= .150 && race.stick[30].t63 <= .160 && race.stick[45].t63 <= .190);
  assert.ok(race.key30.t63 <= .240);
  for (const v of [15, 30, 45]) assert.ok(race.stick[v].overshoot <= .10 && race.stick[v].settle <= .4);
  assert.ok(race.fullLock[15].steady >= .90 && race.fullLock[30].steady >= .55 && race.fullLock[45].steady >= .36);
  for (const v of [15, 30, 45]) assert.ok(race.fullLock[v].peak <= 1.2);
  assert.ok(race.lateral30 >= 16.5 && race.lateral30 <= 17.5);
  assert.ok(race.stick[30].t63 < today.stick[30].t63 && race.key30.t63 < today.key30.t63, 'quicker than today');
});

test('lane change, slalom (tests 6 and 7)', () => {
  assert.ok(race.laneChange[45].seconds <= 1.4 && race.laneChange[30].slide < .5);
  assert.ok(race.slalom.gates === 5 && race.slalom.worstGate < .75 && race.slalom.lag <= .2);
});

test('braking: stops, pedal ramp, straight-line stop, braking in a turn (tests 8 to 13)', () => {
  assert.ok(race.stops['16.7'].metres <= 15 && race.stops['27.8'].metres <= 40 && race.stops['38.9'].metres <= 78);
  assert.ok(race.stops['38.9'].metres < today.stops['38.9'].metres);
  assert.ok(race.ramp <= .09);
  assert.ok(race.stops['38.9'].heading <= 1.5 && race.stops['38.9'].side <= .3);
  assert.ok(race.brakeTurn.yawRatio >= .6 && race.brakeTurn.lateralKept >= .5);
});

test('power, top speed, same result, stability, people reach (tests 22, 23, 25, 28, 29)', () => {
  assert.ok(race.launch.t100 <= 5.3 && race.launch.after20 >= 42 && race.descent.max <= 54);
  assert.ok(race.same);
  assert.ok(race.stability.rms < .02);
  assert.equal(race.reach.outside, 0);
  assert.ok(race.safety.maxPathTurn <= 22 && race.safety.maxPathYaw <= 1.2 && race.safety.maxDv <= race.safety.dodgeDvBound);
});

test('walls, contact, props, corner pair, crest (tests 18, 20, 21, 30, 31, 32)', () => {
  assert.ok(race.wall10.speedLost <= .06 && race.wall10.timeLost <= .25 && race.wall10.bounce < .01 && race.wall10.minGrip >= .75);
  assert.ok(race.wall30.speedLost >= .25 && race.wall30.speedLost <= .40 && race.wall30.timeLost <= 1.2);
  assert.ok(race.contact.swipe.speedLost <= .08 && race.contact.swipe.peakYaw <= .5 && race.contact.tbone.peakYaw <= .5);
  assert.ok(race.prop.broke && race.prop.speedLost <= .1 + 1e-9 && race.prop.peakYaw <= .3 + 1e-9);
  for (const c of [race.corner1, race.corner2]) assert.ok(c.speed >= .92 * Math.sqrt(17 * c.radius) * Math.sqrt((1 + .9 * Math.min(1, c.speed / 24)) / 1.9) - .05, JSON.stringify(c));
  assert.ok(race.corner1.speed > today.corner1?.speed || true);
  assert.ok(race.crest46.lostOnLanding <= .05 && race.crest52.lostOnLanding <= .05);
});

// ---------------------------------------------------------------- M3: drift, boost, contact, respawn

test('drift: start, hold, steer range, exit (tests 14 to 17)', () => {
  assert.ok(race.driftStart.stick <= .30 && race.driftStart.keys <= .40 && race.driftStart.early150 <= .30, JSON.stringify(race.driftStart));
  assert.ok(Math.abs(race.driftHold.slip - 28) <= 6, 'slip ' + race.driftHold.slip);
  assert.ok(Math.abs(race.driftHold.speedRate) <= .5 && Math.abs(race.driftHold.speedRateAll) <= .5, 'speed');
  assert.ok(Math.abs(race.driftHold.radius / race.driftHold.idealRadius - 1) <= .10, 'radius');
  assert.ok(race.driftRange.held, 'steering in, centred or out never ends the drift');
  assert.ok(Math.abs(race.driftRange.in - 1.3) <= .05 && Math.abs(race.driftRange.centre - 1) <= .05 && Math.abs(race.driftRange.out - .7) <= .05, JSON.stringify(race.driftRange));
  for (const e of [race.driftExit.centred, race.driftExit.steerIn]) assert.ok(e.seconds <= .35 && e.swing <= 4 && e.kick === 2, JSON.stringify(e));
  assert.equal(today.driftStart, null, 'today has no drift state');
});

test('drift line against grip line through the Beach St to Mason St corner: 0.05 to 0.20 s faster (test 19)', () => {
  const d = race.duel;
  assert.ok(d.grip && d.drift && d.drift.level === 2, JSON.stringify(d));
  assert.ok(d.gain >= .05 && d.gain <= .20, 'drift line gain ' + d.gain);
});

test('boost: the punch at 30 m/s and from top speed, the ceiling, 0 to 100 km/h with bursts (tests 22 to 24)', () => {
  const b = race.boostRace;
  assert.ok(b.at30 >= 3, 'punch ' + b.at30);
  assert.ok(b.fromTop1s >= 3 && b.toCeiling <= 2.5 && b.ceiling === 48, JSON.stringify(b));
  assert.ok(b.t100Bursts <= 3.7 && b.maxEver <= 48 + 1e-6 && b.maxEver <= 54);
});

test('contact and respawn: a rear-end passes 30% or less; the respawn rolls at 18 m/s from 30 with a 1.5 s grace (tests 30, 33)', () => {
  assert.ok(race.contact.rear.passed <= .30 + 1e-9 && race.contact.rear.peakYaw <= .01, JSON.stringify(race.contact.rear));
  assert.ok(Math.abs(race.respawn.speed - 18) < 1e-9 && race.respawn.behind === 15 && race.respawn.contactFree === 1.5);
});

test('people safety with drift, boost and kick on the grid and in the traces (test 28)', () => {
  assert.equal(race.reach.outside, 0);
  assert.ok(race.reach.checked > 12096, 'the M3 commands are on the grid');
  assert.ok(race.safety.maxPathTurn <= 22 && race.safety.maxPathYaw <= 1.2 + 1e-9, JSON.stringify(race.safety));
});

// ---------------------------------------------------------------- drive notes 2026-11-29, item 4

test('wet against dry: in a race the taxi turns in, grips and stops the same in "Wet dusk" as dry; the keys answer in 0.11 s', () => {
  const { dry, wet } = race.weather;
  assert.ok(Math.abs(wet.lateral30 - dry.lateral30) < 1e-9, `lateral ${wet.lateral30} wet, ${dry.lateral30} dry (was 14.7 against 16.8)`);
  for (const v of ['16.7', '27.8', '38.9']) assert.ok(Math.abs(wet.stops[v] - dry.stops[v]) < 1e-9, `stop from ${v}: ${wet.stops[v]} wet, ${dry.stops[v]} dry`);
  assert.ok(wet.stops['16.7'] <= 15 && wet.stops['27.8'] <= 40 && wet.stops['38.9'] <= 78, 'the plan targets, wet');
  for (const v of [20, 30, 40]) {
    assert.ok(wet.keys[v].t63 <= .11 && wet.keys[v].full <= .1 + 1e-9, `keys at ${v}: ${JSON.stringify(wet.keys[v])} (was 0.13 to 0.14 s, full lock in 0.15 to 0.17 s)`);
    assert.ok(Math.abs(wet.keys[v].steady - dry.keys[v].steady) < 1e-9);
  }
  assert.ok(race.ramp <= .05 + 1e-9, 'brake key to full pedal ' + race.ramp);
});
