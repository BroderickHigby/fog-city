// The texture gate and the small copies that come with the start (load-time/small-pictures.mjs): each is worn at once, asks
// once for its whole file, and changes for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BoxGeometry, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, SRGBColorSpace, Texture } from 'three';
import { phase } from './ready.js';
import { imageSizeFromBytes, installTextureGate, PHONE_OPEN_MB, uploadKey } from './texture-gate.js';
import { pictureSides } from '../device-profile.mjs';
import { named } from '../load-time/data-maps.mjs';

/** The first bytes of a PNG of this size: the stand-in decoder reads its size from them. */
const png = (side, height = side) => { const b = new Uint8Array(32); b.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]); new DataView(b.buffer).setUint32(16, side); new DataView(b.buffer).setUint32(20, height); return new Blob([b], { type: 'image/png' }); };

/** The first bytes of a WebP that was kept with loss, as photos and bump maps are. */
const webp = (side, height = side) => { const b = new Uint8Array(32); b.set([...'RIFF\0\0\0\0WEBPVP8 '].map((c) => c.charCodeAt(0))); new DataView(b.buffer).setUint16(26, side, true); new DataView(b.buffer).setUint16(28, height, true); return new Blob([b], { type: 'image/webp' }); };

/** settings: the gate's. */
function openStreet(t, { playable = true, limit = 16384, ...settings } = {}) {
  for (const [obj, names] of [
    [globalThis, ['window', 'document', 'HTMLImageElement', 'ImageBitmap', 'createImageBitmap', 'requestAnimationFrame', '__fcBlobImages', '__fcTexSmall', '__fcFullLater']],
    [Texture.prototype, ['needsUpdate', '__fcTextureGate']],
  ]) for (const key of names) {
    const old = Object.getOwnPropertyDescriptor(obj, key);
    t.after(() => { if (old) Object.defineProperty(obj, key, old); else delete obj[key]; });
  }
  const frames = [], asked = [], broken = new Set(), held = new Map(), known = new WeakMap(), sizes = new Map(); // (sizes: texture -> every size that went up; held: files whose decode does not come back yet)
  let clock = 0, decoding = 0, most = 0; // (MB of the files that are decoded at the same time, at their full size)
  t.mock.method(performance, 'now', () => clock);
  const Bitmap = class { constructor(w, h) { this.width = w; this.height = h; } close() { this.width = this.height = 0; } };
  Object.assign(globalThis, {
    window: globalThis,
    document: { body: { classList: { contains: (key) => playable && key === 'city-ready' } }, createElementNS() {}, createElement() {} },
    HTMLImageElement: class { constructor(side, blob, height = side) { this.complete = true; this.naturalWidth = this.width = side; this.naturalHeight = this.height = height; this.__fcBlob = blob; } },
    ImageBitmap: Bitmap,
    createImageBitmap: async (blob, o = {}) => {
      if (broken.has(blob)) throw new Error('the browser cannot decode it');
      await held.get(blob);
      const [w, h] = imageSizeFromBytes(new Uint8Array(await blob.arrayBuffer())), MB = w * h * 4 / 1e6;
      most = Math.max(most, decoding += MB);
      for (let i = 0; i < 3; i++) await new Promise((done) => setImmediate(done));
      decoding -= MB;
      return new Bitmap(o.resizeWidth ?? w, o.resizeHeight ?? h);
    },
    requestAnimationFrame: (callback) => frames.push(callback),
  });
  const capabilities = { maxTextureSize: limit }; // (three makes any larger picture smaller on its way: main.js sets this on a phone)
  const rooms = new Map(), misfits = []; // (texture -> the width of its room on the graphics chip. Three keeps that room until the texture is disposed: a picture of another size would lie in its corner)
  t.after(() => assert.deepEqual(misfits, [], 'a picture goes up into a room of its own size'));
  const initTexture = (texture) => { // (as three does it: one upload for each version and set of settings, then onUpdate)
    const key = `${uploadKey(texture)}|${texture.version}`;
    if (texture.version === 0 || known.get(texture.source) === key || texture.source.dataReady === false) return;
    known.set(texture.source, key);
    const width = Math.min(texture.image.width, capabilities.maxTextureSize);
    sizes.set(texture, [...(sizes.get(texture) ?? []), width]);
    if (!rooms.has(texture)) { rooms.set(texture, width); texture.addEventListener('dispose', function gone() { rooms.delete(texture); texture.removeEventListener('dispose', gone); }); }
    else if (rooms.get(texture) !== width) misfits.push([rooms.get(texture), width]);
    texture.onUpdate?.(texture);
  };
  const scene = new Scene(), camera = new PerspectiveCamera(60, 2, 0.1, 9000);
  phase.view = { scene, camera };
  t.after(() => { delete phase.view; });
  const renderer = { renderBufferDirect() {}, initTexture, capabilities };
  const stats = installTextureGate({ renderer, evict: true, far: true, ...settings });
  for (const callback of frames.splice(0)) callback(clock);
  return {
    scene, camera, stats, asked, broken, capabilities,
    most: () => most,
    /** Every size of this texture that went to the graphics chip. */
    sizes: (texture) => sizes.get(texture) ?? [],
    room: (texture) => rooms.get(texture),
    /** A small copy. Its whole file comes `ms` after it was asked for. */
    copy(name, side, wholeSide, ms = 1000, file = png) {
      const blob = file(side);
      let coming = null;
      blob.full = () => (coming ??= new Promise((done) => { asked.push(name); const at = clock + ms; frames.push(function wait() { if (clock >= at) done(file(wholeSide)); else frames.push(wait); }); }));
      return blob;
    },
    /** As TextureLoader makes it: an <img> that keeps its file's bytes. */
    picture(blob, side, colorSpace = '', height = side) { const texture = new Texture(new HTMLImageElement(side, blob, height)); texture.colorSpace = colorSpace; texture.needsUpdate = true; return texture; },
    /** So long the page is busy (ms). */
    pass: (ms) => { clock += ms; },
    /** The first draw of a texture that a shader reads through its own uniform. */
    draw: initTexture,
    /** A draw of something that wears it. */
    see: (map) => renderer.renderBufferDirect({}, { isScene: true }, {}, new MeshStandardMaterial({ map }), new Mesh(), null),
    /** The decode of this file comes back only once the function that this one gives has been called. */
    hold(file) { let go; held.set(file, new Promise((done) => { go = done; })); return go; },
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

// (issue 939. The distance to the shore, opened at a quarter of its side, smeared the foam over the beach. Such maps hold no colours and are kept without loss. The
// sheet of an explosion's 48 pictures, heat and light and cover, is kept with loss: it says itself that it holds numbers. At Medium only a file named for bumps is opened smaller than
// colours: a photo of the ground gets its mark for colours late, and the grain of sand, slopes and brightness in one, never gets it. The beach lost both)
for (const [page, settings, sides] of [
  ['a small graphics chip of a computer: the map is whole, signs keep their sharpness', pictureSides({ level: 'medium' }), [4096, 2048, 2048, 512, 1024, 1536, 1024, 1024]],
  ['a lighter start: the map is whole', { ...pictureSides({ level: 'low', lighter: true }), halve: true }, [4096, 2048, 2048, 512, 1024, 1024, 512, 512]],
  ['a phone: as before', { capPx: 512, dataPx: 256 }, [3072, 256, 256, 256, 512, 512, 256, 256]],
]) test('a picture that a shader reads as numbers, on ' + page, async (t) => {
  const { picture, run, sizes } = openStreet(t, settings);
  const ground = picture(webp(2048), 2048), sand = picture(webp(2048), 2048), paths = picture(png(4096), 4096), shore = picture(png(2048), 2048), sheet = picture(webp(2048), 2048), bumps = picture(named('deck_normal.webp', webp(2048)), 2048), wall = picture(png(2048), 2048, SRGBColorSpace), sign = picture(png(1536, 192), 1536, SRGBColorSpace, 192);
  paths.userData.mostPx = 3072;
  sheet.userData.fcNumbers = true;
  await run(0.2);
  ground.colorSpace = SRGBColorSpace;
  await run(12);
  assert.deepEqual([paths, shore, sheet, bumps, wall, sign, ground, sand].map((texture) => sizes(texture).at(-1)), sides);
  const opened = async (file, options) => (await createImageBitmap(file, options)).width; // (as an ImageBitmapLoader does it: the mask of the far city, a photo, a model's picture)
  assert.deepEqual([await opened(png(2048), {}), await opened(webp(2048), {}), await opened(png(2048), { fcModel: true })], settings.wholeNumbers ? [2048, 1024, 1024] : [512, 512, 512]);
});

// (the start brings the distance to the shore as a small copy, kept with loss: opened at 512 pixels, it gave its size to the whole file as well)
for (const [page, settings, sides] of [['a small graphics chip of a computer', pictureSides({ level: 'medium' }), [2048, 512, 1024]], ['a lighter start', { ...pictureSides({ level: 'low', lighter: true }), halve: true }, [2048, 512, 512]], ['a phone', { capPx: 512, dataPx: 256 }, [256, 256, 256]]]) test('numbers, bumps and sand that come as a small copy first, on ' + page, async (t) => {
  const { copy, picture, sizes, run } = openStreet(t, settings), first = (name, file) => picture(copy(name, 512, 2048, 1000, file), 512);
  const maps = [first('shore', (side) => (side > 512 ? png : webp)(side)), first('road', (side) => named('asphalt_normal.webp', webp(side))), first('sand', webp)];
  await run(12);
  assert.deepEqual(maps.map((map) => sizes(map).at(-1)), sides);
});

// (issue 939. On a busy computer a decode can take longer than a draw may wait: then the picture goes up whole from its <img>, so that nothing stays blank)
for (const [page, settings, side] of [['a small graphics chip: the small one takes its place', pictureSides({ level: 'medium' }), 512], ['a large graphics chip: it stays', {}, null]]) for (const [wait, asked, seconds] of [['a draw asked for it', true, 8], ['nothing asked for it', false, 14]]) test(`a picture whose decode comes late, ${wait}, on ${page}`, async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { picture, run, sizes, see, hold } = openStreet(t, settings), file = named('deck_normal.webp', webp(2048)), comes = hold(file), bumps = picture(file, 2048);
  const passes = async (n) => { for (let i = 0; i < n; i++) { if (asked) see(bumps); t.mock.timers.tick(1000); await run(1); } };
  await passes(seconds);
  assert.deepEqual(sizes(bumps), [2048], 'it does not stay blank');
  comes();
  await passes(3);
  assert.deepEqual(sizes(bumps), side ? [2048, side] : [2048]);
  assert.equal(bumps.image.width, side ?? 2048);
});

test('two walls wear one late picture: both change, and it goes up small once', async (t) => {
  const { picture, run, sizes, see, hold } = openStreet(t, pictureSides({ level: 'medium' })), file = webp(2048), comes = hold(file), wall = picture(file, 2048), other = wall.clone();
  for (let i = 0; i < 9; i++) { see(wall); see(other); await run(1); }
  assert.equal(Math.max(...sizes(wall), ...sizes(other)), 2048);
  comes();
  for (let i = 0; i < 60 && wall.image.width === 2048 && other.image.width === 2048; i++) await run(0.05); // (frame by frame)
  assert.deepEqual([wall.image.width, other.image.width], [1024, 1024], 'in one frame');
  assert.equal(wall.source, other.source);
  assert.equal([...sizes(wall), ...sizes(other)].filter((size) => size === 1024).length, 1);
});

// (at most 24 pictures are decoded at the same time: on a very busy computer the next one has not even begun when its draw has waited long enough)
test('a picture that went up whole before its decode had begun takes its smaller size as well', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { picture, run, sizes, room, see, hold, stats } = openStreet(t, pictureSides({ level: 'medium' }));
  const files = Array.from({ length: 33 }, () => webp(2048)), come = files.map(hold), walls = files.map((file) => picture(file, 2048)), others = [24, 0].map((i) => walls[i].clone()); // (two of them are worn twice. The second wall's turn comes when the first has it already, or when that one has left the page)
  // (these stay whole: the first wall's picture with other settings, twice, whose turn comes when that one has left the page, one that is small enough, and one of numbers)
  const stay = [...[1000, 1002].map((wrapS) => Object.assign(walls[0].clone(), { wrapS })), picture(webp(1024), 1024, SRGBColorSpace), picture(png(2048), 2048)];
  for (let i = 0; i < 12; i++) { [...walls, ...others, ...stay].forEach(see); await run(1); }
  assert.equal(stats.inflight, 24, 'the others wait for a place');
  assert.deepEqual([...walls, ...others].map((wall) => wall.image.width), Array(35).fill(2048), 'none stays blank');
  come[0]();
  await run(6);
  stay[1].needsUpdate = true;
  come.forEach((comes) => comes());
  await run(6);
  assert.deepEqual([...walls, ...others].map((wall) => wall.image.width), Array(35).fill(1024));
  assert.deepEqual(new Set(walls.slice(1).toSpliced(23, 1).map((wall) => sizes(wall).join())), new Set(['2048,1024']), 'each once');
  assert.deepEqual(stay.map((map) => [room(map), ...sizes(map)]), [[2048, 2048], [2048, 2048, 2048], [1024, 1024], [2048, 2048]], 'on the chip, and not sent again');
  assert.equal(stats.open, 1, 'the one that is small enough was not decoded for nothing');
});

