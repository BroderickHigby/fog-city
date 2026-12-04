// The load's own measurements (timings.js): downloads, main-thread stalls and shader calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BEAT_MS, createStallMeter, summarizeDownloads, timeShaderCalls } from './timings.js';

test('downloads are summed up to the moment asked for, and a cached file counts no transfer', () => {
  const entries = [
    { responseEnd: 500, transferSize: 1_000_300, encodedBodySize: 1_000_000 },
    { responseEnd: 900, transferSize: 0, encodedBodySize: 2_000_000 }, // from the cache
    { responseEnd: 4000, transferSize: 5_000_000, encodedBodySize: 5_000_000 }, // after the menu
    { responseEnd: 0, transferSize: 0, encodedBodySize: 0 }, // never finished
  ];
  assert.deepEqual(summarizeDownloads(entries, 1000), { requests: 2, cached: 1, transferMB: 1, bodyMB: 3, lastResponseMs: 900 });
  assert.equal(summarizeDownloads(entries).requests, 3);
});

test('a late timer counts as a stall, a hidden tab\'s late timer does not', () => {
  const meter = createStallMeter();
  let t = 0;
  for (let i = 0; i < 10; i++) meter.beat((t += BEAT_MS)); // on time
  assert.deepEqual(meter.info(), { blockedMs: 0, longestBlockMs: 0 });
  meter.beat((t += BEAT_MS + 400)); // the main thread was busy for 400 ms
  meter.beat((t += BEAT_MS + 100));
  assert.deepEqual(meter.info(), { blockedMs: 500, longestBlockMs: 400 });
  meter.beat((t += 5000), true); // throttled in a hidden tab
  meter.beat((t += BEAT_MS));
  assert.equal(meter.info().blockedMs, 500);
});

test('compile and link calls are timed and counted, and the context gets its own calls back', () => {
  let clock = 0;
  const proto = {
    linkProgram() { clock += 40; return 'linked'; },
    getProgramParameter(_, name) { clock += 5; return name; },
    drawArrays() { clock += 1000; },
  };
  const plainLink = proto.linkProgram, plainDraw = proto.drawArrays;
  const timer = timeShaderCalls(proto, () => clock);
  assert.equal(proto.drawArrays, plainDraw, 'draws are not wrapped');
  assert.equal(proto.linkProgram(), 'linked');
  assert.equal(proto.getProgramParameter(null, 7), 7);
  proto.linkProgram();
  proto.drawArrays();
  assert.deepEqual(timer.info(), { programs: 2, shaderMs: 85, longestShaderMs: 40 });
  timer.restore();
  assert.equal(proto.linkProgram, plainLink);
});
