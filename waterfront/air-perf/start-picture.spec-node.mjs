// The first picture on a phone or tablet: what is asked for when, what a frame draws, and when the menu opens.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { AT_ONCE, createStartPicture, END_MS, FIRST_USE_MS, LARGE, OPEN_MS, partsInView, sizeInPicture, STALL_MS } from './start-picture.js';

/** A camera at the origin that looks north, and boxes in front of it (or behind). */
function street(parts) {
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(60, 2, 0.1, 4000), meshes = {};
  for (const [name, size, distance, extra = {}] of parts) {
    const mesh = new T.Mesh(new T.BoxGeometry(size, size, size), extra.material ?? new T.MeshBasicMaterial({ name }));
    mesh.name = name; mesh.position.z = -distance; mesh.frustumCulled = extra.culled ?? true;
    scene.add(mesh); meshes[name] = mesh;
  }
  return { scene, camera, meshes };
}

/** three's renderer as the picture uses it: a program for each material, and another one once it has a map. The clock and
 *  the driver belong to the test: `chip.build(n)` links the oldest n programs. */
function chip({ parallel = true } = {}) {
  const properties = new Map(), programs = new Map(), queue = [], waited = [];
  const gpu = {
    time: 0, queue, waited,
    renderer: {
      extensions: { get: (name) => (parallel && name === 'KHR_parallel_shader_compile' ? {} : null) },
      debug: { checkShaderErrors: false },
      properties: { get(material) { if (!properties.has(material)) properties.set(material, {}); return properties.get(material); } },
      compile(objects, camera, scene) {
        assert.equal(scene.isScene, true);
        const materials = new Set();
        objects.traverse((object) => { for (const material of [object.material].flat()) { gpu.program(material); materials.add(material); } });
        return materials;
      },
    },
    /** three's getProgram(). */
    program(material) {
      const own = gpu.renderer.properties.get(material), key = material.name + (material.map ? ' with a map' : '');
      if (!programs.has(key)) { const program = { key, program: {}, ready: false, isReady() { return this.ready; } }; programs.set(key, program); queue.push(program); }
      own.programs ??= new Map();
      if (!own.programs.has(key)) { own.programs.set(key, programs.get(key)); own.uniforms = { of: key }; }
      own.currentProgram = programs.get(key);
      return own.currentProgram;
    },
    build(count = Infinity) { for (const program of queue.splice(0, count)) program.ready = true; },
    /** One frame of the game: the names of the parts it draws. `cost` is what a first draw takes. */
    frame(picture, scene, cost = 0) {
      gpu.time += 16;
      picture.frame();
      const drawn = [];
      scene.traverseVisible((object) => {
        if (!object.isMesh) return;
        for (const material of [object.material].flat()) {
          const turn = picture.over ? 1 : picture.turn(object, material);
          if (!turn) continue;
          const own = gpu.renderer.properties.get(material);
          if (own.__version !== material.version) { gpu.program(material); own.__version = material.version; }
          if (!own.currentProgram.ready) waited.push(own.currentProgram.key); // (three waits for the link here: the page stands still)
          assert.equal(own.uniforms.of, own.currentProgram.key, 'a program goes with its own uniforms');
          if (turn === 2) picture.spend(cost);
          drawn.push(object.name);
        }
      });
      return drawn;
    },
  };
  return gpu;
}
const picture = (gpu, { scene, camera }, more) => createStartPicture({ renderer: gpu.renderer, scene, camera, now: () => gpu.time, ...more });

test('a part is as large as its share of half the picture, and the camera can stand in it', () => {
  const { scene, camera, meshes } = street([['near', 2, 10], ['far', 2, 100], ['sky', 1, 1, { culled: false }], ['behind', 50, -60]]);
  scene.updateMatrixWorld(); camera.updateMatrixWorld();
  const near = sizeInPicture(meshes.near, camera), far = sizeInPicture(meshes.far, camera);
  assert.ok(near > 0.25 && near < 0.35, String(near));
  assert.ok(Math.abs(near / far - 10) < 0.01);
  assert.equal(sizeInPicture(meshes.sky, camera), 1);
  assert.deepEqual(partsInView(scene, camera).map((part) => part.object.name), ['far', 'near', 'sky'], 'the largest last, what is behind the camera left out');
  const lamps = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial(), 2);
  lamps.setMatrixAt(0, new T.Matrix4().makeTranslation(0, 0, -500)); lamps.setMatrixAt(1, new T.Matrix4().makeTranslation(0, 0, -5));
  lamps.updateMatrixWorld();
  assert.ok(sizeInPicture(lamps, camera) > 0.25, 'its nearest one counts');
});

