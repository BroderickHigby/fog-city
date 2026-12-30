// node --test waterfront/flow/moves.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { MOVE, boxGap, createDetector, detect, resetDetector } from './moves.mjs';

const MPH = 0.44704;
/** A car as the sim hands it: standing on the flat, nothing touched for a long time. */
const car0 = (o = {}) => ({ x: 0, z: 0, heading: 0, speed: 0, lateral: 0, grounded: true, airTicks: 0, landingSpeed: 0, sinceContact: 600, hits: 0, impactSpeed: 0, personBumps: 0, ...o });

/** Run frames of `ticks` each; `at(t, car)` changes the car before frame t. Returns the events as 'type:tier@tick'. */
function run(d, car, frames, ticks = 2, at = () => {}, bodies = () => []) {
  const out = [];
  for (let f = 0; f < frames; f++) {
    at(f * ticks, car);
    const list = bodies(f * ticks, car);
    for (const e of detect(d, car, list, list.length, ticks)) out.push(e.type + ':' + e.tier + '@' + (f * ticks));
  }
  return out;
}
const types = (events) => events.map((e) => e.split(':')[0]);

test('boxGap: the gap between two bodies, 0 when they overlap, the same whichever way round', () => {
  // side by side, both heading north: 3 m between the centres, 0.95 m half widths
  assert.ok(Math.abs(boxGap(0, 0, 0, 2.2, 0.95, 3, 0, 0, 2.3, 0.95) - 1.1) < 1e-9);
  assert.equal(boxGap(0, 0, 0, 2.2, 0.95, 1, 0, 0, 2.3, 0.95), 0);
  // nose to tail: 6 m between the centres
  assert.ok(Math.abs(boxGap(0, 0, 0, 2.2, 0.95, 0, -6, 0, 2.3, 0.95) - 1.5) < 1e-9);
  // turned 90 degrees: the other body's length lies across
  assert.ok(Math.abs(boxGap(0, 0, 0, 2.2, 0.95, 4.5, 0, Math.PI / 2, 2.3, 0.95) - 1.25) < 1e-9);
  const a = boxGap(1, 2, 0.4, 2.2, 0.95, 4, -1, 2, 2.3, 1), b = boxGap(4, -1, 2, 2.3, 1, 1, 2, 0.4, 2.2, 0.95);
  assert.ok(Math.abs(a - b) < 1e-9);
});

test('the first frame only takes the baseline; an ordinary drive makes no events, and the same array comes back', () => {
  const d = createDetector(), car = car0({ speed: 15 });
  const first = detect(d, car, [], 0, 2);
  assert.equal(first.length, 0);
  const events = run(d, car, 300, 2, (t, c) => { c.z -= 15 * 2 / 60; });
  assert.deepEqual(events, []);
  assert.equal(detect(d, car, [], 0, 2), first);
  // (no ticks: nothing is read)
  assert.deepEqual(detect(d, car0({ x: 999 }), [], 0, 0), []);
});

test('a drift: a held slide on the ground, longer pays the next tier; it ends when the slide does', () => {
  const d = createDetector(), car = car0({ speed: 14 });
  detect(d, car, [], 0, 2);
  const slide = run(d, car, 90, 2, (t, c) => { c.lateral = t < 160 ? 3.4 : 0.5; });
  assert.deepEqual(slide, ['drift:1@' + (MOVE.drift[0] - 2), 'drift:2@' + (MOVE.drift[1] - 2), 'drift:3@' + (MOVE.drift[2] - 2)]);
  // a slide too short for the first tier is nothing
  const d2 = createDetector(), c2 = car0({ speed: 14 });
  detect(d2, c2, [], 0, 2);
  assert.deepEqual(run(d2, c2, 40, 2, (t, c) => { c.lateral = t < MOVE.drift[0] - 6 ? 3.4 : 0; }), []);
  // a slow slide (under slipSpeed) is no drift either
  const d3 = createDetector(), c3 = car0({ speed: 5 });
  detect(d3, c3, [], 0, 2);
  assert.deepEqual(run(d3, c3, 60, 2, (t, c) => { c.lateral = 3; }), []);
});

