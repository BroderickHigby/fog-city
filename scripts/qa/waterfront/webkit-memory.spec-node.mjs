// Run by pnpm test:waterfront in CI.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { endedForMemory, largestPage, verdict } from './webkit-memory.mjs';

const visits = (build, ...peaks) => peaks.map(peakMB => ({ build, peakMB, ended: false, finished: true }));

test('the largest page process is read, not the browser around it', () => {
  // (ps cuts a program's name after 15 letters)
  assert.equal(largestPage('9999999 node\n 204800 WebKitWebProces\n7340032 WebKitWebProces\n 9437184 MiniBrowser\n'), 7168);
  assert.equal(largestPage('1024 WPEWebProcess\n'), 1);
  assert.equal(largestPage('9999999 node\n'), 0);
});

test('WebKit says itself when it ends a page for its memory', () => {
  assert.ok(endedForMemory('pw:browser [pid=7036][err] Unable to shrink memory footprint of process (8304 MB) below the kill thresold (8192 MB). Killed'));
  assert.ok(!endedForMemory('pw:browser [pid=7036] <kill>'));
});

test('a change under the limit passes, a change that goes over it does not', () => {
  assert.ok(verdict([...visits('change', 7300, 7400, 7200), ...visits('main', 7000, 7100, 7000)]).ok);
  assert.ok(!verdict([...visits('change', 7900, 8200, 8000), ...visits('main', 7000, 7100, 7000)]).ok);
});

test('a page that WebKit ended is over the limit, also when the last look was lower', () => {
  const change = visits('change', 8100, 8000, 8000);
  change[0] = { ...change[0], ended: true, finished: false };
  assert.ok(!verdict([...change, ...visits('main', 7000, 7100, 7000)]).ok);
});

test('a change is not blocked for memory that main already uses, only for what it adds', () => {
  const main = visits('main', 8435, 8540, 8652);
  assert.ok(verdict([...visits('change', 8500, 8600, 8700), ...main]).ok);
  assert.ok(!verdict([...visits('change', 8700, 8800, 8900), ...main]).ok);
});

test('visits that stopped early say nothing, so they cannot pass a change', () => {
  const stopped = visits('change', 3000, 3100, 7000).map((r, i) => ({ ...r, finished: i === 2 }));
  assert.ok(!verdict([...stopped, ...visits('main', 7000, 7100, 7000)]).ok);
  assert.ok(!verdict(visits('change', 7000)).ok);
});
