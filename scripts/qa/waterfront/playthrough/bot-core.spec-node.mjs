// The playthrough bot's pure parts (bot-core.mjs) and the report (report.mjs): node --test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAND, SKILLS, seeded, varySkill, speedPlan, driveInput, alongPath, planAround, nosePlan, rocketTarget, padFor, createStuck, stepStuck, createProgress, stepProgress, shiftTotal, withoutLoopPay, pressFor, pressHeld } from './bot-core.mjs';
import { readdirSync, readFileSync } from 'node:fs';
import { MEANING, places, failures, summarize, markdown } from './report.mjs';

// A straight street north (heading 0: -z), and one that turns right (east) after 60 m on a 12 m radius.
const straight = (d) => ({ x: 0, z: -d, heading: 0 });
function bend(d) {
  const R = 12, arc = R * Math.PI / 2;
  if (d <= 60) return { x: 0, z: -d, heading: 0 };
  if (d >= 60 + arc) return { x: R + (d - 60 - arc), z: -60 - R, heading: Math.PI / 2 };
  const a = (d - 60) / R;
  return { x: R - R * Math.cos(a), z: -60 - R * Math.sin(a), heading: a };
}
const car = (over = {}) => ({ x: 0, z: 0, heading: 0, speed: 0, lateral: 0, yawRate: 0, ...over });
const thing = (over = {}) => ({ id: 'a', kind: 'kerb', x: 0, z: -20, heading: 0, speed: 0, r: .95, ...over });

test('the same seed gives the same driver, another seed another one', () => {
  const a = varySkill(SKILLS.average, seeded(7)), b = varySkill(SKILLS.average, seeded(7)), c = varySkill(SKILLS.average, seeded(8));
  assert.deepEqual(a, b);
  assert.notEqual(a.top, c.top);
  assert.ok(Math.abs(a.top / SKILLS.average.top - 1) <= .12);
});

test('the speed plan: full speed on a straight street, slower before a bend, slowest when the bend is here', () => {
  assert.equal(speedPlan(straight, 20, 5, 4.5), 20);
  const far = speedPlan(bend, 20, 5, 4.5), near = speedPlan((d) => bend(d + 50), 20, 5, 4.5), inside = speedPlan((d) => bend(d + 62), 20, 5, 4.5);
  assert.ok(inside < near && near < far && far <= 20, `${inside} < ${near} < ${far}`);
  assert.ok(inside < 8.2 && inside > 7.2, `a 12 m bend at 5 m/s^2 is about 7.7 m/s: ${inside}`);
  // (and the speed 10 m before it leaves room to brake down to that at the planned 4.5 m/s^2)
  assert.ok((near * near - inside * inside) / (2 * 4.5) <= 10, `${near}`);
});

test('a fast driver sees a bend from as far as it needs to brake for it', () => {
  // (44 m/s at 6.5 m/s^2 needs 142 m of road to come down to the bend's 9 m/s: past the 130 m of a slower driver's look)
  const { raceTop, lat, brake } = SKILLS.expert, ahead = (m) => (d) => bend(d + 60 - m);
  const corner = speedPlan(ahead(-2), raceTop, lat, brake);
  assert.equal(speedPlan(ahead(200), raceTop, lat, brake), raceTop, 'far enough: full speed');
  for (const m of [135, 120, 100, 60]) {
    const v = speedPlan(ahead(m), raceTop, lat, brake);
    assert.ok(v < raceTop && (v * v - corner * corner) / (2 * brake) <= m, `${m} m before the bend: ${v}`);
  }
});

test('the driver: gas on an open street, steers back to the path, brakes when it is too fast', () => {
  const go = driveInput(car(), straight, SKILLS.average);
  assert.ok(go.throttle > .9 && go.brake === 0 && Math.abs(go.steer) < .01);
  const left = driveInput(car({ x: -2, speed: 10 }), straight, SKILLS.average);
  assert.ok(left.steer > .1, 'left of the path: steer right');
  const near = car({ x: -.2, speed: 10 }), sharp = driveInput(near, straight, SKILLS.average, { turn: 2 });
  assert.ok(Math.abs(sharp.steer * 2 - driveInput(near, straight, SKILLS.average).steer) < 1e-9, 'half the wheel in a car that turns twice as hard');
  const fast = driveInput(car({ speed: 30 }), straight, SKILLS.average);
  assert.ok(fast.throttle === 0 && fast.brake > .5);
});

