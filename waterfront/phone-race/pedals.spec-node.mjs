// The pedals under the right thumb: node --test waterfront/phone-race/pedals.spec-node.mjs
// The owner's wish of December 25: his own gas and brake instead of the car's automatic speed. These tests came before the code.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { FILES, readPhoneRace } from './data/read.mjs';
import { cornerAt, helpHands, speedFor } from './help.mjs';
import { createGas, createPedals, POD, pedalAt, podCovers, podMiddle, stepPedals } from './pedals.mjs';
import { createPhoneRace, DT, HZ } from './race.mjs';

const [pack, boundary, street, race] = FILES.map((name, i) => { const b = readFileSync(new URL(`./data/${name}`, import.meta.url)); return i ? JSON.parse(b) : new Uint8Array(b); });
const data = readPhoneRace({ pack, boundary, street, race }), MPH = 1 / 2.236936;
const memory = (start = {}) => { const kept = new Map(Object.entries(start)); return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), kept }; };

/** A race with a thumb that steers well; `held(race)`: the pedals under the other one. Returns what the car did, tick by tick. */
function drive(held, { auto = false, seconds = 6, cars = 6, wheel = null, until = () => false } = {}) {
  const it = createPhoneRace(data, { cars }), rows = []; let pedals = createPedals();
  it.start(); while (it.phase === 'count') it.step({ throttle: 0, brake: 1, steer: 0 });
  for (let i = 0; i < seconds * HZ && !until(it); i++) {
    const got = stepPedals(pedals, wheel?.(it) ?? it.autopilot({ boost: false }).steer, new Set(held(it)), it.car.speed, DT, { auto, corner: (top) => cornerAt(it.course.route, it.progress.s, it.car, top) }); pedals = got.state;
    const input = auto ? helpHands(got.input, it.course.route, it.car, it.progress.s) : got.input;
    it.step(input); rows.push({ t: (i + 1) * DT, speed: it.car.speed, all: Math.hypot(it.car.speed, it.car.lateral), s: it.progress.s, input }); // (all: with its slide to the side)
  }
  return { it, rows, at: (mph) => rows.find((r) => r.speed >= mph * MPH)?.t ?? Infinity };
}

test('after Go the car stands still until somebody gives gas', () => {
  // (with one rival, who stands in front: in a full field the row behind pushes a car that stands)
  const { it, rows } = drive(() => [], { cars: 2 });
  assert.ok(rows.every((r) => r.input.throttle === 0)); assert.ok(Math.abs(rows.at(-1).s - rows[0].s) < 1, `it rolled ${(rows.at(-1).s - rows[0].s).toFixed(1)} m`);
  assert.equal(it.place, it.size, 'all others are gone');
});

test('Gas brings it to 60 mph within two seconds, as quick as the automatic gas', () => {
  const own = drive(() => ['gas']).at(60), auto = drive(() => [], { auto: true }).at(60);
  assert.ok(own <= 2, `${own.toFixed(2)} s`); assert.ok(Math.abs(own - auto) < .05, `${own.toFixed(2)} s and ${auto.toFixed(2)} s`);
});

test('without Gas it rolls and gets slower; Brake stops it from 100 mph within four seconds', () => {
  let fast = false; const quick = (it, after) => { fast ||= it.car.speed >= 100 * MPH; return fast ? after : ['gas']; };
  const rolls = drive((it) => quick(it, []), { seconds: 16 }); fast = false;
  const stops = drive((it) => quick(it, ['brake']), { seconds: 16, until: (it) => fast && it.car.speed < .5 }), from = (rows) => rows.findIndex((r) => r.speed >= 100 * MPH);
  const roll = rolls.rows.slice(from(rolls.rows)), stop = stops.rows.slice(from(stops.rows));
  assert.ok(roll[3 * HZ].speed < 92 * MPH && roll[3 * HZ].speed > 45 * MPH, `after three seconds ${(roll[3 * HZ].speed / MPH).toFixed(0)} mph`);
  assert.ok(roll.slice(1).every((r) => r.input.brake === 0 && r.input.throttle === 0));
  assert.ok(stop.at(-1).speed < .5 && stop.length * DT <= 4, `${(stop.length * DT).toFixed(1)} s`);
});

test('Brake held on after the stop drives back, as on the keys, and Gas goes on at once', () => {
  let turned = 0;
  const { rows } = drive((it) => { if (it.car.speed < -2) turned ||= 1; return turned ? ['gas'] : ['brake']; }, { seconds: 5 });
  assert.ok(rows.some((r) => r.speed < -2), 'it never went back'); assert.ok(rows.slice(0, 12).every((r) => r.input.throttle === 0), 'not before a third of a second');
  assert.ok(rows.at(-1).speed > 10, 'Gas after it');
});

