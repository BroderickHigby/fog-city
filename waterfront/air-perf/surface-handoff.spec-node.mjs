import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Mesh, MeshStandardMaterial, Scene, Texture, TextureLoader } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadSurfaceTextures } from '../../src/render/surface-textures.ts';
import { useDeckMaps } from '../deck-surfaces/index.js';
import { upgradeCabMaps } from '../load-time/cab-detail.js';
import { vehicleFamilyFar } from '../family-models.js';
import { createFieldViews } from '../race/field-game.js';
import { loadRoadPaintTextures } from '../city-surfaces/road-paint.js';
import { installTextureGate, PLAY_FRAME_MS, waitForSurfaceMaps } from './texture-gate.js';

// Exercise the real upload queue with decoded 1K pictures, without a network or GPU.
function openCity(t) {
  for (const [obj, names] of [
    [globalThis, ['window', 'document', 'ImageBitmap', 'createImageBitmap', 'requestAnimationFrame', '__fcBlobImages', '__fcTexSmall']],
    [Texture.prototype, ['needsUpdate', '__fcTextureGate']],
  ]) for (const key of names) {
    const old = Object.getOwnPropertyDescriptor(obj, key);
    t.after(() => { if (old) Object.defineProperty(obj, key, old); else delete obj[key]; });
  }
  const frames = [];
  let clock = 0;
  t.mock.method(performance, 'now', () => clock);
  Object.assign(globalThis, {
    window: globalThis,
    document: { body: { classList: { contains: key => key === 'city-ready' } }, createElementNS() {}, createElement() {} },
    ImageBitmap: class { width = 1024; height = 1024; close() { this.width = this.height = 0; } },
    createImageBitmap: async () => new ImageBitmap(),
    requestAnimationFrame: callback => frames.push(callback),
  });
  t.mock.method(TextureLoader.prototype, 'load', (url, loaded) => {
    const map = new Texture(new ImageBitmap());
    queueMicrotask(() => { map.needsUpdate = true; loaded(map); });
    return map;
  });
  // Spend the frame budget on one upload so each intermediate state is observable.
  const renderer = { renderBufferDirect() {}, initTexture() { clock += PLAY_FRAME_MS + 1; } };
  const stats = installTextureGate({ renderer });
  return {
    stats,
    draw: material => renderer.renderBufferDirect({}, { isScene: true }, {}, material, {}, null),
    async frame() {
      clock += 16; // Stay within the idle queue delay. Only requested scans should advance.
      for (const cb of frames.splice(0)) cb(clock);
      await new Promise(resolve => setImmediate(resolve));
    },
  };
}

function scan(material) {
  const shader = { uniforms: {}, fragmentShader: '' };
  material.onBeforeCompile(shader, {});
  return ['fcSurfaceAlbedo', 'fcSurfaceNormal', 'fcSurfaceOrm'].map(key => shader.uniforms[key]?.value);
}

test('streamed road, ground and Ferry deck keep their base appearance until each scan is drawable', async t => {
  const { stats, draw, frame } = openCity(t);
  const materials = Object.fromEntries(['road', 'roadUv', 'freewayUv', 'ground'].map(key => [key, new MeshStandardMaterial()]));
  const deck = new MeshStandardMaterial({ color: 0x989694 });
  const tint = deck.color.clone();
  await frame();
  for (const material of [...Object.values(materials), deck]) draw(material);
  const calls = [];
  const load = () => loadSurfaceTextures(materials, async () => new Uint8Array([1]), {
    waitForMaps: waitForSurfaceMaps, onAsphaltAlbedo: texture => calls.push(texture.version),
  });
  const city = load();
  useDeckMaps(deck, 'concrete');
  await frame();
  assert.equal(stats.held, 9);
  assert.deepEqual(calls, [], 'crosswalks must not sample an empty albedo');
  assert.equal(deck.map, null);
  assert.deepEqual(deck.color, tint);
  for (let i = 0; i < 20; i++) {
    for (const material of [...Object.values(materials), deck]) {
      const maps = material === deck ? [deck.map, deck.normalMap, deck.roughnessMap] : scan(material);
      assert.ok(maps.every(m => !m) || maps.every(m => m?.version > 0), 'no partial or version-zero set');
      draw(material);
    }
    if (!deck.map) assert.deepEqual(deck.color, tint);
    if (deck.map && city.state === 'ready') break;
    await frame();
  }
  assert.ok(deck.map?.version > 0 && deck.aoMap === deck.roughnessMap);
  for (const material of Object.values(materials)) assert.ok(scan(material).every(m => m?.version > 0));
  assert.equal(calls.length, 1);
  assert.ok(calls[0] > 0);
  city.dispose();
  const abandoned = load();
  await frame();
  abandoned.dispose();
  for (let i = 0; i < 10; i++) await frame();
  assert.equal((await abandoned.ready).disposed, true);
  assert.equal(calls.length, 1);
  for (const material of Object.values(materials)) assert.ok(scan(material).every(m => !m));
});

