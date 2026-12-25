// Kerbs the car climbs, drops off and scrapes over (owner, 2026-11-30), kerb-physics.mjs.
// LC_ALL=C node --test waterfront/kerb-physics.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCar } from '../src/sim/car.ts';
import { buildWorld } from '../src/sim/world.ts';
import { DT } from '../src/sim/contract.ts';
import { restingSuspension, wheelSupports } from './suspension.mjs';
import { carLimits, stepCarBody } from './race/car-step.mjs';
import { RACE_TUNES } from './race/tune.mjs';
import { KERB, tyreSupport, edgeLoss, unstick } from './kerb-physics.mjs';
import { createImpactTracker } from './contact-effects/impacts.mjs';

const ROAD = { grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels: ['pavement', 'pavement', 'pavement', 'pavement'] };
const flat = buildWorld([{ tileId: 'flat', buildings: [], ground: null }]);
const IDLE = { throttle: 0, steer: 0, brake: 0, actions: 0 };
/** A kerb face along x at z = -10, `h` high to the north; `bevel` m across its face (curbs.mjs draws 0.24). */
const kerb = (h, { bevel = 0.02, down = false } = {}) => (x, z) => {
  const k = Math.max(0, Math.min(1, (-10 - z + bevel / 2) / bevel));
  return h * (down ? 1 - k : k);
};
/** A raised strip `w` m deep across the road, `h` high (a median or a streetcar island). */
const island = (h, w) => (x, z) => (z < -10 && z > -10 - w ? h : 0);

/** The car `deg` off the face's normal, its front tyres `gap` m short of the face, for `seconds`. */
function drive(contact, { v0 = 0, deg = 0, gap = 0.9, seconds = 4, input = () => IDLE, tune = null } = {}) {
  const head = (deg * Math.PI) / 180, back = 1.33 + gap + Math.abs(Math.sin(head));
  let car = { ...makeCar(-Math.sin(head) * back, -10 + Math.cos(head) * back, head), speed: v0 };
  let s = restingSuspension(wheelSupports(car, contact));
  const log = [];
  for (let i = 0; i < seconds * 60; i++) {
    const n = stepCarBody({ world: flat, car, input: { ...IDLE, ...input(car, i) }, obstacles: [], contacts: [], suspension: s,
      limits: carLimits(car, s, ROAD.wheels, 0, { manual: true, tune }), roadFeel: ROAD, tireHeight: contact, dt: DT });
    log.push({ before: car, prev: s, car: n.car, s: n.suspension, v: Math.hypot(n.car.speed, n.car.lateral) });
    car = n.car; s = n.suspension;
  }
  return log;
}
/**
 * Over a kerb `h` high: the speed lost against the same drive on a flat road (per cent), when all four
 * tyres are up (or down), how far the body rose over its new rest, the strongest jolt and the floor.
 */
function cross(v0, deg, h, o = {}) {
  const a = drive(kerb(h, o), { v0, deg, ...o }), f = drive(() => 0, { v0, deg, ...o });
  const done = a.findIndex((l) => (o.down ? l.s.supports.every((x) => x < 1e-6) : l.s.supports.every((x) => x > h - 1e-6)));
  const start = a.findIndex((l, i) => i > 0 && l.s.supports.some((x, j) => Math.abs(x - a[i - 1].s.supports[j]) > 1e-6));
  const end = done < 0 ? a.length - 1 : Math.min(a.length - 1, done + 3);
  let over = -9, under = 9, jolt = 0, floor = 0;
  for (let i = Math.max(0, start); i < Math.min(a.length, end + 30); i++) {
    const rest = o.down ? (i >= done ? 0 : h) : i >= done ? h : 0;
    over = Math.max(over, a[i].s.offset - rest);
    under = Math.min(under, a[i].s.offset - rest);
    jolt = Math.max(jolt, a[i].s.impact);
    floor = Math.max(floor, a[i].s.kerb?.floor ?? 0);
  }
  return { done: done < 0 ? null : done * DT, loss: (1 - a[end].v / f[end].v) * 100, over, under, jolt, floor, log: a };
}

