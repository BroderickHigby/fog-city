// The regulars' rules: which fare and which regular, the beats of a ride along the fare, the answers and the
// endings, the pieces a line is shown in, the tips and the XP.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAST, RIDES, KEYS, regularOf, lineText, textsOf } from './cast.mjs';
import {
  TUNE, chooseRegular, openCast, endedCount, hasJoined, endingOf, tipOf, xpOf, titleOf, chunks, pieceTicks, progressOf,
  createRide, boardRide, arriveRide, stepRide, answerRide, finishRide, cardOf, roll,
} from './rules.mjs';
import { XP } from '../career/xp.mjs';

/** Run one ride to its drop-off: board, wait for the choice, answer `index` (null: never), drop off. */
function rideThrough(id, step, prior, index, { p = 0.5, round = 0 } = {}) {
  const x = createRide({ id, step, round, answers: prior, tripId: 't' });
  boardRide(x);
  for (let i = 0; i < 400 && x.phase !== 'ask'; i++) stepRide(x, { p, live: true }, 10);
  assert.equal(x.phase, 'ask', id + ' ride ' + step + ' asks');
  if (index !== null) assert.ok(answerRide(x, index));
  for (let i = 0; i < 200 && x.phase !== 'idle'; i++) stepRide(x, { p, live: true }, 10);
  return finishRide(x);
}

/**
 * Play `fares` fares from a fresh record: the regulars the rules pick, each ride answered by `answer(id, step)`.
 * `before`: fares the player had before (0: a new player). Returns the log (a regular's id or null per fare) and
 * the states.
 */
function play(fares, { seed = 's', answer = () => 0, before = 0 } = {}) {
  const states = {};
  let gap = 0, met = false, last = null, serial = 0;
  const log = [];
  for (let i = 0; i < fares; i++) {
    const tripId = seed + ':' + i;
    const pick = chooseRegular({ tripId, firstFare: before + i === 0, gap, met, last, open: openCast(states) });
    if (!pick.id) { log.push(null); gap++; continue; }
    const s = (states[pick.id] ??= { step: 0, round: 0, at: 0, answers: [], endings: [] });
    const out = rideThrough(pick.id, s.step + 1, s.answers, answer(pick.id, s.step + 1));
    s.answers = out.answers; s.step = out.step; s.at = ++serial;
    if (out.ending && !s.endings.includes(out.ending)) s.endings.push(out.ending);
    gap = 0; met = true; last = pick.id;
    log.push(pick.id);
  }
  return { log, states };
}

test('a new player meets the first regular on the second or third fare, never the first', () => {
  const firsts = new Set();
  for (let k = 0; k < 300; k++) {
    const { log } = play(4, { seed: 'new' + k });
    assert.equal(log[0], null, 'never on the first fare');
    const i = log.findIndex(Boolean);
    assert.ok(i === 1 || i === 2, 'seed ' + k + ': first regular on fare ' + (i + 1));
    firsts.add(i);
  }
  assert.deepEqual([...firsts].sort(), [1, 2], 'some on the second fare, some on the third');
  // (a player with fares before the regulars came: on the first, second or third fare the module sees)
  for (let k = 0; k < 200; k++) {
    const i = play(4, { seed: 'old' + k, before: 12 }).log.findIndex(Boolean);
    assert.ok(i >= 0 && i <= 2, 'old player seed ' + k + ': ' + i);
  }
});

test('at most one regular in three fares, about one in three and a half, never the same one twice in a row', () => {
  let rides = 0, fares = 0;
  for (let k = 0; k < 120; k++) {
    const { log } = play(60, { seed: 'cad' + k, answer: (id, step) => (step % 2) });
    let since = Infinity, last = null;
    log.forEach((id, i) => {
      if (!id) { since++; return; }
      assert.ok(since >= TUNE.minGap, 'seed ' + k + ' fare ' + i + ': only ' + since + ' plain fares since the last regular');
      if (last !== null && openCast({}).length > 1) assert.notEqual(id, last, 'seed ' + k + ' fare ' + i + ': ' + id + ' twice in a row');
      since = 0; last = id; rides++;
    });
    fares += log.length;
  }
  const every = fares / rides;
  assert.ok(every > 3 && every < 4, 'one regular every ' + every.toFixed(2) + ' fares');
});

