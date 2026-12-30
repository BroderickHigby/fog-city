// node --test waterfront/promenade/fall-moves.spec-node.mjs
// How a fall and a leap look (owner, 2026-12-25: people "fall too quickly", and "when they jump, it's not really
// realistic"). The pass or fail tests of the task board, measured on the joints.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DT } from '../../src/sim/contract.ts';
import { J } from '../skateboard/points.mjs';
import { clearOfCar, knockOver, leapAway, stepTumble } from './tumble.mjs';

const G = 9.81, IDS = Array.from({ length: 10 }, (_, i) => 10_000_000 + i * 37);
const hips = (P) => P[J.hipL].map((c, i) => (c + P[J.hipR][i]) / 2);
/** The middle of the whole body: hips, shoulders and knees. */
const body = (P) => [0, 1, 2].map((a) => [J.hipL, J.hipR, J.shL, J.shR, J.knL, J.knR].reduce((s, j) => s + P[j][a] / 6, 0));
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Every step of one person's fall or leap: [{ t, phase, P (joints), look }]. The ground is flat at 0. */
function film(id, begin, speed, slope = 0) {
  const w = { id, x: 0, z: 0, heading: (id % 11) * .57, v: 0, knockable: true }, car = { x: .3, z: 2.6, heading: 0, speed }, steps = [];
  const env = { height: (x) => x * slope, wall: () => false, car, player: null, back: true, tick: 0 };
  begin(w, car);
  for (let t = 0; w.fall && w.fall.phase !== 'back' && t < 20; t += DT) {
    car.speed = Math.max(0, car.speed - 4 * DT); car.z -= car.speed * DT; // (the driver brakes)
    stepTumble(w, env); env.tick++;
    if (w.fall) steps.push({ t: t + DT, phase: w.fall.phase, move: w.fall.move, look: w.fall.look, P: w.fall.points?.map((p) => [...p]) ?? null });
  }
  return { w, car, steps, drawn: steps.filter((s) => s.P) };
}
const hit = (id, speed, slope) => film(id, (w, car) => knockOver(w, car, 0), speed, slope);
const leap = (id, reach = 2.2, left = .9) => film(id, (w) => leapAway(w, 1, .25, reach, left), 20);
const first = (steps, ok) => steps.find(ok)?.t ?? null;

/** A point of the body falls free (the hips, unless `at` says another): the second difference of its height, over each run of steps in the air. */
function gravity(steps, airborne, at = hips) {
  const out = [];
  for (let i = 6; i < steps.length; i++) {
    const part = steps.slice(i - 6, i + 1);
    if (part.every(airborne)) out.push(-(at(part[6].P)[1] - 2 * at(part[3].P)[1] + at(part[0].P)[1]) / (3 * DT) ** 2);
  }
  return out;
}
const lowest = (s) => Math.min(...s.P.map((p) => p[1]));
const jumps = (steps) => { let most = 0; for (let i = 1; i < steps.length; i++) if (steps[i].t - steps[i - 1].t < DT * 1.5) most = Math.max(most, ...steps[i].P.map((p, j) => far(p, steps[i - 1].P[j]))); return most; };

test('a slow hit: two stagger steps or more, then they topple, 1 to 2.5 s to the ground', () => {
  for (const speed of [3.2, 5, 6]) for (const id of IDS) {
    const { drawn } = hit(id, speed), tag = speed + ' ' + id;
    // A step: a foot leaves the ground and comes down somewhere else.
    let steps = 0;
    for (const an of [J.anL, J.anR]) { let up = false; for (const s of drawn) { if (s.phase !== 'stagger') break; if (s.P[an][1] > .15) up = true; else if (up && s.P[an][1] < .115) { up = false; steps++; } } }
    assert.ok(steps >= 2, 'steps: ' + steps + ' ' + tag);
    const down = first(drawn, (s) => s.P[J.crown][1] < .35);
    assert.ok(down >= 1 && down <= 2.5, 'head at the ground after ' + down?.toFixed(2) + ' ' + tag);
  }
});

