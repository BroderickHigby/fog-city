// The texture gate on a computer: how many decoded pictures are open while the city loads (2026-12-29: 870 MB at once at Low, when the
// page is largest). At Low a model's large picture is made once, at half its size and away from the main thread, and it is closed when
// the graphics chip has it, like every other picture. (Until then each was decoded twice, 16.8 MB and then 4.2 MB, the small one stayed
// open for as long as the game ran, and it went up at that size for a wall a mile away too.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, Texture } from 'three';
import { phase } from './ready.js';
import { EVICT_AFTER_MS, FAR_M, LAZY_AFTER_MS, MANY_OPEN_MB, WORKER_WAIT_MS, imageSizeFromBytes, installTextureGate, uploadKey } from './texture-gate.js';

/** The first bytes of a PNG of this size: all that the gate and the stand-in decoder read. */
const png = (side) => { const b = new Uint8Array(32); b.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]); new DataView(b.buffer).setUint32(16, side); new DataView(b.buffer).setUint32(20, side); return new Blob([b], { type: 'image/png' }); };
/** How GLTFLoader asks for a picture of a model (load-time/data-maps.mjs modelMaps names it). */
const MODEL = { premultiplyAlpha: 'none', colorSpaceConversion: 'none', fcModel: true };

/** worker: 'works', 'fails' (it answers without a picture), 'late' (only when the test says answer()) or 'none' (the browser has no Worker). */
function openStreet(t, { settings = {}, worker = 'works', playable = true } = {}) {
  for (const [obj, names] of [
    [globalThis, ['window', 'document', 'ImageBitmap', 'createImageBitmap', 'requestAnimationFrame', 'Worker']],
    [Texture.prototype, ['needsUpdate', '__fcTextureGate']],
  ]) for (const key of names) {
    const old = Object.getOwnPropertyDescriptor(obj, key);
    t.after(() => { if (old) Object.defineProperty(obj, key, old); else delete obj[key]; });
  }
  const frames = [], uploads = [], known = new WeakMap(), onChip = new Map(), here = [], there = [], open = new Set(), unsent = [];
  const Bitmap = class { constructor(w, h) { this.width = w; this.height = h; open.add(this); } close() { this.width = this.height = 0; open.delete(this); } };
  let clock = 0, ready = playable;
  t.mock.method(performance, 'now', () => clock);
  /** What the browser does with a picture's file (or with a picture): `list` gets the size it makes and the size it has to open for that. */
  const decode = (list) => async (source, o = {}) => {
    const [w, h] = source instanceof Blob ? imageSizeFromBytes(new Uint8Array(await source.arrayBuffer())) : [source.width, source.height];
    const made = new Bitmap(o.resizeWidth ?? w, o.resizeHeight ?? h);
    list.push({ made: made.width, options: o, file: source instanceof Blob });
    return made;
  };
  Object.assign(globalThis, {
    window: globalThis,
    document: { body: { classList: { contains: (key) => ready && key === 'city-ready' } }, createElementNS() {}, createElement() {} },
    ImageBitmap: Bitmap,
    createImageBitmap: decode(here),
    requestAnimationFrame: (callback) => frames.push(callback),
    Worker: worker === 'none' ? undefined : class {
      postMessage({ id, source, opts }) {
        if (worker === 'fails') return void setImmediate(() => this.onmessage({ data: { id, out: null } }));
        const send = () => decode(there)(source, opts).then((out) => this.onmessage({ data: { id, out } }));
        if (worker === 'late') unsent.push(send); else send();
      }
    },
  });
  const renderer = {
    renderBufferDirect() {},
    // (as three does it: one upload for each version and set of settings, then onUpdate)
    initTexture(texture) {
      const key = `${uploadKey(texture)}|${texture.version}`;
      if (texture.version === 0 || known.get(texture.source) === key || texture.source.dataReady === false) return;
      known.set(texture.source, key);
      assert.ok(texture.image instanceof Bitmap && texture.image.width > 0, `${texture.name} goes up from an open picture`);
      uploads.push([texture.name, texture.image.width]);
      onChip.set(texture, texture.image.width);
      texture.onUpdate?.(texture);
    },
  };
  const scene = new Scene(), camera = new PerspectiveCamera(60, 2, 0.1, 9000);
  phase.view = { scene, camera };
  t.after(() => { delete phase.view; });
  const stats = installTextureGate({ renderer, evict: true, far: true, halve: true, ...settings });
  for (const callback of frames.splice(0)) callback(clock);
  return {
    scene, camera, stats, uploads, here, there, open,
    size: (texture) => onChip.get(texture) ?? 0,
    begin() { ready = true; },
    answer: () => Promise.all(unsent.splice(0).map((send) => send())),
    /** A picture of a model: decoded from its file, then marked for upload by the loader. */
    async map(name, side = 2048, options = MODEL) {
      const texture = new Texture(await window.createImageBitmap(png(side), options));
      texture.name = name;
      texture.needsUpdate = true;
      return texture;
    },
    async run(seconds) {
      for (let i = 0; i < seconds * 20; i++) {
        clock += 50;
        scene.updateMatrixWorld(); camera.updateMatrixWorld();
        for (const callback of frames.splice(0)) callback(clock);
        await new Promise((done) => setImmediate(done));
      }
    },
  };
}
/** Seconds until a picture that no draw asks for is on the graphics chip, and until it is closed after that. */
const UP = LAZY_AFTER_MS / 1000 + 1, CLOSED = EVICT_AFTER_MS / 1000 + 1;
/** (three knows an object's bounds from its first draw on) */
const boxAt = (map, x) => { const mesh = new Mesh(new BoxGeometry(2, 2, 2), new MeshStandardMaterial({ map })); mesh.position.x = x; mesh.geometry.computeBoundingSphere(); return mesh; };

