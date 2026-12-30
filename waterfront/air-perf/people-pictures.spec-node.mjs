// A person of the city, the cab's driver and a rider are read from their model's pictures (src/render/crowd-avatar-compact.ts), and a model
// waits for its turn (deliveries.js). On a slow computer that took longer than the texture gate keeps a picture open: those people had no
// body for the whole visit ("crowd model ... Type error" and "Cab driver unavailable" in the hourly live check, 2026-12-29).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { Texture } from 'three';
import { onlyRead } from '../../src/render/crowd-avatar-compact.ts';
import { CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { PlayerBodies } from '../../src/render/player-body.ts';
import { createOccupants } from '../occupants/index.js';
import { EVICT_AFTER_MS, imageSizeFromBytes, installTextureGate } from './texture-gate.js';

const root = new URL('../../', import.meta.url);
const bytes = async (path) => new Uint8Array(readFileSync(new URL(`public/${path}`, root)));

/** A browser with the texture gate in it. A picture that was closed has no pixels: reading it fails, as drawImage() does. */
function openPage(t) {
  for (const [obj, names] of [[globalThis, ['window', 'self', 'document', 'ImageBitmap', 'createImageBitmap', 'requestAnimationFrame']], [Texture.prototype, ['needsUpdate', '__fcTextureGate']]]) for (const key of names) {
    const old = Object.getOwnPropertyDescriptor(obj, key);
    t.after(() => { if (old) Object.defineProperty(obj, key, old); else delete obj[key]; });
  }
  const frames = [], uploads = [], opened = [];
  let clock = 0;
  t.mock.method(performance, 'now', () => clock);
  const Bitmap = class {
    constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8Array(w * h * 4).fill(120); opened.push(this); }
    close() { this.width = this.height = 0; this.data = null; }
  };
  Object.assign(globalThis, {
    window: globalThis, self: globalThis, ImageBitmap: Bitmap,
    document: { body: { classList: { contains: (key) => key === 'city-ready' } }, createElementNS() {}, createElement() {} },
    requestAnimationFrame: (callback) => frames.push(callback),
    createImageBitmap: async (file) => new Bitmap(...imageSizeFromBytes(new Uint8Array(await file.arrayBuffer()))),
  });
  installTextureGate({ evict: true, renderer: { renderBufferDirect() {}, initTexture(texture) { uploads.push(texture.name); texture.onUpdate?.(texture); } } });
  return {
    opened, uploads,
    async run(seconds) {
      for (let i = 0; i < seconds * 10; i++) { clock += 100; for (const callback of frames.splice(0)) callback(clock); await new Promise((done) => setImmediate(done)); }
    },
  };
}

test('a picture that is only read stays open for as long as its model waits, and does not go to the graphics chip', async (t) => {
  const { uploads, run } = openPage(t);
  const file = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 2, 0, 0, 0, 2, 0])], { type: 'image/png' }); // (512 x 512)
  const textureLoader = { isImageBitmapLoader: true, options: { premultiplyAlpha: 'none' }, setOptions(options) { this.options = options; } };
  onlyRead({ textureLoader }).beforeRoot();
  const shirt = new Texture(await window.createImageBitmap(file, textureLoader.options)), wall = new Texture(await window.createImageBitmap(file, { premultiplyAlpha: 'none' }));
  shirt.name = 'shirt'; wall.name = 'wall';
  await run(1);
  shirt.needsUpdate = wall.needsUpdate = true;
  await run(EVICT_AFTER_MS / 1000 + 6);
  assert.deepEqual([Boolean(wall.image.data), uploads], [false, ['wall']], 'a wall is on the chip and closed');
  assert.equal(shirt.image.data?.length, 512 * 512 * 4);
  onlyRead({ textureLoader: {} }).beforeRoot(); // (a browser that loads pictures as <img>: nothing to mark)
});

for (const [who, load] of [
  ['a person on the sidewalk', () => PlayerBodies.load(bytes, false, CROWD_FILES[0], { compactCrowd: true })],
  ["the cab's driver", async () => assert.equal(await createOccupants({ bytes }).ready, true)],
]) test(`${who}: the pictures of the real model file are only read, and closed after that`, async (t) => {
  const { opened, uploads, run } = openPage(t);
  t.mock.method(console, 'warn', (...words) => assert.fail(words.join(' ')));
  const usual = globalThis.createImageBitmap, asked = [];
  globalThis.createImageBitmap = (file, options) => { asked.push(options); return usual(file, options); };
  await load();
  assert.ok(asked.length > 1);
  assert.ok(asked.every((options) => options.fcElsewhere === true));
  await run(EVICT_AFTER_MS / 1000 + 6);
  assert.deepEqual([opened.filter((bitmap) => bitmap.data).length, uploads], [0, []]);
});

test('every loader whose model is read that way says so', () => {
  const files = ['src', 'waterfront'].flatMap((folder) => readdirSync(new URL(folder, root), { recursive: true }).filter((name) => /\.(js|mjs|ts)$/.test(name) && !/spec|\.test\./.test(name)).map((name) => `${folder}/${name}`));
  const readers = files.filter((file) => /[^n] compactCrowdAvatar\(|=>compactCrowdAvatar\(/.test(readFileSync(new URL(file, root), 'utf8')) && !file.endsWith('crowd-avatar-compact.ts'));
  assert.ok(readers.length >= 7, readers.join(' '));
  for (const file of readers) assert.match(readFileSync(new URL(file, root), 'utf8'), /register\(onlyRead\)/, file);
});