test('a fast hit: thrown, as gravity says, not on the ground before 0.7 s', () => {
  for (const speed of [8, 11.5, 20, 36]) for (const id of IDS) {
    const { drawn } = hit(id, speed), tag = speed + ' ' + id, down = first(drawn, (s) => s.P[J.crown][1] < .35);
    assert.ok(down === null || down >= .7, 'head at the ground after ' + down?.toFixed(2) + ' ' + tag);
    // (the middle of the body: in a somersault over the hood the hips circle it, issue 684)
    const g = gravity(drawn, (s) => s.phase === 'air' && lowest(s) > .16, body);
    assert.ok(g.length > 6, 'in the air: ' + g.length + ' ' + tag);
    const mean = g.reduce((a, b) => a + b, 0) / g.length;
    assert.ok(Math.abs(mean - G) < G * .1, 'falls at ' + mean.toFixed(2) + ' ' + tag);
  }
});

test('the car does not go through them: below 20 mph the hips are out of its box within 0.3 s', () => {
  for (const speed of [3.2, 5, 6, 8]) for (const across of [-.8, -.3, 0, .3, .8]) for (const id of IDS) {
    const w = { id, x: 0, z: 0, heading: (id % 11) * .57, v: 0 }, car = { x: across, z: 2.3, heading: 0, speed }, env = { height: () => 0, wall: () => false, car, player: null, back: true, tick: 0 };
    knockOver(w, car, 0);
    let deep = 0;
    for (let t = 0; t < 1.2; t += DT) { car.z -= car.speed * DT; stepTumble(w, env); const P = w.fall.points; if (P && hips(P)[1] < 1 && clearOfCar({ x: hips(P)[0], z: hips(P)[2] }, car) < .001) deep++; }
    assert.ok(deep * DT < .3, 'inside the car for ' + (deep * DT).toFixed(2) + ' ' + [speed, across, id]);
  }
});

test('the hands reach for the ground: a hand is there before the head', () => {
  let ok = 0, all = 0;
  for (const speed of [5, 8, 11.5, 20, 36]) for (const id of IDS) {
    const { drawn } = hit(id, speed), at = (list, low) => first(drawn, (s) => (s.phase === 'air' || s.phase === 'stagger') && list.some((j) => s.P[j][1] < low)) ?? 99;
    all++; if (at([J.haL, J.haR], .1) <= at([J.crown], .2)) ok++;
  }
  assert.ok(ok >= all * .8, ok + ' of ' + all);
});

test('they come to rest, lie 0.8 to 2 s and get up in 2 to 3 s; nothing snaps; on their feet within 9 s', () => {
  for (const speed of [3.2, 5, 8, 11.5, 20, 36]) for (const slope of [0, .12]) for (const id of IDS) {
    const { drawn, steps, w } = hit(id, speed, slope), tag = [speed, slope, id].join(' '), last = (p) => steps.filter((s) => s.phase === p).length * DT;
    const lie = last('lie'), up = last('up');
    assert.ok(lie >= .8 && lie <= 2, 'lies ' + lie.toFixed(2) + ' ' + tag); assert.ok(up >= 2 && up <= 3, 'gets up in ' + up.toFixed(2) + ' ' + tag);
    const stands = first(steps, (s) => s.phase === 'mood');
    assert.ok(stands && stands < 9, 'stands after ' + stands + ' ' + tag);
    assert.ok(jumps(drawn) < .2, 'a joint jumps ' + jumps(drawn).toFixed(2) + ' ' + tag);
    const rising = drawn.filter((s) => s.phase === 'up');
    assert.ok(jumps(rising) / DT < 3.1, 'getting up at ' + (jumps(rising) / DT).toFixed(1) + ' m/s ' + tag);
    // By the knees: at some moment the hips are at knee height, the trunk above them, a knee on the ground.
    assert.ok(rising.some((s) => { const h = hips(s.P)[1] - s.P[J.anL][1]; return Math.min(s.P[J.knL][1], s.P[J.knR][1]) < hips(s.P)[1] - .2 && h > .2 && h < .7; }), 'on a knee: ' + tag);
    for (const s of drawn) for (const p of s.P) { assert.ok(p.every(Number.isFinite), tag); assert.ok(p[1] > p[0] * slope - .06, 'in the ground ' + s.phase + ' ' + tag); }
    // No dead stop: the middle of the body never loses more than 1.8 m/s in a step.
    for (let i = 2; i < drawn.length; i++) {
      const v = (k) => { const a = body(drawn[k].P), b = body(drawn[k - 1].P); return Math.hypot(a[0] - b[0], a[2] - b[2]) / DT; };
      assert.ok(v(i - 1) - v(i) < 1.8, 'stops dead from ' + v(i - 1).toFixed(1) + ' ' + drawn[i].phase + ' ' + tag);
    }
  }
});