test('the tyre is a disc: it meets a step with its front and rolls round the edge; a flat road is the road', () => {
  const step = kerb(0.23);
  assert.equal(tyreSupport(() => 0.4, 3, 7, 0, -1), 0.4);
  assert.equal(tyreSupport(step, 0, -9.5, 0, -1), 0, 'the edge 0.5 m ahead: not touched');
  const touch = [0.3, 0.2, 0.1, 0].map((d) => tyreSupport(step, 0, -10 + d, 0, -1));
  for (let k = 1; k < touch.length; k++) assert.ok(touch[k] > touch[k - 1], 'the hub rises as the edge comes under it: ' + touch);
  assert.ok(touch[0] > 0 && touch[0] < 0.1 && Math.abs(touch[3] - 0.23) < 0.012, String(touch));
  // (the same both ways: rolling off a step the hub comes down round the edge)
  assert.equal(tyreSupport(step, 0, -10 + 0.2, 0, 1), touch[1]);
  // A ramp loses no energy to a strike: only the lift, whatever its length. The same rise met as a steep
  // edge costs more; a steep edge loses a share that falls with speed.
  const ramp = edgeLoss(10, 0.01, 0.17, DT);
  assert.ok(Math.abs(ramp - (10 - Math.sqrt(10 * 10 - 2 * KERB.liftShare * 9.81 * 0.01))) < 1e-12, 'the energy to lift one corner 1 cm: ' + ramp);
  assert.equal(edgeLoss(10, 0.01, 0.1, DT), ramp, 'a shorter gentle ramp of the same rise');
  assert.ok(edgeLoss(10, 0.01, 0.005, DT) > ramp * 1.5, 'the same rise as an edge strikes');
  assert.equal(edgeLoss(10, 0, 0.17, DT), 0, 'no rise, no loss');
  assert.equal(edgeLoss(0, 0.1, 0.1, DT), 0, 'not moving into the face, no loss');
  assert.equal(edgeLoss(-3, 0.1, 0.1, DT), 0);
  assert.ok(edgeLoss(10, 0.002, 0.17, DT) < 0.002 * 10);
  assert.ok(edgeLoss(5, 0.1, 0.1, DT) / 5 > edgeLoss(30, 0.1, 0.6, DT) / 30);
});

test('climbing a 23 cm step at 5, 15 and 30 m/s: a jolt and a bounce, a loss that falls with speed', () => {
  const r = [5, 15, 30].map((v) => cross(v, 0, 0.23));
  for (const c of r) {
    assert.ok(c.done !== null, 'all four tyres climb');
    assert.ok(c.jolt > 0.5, 'the springs take a jolt: ' + c.jolt);
    // (firm springs, 2026-12-24: 8 cm is a hop, and the owner asked for less bounce)
    assert.ok(c.over > 0.08, 'the body bounces over its new rest: ' + c.over);
  }
  assert.ok(r[0].loss > 15 && r[0].loss < 32, '5 m/s loses ' + r[0].loss.toFixed(1) + ' %');
  assert.ok(r[1].loss > 3 && r[1].loss < 10, '15 m/s loses ' + r[1].loss.toFixed(1) + ' %');
  assert.ok(r[2].loss > 1.5 && r[2].loss < 6, '30 m/s loses ' + r[2].loss.toFixed(1) + ' %');
  assert.ok(r[0].loss > r[1].loss && r[1].loss > r[2].loss);
  // The game's own kerb face (curbs.mjs: a 0.24 m bevel) the same way.
  const game = [5, 15, 30].map((v) => cross(v, 0, 0.23, { bevel: 0.24 }).loss);
  assert.ok(game[0] > game[1] && game[1] > game[2], String(game));
});

