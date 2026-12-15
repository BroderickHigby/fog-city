// Shader programs of objects compiled ahead of their first draw (2026-12-14): a compile against the city counts
// the city's lights only.   node --test waterfront/air-perf/warm-light-count.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';

const box = (material, x, z, visible = true) => {
  const m = new T.Mesh(new T.BoxGeometry(1, 1, 1), material);
  m.position.set(x, 0, z); m.visible = visible; m.geometry.computeBoundingSphere(); m.updateMatrixWorld();
  return m;
};
const viewOf = (scene) => {
  const camera = new T.PerspectiveCamera(60, 1.6, 0.1, 1000);
  camera.position.set(0, 0, 0); camera.lookAt(0, 0, -1); camera.updateMatrixWorld();
  scene.updateMatrixWorld();
  return camera;
};

test('light balance: a compile of objects against the city counts the city\'s lights once', async () => {
  const { installLightBalance, registerSpot, withoutLights } = await import('./light-balance.js');
  const scene = new T.Scene();
  const inCity = new T.Group(), beam = registerSpot(new T.SpotLight(0xffffff, 5));
  inCity.add(beam, box(new T.MeshBasicMaterial(), 0, -5));
  scene.add(inCity);
  const arriving = new T.Group(); // (a car warmed before it joins the scene, with its two head beams)
  arriving.add(registerSpot(new T.SpotLight(0xffffff, 5)), registerSpot(new T.SpotLight(0xffffff, 5)), box(new T.MeshBasicMaterial(), 0, -8));
  // three r186's compile: the target's shown lights, then the root's when it is another object.
  const counted = [];
  const renderer = {
    render() {},
    compile(root, camera, target = null) {
      let spots = 0, meshes = 0;
      const count = (o) => { if (o.isSpotLight) spots++; };
      (target ?? root).traverseVisible(count);
      if (target && root !== target) root.traverseVisible(count);
      root.traverse((o) => { if (o.isMesh) meshes++; });
      counted.push({ spots, meshes });
      return new Set();
    },
  };
  const stats = installLightBalance({ renderer, scene, budget: 8 });
  assert.equal(stats.on, true);
  const camera = viewOf(scene);
  renderer.compile(scene, camera);
  renderer.compile(arriving, camera, scene); // not in the city yet
  renderer.compile(inCity, camera, scene); // in the city already
  const stand = { list: [inCity, arriving], traverse(f) { this.list.forEach((o) => o.traverse(f)); }, traverseVisible(f) { this.list.forEach((o) => o.traverseVisible(f)); } };
  renderer.compile(stand, camera, scene); // (warm.js's stand-in for several objects)
  assert.deepEqual(counted, [{ spots: 8, meshes: 1 }, { spots: 8, meshes: 1 }, { spots: 8, meshes: 1 }, { spots: 8, meshes: 2 }]);
  // The stand-in three walks keeps every material and shows no light.
  let lights = 0, all = 0;
  const bare = withoutLights(arriving);
  bare.traverseVisible(() => lights++); bare.traverse(() => all++);
  assert.deepEqual([lights, all], [0, 4]);
});
