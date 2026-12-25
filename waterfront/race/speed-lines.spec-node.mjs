import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEED_LINES, createSpeedLines, linesAt, speedLineShapes, stepSpeedLines } from './speed-lines.mjs';

const MPH = .44704, W = 1600, H = 900;
/** The mean speed (screen heights a second) of the streaks in the outer part of the picture at a steady speed, and how strong they are. */
function run(mph, fps = 60) {
  const s = createSpeedLines(3), v = mph * MPH; let sum = 0, n = 0;
  for (let i = 0; i < 4 * fps; i++) {
    const was = s.streaks.map((k) => k);
    const r = was.map((k) => k.r);
    stepSpeedLines(s, 1 / fps, linesAt(v), 0, v);
    if (i > fps) s.streaks.forEach((k, j) => { if (k === was[j] && r[j] > .7) { sum += (k.r - r[j]) * fps; n++; } });
  }
  return { speed: n ? (sum / n) * Math.hypot(W, H) / 2 / H : 0, level: s.level, shapes: speedLineShapes(s, W, H).shapes };
}

// (before 2026-12-25 a streak crossed the screen at 1 to 2.5 screen heights a second at any speed: slower than the street behind it, 6 at 100 mph)
test('at 100 mph the streaks pass the edges at 1.5 times the speed the street had there, and faster yet at 134', () => {
  const at100 = run(100), at134 = run(134);
  assert.ok(at100.speed >= 1.5 * 6.3 && at100.speed < 22, `${at100.speed.toFixed(1)} heights a second`);
  assert.ok(at134.speed > at100.speed * 1.2, `${at134.speed.toFixed(1)} against ${at100.speed.toFixed(1)}`);
});
test('no streaks in town, some at 70 mph, more at 97, most at 134', () => {
  assert.equal(linesAt(45 * MPH), 0);
  const l = [70, 97, 134].map((m) => linesAt(m * MPH));
  assert.ok(l[0] > .05 && l[1] > l[0] + .15 && l[2] > l[1] + .1 && l[2] <= 1, l.map((x) => x.toFixed(2)).join(' '));
});
test('the streaks look the same at 30 and 60 frames a second, and leave the car and the road ahead free', () => {
  const a = run(100, 60).speed, b = run(100, 30).speed;
  assert.ok(Math.abs(a - b) / a < .2, `${a} ${b}`);
  for (const s of run(134).shapes) assert.ok(Math.hypot(s.x0 - W / 2, s.y0 - H / 2) >= SPEED_LINES.inner * .85 * Math.hypot(W, H) / 2);
});
test('without a boost no streak crosses the sky; a boost has them all round', () => {
  const sky = (list) => list.filter((q) => q.y1 < H / 2).length;
  const { shapes } = run(134);
  assert.equal(sky(shapes), 0);
  assert.ok(shapes.length > 20, `${shapes.length} beside the street`);
  const s = createSpeedLines(3); for (let i = 0; i < 60; i++) stepSpeedLines(s, 1 / 60, 1, 1, 60);
  assert.ok(sky(speedLineShapes(s, W, H).shapes) > 20);
});
