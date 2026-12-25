// LC_ALL=C node --test waterfront/cash-counter.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { COUNT_S, cashAt, createCashCounter } from './cash-counter.mjs';

test('the number counts to the new sum in less than a second', () => {
  assert.ok(COUNT_S < 1);
  assert.equal(cashAt(1000, 3000, 0), 1000);
  const mid = cashAt(1000, 3000, COUNT_S / 2);
  assert.ok(mid > 1000 && mid < 3000);
  assert.equal(cashAt(1000, 3000, COUNT_S), 3000);
  assert.equal(cashAt(3000, -500, 5), -500);
});
test('it is written only when it changes, green for more and red for less', () => {
  let writes = 0, words = '';
  const classes = new Set();
  const node = { offsetWidth: 0, get textContent() { return words; }, set textContent(v) { words = v; writes++; },
    classList: { add: (c) => classes.add(c), remove: (...c) => c.forEach((x) => classes.delete(x)) } };
  const paint = createCashCounter(node, (c) => '$' + c);
  for (let i = 0; i < 100; i++) paint(0, i);
  assert.deepEqual([writes, words, classes.size], [1, '$0', 0]);
  paint(500, 100);
  assert.deepEqual([...classes], ['up']);
  paint(500, 101);
  assert.equal(words, '$500');
  paint(200, 102); paint(200, 103);
  assert.equal(words, '$200');
  assert.deepEqual([...classes], ['down']);
  const before = writes;
  paint(200, 104);
  assert.equal(writes, before);
});
test('no rule of the page hides the money while the player plays', () => {
  for (const file of ['style.css', 'sticky/loop-hud.mjs', 'playground/index.js', 'daily/daily-view.js', 'loops/hud.js', 'career/chip.js']) {
    const css = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
    for (const rule of css.matchAll(/([^{}`]*)\{([^{}]*)\}/g)) {
      if (/display:\s*none|visibility:\s*hidden/.test(rule[2])) assert.ok(!/#hud(?:\s*>)?\s+header\s*(?:,|$)/.test(rule[1].trim()), 'the money stands in the header, ' + file + ': ' + rule[0].trim().slice(0, 200));
      if (/display:\s*none|visibility:\s*hidden/.test(rule[2])) assert.ok(!/\.shift-meter(?![^,{]*(\.shift-label|>))|#earnings/.test(rule[1].replace(/:not\(\.shift-meter\)/g, '')), file + ': ' + rule[0].trim().slice(0, 200));
    }
  }
});
