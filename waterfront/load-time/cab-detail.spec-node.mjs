import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { loadCabModel, upgradeCabMaps } from './cab-detail.js';

const pack = { model: 'cab-grid-12345678.glb', maps: { ext_orm: 'taxi-ext_orm-12345678.webp' } };
const original = './assets/cab-cross-open-web.glb';

test('only a successful grid cab load supplies the detail maps', async () => {
  const grid = new T.Group(), full = { scene: new T.Group() }, requests = [];
  let missing = false;
  const loader = { async loadAsync(url) {
    requests.push(url);
    if (url === original) return full;
    if (missing) throw Error('grid unavailable');
    return { scene: grid };
  } };
  const opening = await loadCabModel(loader, original, pack);
  assert.equal(opening.scene, grid);
  assert.equal(opening.maps, pack.maps);
  missing = true;
  assert.equal(await loadCabModel(loader, original, pack), full);
  assert.equal(await loadCabModel(loader, original, null), full);
  const url = './assets/' + pack.model;
  assert.deepEqual(requests, [url, url, original, original]);
});

test('the cab keeps all shared ORM slots until the one replacement is ready', async () => {
  const sampler = { name: 'ext_orm', flipY: false, channel: 1, anisotropy: 8, wrapS: T.RepeatWrapping,
    wrapT: T.MirroredRepeatWrapping, minFilter: T.LinearFilter, magFilter: T.NearestFilter };
  const small = Object.assign(new T.Texture(), sampler), full = new T.Texture();
  const paint = Object.assign(new T.Texture(), { name: 'ext_color' });
  const panels = new T.MeshStandardMaterial({ map: paint, roughnessMap: small, metalnessMap: small });
  const trim = new T.MeshStandardMaterial({ aoMap: small });
  const body = new T.Group().add(new T.Mesh(undefined, panels), new T.Mesh(undefined, trim));
  const pending = Promise.withResolvers(), requests = [], retired = [];
  const slots = () => [panels.roughnessMap, panels.metalnessMap, trim.aoMap];
  small.addEventListener('dispose', () => retired.push(slots()));
  const upgrade = upgradeCabMaps(body, pack.maps, {
    loadAsync(url) { requests.push(url); return pending.promise; },
  });
  assert.ok(slots().every(map => map === small));
  assert.equal(retired.length, 0);
  pending.resolve(full);
  await upgrade;
  assert.deepEqual(requests, ['./assets/' + pack.maps.ext_orm]);
  assert.ok(slots().every(map => map === full));
  assert.equal(retired.length, 1);
  assert.ok(retired[0].every(map => map === full));
  for (const [key, value] of Object.entries(sampler)) assert.equal(full[key], value, key);
  assert.equal(panels.map, paint);
});

test('a missing wheel normal leaves its mip in use while wheel colour upgrades', async () => {
  const map = Object.assign(new T.Texture(), { name: 'whl_color', colorSpace: T.SRGBColorSpace });
  const normalMap = Object.assign(new T.Texture(), { name: 'whl_normal' });
  const wheel = new T.Mesh(undefined, new T.MeshStandardMaterial({ map, normalMap }));
  const colour = new T.Texture(), maps = { whl_color: 'colour.webp', whl_normal: 'normal.webp' };
  const requests = [];
  let disposed = false;
  normalMap.addEventListener('dispose', () => { disposed = true; });
  await upgradeCabMaps(wheel, maps, { async loadAsync(url) {
    requests.push(url);
    if (url.endsWith('normal.webp')) throw Error('missing normal');
    return colour;
  } });
  assert.deepEqual(requests.sort(), ['./assets/colour.webp', './assets/normal.webp']);
  assert.equal(wheel.material.map, colour);
  assert.equal(colour.colorSpace, T.SRGBColorSpace);
  assert.equal(wheel.material.normalMap, normalMap);
  assert.equal(disposed, false);
});
