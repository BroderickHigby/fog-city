// A hard hit throws a car (RULES.crash of race.mjs): it leaves the road, rolls in the air, bangs down, slides, and drives on.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FILES, readPhoneRace } from './data/read.mjs';
import { speedFor } from './help.mjs';
import { createPhoneRace, DT, HZ, RULES } from './race.mjs';

const [pack, boundary, street, raceFile] = FILES.map((name, i) => { const b = fs.readFileSync(new URL(`./data/${name}`, import.meta.url)); return i ? JSON.parse(b) : new Uint8Array(b); });
const data = readPhoneRace({ pack, boundary, street, race: raceFile }), parked = JSON.parse(fs.readFileSync(new URL('./looks/parked.json', import.meta.url))).rows;

/** A race with nobody else near, driven to `metre` with a foot that never brakes. */
function drive(metre, { brakes = false, from = 0 } = {}) {
  const it = createPhoneRace(data, { cars: 2, hard: 0, seed: 1 }); it.start();
  while (it.progress.s < metre && it.seconds < 200) { const hands = it.autopilot({ boost: false }); it.step(brakes || it.progress.s < from ? hands : { ...hands, brake: 0, throttle: 1 }); }
  return it;
}
/** What happens from the first hard hit after `metre` on, for `seconds`. */
function crashAfter(metre, seconds = 4) {
  const it = drive(metre - 150, { brakes: true }), { route } = it.course, seen = { over: 0, under: 0, turned: 0, tip: 0, axis: null, drives: null, wide: 0, before: 0, after: 0, slides: 0 };
  let last = it.car, was = 0; const go = () => it.step({ ...it.autopilot({ boost: false }), brake: 0, throttle: 1 });
  while (!it.springs.tumble && it.progress.s < metre + 60) { last = it.car; go(); }
  assert.ok(it.springs.tumble, `nobody crashed at metre ${metre}`);
  seen.before = Math.hypot(last.speed, last.lateral ?? 0); seen.after = Math.hypot(it.car.speed, it.car.lateral ?? 0); seen.axis = it.springs.tumble.axis;
  for (let i = 1; i <= seconds * HZ; i++) {
    const over = it.car.y - it.ground(it.car.x, it.car.z), t = it.springs.tumble, near = route.nearest(it.car.x, it.car.z, it.progress.s);
    seen.over = Math.max(seen.over, over); seen.under = Math.min(seen.under, over); seen.wide = Math.max(seen.wide, Math.abs(near.d) - route.street(near.s).width / 2);
    if (t) { seen.turned += Math.abs(t.righting ? 0 : t.angle - was); was = t.angle; seen.tip = Math.max(seen.tip, Math.abs(t.angle)); assert.equal(seen.drives, null, 'it rolled a second time'); } else seen.drives ??= i * DT;
    if (over < .02 && t) seen.slides += Math.hypot(it.car.speed, it.car.lateral ?? 0) * DT;
    go();
  }
  return seen;
}

test('a hard hit from the side throws the car off the road; it rolls at least half round, bangs down, slides, and drives on within 2.8 s', () => {
  const seen = crashAfter(2187);
  assert.equal(seen.axis, 'roll'); assert.ok(seen.over > .4 && seen.over < 1.4, `${seen.over.toFixed(2)} m over the road`); assert.ok(seen.turned > Math.PI, `${seen.turned.toFixed(1)} rad`);
  assert.ok(seen.slides > 6, `it slid ${seen.slides.toFixed(0)} m`); assert.ok(seen.drives < 2.8, `${seen.drives?.toFixed(1)} s`); assert.ok(seen.under > -.02 && seen.wide < .5);
  assert.ok(seen.after < seen.before * .6, `${seen.before.toFixed(0)} m/s before and ${seen.after.toFixed(0)} after`);
});
test('straight into a barrier its tail comes up and falls back: it never stands on its nose', () => {
  let straight = 0;
  for (const metre of [2639, 2847, 4461, 4678]) {
    const seen = crashAfter(metre); assert.ok(seen.drives < 2.8 && seen.under > -.02 && seen.wide < .5, `metre ${metre}: ${JSON.stringify(seen)}`);
    if (seen.axis !== 'pitch') continue; // (a little from the side: it rolls)
    straight++; assert.ok(seen.tip > .3 && seen.tip < 1, `${seen.tip.toFixed(2)} rad`); assert.ok(seen.over > .1 && seen.over < .8);
  }
  assert.ok(straight >= 1, 'nobody drove straight into a barrier in this test');
});
test('who brakes for a square corner is quicker than who lets the barrier stop him', () => {
  for (const corner of [2639, 2847, 4461]) { // (each with a free street behind it)
    const time = (brakes) => {
      const it = drive(corner - 140, { brakes: true }), from = it.seconds;
      while (it.progress.s < corner + 140 && it.seconds < from + 30) { const brake = brakes && it.car.speed > speedFor(it.course.route, it.progress.s, it.car.speed, 13); it.step({ ...it.autopilot({ boost: false }), brake: brake ? 1 : 0, throttle: brake ? 0 : 1 }); }
      return it.seconds - from;
    };
    const good = time(true), bad = time(false); assert.ok(bad > good + .25, `metre ${corner}: ${good.toFixed(1)} s with the brake, ${bad.toFixed(1)} s without`);
  }
});
test('after a crash the engine comes back to its full strength in a moment', () => {
  const it = drive(2847 - 150, { brakes: true }), go = () => it.step({ ...it.autopilot({ boost: false }), brake: 0, throttle: 1 });
  while (!it.springs.tumble) go(); while (it.springs.tumble) go();
  const gain = () => { const v = it.car.speed; for (let i = 0; i < 30; i++) go(); return (it.car.speed - v) * 2; }, weak = gain(); for (let i = 0; i < RULES.crash.weak * HZ - 30; i++) go(); const strong = gain();
  assert.ok(weak > 3 && strong > weak * 1.5, `${weak.toFixed(1)} and then ${strong.toFixed(1)} m/s each second`);
});
test('a rival who rolls over is thrown too, and is back on the road soon', () => {
  let high = 0, rolls = 0, longest = 0;
  for (const seed of [1, 3]) {
    const it = createPhoneRace(data, { seed, parked }), lies = new Map(); it.start();
    for (let i = 0; i < 160 * HZ && it.phase !== 'done'; i++) {
      it.step({ ...it.autopilot({ boost: true }), brake: 0, throttle: 1 }); // (he drives into them)
      for (const { key, d } of it.rivals) {
        const n = d.susp.tumble ? (lies.get(key) ?? 0) + 1 : 0; if (n === 1) rolls++; lies.set(key, n); longest = Math.max(longest, n * DT);
        if (n) { const over = d.car.y - it.ground(d.car.x, d.car.z); high = Math.max(high, over); assert.ok(over > -.02 && over < 1.4, `${over.toFixed(2)} m`); }
      }
    }
  }
  assert.ok(rolls >= 1, 'no rival rolled in two races'); assert.ok(high > .15, `${high.toFixed(2)} m`); assert.ok(longest < RULES.roll + .8, `${longest.toFixed(1)} s`);
});