test('a slide that a touch began or broke counts for nothing more', () => {
  // a hit, then the car slides: no drift (the spin after a knock is not a move)
  const d = createDetector(), car = car0({ speed: 14 });
  detect(d, car, [], 0, 2);
  const after = run(d, car, 60, 2, (t, c) => { c.sinceContact = t === 0 ? 0 : t; c.lateral = 3.4; });
  assert.deepEqual(after, []);
  // a slide that reached its first tier and then touched a wall: no further tier
  const d2 = createDetector(), c2 = car0({ speed: 14 });
  detect(d2, c2, [], 0, 2);
  const broken = run(d2, c2, 60, 2, (t, c) => { c.lateral = 3.4; c.sinceContact = t === 40 ? 0 : t > 40 ? t - 40 : 600; });
  assert.deepEqual(broken, ['drift:1@' + (MOVE.drift[0] - 2)]);
});

test('air: tiers by the ticks off the ground; a soft straight landing is a move of its own, a hard one is not', () => {
  const fly = (landingSpeed, lateral = 0, airFor = 60) => {
    const d = createDetector(), car = car0({ speed: 25 });
    detect(d, car, [], 0, 2);
    return run(d, car, 60, 2, (t, c) => {
      if (t < airFor) { c.grounded = false; c.airTicks = t + 2; } else { c.grounded = true; c.airTicks = 0; c.landingSpeed = landingSpeed; c.lateral = t === airFor ? lateral : 0; }
    });
  };
  assert.deepEqual(fly(2), ['air:1@' + (MOVE.air[0] - 2), 'air:2@' + (MOVE.air[1] - 2), 'landing:1@' + (60 + MOVE.landingQuiet)]);
  assert.deepEqual(fly(9), ['air:1@' + (MOVE.air[0] - 2), 'air:2@' + (MOVE.air[1] - 2)]);
  // landing sideways is not clean
  assert.deepEqual(types(fly(2, 8)), ['air', 'air']);
  // a curb hop (a few ticks off the ground) is nothing
  assert.deepEqual(fly(1, 0, 6), []);
});

test('air that ends against something lands no bonus; a long flight reaches the top tier', () => {
  const d = createDetector(), car = car0({ speed: 25 });
  detect(d, car, [], 0, 2);
  const events = run(d, car, 80, 2, (t, c) => {
    if (t < 110) { c.grounded = false; c.airTicks = t + 2; } else { c.grounded = true; c.airTicks = 0; c.landingSpeed = 2; }
    if (t === 110) c.sinceContact = 0; else if (t > 110) c.sinceContact = t - 110;
  });
  assert.deepEqual(types(events), ['air', 'air', 'air']);
  assert.equal(events[2], 'air:3@' + (MOVE.air[2] - 2));
});

test('speed: 60, 80 and 100 mph, each held; it counts again only after the car has been under 50', () => {
  const d = createDetector(), car = car0();
  detect(d, car, [], 0, 2);
  const plan = [[200, 61], [100, 81], [20, 101], [60, 70], [200, 62], [100, 45], [200, 62]];
  const events = run(d, car, 440, 2, (t, c) => {
    let left = t;
    for (const [n, mph] of plan) { if (left < n) { c.speed = mph * MPH; return; } left -= n; }
  });
  assert.deepEqual(types(events), ['speed', 'speed', 'speed', 'speed']);
  assert.deepEqual(events.map((e) => e.split('@')[0]), ['speed:1', 'speed:2', 'speed:3', 'speed:1']);
  // (the last one comes after the dip under 50 mph, not after the one to 62)
  assert.ok(Number(events[3].split('@')[1]) > 680);
});

test('a hard hit is a crash and a light one a scrape; a person touched is a bump', () => {
  const hit = (impactSpeed, people = 0) => {
    const d = createDetector(), car = car0({ speed: 12 });
    detect(d, car, [], 0, 2);
    car.hits = people ? 0 : 1; car.personBumps = people; car.impactSpeed = impactSpeed; car.sinceContact = 0;
    return detect(d, car, [], 0, 2).map((e) => e.type);
  };
  assert.deepEqual(hit(MOVE.crash + 0.5), ['crash']);
  assert.deepEqual(hit(MOVE.crash - 1), ['scrape']);
  assert.deepEqual(hit(3, 1), ['bump']);
  // a hard stop while touching (the sim counts one hit per contact: this one was within its cooldown)
  const d = createDetector(), car = car0({ speed: 20 });
  detect(d, car, [], 0, 2);
  car.speed = 20 - MOVE.hardStop - 2; car.sinceContact = 0;
  assert.deepEqual(detect(d, car, [], 0, 2).map((e) => e.type), ['crash']);
  // braking hard without a touch is no crash
  const d2 = createDetector(), c2 = car0({ speed: 20 });
  detect(d2, c2, [], 0, 2);
  c2.speed = 20 - 2 * 0.18;
  assert.deepEqual(detect(d2, c2, [], 0, 2), []);
});

