import assert from 'node:assert/strict';
import test from 'node:test';
import { Group } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GRID_FAMILIES } from './load-time/grid-fleet.mjs';
import { electricVehicles, sportsVehicles, streetVehicles } from './street-vehicles.mjs';

const every = [...streetVehicles, ...electricVehicles, ...sportsVehicles].map((model) => model.id);
/** The module with nothing loaded yet, and the names of the files that it asks for. `slow`: files that come only when they are let go. */
async function fresh(t, name, slow = /^$/) {
  const files = [], waiting = [];
  t.mock.method(GLTFLoader.prototype, 'loadAsync', (url) => {
    const file = url.split('/').at(-1), scene = Object.assign(new Group(), { name: file });
    files.push(file);
    if (file === 'grid.glb') for (const id of GRID_FAMILIES) scene.add(Object.assign(new Group(), { name: id }));
    return new Promise((done) => { if (slow.test(file)) waiting.push(() => done({ scene })); else done({ scene }); });
  });
  return { files, letGo: () => waiting.splice(0).forEach((go) => go()), ...(await import('./family-models.js?' + name)) };
}

test('a street starts on the distant meshes of five families: the wagon and the vans wait for no file of their own', async (t) => {
  const { files, vehicleFamilyStarter } = await fresh(t, 'street');
  const roots = new Map(await Promise.all(every.map(async (id) => [id, await vehicleFamilyStarter(id)])));
  assert.deepEqual(files.sort(), ['cargo-van', 'compact-hatch', 'longshore-roadster', 'riptide-spider', 'sedan', 'short-pickup', 'utility-suv'].map((id) => id + '.lod2.glb'));
  assert.equal(roots.get('surf-wagon'), roots.get('utility-suv'));
  assert.equal(roots.get('service-van'), roots.get('cargo-van'));
  assert.equal(roots.get('bay-fastback'), roots.get('sedan'));
});

test('the first race starts on the grid’s one file, and the distant meshes come behind the middle ones', async (t) => {
  const { files, letGo, loadGridFleet, vehicleFamilyFar, vehicleFamilyStarter, vehicleFamilyTiers } = await fresh(t, 'grid', /^(?!grid)[\w-]+(?<!\.lod[02])\.glb$/);
  loadGridFleet({ file: 'grid.glb', families: GRID_FAMILIES });
  const roots = await Promise.all(every.map(vehicleFamilyStarter));
  assert.deepEqual(files, ['grid.glb']);
  assert.ok(roots.every((root) => GRID_FAMILIES.includes(root.name)), roots.map((root) => root.name).join(' '));
  // Their own tiers are asked for at the same moment, and the load gate holds the near and middle files until the picture is there
  // (load-time/policy.json). A distant file would go at once: so it is asked for once the middle one is in.
  const tiers = Promise.all(every.map(vehicleFamilyTiers));
  await new Promise((done) => setTimeout(done, 5));
  assert.deepEqual(files.filter((file) => file.endsWith('.lod2.glb')), []);
  letGo();
  const van = (await tiers)[every.indexOf('cargo-van')];
  assert.deepEqual([van.near.name, van.mid.name, van.far.name], ['cargo-van.lod0.glb', 'cargo-van.glb', 'cargo-van.lod2.glb']);
  assert.equal((await vehicleFamilyFar('cargo-van')).name, 'cargo-van.lod2.glb', 'a rival’s far mesh is always its own');
});

test('the garage gets a body of its own, which shares nothing with the cars in the streets', async (t) => {
  const { files, ownVehicleFamily, vehicleFamilyTiers } = await fresh(t, 'garage');
  const own = new GLTFLoader(), { near } = await vehicleFamilyTiers('sedan'), one = await ownVehicleFamily('sedan', own), other = await ownVehicleFamily('sedan', own);
  assert.equal(one.name, 'sedan.lod0.glb', 'the near one, as in the streets');
  assert.ok(one !== near && other !== one, 'read anew each time');
  assert.equal(files.filter((file) => file === 'sedan.lod0.glb').length, 3);
  assert.equal((await vehicleFamilyTiers('sedan')).near, near, 'the streets keep theirs');
});

test('the garage takes the middle body when the near file does not come', async (t) => {
  const { ownVehicleFamily } = await fresh(t, 'garage-mid');
  const load = GLTFLoader.prototype.loadAsync;
  t.mock.method(GLTFLoader.prototype, 'loadAsync', (url) => (url.endsWith('.lod0.glb') ? Promise.reject(Error('no line')) : load(url)));
  assert.equal((await ownVehicleFamily('sedan', new GLTFLoader())).name, 'sedan.glb');
});
