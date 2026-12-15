// The loops' cues as notes: short, in key, each its own shape, and quieter than the race's own bells.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CUE_IDS, PINGS, SCORES, STEPS, envelopeAt, hz, partEnd, pitchesOf, scoreOf, voicesOf } from './score.mjs';
import { startChime } from '../race/start-chime.mjs';
import { HORN_SOUNDS } from '../progress/horns.mjs';
import cues from '../race/start-cues.json' with { type: 'json' };

const all = () => CUE_IDS.flatMap((id) => SCORES[id].filter(Boolean));
const fundamentals = (s) => s.parts.filter((p) => p.wave !== 'noise');
/**
 * An upper bound of a cue's peak: its level times the sum of every voice's envelope, at the busiest millisecond
 * (no sum of waves can be louder than the sum of their amplitudes; a unison voice is two oscillators).
 */
function peakBound(s) {
  let worst = 0;
  for (let t = 0; t < s.seconds; t += 0.0005) {
    let sum = 0;
    for (const p of s.parts) sum += envelopeAt(p, t) * voicesOf(p);
    worst = Math.max(worst, sum);
  }
  return worst * s.level;
}

test('a voice\'s envelope rises, holds and falls to silence by its end', () => {
  const p = SCORES.district[0].parts[0];
  assert.equal(envelopeAt(p, -0.01), 0);
  assert.ok(Math.abs(envelopeAt(p, p.attack / 2) - p.gain / 2) < 1e-9);
  assert.equal(envelopeAt(p, p.attack + p.hold / 2), p.gain);
  assert.ok(envelopeAt(p, p.attack + p.hold + p.release / 2) < p.gain * 0.03, 'an exponential fall');
  assert.equal(envelopeAt(p, partEnd(p) + 0.001), 0);
});

test('note names give their pitch', () => {
  assert.equal(hz('A4'), 440);
  assert.equal(hz('A5'), 880);
  assert.equal(hz('D5'), 587.33);
  assert.equal(hz('F#5'), 739.99);
  assert.equal(hz('Bb4'), 466.16);
  assert.throws(() => hz('H2'));
});

test('every cue is short and every voice in it is well formed', () => {
  assert.deepEqual(CUE_IDS, ['tick', 'lift', 'loss', 'bank', 'gig', 'rank', 'district', 'find', 'set', 'ping']);
  for (const s of all()) {
    assert.ok(s.seconds > 0.05 && s.seconds <= 1.2, s.id + ' ' + s.seconds + ' s');
    assert.ok(s.level > 0 && s.level <= 0.2, s.id + ' level');
    assert.ok(s.parts.length >= 1 && s.parts.length <= 24, s.id + ' has ' + s.parts.length + ' voices');
    for (const p of s.parts) {
      assert.ok(['sine', 'triangle', 'sawtooth', 'noise'].includes(p.wave), s.id + ' wave ' + p.wave);
      assert.ok(p.at >= 0 && p.attack > 0 && p.hold >= 0 && p.release > 0 && p.gain > 0 && p.gain <= 1, s.id + ' envelope');
      for (const f of pitchesOf(p)) assert.ok(f >= 40 && f < 16_000, s.id + ' pitch ' + f);
      if (p.glide) assert.ok(p.glide[0] >= 40 && p.glide[1] > 0 && p.glide[1] < s.seconds, s.id + ' glide');
      if (p.filter) assert.ok(['lowpass', 'bandpass', 'highpass'].includes(p.filter.type) && p.filter.hz > 100, s.id + ' filter');
    }
  }
});

test('the chain ticks a step higher for each multiplier, and a rising multiplier lifts', () => {
  for (let m = 1; m <= 5; m++) assert.equal(SCORES.tick[m].parts[0].hz, STEPS[m]);
  for (let m = 2; m <= 5; m++) {
    assert.ok(STEPS[m] > STEPS[m - 1], 'the steps climb');
    const lift = SCORES.lift[m], glide = lift.parts[0];
    assert.equal(glide.hz, STEPS[m - 1], 'the lift starts from the last step');
    assert.ok(glide.glide[0] > STEPS[m], 'and rises over the new one');
    assert.ok(Math.max(...fundamentals(lift).map((p) => p.hz)) >= STEPS[m] * 2);
    assert.ok(lift.seconds < 0.5, 'a lift is quick');
  }
  assert.ok(SCORES.tick[3].seconds < 0.15, 'a tick is a tick');
  assert.equal(scoreOf('tick', 9), SCORES.tick[5], 'past x5 is x5');
  assert.equal(scoreOf('lift', 1), SCORES.lift[2], 'a lift is to x2 at least');
});

test('a bank rises, two notes to x2 and three from x3, with a sparkle that grows with the chain', () => {
  const tones = (s) => fundamentals(s).filter((p) => p.hz < 1200 && p.hz > 400 && p.wave === 'sine' && p.hold > 0);
  for (let m = 1; m <= 5; m++) {
    const b = SCORES.bank[m], notes = tones(b);
    const sparkle = (s) => fundamentals(s).filter((p) => p.hz > 1700 && p.at > notes.at(-1).at && p.gain >= 0.3);
    assert.equal(notes.length, m >= 3 ? 3 : 2, 'x' + m);
    for (let k = 1; k < notes.length; k++) { assert.ok(notes[k].hz > notes[k - 1].hz && notes[k].at > notes[k - 1].at, 'rising'); }
    assert.equal(notes.at(-1).hz, hz('A5'), 'lands on A');
    assert.equal(sparkle(b).length, m >= 5 ? 4 : m >= 3 ? 3 : 2);
    assert.ok(Math.min(...sparkle(b).map((p) => p.at)) > notes.at(-1).at, 'the sparkle comes after the notes');
  }
});

