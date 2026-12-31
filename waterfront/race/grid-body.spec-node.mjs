import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { fleetDrawLift, loadedFamily, vehicleFamily, vehicleFamilyFar } from '../family-models.js';
import { setWarmTarget } from '../load-time/warm.js';
import { createLeftOut } from '../air-perf/look-around.js';
import { phase } from '../air-perf/ready.js';
import { createFieldViews, createGridBody, createTieredView } from './field-game.js';

const pose = { x: 12, y: 3, z: 4, heading: .4, pitch: .05, roll: .03 };
const mesh = () => new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial({ name: 'paint' }));

test('grid paint and suspension belong to the rival, shared street geometry stays intact', () => {
  const scene = new T.Scene(), donor = mesh();
  const shell = createGridBody(scene, 'short-pickup', '#c42f3a', () => donor);
  shell.draw(pose, { offset: .02, pitch: .1, roll: -.04 });
  const [chassis] = scene.children, [body] = chassis.children;
  assert.deepEqual(chassis.position.toArray(), [pose.x, pose.y + fleetDrawLift(pose.x, pose.z), pose.z]);
  assert.deepEqual(chassis.rotation.toArray(), [pose.pitch, -pose.heading, -pose.roll, 'YXZ']);
  assert.equal(body.position.y, .02);
  assert.deepEqual(body.rotation.toArray().slice(0, 3), [.1, 0, -.04]);
  assert.equal(body.geometry, donor.geometry);
  assert.equal(body.material.color.getHexString(), 'c42f3a');
  assert.equal(donor.material.color.getHexString(), 'ffffff');
  assert.equal(donor.parent, null);
  assert.equal(donor.castShadow, false);

  shell.hide();
  assert.equal(chassis.visible, false);
  shell.draw({ ...pose, x: 24 });
  assert.equal(chassis.visible, true);
  assert.equal(chassis.position.x, 24);
  assert.equal(body.position.y, 0);
  assert.equal(scene.children.length, 1);
  const disposed = [];
  for (const resource of [body.material, donor.material, donor.geometry]) {
    resource.addEventListener('dispose', () => disposed.push(resource));
  }
  shell.release();
  shell.release();
  assert.equal(scene.children.length, 0);
  assert.deepEqual(disposed, [body.material]);
});

test('a delayed taxi gets a tag only with a body, then hands the same pose to its detailed view', async (t) => {
  const load = t.mock.method(GLTFLoader.prototype, 'loadAsync', async () => ({ scene: mesh() }));
  const scene = new T.Scene(), taxi = Promise.withResolvers();
  const field = createFieldViews({ scene, rivalView: () => taxi.promise });
  const entry = { name: 'Moss', model: 'taxi-sedan', paint: '#1d2027' };
  const frame = () => field.frame(1 / 60, [{ key: 'race:moss', entry, pose }], { x: 0, z: 0 });
  frame();
  const tag = scene.children.find(o => o.isSprite);
  assert.equal(tag.visible, false);
  assert.equal(load.mock.callCount(), 0, 'the grid does not start a download');
  await vehicleFamilyFar('sedan');
  frame();
  const far = scene.children.find(o => !o.isSprite);
  assert.ok(far.visible && tag.visible);
  assert.equal(field.info()[0].loaded, false);
  let released = false;
  far.children[0].material.addEventListener('dispose', () => { released = true; });
  const mid = await vehicleFamily('sedan');
  frame();
  const proxy = scene.children.find(o => !o.isSprite);
  assert.ok(released);
  assert.equal(scene.children.length, 2, 'only one car and one tag');
  assert.equal(proxy.children[0].geometry, mid.geometry);
  assert.equal(proxy.children[0].material.color.getHexString(), '1d2027');
  field.hideAll();
  assert.ok(!proxy.visible && !tag.visible);
  frame();
  const detail = { setVisible(v) { this.visible = v; }, update(p) { this.pose = p; } };
  taxi.resolve(detail);
  await taxi.promise;
  frame();
  assert.equal(proxy.parent, null);
  assert.ok(detail.visible && tag.visible);
  assert.equal(detail.pose, pose);
});

test('a late far model cannot replace better detail already on the grid', async (t) => {
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async () => ({ scene: mesh() }));
  const mid = await vehicleFamily('compact-hatch');
  await vehicleFamilyFar('compact-hatch');
  assert.equal(loadedFamily('compact-hatch'), mid);
});