test('many late pictures do not hold back the one that the player comes near to', async (t) => {
  const { scene, camera, copy, picture, run, sizes, see, hold } = openStreet(t, pictureSides({ level: 'medium' }));
  const hill = picture(copy('hill', 512, 1024), 512, SRGBColorSpace), files = Array.from({ length: 24 }, () => webp(2048)), come = files.map(hold);
  scene.add(boxAt(hill, 3200));
  await run(6);
  const walls = files.map((file) => picture(file, 2048));
  for (let i = 0; i < 12; i++) { walls.forEach(see); await run(1); }
  assert.deepEqual([sizes(hill), sizes(walls[23])], [[512], [2048]]);
  come.forEach((comes) => comes());
  await run(0.2);
  camera.position.x = 3000;
  await run(0.8);
  assert.deepEqual(sizes(hill), [512, 1024], 'before the late ones are through');
  assert.ok(walls.some((wall) => wall.image.width === 2048), 'some of them still wait: one a frame');
  await run(2);
  assert.ok(walls.every((wall) => wall.image.width === 1024));
});

test('a wall that goes before its late picture is there, or while that one waits for its turn, is not sent up again', async (t) => {
  const { picture, run, sizes, see, hold } = openStreet(t, pictureSides({ level: 'medium' }));
  const files = Array.from({ length: 12 }, () => webp(2048)), come = files.map(hold), walls = files.map((file) => picture(file, 2048));
  for (let i = 0; i < 14; i++) { walls.forEach(see); await run(1); }
  walls[11].dispose();
  come.forEach((comes) => comes());
  for (let i = 0; i < 40 && walls[0].image.width === 2048; i++) await run(0.05);
  const gone = walls.filter((wall) => wall.image.width === 2048);
  assert.ok(gone.length > 5, 'one a frame');
  for (const wall of gone.slice(0, -1)) wall.dispose();
  await run(3);
  assert.deepEqual(gone.map(sizes), gone.map(() => [2048]));
});

test('a picture that went up whole and is marked again leaves its large room first', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { picture, run, sizes, see, hold } = openStreet(t, pictureSides({ level: 'medium' })), file = named('deck_normal.webp', webp(2048)), comes = hold(file), bumps = picture(file, 2048);
  for (let i = 0; i < 8; i++) { see(bumps); await run(1); }
  assert.deepEqual(sizes(bumps), [2048]);
  bumps.needsUpdate = true;
  comes();
  for (let i = 0; i < 4; i++) { see(bumps); await run(1); }
  assert.deepEqual(sizes(bumps), [2048, 512]);
});
