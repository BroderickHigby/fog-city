import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import * as THREE from 'three';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { CUT, STAGES, crownColors, crownLights, crownStone, crownTower } from './ferry-crown.js';

const triangles = (g) => (g.index?.count ?? g.attributes.position.count) / 3;
/** Width of a shape between two heights. */
function width(g, y0, y1) {
  const p = g.attributes.position; let w = 0;
  for (let i = 0; i < p.count; i++) if (p.getY(i) >= y0 - .01 && p.getY(i) <= y1 + .01) w = Math.max(w, Math.abs(p.getX(i)) * 2);
  return w;
}

// Measured on the photo of 2011-05-24 (Commons, "Ferry Building" from a raised place), with the shaft's 11.4 m as the scale.
const PHOTO = { 'belfry': [5.9, 11.2], 'block 1': [1.8, 10.5], 'block 2': [1.7, 8.3], 'block 3': [1.3, 7.5], 'square stage': [4.9, 6.1], 'lower colonnade': [3.2, 4.0], 'upper colonnade': [2.5, 2.5], 'dome': [2.2, 2.7] };

test('each stage of the crown has the height and width of the photo, to a tenth', () => {
  const stone = crownStone(), colors = crownColors();
  for (const [name, y0, y1, wide] of STAGES) {
    const [h, w] = PHOTO[name];
    assert.ok(Math.abs((y1 - y0) / h - 1) <= .1, `${name}: ${y1 - y0} m high`);
    assert.ok(Math.abs(wide / w - 1) <= .1, `${name}: ${wide} m wide`);
    const at = name === 'dome' ? [colors, y0, y0 + .5] : /colonnade/.test(name) ? [stone, y0 + .3, y1 - .3] : /block/.test(name) ? [stone, y1 - .3, y1 - .01] : [stone, y1 - 1.55, y1 - .95]; // blocks at their lip, open stages at the head of their piers
    if (/colonnade/.test(name)) { // the columns have no point between their ends: look for them from the side
      const ray = new THREE.Raycaster(), mesh = new THREE.Mesh(stone, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      let reach = 0;
      for (let x = 0; x < 3; x += .02) { ray.set(new THREE.Vector3(x, (y0 + y1) / 2, 9), new THREE.Vector3(0, 0, -1)); if (ray.intersectObject(mesh).length) reach = x; }
      assert.ok(Math.abs(reach * 2 / w - 1) <= .1, `${name}: ${(reach * 2).toFixed(2)} m drawn`);
    } else { const drawn = width(...at); assert.ok(Math.abs(drawn / w - 1) <= .1, `${name}: ${drawn.toFixed(2)} m drawn`); }
  }
  colors.computeBoundingBox(); assert.ok(Math.abs(colors.boundingBox.max.y - 81.4) < .3, 'the pole');
});

test('the faces of the crown look outward', () => {
  for (const g of [crownStone(), crownLights()]) {
    const p = g.attributes.position, n = g.attributes.normal, [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3()), v = new THREE.Vector3(); let wrong = 0;
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
      if (b.sub(a).cross(c.sub(a)).dot(v.fromBufferAttribute(n, i)) < -1e-6) wrong++;
    }
    assert.equal(wrong, 0);
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial()), ray = new THREE.Raycaster();
    if (g.boundingBox === null) g.computeBoundingBox();
    if (g.boundingBox.max.y > 71.1) for (const y of [53.4, 62.9, 67.45]) { ray.set(new THREE.Vector3(.4, y, 20), new THREE.Vector3(0, 0, -1)); assert.ok(ray.intersectObject(mesh)[0]?.point.z > 0, `front at ${y}`); }
  }
});

for (const file of ['../../public/models/ferry-building.glb', './ferry-preview.glb']) test(`the crown takes the place of the old top: ${file.split('/').at(-1)}`, async (t) => {
  const previous = { self: globalThis.self, createImageBitmap: globalThis.createImageBitmap };
  globalThis.self = globalThis; globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
  t.after(() => { for (const [k, v] of Object.entries(previous)) if (v === undefined) delete globalThis[k]; else globalThis[k] = v; });
  const bytes = await readFile(new URL(file, import.meta.url));
  const { scene } = await createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  const count = () => { let n = 0; for (const name of ['tower', 'tower_outline_lights', 'Ferry tower crown']) scene.getObjectByName(name)?.traverse((o) => { if (o.isMesh) n += triangles(o.geometry); }); return n; };
  const before = count(), crown = crownTower(scene);
  assert.ok(crown);
  assert.ok(count() < before, `${count()} triangles, ${before} before`);
  assert.equal(crownTower(scene), null, 'once only');
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(crown);
  assert.ok(Math.abs(box.min.y - (47 + .61)) < .1 || Math.abs(box.min.y - (46.95 + .61)) < .1, `foot ${box.min.y}`);
  const tower = scene.getObjectByName('tower'), walls = scene.getObjectByName('tower_90');
  assert.equal(walls.parent, tower, 'the floodlight of the night finds it');
  assert.equal(walls.material.name, 'tower_sandstone_trim');
  const top = new THREE.Box3().setFromObject(walls);
  assert.ok(Math.abs(top.min.y - 47.56) < .1 && Math.abs(top.max.y - 71.73) < .2, `the walls stand from ${top.min.y} to ${top.max.y}`);
  const { normal, tangent } = walls.geometry.attributes, n = new THREE.Vector3(), a = new THREE.Vector3();
  for (let i = 0; i < normal.count; i++) assert.ok(Math.abs(n.fromBufferAttribute(normal, i).dot(a.fromBufferAttribute(tangent, i))) < .02, 'no wall is black');
  walls.removeFromParent();
  const old = new THREE.Box3().setFromObject(tower);
  assert.ok(old.max.y < CUT + .7, `the old tower ends at ${old.max.y}`);
});
