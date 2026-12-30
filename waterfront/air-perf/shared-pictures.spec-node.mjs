// The texture gate and a picture that many textures share: three counts a texture's mark for upload on the picture itself, so
// ten walls of one stone sent the same pixels ten times (46 ms of a start, 175 MB). Here the graphics chip gets them once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Mesh, MeshStandardMaterial, PerspectiveCamera, RepeatWrapping, Scene, Texture } from 'three';
import { MENU_SHARE, phase } from './ready.js';
import { askForGame, offerGame } from '../menu-starts/asked.mjs';
import { imageSizeFromBytes, installTextureGate, uploadKey } from './texture-gate.js';
import { uploadCostMs } from './strip-upload.mjs';

/** The first bytes of a PNG of this size: the stand-in decoder reads its size from them. */
const png = (side) => { const b = new Uint8Array(32); b.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]); new DataView(b.buffer).setUint32(16, side); new DataView(b.buffer).setUint32(20, side); return new Blob([b], { type: 'image/png' }); };

function openStreet(t, options = {}) {
  for (const [obj, names] of [
    [globalThis, ['window', 'document', 'HTMLImageElement', 'ImageBitmap', 'createImageBitmap', 'requestAnimationFrame', '__fcBlobImages', '__fcTexSmall', '__fcFullLater']],
    [Texture.prototype, ['needsUpdate', '__fcTextureGate']],
  ]) for (const key of names) {
    const old = Object.getOwnPropertyDescriptor(obj, key);
    t.after(() => { if (old) Object.defineProperty(obj, key, old); else delete obj[key]; });
  }
  const frames = [], sent = [], chip = new Map(); // (chip: TextureSource -> { version, keys }, what three knows of it)
  let clock = 0;
  t.mock.method(performance, 'now', () => clock);
  const Bitmap = class { constructor(w, h) { this.width = w; this.height = h; } close() { this.width = this.height = 0; } };
  Object.assign(globalThis, {
    window: globalThis,
    document: { body: { classList: { contains: (key) => key === 'city-ready' } }, createElementNS() {}, createElement() {} },
    HTMLImageElement: class {},
    ImageBitmap: Bitmap,
    createImageBitmap: async (blob, o = {}) => {
      const [w, h] = imageSizeFromBytes(new Uint8Array(await blob.arrayBuffer()));
      return new Bitmap(o.resizeWidth ?? w, o.resizeHeight ?? h);
    },
    requestAnimationFrame: (callback) => frames.push(callback),
  });
  // (three's own rule, WebGLTextures: one graphics texture for each picture and settings. It sends the pixels when that one
  // is new or the picture's version rose since, and calls onUpdate; a picture without pixels sends nothing)
  const initTexture = (texture) => {
    const source = texture.source, key = uploadKey(texture), has = chip.get(source) ?? { version: undefined, keys: new Set() };
    if (source.version === has.version && has.keys.has(key)) return;
    if (source.dataReady) { sent.push(source.data.width); has.keys.add(key); }
    else if (!has.keys.has(key)) sent.push('black');
    has.version = source.version;
    chip.set(source, has);
    texture.onUpdate?.(texture);
  };
  const gl = { TEXTURE_2D: 1, UNPACK_SKIP_ROWS: 2, RGBA: 3, UNSIGNED_BYTE: 4, flush() {} };
  const renderer = {
    renderBufferDirect() {}, initTexture, getContext: () => gl, properties: { get: (texture) => ({ __webglTexture: texture }) },
    state: { bindTexture() {}, unbindTexture() {}, pixelStorei() {}, texSubImage2D() {} },
  };
  const scene = new Scene(), camera = new PerspectiveCamera(60, 2, 0.1, 9000);
  phase.view = { scene, camera };
  t.after(() => { delete phase.view; });
  const stats = installTextureGate({ renderer, evict: true, far: true, strips: true, ...options });
  for (const callback of frames.splice(0)) callback(clock);
  return {
    scene, stats, sent,
    draw: (map) => renderer.renderBufferDirect({}, { isScene: true }, {}, new MeshStandardMaterial({ map }), {}, null),
    /** `count` textures of one picture. */
    async walls(count, blob, change = () => {}) {
      const first = new Texture(await createImageBitmap(blob, { imageOrientation: 'flipY' }));
      return Array.from({ length: count }, (_, i) => { const map = i ? first.clone() : first; change(map, i); map.needsUpdate = true; return map; });
    },
    async run(seconds) {
      for (let i = 0; i < seconds * 20; i++) {
        clock += 50;
        scene.updateMatrixWorld();
        for (const callback of frames.splice(0)) callback(clock);
        await new Promise((done) => setImmediate(done));
      }
    },
  };
}
/** (three knows an object's bounds from its first draw on) */
const boxAt = (map, x) => { const mesh = new Mesh(new BoxGeometry(2, 2, 2), new MeshStandardMaterial({ map })); mesh.position.x = x; mesh.geometry.computeBoundingSphere(); return mesh; };

