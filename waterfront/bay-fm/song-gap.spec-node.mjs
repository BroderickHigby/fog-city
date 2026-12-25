import test from 'node:test';
import assert from 'node:assert/strict';
import { createSongGap, SONG_GAP_SECONDS } from './song-gap.mjs';

const at = () => { let t = 0; const gap = createSongGap(() => t); return { gap, go: (s) => { t += s; } }; };
const on = { on: true, playing: true, blocked: false }, between = { ...on, playing: false };

test('the engine stays low while the next song loads, at the start and between songs', () => {
  const { gap, go } = at();
  assert.equal(gap.heard(between), true, 'the first song is on its way');
  go(5); assert.equal(gap.heard(between), true);
  assert.equal(gap.heard(on), true);
  go(200); assert.equal(gap.heard(between), true, 'the gap counts from the end of the song');
  go(SONG_GAP_SECONDS - 1); assert.equal(gap.heard(between), true);
});

test('music that does not come, is blocked or is off gives the car its full level', () => {
  const { gap, go } = at();
  gap.heard(between); go(SONG_GAP_SECONDS + 1);
  assert.equal(gap.heard(between), false);
  assert.equal(gap.heard({ ...between, blocked: true }), false);
  assert.equal(gap.heard({ ...on, on: false }), false);
  assert.equal(gap.heard(between), true, 'switched on again: a song is on its way');
});

test('the next song gets the whole time to load, also after one that never came', () => {
  const { gap, go } = at();
  gap.heard(between); go(SONG_GAP_SECONDS + 1);
  assert.equal(gap.heard(between), false);
  gap.restart();
  assert.equal(gap.heard(between), true);
});