test('the driver pulls up at a stop and says so when it stands there', () => {
  const stop = { x: 2, z: -30, heading: 0 };
  const far = driveInput(car({ z: -10, speed: 12 }), straight, SKILLS.average, { stop: { ...stop, along: 20 } });
  assert.ok(far.limit < 12 && far.limit > 6 && far.brake > 0, `it slows for the stop: ${far.limit}`);
  const there = driveInput(car({ x: 1.5, z: -29, speed: .2 }), straight, SKILLS.average, { stop: { ...stop, along: 1 } });
  assert.equal(there.limit, 0);
  assert.equal(driveInput(car({ x: 1.5, z: -29, speed: -.01 }), straight, SKILLS.average, { stop: { ...stop, along: 1 } }).throttle, 0, 'no gas under the brake');
  assert.ok(there.arrived && there.brake === 1);
  const past = driveInput(car({ x: 1.5, z: -42, speed: 0 }), straight, SKILLS.average, { stop: { ...stop, along: -12 } });
  assert.ok(past.reverse > 0 && past.throttle === 0, 'gone past: it backs up');
});

test('a stop that the path comes to later is not braked for on the way past it, and is not backed away from', () => {
  // (the path goes north past a stop on the far side of the street, round a block, and back south to it in 300 m)
  const stop = { x: 3, z: -10, heading: Math.PI };
  const by = driveInput(car({ speed: 12 }), straight, SKILLS.average, { stop: { ...stop, along: 300 } });
  assert.ok(by.limit > 12 && by.throttle > .9 && by.brake === 0 && by.reverse === 0, `it drives on round the block: ${JSON.stringify(by)}`);
  // (a stop given only by where it is: near when the car is, as before)
  const crow = driveInput(car({ speed: 12 }), straight, SKILLS.average, { stop });
  assert.ok(crow.limit < 12 && crow.brake > 0, `${JSON.stringify(crow)}`);
  // (facing north, 12 m short of a stop that faces south: the stop is in front of the car, so it goes on to it)
  const facing = driveInput(car({ x: 3 }), straight, SKILLS.average, { stop: { ...stop, z: -12 } });
  assert.ok(facing.reverse === 0 && facing.throttle > 0 && !facing.arrived, `${JSON.stringify(facing)}`);
});

test('far off the path, the driver aims back at it, and slows for the turn onto it', () => {
  // (on the path: the aim is down it, as far as the driver looks)
  const on = driveInput(car({ speed: 10 }), straight, SKILLS.average);
  assert.ok(Math.abs(on.aim.z + 11.5) < .01 && on.limit === SKILLS.average.top, JSON.stringify(on));
  // (20 m to the side of where the path is, back from an overshot turn: the aim is the path beside the car,
  // not a point down it, which takes the car across the corner between)
  const off = driveInput(car({ x: 20, heading: -Math.PI / 2, speed: 3 }), straight, SKILLS.average);
  assert.ok(Math.abs(off.aim.x) < .01 && Math.abs(off.aim.z) < .01, `aim ${JSON.stringify(off.aim)}`);
  // (15 m short of the path and across it at 16 m/s: down to a corner's speed by the time it is there)
  const across = driveInput(car({ x: -15, heading: Math.PI / 2, speed: 16 }), straight, SKILLS.average);
  assert.ok(across.limit < 11 && across.brake > 0 && across.throttle === 0, JSON.stringify(across));
  const along = driveInput(car({ x: -4, speed: 16 }), straight, SKILLS.average);
  assert.ok(along.limit === SKILLS.average.top, 'beside the path and the way it goes: no turn to slow for');
});

test('far off the path, what is in front of the car\'s own nose sets the speed', () => {
  const me = car({ x: 30, z: 5, heading: -Math.PI / 2, speed: 6 }); // (facing west)
  // (a parked car beside it, which the path's frame puts in its line: no matter)
  assert.deepEqual([nosePlan(me, [thing({ x: 30, z: 0, heading: -Math.PI / 2 })], { top: 16 }).cap, nosePlan(me, [], { top: 16 }).why], [16, 'back to the path']);
  // (one 12 m ahead in its line: it comes up to it, and creeps up to touch it rather than stand behind it)
  const parked = nosePlan(me, [thing({ x: 18, z: 5, heading: -Math.PI / 2 })], { top: 16 });
  assert.ok(parked.cap < 16 && parked.cap > 1.6 && parked.why === 'in the way back' && parked.lead.id === 'a', JSON.stringify(parked));
  assert.equal(nosePlan(me, [thing({ x: 25.8, z: 5, heading: -Math.PI / 2 })], { top: 16 }).cap, 1.6);
  // (a person there: it stands; a car ahead that drives the same way: it follows at that car's speed)
  assert.equal(nosePlan(me, [thing({ kind: 'person', x: 25.8, z: 5, r: .45, len: .45 })], { top: 16 }).cap, 0);
  // (and once it has waited, it creeps up to a person who keeps standing there: a rider waits for the car in front of it)
  assert.equal(nosePlan(me, [thing({ kind: 'person', x: 25.8, z: 5, r: .45, len: .45 })], { top: 16, creepPeople: true }).cap, 1.6);
  const lead = nosePlan(me, [thing({ kind: 'traffic', x: 22, z: 5, heading: -Math.PI / 2, speed: 8 })], { top: 16 });
  assert.ok(lead.cap >= 8 && lead.cap < 16, JSON.stringify(lead));
});

