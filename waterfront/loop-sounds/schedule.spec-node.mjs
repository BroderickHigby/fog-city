// The order of the loops' sounds, driven with a fake audio clock and sim ticks.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CUES, RULES, createSchedule, pingTicks } from './schedule.mjs';
import { scoreOf } from './score.mjs';

/** A schedule and a clock: step(ticks, facts) moves both (60 ticks a second) and returns what the frame played. */
function rig() {
  const s = createSchedule();
  let now = 10;
  const facts = { hold: false, line: false, silent: false, band: 0, metres: Infinity };
  function step(ticks = 1, f = {}) {
    now += ticks / 60;
    const out = s.frame(now, ticks, { ...facts, ...f });
    const plays = out.play.slice(0, out.n).map((e) => ({ id: e.id, p: e.p, in: +(e.at - now).toFixed(3) }));
    return { plays, feel: out.feel.slice(0, out.felt), ping: out.ping, cut: out.cut, out };
  }
  return { s, step, now: () => now };
}

test('a cue plays on the next frame, at once', () => {
  const { s, step } = rig();
  assert.ok(s.push('gig', 1));
  const r = step();
  assert.deepEqual(r.plays, [{ id: 'gig', p: 1, in: 0 }]);
  assert.equal(s.waiting(), 0);
  assert.deepEqual(step().plays, [], 'once');
  assert.equal(s.push('nonsense'), false);
});

test('two cues at once start 120 ms apart; the most important first', () => {
  const { s, step } = rig();
  s.push('tick', 2); s.push('district', 0);
  const r = step();
  assert.deepEqual(r.plays.map((p) => p.id), ['district', 'tick']);
  assert.equal(r.plays[0].in, 0);
  assert.equal(r.plays[1].in, RULES.spacing, 'set ahead on the audio clock: the spacing holds at any frame rate');
});

test('one big moment at a time: a rank-up that comes with a bank waits for the bank\'s notes', () => {
  const { s, step } = rig();
  s.push('rank'); s.push('bank', 3);
  let r = step();
  assert.deepEqual(r.plays.map((p) => p.id), ['bank'], 'the bank first, the rank waits');
  let waited = 0, rank = null;
  for (let i = 0; i < 120 && !rank; i++) { r = step(); waited++; rank = r.plays.find((p) => p.id === 'rank'); }
  assert.ok(rank, 'the rank plays');
  const after = (waited / 60) + rank.in;
  const bank = scoreOf('bank', 3).seconds;
  assert.ok(Math.abs(after - bank * RULES.overlap) < 0.02, 'when most of the bank has sounded: ' + after.toFixed(3));
  // (small cues do not wait for the stage: only for the spacing after the last start)
  s.push('rank'); s.push('district', 1);
  assert.deepEqual(step().plays, [], 'two big ones wait for the stage');
  s.push('tick', 1);
  let tick = null;
  for (let i = 0; i < 10 && !tick; i++) tick = step().plays.find((p) => p.id === 'tick');
  assert.ok(tick, 'the tick does not wait for them');
});

test('at most three cues sound at once', () => {
  const { s, step } = rig();
  s.push('gig'); step();
  s.push('lift', 2); step(8);
  s.push('loss', 2); step(8);
  s.push('tick', 1);
  for (let i = 0; i < 12; i++) assert.deepEqual(step(1).plays, [], 'three are sounding: the fourth waits');
  assert.equal(s.info().dropped.tick, 1, 'and a tick that cannot sound soon goes');
  for (let i = 0; i < 8; i++) step(1);
  s.push('tick', 1);
  assert.deepEqual(step(1).plays.map((p) => p.id), ['tick'], 'the lift has ended: room again');
});