test('a picture closed while queued fails the handoff instead of enabling a blank map', async t => {
  const { frame } = openCity(t);
  await frame();
  const map = new Texture(new ImageBitmap());
  map.needsUpdate = true;
  const ready = waitForSurfaceMaps([map]);
  map.image.close();
  await frame();
  assert.equal(await ready, false);
  assert.equal(map.version, 0);
});

test('the racing sedan keeps a drawable body alongside its wheels through both upgrades', async t => {
  const { stats, draw, frame } = openCity(t);
  await frame();
  function car(tier) {
    const scene = new Group(), paint = new MeshStandardMaterial({ name: 'paint' });
    if (tier !== 'far') for (const slot of ['map', 'normalMap', 'roughnessMap']) {
      paint[slot] = new Texture(new ImageBitmap());
      paint[slot].needsUpdate = true;
    }
    const shell = new Mesh(undefined, paint);
    shell.name = tier;
    scene.add(shell, new Mesh(undefined, new MeshStandardMaterial({ name: 'alloy' })));
    return { scene };
  }
  const mid = Promise.withResolvers(), near = Promise.withResolvers();
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async url =>
    url.endsWith('.lod2.glb') ? car('far') : url.endsWith('.lod0.glb') ? near.promise : mid.promise);
  await vehicleFamilyFar('sedan');
  const scene = new Scene(), field = createFieldViews({ scene });
  const entry = { name: 'Lark', model: 'sedan', paint: '#ef8a23' };
  const pose = { x: 0, y: 0, z: 14, heading: 0 };
  function check(expected) {
    pose.x++;
    field.frame(1 / 60, [{ key: 'race:lark', entry, pose }], { x: 0, z: 0 });
    const shown = scene.children.filter(o => o.visible && !o.isSprite);
    assert.equal(shown.length, 1);
    assert.equal(shown[0].position.x, pose.x);
    const parts = [];
    shown[0].traverseVisible(o => {
      if (!o.isMesh) return;
      draw(o.material);
      parts.push(o.material.name === 'paint' ? o.name : o.material.name);
    });
    assert.equal(stats.skippedDraws, 0, 'the texture gate must never skip the paint');
    assert.deepEqual(parts, [expected, 'alloy']);
  }
  check('far');
  for (const [pending, before, after] of [[mid, 'far', 'mid'], [near, 'mid', 'near']]) {
    pending.resolve(car(after));
    await new Promise(resolve => setImmediate(resolve));
    check(before);
    for (let i = 1; i <= 3; i++) {
      await frame();
      check(i < 3 ? before : after);
    }
  }
  assert.equal(stats.uploaded, 6);
  assert.ok(field.info()[0].loaded && !field.info()[0].gridBody);
});

