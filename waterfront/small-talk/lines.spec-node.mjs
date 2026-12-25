import test from 'node:test';
import assert from 'node:assert/strict';
import { KEEP, LINES, pickLine } from './lines.mjs';
import { TALK, speakTime } from './talk.mjs';

const all = Object.entries(LINES).flatMap(([kind, list]) => list.map((text) => ({ kind, text })));

test('every answer has at most 12 words and is gone in 6 seconds', () => {
  for (const { kind, text } of all) {
    assert.ok(text.trim().split(/\s+/).length <= 12, `${kind}: ${text}`);
    assert.ok(TALK.turn + speakTime(text) <= 6, `${kind}: ${text}`);
  }
});

test('no answer is written twice', () => assert.equal(new Set(all.map((l) => l.text)).size, all.length));

test('ten talks in a row with any kind of person never repeat an answer', () => {
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const kind of Object.keys(LINES).filter((k) => k !== 'again')) for (let round = 0; round < 30; round++) {
    const recent = [], said = [];
    for (let i = 0; i < 10; i++) {
      const line = pickLine(kind, recent, { random });
      said.push(line.text); recent.push(line.key);
      if (recent.length > KEEP) recent.shift();
    }
    assert.equal(new Set(said).size, 10, `${kind}: ${said.join(' | ')}`);
  }
});
