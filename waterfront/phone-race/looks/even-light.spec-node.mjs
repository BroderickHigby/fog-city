import assert from 'node:assert/strict';
import test from 'node:test';
import { skyLight, skyTerms } from './even-light.mjs';

const near = (a, b, by) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);

test('an even sky gives every surface the same light', () => {
  const terms = skyTerms(64, 32, () => [1, 2, 3]);
  for (const n of [[0, 1, 0], [1, 0, 0], [0, -.6, .8]]) skyLight(terms, ...n).forEach((v, c) => near(v, c + 1, .01));
});

test('light from above falls on the ground, not under a bridge, and each side of the picture keeps its place', () => {
  const up = skyTerms(64, 32, (i) => (i < 64 * 16 ? [1, 1, 1] : [0, 0, 0]));
  near(skyLight(up, 0, 1, 0)[0], 1, .03); near(skyLight(up, 0, -1, 0)[0], 0, .03); near(skyLight(up, 1, 0, 0)[0], .5, .03);
  // three.js puts +x in the middle of the picture and +z three quarters along (equirectUv)
  const east = skyTerms(64, 32, (i) => (Math.abs(i % 64 - 31.5) < 16 ? [1, 1, 1] : [0, 0, 0])), south = skyTerms(64, 32, (i) => (i % 64 >= 32 ? [1, 1, 1] : [0, 0, 0]));
  assert.ok(skyLight(east, 1, 0, 0)[0] > .9 && skyLight(east, -1, 0, 0)[0] < .1 && skyLight(south, 0, 0, 1)[0] > .9 && skyLight(south, 0, 0, -1)[0] < .1);
});
