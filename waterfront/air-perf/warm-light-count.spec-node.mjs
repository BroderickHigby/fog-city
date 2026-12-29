// Three r186 gathers visible lights from the target scene and the warm-up
// root, then visits materials on the root independently.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { BUDGET, installLightBalance, registerSpot } from './light-balance.js';

function count(root, camera, target = null) {
  const lights = [], meshes = [];
  const collect = (o) => { if (o.isLight && o.layers.test(camera.layers)) lights.push(o); };
  (target ?? root).traverseVisible(collect);
  if (target && root !== target) root.traverseVisible(collect);
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  return { lights, meshes };
}

for (const [quality, budget] of Object.entries(BUDGET)) {
  test(`warming the taxi uses the same spot count as drawing it on ${quality}`, () => {
    const city = new T.Scene(), camera = new T.PerspectiveCamera();
    const renderer = { compile: count, render: count };
    const car = new T.Group(), body = new T.Group(), mesh = new T.Mesh();
    const beams = [registerSpot(new T.SpotLight()), registerSpot(new T.SpotLight())];
    body.add(mesh, ...beams);
    car.add(body);
    installLightBalance({ renderer, scene: city, budget });

    const check = () => {
      const warmed = renderer.compile(body, camera, city);
      assert.deepEqual(warmed.meshes, [mesh]);
      assert.equal(warmed.lights.length, budget);
      assert.equal(body.parent, car);
      assert.ok(beams.every((beam) => beam.visible));
    };
    check(); // still loading
    car.visible = false;
    city.add(car);
    check(); // the race hides the chassis while warming the visible body
    car.visible = true;
    check(); // lights already visible through the city
    const drawn = renderer.render(city, camera);
    assert.equal(drawn.lights.length, budget);
    assert.ok(beams.every((beam) => drawn.lights.includes(beam)));

    for (let i = 0; i < budget; i++) city.add(registerSpot(new T.SpotLight()));
    check();
    assert.equal(renderer.compile(city, camera).lights.length, budget);
    assert.equal(renderer.render(city, camera).lights.length, budget);
    assert.ok(city.children.filter((o) => o.isSpotLight && o.intensity).every((o) => o.visible));
  });
}

test('batched warm-up keeps unrelated lights and preserves other scenes and disabled mode', () => {
  const city = new T.Scene(), camera = new T.PerspectiveCamera(), other = new T.Scene();
  const renderer = { compile: count, render: count };
  const beam = registerSpot(new T.SpotLight()), lamp = new T.PointLight(), spot = new T.SpotLight();
  const objects = [new T.Group().add(beam, new T.Mesh()), new T.Group().add(lamp, spot, new T.Mesh())];
  const batch = {
    traverse: (visit) => objects.forEach((o) => o.traverse(visit)),
    traverseVisible: (visit) => objects.forEach((o) => o.traverseVisible(visit)),
  };
  installLightBalance({ renderer, scene: city, enabled: false });
  assert.deepEqual(renderer.compile(batch, camera, city).lights, [beam, lamp, spot]);
  installLightBalance({ renderer, scene: city, budget: 3 });
  assert.deepEqual(renderer.compile(batch, camera, other).lights, [beam, lamp, spot]);
  const warmed = renderer.compile(batch, camera, city);
  assert.deepEqual(warmed.lights.slice(3), [lamp, spot]);
  assert.equal(warmed.meshes.length, 2);
});