test('the three who start take turns; the one who waited longest rides next', () => {
  const { log } = play(45, { seed: 'turns' });
  const order = log.filter(Boolean);
  assert.deepEqual(order.slice(0, 3), ['wen', 'dot', 'skip'], 'each met once first, in cast order');
  assert.deepEqual(order.slice(3, 9), ['wen', 'dot', 'skip', 'wen', 'dot', 'skip'], 'then in turn');
  assert.deepEqual(openCast({}).map((o) => o.id), ['wen', 'dot', 'skip'], 'three start');
});

test('a story ends after four rides, one more regular joins for each story ended, and all six can end', () => {
  const states = {};
  assert.equal(endedCount(states), 0);
  states.wen = { step: 4, round: 0, at: 9, answers: ['a', 'a', 'a', 'a'], endings: ['a'] };
  assert.deepEqual(openCast(states).map((o) => o.id), ['dot', 'skip', 'rosa'], 'Rosa joins when the first story ends');
  assert.ok(hasJoined(regularOf('rosa'), states) && !hasJoined(regularOf('ines'), states));
  states.dot = { step: 4, round: 0, at: 10, answers: ['b', 'b', 'b', 'b'], endings: ['b'] };
  assert.deepEqual(openCast(states).map((o) => o.id), ['skip', 'rosa', 'ines']);
  const { log, states: end } = play(260, { seed: 'all', answer: (id, step) => (id.length + step) % 2 });
  for (const r of CAST) assert.equal(end[r.id]?.step, RIDES, r.id + ' finished in 260 fares');
  assert.equal(endedCount(end), 6);
  assert.deepEqual(openCast(end), [], 'nothing open when every story has ended');
  const first = (id) => log.indexOf(id);
  assert.ok(first('rosa') > first('wen') && first('ines') > first('rosa') && first('marcus') > first('ines'), 'they join in order');
  // (never more than three stories open at a time when nobody rides again)
  assert.ok(openCast({ wen: { step: 2 }, dot: { step: 1 }, skip: { step: 3 } }).length === 3);
});

test('no regular on a fare the game drives, a test can ask for one, and the last one alone rests a while', () => {
  const open = openCast({});
  assert.equal(chooseRegular({ tripId: 'x', driven: false, gap: 9, met: true, open }).why, 'the game drives');
  assert.equal(chooseRegular({ tripId: null, open }).why, 'no trip');
  assert.equal(chooseRegular({ tripId: 'x', firstFare: true, open, forced: 'skip' }).id, 'skip', 'next(id) wins over the first fare');
  assert.equal(chooseRegular({ tripId: 'x', open, forced: 'marcus' }).id, null, 'not joined yet');
  assert.equal(chooseRegular({ tripId: 'x', driven: false, open, forced: 'wen' }).id, null, 'never in Ride along, even asked for');
  const alone = [{ id: 'wen', order: 0, at: 5, step: 2 }];
  for (let g = 0; g < TUNE.aloneGap; g++) assert.equal(chooseRegular({ tripId: 'x' + g, gap: g, met: true, last: 'wen', open: alone }).id, null);
  assert.equal(chooseRegular({ tripId: 'y', gap: TUNE.aloneGap, met: true, last: 'wen', open: alone }).id, 'wen');
  // (the luck of a fare is its trip id's: the same trip always rolls the same)
  assert.equal(roll('abc', 'regular'), roll('abc', 'regular'));
  assert.notEqual(roll('abc', 'regular'), roll('abd', 'regular'));
});

