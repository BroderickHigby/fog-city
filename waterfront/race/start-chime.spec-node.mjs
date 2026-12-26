import test from 'node:test';
import assert from 'node:assert/strict';
import { startChime } from './start-chime.mjs';
import cues from './start-cues.json' with { type: 'json' };
import { createRaceState, startNow, stepRace, GO_TICK, TIMING, HZ } from './state.mjs';

test('three rising chimes clear the start line before the longer Go flourish', () => {
  for (const rate of [44100, 48000]) {
    const notes = [3, 2, 1, 'go'].map(cue => startChime(cue, rate));
    const gap = (GO_TICK - TIMING.countIn - 2 * TIMING.honkGap) / HZ;
    let last = 0;
    for (const note of notes) {
      assert.equal(note[0], 0);
      assert.equal(note.at(-1), 0);
      assert.ok(note.every(v => Math.abs(v) < .45));
      assert.ok(note.some(v => v > .1));
      // Count rising zero crossings before the two extra Go notes enter.
      const pitch = note.subarray(0, Math.floor(rate * .06)).reduce(
        (n, v, i) => n + (v > 0 && note[i - 1] <= 0 ? 1 : 0), 0);
      assert.ok(pitch > last);
      last = pitch;
    }
    assert.ok(notes[2].length < gap * rate);
    assert.ok(notes[3].length > notes[2].length * 2);
  }
});

test('the staged grid follows the shared cue sheet from the first input to Go', () => {
  const seen = [];
  let result = startNow(createRaceState(), null, true, true);
  for (let t = 0; t <= 3 * HZ; t++) {
    for (const e of result.events) {
      const entry = e.type === 'go' ? cues.go : e.type === 'honk' ? cues.countdown[e.n - 1] : null;
      if (entry) seen.push([t, entry.cue, entry.label, entry.pitchHz]);
    }
    result = stepRace(result.state, {});
  }
  assert.deepEqual(seen, [
    [0, 3, '3', 392],
    [60, 2, '2', 466.16],
    [120, 1, '1', 587.33],
    [156, 'go', 'Go', 784],
  ]);
});

test('a race move has its own short, quiet sound', () => {
  const s = startChime('move', 48000);
  assert.ok(s.length <= 48000 * .3 + 1 && s.some((v) => Math.abs(v) > .03) && s.every((v) => Math.abs(v) < .2));
  assert.equal(s[0], 0); assert.equal(s.at(-1), 0);
});
