// A score played on a pretend AudioContext: a few short-lived nodes, all stopped by the cue's end, all let go after.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createVoices } from './voices.js';
import { CUE_IDS, FLOOR, SCORES, TAIL, scoreOf, voicesOf } from './score.mjs';
import { fakeAudio } from './test-audio.mjs';

/** The nodes a score needs: its gain, and for each part an envelope, its filter and its sources. */
const nodesOf = (s) => 1 + s.parts.reduce((n, p) => n + 1 + (p.filter ? 1 : 0) + (p.wave === 'noise' ? 1 : voicesOf(p)), 0);

test('a cue builds a few nodes: the frequent ones a dozen at most, the rare big moments some thirty', () => {
  const most = { tick: 8, ping: 6, lift: 12, loss: 7, bank: 26, gig: 12, district: 22, find: 26, set: 36, rank: 32 };
  for (const id of CUE_IDS) for (const s of SCORES[id]) if (s) assert.ok(nodesOf(s) <= most[id], id + ' ' + s.p + ': ' + nodesOf(s) + ' nodes');
});

test('a cue is a gain on the bus and, for each part, an envelope, its filter and its oscillators', () => {
  const ctx = fakeAudio(), bus = ctx.createGain();
  const v = createVoices(ctx, bus);
  ctx.currentTime = 1;
  const rank = scoreOf('rank');
  const played = v.play(rank, 1.2);
  assert.equal(played.nodes, nodesOf(rank));
  const cue = ctx.of('gain')[1];
  assert.equal(cue.gain.value, rank.level);
  assert.deepEqual(cue.to, [bus], 'the cue goes into the bus');
  for (const o of ctx.of('osc')) {
    assert.ok(o.startAt >= 1.2 && o.stopAt <= 1.2 + rank.seconds + 1e-9, 'inside the cue');
    assert.ok(o.to.length === 1, 'into its filter or envelope');
  }
  assert.ok(ctx.of('osc').some((o) => o.type === 'sawtooth' && o.detune.value !== 0), 'the brass is a detuned pair');
  assert.equal(Math.abs(played.end - (1.2 + rank.seconds)) < 1e-9, true);
});

test('each envelope follows the score: up, held, down to near silence, then silence', () => {
  const ctx = fakeAudio(), v = createVoices(ctx, ctx.destination);
  const gig = SCORES.gig[0];
  v.play(gig, 0);
  const envs = ctx.of('gain').slice(1);
  assert.equal(envs.length, gig.parts.length);
  gig.parts.forEach((p, i) => {
    const calls = envs[i].gain.calls, top = p.at + p.attack, held = top + p.hold, low = held + p.release;
    assert.deepEqual(calls[0], ['set', 0, p.at]);
    assert.deepEqual(calls[1], ['lin', p.gain, top]);
    const tail = calls.slice(-2);
    assert.equal(tail[0][0], 'exp');
    assert.ok(Math.abs(tail[0][1] - p.gain * FLOOR) < 1e-12 && Math.abs(tail[0][2] - low) < 1e-9);
    assert.deepEqual(tail[1].slice(0, 2), ['lin', 0]);
    assert.ok(Math.abs(tail[1][2] - (low + TAIL)) < 1e-9);
  });
});

test('every cue plays without an error, and every node is let go when its sources end', () => {
  const ctx = fakeAudio(), v = createVoices(ctx, ctx.destination);
  let t = 0;
  for (const id of Object.keys(SCORES)) for (const s of SCORES[id]) if (s) { v.play(s, t); t += 0.05; }
  assert.equal(v.info().live, v.info().made);
  ctx.run(t + 1.3);
  assert.equal(v.info().live, 0);
  assert.ok(ctx.made.filter((n) => n.kind !== 'destination').every((n) => n.disconnected), 'all disconnected');
  assert.equal(ctx.made.filter((n) => n.kind === 'buffer').every((n) => n.buffer === ctx.made.find((m) => m.kind === 'buffer').buffer), true, 'one noise buffer for all');
});

test('a cue set in the past starts now; a cut fades it in 30 ms', () => {
  const ctx = fakeAudio(), v = createVoices(ctx, ctx.destination);
  ctx.currentTime = 5;
  const ping = v.play(scoreOf('ping', 2), 4);
  assert.ok(ctx.of('osc').every((o) => o.startAt >= 5));
  ping.cut(5.1);
  const calls = ctx.of('gain')[0].gain.calls;
  assert.deepEqual(calls.map((c) => c[0]), ['cancel', 'set', 'lin']);
  assert.ok(Math.abs(calls[2][2] - 5.13) < 1e-9 && calls[2][1] === 0);
});
