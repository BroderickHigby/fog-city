// The short lines that the game finds by their words: what is said in the missions (missions/lines.mjs) and what a rider shouts at a bump
// (bumps/lines.mjs). Each has its recording, and no recording is left of words that nobody says any more. How loud they are and what
// is heard in them: scripts/audio/story-voices.py --check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { missionLines, SPEAKERS } from '../missions/lines.mjs';
import { riderLines } from '../bumps/lines.mjs';
import { BAYFM_VOICES, lineId } from './lines.mjs';
import { RIDERS } from './riders.mjs';

const DIR = join(import.meta.dirname, '..', 'assets', 'voices');
const LINES = [...missionLines(), ...riderLines()].flatMap((l) => (l.voice ? [l.voice] : Object.values(BAYFM_VOICES)).map((voice) => ({ ...l, voice, file: join(DIR, voice, lineId(l.text) + '.mp3') })));

/** The length of an MP3 (s), by its frames: MPEG 1 layer 3, one channel, 44,100 Hz. */
function seconds(file) {
  const b = readFileSync(file), KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  let at = b.toString('latin1', 0, 3) === 'ID3' ? 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]) : 0, frames = 0;
  while (at + 4 <= b.length) {
    assert.deepEqual([b[at], b[at + 1] & 0xfe, b[at + 2] & 0x0c, b[at + 3] >> 6], [0xff, 0xfa, 0, 3], file + ' is a mono MP3 at 44,100 Hz');
    at += Math.floor((144000 * KBPS[b[at + 2] >> 4]) / 44100) + ((b[at + 2] >> 1) & 1); frames++;
  }
  return (frames * 1152) / 44100;
}

test('every line of the missions and of the riders has its recording, about as long as it takes to say it', () => {
  for (const l of LINES) {
    assert.ok(existsSync(l.file), `${l.voice}: "${l.text}" is not recorded (scripts/audio/story-voices.py)`);
    const s = seconds(l.file), words = l.text.split(/\s+/).length;
    assert.ok(s > 0.4 && s < 0.9 + 0.55 * words, `${l.voice}: "${l.text}" takes ${s.toFixed(2)} s`);
  }
});

test('no recording is left of a line that nobody says', () => {
  const said = new Set(LINES.map((l) => l.file));
  for (const voice of [...Object.values(SPEAKERS).filter(Boolean), ...RIDERS]) for (const f of readdirSync(join(DIR, voice))) assert.ok(said.has(join(DIR, voice, f)), voice + '/' + f);
});
