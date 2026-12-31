// A computer keeps the numbers of its shapes as they are: what lets them go or sleep on a phone or tablet (geometry-release.js) is not there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';

const store = new Map();
Object.assign(globalThis, {
  window: globalThis,
  location: { search: '?shaderGate=0&texGate=0&shadowProxy=0&hiddenSkip=0', pathname: '/', hash: '' },
  history: { state: null, replaceState(state) { this.state = state; } },
  localStorage: { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: (key) => store.delete(key) },
  document: { hidden: false, body: { classList: { contains: (name) => name === 'city-ready' || name === 'city-shown' } }, addEventListener() {}, createElement: () => ({ getContext: () => null }), createElementNS: () => ({}) },
  devicePixelRatio: 2, innerWidth: 1512, innerHeight: 860, MessageChannel: undefined,
  requestAnimationFrame() {},
});
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15', maxTouchPoints: 0, hardwareConcurrency: 12 } });
const { installAirPerf } = await import('./governor.js');
const { pageQuality } = await import('../load-time/quality.js');
const { dropGeometry } = await import('../../src/render/drop-geometry.ts');

test('a computer lets no list of a shape go, shortens none and packs none', () => {
  assert.equal(pageQuality.handheld, false);
  const { setAttribute, setIndex } = T.BufferGeometry.prototype, uploaded = T.BufferAttribute.prototype.onUploadCallback, gl = {};
  installAirPerf({ renderer: { getPixelRatio: () => 2, getSize: (to) => to.set(1512, 860), setDrawingBufferSize() {}, getContext: () => gl }, look: { settings: { msaa: 0, ao: {} }, setLevel() {} } });
  assert.deepEqual(Object.keys(gl), [], 'the graphics context is untouched');
  assert.equal(T.BufferGeometry.prototype.setAttribute, setAttribute); assert.equal(T.BufferGeometry.prototype.setIndex, setIndex);
  assert.equal(T.BufferAttribute.prototype.onUploadCallback, uploaded);
  const g = new T.BoxGeometry(), { position, normal, uv } = g.attributes, lists = [position, normal, uv, g.index].map((a) => a.array);
  assert.equal(position.fcForChip, undefined, 'three.js uploads `array`, as always');
  dropGeometry(g);
  assert.deepEqual([position, normal, uv, g.index].map((a) => a.array), lists, 'a shape that goes for good is disposed of, as always');
});

test('the shaders that ask for the color of a corner have the text for a computer that its list of ready-made programs has', async () => {
  const { installRinconPaving } = await import('../city/rincon-paving.js'), { useDeckMaps } = await import('../deck-surfaces/index.js');
  const listed = new Set(JSON.parse(readFileSync(new URL('../load-time/programs.json', import.meta.url), 'utf8')).lines);
  const paving = new T.MeshStandardMaterial(), deck = new T.MeshStandardMaterial({ vertexColors: true });
  installRinconPaving(paving, true); useDeckMaps(deck, 'asphalt', { skipColor: [.167, .183, .202] });
  for (const material of [paving, deck]) {
    const { vertexShader, fragmentShader } = T.ShaderLib.standard, shader = { uniforms: {}, vertexShader, fragmentShader };
    material.onBeforeCompile(shader, {});
    const asks = shader.fragmentShader.split('\n').filter((line) => line.includes('abs(vColor'));
    assert.equal(asks.length, 1); assert.ok(listed.has(asks[0]), `not in the list: ${asks[0]}`);
  }
});
