// The relief picture of people (folds, seams, faces) is lit from the side of the light only when a body's tangents lie in
// its skin and follow the picture (issue 873). Every body file that the game draws, put together as the game does it.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { DataTexture, TextureLoader, Vector3 } from 'three';
import { compactCrowdAvatar } from '../../src/render/crowd-avatar-compact.ts';
import { CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { PLAYER_BODY_FILE, PlayerBodies } from '../../src/render/player-body.ts';
import { DAX_FILE, DRIVER_FILE } from './roster.mjs';

const root = new URL('../../public/', import.meta.url);
const web = '../waterfront/assets/web-models/', webDriver = '../waterfront/assets/driver-web.glb'; // (the smaller copies that the website loads)
const files = ['', web].flatMap(at => readdirSync(new URL(at + 'models/crowd/', root)).filter(name => name.endsWith('.glb')).map(name => at + 'models/crowd/' + name));

/** Means over the surface: `into` the skin (|normal . tangent|, 0 is right), along the picture's right side and up (1 is right). */
function directions({ geometry: { index, attributes }, material }) {
  const { position, normal, tangent } = attributes, at = attributes[material.normalMap.channel ? 'uv' + material.normalMap.channel : 'uv'];
  const p = [0, 1, 2].map(() => new Vector3()), n = new Vector3(), t = new Vector3(), sum = { into: 0, right: 0, up: 0 };
  let all = 0;
  for (let i = 0; i < index.count; i += 3) {
    const v = [0, 1, 2].map(k => index.getX(i + k));
    v.forEach((k, j) => p[j].fromBufferAttribute(position, k));
    const e1 = p[1].clone().sub(p[0]), e2 = p[2].clone().sub(p[0]);
    const [du1, dv1, du2, dv2] = [1, 2].flatMap(k => [at.getX(v[k]) - at.getX(v[0]), at.getY(v[k]) - at.getY(v[0])]);
    const det = du1 * dv2 - du2 * dv1;
    if (Math.abs(det) < 1e-12) continue; // (hair has no relief: one point of the picture for all)
    const right = e1.clone().multiplyScalar(dv2).addScaledVector(e2, -dv1).divideScalar(det).normalize();
    const down = e2.clone().multiplyScalar(du1).addScaledVector(e1, -du2).divideScalar(det).normalize(); // (glTF: v grows downward)
    const area = e1.cross(e2).length();
    n.fromBufferAttribute(normal, v[0]); t.fromBufferAttribute(tangent, v[0]);
    sum.into += area * Math.abs(n.dot(t)); sum.right += area * t.dot(right);
    sum.up -= area * n.cross(t).multiplyScalar(tangent.getW(v[0])).dot(down); all += area;
  }
  return { into: sum.into / all, right: sum.right / all, up: sum.up / all };
}

const right = is => is.into < .1 && is.right > .9 && is.up > .9;

/** The files as the page reads them; only the browser's image decoder is replaced. */
function pictures(t) {
  const prior = globalThis.self;
  globalThis.self = globalThis;
  t.after(() => { if (prior === undefined) delete globalThis.self; else globalThis.self = prior; });
  t.mock.method(TextureLoader.prototype, 'load', (_, done) => {
    const map = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    queueMicrotask(() => done(map));
    return map;
  });
}
const bytes = async file => new Uint8Array(readFileSync(new URL(file, root)));

test('the folds and faces of everybody are lit from the side of the light', async t => {
  pictures(t);
  const readPixels = async () => ({ width: 1, height: 1, data: new Uint8Array(4) });
  for (const file of [...CROWD_FILES, DRIVER_FILE, DAX_FILE]) assert.ok(files.includes(file) && (file === DRIVER_FILE || files.includes(web + file)), file);
  for (const file of [...files, webDriver]) {
    const { scene } = await createGltfLoader().parseAsync((await bytes(file)).buffer, '');
    const body = await compactCrowdAvatar(scene, { readPixels }), is = directions(body);
    assert.ok(right(is), `${file}: ${JSON.stringify(is)}`);
  }
});

test('and a body that cannot be joined, which is drawn in its own parts', async t => {
  pictures(t);
  const { scene } = await createGltfLoader().parseAsync((await bytes(CROWD_FILES[0])).buffer, ''), parts = [];
  scene.traverse(o => { if (o.isMesh && o.material.normalMap) parts.push(o); });
  await assert.rejects(compactCrowdAvatar(scene, { readPixels: async () => { throw new Error('no picture'); } }));
  assert.equal(parts.length, 2, 'clothes and face');
  for (const part of parts) { const is = directions(part); assert.ok(right(is), `${part.material.name}: ${JSON.stringify(is)}`); }
});

test('and the player on foot, whose body keeps its three parts (on-foot.js)', async t => {
  pictures(t);
  for (const file of [DRIVER_FILE, webDriver, PLAYER_BODY_FILE]) {
    const bodies = await PlayerBodies.load(bytes, false, file, { driverGait: file !== PLAYER_BODY_FILE }), parts = [];
    t.after(() => bodies.dispose());
    bodies.gltf.scene.traverse(o => { if (o.isMesh && o.material.normalMap) parts.push(o); });
    assert.equal(parts.length, 2, 'clothes and face');
    for (const part of parts) { const is = directions(part); assert.ok(right(is), `${file} ${part.material.name}: ${JSON.stringify(is)}`); }
  }
});
