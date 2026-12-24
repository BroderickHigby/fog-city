// The mixer's lines: a few words each, no brands, no real people, nothing that punches down, US spelling.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ENDS, LEAVES, LOOKS, LOSES, NAMES, PHONE, PITCHES, ROLES, SPOTS, pick } from './lines.mjs';

const ALL = [...PITCHES, ...SPOTS, ...LOOKS, ...LOSES, ...LEAVES, ...PHONE, ...Object.values(ENDS).flat()];

test('every list has lines and no line twice', () => {
  for (const list of [PITCHES, SPOTS, LOOKS, LOSES, LEAVES, PHONE, NAMES, ROLES, ...Object.values(ENDS)]) {
    assert.ok(list.length > 0);
    assert.equal(new Set(list).size, list.length);
  }
  assert.ok(PITCHES.length >= 12 && NAMES.length >= 12);
});

test('short: a line is five words at most (a bark three), so it is read in passing', () => {
  const words = (s) => s.split(' ').length;
  for (const s of ALL) assert.ok(words(s) <= 5 && s.length <= 32 && s === s.trim() && !/\s\s/.test(s), s);
  for (const s of [...SPOTS, ...LOOKS]) assert.ok(words(s) <= 3 && s.length <= 18, s);
});

test('names: one common first name each, no surname; roles are jobs, not people', () => {
  for (const n of NAMES) assert.match(n, /^[A-Z][a-z]+$/);
  for (const r of ROLES) assert.match(r, /^an? /);
});

test('no brands, firms or real people; nothing that punches down; US spelling', () => {
  const banned = [
    // (brands a VC mixer would name: the vest maker, the apps, the funds, the cars)
    /patagonia/i, /north face/i, /calendly/i, /linkedin/i, /twitter/i, /\bx\.com/i, /zoom/i, /slack/i, /notion/i, /uber/i, /lyft/i, /waymo/i, /cruise/i,
    /tesla/i, /google/i, /apple/i, /openai/i, /anthropic/i, /sequoia/i, /a16z/i, /andreessen/i, /y combinator/i, /\byc\b/i, /softbank/i, /tiger global/i,
    /benchmark/i, /accel\b/i, /kleiner/i, /founders fund/i, /techcrunch/i, /sand hill/i, /crunchbase/i, /bitcoin/i, /ethereum/i,
    // (never the joke: homelessness, poverty, drugs, illness, disability, crime victims; no violence)
    /homeless/i, /\bpoor\b/i, /poverty/i, /drug/i, /\bhigh\b/i, /sick/i, /ill\b/i, /disab/i, /crazy/i, /insane/i, /stab/i, /shoot/i, /kill/i, /gun/i, /punch/i, /hit\b/i,
    // (no "Irish goodbye" and the like: nothing about a people)
    /irish/i, /french/i, /dutch/i,
    // (US spelling)
    /colour/i, /favour/i, /organis/i, /realis/i, /prioritis/i, /tokenis/i, /behaviour/i, /centre/i,
  ];
  for (const s of [...ALL, ...NAMES, ...ROLES]) for (const b of banned) assert.ok(!b.test(s), s + ' ~ ' + b);
});

test('pick: a number in [0, 1) picks one line, the ends clamp', () => {
  assert.equal(pick(['a', 'b', 'c'], 0), 'a');
  assert.equal(pick(['a', 'b', 'c'], 0.5), 'b');
  assert.equal(pick(['a', 'b', 'c'], 0.999), 'c');
  assert.equal(pick(['a', 'b', 'c'], 1), 'c');
  assert.equal(pick(['a', 'b', 'c'], -1), 'a');
});
