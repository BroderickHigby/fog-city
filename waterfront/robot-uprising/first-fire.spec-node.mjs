// The first explosion after the start. The three pictures of its fire are large, and like every picture of the page they wait in a queue for the
// graphics chip (air-perf/texture-gate.js). A picture that still waits draws nothing: a robot shot in the first seconds flew apart without any fire.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, MeshStandardMaterial, Scene, Texture, TextureLoader } from 'three';
import { installTextureGate, LAZY_AFTER_MS, PLAY_FRAME_MS } from '../air-perf/texture-gate.js';
import { createExplosions } from './explosions.js';

/** The page's own queue, with pictures that are decoded at once, no network and no chip. */
function page(t, { gate = true } = {}) {
  for (const [obj, names] of [[globalThis, ['window', 'document', 'ImageBitmap', 'createImageBitmap', 'requestAnimationFrame', '__fcBlobImages', '__fcTexSmall']], [Texture.prototype, ['needsUpdate', '__fcTextureGate']]]) for (const key of names) {
    const old = Object.getOwnPropertyDescriptor(obj, key);
    t.after(() => { if (old) Object.defineProperty(obj, key, old); else delete obj[key]; });
  }
  const frames = []; let clock = 0;
  t.mock.method(performance, 'now', () => clock);
  Object.assign(globalThis, {
    window: globalThis, document: { body: { classList: { contains: (key) => key === 'city-ready' } }, createElementNS() {}, createElement() {} },
    ImageBitmap: class { width = 2048; height = 1536; close() { this.width = this.height = 0; } }, createImageBitmap: async () => new ImageBitmap(), requestAnimationFrame: (callback) => frames.push(callback),
  });
  const picture = () => { const map = new Texture(new ImageBitmap()); map.needsUpdate = true; return map; };
  t.mock.method(TextureLoader.prototype, 'load', (url, loaded) => { queueMicrotask(() => loaded(picture())); return null; });
  // (one picture takes all the time that a frame has for them)
  const renderer = { renderBufferDirect() {}, initTexture() { clock += PLAY_FRAME_MS + 1; } };
  if (gate) installTextureGate({ renderer });
  return { renderer, picture, now: () => clock, async frame() { clock += 16; for (const cb of frames.splice(0)) cb(clock); await new Promise((r) => setImmediate(r)); } };
}
const fires = (group) => group.children.filter((m) => m.name.startsWith('uprising:boom-'));
/** Are all three pictures on the chip? */
const onChip = (group) => fires(group).length === 3 && fires(group).every((m) => m.material.uniforms.sheet.value?.version > 0);

test('a fire whose pictures still wait for the graphics chip is not called ready: the older fire stands in for it', async (t) => {
  const p = page(t), group = new Group(), booms = createExplosions(group, new Scene(), () => .5);
  await p.frame(); booms.fetch(p.renderer); await p.frame();
  let seen = 0;
  for (let n = 0; n < 400; n++) {
    booms.frame(1 / 60, null);
    if (booms.ready) assert.ok(onChip(group), `after ${n} frames it says "ready", and its pictures are not on the chip`);
    if (booms.ready) seen++;
    await p.frame();
  }
  assert.ok(seen > 0, 'its pictures never came');
});

test('they do not wait behind pictures of the city that nothing on the screen wears', async (t) => {
  const p = page(t), group = new Group(), booms = createExplosions(group, new Scene(), () => .5);
  await p.frame();
  const city = Array.from({ length: 40 }, () => new MeshStandardMaterial({ map: p.picture() }));
  await p.frame(); booms.fetch(p.renderer); await p.frame();
  const from = p.now(); let n = 0;
  while (!onChip(group) && n++ < 2000) { booms.frame(1 / 60, null); await p.frame(); }
  const took = p.now() - from;
  assert.ok(onChip(group) && took < LAZY_AFTER_MS / 4, `${Math.round(took)} ms`);
  assert.ok(city.some((m) => m.map.version === 0), 'the test has a queue');
});

test('an explosion that began with the older fire keeps it: the new one does not come up in the middle of it', async (t) => {
  const p = page(t), group = new Group(), booms = createExplosions(group, new Scene(), () => .5);
  await p.frame(); booms.fetch(p.renderer); await p.frame();
  assert.equal(booms.ready, false);
  const drawn = () => fires(group).reduce((n, m) => n + (m.visible && m.geometry.attributes.place.getW(0) > .01 ? m.geometry.instanceCount : 0), 0);
  booms.start(0, 0, -9);
  for (let n = 0; n < 60; n++) { booms.frame(1 / 60, null); assert.equal(drawn(), 0, `picture ${n}`); await p.frame(); }
  assert.equal(booms.ready, true);
  booms.start(3, 0, -9); booms.frame(1 / 60, null); assert.equal(drawn(), 1, 'the next one has the new fire');
});

test('a page without the queue has its fire as soon as the files are there', async (t) => {
  const p = page(t, { gate: false }), booms = createExplosions(new Group(), new Scene(), () => .5);
  assert.equal(booms.ready, false); booms.fetch(p.renderer); await p.frame(); assert.equal(booms.ready, true);
});