test('each story can be played to each ending; the ending is the answer given most, a tie goes to the fourth', () => {
  const cases = [['aaaa', 'a'], ['bbbb', 'b'], ['abab', 'b'], ['baba', 'a'], ['aabb', 'b'], ['aaab', 'a'], ['abbb', 'b'], ['bbba', 'b'], ['baaa', 'a']];
  for (const [pattern, want] of cases) assert.equal(endingOf([...pattern]), want, pattern);
  assert.equal(endingOf(['a', 'b', 'a']), null, 'not before the fourth ride');
  for (const r of CAST) {
    const reached = new Set();
    for (const pattern of ['aaaa', 'bbbb', 'abab', 'baba']) {
      let answers = [];
      for (let step = 1; step <= RIDES; step++) {
        const out = rideThrough(r.id, step, answers, KEYS.indexOf(pattern[step - 1]));
        assert.equal(out.choice, pattern[step - 1]);
        answers = out.answers;
        if (step < RIDES) {
          assert.equal(out.ending, null);
          assert.equal(out.outro, lineText(r.rides[step - 1].outro, answers, out.choice));
        } else {
          assert.equal(out.ending, endingOf([...pattern]));
          assert.equal(out.outro, r.rides[3].endings[out.ending].line);
          assert.equal(out.title, r.name + ' · ' + r.rides[3].endings[out.ending].title);
          reached.add(out.ending);
        }
      }
    }
    assert.deepEqual([...reached].sort(), ['a', 'b'], r.id + ' reaches both endings');
  }
});

test('a line that remembers shows the side of the answer given', () => {
  const one = rideThrough('wen', 1, [], 0);
  const x = createRide({ id: 'wen', step: 2, answers: one.answers });
  boardRide(x);
  stepRide(x, { p: 0, live: true }, TUNE.askAfter);
  assert.equal(x.text, regularOf('wen').rides[1].open.a, 'ride 2 opens on "you asked who needs it"');
  const y = createRide({ id: 'wen', step: 2, answers: ['b'] });
  boardRide(y);
  stepRide(y, { p: 0, live: true }, TUNE.askAfter);
  assert.equal(y.text, regularOf('wen').rides[1].open.b);
});

test('the beats come along the fare: the first line after the toast, the choice a third along, nothing while held', () => {
  const x = createRide({ id: 'dot', step: 1, tripId: 't1' });
  assert.equal(x.phase, 'wait');
  assert.equal(stepRide(x, { p: 0, live: true }, 500), false, 'nothing on the way to the rider');
  assert.ok(boardRide(x) && !boardRide(x));
  stepRide(x, { p: 0, live: false }, 5000);
  assert.equal(x.phase, 'board', 'a menu, a walk or another car holds the clock');
  stepRide(x, { p: 0, live: true }, TUNE.askAfter - 1);
  assert.equal(x.phase, 'board');
  stepRide(x, { p: 0, live: true }, 1);
  assert.equal(x.phase, 'open');
  assert.equal(x.text, regularOf('dot').rides[0].open);
  // (the line's pieces, then a pause; the ride only 10% along: the choice comes TUNE.askLate after the line)
  let t = 0;
  while (x.phase === 'open') { stepRide(x, { p: 0.1, live: true }, 1); t++; }
  assert.equal(x.phase, 'pause');
  assert.equal(t, x.parts.reduce((s, piece) => s + pieceTicks(piece), 0), 'each piece its own time');
  stepRide(x, { p: 0.1, live: true }, TUNE.askLate - 1);
  assert.equal(x.phase, 'pause');
  stepRide(x, { p: 0.1, live: true }, 1);
  assert.equal(x.phase, 'ask');
  // (a ride a third along: the choice comes TUNE.pause after the line)
  const y = createRide({ id: 'dot', step: 1 });
  boardRide(y);
  stepRide(y, { p: 0.5, live: true }, TUNE.askAfter);
  while (y.phase === 'open') stepRide(y, { p: 0.5, live: true }, 1);
  stepRide(y, { p: 0.5, live: true }, TUNE.pause);
  assert.equal(y.phase, 'ask');
});

