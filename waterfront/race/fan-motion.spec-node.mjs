// How the nearest fans move at Go and when the full model takes over from the stand-in figure.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bodyDims, rand, solvePose } from '../park-life/rig.mjs';
import { dance } from '../park-life/moves.mjs';
import { fanDims, fanPose } from './fans.mjs';

const ACTIONS = ['wave', 'cheer', 'clap', 'airGuitar', 'robot', 'raiseRoof', 'sign'];
const FPS = 30, car = { x: 14, z: -31 };
const fan = (seed, action) => ({ x: 10, y: .15, z: -20, heading: 1.1, seed, action });
const joints = (f, d, time) => solvePose(d, fanPose(f, d, time, car));
const seeds = (n, k = 2654435761) => Array.from({ length: n }, (_, i) => ((i + 1) * k) >>> 0);

test('a fan is built like the full models: shorter arms and narrower shoulders than the park rig, nothing else', () => {
  for (const seed of seeds(40)) {
    const d = fanDims(seed), park = bodyDims({ height: 1.54 + .38 * rand(seed, 10), build: 2 * rand(seed, 11) - 1 });
    assert.ok(Math.abs(d.upperArm / park.upperArm - .89) < 1e-9 && Math.abs(d.forearm / park.forearm - .92) < 1e-9 && Math.abs(d.shoulderHalf / park.shoulderHalf - .93) < 1e-9);
    for (const key in park) if (!['upperArm', 'forearm', 'shoulderHalf'].includes(key)) assert.equal(d[key], park[key], key);
    // The solved arm is as long as the build says: the stand-in and the full model share these joints.
    const j = joints(fan(seed, 'cheer'), d, 2.2);
    for (const [sh, el, wr] of [[j.shL, j.elL, j.wrL], [j.shR, j.elR, j.wrR]]) {
      assert.ok(Math.abs(Math.hypot(el[0] - sh[0], el[1] - sh[1], el[2] - sh[2]) - d.upperArm) < 2e-3);
      assert.ok(Math.abs(Math.hypot(wr[0] - el[0], wr[1] - el[1], wr[2] - el[2]) - d.forearm) < 2e-3);
    }
  }
});

test('no pose snaps: between two frames no hand, elbow or head moves faster than a person can', () => {
  let worst = 0, robotWorst = 0;
  for (const seed of seeds(24)) for (const action of ACTIONS) {
    const f = fan(seed, action), d = fanDims(seed);
    let last;
    for (let i = 0; i < FPS * 12; i++) {
      const j = joints(f, d, 3 + i / FPS);
      if (last) for (const key of ['wrL', 'wrR', 'elL', 'elR', 'head']) {
        const step = Math.hypot(j[key][0] - last[key][0], j[key][1] - last[key][1], j[key][2] - last[key][2]);
        worst = Math.max(worst, step);
        if (action === 'robot') robotWorst = Math.max(robotWorst, step);
        assert.ok(step < .1, action + ' ' + key + ' moved ' + (step * 100).toFixed(1) + ' cm in one frame');
      }
      last = j;
    }
  }
  assert.ok(robotWorst > .02, 'the robot still moves sharply: ' + robotWorst);
});

test('the robot dance still holds the park dance\'s poses, a beat each', () => {
  const seed = 77, d = fanDims(seed), f = fan(seed, 'robot');
  const rate = .81 + .37 * rand(seed, 8), offset = 17 * rand(seed, 9);
  for (let beat = 40; beat < 52; beat++) for (const part of [.05, .4, .7]) {
    const time = ((beat + part) / 1.93 - offset) / rate;
    const mine = fanPose(f, d, time, { x: 500, z: 500 }), park = dance(d, 'robot', beat + part);
    for (let i = 0; i < 3; i++) {
      assert.ok(Math.abs(mine.handL.c[i] - park.handL.c[i]) < 1e-9 && Math.abs(mine.handR.c[i] - park.handR.c[i]) < 1e-9, 'beat ' + beat + ' part ' + part);
    }
    assert.ok(Math.abs(mine.cTurn - park.cTurn) < 1e-9);
  }
});

test('feet stay planted: no ankle or toe moves along the ground, whatever the fan is doing', () => {
  for (const seed of seeds(24, 40503)) for (const action of ACTIONS) {
    const f = fan(seed, action), d = fanDims(seed);
    const first = joints(f, d, 3);
    for (let i = 1; i < FPS * 10; i++) {
      const j = joints(f, d, 3 + i / FPS);
      for (const key of ['anL', 'anR', 'toL', 'toR']) {
        assert.ok(Math.hypot(j[key][0] - first[key][0], j[key][2] - first[key][2]) < 1e-6, action + ' ' + key + ' slid');
        assert.ok(Math.abs(j[key][1] - first[key][1]) < 1e-6, action + ' ' + key + ' lifted');
      }
    }
  }
});

test('neighbours do not wave in step: raised hands of different fans are out of phase', () => {
  for (const action of ['wave', 'cheer']) {
    const tracks = seeds(16, 2246822519).map((seed) => {
      const f = fan(seed, action), d = fanDims(seed), key = action === 'wave' ? (seed % 2 ? 'wrR' : 'wrL') : 'wrL';
      const xs = Array.from({ length: FPS * 30 }, (_, i) => joints(f, d, 3 + i / FPS)[key][0]);
      const mean = xs.reduce((a, b) => a + b) / xs.length, v = xs.map((x) => x - mean), n = Math.hypot(...v);
      return v.map((x) => x / n);
    });
    let sum = 0, pairs = 0, locked = 0;
    for (let a = 0; a < tracks.length; a++) for (let b = a + 1; b < tracks.length; b++) {
      const c = Math.abs(tracks[a].reduce((s, x, i) => s + x * tracks[b][i], 0));
      sum += c; pairs++; if (c > .9) locked++;
    }
    assert.ok(sum / pairs < .25, action + ': mean correlation ' + (sum / pairs).toFixed(2));
    assert.equal(locked, 0, action + ': pairs moving as one');
  }
});