test('things on the road are measured along the path, round a bend too', () => {
  const [a] = alongPath(straight, [thing({ x: 2, z: -20 })], 60);
  assert.ok(Math.abs(a.along - 20) < .01 && Math.abs(a.lat - 2) < .01);
  assert.ok(Math.abs(a.half - .95) < .01 && Math.abs(a.len - 2.3) < .01 && a.same);
  // (past the bend the street runs east: a car 30 m along it, on its right side (south), turned across it)
  const [b] = alongPath(bend, [thing({ x: 12 + 30, z: -72 + 2, heading: 0, speed: 3 })], 120);
  assert.ok(Math.abs(b.along - (60 + 12 * Math.PI / 2 + 30)) < 1.6, `along ${b.along}`);
  assert.ok(Math.abs(b.lat - 2) < .2, `lat ${b.lat}`);
  assert.ok(Math.abs(b.half - 2.3) < .05 && Math.abs(b.len - .95) < .05, 'turned across the path: its length is its width there');
  assert.ok(Math.abs(b.vl) > 2.9 && Math.abs(b.va) < .1, 'and it moves across it');
});

test('the planner keeps an old offset inside the bounds', () => {
  // (a wide thing blocks every offset from -2.5 to 2.5; the last offset, -4 m, is free, but out of the bounds now)
  const things = alongPath(straight, [thing({ x: 0, z: -25, r: 2 })], 60);
  const plan = planAround(car({ speed: 12 }), things, { top: 16, min: -2.5, max: 2.5, now: -4 });
  assert.ok(plan.offset >= -2.5 && plan.offset <= 2.5, `offset ${plan.offset}`);
});

test('a parked car in the lane: the driver goes to its side, and is across before it gets there', () => {
  const things = alongPath(straight, [thing({ x: 1.2, z: -25 })], 60);
  const plan = planAround(car({ speed: 12 }), things, { top: 16, min: -4, max: 2 });
  assert.ok(plan.free);
  assert.ok(plan.offset <= -1.2 && plan.offset >= -2, `to the left of it by its width and a margin: ${plan.offset}`);
  assert.equal(plan.why, 'going round');
  assert.ok(plan.cap < 16 && plan.cap >= 2.5);
  // (clear of the lane: nothing to do)
  const clear = planAround(car({ speed: 12 }), alongPath(straight, [thing({ x: 3.6, z: -25 })], 60), { top: 16 });
  assert.deepEqual([clear.offset, clear.cap, clear.lead], [0, 16, null]);
  // (behind the car already: nothing to do)
  const behind = planAround(car({ speed: 12 }), alongPath(straight, [thing({ x: .5, z: 12 })], 60), { top: 16 });
  assert.equal(behind.offset, 0);
});

test('no room to either side: the driver comes up behind it and stands', () => {
  const things = alongPath(straight, [thing({ x: 0, z: -30 }), thing({ id: 'b', x: -3, z: -28 }), thing({ id: 'c', x: 3, z: -32 })], 60);
  const far = planAround(car({ speed: 10 }), things, { top: 16, min: -3, max: 3 });
  assert.equal(far.free, false);
  assert.ok(far.cap > 3 && far.cap < 16, `still rolling up to it: ${far.cap}`);
  // (a wall of three across the street, 6.5 m ahead: the car stands 2.5 m behind it)
  const wall = [thing({ x: 0, z: -30 }), thing({ id: 'b', x: -3, z: -30 }), thing({ id: 'c', x: 3, z: -30 })];
  const near = planAround(car({ z: -23.5, speed: 1 }), alongPath((d) => straight(d + 23.5), wall, 60), { top: 16, min: -3, max: 3 });
  assert.equal(near.cap, 0);
  assert.equal(near.why, 'no way round');
  // (staggered: one on the right near, one on the left far: the driver takes the side with the longer way, then the other)
  const slalom = planAround(car({ speed: 8 }), alongPath(straight, [thing({ x: 1.5, z: -15 }), thing({ id: 'b', x: -2, z: -40 })], 60), { top: 16, min: -4, max: 2, reach: 60 });
  assert.ok(!slalom.free && slalom.offset <= -1 && slalom.cap > 8, `left of the near one first: ${slalom.offset}, ${slalom.cap}`);
});