test('a leap: knees bend first, each at a moment of their own, in three ways, and it flies as gravity says', () => {
  const off = [], moves = new Set();
  for (const id of Array.from({ length: 30 }, (_, i) => 10_000_000 + i * 37)) {
    const { drawn, steps, w } = leap(id), start = hips(drawn[0].P)[1], air = drawn.findIndex((s) => s.phase === 'air');
    moves.add(steps[0].move);
    assert.ok(air > 0, 'takes off ' + id); off.push(drawn[air].t);
    const dip = start - Math.min(...drawn.slice(0, air).map((s) => hips(s.P)[1]));
    assert.ok(dip > .1, 'hips go down ' + dip.toFixed(2) + ' ' + id);
    const g = gravity(drawn, (s) => s.phase === 'air' && lowest(s) > .13);
    if (g.length > 3) { const mean = g.reduce((a, b) => a + b, 0) / g.length; assert.ok(Math.abs(mean - G) < G * .1, 'falls at ' + mean.toFixed(2) + ' ' + id); }
    assert.ok(jumps(drawn) < .2, 'a joint jumps ' + jumps(drawn).toFixed(2) + ' ' + id + ' ' + steps[0].move);
    assert.ok(w.x > 1.3 || steps.at(-1).phase === 'back', 'clear of the car');
  }
  assert.ok(Math.max(...off.slice(0, 10)) - Math.min(...off.slice(0, 10)) >= .15, 'the same moment: ' + off.map((t) => t.toFixed(2)));
  assert.ok(moves.size >= 3, [...moves].join());
});

test('a leap or a hop: lands on the feet with bent knees, no foot slides, and they look at the car', () => {
  let n = 0;
  for (const id of Array.from({ length: 30 }, (_, i) => 10_000_000 + i * 37)) {
    const { drawn, steps } = leap(id), move = steps[0].move;
    if (move === 'dive') continue;
    n++;
    const tag = id + ' ' + move, landed = drawn.findIndex((s, i) => i > 0 && drawn[i - 1].phase === 'air' && s.phase !== 'air');
    assert.ok(landed > 0, 'lands ' + tag);
    assert.ok(drawn.slice(landed).every((s) => s.P[J.crown][1] > .9), 'stays on the feet ' + tag);
    assert.ok(Math.min(...drawn.slice(landed).map((s) => hips(s.P)[1])) < .78, 'knees give ' + tag);
    assert.ok(drawn.slice(landed).some((s) => s.look), 'looks at the car ' + tag);
    // A shoe on the ground stays where it is.
    for (const an of [J.anL, J.anR]) {
      let from = null;
      for (const s of drawn) {
        if (s.P[an][1] > .104) { from = null; continue; }
        from ??= s.P[an];
        assert.ok(Math.hypot(s.P[an][0] - from[0], s.P[an][2] - from[2]) < .025, 'a foot slides ' + s.phase + ' ' + tag);
      }
    }
  }
  assert.ok(n >= 10, String(n));
});

