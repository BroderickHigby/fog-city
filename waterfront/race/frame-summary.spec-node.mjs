import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createFrameSummary, seeRaceFrame, frameSummary, FEWEST_FRAMES, LONGEST_FRAME_S } from './frame-summary.mjs';

const run = (dts, rivals = () => 0) => dts.reduce((s, dt, i) => seeRaceFrame(s, dt, rivals(i)), createFrameSummary());

test('a steady 60 fps race reads 60 average and 60 worst', () => {
  const s = frameSummary(run(Array(600).fill(1 / 60)), 'high');
  assert.equal(s.avg_fps, 60);
  assert.equal(s.worst_fps, 60);
  assert.equal(s.graphics, 'high');
});

test('the worst frame rate is the slowest 1% of frames: one hitch does not set it, a run of them does', () => {
  const one = Array(1000).fill(1 / 60); one[500] = 0.2;
  assert.equal(frameSummary(run(one), 'high').worst_fps, 60, 'a single 200 ms hitch in 1,000 frames');
  const many = Array(1000).fill(1 / 60); for (let i = 0; i < 20; i++) many[i * 50] = 0.05;
  assert.equal(frameSummary(run(many), 'high').worst_fps, 20, '2% of frames at 50 ms');
  assert.ok(frameSummary(run(many), 'high').avg_fps < 60);
});

test('a hidden tab or a stall over a second is not counted as a frame', () => {
  const dts = [...Array(300).fill(1 / 60), LONGEST_FRAME_S + 4, 0, -1, NaN];
  const s = run(dts);
  assert.equal(s.dts.length, 300);
  assert.equal(frameSummary(s, 'low').avg_fps, 60);
});

test('a race cut short at the start sends nothing', () => {
  assert.equal(frameSummary(run(Array(FEWEST_FRAMES - 1).fill(1 / 60)), 'high'), null);
  assert.notEqual(frameSummary(run(Array(FEWEST_FRAMES).fill(1 / 60)), 'high'), null);
});

test('the rivals in view: their average and their most in one frame', () => {
  const s = frameSummary(run(Array(100).fill(1 / 60), (i) => (i < 50 ? 2 : 6)), 'medium');
  assert.equal(s.rivals_in_view_avg, 4);
  assert.equal(s.rivals_in_view_most, 6);
});

test('the summary carries only numbers and the graphics level: nothing about the player', () => {
  const s = frameSummary(run(Array(100).fill(1 / 60)), 'high');
  assert.deepEqual(Object.keys(s).sort(), ['avg_fps', 'graphics', 'rivals_in_view_avg', 'rivals_in_view_most', 'worst_fps']);
});

test('the race sends race_frames once at the line, beside race_finish, and counts only racing frames', () => {
  const source = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  const finish = source.slice(source.indexOf("case 'finish': {"), source.indexOf("emitGameEvent('race'"));
  assert.match(finish, /track\('race_frames'/);
  assert.equal(source.match(/track\('race_frames'/g).length, 1);
  assert.match(source, /state\.phase === 'racing'[^\n]*seeRaceFrame\(/);
  const go = source.slice(source.indexOf("track('race_start'") - 400, source.indexOf("track('race_start'"));
  assert.match(go, /raceFrames = createFrameSummary\(\)|createFrameSummary\(\)/);
});
