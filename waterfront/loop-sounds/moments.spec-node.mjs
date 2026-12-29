// Which cue each moment of the loops is: the events, a relic, and the flow chain followed on flow's own rules.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createChainMemo, cueOfEvent, followChain, relicCue } from './moments.mjs';
import { addMove, createChain, resetChain } from '../flow/chain.mjs';
import { GAME_EVENTS } from '../game-events.mjs';

test('each loop event has its cue; a new street block and the older events have none', () => {
  const into = ['', 0];
  assert.deepEqual(cueOfEvent({ type: 'rank', rank: 3 }, into), ['rank', 0]);
  assert.equal(cueOfEvent({ type: 'rank' }, into), into, 'written into the pair it is given');
  assert.deepEqual(cueOfEvent({ type: 'gig', size: 'S' }), ['gig', 0]);
  assert.deepEqual(cueOfEvent({ type: 'gig', size: 'L' }), ['gig', 1]);
  assert.deepEqual(cueOfEvent({ type: 'district', percent: 50 }), ['district', 0]);
  assert.deepEqual(cueOfEvent({ type: 'district', percent: 100 }), ['district', 1]);
  assert.deepEqual(cueOfEvent({ type: 'flow', chain: 4, cents: 900 }), ['bank', 4]);
  assert.deepEqual(cueOfEvent({ type: 'flow', chain: 9 }), ['bank', 5]);
  assert.deepEqual(cueOfEvent({ type: 'flow' }), ['bank', 1]);
  // (wave 3: a rider's request met, a happening done, a feat)
  assert.deepEqual(cueOfEvent({ type: 'request', id: 'quiet', met: true, cents: 400 }), ['gig', 0]);
  assert.equal(cueOfEvent({ type: 'request', id: 'quiet', met: false, cents: 0 }), null, 'a request not met makes no sound');
  assert.deepEqual(cueOfEvent({ type: 'happening', id: 'h-1', kind: 'drive-by', cents: 2500, xp: 80 }), ['gig', 1]);
  assert.deepEqual(cueOfEvent({ type: 'feat', id: 'air-1s', xp: 75 }), ['district', 0]);
  // around town (wave 4)
  assert.deepEqual(cueOfEvent({ type: 'regular', id: 'wen', step: 2, cents: 600, ending: null }), ['gig', 0]);
  assert.deepEqual(cueOfEvent({ type: 'regular', id: 'wen', step: 4, cents: 1200, ending: 'a' }), ['gig', 1], 'a story\'s end is fuller');
  assert.equal(cueOfEvent({ type: 'regular', id: 'wen', step: 3, cents: 0 }), null, 'a ride with no tip makes no sound');
  assert.deepEqual(cueOfEvent({ type: 'lost', returned: true, cents: 900 }), ['gig', 1]);
  assert.equal(cueOfEvent({ type: 'lost', returned: false, cents: 0 }), null, 'a kept item makes no sound');
  assert.deepEqual(cueOfEvent({ type: 'grip', cents: 3000, medal: 'silver' }), ['gig', 0]);
  assert.deepEqual(cueOfEvent({ type: 'grip', cents: 6000, medal: 'gold' }), ['gig', 1]);
  assert.deepEqual(cueOfEvent({ type: 'viewer', cents: 500 }), ['gig', 0]);
  assert.equal(cueOfEvent({ type: 'viewer', cents: 0 }), null);
  assert.equal(cueOfEvent({ type: 'angel', kind: 'stake', cents: -20000 }), null, 'a stake bought makes no sound');
  assert.equal(cueOfEvent({ type: 'angel', kind: 'fold', cents: 0 }), null);
  assert.deepEqual(cueOfEvent({ type: 'angel', kind: 'exit', cents: 9000, mult: 0.4 }), ['gig', 0]);
  assert.deepEqual(cueOfEvent({ type: 'angel', kind: 'exit', cents: 60000, mult: 3 }), ['gig', 1]);
  assert.deepEqual(cueOfEvent({ type: 'angel', kind: 'exit', cents: 400000, mult: 10 }), ['district', 1]);
  assert.deepEqual(cueOfEvent({ type: 'coldchain', run: 'dough', delivered: true, grade: 'B', cents: 5000 }), ['gig', 0]);
  assert.deepEqual(cueOfEvent({ type: 'coldchain', run: 'bricks', delivered: true, grade: 'A', cents: 9000 }), ['gig', 1], 'grade A is fuller');
  assert.equal(cueOfEvent({ type: 'coldchain', run: 'dough', delivered: false, grade: null, cents: 0 }), null, 'a lost run makes no sound');
  assert.deepEqual(cueOfEvent({ type: 'mixer', escaped: true, unseen: false, cents: 2500 }), ['gig', 0]);
  assert.deepEqual(cueOfEvent({ type: 'mixer', escaped: true, unseen: true, cents: 8000 }), ['gig', 1], 'never seen is fuller');
  assert.equal(cueOfEvent({ type: 'mixer', escaped: false, cornered: 3, cents: 0 }), null, 'a cornered mixer makes no sound');
  assert.deepEqual([cueOfEvent({ type: 'mission', won: true, stars: 2 }), cueOfEvent({ type: 'mission', won: true, stars: 3 })], [['district', 0], ['district', 1]], 'three stars are fuller');
  assert.equal(cueOfEvent({ type: 'mission', won: false, stars: 0 }), null, 'a mission lost makes no sound');
  for (const type of ['street', 'fare', 'race', 'challenge', 'postcard', 'daily', 'relic']) assert.equal(cueOfEvent({ type }), null, type);
  assert.equal(cueOfEvent(null), null);
  for (const type of ['rank', 'gig', 'district', 'flow', 'relic', 'coldchain', 'mixer', 'mission']) assert.ok(GAME_EVENTS.includes(type), type + ' is a game event');
});