test('ten walls of one stone send its picture to the graphics chip once', async (t) => {
  const street = openStreet(t), walls = await street.walls(10, png(512));
  street.scene.add(...walls.map((map, i) => boxAt(map, 20 + i)));
  for (const map of walls) street.draw(map);
  await street.run(4);
  assert.deepEqual(street.sent, [512]);
  assert.ok(walls.every((map) => map.version > 0 && map.source.dataReady), 'each may be drawn');
});

test('a wall with other settings gets its own copy', async (t) => {
  const street = openStreet(t), walls = await street.walls(4, png(512), (map, i) => { if (i === 2) map.wrapS = RepeatWrapping; });
  street.scene.add(...walls.map((map, i) => boxAt(map, 20 + i)));
  for (const map of walls) street.draw(map);
  await street.run(4);
  assert.deepEqual(street.sent, [512, 512]);
});

test('a small copy that ten walls share changes for the whole picture, and that goes up once', async (t) => {
  const street = openStreet(t), blob = png(256);
  blob.full = async () => png(512);
  const walls = await street.walls(10, blob);
  street.scene.add(...walls.map((map, i) => boxAt(map, 20 + i)));
  for (const map of walls) street.draw(map);
  await street.run(6);
  assert.deepEqual(street.sent.filter((size) => size !== 256), [512]);
  assert.ok(walls.every((map) => map.source === walls[0].source && map.source.data.width === 512));
});

test('a picture that the page has let go is never taken for one with pixels', async (t) => {
  const street = openStreet(t, { keepMs: 500 }), [first] = await street.walls(1, png(512));
  street.scene.add(boxAt(first, 20));
  street.draw(first);
  await street.run(4);
  assert.equal(first.source.dataReady, false, 'the chip holds it, the page let it go');
  const same = first.clone(), other = first.clone();
  other.wrapS = RepeatWrapping;
  street.scene.add(boxAt(same, 21), boxAt(other, 22));
  same.needsUpdate = true;
  street.draw(same);
  assert.equal(first.source.dataReady, false);
  other.needsUpdate = true;
  street.draw(other);
  await street.run(1);
  assert.deepEqual(street.sent, [512, 512], 'decoded again for the new settings, and only for them');
  await street.run(4);
  assert.equal(first.source.dataReady, false, 'and let go again');
});

/** Somebody presses. -> the page has drawn its answer. */
const press = () => { let answered = null; askForGame({ frame: null, later: (run) => { answered = run; } }); return () => answered?.(); };

test('behind the start menu a few pictures go to the graphics chip in a frame; once the press has its answer, all that are there', async (t) => {
  const was = { settling: phase.settling, share: phase.share };
  t.after(() => { press()(); Object.assign(phase, was); });
  const street = openStreet(t), wall = async (i) => { const [map] = await street.walls(1, png(512)); street.scene.add(boxAt(map, 20 + i)); street.draw(map); };
  /** Pictures in each of the next `frames` frames. */
  const next = async (frames) => { const counts = []; for (let i = 0; i < frames; i++) { const before = street.sent.length; await street.run(0.05); counts.push(street.sent.length - before); } return counts; };
  offerGame(); Object.assign(phase, { settling: true, share: MENU_SHARE });
  for (let i = 0; i < 60; i++) await wall(i);
  const menu = await next(40), most = Math.max(...menu);
  assert.equal(street.sent.length, 60, 'all of them come');
  assert.ok(most * uploadCostMs(512 * 512, false) <= 11, `${most} in one frame: more than 10 ms of the graphics process`);
  const answered = press();
  for (let i = 60; i < 90; i++) await wall(i);
  assert.ok(Math.max(...await next(20)) <= most, 'the press has its answer first, the photo with its bar');
  assert.equal(street.sent.length, 90);
  answered(); Object.assign(phase, { share: 1 });
  for (let i = 90; i < 150; i++) await wall(i);
  assert.ok(Math.max(...await next(40)) > 2 * most, 'the photo stands in front: the wait must be short');
  assert.equal(street.sent.length, 150);
});

test('behind the start menu a question may ask for a gap: no picture goes to the graphics chip until then, and the answer to the press ends that', async (t) => {
  const was = { settling: phase.settling, share: phase.share };
  t.after(() => { press()(); delete phase.sendsAgainAt; Object.assign(phase, was); });
  const street = openStreet(t), next = async (frames) => { const before = street.sent.length; for (let i = 0; i < frames; i++) await street.run(0.05); return street.sent.length - before; };
  offerGame(); Object.assign(phase, { settling: true, share: MENU_SHARE });
  for (let i = 0; i < 200; i++) { const [map] = await street.walls(1, png(512)); street.scene.add(boxAt(map, 20 + i)); street.draw(map); }
  assert.ok(await next(4) > 0);
  const sends = phase.sends;
  phase.sendsAgainAt = performance.now() + 250; // (ready-made.mjs hold)
  assert.equal(await next(4), 0, 'a gap');
  assert.equal(phase.sends, sends, 'and nobody counts one');
  assert.ok(await next(6) > 0, 'it ends by itself');
  phase.sendsAgainAt = performance.now() + 1e6;
  assert.equal(await next(2), 0);
  const answered = press();
  assert.equal(await next(2), 0, 'the press has its answer first');
  answered();
  assert.ok(await next(2) > 0, 'from then on the photo stands in front, and nothing rests');
});