test('at the drop an open question goes at once, nothing new is said, and a line that is up is said to its end', () => {
  const asks = createRide({ id: 'skip', step: 1 });
  assert.equal(arriveRide(asks), false, 'still on the way to the rider');
  boardRide(asks);
  for (let i = 0; i < 400 && asks.phase !== 'ask'; i++) stepRide(asks, { p: 0.5, live: true }, 10);
  const rev = asks.rev;
  assert.equal(arriveRide(asks), true);
  assert.equal(cardOf(asks), null, 'no question beside a rider who gets out');
  assert.ok(asks.rev > rev, 'the card is told');
  assert.equal(answerRide(asks, 0), false);
  assert.equal(arriveRide(asks), false, 'once');
  const out = finishRide(asks);
  assert.deepEqual([out.quiet, out.cents], [true, TUNE.quietTip[0]], 'the quiet answer, as before');

  for (const phase of ['board', 'open', 'pause', 'reply', 'rest', 'hook']) {
    const x = createRide({ id: 'skip', step: 1 });
    boardRide(x);
    for (let i = 0; i < 4000 && x.phase !== phase; i++) { if (x.phase === 'ask') answerRide(x, 0); stepRide(x, { p: 0.5, live: true }, 1); }
    assert.equal(x.phase, phase);
    const line = phase === 'open' || phase === 'reply' || phase === 'hook';
    arriveRide(x);
    assert.equal(cardOf(x)?.mode ?? null, line ? 'line' : null, phase);
    for (let i = 0; i < 4000; i++) { stepRide(x, { p: 1, live: true }, 1); assert.ok(x.phase === phase || x.phase === 'idle', phase + ' then ' + x.phase); }
    assert.equal(cardOf(x), null, phase + ': gone');
  }
});

test('no answer in 20 seconds picks the quiet one; an answer comes only while the choice is up', () => {
  const x = createRide({ id: 'skip', step: 1 });
  boardRide(x);
  assert.equal(answerRide(x, 0), false, 'no choice up yet');
  for (let i = 0; i < 400 && x.phase !== 'ask'; i++) stepRide(x, { p: 0.5, live: true }, 10);
  stepRide(x, { p: 0.5, live: false }, TUNE.wait * 3);
  assert.equal(x.phase, 'ask', 'held: the choice waits');
  stepRide(x, { p: 0.5, live: true }, TUNE.wait - 1);
  assert.equal(x.phase, 'ask');
  assert.ok(cardOf(x).share > 0 && cardOf(x).share < 0.01);
  stepRide(x, { p: 0.5, live: true }, 1);
  assert.equal(x.phase, 'reply');
  assert.deepEqual([x.answer, x.quiet], [1, true]);
  assert.equal(x.text, regularOf('skip').rides[0].answers[1].reply);
  assert.equal(answerRide(x, 0), false, 'one answer per ride');
  const out = finishRide(x);
  assert.deepEqual([out.choice, out.quiet, out.cents], ['b', true, TUNE.quietTip[0]], 'a quiet answer pays the least');
});

test('the hook comes if the ride is not nearly over; a drop-off before the choice takes the quiet answer', () => {
  const near = rideTo('rosa', 0.95), mid = rideTo('rosa', 0.5);
  assert.equal(near.heard, 1, 'nearly there: no hook');
  assert.equal(mid.heard, 2, 'half way: the hook');
  assert.equal(mid.text, regularOf('rosa').rides[0].hook);
  const early = createRide({ id: 'rosa', step: 1 });
  boardRide(early);
  stepRide(early, { p: 0.2, live: true }, TUNE.askAfter + 10);
  const out = finishRide(early);
  assert.deepEqual([out.choice, out.quiet, out.cents], ['b', true, 300]);
  assert.equal(early.phase, 'done');
  assert.equal(cardOf(early), null);
  function rideTo(id, p) {
    const x = createRide({ id, step: 1 });
    boardRide(x);
    for (let i = 0; i < 400 && x.phase !== 'ask'; i++) stepRide(x, { p, live: true }, 10);
    answerRide(x, 0);
    for (let i = 0; i < 400 && x.phase !== 'idle'; i++) stepRide(x, { p, live: true }, 10);
    return x;
  }
});