test('a burnt-out car in a race with no way round it is pushed aside, by its side', () => {
  // (a park road between two rows of parked cars, a wreck a little right of the middle: Golden Gate Park, PR 341)
  const rows = [thing({ id: 'left', kind: 'kerb', x: -4.2, z: -8 }), thing({ id: 'right', kind: 'kerb', x: 4.4, z: -8 })];
  const wreck = thing({ id: 'w', kind: 'wreck', x: .3, z: -8, push: 7 }), room = { top: 20, min: -3, max: 3 };
  const plan = planAround(car(), alongPath(straight, [...rows, wreck], 60), room);
  assert.equal(plan.why, 'pushing');
  assert.ok(plan.cap >= 7 && plan.offset <= -1, `${plan.cap} at ${plan.offset}`);
  // (it slides in front of the car, or across: the driver goes on)
  for (const heading of [0, Math.PI / 2]) assert.ok(planAround(car({ speed: 5 }), alongPath(straight, [...rows, { ...wreck, z: -5, heading, speed: 2 }], 60), room).cap >= 7);
  // (a car that stands there with its driver is not pushed; with room beside it the driver goes round the wreck)
  assert.equal(planAround(car(), alongPath(straight, [...rows, { ...wreck, push: undefined }], 60), room).why, 'no way round');
  assert.equal(planAround(car(), alongPath(straight, [wreck], 60), { ...room, max: 4 }).why, 'going round');
});

test('a way past that is only a little wider than the car is found', () => {
  // (the taxi stands in the middle of a street 7.8 m wide, 8 m in front: 2.6 m to its side is past it)
  const things = alongPath(straight, [thing({ id: 'taxi', kind: 'parked', x: 0, z: -8, r: 1 })], 60);
  const plan = planAround(car(), things, { top: 16, min: -2.7, max: 2.7 });
  assert.ok(plan.free && Math.abs(Math.abs(plan.offset) - 2.6) < .01 && plan.why === 'going round', JSON.stringify(plan));
});

test('a car that comes the other way is not driven into: the driver keeps to its own side of a parked car until it has passed', () => {
  const parked = thing({ x: 1.2, z: -30 }), oncoming = thing({ id: 'o', kind: 'traffic', x: -2.4, z: -45, heading: Math.PI, speed: 8 });
  const plan = planAround(car({ speed: 8 }), alongPath(straight, [parked, oncoming], 80), { top: 16, min: -4, max: 1.5 });
  assert.equal(plan.free, false, 'the gap between the two is too small');
  assert.ok(plan.offset >= -1 && plan.lead.id === 'a', `it stays on its own side, behind the parked car: ${plan.offset}`);
  // (and up at the parked car it stands until the other has gone by)
  const wait = planAround(car({ z: -23, speed: 2 }), alongPath((d) => straight(d + 23), [parked, { ...oncoming, z: -34 }], 80), { top: 16, min: -4, max: 1.5 });
  assert.ok(!wait.free && wait.cap < 1 && wait.offset >= -1, `${wait.cap} at ${wait.offset}`);
  // (far off, it does not count yet)
  assert.ok(planAround(car({ speed: 8 }), alongPath(straight, [parked, { ...oncoming, z: -120 }], 140), { top: 16, min: -4, max: 1.5 }).free);
  const alone = planAround(car({ speed: 8 }), alongPath(straight, [parked], 60), { top: 16, min: -4, max: 1.5 });
  assert.ok(alone.free && alone.offset < -1);
});

test('a slower car the same way: a driver who passes goes round it, one who does not follows it', () => {
  const lead = thing({ kind: 'traffic', x: 0, z: -14, speed: 5 });
  const things = alongPath(straight, [lead], 60);
  const passer = planAround(car({ speed: 12 }), things, { top: 16, passes: true });
  assert.ok(passer.free && Math.abs(passer.offset) >= 2.4, `round it: ${passer.offset}`);
  const follower = planAround(car({ speed: 12 }), things, { top: 16, passes: false });
  assert.equal(follower.offset, 0);
  assert.equal(follower.why, 'following');
  assert.ok(follower.cap < 9, `down toward its speed: ${follower.cap}`);
});

