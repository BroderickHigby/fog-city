import test from 'node:test';
import assert from 'node:assert/strict';
import { NIGHT, begin, createNightfall, finish, isNight, keep, stepNightfall } from './nightfall.mjs';

const DT = 1 / 60;
const rng = (seed) => () => (seed = (seed * 16807 + 11) % 2147483647) / 2147483647;
function run(s, seconds, random, at = () => ({})) {
  const seen = [];
  for (let i = 0, n = Math.round(seconds / DT); i < n; i++) { stepNightfall(s, DT, at(i * DT), random); for (const e of s.events) seen.push({ ...e, t: i * DT }); s.events.length = 0; }
  return seen;
}

test('it comes after 30 minutes of play, give or take one, again and again, and lasts three minutes', () => {
  const random = rng(4), s = createNightfall(random), seen = run(s, 4 * 34 * 60, random);
  const at = (type) => seen.filter((e) => e.type === type).map((e) => e.t), dusk = at('dusk'), rise = at('rise'), dawn = at('dawn'), day = at('day');
  assert.ok(dusk.length >= 3);
  dusk.forEach((t, i) => { const from = i ? dawn[i - 1] : 0; assert.ok(Math.abs(t - from - 1800) <= 66, `night ${i} after ${(t - from) / 60} min`); });
  rise.forEach((t, i) => { assert.ok(t - dusk[i] <= 15, 'the first robots within 15 s'); if (dawn[i]) assert.ok(Math.abs(dawn[i] - t - 180) < .1); if (day[i]) assert.ok(day[i] > dawn[i]); });
  assert.ok(new Set(dusk.map((t, i) => Math.round(t - (dawn[i - 1] ?? 0)))).size > 1, 'not on the minute each time');
});

test('never in a race or a mission: it waits, and comes a little after', () => {
  const random = rng(8), s = createNightfall(random);
  const seen = run(s, 45 * 60, random, (t) => ({ blocked: t > 20 * 60 && t < 40 * 60 }));
  assert.equal(seen[0].type, 'dusk'); assert.ok(seen[0].t > 40 * 60 + 15 && seen[0].t < 40 * 60 + 40, `${seen[0].t}`);
});

test('a menu stops its clock, and the next visit counts on', () => {
  const random = rng(2), s = createNightfall(random); run(s, 600, random); run(s, 600, random, () => ({ playing: false }));
  assert.ok(Math.abs(s.played - 600) < .1);
  const again = createNightfall(rng(77), JSON.parse(JSON.stringify(keep(s))));
  assert.ok(Math.abs(again.played - 600) <= 1); assert.ok(Math.abs(again.due - s.due) <= 1);
  for (const bad of [null, {}, { played: 'x', due: -4 }, { played: NaN, due: 1e9 }]) { const b = createNightfall(random, bad); assert.ok(b.due >= 1740 && b.due <= 1860 && b.played === 0); }
});

test('from the map it begins at once, one at a time, and a full time passes until the next', () => {
  const random = rng(6), s = createNightfall(random); run(s, 25 * 60, random);
  assert.equal(begin(s, 'map'), true); assert.equal(begin(s, 'map'), false); assert.ok(isNight(s));
  const seen = run(s, 34 * 60, random); const [first, , , next] = [seen[0], seen[1], seen[2], seen.filter((e) => e.type === 'dusk')[1]];
  assert.deepEqual([first.type, first.by], ['dusk', 'map']); assert.ok(next.t > 29 * 60);
});

test('it can end early: the light comes back and it is day again', () => {
  const random = rng(3), s = createNightfall(random); begin(s); run(s, 20, random); assert.equal(finish(s, random, 'over'), true); assert.equal(finish(s, random), false);
  assert.deepEqual(run(s, 6, random).map((e) => e.type), ['dawn', 'day']); assert.equal(s.phase, 'day');
});
