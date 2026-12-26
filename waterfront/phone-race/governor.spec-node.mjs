// The size of the picture against the frames: node --test waterfront/phone-race/governor.spec-node.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { AT_START, createGovernor, createSizes, GOVERN } from './governor.mjs';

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

test('a larger picture that costs only a few frames is taken back too', () => {
  const it = createGovernor({ most: 3.2e6, first: 2.4e6 }), out = play(it, 200, { perMillion: 4.6 }); // (3.2 million: 56.5 frames a second)
  assert.ok(out.fps > 58.5, `${out.fps.toFixed(1)} frames a second`); assert.ok(it.pixels > 2.7e6, `${(it.pixels / 1e6).toFixed(2)} million pixels`);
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

/** Races of 125 s one after the other: three seconds of countdown, metre 300 after six seconds more. `count`, `start` and `road`: ms for a million pixels there. (`driving`: changes between the countdown and metre 300; `first`: the road's first size.) */
function races(sizes, many, { start, count = start, road, fixed = 3 }) {
  const beat = 1000 / 60, out = [];
  for (let race = 0; race < many; race++) {
    const now = { start: [0, 0], road: [0, 0], changes: 0, driving: 0, first: 0, pixels: {} };
    sizes.rest();
    for (let time = 0, late = 0; time < 125000;) {
      const metre = time < 3000 ? 0 : 60 + (time - 3000) * .04, place = metre < AT_START.until ? 'start' : 'road', work = fixed + (place === 'road' ? road : metre ? start : count) * sizes.pixels / 1e6;
      late = Math.max(0, late + work - beat); let ms = beat; if (late >= beat) { ms = 2 * beat; late -= beat; }
      time += ms; now[place][0]++; now[place][1] += ms;
      if (sizes.frame(ms, metre)) { now.changes++; if (place === 'start' && metre) now.driving++; }
      if (place === 'road' && !now.first) now.first = sizes.pixels;
      now.pixels[place] = sizes.pixels;
    }
    out.push({ start: 1000 * now.start[0] / now.start[1], road: 1000 * now.road[0] / now.road[1], changes: now.changes, driving: now.driving, first: now.first, pixels: now.pixels });
  }
  return out;
}

test('the start line has a size of its own: it gets 60 frames there, and the road stays as sharp as it can be', () => {
  const sizes = createSizes({ most: 3.2e6, first: 2.4e6 }), out = races(sizes, 5, { start: 6.8, road: 4.6 }), last = out.at(-1);
  assert.ok(last.start > 57.5 && last.road > 58.5, `${last.start.toFixed(1)} frames at the start, ${last.road.toFixed(1)} on the road`);
  assert.ok(last.pixels.start < 2.1e6 && last.pixels.road > 2.6e6, JSON.stringify(last.pixels));
  // (one size for both: the road pays for the start)
  const one = createGovernor({ most: 3.2e6, first: 2.4e6 }), both = { rest: () => one.rest(), frame: (ms) => one.frame(ms), get pixels() { return one.pixels; } };
  assert.ok(races(both, 5, { start: 6.8, road: 4.6 }).at(-1).pixels.road < last.pixels.road * .93);
});

test('a strong phone has its whole picture at the start too, and it changes in the countdown only', () => {
  const out = races(createSizes({ most: 3.16e6, first: 2.4e6 }), 2, { start: 3, road: 2 });
  assert.equal(out[1].pixels.start, 3.16e6); assert.equal(out[1].pixels.road, 3.16e6); assert.ok(out[1].start > 59.5);
  assert.deepEqual(out.map((r) => r.driving), [0, 0]); assert.equal(out[1].changes, 0);
});

test('an iPhone begins with two pixels a point: the road is whole in the first race, the start line in the second', () => {
  const out = races(createSizes({ most: 3.16e6, first: 1.4e6 }), 3, { start: 3, road: 2 });
  assert.ok(out[0].pixels.start > 2e6 && out[0].first >= out[0].pixels.start, JSON.stringify(out[0])); // (the road costs less: it begins with no fewer)
  assert.equal(out[0].pixels.road, 3.16e6); assert.equal(out[1].pixels.start, 3.16e6); assert.equal(out[2].changes, 0);
  assert.ok(out.every((r) => r.driving === 0));
});

test('the countdown is the heaviest part: no larger picture because the seconds after it were easy', () => {
  const out = races(createSizes({ most: 3.2e6, first: 2.4e6 }), 5, { count: 5.9, start: 4.4, road: 4 }); // (2.4 million: 58.3 frames in the countdown, 60 after it; 3 million: 48)
  assert.deepEqual(out.map((r) => [r.driving, r.pixels.start]), Array(5).fill([0, 2.4e6])); assert.ok(out.at(-1).pixels.road > 3e6);
});

test('both sizes are kept for the next start of the game', () => {
  const sizes = createSizes({ most: 3.2e6, first: 2.4e6 }); races(sizes, 3, { start: 6.8, road: 4.6 });
  const next = createSizes({ most: 3.2e6, first: 2.4e6, saved: JSON.parse(JSON.stringify(sizes.saved)) });
  assert.equal(Math.round(next.pixels), sizes.saved.start.pixels);
  assert.equal(next.frame(16, 400), true, 'the road begins with another size'); assert.equal(Math.round(next.pixels), sizes.saved.road.pixels);
  assert.equal(next.frame(16, 0), true, 'and a new race goes back to the first');
  assert.equal(createSizes({ most: 1.4e6, saved: { pixels: 9 } }).pixels, 1.4e6, 'an older note is no note');
});

test('a window that grows: both sizes know it', () => {
  const sizes = createSizes({ most: 1e6 }); sizes.most = 2.4e6;
  assert.equal(sizes.pixels, 2.4e6); sizes.frame(16, 500); assert.equal(sizes.pixels, 2.4e6);
});
