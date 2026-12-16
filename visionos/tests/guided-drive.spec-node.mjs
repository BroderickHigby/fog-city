// The assisted drive among traffic. With the game's traffic on its streets the assisted drive is the
// game's guided cab (waterfront/main.js step, tour mode): it keeps the route's signals and stop
// signs, follows and passes the traffic, waits to merge from a kerb, and is stood on a clear
// stretch of its lane when it stands stuck. main.js keeps those lines inline, so the core mirrors
// them (visionos/tests/drift-guard.spec-node.mjs holds the lines); this file holds what the cab
// then does: on the slice exactly what it does on the game's whole city, and by the signals' own
// clock never through a red light.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDriveCore, FRAME_FIELDS } from '../core/drive-core.mjs';
import { signalAspect } from '../../src/sim/traffic-signals.ts';
import { circleBlocked } from '../../src/sim/world.ts';
import { namedParked, parkedIds } from './parked-events.mjs';
import { sliceText, slice, city, wholeCity, snap } from './traffic-city.mjs';

const def = slice.drive;

test('the route\'s signals and stop signs as the slice gives them are the city\'s, as far as the cab can come', async () => {
  const { route, intersections } = await city;
  const vision = createDriveCore(sliceText, { traffic: true });
  // (drivingRule reads the next line within 64 m; the core turns the cab back 20 m short of the slice's end)
  const reach = def.to + 64;
  const theirs = intersections.forRoute(route).filter((r) => r.s <= reach), mine = vision.rules.filter((r) => r.s <= reach);
  assert.deepEqual(mine, theirs);
  assert.ok(mine.filter((r) => r.kind === 'signal' && r.s > def.start && r.s < def.finish).length >= 20, 'the course has its signals');
  // (and none without the traffic: the bare assisted drive is as it was)
  const bare = createDriveCore(sliceText);
  assert.equal(bare.rules, null);
  assert.equal(bare.waiting(), null);
});

test('the assisted drive among traffic, the whole course: the slice is the whole city tick for tick; the cab waits at red lights, strikes nothing and pulls up at the finish', async () => {
  const game = createDriveCore(sliceText, { traffic: true, context: await wholeCity() });
  const vision = createDriveCore(sliceText, { traffic: true });
  const kept = parkedIds(vision);
  const LIMIT = 60 * 720;
  function drive(core, see) {
    const name = namedParked(core, kept);
    for (let tick = 0; tick < LIMIT; tick++) {
      const frame = core.stepAssist({ gas: 1 });
      const events = name(core.takeEvents());
      see(frame, events, tick);
      if (frame.finished && Math.abs(frame.speed) < 0.02 && frame.routeS > def.finish + 3) return tick + 1;
    }
    return LIMIT;
  }
  const want = [];
  // -- on the game's whole city: what the cab does
  const controls = game.intersections.controls, rules = game.rules;
  const waits = [], red = new Map(rules.map((r) => [r, 0]));
  let was = null, since = 0, hits = 0, puts = 0, struck = 0, nearest = Infinity, last = null, top = 0, passed = 0;
  const ticks = drive(game, (frame, events, tick) => {
    const waiting = game.waiting();
    want.push(JSON.stringify([FRAME_FIELDS.map((k) => frame[k]), events, game.traffic.vehicles.map(snap), waiting]));
    for (const e of events) { if (e.type === 'hit') hits++; if (e.type === 'recover') puts++; }
    top = Math.max(top, frame.speed);
    for (const v of game.traffic.vehicles) {
      if (v.hitTime > 0) struck++;
      if (v.active && !v.gone) nearest = Math.min(nearest, Math.hypot(v.state.x - frame.x, v.state.z - frame.z));
    }
    // (the game's clock for this tick, as drivingRule read it: one more than the tick before the step)
    const clock = tick + 1;
    for (const rule of rules) {
      if (rule.kind !== 'signal') continue;
      const aspect = signalAspect(controls, rule.node, rule.edge, clock);
      red.set(rule, aspect === 'red' ? red.get(rule) + 1 : 0);
      // (the cab's middle over the line: the light has not been red for the last three seconds through)
      if (last !== null && last < rule.s + 1.5 && frame.routeS >= rule.s + 1.5) {
        passed++;
        assert.ok(red.get(rule) < 180, `the cab crossed the line at route metre ${rule.s.toFixed(0)} at tick ${tick} on a light ${(red.get(rule) / 60).toFixed(1)} s red`);
      }
    }
    last = frame.routeS;
    if (waiting.kind !== was) {
      if (was) waits.push({ kind: was, s: frame.routeS, seconds: (tick - since) / 60 });
      was = waiting.kind; since = tick;
    }
    if (waiting.kind === 'signal') {
      const rule = rules.find((r) => r.s >= frame.routeS - 2);
      assert.ok(rule && rule.kind === 'signal' && rule.s - frame.routeS < 4 && Math.abs(frame.speed) < 1, `standing at the line at tick ${tick}`);
      assert.notEqual(signalAspect(controls, rule.node, rule.edge, clock), 'green', `waiting at a green light at tick ${tick}`);
      assert.ok(waiting.greenIn > 0 && waiting.greenIn < 200, `green in ${waiting.greenIn} s`);
    }
  });
  assert.ok(ticks < LIMIT, 'the drive reached its stop');
  const end = game.frame(), stop = game.finishStop;
  assert.ok(Math.hypot(end.x - stop.x, end.z - stop.z) < 2.2, `stopped ${Math.hypot(end.x - stop.x, end.z - stop.z).toFixed(1)} m from the finish's stop`);
  assert.equal(hits, 0, 'the cab struck nothing');
  assert.equal(struck, 0, 'no traffic car was struck');
  assert.equal(puts, 0, 'the cab was never put back');
  assert.ok(nearest > 2.6, `the nearest a traffic car's middle came to the cab's was ${nearest.toFixed(1)} m`);
  const lights = waits.filter((w) => w.kind === 'signal');
  assert.ok(lights.length >= 4, `${lights.length} red lights waited at`);
  assert.ok(passed >= 20, `${passed} signals passed`);
  assert.ok(top > 15 && top <= 17.5, `top speed ${top.toFixed(1)} m/s`);
  // -- on the slice: the same drive
  let first = -1;
  const mine = drive(vision, (frame, events, tick) => {
    if (first < 0 && JSON.stringify([FRAME_FIELDS.map((k) => frame[k]), events, vision.traffic.vehicles.map(snap), vision.waiting()]) !== want[tick]) first = tick;
  });
  assert.equal(first, -1, `the slice's drive leaves the game's at tick ${first}`);
  assert.equal(mine, ticks);
  const waited = waits.reduce((sum, w) => sum + w.seconds, 0);
  console.log(`assisted among traffic: ${ticks} ticks (${Math.floor(ticks / 3600)}:${String(Math.round(ticks / 60) % 60).padStart(2, '0')}) equal on the slice and the whole city; ${passed} signals passed, ${lights.length} waited at for ${waited.toFixed(0)} s in all (${waits.map((w) => `${w.kind} at ${w.s.toFixed(0)} m ${w.seconds.toFixed(0)} s`).join(', ')}); nothing struck, nearest traffic car ${nearest.toFixed(1)} m, passes ${game.waiting().passing.completed}`);
});