test('a leap down a slope: the shoes come down on the street, not above it', () => {
  const lowest = (slope) => IDS.map((id) => {
    const { steps } = film(id, (w) => leapAway(w, slope ? -Math.sign(slope) : 1, 0, 2.2, .9), 20, slope), i = steps.findIndex((s) => s.phase === 'land');
    return i < 0 || steps[i].move === 'dive' ? 0 : Math.min(...[J.anL, J.anR].map((j) => steps[i].P[j][1] - steps[i].P[j][0] * slope));
  });
  const flat = Math.max(...lowest(0)), down = Math.max(...lowest(.17));
  assert.ok(down < flat + .04, `${down.toFixed(2)} m over the street, ${flat.toFixed(2)} on the flat`);
});

test('a slow car that meets somebody who falls already: no new steps on the ground', () => {
  const w = { id: 10_000_037, x: 0, z: 0, heading: 0, v: 0, knockable: true }, car = { x: 0, z: 2.6, heading: 0, speed: 12 };
  knockOver(w, car, 0);
  const env = { height: () => 0, wall: () => false, car: null, player: null, back: true, tick: 0 };
  for (let i = 0; i < 8; i++) stepTumble(w, env);
  assert.ok(w.fall.body && hips(w.fall.points)[1] > .6, 'still in the air');
  knockOver(w, { ...car, speed: 4 }, 0);
  assert.equal(w.fall.phase, 'air');
});

test('a fast hit goes over the hood: up above the roof while the car passes beneath, one somersault, down beside or behind it (issue 684)', () => {
  for (const speed of [9, 12, 20]) for (const id of IDS) {
    const w = { id, x: 0, z: 0, heading: (id % 11) * .57, v: 0 }, car = { x: .3, z: 2.4, heading: 0, speed }, env = { height: () => 0, wall: () => false, car, player: null, back: true, tick: 0 };
    const tag = speed + ' ' + id, front = () => car.z - 2.3; // (heading 0: the car goes toward −z; its bumper is 2.3 m ahead of its middle)
    knockOver(w, car, 0);
    let top = 0, overIt = false, turned = 0, spun = 0, down = false, was = null, firstWay = 0, landed = null;
    for (let t = 0; t < 5 && w.fall; t += DT) {
      car.z -= car.speed * DT; stepTumble(w, env);
      const P = w.fall?.points; if (!P) continue;
      const H = hips(P), N = P[J.neck];
      if (w.fall.phase === 'air') {
        top = Math.max(top, H[1]);
        if (H[1] > 1.1 && H[2] > front()) overIt = true; // (the hips are behind the front bumper, up in the air)
        // The trunk's angle in the car's up and forward plane (forward is −z).
        const a = Math.atan2(-(N[2] - H[2]), N[1] - H[1]);
        if (was !== null && !down) { let d = a - was; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI; spun += d; turned = Math.max(turned, Math.abs(spun)); if (!firstWay && Math.abs(spun) > .3) firstWay = Math.sign(spun); }
        if (t > .3 && Math.min(...P.map((q) => q[1])) < .1) down = true; // (in flight until the first joint is on the street)
        was = a;
      } else if (landed === null && was !== null) landed = { H, front: front() };
    }
    assert.ok(top > 1.3, 'hips over the roof: ' + top.toFixed(2) + ' ' + tag);
    assert.ok(overIt, 'the car passes beneath them: ' + tag);
    assert.ok(turned >= 1.5 * Math.PI, 'a somersault in the air: ' + (turned * 180 / Math.PI).toFixed(0) + '° ' + tag);
    assert.equal(firstWay, -1, 'head back toward the car first: ' + tag);
    assert.ok(landed && landed.H[2] > landed.front, 'down beside or behind the car, not ahead of it: ' + tag);
  }
});