test('in a hold nothing sounds: milestones wait for its end, moments and ticks go', () => {
  const { s, step } = rig();
  s.push('rank'); s.push('gig'); s.push('bank', 2); s.push('tick', 3);
  let r = step(1, { hold: true });
  assert.deepEqual([r.plays, r.feel], [[], []], 'nothing, not even a pulse');
  for (let i = 0; i < 100; i++) r = step(100, { hold: true }); // (a long race: 10,000 ticks)
  assert.equal(r.plays.length, 0);
  r = step(1);
  assert.deepEqual(r.plays.map((p) => p.id), ['gig'], 'the hold ends: the milestones come, the bank and the tick went');
  assert.deepEqual(r.feel, ['rank'], 'and the pad feels the rank now');
  const info = s.info();
  assert.equal(info.dropped.bank, 1);
  assert.equal(info.dropped.tick, 1);
  for (let i = 0; i < 80 && s.waiting(); i++) step();
  assert.equal(s.info().played.rank, 1, 'then the rank, after the gig');
  // (a bank whose hold is short still plays: a menu opened for a moment)
  const t = rig();
  t.s.push('bank', 1);
  t.step(1, { hold: true });
  t.step(20, { hold: true });
  assert.deepEqual(t.step(1).plays.map((p) => p.id), ['bank']);
});

test('while a voice line plays a cue waits for it to end, and goes if the line outlasts its patience', () => {
  const { s, step } = rig();
  s.push('find');
  let r = step(1, { line: true });
  assert.deepEqual(r.plays, []);
  assert.deepEqual(r.feel, ['find'], 'the pad feels the find at once');
  for (let i = 0; i < 9; i++) r = step(10, { line: true });
  assert.deepEqual(r.plays, []);
  r = step(1);
  assert.deepEqual(r.plays.map((p) => p.id), ['find'], 'the line ended within two seconds: the find sounds');
  assert.deepEqual(r.feel, [], 'felt only once');
  s.push('bank', 1); s.push('rank');
  for (let i = 0; i < 14; i++) r = step(10, { line: true }); // (130 ticks after the first frame: past the bank's 120)
  assert.equal(s.info().dropped.bank, 1, 'the bank went');
  r = step(1);
  assert.deepEqual(r.plays.map((p) => p.id), ['rank'], 'the rank waits longer (900 ticks)');
  s.push('tick', 1);
  step(1, { line: true });
  step(11, { line: true });
  step(1);
  assert.equal(s.info().played.tick, 0, 'a tick never waits long');
});

test('muted, or the sound not started: cues are spent without a sound, and the pad still feels them', () => {
  const { s, step } = rig();
  s.push('rank'); s.push('bank', 2); s.push('tick', 1);
  const r = step(1, { silent: true });
  assert.deepEqual(r.plays, []);
  assert.deepEqual(r.feel.sort(), ['bank', 'rank']);
  assert.equal(s.waiting(), 0);
  assert.deepEqual(step().plays, [], 'unmuted later: no stale fanfare');
  assert.deepEqual(s.info().spent, { ...s.info().spent, rank: 1, bank: 1, tick: 1 });
});

test('the same cue waiting twice is one cue with the larger number; a full queue drops the least important', () => {
  const { s, step } = rig();
  s.push('rank'); s.push('rank');
  s.push('district', 0); s.push('district', 1);
  step(1, { hold: true });
  assert.equal(s.waiting(), 2);
  let r = step(1);
  assert.deepEqual(r.plays.map((p) => [p.id, p.p]), [['district', 1]]);
  for (let i = 0; i < 80 && s.waiting(); i++) r = step();
  assert.equal(s.info().played.rank, 1, 'one fanfare for two ranks');
  const t = rig();
  for (const id of ['bank', 'find', 'gig', 'district', 'rank', 'lift', 'tick', 'loss']) t.s.push(id, 1);
  assert.equal(t.s.waiting(), RULES.slots);
  assert.equal(t.s.push('set', 0), true, 'a set pushes out the least important');
  assert.equal(t.s.info().dropped.loss, 1);
  assert.equal(t.s.push('loss', 1), false, 'and a loss finds no room');
});

