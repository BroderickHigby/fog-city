import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MeshoptEncoder } from 'meshoptimizer';
import * as T from 'three';
import { forTheWeb, isReady, placesOnce, pointsSeen, STEPS } from './phone-street-web.mjs';
import { loadStreet } from '../../waterfront/phone-race/street.js';

test('corners in one place share it, and their order stays', () => {
  const whole = Int32Array.from([1, 2, 3, 4, 5, 6, 1, 2, 3, 1, 2, 4]), { places, which } = placesOnce(whole);
  assert.deepEqual([...places], [1, 2, 3, 4, 5, 6, 1, 2, 4]); assert.deepEqual([...which], [0, 1, 0, 2]);
  assert.deepEqual([...which].flatMap((at) => [...places.subarray(at * 3, at * 3 + 3)]), [...whole]);
});

test('a picture is as many points high as the title view can show of it', () => {
  // A wall 4 m wide and 3 m high, 220 m from the start; the picture lies on every 2 m of it.
  const wall = (m) => ({ streams: { p: Float32Array.from([-2, 0, -220, 2, 0, -220, -2, 3, -220, 2, 3, -220]), uv: Float32Array.from([0, 0, 2, 0, 0, 1.5, 2, 1.5]), m: Uint8Array.from(Array(4).fill(m).flat()) }, index: Uint32Array.from([0, 1, 2, 2, 1, 3]) });
  const { a, b, n } = pointsSeen(wall([3, 2, 0, 0]), { x: 0, z: 0 });
  assert.equal(b.size, 0); assert.deepEqual([...a.keys()], [2]); assert.deepEqual([...n.keys()], [1]);
  assert.ok(a.get(2) > 2 * 2000 / 220 && a.get(2) < 2 * 2000 / 190, `${a.get(2)} points`); // (2 m, a little nearer than it stands)
  const near = pointsSeen(wall([3, 0, 0, 0]), { x: 0, z: -200 });
  assert.ok(near.a.get(2) > 1000, 'close to the start it stays whole');
  const plain = wall([3, 0, 0, 0]); plain.streams.uv.fill(.5);
  assert.equal(pointsSeen(plain, { x: 0, z: 0 }).a.size, 0, 'one point of the picture on the whole wall');
});

// ---- the whole way: one street, packed for the app and for the website, and loaded by the game ----

let state = 7;
const random = () => (state = state * 48271 % 2147483647) / 2147483647, some = (n) => Math.floor(random() * n);
const COUNT = { a: 9, b: 6, n: 5 }, KINDS = { f: Float32Array, b: Int8Array, B: Uint8Array };

