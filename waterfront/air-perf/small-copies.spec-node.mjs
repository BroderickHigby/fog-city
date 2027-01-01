// The texture gate and the small copies that come with the start (load-time/small-pictures.mjs): each is worn at once, asks
// once for its whole file, and changes for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BoxGeometry, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, SRGBColorSpace, Texture } from 'three';
import { phase } from './ready.js';
import { imageSizeFromBytes, installTextureGate, PHONE_OPEN_MB, uploadKey } from './texture-gate.js';

/** The first bytes of a PNG of this size: the stand-in decoder reads its size from them. */
const png = (side) => { const b = new Uint8Array(32); b.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]); new DataView(b.buffer).setUint32(16, side); new DataView(b.buffer).setUint32(20, side); return new Blob([b], { type: 'image/png' }); };

/** settings: the gate's. */
function openStreet(t, { playable = true, limit = 16384, ...settings } = {}) {
  for (const [obj, names] of [
    [globalThis, ['window', 'document', 'HTMLImageElement', 'ImageBitmap', 'createImageBitmap', 'requestAnimationFrame', '__fcBlobImages', '__fcTexSmall', '__fcFullLater']],
    [Texture.prototype, ['needsUpdate', '__fcTextureGate']],
  ]) for (const key of names) {
    const old = Object.getOwnPropertyDescriptor(obj, key);
    t.after(() => { if (old) Object.defineProperty(obj, key, old); else delete obj[key]; });
  }
  const frames = [], asked = [], broken = new Set(), known = new WeakMap(), sizes = new Map(); // (sizes: texture -> every size that went up)
  let clock = 0, decoding = 0, most = 0; // (MB of the files that are decoded at the same time, at their full size)
  t.mock.method(performance, 'now', () => clock);
  const Bitmap = class { constructor(w, h) { this.width = w; this.height = h; } close() { this.width = this.height = 0; } };
  Object.assign(globalThis, {
    window: globalThis,
    document: { body: { classList: { contains: (key) => playable && key === 'city-ready' } }, createElementNS() {}, createElement() {} },
    HTMLImageElement: class { constructor(side, blob) { this.complete = true; this.naturalWidth = this.naturalHeight = this.width = this.height = side; this.__fcBlob = blob; } },
    ImageBitmap: Bitmap,
    createImageBitmap: async (blob, o = {}) => {
      if (broken.has(blob)) throw new Error('the browser cannot decode it');
      const [w, h] = imageSizeFromBytes(new Uint8Array(await blob.arrayBuffer())), MB = w * h * 4 / 1e6;
      most = Math.max(most, decoding += MB);
      for (let i = 0; i < 3; i++) await new Promise((done) => setImmediate(done));
      decoding -= MB;
      return new Bitmap(o.resizeWidth ?? w, o.resizeHeight ?? h);
    },
    requestAnimationFrame: (callback) => frames.push(callback),
  });
  const capabilities = { maxTextureSize: limit }; // (three makes any larger picture smaller on its way: main.js sets this on a phone)
  const initTexture = (texture) => { // (as three does it: one upload for each version and set of settings, then onUpdate)
    const key = `${uploadKey(texture)}|${texture.version}`;
    if (texture.version === 0 || known.get(texture.source) === key || texture.source.dataReady === false) return;
    known.set(texture.source, key);
    sizes.set(texture, [...(sizes.get(texture) ?? []), Math.min(texture.image.width, capabilities.maxTextureSize)]);
    texture.onUpdate?.(texture);
  };
  const scene = new Scene(), camera = new PerspectiveCamera(60, 2, 0.1, 9000);
  phase.view = { scene, camera };
  t.after(() => { delete phase.view; });
  const stats = installTextureGate({ renderer: { renderBufferDirect() {}, initTexture, capabilities }, evict: true, far: true, ...settings });
  for (const callback of frames.splice(0)) callback(clock);
  return {
    scene, camera, stats, asked, broken, capabilities,
    most: () => most,
    /** Every size of this texture that went to the graphics chip. */
    sizes: (texture) => sizes.get(texture) ?? [],
    /** A small copy. Its whole file comes `ms` after it was asked for. */
    copy(name, side, wholeSide, ms = 1000) {
      const blob = png(side);
      let coming = null;
      blob.full = () => (coming ??= new Promise((done) => { asked.push(name); const at = clock + ms; frames.push(function wait() { if (clock >= at) done(png(wholeSide)); else frames.push(wait); }); }));
      return blob;
    },
    /** As TextureLoader makes it: an <img> that keeps its file's bytes. */
    picture(blob, side, colorSpace = '') { const texture = new Texture(new HTMLImageElement(side, blob)); texture.colorSpace = colorSpace; texture.needsUpdate = true; return texture; },
    /** So long the page is busy (ms). */
    pass: (ms) => { clock += ms; },
    /** The first draw of a texture that a shader reads through its own uniform. */
    draw: initTexture,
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
/** (three knows an object's bounds from its first draw on) */
const boxAt = (map, x) => { const mesh = new Mesh(new BoxGeometry(2, 2, 2), new MeshStandardMaterial({ map })); mesh.position.x = x; mesh.geometry.computeBoundingSphere(); return mesh; };

test('the road is built with the copy, behind the loading picture, and takes its whole picture when that is in', async (t) => {
  const { copy, sizes, asked, draw, run, stats } = openStreet(t, { playable: false });
  assert.equal(globalThis.__fcFullLater, true, 'the load gate may use copies');
  const road = new Texture(await createImageBitmap(copy('asphalt', 512, 1024), { imageOrientation: 'flipY' }));
  road.needsUpdate = true;
  assert.equal(road.version, 1, 'no wait: the first frame has a road');
  draw(road);
  assert.deepEqual([sizes(road), asked], [[512], ['asphalt']]);
  await run(3);
  assert.deepEqual(sizes(road), [512], 'nothing changes before the first frame');
  document.body.classList.contains = () => true;
  await run(1);
  assert.deepEqual([sizes(road), asked, stats.copies], [[512, 1024], ['asphalt'], 0]);
});

test('house fronts that share a picture share one request for the whole file', async (t) => {
  const { scene, copy, picture, sizes, asked, run } = openStreet(t);
  const first = picture(copy('stone', 256, 1024), 256);
  const fronts = [first, ...[1, 2].map(() => { const map = new Texture(first.image); map.needsUpdate = true; return map; })];
  scene.add(...fronts.map((map, i) => boxAt(map, 20 + i)));
  await run(12);
  assert.deepEqual(asked, ['stone']);
  assert.deepEqual(fronts.map((map) => map.source.data.width), [1024, 1024, 1024]);
  assert.deepEqual(fronts.flatMap(sizes), [256, 1024], 'and one place on the graphics chip');
});

test('a hill two miles away keeps its copy until the player comes near', async (t) => {
  const { scene, camera, copy, picture, sizes, run, stats } = openStreet(t);
  const hill = picture(copy('hill', 512, 2048), 512);
  scene.add(boxAt(hill, 3200));
  await run(12);
  assert.deepEqual(sizes(hill), [512]);
  assert.equal(stats.copies, 0, 'its file is in, and the copy counts as its far picture');
  camera.position.x = 3000;
  await run(4);
  assert.deepEqual(sizes(hill), [512, 2048]);
});

test('a copy that the browser cannot decode off the main thread is drawn as it is, and still changes', async (t) => {
  const { scene, copy, picture, sizes, broken, run } = openStreet(t);
  const blob = copy('leaves', 512, 1024);
  broken.add(blob);
  const leaves = picture(blob, 512);
  scene.add(boxAt(leaves, 30));
  await run(12);
  assert.deepEqual(sizes(leaves), [512, 1024]);
});

test('at Low the whole picture comes at half its size when it is a very large one', async (t) => {
  const { scene, copy, picture, sizes, run } = openStreet(t, { halve: true });
  const wall = picture(copy('wall', 512, 2048), 512), floor = picture(copy('floor', 512, 1024), 512);
  scene.add(boxAt(wall, 30), boxAt(floor, 40));
  await run(12);
  assert.deepEqual([sizes(wall), sizes(floor)], [[512, 1024], [512, 1024]]);
});

test('a phone opens the whole picture at the size of its other pictures, and a few at the same time', async (t) => {
  const { scene, copy, picture, sizes, run, most } = openStreet(t, { farM: 120, capPx: 512, dataPx: 256 });
  const leaves = picture(copy('leaves', 512, 2048), 512, SRGBColorSpace), relief = picture(copy('relief', 512, 2048), 512), bark = picture(copy('bark', 256, 1024), 256, SRGBColorSpace);
  const more = Array.from({ length: 12 }, (_, i) => picture(copy('more ' + i, 512, 2048), 512, SRGBColorSpace));
  scene.add(...[leaves, relief, bark, ...more].map((map, i) => boxAt(map, 20 + i)));
  await run(12);
  assert.deepEqual([leaves, relief, bark].map(sizes), [[512, 512], [256, 256], [256, 512]]);
  assert.deepEqual(new Set(more.map((map) => map.source.data.width)), new Set([512]));
  assert.ok(most() <= PHONE_OPEN_MB, `${most().toFixed(0)} MB at the same time`);
});

test('a file that never comes leaves the copy on the wall', async (t) => {
  const { scene, picture, sizes, run, stats } = openStreet(t);
  const blob = png(256);
  blob.full = () => Promise.reject(new Error('offline'));
  const wall = picture(blob, 256);
  scene.add(boxAt(wall, 30));
  await run(8);
  assert.deepEqual([sizes(wall), stats.copies], [[256], 1]);
});

// (the map of Golden Gate Park's paths, one meter a pixel, was opened at 256 pixels on a phone: no path of the park was left. 2026-12-30)
test('a picture that names the size it needs keeps it on a phone; the others stay small, and so does the limit of three', async (t) => {
  const { picture, run, sizes, capabilities } = openStreet(t, { capPx: 512, dataPx: 256, limit: 1024 });
  const paths = picture(png(4096), 4096), bumps = picture(png(4096), 4096), wall = picture(png(4096), 4096, SRGBColorSpace);
  paths.userData.mostPx = 3072;
  await run(8);
  assert.deepEqual([paths, bumps, wall].map(sizes), [[3072], [256], [512]]);
  assert.equal(capabilities.maxTextureSize, 1024);
});

// (three itself sends what is here before the first frame, with its first draw: on a quick line the map came that small after all)
test('it keeps it also when it is here before the first frame', async (t) => {
  const { picture, run, sizes, draw, capabilities } = openStreet(t, { playable: false, capPx: 512, dataPx: 256, limit: 1024 });
  const paths = picture(png(4096), 4096), wall = picture(png(4096), 4096, SRGBColorSpace);
  paths.userData.mostPx = 3072;
  await run(2);
  for (const texture of [paths, wall]) draw(texture);
  assert.deepEqual([paths, wall].map(sizes), [[3072], [512]]);
  assert.equal(capabilities.maxTextureSize, 1024);
});

test('a picture that needs less than a phone gives to others stays that small when its whole file comes', async (t) => {
  const { copy, run, sizes, draw } = openStreet(t, { playable: false, capPx: 512, dataPx: 256, limit: 1024 });
  const rooms = new Texture(await createImageBitmap(copy('rooms', 512, 1024), { imageOrientation: 'flipY', resizeWidth: 256, resizeHeight: 256 }));
  rooms.colorSpace = SRGBColorSpace; rooms.userData.mostPx = 256; rooms.needsUpdate = true;
  draw(rooms);
  document.body.classList.contains = () => true;
  await run(4);
  assert.deepEqual(sizes(rooms), [256, 256]);
});

for (const [computer, settings, side] of [['a computer it comes whole', {}, 4096], ['a computer at Low it has the size that it names, not half of its own', { halve: true }, 3072]]) test('on ' + computer, async (t) => {
  const { picture, run, sizes } = openStreet(t, settings), paths = picture(png(4096), 4096);
  paths.userData.mostPx = 3072;
  await run(8);
  assert.deepEqual(sizes(paths), [side]);
});

/** How often does the gate read the whole scene in so many seconds? One reading takes `ms`. The photo stands in front; `built`: does the near city stand? */
function readings(t, street, ms, built = false) {
  const { scene } = street, own = scene.traverse.bind(scene), kept = { settling: phase.settling, built: phase.built };
  let n = 0; scene.traverse = (visit) => { n++; street.pass(ms); own(visit); };
  Object.assign(phase, { settling: true, built }); t.after(() => Object.assign(phase, kept));
  return async (seconds) => { const before = n; await street.run(seconds); return n - before; };
}

test('while the city is built behind the photo the gate rests between two readings of the scene: they take a twenty-fifth of the time', async (t) => {
  // [ms a reading takes, does the near city stand, seconds, readings: at least, at most], twenty pictures a second
  for (const [ms, built, seconds, least, most] of [[20, false, 5, 10, 14], [8, false, 5, 24, 26], [1, false, 2, 40, 40], [20, true, 2, 40, 40]]) await t.test(`${ms} ms, built: ${built}`, async (t) => {
    const read = readings(t, openStreet(t), ms, built);
    await read(1); const n = await read(seconds);
    assert.ok(n >= least && n <= most, `${n} readings in ${seconds} s`);
  });
});

test('the player is put somewhere else: the next picture reads the scene, whatever a reading costs', async (t) => {
  const street = openStreet(t), read = readings(t, street, 20);
  await read(1);
  for (let i = 1; i < 6; i++) {
    await read(0.1 * i);
    street.camera.position.x = 5000 * i;
    assert.equal(await read(0.05), 1, `place ${i}`);
  }
});

test('the near city stands: the photo waits until the scene has been read once more', async (t) => {
  const street = openStreet(t), { stats } = street, read = readings(t, street, 20);
  await read(1);
  for (let i = 0; i < 20 && !stats.wantedNear; i++) await read(0.05); // (a picture without a reading)
  assert.ok(stats.wantedNear > 0, 'between two readings it waits');
  phase.built = true;
  assert.equal(await read(0.05), 1);
  assert.equal(stats.wantedNear, 0);
  assert.match(readFileSync(new URL('../main.js', import.meta.url), 'utf8'), /nearCityBuilt\(airPhase\.built = building === null\)/, 'the gate hears it from main.js');
});

test('between two readings a far wall that comes goes up small, and the pictures round a new place go on growing', async (t) => {
  const street = openStreet(t), { scene, picture, run, sizes } = street, walls = [];
  readings(t, street, 20); await run(1);
  for (let i = 0; i < 40; i++) { const map = picture(png(1024), 1024); walls.push(map); scene.add(boxAt(map, 5000)); if (i < 6) await run(2.05); }
  await run(3);
  assert.deepEqual(walls.map(sizes), Array(40).fill([256]));
  street.camera.position.x = 5000;
  await run(1.6);
  assert.deepEqual(walls.map((map) => sizes(map).at(-1)), Array(40).fill(1024));
});
