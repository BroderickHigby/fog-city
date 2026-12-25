// The pieces of a rocket's fire and smoke: node --test waterfront/phone-race/rocket-fire.spec-node.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { blast, BURN, burning, fizzle, GO, KIND, launch, PIECES } from './rocket-fire.mjs';
import { ROCKET } from './rockets.mjs';
import { seeded } from '../race/rival-driver.mjs';

const CAR = [30, -40]; // (a car on its way at 112 mph)
const all = (seed) => { const random = seeded(seed); return { launch: launch(random, CAR), blast: blast(random, CAR), burning: Array.from({ length: Math.ceil((BURN.for - BURN.from) / BURN.each) }, () => burning(random, CAR)).flat(), fizzle: fizzle(random) }; };
const ends = (p) => p.after + p.life, SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

test('all pieces of a shot are there at once: none takes the place of another that one still sees', () => {
  for (const seed of SEEDS) {
    const { launch: flash, blast: ball, burning: car } = all(seed);
    assert.ok(flash.length + ball.length + car.length <= PIECES, `${flash.length} + ${ball.length} + ${car.length} of ${PIECES}`);
    assert.ok(Math.max(...ball.map(ends), BURN.for + Math.max(...car.map(ends))) < ROCKET.reload, 'and they are gone when the next rocket is loaded');
  }
});

test('each piece can be drawn: it has an end, a size and a place over the road', () => {
  const kinds = new Set(Object.values(KIND));
  for (const seed of SEEDS) for (const p of Object.values(all(seed)).flat()) {
    const what = JSON.stringify(p);
    assert.ok([...p.at, ...p.go, p.first, p.last, p.life, p.after].every(Number.isFinite), what); assert.ok(kinds.has(p.kind), what);
    assert.ok(p.life > .05 && p.after >= 0 && p.at[1] >= 0, what); assert.ok(p.first > 0 && p.last >= p.first && p.last <= 10, what);
  }
});

test('the player sees the road again soon: after two and a half seconds only the mark on the road is left', () => {
  for (const seed of SEEDS) {
    const { blast: ball, burning: car } = all(seed), late = ball.filter((p) => ends(p) > 2.5);
    assert.ok(late.length > 0 && late.every((p) => p.kind === KIND.mark), JSON.stringify(late)); assert.ok(late.every((p) => p.last < 3), 'and it is no wider than a lane');
    assert.ok(car.every((p) => ends(p) < 1.5));
  }
});

test('the ball of fire: hot in the middle first, its smoke comes after it, and it goes on with the car that was hit', () => {
  const far = (p, i) => p.go[i] * GO.far; // (how far a piece comes)
  for (const seed of SEEDS) {
    const { blast: ball } = all(seed), fire = ball.filter((p) => p.kind === KIND.fire), soot = ball.filter((p) => p.kind === KIND.soot), mean = (list, f) => list.reduce((sum, p) => sum + f(p), 0) / list.length;
    assert.ok(fire.length >= 8 && soot.length >= 6); assert.ok(fire.every((p) => p.after === 0) && soot.every((p) => p.after > 0));
    assert.ok(mean(soot, ends) > mean(fire, ends), 'the smoke stays longer'); assert.ok(mean(soot, (p) => far(p, 1)) > .8, 'and goes up');
    assert.ok(mean(fire, (p) => far(p, 0)) > 1 && mean(fire, (p) => far(p, 2)) < -1.5, 'the way of the car');
    assert.ok(ball.findIndex((p) => p.kind === KIND.fire) > ball.findIndex((p) => p.kind === KIND.soot), 'the fire is drawn over its smoke');
  }
});

test('the same numbers give the same fire: a film can be taken twice', () => {
  assert.deepEqual(all(3), all(3)); assert.notDeepEqual(all(3).blast, all(4).blast);
});