test('tips are $3 to $15, the last ride pays the most XP, inside the career\'s range', () => {
  const wen = regularOf('wen');
  assert.equal(tipOf(wen, 1, 0), 500);
  assert.equal(tipOf(wen, 1, 1), 700);
  assert.equal(tipOf(wen, 4, 0), 1500);
  assert.equal(tipOf(wen, 4, 0, true), 800);
  assert.equal(tipOf(wen, 9, 0), 0);
  assert.equal(tipOf(null, 1, 0), 0);
  for (let step = 1; step <= RIDES; step++) {
    assert.ok(xpOf(step) >= XP.regular.least && xpOf(step) <= XP.regular.most);
    if (step > 1) assert.ok(xpOf(step) > xpOf(step - 1));
  }
  assert.equal(titleOf(wen, 2), 'Wen · ride 2 of 4');
  assert.equal(titleOf(wen, 2, null, 1), 'Wen · ride 2 of 4 · again');
  assert.equal(titleOf(wen, 4, wen.rides[3].endings.a), 'Wen · One thing, done well');
});

test('a line is cut into pieces that fit the card, sentence by sentence, and nothing is lost', () => {
  assert.deepEqual(chunks('Short one.', 34), ['Short one.']);
  assert.deepEqual(chunks('', 34), []);
  assert.deepEqual(chunks('We pivoted again. It is an AI for dogs now. The dogs love it.', 34), ['We pivoted again.', 'It is an AI for dogs now.', 'The dogs love it.']);
  const long = chunks('Parsnip Bots says its delivery robots are fully autonomous and also very polite.', 34);
  assert.ok(long.length >= 3 && long.every((p) => p.length <= 34), JSON.stringify(long));
  assert.match(long[0], / …$/);
  for (const r of CAST) for (const rd of r.rides) {
    const lines = [rd.open, rd.hook, rd.outro, ...rd.answers.map((a) => a.reply), ...(rd.endings ? [rd.endings.a.line, rd.endings.b.line] : [])].flatMap(textsOf);
    for (const text of lines) for (const max of [TUNE.wide, TUNE.narrow]) {
      const pieces = chunks(text, max);
      assert.ok(pieces.length >= 1 && pieces.every((p) => p.length > 0 && p.length <= max), r.id + ' ' + max + ': ' + JSON.stringify(pieces));
      assert.equal(pieces.join(' ').replaceAll(' … ', ' '), text, 'nothing lost');
      if (max === TUNE.wide) assert.ok(pieces.length <= 2, r.id + ': two cards at most on a desktop: ' + text);
      else assert.ok(pieces.length <= 4, r.id + ': four at most on a phone: ' + text);
    }
  }
  for (const piece of ['', 'a', 'x'.repeat(34), 'x'.repeat(70), 'x'.repeat(200)]) assert.ok(pieceTicks(piece) >= 150 && pieceTicks(piece) <= 360);
});

test('how far along the fare is: the way driven or the way closed, whichever is more', () => {
  const fare = { pickup: { x: 0, z: 0, s: 100 }, drop: { x: 600, z: 0, s: 900 }, metres: 0 };
  assert.equal(progressOf(fare, { x: 0, z: 0 }), 0);
  assert.equal(progressOf(fare, { x: 600, z: 0 }), 1);
  assert.equal(progressOf({ ...fare, metres: 400 }, { x: 0, z: 300 }), 0.5, 'half the planned way driven');
  assert.ok(Math.abs(progressOf(fare, { x: 300, z: 0 }) - 0.5) < 1e-9, 'half the straight way closed');
  assert.equal(progressOf(fare, { x: -900, z: 0 }), 0, 'never below 0');
  assert.equal(progressOf({ ...fare, metres: 5000 }, { x: 0, z: 0 }), 1, 'never above 1');
  assert.equal(progressOf(null, { x: 0, z: 0 }), 0);
  assert.equal(progressOf(fare, null), 0);
  assert.equal(progressOf({ pickup: { x: 1, z: 1 }, drop: { x: 1, z: 1 } }, { x: 1, z: 1 }), 0);
});

