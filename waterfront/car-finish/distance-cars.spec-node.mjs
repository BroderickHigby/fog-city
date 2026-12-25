import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { CAR_SCREEN, carPixels, carScreen, fleetTier } from '../fleet-tiers.mjs';
import { bodyLength, bodySize, createDistanceCars, distanceBodies, FADE_M, fadeAt, LARGE_PX, SMALL_PX, UNIT } from './distance-cars.js';
import { DRAWN_M, TRAFFIC_END_M, createWhole } from '../traffic-view.js';
import { RESPAWN_HIDDEN } from '../traffic.mjs';
import { electricVehicles, sportsVehicles, streetVehicles } from '../street-vehicles.mjs';

const file = new URL('../../public/models/waterfront-fleet/distance-bodies.glb', import.meta.url);
const bodies = await distanceBodies(() => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(new Uint8Array(readFileSync(file)).buffer, ''));

test('every street car has three distance bodies of its own size, on the road, within budget', () => {
  for (const spec of [...streetVehicles, ...electricVehicles, ...sportsVehicles]) for (const [size, most] of [[1, 2400], [2, 850], [3, 190]]) {
    const g = bodies.get(`${spec.id}:${size}`), name = `${spec.id} ${size}`;
    assert.ok(g, name);
    assert.ok(g.index.count / 3 < most, name + ' triangles ' + g.index.count / 3);
    assert.ok(Math.abs(bodyLength(g) - spec.lengthM) < 0.25, `${name} length ${bodyLength(g)} for ${spec.lengthM}`);
    assert.ok(Math.abs(g.boundingBox.min.y * UNIT) < 0.05, name + ' stands at ' + g.boundingBox.min.y * UNIT);
    // paint, glass, metal and rubber are all there
    const finish = new Set(Array.from({ length: g.attributes.color.count }, (_, i) => Math.round(g.attributes.color.getW(i) * 3)));
    assert.deepEqual([...finish].sort().filter((f) => size < 3 || f !== 1), size < 3 ? [0, 1, 2, 3] : [0, 2, 3], name);
  }
  assert.ok(readFileSync(file).length < 420_000);
});

test('a car changes its body by its size on the screen, and does not flicker at the edge', () => {
  const was = CAR_SCREEN.perM, camera = new T.PerspectiveCamera(60, 1.6);
  try {
    carScreen(camera, 1050);
    const plain = carPixels(60);
    carScreen(camera, 2100);
    assert.ok(Math.abs(carPixels(60) / plain - 2) < 1e-9, 'twice as large on a picture twice as fine');
    const fine = [30, 100].map((d) => fleetTier(d));
    carScreen(camera, 1050);
    assert.ok(fleetTier(30) >= fine[0] && fleetTier(100) >= fine[1], 'a finer picture keeps the full bodies farther out');
  } finally { CAR_SCREEN.perM = was; }
  assert.equal(bodySize(LARGE_PX + 0.1), 1);
  assert.equal(bodySize(LARGE_PX - 0.1), 2);
  assert.equal(bodySize(LARGE_PX - 0.1, 1), 1);
  assert.equal(bodySize(LARGE_PX + 0.1, 2), 2);
  assert.deepEqual([bodySize(SMALL_PX + 0.1), bodySize(SMALL_PX - 0.1), bodySize(SMALL_PX - 0.1, 2), bodySize(SMALL_PX + 0.1, 3)], [2, 3, 2, 3]);
});

