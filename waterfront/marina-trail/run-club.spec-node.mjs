import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createRunClub, runClip } from './run-club.js';

test('nothing at the run club is fixed to the ground: a car moves whatever it meets there', () => {
  const club = createRunClub(new T.Scene(), () => 3, 7, { add() {}, pose: () => null });
  const near = club.nearby({ x: -4263, z: -1183 });
  assert.ok(near.length > 8);
  for (const o of near) assert.ok(o.person || o.knock, `a fixed obstacle at ${o.x}, ${o.z}`);
});

test('who steps aside at the run club runs: the clip is the one with that name', () => {
  assert.equal(runClip([{ name: 'idle' }, { name: 'walk' }, { name: 'run' }]).name, 'run');
});

/** A person's model from the repository without its pictures, which only a browser can read. */
async function model(url) {
  const bytes = await readFile(String(url).startsWith('file:') ? new URL(url) : new URL('../../public/' + String(url).replace('/city-assets/', ''), import.meta.url));
  const length = bytes.readUInt32LE(12), gltf = JSON.parse(bytes.subarray(20, 20 + length).toString('utf8'));
  gltf.materials = gltf.materials.map(({ name }) => ({ name }));
  for (const key of ['images', 'samplers', 'textures']) delete gltf[key];
  bytes.fill(0x20, 20, 20 + length); Buffer.from(JSON.stringify(gltf)).copy(bytes, 20);
  return parse.call(new GLTFLoader(), bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
}
const parse = GLTFLoader.prototype.parseAsync;

test('who was shot and is a robot now does not stand beside it: nobody of the green is seen twice, and they are there again afterwards', async (t) => {
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async (url) => (String(url).includes('props/') ? { scene: new T.Group(), animations: [] } : model(url)));
  const pen = { fillRect() {}, fillText() {} }, before = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = { createElement: () => ({ getContext: () => pen }) };
  t.after(() => { if (before) Object.defineProperty(globalThis, 'document', before); else delete globalThis.document; });
  const scene = new T.Scene(), club = createRunClub(scene, () => 3, 7, { add() {}, pose: () => null }), me = { x: -4250, z: -1190 };
  const drawn = () => ['Marina Run Club', 'Visitors on Marina Green'].flatMap((name) => scene.getObjectByName(name).children.filter((o) => o.visible && o.getObjectByName('Bip01_Spine1')));
  const seen = ({ x, z }) => drawn().filter((o) => Math.hypot(o.position.x - x, o.position.z - z) < .01).length;
  for (let n = 0; n < 400 && club.people().length < 17 + 4; n++) { club.update(1 / 60, me); await new Promise((done) => setTimeout(done, 5)); }
  const all = club.people(), runner = all.find((p) => p.id === 761003), visitor = all.find((p) => p.id >= 761200);
  assert.ok(runner && visitor, `${all.length} people`);
  assert.deepEqual(all.filter((p) => seen(p) !== 1).map((p) => p.id), [], 'everybody is drawn once');

  const robots = new Set([runner.id, visitor.id]);
  club.update(1 / 60, me, (id) => robots.has(id));
  assert.deepEqual(club.people().filter((p) => !seen(p)).map((p) => p.id), [runner.id, visitor.id]);
  for (const p of [runner, visitor]) assert.ok(!club.nearby(p).some((o) => o.person && Math.hypot(o.x - p.x, o.z - p.z) < .01), 'the way through that place is free');
  assert.ok(club.people().includes(runner), 'the robot still knows where its person belongs');

  club.update(1 / 60, me);
  assert.deepEqual(club.people().filter((p) => seen(p) !== 1).map((p) => p.id), [], 'they are back');
});
