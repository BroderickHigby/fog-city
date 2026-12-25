import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { fleetDrawLift, loadedFamily, vehicleFamily, vehicleFamilyFar } from '../family-models.js';
import { setWarmTarget } from '../load-time/warm.js';
import { createFieldViews, createGridBody } from './field-game.js';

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
  const bodies = () => scene.children.filter(o => o.name !== 'race-lamps' && o.name !== 'parked:contact');
  const field = createFieldViews({ scene, rivalView: () => taxi.promise });
  const entry = { name: 'Moss', model: 'taxi-sedan', paint: '#1d2027' };
  const frame = () => field.frame(1 / 60, [{ key: 'race:moss', entry, pose }], { x: 0, z: 0 });
  frame();
  const tag = scene.children.find(o => o.isSprite);
  assert.equal(tag.visible, false);
  assert.equal(load.mock.callCount(), 0, 'the grid does not start a download');
  await vehicleFamilyFar('sedan');
  frame();
  const far = bodies().find(o => !o.isSprite);
  assert.ok(far.visible && tag.visible);
  assert.equal(field.info()[0].loaded, false);
  let released = false;
  far.children[0].material.addEventListener('dispose', () => { released = true; });
  const mid = await vehicleFamily('sedan');
  frame();
  const proxy = bodies().find(o => !o.isSprite);
  assert.ok(released);
  assert.equal(bodies().length, 2, 'only one car and one tag');
  assert.equal(scene.children.filter(o => o.name === 'race-lamps').length, 1, 'one draw for the lamps of the whole field');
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