test('with own pedals the car never brakes by itself, also not before a corner', () => {
  // (the first square corner begins at metre 2,638)
  const until = (it) => it.progress.s > 2640, own = drive(() => ['gas'], { seconds: 90, until }), auto = drive(() => [], { auto: true, seconds: 90, until });
  assert.ok(own.it.progress.s > 2640); assert.ok(own.rows.every((r) => r.input.brake === 0 && r.input.throttle > 0));
  assert.ok(auto.rows.some((r) => r.input.brake > .5), 'the automatic way still brakes for it');
});

test('Boost keeps the gas on and works at once; Brake wins over Gas', () => {
  const step = (held, before = createPedals()) => stepPedals(before, 0, new Set(held), 30, DT).input;
  assert.deepEqual([step(['shift']).boost, step(['gas']).boost, step(['brake', 'shift']).boost], [true, false, false]);
  for (const pedal of ['gas', 'shift']) assert.ok(step([pedal]).throttle > 0 && step([pedal]).brake === 0, pedal);
  assert.equal(step(['brake']).brake, 1); assert.equal(step(['brake', 'gas']).throttle, 0);
  // (the thumb goes from Gas to Boost: the engine does not take a breath)
  let state = createPedals(); for (let i = 0; i < 30; i++) state = stepPedals(state, 0, new Set(['gas']), 30, DT).state;
  assert.equal(stepPedals(state, 0, new Set(['shift']), 30, DT).input.throttle, 1);
});

test('one button brakes and drifts: a brake on a straight, a slide round a corner', () => {
  const run = (wheel, corner, speed = 20, ticks = 40) => { let state = createPedals(), input; for (let i = 0; i < ticks; i++) ({ input, state } = stepPedals(state, wheel, new Set(['brake']), speed, DT, { corner: () => corner })); return input; };
  const now = (it) => [it.brake, it.drift, it.throttle > 0], straight = { at: Infinity, angle: 0, most: Infinity, aim: 0, way: 0, street: 0 }, right = { ...straight, at: 8, angle: 1.4, most: 18, aim: 1.4 };
  assert.deepEqual(now(run(0, straight)), [1, false, false]); assert.deepEqual(now(run(1, straight)), [1, false, false], 'a turned wheel on a straight is still a brake');
  assert.deepEqual(now(run(1, right)), [0, true, true], 'into the corner: it slides, with the gas on');
  assert.deepEqual(now(run(1, { ...right, most: 9 })), [1, false, false], 'too fast for the corner: it brakes first');
  assert.deepEqual(now(run(1, { ...right, at: 60 })), [1, false, false], 'still too far from it'); assert.deepEqual(now(run(0, { ...right, at: 60, most: 21 })), [0, false, true], 'slow enough for it: it keeps its speed');
  assert.deepEqual(now(run(-1, right)), [1, false, false], 'the wheel to the other side'); assert.deepEqual(now(run(1, right, 8)), [1, false, false], 'too slow to slide');
  // (a slide goes on when the wheel comes back; it ends by itself where the next street begins, and then the button is Gas for a second)
  let state = createPedals(), input; const step = (wheel, corner, ticks = 1) => { for (let i = 0; i < ticks; i++) ({ input, state } = stepPedals(state, wheel, new Set(['brake']), 20, DT, { corner: () => corner })); return now(input); };
  step(1, right, 40); assert.deepEqual(step(.1, { ...right, way: .7 }, 20), [0, true, true]);
  assert.deepEqual(step(0, { ...right, way: 1.3 }), [0, false, true], 'it looks down the next street'); assert.deepEqual(step(0, straight, 50), [0, false, true]); assert.deepEqual(step(0, straight, 20), [1, false, false]);
  step(1, right, 40); ({ input, state } = stepPedals(state, .1, new Set(['gas']), 20, DT)); assert.deepEqual(now(input), [0, false, true]); assert.equal(input.throttle, 1, 'Gas goes on without a breath');
});