test('a lost chain is a short soft fall, never a buzzer', () => {
  for (let m = 1; m <= 5; m++) {
    const l = SCORES.loss[m], [a, b] = l.parts;
    assert.ok(b.hz < a.hz && b.glide[0] < b.hz, 'it falls');
    assert.equal(a.hz, STEPS[m], 'from where the chain stood');
    assert.ok(l.parts.every((p) => p.wave === 'triangle' && p.filter?.type === 'lowpass' && p.filter.hz <= 1500), 'soft: filtered triangles only');
    assert.ok(l.level < SCORES.bank[m].level && l.seconds < 0.5);
  }
});

test('the rank-up is a brass chord fanfare: not the race countdown bells and not the shop\'s Fanfare horn', () => {
  const r = SCORES.rank[0];
  const first = r.parts.filter((p) => p.at === 0), opening = first.flatMap(pitchesOf);
  assert.ok(new Set(opening).size >= 3, 'it opens on a chord');
  assert.ok(first.every((p) => p.wave === 'sawtooth' && p.filter?.to > p.filter.hz), 'brass: a sawtooth whose filter opens');
  // (the race: one sine bell at a time, at its countdown pitches)
  const racePitches = [...cues.countdown.map((c) => c.pitchHz), cues.go.pitchHz];
  assert.ok(!opening.some((f) => racePitches.includes(f)), 'its opening chord has none of the countdown pitches');
  // (the shop's Fanfare: a square arpeggio, one note at a time)
  assert.ok(HORN_SOUNDS.fanfare.notes.every((n) => n.wave === 'square'));
  assert.ok(all().every((s) => s.parts.every((p) => p.wave !== 'square')), 'no cue uses a square wave');
  const held = r.parts.filter((p) => p.hold >= 0.3).flatMap(pitchesOf);
  assert.ok(held.length >= 3, 'the final chord is held');
  assert.ok(r.seconds >= 0.8 && r.seconds <= 1.1);
});

test('a gig is two marimba notes up to D; a district a soft chord; a relic a thunk and a sparkle', () => {
  for (const big of [0, 1]) {
    const g = SCORES.gig[big], notes = g.parts.filter((p) => p.wave === 'sine' && p.hold > 0);
    assert.equal(notes.length, 2, 'two notes');
    assert.ok(notes[1].hz > notes[0].hz && notes[1].hz === hz('D5') && notes[1].release > notes[0].release, 'up to a held D');
  }
  assert.ok(SCORES.gig[1].parts.length > SCORES.gig[0].parts.length, 'a large gig is fuller');
  const d = SCORES.district[0];
  assert.ok(new Set(d.parts.map((p) => p.hz)).size >= 4 && d.parts.every((p) => p.at < 0.1), 'a chord, strummed');
  assert.ok(SCORES.district[1].parts.length > d.parts.length, 'every block of a district: fuller');
  const f = SCORES.find[0], s = SCORES.set[0], a = SCORES.set[1];
  for (const c of [f, s, a]) {
    const low = c.parts[0];
    assert.ok(low.hz <= 200 && low.glide[0] < 70 && low.at === 0, c.id + ' starts with a falling thunk');
    assert.ok(c.parts.flatMap(pitchesOf).filter((x) => x > 1500).length >= 5, c.id + ' sparkles');
  }
  const voices = (c) => c.parts.reduce((n, p) => n + voicesOf(p), 0);
  assert.ok(s.seconds > f.seconds + 0.3 && voices(s) > voices(f), 'a set is a bigger find');
  assert.ok(a.seconds > s.seconds && voices(a) > voices(s), 'all fifty: bigger still');
});

test('the radar pings a pure sine, a semitone higher for each warmer band, softest of all', () => {
  for (let b = 1; b <= 5; b++) {
    const p = SCORES.ping[b];
    assert.ok(p.parts.every((x) => x.wave === 'sine'));
    assert.equal(p.parts[0].hz, PINGS[b]);
    if (b > 1) assert.ok(Math.abs(PINGS[b] / PINGS[b - 1] - 2 ** (1 / 12)) < 0.001);
    assert.ok(p.seconds < 0.4);
    for (const s of all()) if (s.id !== 'ping') assert.ok(p.level < s.level, 'quieter than ' + s.id);
  }
});

test('every cue stays under the race countdown bells: its loudest moment cannot reach their peak', () => {
  let chime = 0;
  for (const c of [3, 2, 1, 'go']) for (const v of startChime(c, 48000)) chime = Math.max(chime, Math.abs(v));
  assert.ok(chime > 0.2, 'the race bells: ' + chime.toFixed(3));
  for (const s of all()) assert.ok(peakBound(s) < chime, s.id + ' ' + s.p + ': ' + peakBound(s).toFixed(3) + ' vs ' + chime.toFixed(3));
});
