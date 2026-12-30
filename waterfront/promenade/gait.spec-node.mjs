import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crowdPhase, walkingGait, stepStride, figureStep, followStep, standingY } from './gait.mjs';
import { VatData } from '../../assets/blender/runtime/humanoid-vat.ts';
import { characterFor } from '../../src/render/crowd-humans.ts';

test('each group uses the full cast, without consecutive twins at the boundaries', () => {
  for (const count of [8, 13, 14]) {
    const previous = new Map();
    for (let i = 0; i < 2000; i++) {
      const slot = characterFor(i, count);
      assert.ok(slot >= 0 && slot < count);
      assert.ok(i - (previous.get(slot) ?? -100) >= count - 2);
      previous.set(slot, i);
      if (i % count === count - 1) assert.equal([...previous.values()].filter(j => i - j < count).length, count);
    }
  }
});

test('companions at the same height and speed start on separate parts of the walk cycle', () => {
  for (const roll of [0, .249, .5, .78, .999]) {
    const a = crowdPhase(8, roll), b = crowdPhase(9, 1 - roll - .0001);
    assert.ok(a >= 0 && a < 4 && b >= 0 && b < 4);
    const gap = Math.abs(a % 1 - b % 1);
    assert.ok(gap > .11 && gap < .89);
  }
});

test('walkers can keep distinct gaits at the same speed, without oscillating at transitions', () => {
  const a = { phase: 1 }, b = { phase: 3 };
  assert.equal(walkingGait(a, 1.4), 'casual');
  assert.equal(walkingGait(b, 1.4), 'brisk');
  assert.equal(walkingGait(b, 1.3), 'brisk');
  assert.equal(walkingGait(b, 1.15), 'casual');
  assert.equal(walkingGait(a, .9), 'stroll');
  assert.equal(walkingGait(a, .94), 'stroll');
  assert.equal(walkingGait(a, 1), 'slow');
});

test('a distant walk advances by the distance travelled, including changes of speed and height', () => {
  const a = { phase: .3, height: 1 }, b = { phase: .3, height: 1.1 };
  for (let i = 0; i < 60; i++) stepStride(a, i < 30 ? .5 : 1.5, 1/60, 1, 1);
  assert.ok(Math.abs(a.stride - .3) < 1e-8);
  assert.ok(Math.abs(stepStride(b, 1.1, .25, 1, 1) - .55) < 1e-8);
});

test('the step of the distant figure is 0 when its left foot is furthest forward, and goes over to it and back', () => {
  const read = (f) => readFileSync(new URL('../../public/models/' + f, import.meta.url));
  const meta = JSON.parse(read('humanoid-vat.json')), lod = meta.models.adult.lods[0], figure = new VatData(lod, new Uint8Array(read('humanoid-vat-adult-lod0.bin')));
  const walk = meta.clips.adult.find((c) => c.name === 'walk'), still = meta.clips.adult.find((c) => c.name === 'idle').startFrame, rest = [];
  const shoe = [...Array(lod.vertexCount).keys()].filter((v) => { const p = figure.position(v, still); return p[1] < .08 && p[0] < 0; }); // (it faces -z: its left is -x)
  const forward = (step) => { const look = { phase: 0 }; followStep(look, step, walk.durationS); return -shoe.reduce((s, v) => s + figure.decode(walk, look.stride, rest, v).position[2], 0) / shoe.length; };
  const best = [...Array(100).keys()].map((k) => k / 100).reduce((a, b) => (forward(b) > forward(a) ? b : a));
  assert.ok(Math.min(best, 1 - best) <= .03, `furthest forward at ${best}`);
  for (const step of [0, .2, .5, .97]) { const look = { phase: 2.3 }; followStep(look, step, walk.durationS); assert.ok(Math.abs(figureStep(look, walk.durationS) - step) < 1e-9); }
  assert.ok(Math.abs(figureStep({ phase: 2.3 }, 1) - .34) < 1e-9, 'before the first step: its own phase');
});

test('the distant figure stands on the ground within 1 inch, walking and standing', () => {
  const read = (f) => readFileSync(new URL('../../public/models/' + f, import.meta.url)), meta = JSON.parse(read('humanoid-vat.json'));
  for (const lodKey of ['0', '1']) {
    const lod = meta.models.adult.lods[lodKey], figure = new VatData(lod, new Uint8Array(read(lod.file)));
    for (const name of ['walk', 'idle', 'talk']) {
      const clip = meta.clips.adult.find((c) => c.name === name);
      for (let f = clip.startFrame; f < clip.startFrame + clip.frameCount; f++) {
        let low = Infinity; for (let v = 0; v < lod.vertexCount; v++) low = Math.min(low, figure.position(v, f)[1]);
        assert.ok(Math.abs(low) < .0254, `${name} ${lodKey}, picture ${f}: ${(low / .0254).toFixed(2)} in`);
      }
    }
  }
});

test('a standing walker is drawn on the ground: lifted out of the asphalt, never pulled off a deck or out of a tunnel', () => {
  assert.equal(standingY(9.7, 10), 10, 'thirty centimetres under the street: back on it');
  assert.equal(standingY(10.01, 10), 10.01, 'on it: unchanged');
  assert.equal(standingY(14, 10), 14, 'on a deck above: unchanged');
  assert.equal(standingY(4, 10), 4, 'six metres down (a lower level): unchanged');
  assert.equal(standingY(undefined, 10), 10, 'no height of their own: the ground');
});