test('a queue at a light is waited in, whatever room there is beside it', () => {
  const queue = alongPath(straight, [thing({ kind: 'traffic', x: 0, z: -7 })], 60).map((t) => ({ ...t, queue: true }));
  const plan = planAround(car({ speed: 0 }), queue, { top: 16, passes: true, min: -6, max: 3 });
  assert.equal(plan.cap, 0);
  assert.equal(plan.why, 'in a queue');
  // (the same car, not a queue: the driver goes round it)
  const round = planAround(car({ speed: 0 }), alongPath(straight, [thing({ kind: 'traffic', x: 0, z: -7 })], 60), { top: 16, passes: true, min: -6, max: 3 });
  assert.ok(round.free && round.cap > 0);
});

test('a car that crosses ahead is let go first; one that has crossed is not waited for', () => {
  const crossing = thing({ kind: 'traffic', x: -12, z: -20, heading: Math.PI / 2, speed: 8 }); // from the left, eastbound
  const plan = planAround(car({ speed: 12 }), alongPath(straight, [crossing], 60), { top: 16 });
  assert.equal(plan.why, 'giving way');
  assert.ok(plan.cap < 9, `${plan.cap}`);
  const gone = thing({ kind: 'traffic', x: 9, z: -20, heading: Math.PI / 2, speed: 8 });
  assert.equal(planAround(car({ speed: 12 }), alongPath(straight, [gone], 60), { top: 16 }).cap, 16);
});

test('the pad: the game reads it as the driver meant it', () => {
  const go = padFor({ throttle: 1, brake: 0, steer: .5 });
  assert.equal(go.buttons[7], 1);
  assert.ok(go.axes[0] > .5 && go.axes[0] < .6);
  // (LT brakes a rolling car; at a standstill it would reverse it, so the handbrake holds the car)
  assert.deepEqual(padFor({ throttle: 0, brake: 1, steer: 0 }, false, 8).buttons, { 0: 0, 5: 0, 6: 1, 7: 0 });
  assert.deepEqual(padFor({ throttle: 0, brake: 1, steer: 0 }, false, 0).buttons, { 0: 0, 5: 1, 6: 0, 7: 0 });
  // (and a car that rolls backwards stops with the handbrake, in a race with the gas: LT would push it on)
  assert.deepEqual(padFor({ throttle: 0, brake: 1, steer: 0 }, false, -3).buttons, { 0: 0, 5: 1, 6: 0, 7: 0 });
  assert.deepEqual(padFor({ throttle: 0, brake: 1, steer: 0 }, true, -3).buttons, { 0: 0, 1: 0, 2: 0, 6: 0, 7: 1 });
  assert.equal(padFor({ reverse: .7, brake: 0, steer: 0 }, false, -3).buttons[6], .7, 'a wanted reverse goes on');
  // (the boost, A: pressed only with the gas down; never with the brake or the reverse)
  assert.equal(go.buttons[HAND.boost], 0, 'no kickdown unless the driver asks for it');
  assert.equal(padFor({ throttle: 1, brake: 0, steer: 0, kickdown: true }).buttons[HAND.boost], 1);
  assert.equal(padFor({ throttle: 0, brake: 1, steer: 0, kickdown: true }, false, 8).buttons[HAND.boost], 0);
  assert.equal(padFor({ reverse: 1, steer: 0, kickdown: true }, false, 0).buttons[HAND.boost], 0);
  assert.equal(padFor({ reverse: .7, steer: 0 }, false, 0).buttons[6], .7);
  const race = padFor({ throttle: 1, brake: 0, steer: -1, boost: true }, true, 30);
  assert.ok(race.axes[0] <= -.95 && race.buttons[HAND.boost] === 1 && race.buttons[7] === 1 && race.buttons[6] === 0);
  assert.equal(padFor({ throttle: 0, brake: 0, steer: 0 }, true, 30).buttons[7], 0);
  assert.equal(padFor({ throttle: 1, brake: 0, steer: 0, rocket: true }, true, 30).buttons[2], 1, 'X fires a rocket in a race, the button that the game names');
  assert.equal(padFor({ throttle: 1, brake: 0, steer: 0, rocket: true }, false, 30).buttons[2], undefined, 'and only there');
});

