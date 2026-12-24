// The mixer's lines: short enough for the card, no brands, no real people, nothing that punches down, US spelling.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ENDS, LEAVES, LOOKS, LOSES, NAMES, PHONE, PITCHES, ROLES, SPOTS, pick } from './lines.mjs';

const ALL = [...PITCHES, ...SPOTS, ...LOOKS, ...LOSES, ...LEAVES, ...PHONE, ...Object.values(ENDS).flat()];

test('the brief\'s four pitches come first; every list has lines and no line twice', () => {
  assert.deepEqual(PITCHES.slice(0, 4), [
    'Quick question: have you thought about tokenizing that?', "Love the energy. Let's circle back.", "What's your moat?", "Here's my calendar link.",
  ]);
  for (const list of [PITCHES, SPOTS, LOOKS, LOSES, LEAVES, PHONE, NAMES, ROLES, ...Object.values(ENDS)]) {
    assert.ok(list.length > 0);
    assert.equal(new Set(list).size, list.length);
  }
  assert.ok(PITCHES.length >= 12 && NAMES.length >= 12);
  assert.deepEqual(ENDS.caught, ["You're in a quick sync now."]);
});

test('short: a pitch fits the card (60 characters), a bark 32, the rest 60', () => {
  for (const s of PITCHES) assert.ok(s.length <= 60, s);
  for (const s of [...SPOTS, ...LOOKS]) assert.ok(s.length <= 32, s);
  for (const s of ALL) assert.ok(s.length <= 60 && s === s.trim() && !/\s\s/.test(s), s);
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
