import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The race module's API is one object literal (race/index.js, `return {` in createRace). Two branches that each add a
// method by the same name join without a merge conflict, and the later one silently replaces the other: issue 872's
// trainer hook once took the name afterRace, which race-end (issue 837) reads for its choice key, and the joined game threw
// "Cannot read properties of undefined (reading 'startsWith')" every frame after a race.
test('the race API names each method once', () => {
  const src = readFileSync(new URL('./index.js', import.meta.url), 'utf8').split('\n');
  const start = src.findIndex((l) => l === '  return {');
  assert.ok(start > 0, 'createRace returns its API as an object literal');
  const end = src.findIndex((l, i) => i > start && l === '  };');
  assert.ok(end > start);
  const seen = new Map(), twice = [];
  for (let i = start + 1; i < end; i++) {
    const m = /^ {4}(?:async |get |set )?([A-Za-z_$][\w$]*)\s*(?:[:(,]|$)/.exec(src[i]);
    if (!m) continue;
    if (seen.has(m[1])) twice.push(`${m[1]} (lines ${seen.get(m[1]) + 1} and ${i + 1})`);
    else seen.set(m[1], i);
  }
  assert.deepEqual(twice, [], 'named twice: ' + twice.join(', '));
  assert.ok(seen.has('trainerRace') && seen.has('trainerAfter'), 'the trainer hooks are found by this scan');
});