test('the car put somewhere else: far away, counters started again, or standing where it was fast with nothing touched', () => {
  const put = (change, ticks = 2) => {
    const d = createDetector(), car = car0({ speed: 20 });
    detect(d, car, [], 0, 2);
    change(car);
    return detect(d, car, [], 0, ticks).map((e) => e.type);
  };
  assert.deepEqual(put((c) => { c.x += 200; }), ['reset']);
  assert.deepEqual(put((c) => { c.hits = -1; }), ['reset']);
  assert.deepEqual(put((c) => { c.speed = 0; }), ['reset']);
  // a fast car that stops against a wall crashed; one that slowed over a long frame was not put anywhere
  assert.deepEqual(put((c) => { c.speed = 0; c.sinceContact = 0; }), ['crash']);
  assert.deepEqual(put((c) => { c.speed = 0.3; }, 90), ['stop']);
  // 30 m in a frame of 60 ticks at 20 m/s is driving, not a jump
  assert.deepEqual(put((c) => { c.z -= 20; }, 60), []);
});

test('the car stands: under stopSpeed for stopTicks, said once a stand', () => {
  const d = createDetector(), car = car0({ speed: 10 });
  detect(d, car, [], 0, 2);
  // it slows, stands a while, drives off and stands again
  const events = run(d, car, 200, 2, (t, c) => { c.speed = t < 10 ? 10 - t : t < 200 ? 1 : t < 260 ? 8 : 0; c.z -= c.speed * 2 / 60; });
  assert.equal(events.length, 2);
  assert.ok(events.every((e) => e.startsWith('stop')));
  const first = Number(events[0].split('@')[1]), second = Number(events[1].split('@')[1]);
  assert.ok(first >= 10 + MOVE.stopTicks - 2 && first <= 10 + MOVE.stopTicks + 4, String(first));
  assert.ok(second >= 260 + MOVE.stopTicks - 2 && second <= 260 + MOVE.stopTicks + 4, String(second));
});

/** The car north at `v` past a body on its `side` (-1 left, 1 right) with `gap` m between them, the body north at `bv`. */
function pass(gap, { v = 22, bv = 8, side = 1, hw = 0.95, frames = 120, touchAt = -1, d = createDetector(), key = 'car-1', extra = null, lateral = 0, air = false } = {}) {
  const car = car0({ speed: v, z: 40, lateral });
  const body = { key, x: side * (MOVE.halfWidth + hw + gap), z: 20, heading: 0, speed: bv, hl: 2.3, hw };
  const list = [body];
  if (extra) list.push(extra);
  detect(d, car, list, list.length, 2);
  const out = [];
  for (let f = 0; f < frames; f++) {
    car.z -= v * 2 / 60; body.z -= bv * 2 / 60;
    if (extra) extra.z -= (extra.speed ?? 0) * 2 / 60;
    car.sinceContact = touchAt >= 0 && f * 2 >= touchAt ? f * 2 - touchAt : 600;
    if (air) { car.grounded = false; car.airTicks = (f + 1) * 2; }
    for (const e of detect(d, car, list, list.length, 2)) out.push(e.type + ':' + e.tier);
  }
  return out;
}
/** Only the near-miss kinds of a pass (a drift or air of its own also counts in such a pass). */
const nearKinds = (events) => events.filter((e) => /^(near|nearDrift|nearAir|thread):/.test(e));

test('a near miss: a moving car passed within a meter and not touched; within the shave it is a close shave', () => {
  assert.deepEqual(pass(0.7), ['near:1']);
  assert.deepEqual(pass(MOVE.shave - 0.05), ['near:2']);
  assert.deepEqual(pass(0.7, { side: -1 }), ['near:1']);
  // further than the clearance: nothing
  assert.deepEqual(pass(MOVE.clearance + 0.3), []);
  // touched during the pass (the other car is beside from about tick 76 to 104): nothing
  assert.deepEqual(pass(0.5, { touchAt: 84 }), []);
  // alongside at nearly the same speed: nothing (no closing speed)
  assert.deepEqual(pass(0.5, { v: 12, bv: 10 }), []);
  // too slow: nothing
  assert.deepEqual(pass(0.5, { v: 7, bv: 0 }), []);
  // an oncoming car passed close: a near miss
  assert.deepEqual(pass(0.6, { bv: -10 }), ['near:1']);
});