test('a guided cab that stands stuck is stood on a clear stretch of its lane, as the game stands its own', async () => {
  const context = await wholeCity();
  const game = createDriveCore(sliceText, { traffic: true, context }), vision = createDriveCore(sliceText, { traffic: true });
  const route = vision.route;
  // (nose to a wall beside the Embarcadero: the first solid thing off the road, 3.2 m ahead of the cab's middle)
  let found = null;
  for (let s = 400; s < 600 && !found; s += 10) for (let d = 6; d < 22 && !found; d += 0.5) {
    const p = route.at(s, d);
    if (circleBlocked(vision.world, p.x, p.z, 0.3)) found = { s, d };
  }
  assert.ok(found, 'a wall beside the road');
  const p = route.at(found.s, found.d - 3.2), heading = route.at(found.s).heading + Math.PI / 2;
  for (const core of [game, vision]) core.placeCar({ x: p.x, z: p.z, heading, y: core.ground(p.x, p.z) });
  let put = null;
  for (let tick = 0; tick < 60 * 10; tick++) {
    const a = game.stepAssist({ gas: 1 }), b = vision.stepAssist({ gas: 1 });
    const ea = game.takeEvents().filter((e) => e.type === 'recover'), eb = vision.takeEvents().filter((e) => e.type === 'recover');
    assert.deepEqual(FRAME_FIELDS.map((k) => b[k]), FRAME_FIELDS.map((k) => a[k]), `tick ${tick}`);
    assert.deepEqual(eb, ea, `tick ${tick}`);
    if (ea.length && !put) {
      put = { tick, ...ea[0], frame: a };
      // (recovery.mjs: 3.5 s of trying without covering 0.85 m, then the first clear stretch of the lane, 4 m on)
      assert.ok(ea[0].stalled && tick >= 209 && tick < 60 * 6, `put back at tick ${tick}`);
      const on = route.at(ea[0].s, route.lane(ea[0].s));
      assert.ok(Math.hypot(a.x - on.x, a.z - on.z) < 0.01 && Math.abs(a.speed) < 1e-9, 'standing in its lane');
      assert.ok(ea[0].s > found.s && ea[0].s < found.s + 20);
    }
  }
  assert.ok(put, 'the stuck cab was stood on its lane');
  const end = vision.frame();
  assert.ok(end.routeS > put.s + 20 && Math.abs(end.routeD - route.lane(end.routeS)) < 0.6, 'and drives on');
  // (the player holding the brake is not a cab stuck: nothing is done for it)
  vision.placeCar({ x: p.x, z: p.z, heading, y: vision.ground(p.x, p.z) });
  for (let tick = 0; tick < 60 * 6; tick++) { vision.stepAssist({ gas: 1, brake: 1 }); assert.equal(vision.takeEvents().filter((e) => e.type === 'recover').length, 0); }
});