test('a warming grid upgrade cannot displace a moving car or revive a released one', async t => {
  const scene = new T.Scene(), compiled = [], disposed = [];
  let donor = mesh(), gate;
  const shell = createGridBody(scene, 'sedan', '#fc8221', () => donor);
  shell.draw(pose);
  const [first] = scene.children;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => setWarmTarget(null));
  const renderer = {
    compileAsync(batch) {
      gate = Promise.withResolvers();
      batch.traverse(o => {
        compiled.push(o.material);
        o.material.addEventListener('dispose', () => disposed.push(o.material));
      });
      return gate.promise;
    },
  };
  const finish = async () => {
    gate.resolve();
    await new Promise(resolve => setImmediate(resolve));
  };
  setWarmTarget({ renderer, scene });
  const upgrade = () => {
    donor = mesh();
    shell.draw({ ...pose, x: 30 });
    t.mock.timers.tick(55);
  };
  upgrade();
  assert.deepEqual(scene.children, [first]);
  assert.equal(first.position.x, 30);
  shell.hide();
  await finish();
  assert.equal(shell.visible, false);
  upgrade();
  assert.deepEqual(disposed, [compiled[0]], 'superseded between frames');
  assert.deepEqual(scene.children, [first]);
  shell.release();
  assert.equal(scene.children.length, 0);
  await finish();
  assert.equal(scene.children.length, 0);
  assert.equal(compiled.length, 2);
  assert.deepEqual(disposed, compiled);
});

/** One picture that asks for all that is visible in the scene, and cannot draw the parts for which `late` is true. */
function picture(scene, late = () => false) {
  scene.traverseVisible((o) => { if (!o.isMesh) return; phase.leftOut.asked(o); if (late(o)) phase.leftOut.add(o); });
  phase.leftOut.picture();
}

test('no car goes away for a moment: a simple body stays, and moves along, until the better one was drawn whole', async (t) => {
  const before = phase.leftOut; phase.leftOut = createLeftOut(); t.after(() => { phase.leftOut = before; });
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async () => ({ scene: mesh() }));
  const scene = new T.Scene(), first = mesh(), better = mesh();
  let donor = first;
  const shell = createGridBody(scene, 'sedan', '#fc8221', () => donor);
  shell.draw(pose);
  const [old] = scene.children;
  donor = better; shell.draw(pose);
  const next = scene.children.find((o) => o !== old);
  for (let x = 13; x < 17; x++) { picture(scene, (o) => o.parent === next); shell.draw({ ...pose, x }); }
  assert.ok(old.parent === scene && old.visible && next.visible);
  assert.deepEqual([old.position.x, next.position.x], [16, 16]);
  picture(scene); shell.draw(pose);
  assert.deepEqual(scene.children, [next]);

  // Its own view takes over in the same way.
  await vehicleFamilyFar('sedan');
  const field = createFieldViews({ scene: new T.Scene(), rivalView: () => Promise.resolve(view) }), chassis = new T.Group();
  const view = { root: chassis.add(mesh()), setVisible(v) { chassis.visible = v; }, update(p) { chassis.position.set(p.x, p.y, p.z); } };
  const entry = { name: 'Moss', model: 'taxi-sedan', paint: '#1d2027' };
  const all = [{ key: 'race:moss', entry, pose }], frame = () => field.frame(1 / 60, all, { x: 0, z: 0 });
  frame();
  const cars = field.root('race:moss').parent, grid = field.root('race:moss');
  cars.add(chassis);
  await new Promise((done) => setImmediate(done));
  frame();
  assert.equal(field.root('race:moss'), chassis);
  picture(cars, (o) => o.parent === chassis); picture(cars, (o) => o.parent === chassis);
  all[0].pose = { ...pose, x: 40 }; frame();
  assert.ok(grid.parent === cars && grid.visible && grid.position.x === 40);
  picture(cars); frame();
  assert.equal(grid.parent, null);

  // And so does each of its three models, the first time that it is shown.
  const tiered = await createTieredView(cars, 'sedan'), [near, mid] = tiered.body.children;
  tiered.setVisible(true); tiered.setTier(60);
  for (let i = 0; i < 3; i++) picture(cars, (o) => o === mid);
  assert.ok(near.visible && mid.visible);
  picture(cars);
  assert.ok(!near.visible && mid.visible);
  tiered.setTier(5); // (it was there before: at once)
  assert.ok(near.visible && !mid.visible);
});

test('the grid behind the start menu: the pack asks for no file of its own, and behind the photo, which hides the game, for all of them', (t) => {
  const load = t.mock.method(GLTFLoader.prototype, 'loadAsync', async () => ({ scene: mesh() }));
  const field = createFieldViews({ scene: new T.Scene() }), list = [{ key: 'race:a', entry: { model: 'utility-suv', paint: '#c42f3a', pack: true }, pose }];
  field.prepare(list, true);
  assert.equal(load.mock.callCount(), 0);
  field.prepare(list);
  assert.ok(load.mock.callCount() > 0);
});