test('the opening cab keeps its wheel map until the real upload queue releases its replacement', async t => {
  const { stats, draw, frame } = openCity(t);
  await frame();
  const mip = new Texture();
  mip.name = 'whl_orm';
  const wheel = new MeshStandardMaterial({ metalnessMap: mip, roughnessMap: mip, aoMap: mip });
  const loading = upgradeCabMaps(new Mesh(undefined, wheel), { whl_orm: 'wheel.webp' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(stats.held, 1);
  assert.equal(wheel.roughnessMap, mip);
  draw(wheel);
  await frame();
  await loading;
  assert.equal(stats.uploaded, 1);
  assert.ok(wheel.roughnessMap !== mip && wheel.roughnessMap.version > 0);
  assert.equal(wheel.roughnessMap, wheel.metalnessMap);
  assert.equal(wheel.roughnessMap, wheel.aoMap);
  draw(wheel);
  assert.equal(stats.skippedDraws, 0);
});

// Lane paint multiplies its colour by a paint film kept in the shader's own uniforms: no mesh slot asks
// the gate for it. `ready` turning 1 while a film was still held drew the paint black (crosswalks at a cold start).
const paintMaps = paint => [paint.film, paint.normal, paint.orm, paint.busLane].map(uniform => uniform.value);

test('worn road paint stays plain while the gate holds its four maps, then turns on with all of them drawable', async t => {
  const { stats, frame } = openCity(t);
  await frame();
  const paint = loadRoadPaintTextures();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(paintMaps(paint).length, 4);
  assert.ok(paintMaps(paint).every(map => map?.isTexture), 'all four files arrived');
  assert.equal(stats.held, 4);
  assert.ok(paintMaps(paint).every(map => map.version === 0), 'held: none is drawable yet');
  assert.equal(paint.ready.value, 0, 'held maps must not switch the worn paint on');
  let released = false;
  for (let i = 0; i < 20 && !released; i++) {
    await frame();
    const drawable = paintMaps(paint).filter(map => map.version > 0).length;
    // One upload a frame here: every in-between state is seen, and none of them is ready.
    if (drawable < 4) assert.equal(paint.ready.value, 0, `${drawable} of 4 maps drawable`);
    released = paint.ready.value === 1;
  }
  assert.ok(released, 'released: the worn paint turns on');
  assert.ok(paintMaps(paint).every(map => map.version > 0));
  assert.equal(stats.uploaded, 4);
});

test('worn road paint stays plain when a file is missing or a held picture is lost', async t => {
  const { frame } = openCity(t);
  await frame();
  const warn = t.mock.method(console, 'warn', () => {});
  const load = TextureLoader.prototype.load;
  t.mock.method(TextureLoader.prototype, 'load', function (url, loaded, progress, failed) {
    if (url.endsWith('road-paint_orm.webp')) { queueMicrotask(() => failed(new Error('404'))); return new Texture(); }
    return load.call(this, url, loaded, progress, failed);
  });
  const missing = loadRoadPaintTextures();
  for (let i = 0; i < 12; i++) await frame();
  assert.equal(missing.orm.value, null);
  assert.equal(missing.ready.value, 0, 'missing file: plain paint');
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /road-paint_orm\.webp did not load; paint stays plain/);

  // A picture closed while it waits never becomes drawable: the handoff fails and the paint stays plain.
  TextureLoader.prototype.load.mock.restore();
  const lost = loadRoadPaintTextures();
  await new Promise(resolve => setImmediate(resolve));
  lost.normal.value.image.close();
  for (let i = 0; i < 12; i++) await frame();
  assert.equal(lost.normal.value.version, 0);
  assert.equal(lost.ready.value, 0, 'lost picture: plain paint');
  assert.equal(warn.mock.callCount(), 2);
  assert.match(warn.mock.calls[1].arguments[0], /paint film not drawable; paint stays plain/);
});

test('worn road paint turns on as soon as its files load when the gate is off', async t => {
  for (const key of ['document']) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => { if (old) Object.defineProperty(globalThis, key, old); else delete globalThis[key]; });
  }
  globalThis.document = {};
  assert.equal(Texture.prototype.__fcTextureGate, undefined, 'no gate installed');
  t.mock.method(TextureLoader.prototype, 'load', (url, loaded) => {
    const map = new Texture({ width: 4, height: 4 });
    queueMicrotask(() => { map.needsUpdate = true; loaded(map); });
    return map;
  });
  const paint = loadRoadPaintTextures();
  assert.equal(paint.ready.value, 0);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(paintMaps(paint).every(map => map.version > 0));
  assert.equal(paint.ready.value, 1);
});