test('a corner forgives: pressed early or late and with the wheel turned early or late it slides round, quicker than somebody who never brakes', () => {
  // (the first square corner, its middle at metre 2,638: the seconds from 138 m before it to 142 m behind it. Alone on the street:
  // a rival who runs into the car that lies there costs both of them time, and whether one comes by is chance.)
  const C = 2638, run = (from, turn) => {
    let done = false, t0 = 0, slid = 0, rolled = false; const off = (r) => { const d = r.car.heading - r.course.route.at(C + 62).heading; return Math.atan2(Math.sin(d), Math.cos(d)); };
    const { rows } = drive((r) => { const s = r.progress.s; if (s > C + from && off(r) < .15) done = true; if (s > C - 138) { if (r.drifting) slid++; rolled ||= Boolean(r.springs.tumble); } else return [r.car.speed > speedFor(r.course.route, s, r.car.speed, 13) ? 'brake' : 'gas']; // (the bend before it: he comes whole to this one)
      return [s > C + from && !done && s < C + 80 ? 'brake' : 'gas']; },
      { cars: 1, seconds: 100, wheel: (r) => (r.progress.s > C + turn && !done ? -1 : null), until: (r) => r.progress.s > C + 142 });
    t0 = rows.findIndex((r) => r.s > C - 138); return { seconds: (rows.length - t0) * DT, slid: slid * DT, rolled, least: Math.min(...rows.slice(t0).map((r) => r.all)), last: rows.at(-1).speed };
  };
  const never = run(200, 200); assert.ok(never.rolled, 'who never brakes crashes there');
  for (const from of [-95, -80, -70]) for (const turn of [-26, -16, -8]) {
    const it = run(from, turn), what = `button at ${-from} m, wheel at ${-turn} m: `;
    assert.ok(!it.rolled, what + 'it rolled over'); assert.ok(it.slid > .4, `${what}it slid for ${it.slid.toFixed(2)} s`); assert.ok(it.least > 10, `${what}not slower than ${(it.least / MPH).toFixed(0)} mph`);
    assert.ok(it.last > 100 * MPH, `${what}out of the corner it is quick again`); if (from > -95) assert.ok(it.seconds < never.seconds - .4, `${what}${it.seconds.toFixed(1)} s, never braked ${never.seconds.toFixed(1)} s`);
  }
  // (much too late it crashes, but it is on its way again no later than somebody who did not brake at all)
  for (const from of [-45, -30]) { const it = run(from, -16); assert.ok(it.seconds <= never.seconds + .1, `button at ${-from} m: ${it.seconds.toFixed(1)} s`); }
});

test('a finger that stays on the brake button in a crash at a corner drives the car round it; pressed at a standstill it goes back', () => {
  const corner = { at: 10, angle: 1.5, most: 16, aim: 1.5, way: 0, street: 0 }, run = (state, speed, ticks) => { let input; for (let i = 0; i < ticks; i++) ({ input, state } = stepPedals(state, 1, new Set(['brake']), speed, DT, { corner: () => corner })); return { input, state }; };
  const quick = run(createPedals(), 40, 20); assert.equal(quick.input.brake, 1);
  assert.ok(run(quick.state, 2, 40).input.throttle > 0, 'after the crash it drives on'); assert.ok(run(createPedals(), 0, 60).input.throttle < 0, 'a new press goes back');
  assert.ok(run(run(quick.state, 2, 10).state, 0, 5).input.throttle > 0); const let_go = stepPedals(quick.state, 0, new Set(), 2, DT).state; assert.ok(run(let_go, 0, 60).input.throttle < 0, 'let go and pressed again: back');
});

// --- the joined control: Gas in the middle, Brake on its left side, Boost on top, all under one thumb (numbers in radii of Gas) ---
const slide = (from, to, was, rocket = false) => { const way = [was], [a, b] = [podMiddle(from), podMiddle(to)]; for (let i = 0; i <= 60; i++) { const on = pedalAt(a.x + (b.x - a.x) * i / 60, a.y + (b.y - a.y) * i / 60, way.at(-1), 'gas', rocket); if (on !== way.at(-1)) way.push(on); } return way; };

test('the thumb slides from pedal to pedal without lifting, with one change each', () => {
  for (const rocket of [false, true]) for (const [a, b] of [['gas', 'brake'], ['gas', 'shift'], ['brake', 'gas'], ['shift', 'gas']]) assert.deepEqual(slide(a, b, a, rocket), [a, b]);
  for (const [a, b] of [['brake', 'shift'], ['shift', 'brake']]) { const way = slide(a, b, a); assert.equal(way.at(-1), b); assert.ok(way.length <= 3, way.join(' ')); }
});

test('Rocket is a part of the control only while one is loaded: the thumb slides from Gas to it and back without lifting', () => {
  assert.deepEqual(slide('gas', 'rocket', 'gas', true), ['gas', 'rocket']); assert.deepEqual(slide('rocket', 'gas', 'rocket', true), ['rocket', 'gas']); assert.deepEqual(slide('rocket', 'shift', 'rocket', true), ['rocket', 'shift']);
  assert.deepEqual(slide('gas', 'rocket', 'gas'), ['gas'], 'without one its place is Gas'); const { x, y } = podMiddle('rocket');
  assert.equal(pedalAt(x, y, null, 'shift', true), 'rocket', 'with the automatic gas too'); assert.equal(pedalAt(x, y, null, 'shift'), null, 'and nothing without one: no boost by mistake');
});

