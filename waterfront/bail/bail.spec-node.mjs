// Out of a moving car: the choice, the way out, the tumble, getting up and the empty car, without a browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CAR } from '../../src/sim/car.ts';
import { BODY, J, dot, len, mix, sub } from './points.mjs';
import { gapTo } from './things.mjs';
import { EXIT_S, RISE_S, SHAPES, doorOut, middle, pull, trunkOf, wayOutPose } from './moves.mjs';
import { BAIL, ROLL, beside, createDive, emptyInput, exitKind, pose, putBack, rollOn, throwWay, thrownOut, velocityOf, wayOut } from './bail.mjs';

const DT = 1 / 60;
const car = (speed, o = {}) => ({ x: 0, y: 0, z: 0, heading: 0, speed, lateral: 0, vy: 0, grounded: true, ...o });
const box = (c, o = {}) => ({ key: 'taxi', x: c.x, z: c.z, y: 0, top: 1.5, box: { heading: c.heading, hl: 2.3, hw: 0.95 }, ...o });
const street = (things = [], o = {}) => ({ height: () => 0, wall: () => false, things: (p) => things.filter((t) => Math.hypot(t.x - p.x, t.z - p.z) < 12), ...o });
function play(dive, each = () => {}) { let n = 0; for (; dive.phase !== 'done' && n < 900; n++) { dive.step(DT); each(dive); } return n * DT; }