test('a rocket goes at the nearest rival in the middle of the picture, not at one beside, behind, too near or too far', () => {
  const at = (d, off = 0, heading = 0) => ({ key: d + ':' + off, x: d * Math.sin(heading + off), z: -d * Math.cos(heading + off) });
  const c = { x: 0, z: 0, heading: 0 };
  assert.equal(rocketTarget(c, []), null);
  assert.equal(rocketTarget(c, [at(40)])?.key, '40:0');
  assert.equal(rocketTarget(c, [at(55), at(30, .05), at(40)])?.key, '30:0.05', 'the nearest');
  for (const [d, off, why] of [[40, .3, 'beside the nose'], [40, Math.PI, 'behind'], [12, 0, 'too near: the blast would reach the driver'], [90, 0, 'too far']])
    assert.equal(rocketTarget(c, [at(d, off)]), null, why);
  // (a car that drives south-east, across the +-pi seam of a bearing too)
  for (const heading of [2.3, Math.PI, -3.1]) assert.ok(rocketTarget({ x: 0, z: 0, heading }, [at(40, .04, heading)]), `heading ${heading}`);
  assert.equal(SKILLS.novice.rockets, false);
});

test('stuck: the gas is down, the car stands, and it says so once', () => {
  let state = createStuck(), events = [];
  for (let k = 0; k < 40; k++) { const r = stepStuck(state, { want: true, speed: .1, x: 5, z: 5, dt: .1 }); state = r.state; if (r.event) events.push(k); }
  assert.deepEqual(events, [14]);
  // (not asked to go, or moving: never)
  state = createStuck(); events = [];
  for (let k = 0; k < 40; k++) { const r = stepStuck(state, { want: k % 2 === 0, speed: .1, x: 5, z: 5, dt: .1 }); state = r.state; if (r.event) events.push(k); }
  assert.deepEqual(events, []);
  for (let k = 0; k < 40; k++) { const r = stepStuck(state, { want: true, speed: 3, x: 5 + k, z: 5, dt: .1 }); state = r.state; assert.equal(r.event, null); }
});

test('progress: a number that stops growing is told after its time, and time held does not count', () => {
  let state = createProgress(), fired = 0;
  for (let k = 0; k < 100; k++) { const r = stepProgress(state, k * 20, 1); state = r.state; fired += r.event ? 1 : 0; }
  assert.equal(fired, 0);
  for (let k = 0; k < 44; k++) { const r = stepProgress(state, 1990, 1); state = r.state; fired += r.event ? 1 : 0; }
  assert.equal(fired, 0);
  for (let k = 0; k < 30; k++) { const r = stepProgress(state, 1990, 1, true); state = r.state; fired += r.event ? 1 : 0; }
  assert.equal(fired, 0, 'held at a light');
  for (let k = 0; k < 5; k++) { const r = stepProgress(state, 1990, 1); state = r.state; fired += r.event ? 1 : 0; }
  assert.equal(fired, 1);
});

