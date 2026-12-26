import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { SONGS, firstSong, framesOf, joinSongs } from './songs.mjs';

const files = SONGS.map(([name]) => new Uint8Array(fs.readFileSync(new URL(`../assets/radio/${name}.mp3`, import.meta.url)))), songs = files.map(framesOf), { bytes, starts } = joinSongs(files), word = (at) => new DataView(bytes.buffer).getUint32(at);

test('the radio holds every frame of the four songs, unchanged and in their order', () => {
  const all = framesOf(bytes), was = songs.flatMap((song, i) => song.frames.map((frame) => [files[i], ...frame]));
  assert.equal(all.frames.length, was.length); assert.equal(all.hz, 44100);
  all.frames.forEach(([at, length], i) => { const [file, from, own] = was[i]; assert.equal(length, own); assert.equal(Buffer.compare(bytes.subarray(at, at + length), file.subarray(from, from + own)), 0, `frame ${i}`); });
  assert.ok(bytes.length < files.reduce((sum, file) => sum + file.length, 0));
});
test('its first frame tells how long it is, and where each hundredth of it lies', () => {
  assert.equal(String.fromCharCode(...bytes.subarray(36, 40)), 'Xing');
  const frames = songs.reduce((sum, song) => sum + song.frames.length, 0), table = [...bytes.subarray(52, 152)];
  assert.equal(word(44), frames); assert.equal(word(48), bytes.length); assert.ok(frames * 1152 / 44100 > 930);
  assert.equal(table[0], 0); assert.ok(table.every((v, i) => !i || v >= table[i - 1]) && table[99] > 250);
});
test('each song begins where the one before it ends', () => {
  let at = 0;
  songs.forEach((song, i) => { assert.ok(Math.abs(starts[i] - at) < 1e-6); at += song.frames.length * 1152 / 44100; });
  assert.ok(starts.every((from, i) => !i || from - starts[i - 1] > 180));
});
test('a file without sound that it knows is an error, not noise', () => { assert.throws(() => joinSongs([files[0], new Uint8Array(4000)]), /at byte 0/); });
test('the radio begins with a song by chance, never with that of the last time', () => {
  const all = [0, .3, .6, .99], picks = (last) => new Set(all.map((chance) => firstSong(4, last, () => chance)));
  assert.deepEqual([...picks(null)], [0, 1, 2, 3]);
  for (const last of [0, 1, 2, 3]) assert.deepEqual([...picks(last)], [0, 1, 2, 3].filter((i) => i !== last));
  assert.equal(firstSong(1, 0), 0); // (there is only one)
});
