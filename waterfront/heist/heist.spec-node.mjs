// Run: node --test waterfront/heist/heist.spec-node.mjs
// The whole heist without a picture: the boats on the real Bay, the car on the real bridge, the stages and the pay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { meshGroundHeight, circleBlocked } from '../../src/sim/world.ts';
import { onWater } from '../../src/sim/boundary.ts';
import { makeCar } from '../../src/sim/car.ts';
import { stepCarBody, standStill, carLimits } from '../race/car-step.mjs';
import { restingSuspension, wheelSupports } from '../suspension.mjs';
import { inBridgeWay } from '../presidio/bridge-way.mjs';
import { LANES, SIZE, boatState, laneTrack } from '../bay-water/lanes.mjs';
import { BARGE, BERTH, CAR, CHANNEL, GOLD, HOME, LANDING, PATROL, PAY, PIER, RAMPS, ROUTE, SPOT, TIP } from './plan.mjs';
import { BOAT, bayWorld, dropCrumb, hullPush, hullsNear, launch, PATROL_BOAT, stepBoat, stepPatrol } from './boat.mjs';
import { createDeck, DECK, FINISH, fromBridge, modelHeight, toBridge } from './deck.mjs';
import { islandPush } from './island.mjs';
import { GOALS, HOLD, payOf, PIER_SECONDS, STAGES, starsOf, startRun, stepRun } from './run.mjs';

const read = (name) => JSON.parse(readFileSync(new URL(`../../public/tiles/sf/${name}`, import.meta.url), 'utf8'));
const roads = read('roads.json');
const { world } = prepareWorld(new Uint8Array(readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url))), roads, read('boundary.json'));
const bay = bayWorld(world), ground = (x, z) => meshGroundHeight(world, x, z);
// (the city's outline ends in the middle of the Bay, so "water" is: no land under it and no shore wall at it)
const wet = (p, r) => ground(p.x, p.z) < .5 && !circleBlocked(bay, p.x, p.z, r);
const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a)), far = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
const lanes = LANES.map((lane) => ({ lane, track: lane.mode === 'pingpong' ? laneTrack(lane) : undefined }));

test('every place is where it can be: water under the boats, street under the car', () => {
  for (const p of [BERTH, CHANNEL, BARGE, TIP, LANDING, ...PATROL, ...GOLD, ...RAMPS]) {
    assert.ok(wet(p, BOAT.radius), `${p.x}, ${p.z} is water`);
    assert.equal(islandPush(p.x, p.z, 8), null, `${p.x}, ${p.z} is clear of Alcatraz`);
  }
  for (const p of [SPOT, PIER, CAR, HOME, ...ROUTE]) assert.ok(!onWater(world.walls.shore, p.x, p.z) && !circleBlocked(world, p.x, p.z, 1.2), `${p.x}, ${p.z} is open street`);
  assert.ok(far(SPOT, PIER) > 700 && far(SPOT, PIER) < 1000, 'half a mile to the pier');
});

/** A driver at the boat's wheel: `gas` 0..1, and whether it goes for the crates. */
function sail({ gas = 1, crates = true, t0 = 0 }) {
  let boat = launch(BERTH), run = startRun('out'), patrols = [], crumbs = [], t = 0, tip = false, jumps = 0, inPlace = 0, gone = false;
  while (t < 300 && !run.over && run.stage !== 'bridge') {
    t += 1 / 60;
    const hulls = hullsNear(lanes.map(({ lane, track }) => ({ ...boatState(lane, t0 + t, track), ...SIZE[lane.kind] })), boat.x, boat.z);
    let aim = BARGE;
    if (run.stage === 'out') { gone ||= boat.z < CHANNEL.z; if (!gone) aim = CHANNEL; }
    else {
      tip ||= far(boat, TIP) < 60;
      const next = crates && GOLD.find((g) => !run.crates.includes(g.id) && (g.x - boat.x) * (LANDING.x - boat.x) + (g.z - boat.z) * (LANDING.z - boat.z) > 0);
      aim = tip ? next || LANDING : TIP;
    }
    const events = [], off = turn(Math.atan2(aim.x - boat.x, boat.z - aim.z) - boat.heading), power = run.stage === 'out' ? 1 : gas;
    boat = stepBoat(boat, { throttle: power, steer: Math.max(-1, Math.min(1, off * 2.5)) }, { world: bay, hulls, ramps: RAMPS, rocks: islandPush, events, top: BOAT.top * (power || 1) });
    jumps += events.filter((e) => e.type === 'jump').length;
    if (run.stage === 'away') {
      dropCrumb(crumbs, boat);
      patrols = patrols.map((p, i) => stepPatrol(p, i, 3, boat, { world: bay, hulls, rocks: islandPush, crumbs, others: patrols.filter((_, j) => j !== i), t }));
    }
    const list = [];
    run = stepRun(run, { me: boat, beside: patrols.filter((p) => far(p, boat) < PATROL_BOAT.reach).length }, 1 / 60, list);
    if (list.some((e) => e.type === 'stage' && e.stage === 'away')) patrols = PATROL.map((p) => launch({ ...p, heading: BARGE.heading }, 12));
    assert.ok(ground(boat.x, boat.z) < .5, `the boat stays on the water (${boat.x.toFixed(0)}, ${boat.z.toFixed(0)})`);
    inPlace = Math.max(inPlace, ...patrols.map((p) => far(p, boat)));
  }
  return { run, boat, t, jumps };
}
test('a good driver takes all the gold and gets away; one that stops is caught', () => {
  const good = sail({});
  assert.equal(good.run.stage, 'bridge');
  assert.equal(good.run.crates.length, GOLD.length);
  assert.ok(good.t > 90 && good.t < 170, `two minutes by boat (${good.t.toFixed(0)} s)`);
  assert.ok(good.jumps >= 1, 'a floating ramp throws the boat up');
  const plain = sail({ crates: false, t0: 700 });
  assert.equal(plain.run.stage, 'bridge');
  const lazy = sail({ gas: 0 });
  assert.equal(lazy.run.over, 'caught');
  assert.ok(lazy.run.t < 40);
});

