// Exercise the actual closed cab under the same optics and rear-light controls as vehicle.js.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Box3, Group, Raycaster, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createTaxiLighting, lampWeather, setLampWeather } from '../../taxi-lighting/index.js';

const bytes = await readFile(new URL('./cab.glb', import.meta.url));
const { scene } = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
scene.updateMatrixWorld(true);

test('closed cab projector faces remain visible at all four runtime bulb centres', () => {
  // vehicle.js uses fixed projector centres for the closed cab. A grille or a
  // daytime guide covering any of these points would mask the beam in the lens.
  for (const side of [-1, 1]) {
    for (const [x, y] of [[.545, .694], [.695, .708]]) {
      const ray = new Raycaster(new Vector3(side * x, y, -3), new Vector3(0, 0, 1));
      const [hit] = ray.intersectObject(scene, true);
      assert.equal(hit?.object.material.name, 'light_headlight');
      assert.ok(Math.abs(hit.point.z + 2.254) < .002, 'lens surface at the projector centre');
    }
  }
});

test('closed cab isolates the high stop lamp behind glass and keeps reverse separate', (t) => {
  const previous = lampWeather.id;
  t.after(() => setLampWeather(previous));
  const body = new Group(), model = new Group();
  body.add(model);
  // Mount the lenses alone, without the canvas-based taxi decals.
  scene.traverse(mesh => {
    if (!mesh.isMesh || !['light_taillight', 'light_reverse'].includes(mesh.material.name)) return;
    const lens = mesh.clone();
    mesh.matrixWorld.decompose(lens.position, lens.quaternion, lens.scale);
    model.add(lens);
  });
  const lamps = createTaxiLighting({ model, body });
  const sample = (speed, brake) => {
    lamps.update({ speed }, brake, 1);
    return lamps.info();
  };
  lamps.setWeather('dusk');
  const cruise = sample(8, false), braking = sample(4, true), reversing = sample(-2, false);
  assert.ok(cruise.tailIntensity > 0 && cruise.chmslIntensity === 0);
  assert.ok(braking.tailIntensity > cruise.tailIntensity && braking.chmslIntensity > 0 && braking.reverseIntensity === 0);
  assert.ok(reversing.reverseIntensity > 0 && reversing.chmslIntensity < .001);
  const stop = model.getObjectByName('chmsl');
  // splitTriangles shares vertex storage between the two circuits. Only the
  // indices referenced by the centre stop channel contribute to its bounds.
  const { min, max } = new Box3().setFromBufferAttribute(stop.geometry.toNonIndexed().attributes.position);
  assert.ok(min.z > 1 && max.z < 1.9 && min.y > .95, 'only the parcel-shelf lens moved to the centre stop channel');
  const sightline = new Raycaster(new Vector3(0, (min.y + max.y) / 2, 3), new Vector3(0, 0, -1));
  const hits = sightline.intersectObject(scene, true);
  assert.equal(hits[0]?.object.material.name, 'glass');
  assert.equal(hits.find(hit => hit.object.material.name !== 'glass')?.object.material.name, 'light_taillight');
});
