// Cold-start shader programs (2026-12-14): the staged warm-up, the gate's backlog, and compiles that count
// the city's lights only.   node --test waterfront/air-perf/cold-start-programs.spec-node.mjs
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

test('staged warm-up: what the view leaves out is kept for later, one per material and kind, shown and nearest first', async () => {
  const { inView, notInView } = await import('./start-queue.js');
  const scene = new T.Scene();
  const seenMat = new T.MeshBasicMaterial(), far = new T.MeshBasicMaterial(), near = new T.MeshBasicMaterial(), dark = new T.MeshBasicMaterial();
  const ahead = box(seenMat, 0, -20);
  const sameBehind = box(seenMat, 0, 15); // (the view compiles this material and kind already)
  const behindFar = box(far, 0, 80), behindFar2 = box(far, 0, 90), behindNear = box(near, 0, 10);
  const hiddenNear = box(dark, 0, 5, false);
  const instanced = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), seenMat, 2); // (same material, another program)
  instanced.position.set(0, 0, 40); instanced.geometry.computeBoundingSphere();
  scene.add(ahead, sameBehind, behindFar, behindFar2, behindNear, hiddenNear, instanced);
  const camera = viewOf(scene);
  const seen = inView(scene, camera);
  assert.deepEqual(notInView(scene, camera, seen), [behindNear, instanced, behindFar, hiddenNear]);
});

test('staged warm-up is opt-in: "all" by default; staged compiles the view now and hands on the rest', async () => {
  const { warmPrograms, warmInfo } = await import('./start-queue.js');
  const scene = new T.Scene();
  const ahead = box(new T.MeshBasicMaterial(), 0, -20), behind = box(new T.MeshBasicMaterial(), 0, 20);
  scene.add(ahead, behind);
  const camera = viewOf(scene);
  const calls = [];
  const renderer = {
    extensions: { get: (name) => (name === 'KHR_parallel_shader_compile' ? {} : null) }, debug: { checkShaderErrors: false },
    compile(root, cam, target) { const got = []; root.traverse((o) => { if (o.isMesh) got.push(o); }); calls.push({ got, target }); return new Set(got.map((o) => o.material)); },
  };
  // The default, and main.js's argument when the URL names no mode: the whole scene in one compile, as before.
  assert.equal(warmPrograms(renderer, scene, camera), 2);
  assert.equal(warmPrograms(renderer, scene, camera, 'all'), 2);
  assert.deepEqual(calls.map((c) => [c.got, c.target]), [[[ahead, behind], undefined], [[ahead, behind], undefined]]);
  assert.deepEqual({ ...warmInfo }, { view: 0, later: 0 });
  // No gate is installed in this process: the staged mode compiles the view first and then everything.
  calls.length = 0;
  assert.equal(warmPrograms(renderer, scene, camera, 'staged'), 3);
  assert.deepEqual(calls.map((c) => c.got), [[ahead], [ahead, behind]]);
  assert.equal(calls[0].target, scene);
  assert.deepEqual({ ...warmInfo }, { view: 1, later: 1 });
  calls.length = 0;
  assert.equal(warmPrograms(renderer, scene, camera, 'view'), 1);
  assert.equal(warmPrograms(renderer, scene, camera, '0'), 0);
  assert.equal(calls.length, 1);
  // Without background compile nothing is started ahead (the first draw compiles, as before).
  assert.equal(warmPrograms({ ...renderer, extensions: { get: () => null } }, scene, camera, 'staged'), 0);
});

test('gate backlog: a few objects per frame, in order, skipping what has a program by then', async () => {
  const { takeLater, LATER_BATCH, compileLater } = await import('./shader-gate.js');
  const done = new Set(['m2', 'm5b']);
  const has = (m) => done.has(m);
  const backlog = [{ material: 'm1' }, { material: 'm2' }, { material: ['m5a', 'm5b'] }, { material: 'm3' }, {}, { material: ['m2', 'm5b'] }, { material: 'm4' }];
  assert.equal(LATER_BATCH, 2);
  assert.deepEqual(takeLater(backlog, has).map((o) => o.material), ['m1', ['m5a', 'm5b']]);
  assert.deepEqual(takeLater(backlog, has).map((o) => o.material), ['m3', 'm4']);
  assert.deepEqual(takeLater(backlog, has), []);
  assert.equal(compileLater([{}]), false, 'with no gate installed nothing is kept');
});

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

test('the view culls as the draw does: bounds worked out, other layers and empty objects left out', async () => {
  const { inView } = await import('./start-queue.js');
  const scene = new T.Scene();
  const bare = (x, z) => { const m = new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial()); m.position.set(x, 0, z); return m; }; // (no bounds yet)
  const ahead = bare(0, -20), behind = bare(0, 20);
  const otherLayer = bare(0, -12); otherLayer.layers.set(3);
  const unseenMaterial = bare(0, -14); unseenMaterial.material.visible = false;
  const empty = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial(), 4); empty.position.set(0, 0, -16); empty.count = 0;
  const instancedBehind = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial(), 1); instancedBehind.setMatrixAt(0, new T.Matrix4().makeTranslation(0, 0, 30));
  const instancedAhead = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial(), 1); instancedAhead.setMatrixAt(0, new T.Matrix4().makeTranslation(0, 0, -30));
  scene.add(ahead, behind, otherLayer, unseenMaterial, empty, instancedBehind, instancedAhead);
  const got = [];
  inView(scene, viewOf(scene)).traverse((o) => got.push(o));
  assert.deepEqual(got, [ahead, instancedAhead]);
});
