import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLazyPieces, areaDistance } from './lazy-pieces.mjs';

const AREA = { minX: 0, maxX: 100, minZ: 0, maxZ: 100 };

test('distance to an area is zero inside and grows outside', () => {
  assert.equal(areaDistance(AREA, 50, 50), 0);
  assert.equal(areaDistance(AREA, 130, 50), 30);
  assert.equal(areaDistance(AREA, 103, 104), 5);
});

test('without the phone profile every piece is built at once and returned as itself', () => {
  const lazy = createLazyPieces({ enabled: false });
  const real = { info: () => 'real' };
  assert.equal(lazy.add('a', AREA, () => real), real);
  lazy.add('b', AREA, () => ({ harbor: real }));
  assert.equal(lazy.part('b', 'harbor'), real);
  assert.deepEqual(lazy.info(), { a: 'built', b: 'built' });
});

test('a phone builds a piece when a point comes within reach, one piece per update', () => {
  const lazy = createLazyPieces({ enabled: true, reach: 1000 });
  let builds = 0, weather = null;
  const near = lazy.add('near', AREA, () => { builds++; return { setWeather(w) { weather = w; }, info: () => 'near' }; });
  const parts = lazy.add('far', { minX: 5000, maxX: 5100, minZ: 0, maxZ: 100 }, () => ({ harbor: { update: () => 'moved' } }));
  const harbor = lazy.part('far', 'harbor');
  const built = [];
  lazy.onBuilt(id => built.push(id));
  // Before the build, calls do nothing.
  assert.deepEqual(near.info(), { deferred: true });
  assert.equal(near.setWeather('fog'), undefined);
  assert.equal(harbor.update(), undefined);
  assert.equal(lazy.update([{ x: 3000, z: 0 }]), null, 'out of reach');
  assert.equal(lazy.update([null, { x: 1050, z: 50 }]), 'near');
  assert.equal(lazy.update([{ x: 1050, z: 50 }]), null, 'already built');
  assert.equal(builds, 1);
  near.setWeather('night');
  assert.equal(weather, 'night');
  assert.equal(near.info(), 'near');
  assert.ok(parts);
  assert.equal(lazy.update([{ x: 4500, z: 50 }]), 'far');
  assert.equal(harbor.update(), 'moved');
  assert.deepEqual(built, ['near', 'far']);
});
