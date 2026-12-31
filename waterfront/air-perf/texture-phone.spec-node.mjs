// The texture gate on a phone (capPx): which pictures go to the graphics chip small, which grow, and how many are open at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BoxGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { smallDataMaps } from '../load-time/data-maps.mjs';
import { forTurntable, texturesOf } from '../progress/turntable-car.mjs';
import { phase } from './ready.js';
import { afterAwake, installTextureGate, uploadKey, PHONE_BUSY_LANES, PHONE_EVICT_AFTER_MS, PHONE_OPEN_MB, PHONE_WAIT_MS } from './texture-gate.js';
// (what a picture that repeats needs. On a line of its own a change of the other import from three joins without a clash)
import { RepeatWrapping } from 'three';
import { pictureSides } from '../device-profile.mjs';
import { DECODE_LANES } from './texture-gate.js';

/** The first bytes of a PNG of this size: all the gate reads before it asks for a decode. */
const png = (w, h) => { const b = new Uint8Array(32); b.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]); new DataView(b.buffer).setUint32(16, w); new DataView(b.buffer).setUint32(20, h); return new Blob([b], { type: 'image/png' }); };

const PHONE = { evict: true, far: true, farM: 120, capPx: 512, dataPx: 256 };

/** hold: a decode waits until release() lets it end. worker: the browser has one. settings: the gate's, a phone's unless the test says otherwise. */
function openPhone(t, { hold = false, worker = false, settings = PHONE } = {}) {
  for (const [obj, names] of [
    [globalThis, ['window', 'document', 'ImageBitmap', 'createImageBitmap', 'requestAnimationFrame', 'Worker', '__fcBlobImages', '__fcTexSmall']],
    [Texture.prototype, ['needsUpdate', '__fcTextureGate']],
  ]) for (const key of names) {
    const old = Object.getOwnPropertyDescriptor(obj, key);
    t.after(() => { if (old) Object.defineProperty(obj, key, old); else delete obj[key]; });
  }
  const frames = [], uploads = [], onChip = new Map(); // (onChip: texture -> the size the chip has)
  const held = [], Bitmap = class { constructor(w, h) { this.width = w; this.height = h; } close() { this.width = this.height = 0; } };
  t.after(() => { hold = false; for (const end of held.splice(0)) end(); }); // (a decode that never ends keeps its timer, and the test's process, for a minute)
  let clock = 0, refused = null;
  t.mock.method(performance, 'now', () => clock);
  Object.assign(globalThis, {
    window: globalThis,
    document: { body: { classList: { contains: (key) => key === 'city-ready' } }, createElementNS() {}, createElement() {} },
    ImageBitmap: Bitmap,
    createImageBitmap: (source, o = {}) => new Promise((done, fail) => { if (refused) { refused.push(clock); fail(new Error('no memory for it')); return; } const end = () => done(new Bitmap(o.resizeWidth ?? 512, o.resizeHeight ?? 512)); if (hold) held.push(end); else end(); }),
    Worker: worker ? class { postMessage({ id, source, opts }) { made.push(opts.resizeWidth); page(source, opts).then((out) => this.onmessage({ data: { id, out } })); } } : undefined,
    requestAnimationFrame: (callback) => frames.push(callback),
  });
  const page = globalThis.createImageBitmap, made = []; // (made: the size of each picture that the worker was asked for)
  const known = new WeakMap();
  const renderer = {
    renderBufferDirect() {},
    // (as three does it: one upload for each version and set of settings, then onUpdate)
    initTexture(texture) {
      const key = `${uploadKey(texture)}|${texture.version}`;
      if (texture.version === 0 || known.get(texture.source) === key || texture.source.dataReady === false) return;
      known.set(texture.source, key);
      uploads.push([texture.name, texture.image.width]);
      onChip.set(texture, texture.image.width);
      texture.onUpdate?.(texture);
    },
  };
  const scene = new Scene(), camera = new PerspectiveCamera(60, 2, 0.1, 5000);
  phase.view = { scene, camera };
  t.after(() => { delete phase.view; });
  const stats = installTextureGate({ renderer, ...settings });
  for (const callback of frames.splice(0)) callback(clock); // (the menu is playable: from here every picture waits for its turn)
  return {
    scene, camera, uploads, stats, held, made,
    size: (texture) => onChip.get(texture) ?? 0,
    /** From now on no picture can be opened. -> the times at which one was asked for. */
    refuse: () => (refused = []),
    /** Ends the n oldest decodes. */
    async release(n) { for (const end of held.splice(0, n)) end(); await soon(); },
    /** A glTF map: decoded from its file, then marked for upload by the loader. */
    async map(name, side = 1024, options) {
      const texture = new Texture(await window.createImageBitmap(png(side, side), options));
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
/** After the promises and the file reads under way. */
const soon = async () => { for (let i = 0; i < 10; i++) await new Promise((done) => setImmediate(done)); };
const boxAt = (map, x) => { const mesh = new Mesh(new BoxGeometry(2, 2, 2), new MeshStandardMaterial({ map })); mesh.position.x = x; return mesh; };

test('a near picture goes up at 512, a far one at 128, and it grows when the player comes', async (t) => {
  const { scene, camera, map, run, size, uploads } = openPhone(t);
  const near = await map('near'), far = await map('far');
  assert.equal(near.image.width, 512, 'the 1024 px file is decoded at 512');
  scene.add(boxAt(near, 20), boxAt(far, 600));
  await run(8);
  assert.equal(size(near), 512);
  assert.equal(size(far), 128);
  assert.deepEqual(uploads.filter(([name]) => name === 'far'), [['far', 128]], 'its full size never went up');
  camera.position.x = 590;
  await run(3);
  assert.equal(size(far), 512);
});

test('a picture worn only by an empty instance set goes up small, grows with the first instance near, and then stays', async (t) => {
  const { scene, map, run, size, uploads } = openPhone(t);
  const picture = await map('hydrant');
  const set = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ map: picture }), 4);
  set.count = 0;
  scene.add(set);
  await run(8);
  assert.equal(size(picture), 128);
  const fill = (n) => { set.setMatrixAt(0, new Matrix4().makeTranslation(10, 0, 0)); set.instanceMatrix.needsUpdate = true; set.count = n; set.boundingSphere = null; if (n) set.computeBoundingSphere(); };
  fill(1);
  await run(3);
  assert.equal(size(picture), 512);
  const before = uploads.length;
  for (const n of [0, 1, 0, 1]) { fill(n); await run(2); }
  assert.equal(uploads.length, before, 'no new upload each time the player passes a hydrant');
});