test('a relic is a find, or a set when it filled one, and the fullest when it was the last of fifty', () => {
  assert.deepEqual(relicCue(0, 0, 1, 50), ['find', 0]);
  assert.deepEqual(relicCue(1, 2, 20, 50), ['set', 0]);
  assert.deepEqual(relicCue(4, 5, 50, 50), ['set', 1]);
  assert.deepEqual(relicCue(NaN, NaN, 7, 50), ['find', 0], 'no summary to read: a find');
  assert.deepEqual(relicCue(NaN, NaN, 50, 50), ['set', 1]);
});

test('the chain: a tick for each move, a lift when the multiplier rises, nothing for a bank, a loss for a bust', () => {
  const chain = createChain(), memo = createChainMemo();
  let banks = 0;
  assert.equal(followChain(memo, chain, banks), '', 'the first look only learns');
  addMove(chain, 'near');
  assert.equal(followChain(memo, chain, banks), 'tick');
  assert.equal(memo.p, 1);
  assert.equal(followChain(memo, chain, banks), '', 'nothing new');
  addMove(chain, 'drift');
  assert.equal(followChain(memo, chain, banks), 'lift', 'two moves: x2');
  assert.equal(memo.p, 2);
  addMove(chain, 'drift', 2);
  assert.equal(followChain(memo, chain, banks), 'tick', 'a move that grows is a tick too');
  assert.equal(memo.p, 2);
  addMove(chain, 'air'); addMove(chain, 'speed'); addMove(chain, 'landing');
  assert.equal(chain.moves, 5);
  assert.equal(followChain(memo, chain, banks), 'lift', 'three moves between two frames, the fifth of the chain: one lift to x3');
  assert.equal(memo.p, 3);
  // (banked: the flow event came first)
  banks++; resetChain(chain);
  assert.equal(followChain(memo, chain, banks), '', 'a bank is the bank cue (the flow event), not a loss');
  addMove(chain, 'near'); followChain(memo, chain, banks);
  addMove(chain, 'thread');
  assert.equal(followChain(memo, chain, banks), 'lift');
  resetChain(chain);
  assert.equal(followChain(memo, chain, banks), 'loss', 'ended with no bank: lost');
  assert.equal(memo.p, 2, 'from where it stood');
  // (lost, and a new chain begun in the same frame)
  addMove(chain, 'near'); addMove(chain, 'air'); followChain(memo, chain, banks);
  resetChain(chain); addMove(chain, 'near');
  assert.equal(followChain(memo, chain, banks), 'loss', 'the loss is told before the new chain');
  addMove(chain, 'drift');
  assert.equal(followChain(memo, chain, banks), 'lift', 'and the new chain goes on');
});

test('a chain already alive when the sounds start makes no sound until it moves', () => {
  const chain = createChain(), memo = createChainMemo();
  addMove(chain, 'near'); addMove(chain, 'drift');
  assert.equal(followChain(memo, chain, 0), '');
  addMove(chain, 'air');
  assert.equal(followChain(memo, chain, 0), 'tick');
  assert.equal(followChain(memo, null, 0), '', 'no flow module: nothing');
});
