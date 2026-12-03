import assert from 'node:assert/strict';
import test from 'node:test';
import { ImageLoader, RepeatWrapping, SRGBColorSpace } from 'three';
import { loadFinishMap } from './finish-map.js';

test('facades share the loaded pixels and keep their own sampler, UVs and disposal', async t => {
  const loads = [];
  t.mock.method(ImageLoader.prototype, 'loadAsync', () => {
    const p = Promise.withResolvers();
    loads.push(p);
    return p.promise;
  });
  const url = 'cast-stone.webp';
  const first = loadFinishMap(url);
  const second = loadFinishMap(url);
  first.wrapS = RepeatWrapping;
  first.colorSpace = SRGBColorSpace;
  first.repeat.set(.64, .64);
  assert.notEqual(first, second);
  assert.notEqual(first.wrapS, second.wrapS);
  assert.notEqual(first.colorSpace, second.colorSpace);
  assert.equal(second.repeat.x, 1);
  const pixels = { width: 2048, height: 2048 };
  loads[0].resolve(pixels);
  await new Promise(setImmediate);
  assert.equal(first.source, second.source);
  assert.equal(second.image, pixels);
  first.dispose();
  const third = loadFinishMap(url);
  await new Promise(setImmediate);
  assert.equal(third.source, second.source);
  assert.equal(loads.length, 1);
  second.dispose();
  third.dispose();

  const next = loadFinishMap(url);
  next.dispose();
  assert.equal(loads.length, 2);
  loads[1].resolve(pixels);
  await new Promise(setImmediate);
  assert.equal(next.version, 0, 'a pending load cannot revive a disposed texture');
});

test('a failed finish image can be requested again by a later building', async t => {
  const loads = [];
  t.mock.method(ImageLoader.prototype, 'loadAsync', () => {
    const p = Promise.withResolvers();
    loads.push(p);
    return p.promise;
  });
  const url = 'brick-normal.webp';
  const failed = loadFinishMap(url);
  loads[0].reject(Error('offline'));
  await new Promise(setImmediate);
  const retry = loadFinishMap(url);
  failed.dispose();
  const another = loadFinishMap(url);
  assert.equal(loads.length, 2);
  loads[1].resolve({ width: 1024, height: 1024 });
  await new Promise(setImmediate);
  assert.equal(retry.source, another.source);
  retry.dispose();
  another.dispose();
});