test('a boat does not pass a ship, and steps give the same boat again', () => {
  const ship = { x: 0, z: -200, heading: Math.PI / 2, speed: 5, ...SIZE.ship };
  let a = launch({ x: 0, z: 0, heading: 0 }, 50);
  for (let i = 0; i < 600; i++) a = stepBoat(a, { throttle: 1, steer: 0 }, { hulls: [ship] });
  assert.ok(a.z > ship.z, 'it stays on its side of the hull');
  assert.equal(hullPush(ship, a.x, a.z, BOAT.radius - .1), null);
  const b = Object.freeze(launch({ x: 0, z: 0, heading: 1 }, 20));
  assert.deepEqual(stepBoat(b, { throttle: 1, steer: .4 }), stepBoat(b, { throttle: 1, steer: .4 }));
});

test('the bridge road: over the ground, no steep step, on to the deck, and only at its own height', () => {
  const deck = createDeck(ground);
  deck.ramp.forEach((p, i) => {
    assert.ok(p.y >= ground(p.x, p.z) - .01);
    if (i) assert.ok(Math.abs(p.y - deck.ramp[i - 1].y) / (p.s - deck.ramp[i - 1].s) < .12, 'under 12% steep');
    assert.ok(inBridgeWay(p.x, p.z), 'no tree stands there (presidio/bridge-way.mjs)');
  });
  const end = deck.ramp.at(-1), t = toBridge(end.x, end.z);
  assert.ok(Math.abs(t.t - DECK.south) < .5 && Math.abs(end.y - deck.height(end.x, end.z)) < .05);
  for (const s of [-800, -400, 0, 640, FINISH]) {
    const p = fromBridge(s, 3), y = modelHeight(s);
    assert.ok(deck.on(p.x, p.z, y), 'a car up there is on it');
    assert.ok(!deck.on(p.x, p.z, 4), 'a car on the road under it is not');
  }
});

test('a car drives from Merchant Rd over the bridge, and the rails hold it', () => {
  const deck = createDeck(ground), rails = deck.world(world), road = { wheels: Array(4).fill('pavement'), wheelDrag: null, drag: 0, grip: 1, soft: 0 }, level = () => 0;
  for (const push of [0, .5]) { // (steady hands, and hands that pull it into the rail)
    const foot = deck.ramp[1];
    let car = { ...makeCar(foot.x, foot.z, foot.heading, foot.y), speed: 15 }, springs = restingSuspension(wheelSupports(car, level)), t = 0;
    for (; t < 150 && toBridge(car.x, car.z).t < FINISH; t += 1 / 60) {
      const at = toBridge(car.x, car.z), on = at.t > DECK.south - 5;
      const goal = on ? fromBridge(at.t + 40, 4.7) : deck.ramp.find((p) => p.s > 25 && (p.x - car.x) * Math.sin(car.heading) - (p.z - car.z) * Math.cos(car.heading) > 14) ?? fromBridge(DECK.south + 10);
      const off = turn(Math.atan2(goal.x - car.x, car.z - goal.z) - car.heading), pull = on && Math.floor(t) % 9 < 2 ? push : 0;
      const input = { throttle: car.speed > (on ? 45 : 22) ? 0 : 1, steer: Math.max(-1, Math.min(1, off * 2 + pull)), brake: 0, actions: 0 };
      const contacts = [], limits = carLimits(car, springs, road.wheels, 0, { manual: true });
      ({ car, suspension: springs } = stepCarBody({ world: rails, car, input, contacts, suspension: springs, limits, roadFeel: road, tireHeight: level, dt: 1 / 60, player: true, rideSurface: deck.rideSurface(car) }));
      assert.ok(car.y > 50, `it never falls (${car.y.toFixed(1)} m at ${at.t.toFixed(0)})`);
      assert.ok(at.t < DECK.south || Math.abs(at.c) < 13.4, 'it stays between the rails');
    }
    assert.ok(toBridge(car.x, car.z).t >= FINISH, `it got across in ${t.toFixed(0)} s`);
    const back = deck.back(car);
    assert.ok(deck.on(back.x, back.z, back.y));
  }
});

