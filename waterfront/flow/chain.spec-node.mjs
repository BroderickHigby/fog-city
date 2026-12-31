// LC_ALL=C node --test waterfront/flow/chain.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAIN, MOVES, MOVE_TYPES, addMove, createChain, multiplier, nextStep, resetChain, settle, tickChain, tipsFor } from './chain.mjs';

test('the multiplier rises with the number of moves: x2 from 2, x3 from 5, x4 from 9, x5 from 14', () => {
  assert.deepEqual([0, 1, 2, 4, 5, 8, 9, 13, 14, 60].map(multiplier), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  assert.deepEqual([0, 1, 2, 5, 9, 13, 14, 30].map(nextStep), [2, 2, 5, 9, 14, 14, 0, 0]);
});

test('every move has a name, a line on how to do it and tiers whose points rise', () => {
  assert.deepEqual(MOVE_TYPES, ['near', 'thread', 'nearDrift', 'nearAir', 'drift', 'air', 'landing', 'speed']);
  for (const type of MOVE_TYPES) {
    const m = MOVES[type];
    assert.ok(m.name && m.how.endsWith('.'), type);
    let last = 0;
    for (const t of m.tiers) { assert.ok(t.label && t.points > last, type + ' ' + t.label); last = t.points; }
  }
  // (no move is about people: the game's rule)
  assert.ok(!MOVE_TYPES.some((t) => /people|person|walker|pedestrian/i.test(MOVES[t].name + MOVES[t].how)));
});

test('a move starts a chain and adds its points times the multiplier it brings the chain to', () => {
  const c = createChain();
  assert.equal(c.live, false);
  assert.equal(addMove(c, 'near'), 150);
  assert.deepEqual([c.live, c.points, c.moves, c.multiplier, c.left, c.last, c.stepped], [true, 150, 1, 1, CHAIN.window[1], 'Near miss', false]);
  assert.equal(addMove(c, 'drift'), 200); // 100 at x2
  assert.deepEqual([c.points, c.moves, c.multiplier, c.last, c.gain, c.stepped], [350, 2, 2, 'Drift', 200, true]);
  assert.equal(addMove(c, 'air'), 200);
  assert.equal(c.stepped, false);
});

test('the same move again in one chain is worth less each time, so variety pays', () => {
  const same = createChain(), gains = [];
  for (let i = 0; i < 7; i++) gains.push(addMove(same, 'near'));
  // 150 at 100%, 80%, 65%, 50%, then 40% for ever; times x1, x2, x2, x2, x3, x3, x3
  assert.deepEqual(gains, [150, 240, 196, 150, 180, 180, 180]);
  const mixed = createChain();
  for (const type of ['near', 'drift', 'air', 'speed', 'landing', 'thread', 'near']) addMove(mixed, type);
  assert.ok(mixed.points > same.points, `${mixed.points} > ${same.points}`);
  // (a new chain starts fresh)
  resetChain(same);
  assert.equal(addMove(same, 'near'), 150);
});

test('a move that grows pays the difference to its next tier, fills the clock, and is still one move', () => {
  const c = createChain();
  assert.equal(addMove(c, 'drift', 1), 100);
  tickChain(c, 200);
  assert.equal(addMove(c, 'drift', 2), 100);  // 200 - 100
  assert.deepEqual([c.moves, c.counts.drift, c.last, c.left, c.multiplier], [1, 1, 'Long drift', CHAIN.window[1], 1]);
  assert.equal(addMove(c, 'drift', 3), 200);  // 400 - 200
  assert.equal(c.points, 400);
  // the next slide is a second drift: 80% of everything, at x2
  assert.equal(addMove(c, 'drift', 1), 160);
  assert.equal(addMove(c, 'drift', 2), 160);
  assert.deepEqual([c.moves, c.counts.drift], [2, 2]);
});

test('a tier with nothing under it is a new move at its full points; a near miss never grows', () => {
  const c = createChain();
  assert.equal(addMove(c, 'speed', 2), 150);
  assert.equal(c.moves, 1);
  const n = createChain();
  addMove(n, 'near', 1);
  assert.equal(addMove(n, 'near', 2), 400);   // a close shave after a near miss: a second move, 250 * 80% at x2
  assert.deepEqual([n.moves, n.counts.near, n.last], [2, 2, 'Close shave']);
});

test('an unknown move is nothing; a tier out of range is the nearest one', () => {
  const c = createChain();
  assert.equal(addMove(c, 'wheelie'), 0);
  assert.equal(c.live, false);
  assert.equal(addMove(c, 'air', 9), 500);
  assert.equal(c.last, 'Huge air');
});

test('the clock: a move fills it, time empties it, a held clock stands', () => {
  const c = createChain();
  assert.equal(tickChain(c, 100), false);     // no chain, no clock
  addMove(c, 'near');
  assert.equal(tickChain(c, CHAIN.window[1] - 1), false);
  assert.equal(c.left, 1);
  assert.equal(tickChain(c, 500, true), false); // held: in the air, in a slide, at speed
  assert.equal(c.left, 1);
  addMove(c, 'drift');
  assert.equal(c.left, CHAIN.window[2]);
  assert.equal(tickChain(c, CHAIN.window[2]), true);
  assert.equal(c.left, 0);
  assert.equal(c.age, CHAIN.window[1] - 1 + 500 + CHAIN.window[2]);
});

test('a longer chain leaves less time: the window never grows with the multiplier', () => {
  for (let m = 2; m <= 5; m++) assert.ok(CHAIN.window[m] <= CHAIN.window[m - 1] && CHAIN.window[m] >= 240, 'x' + m);
  const c = createChain();
  for (let i = 0; i < 14; i++) addMove(c, MOVE_TYPES[i % MOVE_TYPES.length]);
  assert.deepEqual([c.multiplier, c.left], [5, CHAIN.window[5]]);
});

test('settle gives the flow event its fields; the best single move is the top', () => {
  const c = createChain();
  addMove(c, 'near'); addMove(c, 'air', 1); addMove(c, 'air', 2); addMove(c, 'drift'); addMove(c, 'near', 2);
  const r = settle(c);
  assert.deepEqual(Object.keys(r), ['points', 'cents', 'moves', 'chain', 'top', 'counts']);
  // (Big air and Close shave are both 250: the first to reach it stays the top)
  assert.deepEqual(r, { points: c.points, cents: c.points, moves: 4, chain: 2, top: 'Big air', counts: { near: 2, drift: 1, air: 1 } });
});

test('tips: a cent a point, and one chain pays $99 at most', () => {
  assert.equal(tipsFor(840), 840);
  assert.equal(tipsFor(0), 0);
  assert.equal(tipsFor(250_000), 9900);
  const c = createChain();
  for (let i = 0; i < 80; i++) addMove(c, 'air', 3);
  assert.ok(c.points > 9900);
  assert.equal(settle(c).cents, 9900);
});

test('synergy (issue 852): a Drift-by and a Fly-by are worth more than their two parts, and pay less the second time', () => {
  const c = createChain();
  assert.equal(addMove(c, 'nearDrift'), 400);
  assert.ok(MOVES.nearDrift.tiers[0].points > MOVES.near.tiers[0].points + MOVES.drift.tiers[0].points);
  assert.ok(MOVES.nearAir.tiers[0].points > MOVES.near.tiers[0].points + MOVES.air.tiers[0].points);
  // the second move makes x2; the second Drift-by is paid at 0.8 of 400
  assert.equal(addMove(c, 'nearDrift'), Math.round(400 * CHAIN.repeat[1]) * 2);
  assert.equal(c.last, 'Drift-by');
  assert.equal(addMove(c, 'nearAir', 2), 750 * 2);
  assert.equal(c.last, 'Fly-by shave');
});