test('a layer draws the cars it is given and hides the slots it no longer needs', () => {
  const parent = new T.Group(), layer = createDistanceCars(parent, bodies, { families: ['sedan', 'cargo-van'], capacity: 3 });
  const at = new T.Matrix4().makeTranslation(10, 2, -30), read = new T.Matrix4(), red = new T.Color(1, 0, 0);
  layer.begin();
  assert.equal(layer.put('sedan', 1, at, red), 0);
  assert.equal(layer.put('cargo-van', 2, at, red), 1);
  assert.equal(layer.put('surf-wagon', 1, at, red), -1, 'a family it does not hold');
  assert.equal(layer.put('sedan', 2, at, red), 2);
  assert.equal(layer.put('sedan', 2, at, red), -1, 'full');
  layer.finish();
  assert.ok(layer.mesh.visible);
  layer.mesh.getMatrixAt(0, read);
  assert.deepEqual(new T.Vector3().setFromMatrixPosition(read).toArray(), [10, 2, -30]);
  layer.move(0, new T.Matrix4().makeTranslation(1, 0, 0));
  layer.mesh.getMatrixAt(0, read);
  assert.equal(read.elements[12], 1);
  layer.begin(); layer.put('sedan', 1, at, red); layer.finish();
  assert.deepEqual([0, 1, 2].map((i) => layer.mesh.getVisibleAt(i)), [true, false, false]);
  layer.begin(); layer.finish();
  assert.equal(layer.mesh.visible, false);
  // a phone's layer holds the two smaller bodies only
  const small = createDistanceCars(parent, bodies, { families: ['sedan'], capacity: 1, sizes: [2, 3] });
  small.begin();
  assert.equal(small.put('sedan', 1, at, red), 0);
  assert.equal(small.info().triangles, bodies.get('sedan:2').index.count / 3);
  layer.dispose(); small.dispose();
  assert.equal(parent.children.length, 0);
});

test('phones: the bodies take less room than the plain cars they replace', async () => {
  const { buildKit } = await import('../street-life/kit.mjs');
  const { REAL_CAR_MODELS } = await import('../street-life/kerb-cars.mjs');
  const kit = Object.entries(buildKit()).filter(([n]) => /^car(far)?-/.test(n)).map(([, g]) => g);
  // (the plain cars lay in both street-life meshes: 14 floats a vertex, 16-bit corners)
  const before = 2 * kit.reduce((s, g) => s + g.vertexCount * 14 * 4 + g.idx.length * 2, 0);
  const after = Object.values(REAL_CAR_MODELS).flatMap((id) => [bodies.get(id + ':2'), bodies.get(id + ':3')]).reduce((s, g) => s + g.index.count * 2
    + Object.values(g.attributes).reduce((n, a) => n + a.count * a.itemSize * a.array.BYTES_PER_ELEMENT, 0), 0);
  console.log('plain cars', before, 'bytes, bodies', after);
  assert.ok(after < before);
});

test('a car dissolves over the last metres of its layer, and nothing is left of it where the drawing stops', () => {
  assert.equal(fadeAt(100, 380), 1);
  assert.equal(fadeAt(380 - FADE_M, 380), 1);
  assert.equal(fadeAt(380 - FADE_M / 2, 380), 0.5);
  assert.equal(fadeAt(380, 380), 0);
  // each car holds the distance where its own layer ends (the shader reads it in the fourth part of the color)
  const parent = new T.Group(), layer = createDistanceCars(parent, bodies, { families: ['sedan'], capacity: 2, end: 318 });
  const at = new T.Matrix4(), red = new T.Color(1, 0, 0), read = new T.Vector4();
  layer.begin(); layer.put('sedan', 1, at, red); layer.put('sedan', 1, at, red, 175); layer.finish();
  assert.deepEqual([0, 1].map((i) => layer.mesh.getColorAt(i, read).toArray()), [[1, 0, 0, 318], [1, 0, 0, 175]]);
  layer.dispose();
  // moving cars: the eye may be 10 m behind the player's car, and a car joins a street past the drawn range
  assert.ok(fadeAt(DRAWN_M - 10, TRAFFIC_END_M) === 0 && DRAWN_M < RESPAWN_HIDDEN);
});

test('a body is whole once its paint and its pictures were drawn; a board the car does not carry does not count', () => {
  const drawn = new Set(), whole = createWhole((o) => drawn.has(o)), body = new T.Group();
  const mesh = (material) => { const m = new T.Mesh(new T.BufferGeometry(), new T.MeshStandardMaterial(material)); body.add(m); return m; };
  const paint = mesh({ name: 'paint' }), trim = mesh({ map: new T.Texture() }), board = mesh({ map: new T.Texture() });
  mesh({ name: 'light_headlight' });
  board.visible = false; body.visible = false;
  assert.equal(whole(body), false);
  drawn.add(paint); assert.equal(whole(body), false);
  drawn.add(trim); assert.equal(whole(body), true);
  drawn.clear(); assert.equal(whole(body), true, 'for good');
});