test('the radar pings at once when it wakes, then more often as the car nears', () => {
  assert.equal(pingTicks(RULES.pingFarM), RULES.pingFar);
  assert.equal(pingTicks(400), RULES.pingFar);
  assert.equal(pingTicks(5), RULES.pingNear);
  assert.equal(pingTicks(Infinity), RULES.pingFar);
  let last = Infinity;
  for (let m = 300; m >= 0; m -= 10) { const t = pingTicks(m); assert.ok(t <= last); last = t; }
  assert.ok(pingTicks(110) > 120 && pingTicks(30) < 60, 'Warm: more than 2 s apart; Hot: under a second');
  const { s, step } = rig();
  let r = step(1, { band: 1, metres: 160 });
  assert.equal(r.ping, 1, 'the radar wakes: a ping');
  let gap = 0;
  do { r = step(1, { band: 1, metres: 160 }); gap++; } while (!r.ping && gap < 500);
  assert.equal(gap, pingTicks(160));
  gap = 0;
  do { r = step(1, { band: 4, metres: 30 }); gap++; } while (!r.ping && gap < 500);
  assert.equal(gap, pingTicks(30), 'nearer: sooner, from the last ping');
  assert.equal(r.ping, 4);
  assert.equal(step(1, { band: 0 }).ping, 0);
  assert.equal(step(1, { band: 3, metres: 80, hold: true }).ping, 0, 'no ping in a hold');
  assert.equal(step(1, { band: 3, metres: 80 }).ping, 3, 'the radar shows again: at once');
  assert.equal(s.info().played.ping, 4);
});

test('pingSoon tells when a ping is near (so a voice line is looked for only then)', () => {
  const { s, step } = rig();
  assert.equal(s.pingSoon(6, 0, 100), false, 'no band, no ping');
  assert.equal(s.pingSoon(6, 2, 150), true, 'the radar wakes: at once');
  step(1, { band: 2, metres: 150 });
  const gap = pingTicks(150);
  let soon = 0;
  for (let t = 1; t < gap; t++) { if (s.pingSoon(6, 2, 150)) soon++; step(1, { band: 2, metres: 150 }); }
  assert.equal(soon, 5, 'only in the last ticks before the ping (six with the ping\'s own frame): ' + soon);
  assert.equal(step(1, { band: 2, metres: 150 }).ping, 2);
});

test('the ping never sounds over a cue, and a cue that starts over a ping cuts it', () => {
  const { s, step } = rig();
  s.push('gig');
  let r = step(1, { band: 2, metres: 150 });
  assert.equal(r.plays[0].id, 'gig');
  assert.equal(r.ping, 0, 'the gig sounds: no ping');
  let n = 0;
  do { r = step(1, { band: 2, metres: 150 }); n++; } while (!r.ping && n < 200);
  assert.ok(n / 60 >= scoreOf('gig', 0).seconds - 0.02, 'the ping waits for the gig to end');
  s.push('tick', 2);
  r = step(1, { band: 2, metres: 150 });
  assert.equal(r.plays[0].id, 'tick');
  assert.equal(r.cut, true, 'the tick cuts the ping');
  assert.equal(s.info().pingCuts, 1);
  s.push('rank');
  assert.equal(step(1, { band: 2, metres: 150, line: true }).ping, 0, 'no ping while a line plays or a cue waits');
});

test('a frame writes into the same answer every time (nothing allocated)', () => {
  const s = createSchedule();
  const facts = { hold: false, line: false, silent: false, band: 0, metres: 0 };
  const a = s.frame(1, 1, facts), b = s.frame(1.1, 1, facts);
  assert.equal(a, b);
  s.push('tick', 1);
  const c = s.frame(1.2, 1, facts);
  assert.equal(c, a);
  assert.equal(c.play[0], a.play[0]);
  assert.ok(Object.values(CUES).every((x) => x.order > 0 && x.wait > 0));
});
