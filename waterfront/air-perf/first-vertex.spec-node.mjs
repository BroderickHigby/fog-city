import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { installFirstVertex, takeFirstVertex } from './first-vertex.js';

const glWith = (ext) => ({ calls: [], getExtension(name) { return name === 'WEBGL_provoking_vertex' && ext ? { FIRST_VERTEX_CONVENTION_WEBGL: 0x8e4d, provokingVertexWEBGL: (mode) => this.calls.push(mode) } : null; } });

test('flat values come from the first corner where the browser can do that, and nothing changes elsewhere', () => {
  const able = glWith(true), unable = glWith(false);
  assert.equal(takeFirstVertex(able), true);
  assert.deepEqual(able.calls, [0x8e4d]);
  assert.equal(takeFirstVertex(unable), false);
  assert.deepEqual(unable.calls, []);
  assert.equal(takeFirstVertex(null), false);
});

test('graphics that come back after a loss get the rule again', () => {
  const gl = glWith(true), heard = {};
  const state = installFirstVertex({ getContext: () => gl, domElement: { addEventListener: (name, run) => { heard[name] = run; } } });
  assert.equal(state.on, true);
  heard.webglcontextrestored();
  assert.equal(gl.calls.length, 2);
});

test('only values that every corner of a triangle shares are flat', () => {
  // The rule above moves a flat value from the last corner to the first. A new flat value must be the same in all three
  // corners, or it changes the picture: check that, then add it here.
  // (vLvCar and vLvPlan: the race number and stripes of one whole car, car-finish/livery.js)
  const known = ['vFcBuilding', 'vFcFrontage', 'vLvCar', 'vLvPlan', 'vSlSeed'];
  const found = new Set();
  const read = (dir) => {
    for (const f of readdirSync(new URL(dir, import.meta.url), { withFileTypes: true })) {
      if (f.isDirectory()) { if (f.name !== 'node_modules') read(dir + f.name + '/'); continue; }
      if (!/\.(js|mjs|ts)$/.test(f.name) || /\.spec-node\.mjs$/.test(f.name)) continue;
      for (const m of readFileSync(new URL(dir + f.name, import.meta.url), 'utf8').matchAll(/\bflat\s+(?:varying|in|out)\s+(?:(?:lowp|mediump|highp)\s+)?\w+\s+(\w+)\s*;/g)) found.add(m[1]);
    }
  };
  read('../');
  read('../../src/render/');
  assert.deepEqual([...found].sort(), known);
});
