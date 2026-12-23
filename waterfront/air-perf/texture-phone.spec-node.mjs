// The texture gate on a phone (capPx): which pictures go to the graphics chip small, and which grow.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, Texture } from 'three';
import { phase } from './ready.js';
import { installTextureGate, uploadKey } from './texture-gate.js';

/** The first bytes of a PNG of this size: all the gate reads before it asks for a decode. */
const png = (w, h) => { const b = new Uint8Array(32); b.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]); new DataView(b.buffer).setUint32(16, w); new DataView(b.buffer).setUint32(20, h); return new Blob([b], { type: 'image/png' }); };

function openPhone(t) {
  for (const [obj, names] of [
    [globalThis, ['window', 'document', 'ImageBitmap', 'createImageBitmap', 'requestAnimationFrame', '__fcBlobImages', '__fcTexSmall']],
    [Texture.prototype, ['needsUpdate', '__fcTextureGate']],
  ]) for (const key of names) {
    const old = Object.getOwnPropertyDescriptor(obj, key);
    t.after(() => { if (old) Object.defineProperty(obj, key, old); else delete obj[key]; });
  }
  const frames = [], uploads = [], onChip = new Map(); // (onChip: texture -> the size the chip has)
  let clock = 0;
  t.mock.method(performance, 'now', () => clock);
  Object.assign(globalThis, {
    window: globalThis,
    document: { body: { classList: { contains: (key) => key === 'city-ready' } }, createElementNS() {}, createElement() {} },
    ImageBitmap: class { constructor(w, h) { this.width = w; this.height = h; } close() { this.width = this.height = 0; } },
    createImageBitmap: async (source, o = {}) => new ImageBitmap(o.resizeWidth ?? 512, o.resizeHeight ?? 512),
    requestAnimationFrame: (callback) => frames.push(callback),
  });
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
  installTextureGate({ renderer, evict: true, far: true, farM: 120, capPx: 512, dataPx: 256 });
  for (const callback of frames.splice(0)) callback(clock); // (the menu is playable: from here every picture waits for its turn)
  return {
    scene, camera, uploads,
    size: (texture) => onChip.get(texture) ?? 0,
    /** A glTF map: decoded from its file, then marked for upload by the loader. */
    async map(name) {
      const texture = new Texture(await window.createImageBitmap(png(1024, 1024)));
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