/** A small street in the app's files: walls in 24 pieces, a far city, six shapes of trees and nine places for them. */
async function writeStreet(dir) {
  await MeshoptEncoder.ready;
  const blocks = [], classes = {}; let at = 0;
  const put = (bytes) => { const pad = (4 - bytes.length % 4) % 4, start = at; blocks.push(bytes, new Uint8Array(pad)); at += bytes.length + pad; return [start, bytes.length]; };
  const bytesOf = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  function add(cls, streams, quads, bits) {
    const chunks = [], index = [], arrays = Object.fromEntries(Object.entries(streams).map(([key, [type, items]]) => [key, new KINDS[type](quads * bits.length * 4 * items)]));
    bits.forEach((seen, piece) => {
      const start = index.length, x = piece * 20;
      for (let q = 0; q < quads; q++) {
        const v = (piece * quads + q) * 4, layer = [[0, 1 + some(COUNT.a), 129 + some(COUNT.b)][some(3)], [0, 1 + some(COUNT.n)][some(2)], some(200), 0];
        for (let k = 0; k < 4; k++) for (const [key, [type, items]] of Object.entries(streams)) for (let d = 0; d < items; d++) {
          arrays[key][(v + k) * items + d] = key === 'p' ? [x + q + (k & 1), k >> 1, q * .37][d] : key === 'uv' ? [k & 1, k >> 1][d] * 1.5 : key === 'm' ? layer[d] : type === 'b' ? some(250) - 125 : some(255);
        }
        index.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
      }
      chunks.push([start, index.length - start, x, 0, 0, x + quads + 1, 1, quads, ...seen]);
    });
    const corners = quads * bits.length * 4, own = Uint16Array.from(index);
    classes[cls] = { corners, streams: Object.fromEntries(Object.entries(streams).map(([key, [type, items]]) => [key, [type, items, ...put(MeshoptEncoder.encodeVertexBuffer(bytesOf(arrays[key]), corners, items * arrays[key].BYTES_PER_ELEMENT))]])), index: [own.length, ...put(MeshoptEncoder.encodeIndexBuffer(bytesOf(own), own.length, 2))], chunks };
  }
  const looks = { p: ['f', 3], nr: ['b', 4], c: ['B', 4], m: ['B', 4], uv: ['f', 2] }, bits = Array.from({ length: 24 }, (_, i) => (i < 20 ? [(1 << i) >>> 0, 0, i % 3] : [0, 1 << (i - 20), 1]));
  add('far', { p: ['f', 3], c: ['B', 4] }, 3, bits.slice(0, 4)); add('solid', looks, 5, bits); add('leaf', looks, 2, bits.slice(0, 7));
  for (const cls of ['treeBark', 'treeLeaf']) add(cls, looks, 3, Array.from({ length: 8 }, () => [0, 0, 1]));
  const shapes = (i) => ({ bark: i, leaves: i }), kinds = { 1: { 0: shapes(0), 1: shapes(1), 2: shapes(2) }, '1.1': { 0: shapes(3), 1: shapes(4), 2: shapes(5), shade: { bark: 4, leaves: 6 } }, 2: { 0: { bark: -1, leaves: 7 }, 1: shapes(1) } };
  const places = Array.from({ length: 9 }, (_, i) => [['1', '1.1', '2'][i % 3], i < 8 ? 1 << i : 0, i < 8 ? 0 : 1, i % 2 ? [.5, .6, .4] : null, 1, 0, 0, 0, 1, 0, 0, 0, 1, i * 20, 0, 5]);
  const files = [], pictures = {}; let end = 0;
  for (const [stack, px] of [['a', 512], ['b', 256], ['n', 256]]) pictures[stack] = { px, layers: Array.from({ length: COUNT[stack] }, (_, i) => { const bytes = Buffer.from(`picture ${stack}${i} ${'.'.repeat(i)}`); files.push(bytes); end += bytes.length; return [end - bytes.length, bytes.length]; }) };
  fs.writeFileSync(`${dir}/street-shapes.bin`, Buffer.concat(blocks)); fs.writeFileSync(`${dir}/street-pictures.bin`, Buffer.concat(files));
  fs.writeFileSync(`${dir}/street-list.json`, JSON.stringify({ version: 1, bin: 85, classes, pictures, trees: { kinds, places } }));
}

/** The game's own loader, with a pretend graphics chip that writes down which picture lies in which layer. */
async function openWith(dir) {
  const stacks = new Map(); let bound = null;
  const gl = new Proxy({ createTexture: () => ({}), getExtension: () => null, texSubImage3D: (...it) => { stacks.get(bound)[it[4]] = it.at(-1).text; } }, { get: (own, key) => own[key] ?? (/^[a-z]/.test(key) ? () => {} : key) });
  const renderer = { getContext: () => gl, shadowMap: { render() {} }, state: { activeTexture() {}, pixelStorei() {}, unbindTexture() {}, bindTexture(_, handle) { bound = handle; if (!stacks.has(handle)) stacks.set(handle, []); } } };
  const material = (name) => new T.MeshStandardMaterial({ name }), shared = { roadUv: material('roadUv'), road: material('road'), ground: material('ground'), buildingFlat: material('walls') };
  const get = async (url) => { const bytes = fs.readFileSync(url); return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length); };
  const street = await loadStreet({ renderer, shared, base: `${dir}/`, get });
  return { street, stacks: () => [...stacks.values()] };
}