test("a picture nothing in the scene wears (a shader's own uniform) goes up at 512", async (t) => {
  const { map, run, size, scene } = openPhone(t);
  const own = await map('own');
  scene.add(boxAt(await map('other'), 5));
  await run(8);
  assert.equal(size(own), 512);
});

test('while files are decoded, their full sizes and the open pictures stay under PHONE_OPEN_MB together', async (t) => {
  const { map, held, release, stats } = openPhone(t, { hold: true });
  const files = Array.from({ length: 12 }, (_, i) => map(`wall ${i}`, 2048)); // (16.8 MB each at full size, 1 MB as a 512 px copy)
  await soon();
  assert.equal(held.length, 3, 'a fourth would pass 64 MB');
  await release(1);
  assert.equal(held.length, 3, 'the next one starts when one ends');
  assert.equal(stats.open, 1);
  while (held.length) await release(held.length);
  assert.equal((await Promise.all(files)).length, 12, 'all of them come');
  assert.ok(stats.openPeakMB <= PHONE_OPEN_MB, `${stats.openPeakMB} MB`);
});

test("the pictures of a body the player waits for (the rider at the cab's door) go before a district's", async (t) => {
  const { map, held, release } = openPhone(t, { hold: true });
  for (let i = 0; i < 12; i++) map(`wall ${i}`, 2048);
  await soon();
  let ready = false;
  window.createImageBitmap(png(1024, 1024), { premultiplyAlpha: 'none', fcUrgent: true }).then(() => { ready = true; });
  await soon();
  await release(held.length); // (the walls under way: the next pictures start)
  await release(1);
  assert.equal(ready, true, 'first of the next ones, before nine walls that asked earlier');
});

