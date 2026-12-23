import test from 'node:test';
import assert from 'node:assert/strict';
import { createMoves, stepMoves, settleMoves, moveText, moveRows, photoFinish, SLING, SPINOUT, PASS, AIR, BURN } from './moves.mjs';

const DT = 1 / 60;
const base = { sinceGo: 20, wake: null, speed: 40, grounded: true, upright: true, crash: 0, order: ['race:dax', 'player', 'race:juno'], spun: [], boost: { fired: null, firing: false } };
/** Runs ticks of `at(i)` over the base input; returns { moves, events, units, push (m/s) }. */
function run(ticks, at = () => ({}), from = createMoves(), tick0 = 1000) {
  let m = from, units = 0, push = 0;
  const events = [];
  for (let i = 0; i < ticks; i++) {
    const r = stepMoves(m, { ...base, ...at(i), tick: tick0 + i }, DT);
    m = r.moves; units += r.units; push += r.kick * DT; events.push(...r.events);
  }
  return { moves: m, events, units, push, tick: tick0 + ticks };
}

test('a quiet drive pays nothing', () => {
  const r = run(600);
  assert.deepEqual([r.events, r.units, r.push], [[], 0, 0]);
});

test('the slingshot: a full draft and a pull out push the car once; a short draft does not', () => {
  const full = run(200, (i) => ({ wake: i < 80 ? 'race:dax' : null }));
  assert.deepEqual(full.events.map((e) => [e.type, e.key]), [['sling', 'race:dax']]);
  assert.ok(Math.abs(full.push - SLING.gain) < 1e-6);
  assert.equal(full.units, 0);
  assert.equal(run(200, (i) => ({ wake: i < 40 ? 'race:dax' : null })).events.length, 0);
  assert.equal(run(200, (i) => ({ wake: i < 80 ? 'race:dax' : null, speed: 10 })).events.length, 0, 'not at a crawl');
});

test('a hard crash ends the slingshot push', () => {
  const r = run(200, (i) => ({ wake: i < 80 ? 'race:dax' : null, crash: i === 95 ? 12 : 0 }));
  assert.ok(r.push < SLING.gain / 2);
});

test('a spinout pays one bottle, once per rival in its time', () => {
  const r = run(300, (i) => ({ spun: i === 5 || i === 60 ? ['race:juno'] : i === 90 ? ['race:dax'] : [] }));
  assert.equal(r.units, 2 * SPINOUT.units);
  assert.deepEqual(r.events.map((e) => e.key), ['race:juno', 'race:dax']);
});

test('a pass counts once it holds, counted once per rival, and a swap back and forth is no pass', () => {
  const ahead = ['player', 'race:dax', 'race:juno'], behind = base.order;
  const held = run(120, (i) => ({ order: i < 10 ? behind : ahead }));
  assert.deepEqual(held.events.map((e) => [e.type, e.key, e.place, e.units]), [['pass', 'race:dax', 1, PASS.units]]);
  const again = run(240, (i) => ({ order: i < 60 ? behind : ahead }), held.moves, held.tick);
  assert.deepEqual(again.events.map((e) => [e.key, e.units]), [['race:dax', 0]]);
  assert.equal(again.moves.stats.passes, 1);
  assert.equal(run(400, (i) => ({ order: i % 40 < 20 ? behind : ahead })).events.length, 0);
  assert.equal(run(120, (i) => ({ speed: 0, order: i < 10 ? behind : ahead })).events.length, 0, 'a standing car passes nobody');
  assert.equal(run(120, (i) => ({ sinceGo: 1 + i / 60, order: i < 10 ? behind : ahead })).events.length, 0, 'the start sorts itself out');
});

test('big air pays a clean landing, more for a longer flight, and nothing for a hop, a crash or a roll', () => {
  const fly = (s, landing = {}) => run(300, (i) => (i < s * 60 ? { grounded: false } : landing));
  assert.equal(fly(.3).units, 0);
  assert.ok(fly(.6).units >= AIR.units);
  assert.ok(fly(1.2).units > fly(.6).units);
  assert.equal(fly(3).units, AIR.most);
  assert.equal(fly(1.2, { crash: 9 }).units, 0);
  assert.equal(fly(1.2, { upright: false }).units, 0);
});

test('the full burn: four bursts end to end give one back; a gap or a crash does not', () => {
  const burn = (n, crashAt = -1) => run(n * 60 + 5, (i) => ({ crash: i === crashAt ? 10 : 0, boost: { fired: i < n * 60 && i % 60 === 0 ? (i ? 'queued' : 'fresh') : null, firing: i < n * 60 } }));
  assert.equal(burn(BURN.bursts).units, BURN.units);
  assert.equal(burn(3).units, 0);
  assert.equal(burn(4, 100).units, 0);
  assert.equal(run(500, (i) => ({ boost: { fired: i % 100 === 0 ? 'fresh' : null, firing: i % 100 < 60 } })).units, 0);
});

test('a reset drops what was half done and keeps what was paid', () => {
  const r = run(80, () => ({ wake: 'race:dax', spun: ['race:juno'] }));
  const m = settleMoves(r.moves);
  assert.equal(m.sling.draft, 0);
  assert.equal(m.stats.spinouts, 1);
  assert.equal(run(60, () => ({}), m, r.tick).events.length, 0);
});

test('the words are short, and the card row leaves out what did not happen', () => {
  assert.equal(moveText({ type: 'spinout', units: 25 }, 'Juno'), 'You spun Juno · NOS +25');
  assert.equal(moveText({ type: 'pass', units: 0, place: 3 }, 'Juno'), 'Passed Juno · 3rd');
  assert.equal(moveText({ type: 'pass', units: 0, place: 1 }, 'Dax'), 'You lead the race');
  assert.equal(moveText({ type: 'air', units: 8, seconds: 1.21 }), 'Big air 1.2 s · NOS +8');
  assert.deepEqual(moveRows(createMoves().stats), []);
  assert.deepEqual(moveRows({ slings: 1, spinouts: 2, passes: 3, air: 1.2, burns: 0 }), [['Moves', '2 spinouts · 3 passes · 1 slingshot · 1.2 s air']]);
});

test('a photo finish is the nearest car within the time, ahead or behind', () => {
  assert.deepEqual(photoFinish([['player', { at: 60 }], ['race:dax', { at: 60.5 }], ['race:juno', { at: null }]]), null);
  const p = photoFinish([['player', { at: 60 }], ['race:dax', { at: 59.9 }], ['race:juno', { at: 60.2 }]]);
  assert.equal(p.key, 'race:dax');
  assert.ok(Math.abs(p.by + .1) < 1e-9);
  assert.equal(photoFinish([['player', { at: null }], ['race:dax', { at: 60 }]]), null);
});