test('the card: who waits, the line now, the choice with its time, then the name; it changes exactly with rev', () => {
  const x = createRide({ id: 'ines', step: 1 });
  assert.deepEqual([cardOf(x).mode, cardOf(x).text, cardOf(x).sub], ['wait', 'Ines is waiting', 'New regular · ' + regularOf('ines').who]);
  const again = createRide({ id: 'ines', step: 3 });
  assert.equal(cardOf(again).sub, 'Ride 3 of 4 · ' + regularOf('ines').who);
  boardRide(x);
  assert.equal(cardOf(x).mode, 'idle');
  const seen = new Set();
  let last = JSON.stringify({ ...cardOf(x), share: 0 }), rev = x.rev;
  for (let i = 0; i < 4000 && x.phase !== 'idle' || i < 10; i++) {
    stepRide(x, { p: 0.5, live: true, max: i < 900 ? TUNE.wide : TUNE.narrow }, 3);
    if (x.phase === 'ask' && i % 7 === 0 && x.waited > 120) answerRide(x, 0);
    const now = JSON.stringify({ ...cardOf(x), share: 0 });
    if (now !== last) assert.notEqual(x.rev, rev, 'frame ' + i + ': the words moved, rev did not');
    last = now; rev = x.rev;
    seen.add(cardOf(x).mode);
  }
  assert.deepEqual([...seen].sort(), ['ask', 'idle', 'line']);
  const asking = createRide({ id: 'ines', step: 1 });
  boardRide(asking);
  for (let i = 0; i < 400 && asking.phase !== 'ask'; i++) stepRide(asking, { p: 0.5, live: true }, 10);
  const c = cardOf(asking);
  assert.deepEqual([c.mode, c.text, c.answers], ['ask', regularOf('ines').rides[0].ask, regularOf('ines').rides[0].answers.map((a) => a.text)]);
  assert.equal(c.share, 1);
  assert.equal(createRide({ id: 'nobody', step: 1 }), null);
  assert.equal(createRide({ id: 'wen', step: 5 }), null);
});

test('a narrow card shows the question first, long enough to read; a wide one keeps the last piece up between beats', () => {
  const ask = regularOf('wen').rides[0].ask;
  const x = createRide({ id: 'wen', step: 1 });
  boardRide(x);
  stepRide(x, { p: 0.5, live: true, max: TUNE.narrow }, TUNE.askAfter);
  while (x.phase === 'open') stepRide(x, { p: 0.5, live: true, max: TUNE.narrow }, 1);
  assert.equal(x.phase, 'pause');
  assert.deepEqual([cardOf(x).mode, cardOf(x).text, cardOf(x).question], ['line', ask, true]);
  stepRide(x, { p: 0.5, live: true, max: TUNE.narrow }, TUNE.pause);
  assert.equal(x.phase, 'pause', 'not yet: the question is read first');
  stepRide(x, { p: 0.5, live: true, max: TUNE.narrow }, pieceTicks(ask) - TUNE.pause);
  assert.equal(x.phase, 'ask');
  const y = createRide({ id: 'wen', step: 1 });
  boardRide(y);
  stepRide(y, { p: 0.5, live: true }, TUNE.askAfter);
  while (y.phase === 'open') stepRide(y, { p: 0.5, live: true }, 1);
  assert.deepEqual([cardOf(y).mode, cardOf(y).text, cardOf(y).question], ['line', y.parts.at(-1), false]);
  answerRide(y, 0) || stepRide(y, { p: 0.5, live: true }, TUNE.pause);
  answerRide(y, 0);
  while (y.phase === 'reply') stepRide(y, { p: 0.5, live: true }, 1);
  assert.deepEqual([y.phase, cardOf(y).mode, cardOf(y).text], ['rest', 'line', y.parts.at(-1)]);
});