// The car in the garage is drawn by a renderer of its own (progress/turntable-car.mjs, issue 793): no draw of the city ever asks for its pictures.
for (const [device, settings] of Object.entries({ 'a computer': { evict: true, far: true }, 'a computer at Low': { evict: true, far: true, halve: true }, 'a phone': PHONE })) {
  test(`a picture for a renderer of its own is left alone on ${device}, however late the rest of its model comes`, async (t) => {
    const { map, run, scene, uploads, stats } = openPhone(t, { settings });
    const own = async () => { const texture = new Texture(await window.createImageBitmap(png(2048, 2048), { premultiplyAlpha: 'none', fcElsewhere: true })); texture.needsUpdate = true; return texture; };
    const paint = await own(), again = paint.clone();
    assert.deepEqual([paint.version, again.version, stats.held], [1, 1, 0], 'it can be drawn at once');
    scene.add(boxAt(await map('wall', 2048), 5));
    await run(12);
    const last = await own();
    await run(12);
    assert.deepEqual([...new Set(uploads.map(([name]) => name))], ['wall'], 'the city’s renderer gets its own pictures only');
    for (const texture of [paint, again, last]) assert.ok(texture.version === 1 && texture.image.width > 0 && texture.source.dataReady, 'and the page does not close it');
    if (settings.capPx) assert.equal(stats.open, 2, 'it counts as open');
    paint.image.close(); last.image.close();
    assert.equal(stats.open, 0, 'until its own renderer has it');
  });
}

test('pictures for a renderer of its own are decoded before the city’s, and at Low at half their size, as those are', async (t) => {
  for (const [settings, side] of [[{ evict: true }, 512], [{ evict: true, halve: true }, 1024], [PHONE, 512]]) await t.test(JSON.stringify(settings), async (t) => {
    const { map, held, release } = openPhone(t, { hold: true, settings }); // (a decode of the full size gives 512 px here)
    const walls = Array.from({ length: 60 }, (_, i) => map(`wall ${i}`, 2048));
    await soon();
    let paint = null;
    window.createImageBitmap(png(2048, 2048), { premultiplyAlpha: 'none', fcUrgent: true, fcElsewhere: true }).then((picture) => { paint = picture; });
    await soon();
    await release(held.length); // (the walls under way)
    await release(1);
    assert.equal(paint?.width, side);
    while (held.length) await release(held.length);
    await Promise.all(walls);
  });
});

