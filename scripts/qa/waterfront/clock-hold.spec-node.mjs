// LC_ALL=C node --test scripts/qa/waterfront/clock-hold.spec-node.mjs
// Trailer requests R7: the held clock for frame-stepped capture (clock-hold.js, a Playwright init script).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const code = readFileSync(new URL('./clock-hold.js', import.meta.url), 'utf8');
function page(search) {
  const frames = [];
  const ctx = { location: { search }, URLSearchParams, Math: Object.create(Math), performance: { now: () => 123.456 }, Number, String };
  ctx.window = ctx;
  ctx.requestAnimationFrame = (f) => frames.push(f);
  vm.runInNewContext(code, ctx);
  const frame = () => { const list = frames.splice(0); for (const f of list) f(0); };
  return { ctx, frame };
}

test('off without ?holdClock: performance.now and Math.random are the page\'s own', () => {
  const { ctx } = page('?perf=1');
  assert.equal(ctx.performance.now(), 123.456);
  assert.equal(ctx.__clockHold, undefined);
});

test('frame mode: one fixed step for each animation frame, the same on every run; seeded random', () => {
  const runs = [0, 1].map(() => {
    const { ctx, frame } = page('?holdClock=1');
    const seen = [ctx.performance.now()];
    for (let i = 0; i < 5; i++) { frame(); seen.push(ctx.performance.now()); seen.push(ctx.performance.now()); }
    return { seen, r: [ctx.Math.random(), ctx.Math.random()] };
  });
  assert.deepEqual(runs[0], runs[1]);
  assert.equal(runs[0].seen[0], 1000);
  assert.ok(Math.abs(runs[0].seen[1] - (1000 + 1000 / 60)) < 1e-9);
  assert.equal(runs[0].seen[1], runs[0].seen[2], 'still within a frame');
  const { ctx, frame } = page('?holdClock=41.667');
  frame(); frame();
  assert.ok(Math.abs(ctx.performance.now() - (1000 + 2 * 41.667)) < 1e-9);
});

test('manual mode: the clock moves only by step(ms)', () => {
  const { ctx, frame } = page('?holdClock=manual');
  frame(); frame();
  assert.equal(ctx.performance.now(), 1000);
  ctx.__clockHold.step(1000 / 24);
  assert.ok(Math.abs(ctx.performance.now() - (1000 + 1000 / 24)) < 1e-9);
  assert.equal(ctx.__clockHold.mode, 'manual');
});