test('a standing car is left by its door, a slow one by a step out, a fast or flying one by a dive', () => {
  assert.deepEqual([0, 0.4, 2, 4.5, 5, 40].map((v) => exitKind(v)), ['door', 'door', 'step', 'step', 'dive', 'dive']);
  assert.equal(exitKind(0, false), 'dive');
});
test('the driver goes out of the own door, or the far one, or over the roof', () => {
  assert.equal(wayOut(car(20), 0.95, () => true).side, -1);
  assert.equal(wayOut(car(20), 0.95, (p) => p.x > 0).side, 1);
  assert.equal(wayOut(car(20), 0.95, () => false).side, 0);
  // (north is -z: the left of a car that faces north is west)
  assert.ok(beside(car(0), -1).x < 0 && beside(car(0), 0, 1).z < 0);
});
test('a dive at any speed carries on with the car, comes to rest and ends on the feet', () => {
  let short = 0;
  for (const speed of [5, 10, 20, 32, 60]) {
    const c = car(speed), v = velocityOf(c), dive = createDive(c, street([box(c)]));
    let stretch = 0;
    const bone = () => Math.abs(len(sub(dive.joints()[J.hipL], dive.joints()[J.knL])) - BODY.thigh);
    const took = play(dive, () => { stretch = Math.max(stretch, bone()); for (const q of dive.joints()) assert.ok(q.every(Number.isFinite) && q[1] > -0.05 && q[1] < 6, speed + ' m/s, near the ground: ' + q[1]); });
    const at = dive.at();
    assert.ok(took > 1.5 && took < EXIT_S + BAIL.wait + BAIL.tumble + RISE_S + 0.1, speed + ' m/s takes ' + took);
    assert.ok(at.z < short + (speed > BAIL.most ? 3 : 0), 'farther than the slower one: ' + at.z);
    short = at.z;
    assert.ok(Math.abs(at.y) < 1e-6 && at.speed === 0 && v.z < 0);
    assert.ok(stretch < 0.09, speed + ' m/s: a thigh stretches ' + stretch);
  }
});
test('on the feet within four seconds at any speed, on the level and down a steep block', () => {
  for (const mph of [15, 30, 60, 90, 120]) for (const grade of [0, 0.2, 0.3]) {
    const c = car(mph / 2.237), dive = createDive(c, street([], { height: (x, z) => grade * z })), took = play(dive);
    assert.ok(took <= 4, mph + ' mph, grade ' + grade + ': ' + took.toFixed(2) + ' s');
    assert.ok(Math.abs(dive.at().y - grade * dive.at().z) < 0.01, 'on the street');
  }
});
test('a dive off a high place ends on the ground below, not in the air', () => {
  const dive = createDive(car(20, { y: 30, grounded: false }), street());
  play(dive);
  assert.equal(dive.at().y, 0);
  assert.ok(dive.fall.p[J.hipL][1] < 1.2);
});
test('the driver clears the own car, and never touches a person', () => {
  const person = { key: 'p', x: -1.6, z: -9, r: 0.35, y: undefined, top: 1.8, person: true, quiet: true };
  const moving = car(12), things = [box(moving), person], dive = createDive(moving, street(things));
  play(dive, (d) => {
    things[0].z -= 12 * DT;
    for (const q of d.joints()) assert.ok(gapTo(person, q[0], q[2]) > 0.2, 'clear of the person');
  });
  assert.ok(dive.at().x < -0.95, 'out on the left');
});
test('getting up is on a clear spot', () => {
  const c = car(8), first = createDive(c, street());
  play(first);
  const there = first.at(), wall = { key: 'w', x: there.x, z: there.z, r: 0.5, y: 0, top: 0.4 }, again = createDive(c, street([wall]));
  play(again);
  assert.ok(gapTo(wall, again.at().x, again.at().z) > 0.4);
});
test('sitting and standing keep the measures of the body', () => {
  for (const how of ['seat', 'stand']) {
    const P = pose({ x: 1, y: 2, z: 3, heading: 0.7 }, how), d = (a, b) => len(sub(P[J[a]], P[J[b]]));
    for (const [a, b, want] of [['shL', 'elL', BODY.upperArm], ['elR', 'haR', BODY.foreArm], ['hipL', 'knL', BODY.thigh], ['knR', 'anR', BODY.calf], ['shL', 'shR', BODY.shoulder * 2]]) assert.ok(Math.abs(d(a, b) - want) < 0.02, how + ' ' + a);
    assert.ok(P[J.crown][1] > P[J.hipL][1]);
  }
});
// (issue 965: thrown off the bike, a rider on a smart trainer stood in the street, the legs went on, and the bike had become a car 200 feet away)
test('the game puts the driver back in a race, and the rider of the bike always; a driver in a free drive walks back', () => {
  for (const [empty, back] of [[null, false], [{ thrown: true }, false], [{ race: false, bike: false }, false], [{ race: true }, true], [{ thrown: true, bike: true }, true]]) assert.equal(putBack(empty), back, JSON.stringify(empty));
  assert.ok(BAIL.back < 6);
  // (and the bike slides to a stop on its side, it does not roll on like a car)
  for (const t of [0, 1, 5]) assert.deepEqual(emptyInput(t, 1, true), { throttle: 0, steer: 0, brake: ROLL.slide, actions: 0 });
});
test('the empty car coasts, then slows, and is parked at rest, never on its roof', () => {
  assert.equal(emptyInput(1).brake, 0);
  assert.ok(emptyInput(6).brake > emptyInput(3).brake && emptyInput(99).brake === ROLL.brake);
  const run = (speed, upright, away = 5) => { const e = { t: 0, still: 0 }; let n = 0; while (!rollOn(e, car(speed), upright, away, DT)) n++; return n * DT; };
  assert.ok(run(0.1, true) < 0.5);
  assert.ok(run(0.1, false) > 20 && run(10, true) > 20);
  assert.equal(run(10, true, ROLL.far + 1), 0);
});
test('out of a car in the air: up and away with its speed, and on the feet within four seconds of landing', () => {
  for (const [speed, y, vy] of [[12, 1, 3], [25, 2, 5], [40, 4, 2], [25, 6, -4]]) {
    const dive = createDive(car(speed, { y, vy, grounded: false }), street(), { how: 'leap', side: -1 }), from = dive.at();
    let top = 0, landed = null, n = 0;
    play(dive, (d) => { n++; const h = d.joints()[J.hipL][1]; top = Math.max(top, h); if (landed === null && h < 0.6) landed = n * DT; });
    if (vy > 0) assert.ok(top > y + 1, 'goes up from ' + y + ': ' + top);
    assert.ok(landed && n * DT - landed <= 4, speed + ' m/s: up ' + (n * DT - landed).toFixed(2) + ' s after landing');
    assert.ok(dive.at().z < from.z - Math.min(speed, 25) * 0.5 && dive.at().x < -1 && dive.at().y === 0, 'on with the car, to the side');
  }
});
test('only a very hard crash throws the driver out', () => {
  const hit = (from, to, o = {}) => thrownOut({ ...car(from), hits: 0 }, { ...car(to), hits: 1, sinceContact: 0, impactSpeed: from - to, ...o });
  assert.ok(hit(27, 0) && hit(45, 5));
  assert.ok(!hit(13.4, 0) && !hit(30, 22), 'a crash at 30 mph, a scrape');
  const met = (speed, dv) => thrownOut({ ...car(speed), hits: 0 }, { ...car(speed - dv), hits: 1, sinceContact: 0, impactSpeed: speed }, [{ speed, j: dv * CAR.mass, nx: 0, nz: 1, jt: 0, tx: 1, tz: 0 }]);
  assert.ok(met(27, 13) && !met(13.4, 7) && !met(27, 2), 'a parked car at 60 mph, not at 30, and not a bin');
  assert.ok(!thrownOut({ ...car(40), hits: 0 }, { ...car(39.5), hits: 0, sinceContact: 9, impactSpeed: 40 }), 'no hit this tick');
  assert.ok(!thrownOut({ ...car(30), hits: 0, vy: -14, grounded: false }, { ...car(29.8), hits: 0, sinceContact: 9, landingSpeed: 14 }), 'a hard landing');
});
test('thrown out: over what is low, past what is tall, on the feet again', () => {
  const c = car(30), v = velocityOf(c), open = throwWay(c, v, () => true);
  assert.ok(Math.abs(open.x) < 1e-9 && open.z < -10);
  const past = throwWay(c, v, (x, z) => z > -2.5);
  assert.ok(past.z > -2 && Math.abs(past.x) > 4, 'along the wall');
  assert.deepEqual(throwWay(c, v, () => false), { x: 0, z: 0 });
  for (const fly of [open, past, { x: 0, z: 0 }]) {
    const wall = fly !== open, dive = createDive(c, street([box(c)], { wall: (x, z) => wall && z < -2.5 }), { side: 0, how: 'throw', fly });
    let top = 0;
    const took = play(dive, (d) => { top = Math.max(top, d.joints()[J.hipL][1]); });
    assert.ok(top > 2.8 && top < 6 && took < 5.5, 'up ' + top.toFixed(1) + ' m, ' + took.toFixed(1) + ' s');
    assert.ok(!wall || dive.at().z > -2.5, 'on this side of the wall');
    assert.equal(dive.at().y, 0);
  }
});
test('the way out: from the seat, a hand and a shoe on the door, the bones keep their length, and no jump in the picture', () => {
  for (const side of [-1, 1]) for (const open of [true, false]) {
    let before = wayOutPose(0, side, { open });
    assert.ok(before[J.hipL][0] * side > 0.2 && before[J.hipL][1] < 0.5, 'starts in the seat');
    for (let t = 0; t <= EXIT_S; t += DT) {
      const P = wayOutPose(t, side, { open });
      P.forEach((q, i) => assert.ok(len(sub(q, before[i])) < 0.18, 'joint ' + i + ' at ' + t.toFixed(2) + ': ' + len(sub(q, before[i])).toFixed(3)));
      assert.ok(Math.abs(len(sub(P[J.hipL], P[J.knL])) - BODY.thigh) < 1e-6 && Math.abs(len(sub(P[J.shR], P[J.elR])) - BODY.upperArm) < 1e-6);
      before = P;
    }
    assert.ok(before[J.hipL][0] * side > 0.9, 'ends beside the car');
  }
  const mid = wayOutPose(0.31, -1), hand = mid[J.haL], shoe = mid[J.anL];
  assert.ok(Math.abs(hand[1] - 0.87) < 0.08 && Math.abs(shoe[1] - 0.93) < 0.05 && shoe[0] < -0.8, 'the hand and the shoe on the door');
  assert.deepEqual([doorOut(0), doorOut(0.3), doorOut(2)], [0, 1, 0]);
});
test('from the seat to standing the body never jumps, and it rolls over at least once', () => {
  for (const mph of [15, 30, 60]) {
    const c = car(mph / 2.237), dive = createDive(c, street());
    let before = dive.joints().map((q) => [...q]), phase = dive.phase, over = 0, was = null;
    play(dive, () => {
      const P = dive.joints(), T = trunkOf(P);
      P.forEach((q, i) => assert.ok(len(sub(q, before[i])) < (mph / 2.237 + 11) * DT, mph + ' mph, ' + phase + ' to ' + dive.phase + ', joint ' + i));
      const at = Math.atan2(T.r[1], T.f[1]);
      if (was !== null && dive.phase === 'fall') over += Math.atan2(Math.sin(at - was), Math.cos(at - was));
      was = at; phase = dive.phase; before = P.map((q) => [...q]);
    });
    assert.ok(Math.abs(over) > Math.PI * (mph > 20 ? 2 : 1), mph + ' mph rolls ' + (over / Math.PI / 2).toFixed(2) + ' times');
  }
});
test('a falling body is no stiff board: small as it rolls, and in every half second a knee or a hip bends or stretches', () => {
  const angle = (a, b, c) => { const u = sub(a, b), v = sub(c, b); return Math.acos(dot(u, v) / len(u) / len(v)) * 57.3; };
  for (const mph of [15, 30, 60, 90]) for (const spin of [0.6, -0.8, 0.2, -0.3]) for (const slope of [0, 0.25, -0.2]) {
    const dive = createDive(car(mph / 2.237), street([], { height: (x, z) => z * slope }), { spin }), bent = [], long = [], name = `${mph} mph, spin ${spin}, slope ${slope}`;
    play(dive, () => {
      if (dive.phase !== 'fall' || dive.at().speed < 1.6) return;
      const P = dive.joints(), at = (n) => P[J[n]];
      bent.push([angle(at('shL'), at('hipL'), at('knL')), angle(at('shR'), at('hipR'), at('knR')), angle(at('hipL'), at('knL'), at('anL')), angle(at('hipR'), at('knR'), at('anR'))]);
      long.push(len(sub(mix(at('anL'), at('anR'), 0.5), at('crown'))));
    });
    for (let i = 0; i + 30 <= bent.length; i++) {
      const half = bent.slice(i, i + 30), most = Math.max(...[0, 1, 2, 3].map((k) => Math.max(...half.map((b) => b[k])) - Math.min(...half.map((b) => b[k]))));
      assert.ok(most > 20, `${name}: only ${most.toFixed(0)} degrees from picture ${i}`);
    }
    // (stretched out it is 1.68 m from the crown to the ankles; the old roll, straight as a log, had 1.51 to 1.61)
    const middling = long.sort((a, b) => a - b)[long.length >> 1];
    assert.ok(middling < 1.5, `${name}: ${middling.toFixed(2)} m long`);
  }
});
test('muscles never give a falling body speed or spin', () => {
  const p = wayOutPose(EXIT_S, -1), was = p.map((q) => [...q]), m = middle(p);
  pull(p, was, { shape: SHAPES.tuck, k: 0.1 }, 1 / 120);
  assert.ok(len(sub(middle(p), m)) < 1e-9 && len(sub(middle(was), m)) < 1e-9);
});

test('a car whose doors cannot swing: head, shoulders and arms are outside from the first picture', () => {
  const car = { x: 0, y: 0, z: 0, heading: 0, speed: 13, lateral: 0, grounded: true }, space = { height: () => 0, wall: () => false, things: () => [] };
  const inmost = (o) => { const p = createDive(car, space, { open: false, ...o }).joints(); return Math.max(...['crown', 'shL', 'shR', 'elL', 'haL', 'elR', 'haR'].map((k) => p[J[k]][0])); };
  assert.ok(inmost({ shut: true }) < -0.95, 'pushing off outside the door');
  assert.ok(inmost({}) > -0.3, 'any other car: from the seat');
});