test('the large parts are asked for before the start is built, then the rest, a few at a time', () => {
  const small = Array.from({ length: AT_ONCE + 5 }, (_, i) => ['small ' + i, 1, 200 + i]);
  const town = street([['road', 30, 40], ...small, ['tower', 60, 100]]), gpu = chip(), first = picture(gpu, town);
  first.ask();
  assert.ok(sizeInPicture(town.meshes['small 0'], town.camera) < LARGE);
  assert.deepEqual(gpu.queue.map((program) => program.key).sort(), ['road', 'tower']);
  first.ask();
  assert.equal(gpu.queue.length, 2, 'not asked for twice');
  first.open();
  gpu.build();
  gpu.frame(first, town.scene);
  assert.equal(gpu.queue.length, AT_ONCE);
  assert.equal(gpu.queue[0].key, 'small 0', 'the largest of them first');
  gpu.frame(first, town.scene);
  assert.equal(gpu.queue.length, AT_ONCE, 'no more while the driver has these');
  gpu.build(3);
  gpu.frame(first, town.scene);
  assert.equal(gpu.queue.length, AT_ONCE);
  assert.deepEqual(gpu.waited, []);
});

test('no frame waits for a program: the menu opens with the large parts, and the small ones follow', () => {
  const town = street([['road', 30, 40], ['shop', 1, 200], ['tower', 60, 100], ['driver', 1, 5, { culled: false }]]);
  const gpu = chip(), first = picture(gpu, town);
  first.ask(); first.open();
  assert.deepEqual(gpu.frame(first, town.scene), [], 'nothing is built yet');
  assert.equal(first.ready(), false);
  gpu.build(2);
  assert.equal(gpu.frame(first, town.scene).length, 2);
  assert.equal(first.ready(), false);
  assert.deepEqual(gpu.frame(first, town.scene), [], 'behind the loading bar a part is drawn once');
  gpu.build(1);
  assert.equal(gpu.frame(first, town.scene).length, 1);
  assert.equal(first.ready(), false, 'the last large part came, but no frame has shown all of them together');
  assert.deepEqual(gpu.frame(first, town.scene), ['road', 'tower', 'driver']);
  assert.equal(first.ready(), true);
  assert.ok(first.missing() > 0);
  gpu.build();
  assert.deepEqual(gpu.frame(first, town.scene), ['road', 'shop', 'tower', 'driver']);
  gpu.frame(first, town.scene);
  assert.equal(first.over, true);
  assert.equal(first.info().why, 'complete');
  assert.equal(first.missing(), 0);
  assert.deepEqual(gpu.waited, []);
});

test('a frame spends a short time on first draws, and the next one goes on at once', () => {
  const town = street(Array.from({ length: 6 }, (_, i) => ['wall ' + i, 30, 40 + i])), gpu = chip(), first = picture(gpu, town);
  first.ask(); gpu.build(); first.open();
  assert.equal(gpu.frame(first, town.scene, FIRST_USE_MS / 2).length, 2);
  assert.equal(first.filling(), true, 'the next frame can go on');
  assert.equal(gpu.frame(first, town.scene, FIRST_USE_MS / 2).length, 2);
  assert.equal(gpu.frame(first, town.scene, FIRST_USE_MS / 2).length, 2);
  assert.equal(first.ready(), false);
  assert.equal(gpu.frame(first, town.scene).length, 6);
  assert.equal(first.ready(), true);
  assert.equal(first.filling(), false);
});

test('a part whose picture came after it was asked for waits for its new program', () => {
  const town = street([['road', 30, 40], ['tower', 60, 100]]), gpu = chip(), first = picture(gpu, town), { material } = town.meshes.tower;
  first.ask(); first.open(); gpu.frame(first, town.scene);
  material.map = new T.Texture(); material.needsUpdate = true;
  gpu.build();
  assert.deepEqual(gpu.frame(first, town.scene), ['road']);
  gpu.frame(first, town.scene);
  gpu.build();
  assert.deepEqual(gpu.frame(first, town.scene), ['tower']);
  gpu.frame(first, town.scene);
  assert.equal(first.ready(), true);
  assert.deepEqual(gpu.waited, []);
});

