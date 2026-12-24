// The size of the picture against the frames: node --test waterfront/phone-race/governor.spec-node.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGovernor, GOVERN } from './governor.mjs';

/** A device: `perMillion` ms on its graphics chip for a million pixels, `fixed` ms for the rest, a screen of `hz`. */
function play(governor, seconds, { perMillion, fixed = 3, hz = 60, heavy = () => 1 }) {
  const beat = 1000 / hz, seen = [];
  let time = 0, late = 0, changes = 0;
  while (time < seconds * 1000) {
    const work = (fixed + perMillion * governor.pixels / 1e6) * heavy(time / 1000);
    late = Math.max(0, late + work - beat); // (the screen shows a frame at its next beat; what is over waits)
    let ms = beat;
    if (late >= beat) { ms = 2 * beat; late -= beat; } else if (work > beat * 2) ms = Math.ceil(work / beat) * beat;
    time += ms; seen.push(ms);
    if (governor.frame(ms)) changes++;
  }
  const end = seen.slice(-300);
  return { fps: 1000 * end.length / end.reduce((a, b) => a + b, 0), changes };
}

test('an old iPad gets a smaller picture and 60 frames a second, and it stays there', () => {
  const it = createGovernor({ most: 2.4e6 }), first = play(it, 40, { perMillion: 7.4 });
  assert.ok(first.fps > 57, `${first.fps.toFixed(1)} frames a second`);
  assert.ok(it.pixels > 1.4e6 && it.pixels < 2e6, `${(it.pixels / 1e6).toFixed(2)} million pixels`);
  const later = play(it, 300, { perMillion: 7.4 });
  assert.ok(later.fps > 57); assert.ok(later.changes <= 6, `${later.changes} changes in five minutes`);
});

test('a fast phone keeps the whole picture', () => {
  const it = createGovernor({ most: 1.4e6 });
  assert.equal(play(it, 60, { perMillion: 2 }).changes, 0);
  assert.equal(it.pixels, 1.4e6);
});

test('a strong phone begins with a middle picture and grows to the whole screen; an old iPad does not', () => {
  const phone = createGovernor({ most: 3.16e6, first: 1.4e6 });
  assert.equal(phone.pixels, 1.4e6);
  const out = play(phone, 150, { perMillion: 2 });
  assert.equal(phone.pixels, 3.16e6); assert.ok(out.fps > 59 && out.changes < 12, `${out.changes} changes`);
  const old = createGovernor({ most: 3.2e6, first: 2.4e6 }); play(old, 60, { perMillion: 7.4 });
  assert.ok(old.pixels < 2e6);
  const next = createGovernor({ most: 3.16e6, first: 1.4e6, saved: phone.saved });
  assert.equal(next.pixels, 3.16e6);
});

test('Low Power Mode shows 30 a second whatever is drawn: the picture stays as it was', () => {
  const it = createGovernor({ most: 1.4e6 }), out = play(it, 60, { perMillion: 2, hz: 30 });
  assert.equal(it.pixels, 1.4e6); assert.ok(out.changes <= 2); assert.equal(it.info().capped, true);
});

test('what it found is where the next start begins', () => {
  const it = createGovernor({ most: 2.4e6 }); play(it, 60, { perMillion: 7.4 });
  const next = createGovernor({ most: 2.4e6, saved: it.saved });
  assert.equal(Math.round(next.pixels), it.saved.pixels);
  assert.ok(play(next, 20, { perMillion: 7.4 }).fps > 57);
  assert.equal(createGovernor({ most: 1.4e6, saved: { pixels: 9e9 } }).pixels, 1.4e6, 'never more than it may');
  assert.equal(createGovernor({ most: 2.4e6, saved: { pixels: 'x' } }).pixels, 2.4e6);
});

test('a device that was hot the last time finds its larger picture again', () => {
  const hot = createGovernor({ most: 2.4e6 }); play(hot, 60, { perMillion: 5 }); play(hot, 120, { perMillion: 8 });
  const low = hot.pixels; let saved = hot.saved, it = null;
  for (let start = 0; start < 5; start++) { it = createGovernor({ most: 2.4e6, saved }); play(it, 120, { perMillion: 5 }); saved = it.saved; }
  assert.ok(it.pixels > low * 1.25, `${(low / 1e6).toFixed(2)} to ${(it.pixels / 1e6).toFixed(2)} million pixels`);
});

test('a window that grows gets a whole picture again, unless that was too slow', () => {
  const it = createGovernor({ most: 1e6 }); it.most = 2.4e6;
  assert.equal(it.pixels, 2.4e6);
  const slow = createGovernor({ most: 2.4e6 }); play(slow, 40, { perMillion: 7.4 });
  const found = slow.pixels; slow.most = 2.6e6;
  assert.equal(slow.pixels, found);
});

test('a device that gets hot goes down once more; a long stall alone changes nothing', () => {
  const it = createGovernor({ most: 2.4e6 }); play(it, 60, { perMillion: 5 });
  const cool = it.pixels; play(it, 60, { perMillion: 9 });
  assert.ok(it.pixels < cool); assert.ok(it.pixels >= GOVERN.least);
  const calm = createGovernor({ most: 2.4e6 });
  for (let i = 0; i < 600; i++) assert.equal(calm.frame(i % 100 ? 16.7 : 900), false);
});