test('a large picture of a model is decoded once, at half its size, by the worker', async (t) => {
  const { map, here, there, scene, run, size } = openStreet(t);
  const wall = await map('wall'), sign = await map('sign', 1024);
  scene.add(boxAt(wall, 20), boxAt(sign, 30));
  await run(UP);
  assert.deepEqual(there.map((d) => [d.made, d.file]), [[1024, true]], 'the wall, from its file');
  assert.deepEqual(here.map((d) => d.made), [1024], 'the sign is under 2048 px: as it is. Nothing opened the wall at its full size');
  assert.deepEqual([size(wall), size(sign)], [1024, 1024]);
  const { premultiplyAlpha, colorSpaceConversion } = there[0].options;
  assert.deepEqual([premultiplyAlpha, colorSpaceConversion], ['none', 'none'], 'with the options of the loader: the same pixels as before');
});

test('it is closed when the graphics chip has it, and comes back at that size when a texture needs it again', async (t) => {
  const { map, scene, run, size, open, uploads } = openStreet(t);
  const wall = await map('wall');
  scene.add(boxAt(wall, 20));
  await run(UP);
  assert.deepEqual([size(wall), open.size], [1024, 1]);
  await run(CLOSED);
  assert.equal(open.size, 0, 'no picture stays open');
  const other = wall.clone(); // (another way to read the same picture: a second copy on the chip)
  other.name = 'other'; other.wrapS = 1000; other.needsUpdate = true;
  scene.add(boxAt(other, 25));
  await run(UP);
  assert.equal(size(other), 1024);
  assert.deepEqual(uploads, [['wall', 1024], ['other', 1024]]);
  await run(CLOSED);
  assert.equal(open.size, 0);
});

test('far away it goes up small, and grows when the player comes', async (t) => {
  const { map, scene, camera, run, size, uploads } = openStreet(t);
  const wall = await map('wall');
  scene.add(boxAt(wall, FAR_M * 2));
  await run(UP);
  assert.deepEqual(uploads, [['wall', 256]]);
  camera.position.x = FAR_M * 2 - 20;
  await run(3);
  assert.equal(size(wall), 1024);
});