test('the same car again soon is no new near miss; another one is', () => {
  const d = createDetector();
  assert.deepEqual(pass(0.6, { d, frames: 60 }), ['near:1']);
  assert.deepEqual(pass(0.6, { d, frames: 60 }), []);
  assert.deepEqual(pass(0.6, { d, frames: 60, key: 'car-2' }), ['near:1']);
});

test('threading: near misses on both sides at the same moment', () => {
  const other = { key: 'car-9', x: -(MOVE.halfWidth + 0.95 + 0.6), z: 20, heading: 0, speed: 8, hl: 2.3, hw: 0.95 };
  assert.deepEqual(pass(0.6, { extra: other }).sort(), ['near:1', 'near:1', 'thread:1']);
});

test('resetDetector forgets what was in progress', () => {
  const d = createDetector(), car = car0({ speed: 14, lateral: 3.4 });
  detect(d, car, [], 0, 2);
  run(d, car, 10, 2);
  assert.ok(d.slide > 0);
  resetDetector(d);
  assert.equal(d.slide, 0);
  assert.equal(d.fresh, true);
});

test('off the street (where people walk) nothing counts: a slide or a flight that leaves it stops, and it says so once', () => {
  // a drift that reaches its first tier, then slides onto the sidewalk
  const d = createDetector(), car = car0({ speed: 14 });
  detect(d, car, [], 0, 2, true);
  const out = [];
  for (let t = 0; t < 120; t += 2) {
    car.lateral = 3.4;
    for (const e of detect(d, car, [], 0, 2, t < 40)) out.push(e.type + ':' + e.tier);
  }
  assert.deepEqual(out, ['drift:1', 'offstreet:0']);
  // a slide begun off the street, a flight off it, and speed held off it: nothing
  const d2 = createDetector(), c2 = car0({ speed: 30 });
  detect(d2, c2, [], 0, 2, false);
  const offStreet = [];
  for (let t = 0; t < 300; t += 2) {
    c2.lateral = t < 100 ? 3.4 : 0;
    if (t >= 120 && t < 200) { c2.grounded = false; c2.airTicks = t - 118; } else { c2.grounded = true; c2.airTicks = 0; c2.landingSpeed = 1; }
    for (const e of detect(d2, c2, [], 0, 2, false)) offStreet.push(e.type);
  }
  assert.deepEqual(offStreet, []);
  // and no near miss is opened off the street
  const d3 = createDetector(), c3 = car0({ speed: 22, z: 40 });
  const body = { key: 'k', x: MOVE.halfWidth + 0.95 + 0.5, z: 20, heading: 0, speed: 8, hl: 2.3, hw: 0.95 };
  detect(d3, c3, [body], 1, 2, false);
  const near = [];
  for (let f = 0; f < 80; f++) { c3.z -= 22 * 2 / 60; body.z -= 8 * 2 / 60; for (const e of detect(d3, c3, [body], 1, 2, false)) near.push(e.type); }
  assert.deepEqual(near, []);
  assert.equal(d3.held, false);
});

test('synergy (issue 852): a near miss in a counted drift is a Drift-by, in counted air a Fly-by; each replaces the near miss', () => {
  // a slide held through the pass: the drift counts on its own, and the pass is a Drift-by, not a near miss
  const drifting = pass(0.6, { lateral: 3.4 });
  assert.ok(drifting.includes('drift:1'), drifting.join());
  assert.deepEqual(nearKinds(drifting), ['nearDrift:1']);
  assert.deepEqual(nearKinds(pass(MOVE.shave - 0.05, { lateral: 3.4 })), ['nearDrift:2']);
  // in the air through the pass: a Fly-by (air wins over a slide)
  const flying = pass(0.6, { air: true });
  assert.ok(flying.includes('air:1'), flying.join());
  assert.deepEqual(nearKinds(flying), ['nearAir:1']);
  assert.deepEqual(nearKinds(pass(MOVE.shave - 0.05, { air: true, lateral: 3.4 })), ['nearAir:2']);
  // on the ground with no slide: still a plain near miss
  assert.deepEqual(nearKinds(pass(0.6)), ['near:1']);
  // a slide that began just after a touch counts for nothing, so its pass is a plain near miss
  const dead = pass(0.6, { lateral: 3.4, touchAt: 0 });
  assert.ok(!dead.some((e) => e.startsWith('drift')), dead.join());
  assert.deepEqual(nearKinds(dead), ['near:1']);
});