test('a part on screen keeps its old program until the one for its new picture is built', () => {
  const town = street([['road', 30, 40], ['tower', 60, 100], ['shop', 1, 200]]), gpu = chip(), first = picture(gpu, town), { material } = town.meshes.tower;
  first.ask(); first.open(); gpu.frame(first, town.scene); gpu.build(2);
  gpu.frame(first, town.scene); gpu.frame(first, town.scene);
  assert.equal(first.ready(), true);
  const own = gpu.renderer.properties.get(material);
  material.map = new T.Texture(); material.needsUpdate = true;
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(gpu.frame(first, town.scene), ['road', 'tower']);
    assert.equal(own.currentProgram.key, 'tower');
  }
  gpu.build();
  assert.deepEqual(gpu.frame(first, town.scene), ['road', 'tower', 'shop']);
  assert.equal(own.currentProgram.key, 'tower with a map');
  assert.deepEqual(gpu.waited, []);
  // (a new version that needs no other program: three looks once, and it is over)
  material.needsUpdate = true;
  for (let i = 0; i < 3; i++) gpu.frame(first, town.scene);
  assert.equal(own.__version, material.version);
  assert.equal(first.over, true);
});

test('when the picture ends early, a part with a changed picture still gets its new program', () => {
  const town = street([['road', 30, 40], ['shop', 1, 200]]), gpu = chip(), first = picture(gpu, town), { material } = town.meshes.road;
  first.ask(); first.open(); gpu.build(); gpu.frame(first, town.scene); gpu.frame(first, town.scene);
  material.map = new T.Texture(); material.needsUpdate = true;
  gpu.frame(first, town.scene); gpu.frame(first, town.scene);
  first.stop();
  assert.equal(first.info().why, 'stopped');
  gpu.build();
  gpu.frame(first, town.scene);
  assert.equal(gpu.renderer.properties.get(material).currentProgram.key, 'road with a map');
});

test('a material that changes at every frame, and one three draws in two passes, are left to three', () => {
  const glass = new T.MeshBasicMaterial({ name: 'glass', transparent: true, side: T.DoubleSide });
  const town = street([['road', 30, 40], ['pane', 30, 60, { material: glass }], ['shop', 1, 200]]), gpu = chip(), first = picture(gpu, town);
  first.ask(); first.open(); gpu.build(); gpu.frame(first, town.scene); gpu.frame(first, town.scene);
  assert.equal(first.ready(), true);
  for (let i = 0; i < 40; i++) {
    town.meshes.road.material.needsUpdate = true; glass.needsUpdate = true;
    assert.ok(gpu.frame(first, town.scene).length >= 2, 'both stay on screen');
  }
  gpu.build();
  for (let i = 0; i < 3; i++) gpu.frame(first, town.scene);
  assert.equal(first.over, true);
});

test('a program that never comes holds neither the menu nor the picture for ever', () => {
  const town = street([['road', 30, 40], ['tower', 60, 100]]), stuck = chip(), first = picture(stuck, town);
  first.ask(); first.open(); stuck.build(1);
  stuck.frame(first, town.scene);
  stuck.time += STALL_MS + 100;
  assert.deepEqual(stuck.frame(first, town.scene).sort(), ['road', 'tower'], 'it draws and waits, as before');
  assert.equal(first.info().why, 'stalled');
  assert.equal(first.ready(), true);

  const slow = chip(), second = picture(slow, town); // (one program every few seconds, for ever)
  second.ask(); second.open();
  slow.time += OPEN_MS;
  assert.equal(second.ready(), true);
  town.meshes.tower.material = new T.MeshBasicMaterial({ name: 'paint' });
  for (let t = 0; t < END_MS; t += STALL_MS / 2) { slow.time += STALL_MS / 2; slow.build(1); town.scene.add(new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial({ name: 'new at ' + t }))); slow.frame(second, town.scene); }
  assert.equal(second.over, true);
  assert.equal(second.info().why, 'time');
});

test('it is off where links stop the page, and with the shader check of the dev server', () => {
  const town = street([['road', 30, 40]]);
  const old = picture(chip({ parallel: false }), town), gpu = chip();
  assert.equal(old.on, false);
  old.ask(); old.open(); old.frame();
  assert.equal(old.over, true);
  assert.equal(old.ready(), true, 'the menu does not wait for it');
  assert.equal(old.filling(), false);
  gpu.renderer.debug.checkShaderErrors = true;
  assert.equal(picture(gpu, town).on, false);
  assert.equal(picture(chip(), town, { enabled: false }).on, false);
});