test('a picture of 4096 px is halved once, not again for each texture that takes it', async (t) => {
  const { map, scene, run, size } = openStreet(t);
  const ground = await map('ground', 4096);
  scene.add(boxAt(ground, 20));
  await run(UP);
  assert.equal(size(ground), 2048);
  const other = ground.clone();
  other.name = 'other'; other.wrapS = 1000; other.needsUpdate = true;
  scene.add(boxAt(other, 25));
  await run(UP);
  assert.equal(size(other), 2048);
});

test('the pictures of the start keep their size; from the first drive on the next ones are halved', async (t) => {
  const { map, here, there, scene, run, begin, size } = openStreet(t, { playable: false });
  const tower = await map('tower');
  scene.add(boxAt(tower, 20));
  await run(1);
  assert.deepEqual([here.map((d) => d.made), there.length, tower.image.width], [[2048], 0, 2048]);
  begin();
  await run(1);
  const wall = await map('wall');
  scene.add(boxAt(wall, 20));
  await run(UP);
  assert.equal(size(wall), 1024);
  assert.equal(here.length, 1);
});

for (const worker of ['fails', 'none']) test(`the page makes it, at half its size too, when the worker ${worker === 'none' ? 'is not there' : 'cannot'}`, async (t) => {
  const { map, here, there, scene, run, open, size } = openStreet(t, { worker });
  const wall = await map('wall');
  scene.add(boxAt(wall, 20));
  await run(UP);
  assert.deepEqual([size(wall), there.length], [1024, 0]);
  assert.deepEqual(here.map((d) => [d.made, d.file]), [[1024, true]]);
  await run(CLOSED);
  assert.equal(open.size, 0);
});

test('a worker that does not answer: the page makes the picture after a while, and a late answer is closed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { map, here, there, scene, run, open, size, answer } = openStreet(t, { worker: 'late' });
  const asked = map('wall');
  await run(1);
  assert.equal(here.length, 0);
  for (let ms = 0; ms < WORKER_WAIT_MS; ms += 1000) t.mock.timers.tick(1000);
  const wall = await asked;
  scene.add(boxAt(wall, 20));
  await run(UP);
  assert.deepEqual([size(wall), here.map((d) => [d.made, d.file])], [1024, [[1024, true]]]);
  await answer();
  await run(CLOSED);
  assert.deepEqual([there.length, open.size], [1, 0]);
});

test('above Low it keeps its full size, and only its small far copy is made by the worker', async (t) => {
  const { map, here, there, scene, run, size, uploads } = openStreet(t, { settings: { halve: false } });
  const wall = await map('wall'), hill = await map('hill');
  scene.add(boxAt(wall, 20), boxAt(hill, FAR_M * 2));
  await run(UP);
  assert.equal(size(wall), 2048);
  assert.deepEqual(uploads.filter(([name]) => name === 'hill'), [['hill', 512]]);
  assert.deepEqual([here.map((d) => d.made), there.map((d) => [d.made, d.options.resizeQuality])], [[2048, 2048], [[512, 'high']]]);
});

test('while many pictures are open, one is closed as soon as the graphics chip has it', async (t) => {
  const { map, scene, run, open, stats } = openStreet(t, { settings: { halve: false } });
  const alone = await map('alone', 1024);
  scene.add(boxAt(alone, 20));
  await run(UP);
  assert.equal(open.size, 1, 'one alone stays open for a while: a copy of its texture may need it');
  await run(CLOSED);
  const model = await Promise.all(Array.from({ length: 40 }, () => window.createImageBitmap(png(1024), MODEL))); // (of a model that is still being read)
  assert.ok(stats.openMB > MANY_OPEN_MB, `${stats.openMB} MB`);
  scene.add(boxAt(await map('wall', 1024), 20));
  await run(UP);
  assert.equal(open.size, 40, 'the wall is closed');
  for (const one of model) one.close();
  assert.deepEqual([stats.open, stats.openMB], [0, 0]);
  scene.add(boxAt(await map('sign', 1024), 20));
  await run(UP);
  assert.equal(open.size, 1, 'and now one stays open again');
});