test('a car that is put back on the bridge stands on the deck, and does not fall through it into the sea', () => {
  const deck = createDeck(ground), rails = deck.world(world), level = () => 0;
  for (const [t, c] of [[DECK.south + 5, 0], [-300, 9], [0, -9], [640, 12], [FINISH + 60, 0]]) {
    const at = fromBridge(t, c), p = deck.back({ x: at.x, z: at.z, y: modelHeight(t) }), put = makeCar(p.x, p.z, p.heading, p.y);
    const { car } = standStill({ world: rails, car: put, suspension: restingSuspension(wheelSupports(put, level)), tireHeight: level, rideSurface: deck.rideSurface(put), dt: 1 / 60 });
    assert.ok(Math.abs(car.y - p.y) < .1, `at ${t} m it stands at ${car.y.toFixed(1)} m, the deck is at ${p.y.toFixed(1)} m`);
    assert.ok(deck.on(car.x, car.z, car.y) && car.grounded);
  }
  // (main.js puts every car to rest before it shows: on the road of the outing, when there is one)
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8'), put = main.slice(main.indexOf('function recoverCab('), main.indexOf('curbs.stream.reset(car);', main.indexOf('function recoverCab(')));
  assert.match(put, /outing\?\.deck\?\.\(put\)/);
  assert.match(put, /restingCar\(\{ world: road\?\.world \?\? world, car: put, [^\n]*rideSurface: road\?\.rideSurface/);
});

test('the car\'s own hints ("Hold RB to drift", "Press R to reset") go when the boat takes over: nothing takes them away out there', () => {
  // (they step with the car, and in the boat main.js steps the outing alone)
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8'), from = main.indexOf('function setOuting(next)');
  assert.match(main.slice(from, main.indexOf('\n  }\n', from)), /if \(next\?\.drive\) \{ controlHints\.hide\(\); resetHint\.update\(\{ car, driving: false, dt: DT \}\); \}/);
  const alone = main.slice(main.indexOf('function driveOuting()'), main.indexOf('function step()', main.indexOf('function driveOuting()')));
  assert.ok(alone.length > 200 && !/controlHints|resetHint/.test(alone));
});

test('the stages: a clock to the pier, a meter for the chasers, a retry from the stage that failed', () => {
  assert.deepEqual(Object.keys(GOALS), [...STAGES]);
  for (const text of Object.values(GOALS)) assert.ok(text.length <= 28);
  let run = startRun(), events = [];
  for (let i = 0; i < PIER_SECONDS * 60 + 5; i++) run = stepRun(run, { me: SPOT }, 1 / 60, events);
  assert.equal(run.over, 'late');
  run = stepRun(startRun(), { me: PIER }, 1 / 60, events = []);
  assert.equal(run.stage, 'out');
  assert.deepEqual(events.map((e) => e.type), ['stage']);
  run = { ...startRun('away'), crates: [0, 1, 2, 3] };
  for (let i = 0; i < HOLD * 60 + 5; i++) run = stepRun(run, { me: TIP, beside: 1 }, 1 / 60, []);
  assert.equal(run.over, 'caught');
  assert.deepEqual(startRun('away', run).crates, [], 'the crates of that stage are given back');
  const won = stepRun({ ...startRun('bridge', { ...run, crates: [0, 1, 2, 3, 4] }) }, { me: HOME, across: true }, 1 / 60, []);
  assert.equal(won.over, 'done');
  assert.equal(payOf(won), PAY.job + 5 * PAY.crate);
  assert.equal(starsOf(won), 2);
  assert.equal(starsOf({ crates: [] }), 1);
  assert.equal(starsOf({ crates: GOLD.map((g) => g.id) }), 3);
});