test('one press fires once, and the car keeps full gas', () => {
  let state = createPedals(), input; const step = (...held) => { ({ input, state } = stepPedals(state, .1, new Set(held), 40, DT)); return input; };
  for (let i = 0; i < 30; i++) step('gas'); assert.equal(input.throttle, 1); assert.equal(input.rocket, false);
  const shots = []; for (let i = 0; i < 40; i++) { step('rocket'); shots.push(input.rocket); assert.equal(input.throttle, 1); assert.equal(input.brake, 0); assert.equal(input.boost, false); }
  assert.deepEqual(shots.map(Number).join('').replace(/0+$/, '0'), '10', 'the first tick only'); step('gas'); assert.equal(step('rocket').rocket, true, 'a new press fires again');
});

test('on an edge it does not jump from one pedal to the other', () => {
  for (const [a, b] of [['gas', 'brake'], ['gas', 'shift'], ['brake', 'shift'], ['gas', 'rocket'], ['shift', 'rocket']]) {
    const [p, q] = [podMiddle(a), podMiddle(b)]; let edge = 0, on = a;
    for (let i = 0; i <= 200 && on === a; i++) { edge = i / 200; on = pedalAt(p.x + (q.x - p.x) * edge, p.y + (q.y - p.y) * edge, a, 'gas', true); }
    let turns = 0; for (let i = 0; i < 40; i++) { const k = edge + (i % 2 ? .025 : -.025), next = pedalAt(p.x + (q.x - p.x) * k, p.y + (q.y - p.y) * k, on, 'gas', true); if (next !== on) turns++; on = next; }
    assert.ok(turns <= 1, `${a} and ${b}: ${turns} changes`);
  }
});

test('beside the control a new finger gives gas, and one that slid off keeps its pedal', () => {
  assert.equal(pedalAt(-5, 4, 'gas'), 'gas'); assert.equal(pedalAt(-5, 4, 'shift'), 'shift'); assert.equal(pedalAt(-5, 4, 'brake'), 'brake'); assert.equal(pedalAt(-5, 4, null), null, 'nobody asked for it: the automatic way');
  assert.equal(pedalAt(1.6, -.5, null), 'gas', 'at the corner of the screen it is Gas'); assert.equal(pedalAt(.4, -1.5, null), 'gas');
});

test('all of it is within the reach of one thumb and covers no more of the screen than the three buttons before it', () => {
  // (points on an iPhone, with the radius that style.css gives Gas there; on an iPad; the three buttons were 78, 78 and 112 wide, and 104, 104 and 148)
  const area = (...widths) => widths.reduce((sum, w) => sum + Math.PI * w * w / 4, 0);
  for (const [radius, before, reach] of [[POD.phone, area(78, 78, 112), 95], [POD.tablet, area(104, 104, 148), 125]]) {
    for (const pedal of ['brake', 'shift', 'rocket']) { const { x, y } = podMiddle(pedal); assert.ok(Math.hypot(x, y) * radius <= reach, `${pedal}: ${(Math.hypot(x, y) * radius).toFixed(0)} pt from Gas`); }
    assert.ok(podCovers() * radius ** 2 <= before, `${Math.round(podCovers() * radius ** 2)} pt² and ${Math.round(before)}`);
    // (Apple asks for 44 points; the brake, which one needs in a hurry, is half as large again)
    const wide = (pedal) => { const [from, to] = POD.arcs[pedal]; return (to - from) * Math.PI / 180 * (POD.ring[0] + POD.ring[1]) / 2 * radius; };
    assert.ok(radius * 2 >= 96 && (POD.ring[1] - POD.ring[0]) * radius >= 44 && wide('brake') >= 76 && wide('shift') >= 56 && wide('rocket') >= 50, 'large enough for a thumb');
  }
});

test('own pedals are the usual way; "Automatic gas" stays after a restart', () => {
  const storage = memory(), it = createGas(storage);
  assert.equal(it.auto, false); it.auto = true; assert.equal(createGas(storage).auto, true); createGas(storage).auto = false; assert.equal(createGas(storage).auto, false);
  assert.equal(createGas(null).auto, false); assert.equal(createGas({ getItem() { throw Error('no'); }, setItem() { throw Error('no'); } }).auto, false);
});