/** Every triangle that the street holds, by the kind of its mesh, with the pictures it wears: { [name]: sorted list of texts }. */
function holds({ street: { group }, stacks }) {
  const [a, b, n] = stacks(), all = {}, done = new Map(), picture = (first, second) => `${first === 0 ? '-' : first < 129 ? a[first - 1] : b[first - 129]}|${second === 0 ? '-' : n[second - 1]}`;
  for (const mesh of group.children) {
    const { attributes, index, drawRange } = mesh.geometry, tree = mesh.isInstancedMesh, before = done.get(index) ?? done.set(index, new Set()).get(index), what = `${mesh.name} ${tree ? drawRange.start : ''}`;
    if (before.has(what)) continue; // (many meshes draw parts of one list)
    before.add(what);
    const row = (i) => Object.entries(attributes).map(([name, it]) => { const v = [...it.array.subarray(i * it.itemSize, (i + 1) * it.itemSize)]; return name === 'fcMat' ? `${picture(v[0], v[1])} ${v.slice(2)}` : name === 'position' ? v.map((it) => Math.round(it / STEPS.p)) : name === 'fcUv' ? v.map((it) => Math.round(it / STEPS.uv)) : v; }).join(' ');
    const start = tree ? drawRange.start : 0, end = tree ? start + drawRange.count : index.count;
    for (let i = start; i < end; i += 3) (all[mesh.name] ??= []).push([0, 1, 2].map((k) => row(index.array[i + k])).sort().join(' / ')); // (a triangle may begin at another corner)
  }
  for (const name in all) all[name].sort();
  return all;
}

test('the street in two parts is the same street: every triangle, every tree and the picture on it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'street-test-')), web = path.join(dir, 'web');
  const before = globalThis.createImageBitmap;
  globalThis.createImageBitmap = async (blob) => ({ text: await blob.text(), close() {} });
  try {
    await writeStreet(dir);
    assert.equal(isReady(dir, web), false);
    await forTheWeb(dir, web);
    assert.equal(isReady(dir, web), true);
    const app = await openWith(dir), site = await openWith(web), whole = holds(app);
    assert.equal(app.street.more, null); assert.ok(whole['street:solid'].length === 24 * 5 * 2);
    // The first part: what can be seen from the first two stretches, and the trees without their close-up shapes.
    const first = holds(site), sizes = (of) => Object.fromEntries(Object.entries(of).map(([name, list]) => [name, list.length]));
    assert.equal(first['street:solid'].length, 2 * 5 * 2); assert.equal(first['street:far'].length, 2 * 3 * 2);
    assert.ok(Object.keys(first).every((name) => !/:2:/.test(name)));
    for (const name in first) for (const triangle of first[name]) assert.ok(whole[name].includes(triangle), name);
    assert.equal(site.street.info().trees, 2);
    // Both parts together. The trees stand in the very next picture (their places are else looked up five times a second).
    const camera = new T.PerspectiveCamera(56, 2, .1, 9000), look = (x, away) => { camera.position.set(x, 4, away); camera.lookAt(x, 0, 0); camera.updateMatrixWorld(true); };
    const came = [], trees = () => site.street.group.children.filter((it) => /:tree-.*:[012]:/.test(it.name)).reduce((sum, it) => sum + it.count, 0);
    look(10, 60); site.street.setPlace(0); site.street.update(camera, 10);
    const stood = trees(); assert.ok(stood > 0);
    await site.street.more(async (meshes) => { came.push(meshes.length); });
    site.street.update(camera, 10.02); assert.equal(trees(), stood);
    const all = holds(site);
    assert.deepEqual(sizes(all), sizes(whole)); assert.deepEqual(all, whole);
    assert.ok(came.every((n) => n > 0) && came.length === 4, 'three classes and the trees, each with its meshes');
    // From every place of the race the same pieces and trees are open.
    const drawn = new Set();
    for (const away of [12, 60, 300]) for (let s = 0; s < 24 * 85; s += 85) {
      look(s / 85 * 20, away);
      const shown = [app, site].map(({ street }) => { street.setPlace(s); street.update(camera, 100 + s); return { ...street.info(), instances: street.group.children.filter((it) => it.isInstancedMesh).map((it) => `${it.name} ${it.count}`).sort() }; });
      for (const it of shown) { delete it.picturesMB; delete it.shapesMB; delete it.draws; }
      assert.deepEqual(shown[1], shown[0], `at ${s} m`);
      for (const it of shown[0].instances) if (!/ 0$/.test(it)) drawn.add(it.split(' ')[0]);
    }
    assert.ok(['0', '1', '2'].every((shape) => [...drawn].some((name) => name.includes(`:${shape}:`))), 'near, middle and far trees were seen');
    // A new street needs a new copy for the website.
    fs.appendFileSync(`${dir}/street-pictures.bin`, 'x'); assert.throws(() => isReady(dir, web), /another street/);
    for (const kind of ['shapes', 'pictures']) fs.rmSync(`${dir}/street-${kind}.bin`);
    assert.equal(isReady(dir, web), true, 'the website needs only its own files');
  } finally { globalThis.createImageBitmap = before; fs.rmSync(dir, { recursive: true }); }
});