test('the loss grows with the step and falls with the angle; along the kerb nothing', () => {
  const byHeight = [0.1, 0.16, 0.23, 0.25].map((h) => cross(5, 0, h).loss);
  for (let k = 1; k < byHeight.length; k++) assert.ok(byHeight[k] > byHeight[k - 1], String(byHeight));
  const byAngle = [0, 20, 45].map((d) => cross(5, d, 0.23));
  assert.ok(byAngle.every((c) => c.done !== null), 'it climbs at 20 and 45 degrees');
  assert.ok(byAngle[0].loss > byAngle[1].loss && byAngle[1].loss > byAngle[2].loss, byAngle.map((c) => c.loss).join(' '));
  // (at 30 m/s the angle matters little: the strike is a small share of the speed at every angle)
  const fast = [0, 20, 45].map((d) => cross(30, d, 0.23).loss);
  assert.ok(fast.every((l) => l > 1 && l < 6), String(fast));
  const along = cross(15, 90, 0.23);
  assert.equal(along.done, null);
  assert.ok(Math.abs(along.loss) < 0.01 && along.log.every((l) => !l.s.kerb), 'running beside a kerb costs nothing');
});

test('at walking speed head-on the front tyres climb slowly, and the car goes on', () => {
  const log = drive(kerb(0.23), { gap: 0.3, input: () => ({ throttle: 0.25 }), seconds: 6 });
  const first = log.findIndex((l) => l.s.supports[0] > 0.001), up = log.findIndex((l) => l.s.supports[0] > 0.22);
  const all = log.findIndex((l) => l.s.supports.every((x) => x > 0.22));
  assert.ok(first >= 0 && up > first);
  const climb = (up - first) * DT;
  assert.ok(climb > 0.3 && climb < 1.5, 'the front tyres take ' + climb.toFixed(2) + ' s to climb');
  assert.ok(Math.max(...log.slice(first, up).map((l) => l.v)) < 2.5, 'slowly');
  assert.ok(all > up, 'the rear tyres follow');
  assert.ok(log.every((l) => !l.s.kerbNudges), 'no push was needed');
  // Coasting in at walking speed the face holds it, as a real kerb does.
  const coast = drive(kerb(0.23), { v0: 1, gap: 0.1, seconds: 3 });
  assert.ok(coast.at(-1).s.supports.some((x) => x < 0.22) && coast.at(-1).v < 0.05);
});

test('down a 23 cm step: a drop and a thump, no speed lost', () => {
  for (const v of [5, 15]) {
    const c = cross(v, 0, 0.23, { down: true });
    assert.ok(c.done !== null);
    assert.ok(Math.abs(c.loss) < 0.5, v + ' m/s loses ' + c.loss.toFixed(2) + ' %');
    assert.ok(c.under < -0.08, 'the body drops past its rest: ' + c.under.toFixed(3));
    assert.ok(c.log.some((l) => l.s.groundedWheels < 4), 'the tyres leave the stone');
    assert.ok(c.jolt > 0.1, 'and land with a thump: ' + c.jolt);
  }
});

test('high-centred on a raised strip, the floor slides on it with friction and the car keeps moving', () => {
  const tracker = createImpactTracker();
  const log = drive(island(0.3, 1.0), { v0: 1, gap: 0.3, input: () => ({ throttle: 0.21 }), seconds: 8 });
  const on = log.filter((l) => l.s.kerb?.floor > 0);
  assert.ok(on.length > 10, 'the floor rides on the strip for ' + on.length + ' ticks');
  assert.ok(on.some((l) => l.s.kerb.floor > 0.5 * 9.81 * 1400 * 0.25), 'and carries real weight');
  // (friction: the floor's slide slows the car against the same drive on a flat road)
  const flatRun = drive(() => 0, { v0: 1, gap: 0.3, input: () => ({ throttle: 0.21 }), seconds: 8 });
  assert.ok(log.at(-1).car.z > flatRun.at(-1).car.z, 'the slide costs distance');
  assert.ok(log.at(-1).car.z < -10 - 1.0 - 2.5 && log.at(-1).v > 1, 'past the strip and moving: z ' + log.at(-1).car.z.toFixed(1));
  // The scrape hook (street-audio voices.scrape) hears the floor while it slides; no sound plays in a test.
  let scraped = 0;
  for (const l of log) {
    const { scrape } = tracker.update({ before: l.before, car: l.car, prevSusp: l.prev, susp: l.s, contacts: [], obstacles: [] });
    if (scrape?.key === 'floor') scraped++;
  }
  assert.ok(scraped > 0, 'scrape offered');
});

