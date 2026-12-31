import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as T from 'three';
import { createFrameSummary, seeRaceFrame, frameSummary, finishSummary, rivalsInView, RIVAL_REACH, FEWEST_FRAMES, LONGEST_FRAME_S } from './frame-summary.mjs';
import { mayBeSeen } from './after-race.mjs';
import { GRID } from './field.mjs';
import { FIELD_VIEW } from './field-game.js';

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

test('a computer that slept is not counted as a frame', () => {
  const dts = [...Array(300).fill(1 / 60), LONGEST_FRAME_S + 4, 0, -1, NaN];
  const s = run(dts);
  assert.equal(s.dts.length, 300);
  assert.equal(frameSummary(s, 'low').avg_fps, 60);
});

test('a race cut short at the start sends nothing', () => {
  assert.equal(frameSummary(run(Array(FEWEST_FRAMES - 1).fill(1 / 60)), 'high'), null);
  assert.notEqual(frameSummary(run(Array(FEWEST_FRAMES).fill(1 / 60)), 'high'), null);
});

test('a slow computer reads as slow as it is: the game cuts a long step at 0.16 s, the count takes the whole length', () => {
  const slow = frameSummary(run(Array(200).fill(0.28)), 'low');
  assert.equal(slow.avg_fps, 3.6);
  assert.equal(slow.worst_fps, 3.6);
  assert.equal(frameSummary(run(Array(100).fill(1.25)), 'low')?.avg_fps, 0.8, 'more than a second for each picture');
  // (the game's own step stops at 0.16 s, and slow motion shortens it more: counted by it, a race never read under about 6)
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8'), source = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  assert.match(main, /race\.frame\(dt, [^\n]*, raw\);/, 'main.js hands the race the whole length of the picture');
  assert.match(source, /function frame\(dt, [^\n]*, whole = dt\) \{/);
  assert.match(source, /seeRaceFrame\(raceFrames, whole, /);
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
  assert.match(finish, /finishSummary\(raceFrames, e\.how,/, 'the finish passes how the race ended, so a race left sends none');
  assert.equal(source.match(/track\('race_frames'/g).length, 1);
  assert.match(source, /state\.phase === 'racing'[^\n]*seeRaceFrame\([^\n]*rivalsInView\(fieldPoses, camera\)/);
  const go = source.slice(source.indexOf("track('race_start'") - 400, source.indexOf("track('race_start'"));
  assert.match(go, /raceFrames = createFrameSummary\(\)|createFrameSummary\(\)/);
});

test('a race left before the line sends no summary; one ended at the line or on the clock does', () => {
  const s = run(Array(600).fill(1 / 60));
  assert.equal(finishSummary(s, 'forfeit', 'high'), null, 'left (stopRace)');
  assert.equal(finishSummary(s, 'line', 'high').avg_fps, 60, 'at the line');
  assert.equal(finishSummary(s, 'time', 'high').avg_fps, 60, "on the field's clock");
  assert.equal(finishSummary(run(Array(10).fill(1 / 60)), 'line', 'high'), null, 'too short still sends none');
});

// A 24-car grid as field.mjs lays it (three across, rows GRID.apart m), the player in the third row, the chase camera
// behind and above the car, looking up the street (north, -Z), at the game's 56 degree field of view.
function gridScene() {
  const cars = [];
  for (let slot = 0; slot < 24; slot++) {
    const row = Math.floor(slot / 3), col = slot % 3;
    cars.push({ key: 'car' + slot, placed: false, pose: { x: (col - 1) * GRID.across, y: 0, z: row * GRID.apart } });
  }
  const player = cars.splice(6, 1)[0].pose;
  const camera = new T.PerspectiveCamera(56, 16 / 9, 0.15, 14000);
  camera.position.set(player.x, 2.6, player.z + 6.5);
  camera.lookAt(player.x, 1, player.z - 20);
  camera.updateMatrixWorld();
  return { cars, camera };
}

test('the rivals in view are the ones in the picture, not the grid behind the camera', () => {
  const { cars, camera } = gridScene();
  const inView = rivalsInView(cars, camera);
  const behindCamera = cars.filter((c) => c.pose.z > camera.position.z).length;
  const d = new T.Vector3(); camera.getWorldDirection(d);
  const l = Math.hypot(d.x, d.z);
  const loose = cars.filter((c) => mayBeSeen({ x: camera.position.x, z: camera.position.z, dx: d.x / l, dz: d.z / l }, c.pose)).length;
  assert.ok(behindCamera >= 9, 'the rows behind the camera');
  assert.ok(loose >= 16, `the old count took the cars round the camera too: ${loose} of 23`);
  assert.ok(inView <= 23 - behindCamera, `no car behind the camera is counted: ${inView}`);
  assert.ok(inView >= 6, `the two rows ahead and the cars beside are counted: ${inView}`);
});

test('a rival beyond the distance where rivals are drawn, or one already placed, is not counted', () => {
  assert.equal(RIVAL_REACH, FIELD_VIEW.hide);
  const { camera } = gridScene();
  const ahead = (z, placed = false) => ({ placed, pose: { x: camera.position.x, y: 0, z: camera.position.z - z } });
  assert.equal(rivalsInView([ahead(RIVAL_REACH - 20)], camera), 1);
  assert.equal(rivalsInView([ahead(RIVAL_REACH + 20)], camera), 0);
  assert.equal(rivalsInView([ahead(50, true)], camera), 0);
});