test('the report says what each finding means', () => {
  const here = new URL('./', import.meta.url), files = ['', 'scenarios/'].flatMap((dir) => readdirSync(new URL(dir || './', here)).filter((f) => /\.m?js$/.test(f) && !f.includes('.spec-node.')).map((f) => dir + f));
  const kinds = new Set(files.flatMap((f) => [...readFileSync(new URL(f, here), 'utf8').matchAll(/finding\('([a-z-]+)'/g)].map((m) => m[1])));
  assert.ok(kinds.size > 15, `only ${kinds.size} kinds found`);
  assert.deepEqual([...kinds].filter((k) => !MEANING[k]), []);
});

test('the report gathers findings by place and failed steps by name', () => {
  const run = (name, findings, steps = [{ name: 'Drive', ok: true }]) => ({ name, scenario: 'fares-marina', title: 'Fare shift', result: steps.every((s) => s.ok) ? 'pass' : 'fail',
    failedSteps: steps.filter((s) => !s.ok).map((s) => s.name), steps, findings, errors: [], simSeconds: 300, wallSeconds: 280, trace: [[0, 0, 0, 0, 0]] });
  const at = (type, x, z, more = {}) => ({ type, x, z, t: 10, tick: 600, street: 'Marina', step: 'Drive', mode: 'driver', speed: 0, ...more });
  const runs = [
    run('a', [at('stuck', 100, 200), at('stuck', 104, 196), at('softlock', 101, 201, { picture: 'a.jpg' })]),
    run('b', [at('stuck', 110, 205), at('water', -900, 40)], [{ name: 'Drive', ok: false, error: 'the car made no progress', picture: 'b.jpg' }]),
  ];
  const p = places(runs);
  assert.equal(p[0].type, 'softlock', 'the worst first');
  const stuck = p.find((x) => x.type === 'stuck');
  assert.deepEqual([stuck.count, stuck.runs, stuck.street], [3, 2, 'Marina']);
  assert.equal(p.length, 3);
  const f = failures(runs);
  assert.deepEqual([f.length, f[0].step, f[0].runs.length, f[0].errors[0].text], [1, 'Drive', 1, 'the car made no progress']);
  const summary = summarize(runs, { url: 'http://127.0.0.1:1/' });
  assert.deepEqual([summary.passed, summary.failed, summary.findings, summary.simSeconds], [1, 1, 5, 600]);
  assert.equal(summary.runs[0].trace, undefined, 'the traces stay in the runs\' own files');
  const text = markdown(summary);
  assert.match(text, /1 of 2 runs passed/);
  assert.match(text, /\| softlock \| Marina \(x 101, z 201\) \| 1 \| 1 \|/);
  assert.match(text, /fares-marina: Drive \(1 of 2 runs\)/);
  // (two findings 2 m apart are one place, also where a 40 m grid line runs between them)
  const edge = places([run('c', [at('stuck', 19, 0), at('stuck', 21, 0), at('stuck', 75, 0)])]);
  assert.deepEqual(edge.map((x) => x.count), [2, 1]);
});

test('a shift total that comes as a note is read; the note of a race or of a lost rider is not one', () => {
  assert.deepEqual(shiftTotal('Shift total $43.20', '3 fares · New best!'), { cents: 4320, fares: 3 });
  assert.deepEqual(shiftTotal('Shift total $7.05', '1 fare · best $51.00'), { cents: 705, fares: 1 });
  assert.deepEqual(shiftTotal('Shift total $1,204.55', '5 fares · best $1,300.00'), { cents: 120455, fares: 5 });
  assert.deepEqual(shiftTotal('Shift total $0.00', ''), { cents: 0, fares: null });
  for (const title of ['Your rider got out', 'You earned $1,000', '4th of 24', '']) assert.equal(shiftTotal(title, 'x'), null, title);
});

test('the browser reaches the game\'s own host and this machine only', async () => {
  const { hostGuard, pageScript } = await import('./session.mjs');
  const flag = (args, name) => args.find((a) => a.startsWith('--' + name + '='))?.split('=').slice(1).join('=');
  // a game on this machine: every other address goes to a proxy that is not there, and no other name is found
  const local = hostGuard('http://127.0.0.1:4173/waterfront/');
  assert.equal(flag(local, 'proxy-server'), 'http://127.0.0.1:9');
  assert.equal(flag(local, 'proxy-bypass-list'), 'localhost;127.0.0.1;[::1]');
  assert.equal(flag(local, 'host-resolver-rules'), 'MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1, EXCLUDE [::1]');
  // a hosted game: its own host too, and no other (not the board's, not the rooms')
  const hosted = hostGuard('https://game.example/waterfront/?x=1');
  assert.equal(flag(hosted, 'proxy-bypass-list'), 'localhost;127.0.0.1;[::1];game.example');
  assert.match(flag(hosted, 'host-resolver-rules'), /EXCLUDE game\.example$/);
  assert.doesNotMatch(hosted.join(' '), /workers\.dev|posthog/);
  assert.equal(hostGuard(null).length, 3, 'no address: this machine only');
  // the page script is one closure that parses, with the bot's pure parts in it
  const script = pageScript({ noDraw: true, slice: .1, maxSpeed: 4 });
  assert.doesNotThrow(() => new Function(script));
  assert.match(script, /function planAround\(/);
  assert.doesNotMatch(script, /^export /m);
  // a scenario's own page file: one closure that runs once, after the bot
  const { addonScript } = await import('./session.mjs');
  const addon = addonScript(new URL('./report.mjs', import.meta.url));
  assert.match(addon, /^\(\(\) => \{\nconst pt = window\.__pt;\nif \(!pt \|\| \(pt\.addons \?\?= new Set\(\)\)\.has\("report\.mjs"\)\) return;/);
});

test('a run plays in the browser its machine asks for: a file, the machine\'s own Chrome, the cloud\'s, or Playwright\'s', async () => {
  const { whichBrowser, browserName } = await import('./session.mjs');
  const cloud = () => true, bare = () => false;
  assert.deepEqual(whichBrowser({}, cloud), { executablePath: '/opt/pw-browsers/chromium' });
  assert.deepEqual(whichBrowser({}, bare), {});
  assert.deepEqual(whichBrowser({ PLAYTHROUGH_CHANNEL: 'chrome' }, cloud), { channel: 'chrome' });
  assert.deepEqual(whichBrowser({ PLAYTHROUGH_CHROMIUM: '/x/chrome', PLAYTHROUGH_CHANNEL: 'chrome' }, cloud), { executablePath: '/x/chrome' });
  assert.equal(browserName('158.0.1.2', { PLAYTHROUGH_CHANNEL: 'chrome' }), 'Google Chrome 158.0.1.2');
  assert.equal(browserName('158.0.1.2', {}), 'Chromium for tests 158.0.1.2');
});

test('a rank or a gig that pays during a race or a fare is not the money of that race or fare', () => {
  const seen = new Map();
  assert.equal(withoutLoopPay(null, seen), null);
  // (the ladder race on PR 291: fifth of eight at level 7 costs $500, and the career paid $240 on the way)
  const race = { cents: -26000, rides: 0, recent: { 'rank:2': 10000, 'gig:dmngts:2': 4000, 'rank:3': 10000, 'race:5554d2c5:1:leg1': -50000 }, available: true };
  assert.deepEqual(withoutLoopPay(race, seen), { ...race, cents: -50000, total: -26000, loops: 24000 });
  // (the same bookings again are not counted twice, and one that left the last 128 still counts)
  assert.equal(withoutLoopPay({ ...race, recent: { 'rank:3': 10000 } }, seen).cents, -50000);
  // (a fare, its tip, a race, a postcard, a daily shift and a purchase are the bots' own checks: they stay in)
  const own = { cents: 1950, rides: 1, recent: { 'cc847b90-5efd-453d-97b3-10a840772a0e': 1465, 'sticky:cc847b90-5efd-453d-97b3-10a840772a0e': 485 } };
  assert.deepEqual(withoutLoopPay(own, new Map()), { ...own, total: 1950, loops: 0 });
  for (const id of ['race:7:stake', 'album:coit', 'daily:2026-12-24', 'shop:paint:teal', 'sticky:x']) assert.equal(withoutLoopPay({ cents: 5, recent: { [id]: 5 } }, new Map()).cents, 5, id);
  for (const id of ['flow:3', 'streets:district:marina:25', 'relic:7', 'relic-set:dotcom', 'request:x', 'happening:slow-2', 'regular:wen:1', 'lost:badge-1.k', 'grip:4', 'viewer:coit-1', 'angel:x:1']) assert.equal(withoutLoopPay({ cents: 5, recent: { [id]: 5 } }, new Map()).cents, 0, id);
});

test('what a browser test leaves out of a fare or a race, the robots leave out too', () => {
  // (about one rider in 20 tips big since PR 857. The browser tests learned that, the robots did not: "The shift card says 5 fares and
  //  $306.52, but the meter got $341.52", a big tip of $35)
  const e2e = new URL('../../../../tests/e2e/', import.meta.url);
  const kinds = new Set(readdirSync(e2e).filter((f) => f.endsWith('.spec.ts')).flatMap((f) => (/LOOP_LINE = \/\^\(([a-z|-]+)\):\//.exec(readFileSync(new URL(f, e2e), 'utf8'))?.[1] ?? '').split('|')).filter(Boolean));
  assert.ok(kinds.has('bigtip') && kinds.size >= 18, [...kinds].join(' '));
  for (const kind of kinds) assert.equal(withoutLoopPay({ cents: 5, recent: { [kind + ':x']: 5 } }, new Map()).cents, 0, kind);
});

test('a press of the pad lasts for one whole frame, however often the game reads the pad in it', () => {
  // (a frame: six steps of the game's clock, each reads the pad; then the card's own look)
  const looks = (polls, readsAFrame) => {
    const press = pressFor(polls, 10), seen = [];
    for (let frame = 11; frame < 16; frame++) {
      for (let read = 0; read < readsAFrame; read++) pressHeld(press, frame);
      seen.push(pressHeld(press, frame));
    }
    return seen;
  };
  assert.deepEqual(looks(8, 18), [true, false, false, false, false], 'eight reads are over in half a frame: the card still sees one press');
  assert.deepEqual(looks(8, 6), [true, false, false, false, false]);
  assert.deepEqual(looks(40, 6), [true, true, true, true, true], 'a long press stays long');
  assert.deepEqual(looks(4, 0), [true, true, true, true, false], 'a menu that stands still counts its own looks');
  const real = pressFor(2, 0);
  assert.deepEqual([1, 2, 3].map(() => pressHeld(real, 0, false)), [true, true, false], 'without counted frames the reads alone count');
});
