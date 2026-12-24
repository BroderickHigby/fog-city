import test from 'node:test';
import assert from 'node:assert/strict';
import { MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, Texture } from 'three';
import { installTextureGate, PLAY_FRAME_MS, stripBudgetMs, STRIP_FRAME_MS } from './texture-gate.js';
import { STRIP_PIXELS, uploadCostMs } from './strip-upload.mjs';

const ROWS = STRIP_PIXELS / 2048;

// The real gate and strip uploader on a stand-in renderer that records what reaches the GPU.
function openGate(t, { stripMs = PLAY_FRAME_MS + 1 } = {}) {
  for (const [obj, names] of [
    [globalThis, ['window', 'document', 'ImageBitmap', 'createImageBitmap', 'requestAnimationFrame', '__fcBlobImages', '__fcTexSmall']],
    [Texture.prototype, ['needsUpdate', '__fcTextureGate']],
  ]) for (const key of names) {
    const old = Object.getOwnPropertyDescriptor(obj, key);
    t.after(() => { if (old) Object.defineProperty(obj, key, old); else delete obj[key]; });
  }
  const frames = [], strips = [], inits = [];
  let clock = 0, skip = 0;
  t.mock.method(performance, 'now', () => clock);
  Object.assign(globalThis, {
    window: globalThis,
    document: { body: { classList: { contains: (key) => key === 'city-ready' } }, createElementNS() {}, createElement() {} },
    ImageBitmap: class { constructor(w = 2048, h = 2048) { this.width = w; this.height = h; } close() { this.width = this.height = 0; } },
    createImageBitmap: async () => new ImageBitmap(),
    requestAnimationFrame: (callback) => frames.push(callback),
  });
  const gl = { TEXTURE_2D: 1, UNPACK_SKIP_ROWS: 2, RGBA: 3, UNSIGNED_BYTE: 4, flush() {} };
  const renderer = {
    renderBufferDirect() {},
    initTexture(texture) { inits.push({ texture, pixels: texture.source.dataReady }); if (texture.source.dataReady) clock += 30; texture.onUpdate?.(texture); },
    getContext: () => gl,
    properties: { get: (texture) => ({ __webglTexture: texture }) },
    state: {
      bindTexture() {}, unbindTexture() {},
      pixelStorei(name, value) { if (name === gl.UNPACK_SKIP_ROWS) skip = value; },
      texSubImage2D(target, level, x, y, w, rows, format, type, image) { assert.equal(skip, y); strips.push({ y, rows, image }); clock += stripMs; },
    },
  };
  const stats = installTextureGate({ renderer, strips: true });
  return {
    stats, strips, inits,
    draw: (map) => renderer.renderBufferDirect({}, { isScene: true }, {}, new MeshStandardMaterial({ map }), {}, null),
    async frame() {
      clock += 16;
      for (const callback of frames.splice(0)) callback(clock);
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}
const picture = (w, h) => { const texture = new Texture(new ImageBitmap(w, h)); texture.needsUpdate = true; return texture; };

test('a large picture goes up a strip a frame, and its texture is marked only when every row is there', async (t) => {
  const gate = openGate(t), map = picture(2048, 2048 + 10);
  gate.draw(map);
  const count = Math.ceil((2048 + 10) / ROWS);
  for (let i = 1; i < count; i++) {
    await gate.frame();
    assert.equal(gate.strips.length, i);
    assert.equal(map.version, 0, 'no draw can use it yet');
  }
  await gate.frame();
  assert.ok(map.version > 0);
  assert.equal(gate.strips.reduce((n, s) => n + s.rows, 0), 2048 + 10);
  assert.deepEqual(gate.strips.map((s) => s.y), gate.strips.map((_, i) => i * ROWS));
  assert.deepEqual(gate.inits.map((x) => x.pixels), [false, false], 'three sent no pixels itself');
  assert.equal(gate.inits.at(-1).texture, map);
  assert.equal(map.source.dataReady, true);
  assert.equal(gate.stats.stripped, 1);
});

test('strips fill the frame budget and no more', async (t) => {
  const gate = openGate(t, { stripMs: 1 }), map = picture(2048, 2048);
  gate.draw(map);
  await gate.frame();
  assert.equal(gate.strips.length, PLAY_FRAME_MS);
});

test('strips that return at once are still counted by the GPU work they start', async (t) => {
  const gate = openGate(t, { stripMs: 0 }), map = picture(2048, 2048);
  map.colorSpace = SRGBColorSpace;
  gate.draw(map);
  await gate.frame();
  assert.equal(gate.strips.length, Math.ceil(PLAY_FRAME_MS / uploadCostMs(STRIP_PIXELS, true)));
  assert.equal(map.version, 0);
});

test('a picture closed halfway is dropped, and the next one goes up', async (t) => {
  const gate = openGate(t), gone = picture(2048, 2048), next = picture(2048, 1024);
  gate.draw(gone); gate.draw(next);
  await gate.frame(); await gate.frame();
  gone.image.close();
  for (let i = 0; i < 12; i++) await gate.frame();
  assert.equal(gone.version, 0);
  assert.ok(next.version > 0);
  assert.equal(gate.stats.waiting, 0);
});

test('a texture that changed its settings on the way gets its own whole upload', async (t) => {
  const gate = openGate(t), map = picture(2048, 2048);
  gate.draw(map);
  await gate.frame();
  map.wrapS = RepeatWrapping;
  for (let i = 0; i < 16; i++) await gate.frame();
  assert.ok(map.version > 0);
  assert.deepEqual(gate.inits.at(-1), { texture: map, pixels: true });
});

test('small pictures go up whole', async (t) => {
  const gate = openGate(t), map = picture(512, 512);
  gate.draw(map);
  await gate.frame();
  assert.ok(map.version > 0);
  assert.equal(gate.strips.length, 0);
});

test('a slow frame gives strips a share of its length, up to a limit', () => {
  assert.equal(stripBudgetMs(4, 16), 4);
  assert.equal(stripBudgetMs(4, 80), 12);
  assert.equal(stripBudgetMs(4, 500), STRIP_FRAME_MS);
});
