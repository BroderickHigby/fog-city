// The Portfolio page's words (waterfront/angel/page.js): how long a deal is open, where a stake is in its story, why
// a stake cannot be made. The page itself is looked at in the sandbox (no DOM here).
//   node --test waterfront/angel/page.spec-node.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayText, openText, whyText } from './page.js';
import { MAX_STAKES, REASONS } from './rules.mjs';

test('a deal says how long it is open', () => {
  assert.equal(openText(0), 'last day today');
  assert.equal(openText(-1), 'last day today');
  assert.equal(openText(1), 'open until tomorrow');
  assert.equal(openText(3), 'open 3 more days');
});

test('a stake says where it is in its story', () => {
  assert.equal(dayText({ state: 'pending', age: 0, len: 5 }), 'Staking…');
  assert.equal(dayText({ state: 'open', age: 0, len: 5 }), 'Staked today · news tomorrow');
  assert.equal(dayText({ state: 'open', age: 2, len: 5 }), 'Day 2 of 5 · ends in 3 days');
  assert.equal(dayText({ state: 'open', age: 4, len: 5 }), 'Day 4 of 5 · ends tomorrow');
});

test('a stake that cannot be made says why, in the words of a short button', () => {
  assert.equal(whyText({ ok: false, reason: 'money', short: 2_500 }), 'Need $25 more');
  assert.equal(whyText({ ok: false, reason: 'money', short: 12_550 }), 'Need $125.50 more');
  assert.equal(whyText({ ok: false, reason: 'full', short: 0 }), MAX_STAKES + ' stakes open');
  assert.equal(whyText({ ok: false, reason: 'debt', short: 9_000 }), 'Race debt first');
  assert.equal(whyText({ ok: false, reason: 'closed', short: 0 }), REASONS.closed);
  assert.equal(whyText({ ok: false, reason: 'what', short: 0 }), 'Not now');
  for (const r of ['money', 'full', 'debt', 'closed', 'staked']) assert.ok(whyText({ ok: false, reason: r, short: 100_000 }).length <= 28, r);
});
