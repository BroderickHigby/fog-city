import test from 'node:test';
import assert from 'node:assert/strict';
import { startChime } from './start-chime.mjs';
import { GO_TICK, TIMING, HZ } from './state.mjs';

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
