import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebGLRenderer } from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { askFirst, forgetAnswers, keepAnswers } from './known-answers.mjs';
import { createReadyMade } from './ready-made.mjs';
import { chip, program } from './ready-made.test-chip.mjs';

/** A canvas whose graphics process is at work: a question of the page would wait. `prepare(gl)` runs before the work goes out. */
function atWork(prepare) {
  const stage = chip(), gl = new Proxy(stage.gl, { get: (o, name) => (typeof o[name] === 'string' && /^[a-z]/.test(name) ? () => {} : o[name]) }); // (what the chip does not play does nothing)
  prepare(gl);
  assert.deepEqual(stage.problems, [], 'nothing was on its way yet');
  const maker = createReadyMade({ gl, programs: [program('a')] });
  maker.step(); stage.link('a'); stage.done(); maker.step();
  assert.equal(maker.stats.drawn, 1);
  return { ...stage, gl, canvas: { style: {}, addEventListener() {}, removeEventListener() {}, getContext: () => gl } };
}
/** What waterfront/main.js and what it makes ask the canvas until the street stands. */
function start({ gl, canvas }) {
  const renderer = new WebGLRenderer({ canvas });
  renderer.extensions.has('WEBGL_multi_draw');
  const { capabilities } = renderer, known = { anisotropy: capabilities.getMaxAnisotropy(), samples: capabilities.samples, precision: capabilities.precision, chip: gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL) };
  forgetAnswers(gl);
  new KTX2Loader().detectSupport(renderer);
  gl.getExtension('EXT_disjoint_timer_query_webgl2'); // (wet-pavement/wet-pavement.js)
  assert.equal(capabilities.getMaxAnisotropy(), known.anisotropy);
  return known;
}

test('the start asks the graphics process nothing while it makes the programs, and has the right answers', () => {
  const stage = atWork((gl) => { assert.equal(askFirst(gl), true); keepAnswers(gl); });
  assert.deepEqual(start(stage), { anisotropy: 16, samples: 4, precision: 'highp', chip: 'a chip' });
  assert.deepEqual(stage.problems, []);
});

test('without that it would wait (so the test above sees a new question of three.js, too)', () => {
  const stage = atWork(() => {});
  start(stage);
  for (const name of ['VERSION', 'SAMPLES', 'VIEWPORT', 'HIGH_FLOAT', 'MAX_TEXTURE_MAX_ANISOTROPY_EXT', 'UNMASKED_RENDERER_WEBGL', 'WEBGL_multi_draw', 'WEBGL_compressed_texture_astc', 'EXT_disjoint_timer_query_webgl2']) assert.ok(stage.problems.some((p) => p.startsWith(name + ' ')), name);
});

test('once the game has its renderer the canvas answers for itself, and is as it was', () => {
  const { gl, problems, done } = atWork((gl) => { askFirst(gl); keepAnswers(gl); });
  assert.deepEqual(gl.getParameter(gl.VIEWPORT), [0, 0, 300, 150]);
  assert.equal(gl.getParameter(gl.ACTIVE_TEXTURE), 0x84c0, 'what nobody kept is asked as ever');
  assert.deepEqual(problems, []);
  forgetAnswers(gl);
  assert.deepEqual(Object.keys(gl), []);
  gl.getParameter(gl.VIEWPORT);
  assert.equal(problems.length, 1);
  done();
});

test('a browser that lacks an extension', () => {
  const { gl } = chip(), without = (...missing) => new Proxy(gl, { get: (o, name) => (name === 'getExtension' ? (what) => (missing.includes(what) ? null : o.getExtension(what)) : o[name]) });
  assert.equal(askFirst(without('EXT_disjoint_timer_query_webgl2')), true);
  assert.equal(askFirst(without('KHR_parallel_shader_compile')), false, 'nobody would hear when a program is linked');
  keepAnswers(without('EXT_texture_filter_anisotropic', 'WEBGL_debug_renderer_info'));
  assert.equal(gl.getParameter(gl.SAMPLES), 4);
});