// (three reads pictures as <img> in the browsers of the second and third line, and the gate used to hold those as well)
const BROWSERS = {
  'Safari on an iPhone': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1',
  'another browser on an iPhone': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.0.0 Mobile/15E148 Safari/604.1',
  'an older Safari on a computer': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15',
};
/** The gate of this browser, and a car that the garage reads there: `read()`. */
function garageIn(t, userAgent) {
  for (const key of ['navigator', 'self']) { const old = Object.getOwnPropertyDescriptor(globalThis, key); t.after(() => { if (old) Object.defineProperty(globalThis, key, old); else delete globalThis[key]; }); }
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent } });
  globalThis.self = globalThis;
  const phone = /iPhone/.test(userAgent), page = openPhone(t, { settings: phone ? PHONE : { evict: true, far: true } });
  return {
    ...page,
    async read() {
      const loader = new GLTFLoader().register(forTurntable);
      if (phone) loader.register(smallDataMaps);
      const file = await readFile(new URL('../../public/models/waterfront-fleet/sedan.lod0.glb', import.meta.url));
      return (await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '')).scene;
    },
  };
}
for (const [browser, userAgent] of Object.entries(BROWSERS)) {
  test(`a car that the garage reads from its file can be drawn at once in ${browser}`, async (t) => {
    const { read, run, scene, uploads, stats } = garageIn(t, userAgent), pictures = texturesOf(await read());
    assert.equal(pictures.length, 3);
    for (const texture of pictures) assert.ok(texture.image instanceof ImageBitmap && texture.version === 1 && texture.flipY === false);
    scene.add(boxAt(new MeshStandardMaterial().map, 5));
    await run(12);
    assert.deepEqual([uploads, stats.held], [[], 0]);
    assert.ok(pictures.every((texture) => texture.image.width > 0));
  });

  test(`a car of which one picture cannot be read is no car for the garage in ${browser}`, async (t) => {
    const { read } = garageIn(t, userAgent), decode = globalThis.createImageBitmap, made = [];
    let asked = 0;
    globalThis.createImageBitmap = async (...a) => { if (++asked === 2) throw new Error('not a picture'); const one = await decode(...a); made.push(one); return one; };
    t.mock.method(console, 'error', () => {}); // (three names the picture)
    await assert.rejects(read(), /picture/);
    assert.deepEqual([asked, made.length], [3, 2]);
    assert.ok(made.every((one) => one.width === 0), 'the others are given back');
    assert.equal(texturesOf(await read()).length, 3, 'the next try');
  });
}

test('small files are decoded side by side', async (t) => {
  const { map, held } = openPhone(t, { hold: true });
  for (let i = 0; i < 12; i++) map(`sign ${i}`, 512);
  await soon();
  assert.ok(held.length > 4, `${held.length} at once`);
});

test('two decodes run even when the open pictures weigh too much: a model is placed when it has all of its own', async (t) => {
  const { map, held, release, stats } = openPhone(t, { hold: true });
  const model = Array.from({ length: 80 }, (_, i) => map(`part ${i}`, 512)); // (80 x 1 MB, none of them drawn yet)
  await soon();
  while (stats.open < 78) { assert.ok(held.length >= PHONE_BUSY_LANES, `${held.length} at ${stats.open} open`); await release(1); }
  assert.ok(stats.openMB > PHONE_OPEN_MB);
  await release(2);
  assert.equal((await Promise.all(model)).length, 80);
});

test('a picture is closed soon after its upload, and what it weighed is free again', async (t) => {
  const { scene, map, run, size, stats } = openPhone(t);
  const near = await map('near'), bitmap = near.image;
  assert.equal(stats.open, 1);
  scene.add(boxAt(near, 20));
  await run(8);
  assert.equal(size(near), 512);
  assert.equal(bitmap.width, 0, 'closed');
  assert.equal(stats.open, 0);
  assert.equal(stats.openMB, 0);
  assert.equal(stats.keepMs, PHONE_EVICT_AFTER_MS);
});

test('a picture that will not open a second time is asked for three times, a second apart, then nobody waits for it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { scene, map, run, stats, refuse } = openPhone(t);
  const wall = await map('wall', 512);
  scene.add(boxAt(wall, 5));
  await run(4);
  assert.equal(stats.evicted, 1, 'the chip has it, and it is closed');
  const told = [];
  t.mock.method(console, 'warn', (...words) => { told.push(words.join(' ')); });
  const asked = refuse(), other = wall.clone(); // (the same picture with other settings has to be sent again)
  other.wrapS = RepeatWrapping;
  other.needsUpdate = true;
  scene.add(boxAt(other, 8));
  phase.settling = true; // (the loading photo waits for every picture)
  t.after(() => { phase.settling = false; });
  for (let s = 0; s < 6; s++) { await run(1); t.mock.timers.tick(1000); }
  assert.equal(asked.length, 3, `asked at ${asked.slice(0, 9)}`);
  assert.ok(asked[2] - asked[0] >= 2000);
  assert.equal(stats.waiting, 0, 'the photo goes');
  assert.equal(stats.failed, 1);
  assert.deepEqual([told.length, /wall/.test(told[0])], [1, true], 'and somebody hears of it');
});