test('never stuck: held still on a kerb with the throttle open for 2 s, a small push frees it', () => {
  // A 32 cm strip 1.4 m deep: the floor lands on it between the axles at a crawl.
  const hold = (v) => (car) => ({ throttle: Math.max(0, Math.min(1, 0.25 + (v - car.speed) * 2)) });
  const log = drive(island(0.32, 1.4), { v0: 0.5, gap: 0.3, input: hold(0.5), seconds: 10 });
  const nudges = log.at(-1).s.kerbNudges ?? 0;
  assert.ok(nudges >= 1, 'pushed free');
  assert.ok(log.at(-1).car.z < -10 - 1.4 - 1, 'over the strip: z ' + log.at(-1).car.z.toFixed(1));
  assert.ok(log.slice(-20).every((l) => !(l.s.kerb?.floor > 0)) && log.slice(-60).every((l) => l.v > KERB.stuck.speed), 'off its floor and rolling on');
  let still = 0, worst = 0;
  for (const l of log) { still = l.v < KERB.stuck.speed ? still + DT : 0; worst = Math.max(worst, still); }
  assert.ok(worst <= KERB.stuck.after + 0.1, 'never still more than 2 s: ' + worst.toFixed(2));
  // The rule itself: only on a kerb, only with the throttle (or reverse) held, only after 2 s.
  const s = { ...restingSuspension([0, 0, 0.2, 0.2]) }, car = { ...makeCar(0, 0, 0), speed: 0 };
  let u = { car, suspension: s };
  for (let i = 0; i < 119; i++) u = unstick(u.car, u.suspension, { throttle: 1 }, DT);
  assert.equal(u.car.speed, 0);
  u = unstick(u.car, u.suspension, { throttle: 1 }, DT);
  assert.equal(u.car.speed, KERB.stuck.push);
  let idle = { car, suspension: s };
  for (let i = 0; i < 200; i++) idle = unstick(idle.car, idle.suspension, IDLE, DT);
  assert.equal(idle.car.speed, 0, 'a parked car stays put');
  let road = { car, suspension: restingSuspension() };
  for (let i = 0; i < 200; i++) road = unstick(road.car, road.suspension, { throttle: 1 }, DT);
  assert.equal(road.car.speed, 0, 'not on a flat road');
  let held = { car: { ...car, sinceContact: 0 }, suspension: s };
  for (let i = 0; i < 200; i++) held = unstick(held.car, held.suspension, { throttle: 1 }, DT);
  assert.equal(held.car.speed, 0, 'not against a wall or a car');
  let back = { car, suspension: s };
  for (let i = 0; i < 121; i++) back = unstick(back.car, back.suspension, { brake: 1 }, DT);
  assert.equal(back.car.speed, -KERB.stuck.push, 'reverse frees it backwards');
});

test('a flat road is untouched: no kerb state, no floor, at every race tune', () => {
  for (const tune of [null, RACE_TUNES.taxi]) {
    const log = drive(() => 0, { v0: 30, seconds: 3, tune, input: (c, i) => ({ throttle: i < 60 ? 1 : 0, steer: i < 90 ? 1 : -1, brake: i > 120 ? 1 : 0 }) });
    assert.ok(log.every((l) => !l.s.kerb && !l.s.kerbStill));
  }
});