test('a decode that hangs gives its place to the next one; time while the phone slept does not count', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let late = 0;
  afterAwake(PHONE_WAIT_MS, () => { late++; });
  // (asleep: iOS stops the timers, and a timer that is overdue fires once when the page goes on)
  for (let s = 0; s < PHONE_WAIT_MS / 1000 - 5; s += 5) t.mock.timers.tick(5000);
  assert.equal(late, 0);
  t.mock.timers.tick(5000);
  assert.equal(late, 1);
  const stop = afterAwake(PHONE_WAIT_MS, () => { late++; });
  stop();
  t.mock.timers.tick(PHONE_WAIT_MS);
  assert.equal(late, 1, 'the decode came back in time');

  const { map, held } = openPhone(t, { hold: true });
  for (let i = 0; i < 6; i++) map(`wall ${i}`, 2048);
  await soon();
  assert.equal(held.length, 3);
  for (let i = 0; i < 12; i++) { t.mock.timers.tick(5000); await soon(); }
  assert.equal(held.length, 6, 'the three behind the stuck ones run');
});

// A computer with a small graphics chip has a limit too (issue 939), for the size of a picture only: its page is not short of memory. With a phone's
// thrift the rest of the city came in more slowly there: one minute into a ride 280 pictures were on the chip in place of 770, and places were missing.
const COMPUTER = { evict: true, far: true }, SMALL_CHIP = { ...COMPUTER, ...pictureSides({ level: 'medium' }) }, MODEL = { fcModel: true }; // (load-time/data-maps.mjs)

test("a computer's small graphics chip limits the size of the city's pictures, not how many are opened at once", async (t) => {
  const seen = {};
  for (const [name, settings, worker] of [['COMPUTER', COMPUTER], ['SMALL_CHIP', SMALL_CHIP], ['IN_WORKER', SMALL_CHIP, true]]) await t.test(name, async (t) => {
    const { map, held, release, stats, made } = openPhone(t, { hold: true, worker, settings });
    const walls = Array.from({ length: 80 }, (_, i) => map(`wall ${i}`, 2048, MODEL)), at = seen[name] = [];
    await soon();
    while (held.length) { at.push(held.length); await release(20); } // (none is drawn yet: all of them stay open)
    at.push(stats.open, stats.keepMs, (await Promise.all(walls)).length);
    assert.deepEqual(made, worker ? walls.map(() => 1024) : [], 'a browser makes a smaller picture of a model in the worker');
  });
  assert.equal(seen.COMPUTER[0], DECODE_LANES);
  assert.deepEqual([seen.SMALL_CHIP, seen.IN_WORKER], [seen.COMPUTER, seen.COMPUTER]);
});

test("on a computer's small graphics chip the same pictures go up as on a large one, in the same order", async (t) => {
  const seen = {};
  for (const [name, settings] of Object.entries({ COMPUTER, SMALL_CHIP })) await t.test(name, async (t) => {
    const { scene, camera, map, run, uploads } = openPhone(t, { settings: { ...settings, farM: 120 } });
    const at = async (key, x) => { const mesh = boxAt(await map(key, 2048, MODEL), x); mesh.geometry.computeBoundingSphere(); scene.add(mesh); }; // (three asks for the bounds with the first picture)
    await at('near', 20); await at('far', 600);
    const set = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ map: await map('hydrant', 2048, MODEL) }), 4);
    set.count = 0;
    scene.add(set);
    await map('own', 2048, MODEL);
    await run(12);
    camera.position.x = 590;
    await run(6);
    seen[name] = uploads;
  });
  assert.deepEqual(seen.COMPUTER, [['near', 512], ['far', 128], ['hydrant', 512], ['own', 512], ['far', 512], ['near', 128]]); // (a decode at the file's own size gives 512 px here)
  assert.deepEqual(seen.SMALL_CHIP, seen.COMPUTER.map(([key, side]) => [key, side * 2]));
});
