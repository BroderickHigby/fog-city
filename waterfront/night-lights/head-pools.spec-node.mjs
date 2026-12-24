import assert from 'node:assert/strict';
import test from 'node:test';
import { HEAD_POOLS, POOL_RANGE, setOwnPool, setPoolWeather, setStreetPools } from './head-pools.mjs';

const make = () => ({ at: new Float32Array(HEAD_POOLS * 4), way: new Float32Array(HEAD_POOLS * 3), count: { value: 0 }, level: 0, off: false });
const car = (x, z = 0) => ({ p: { x, y: .6, z }, d: { x: 0, y: 0, z: -1 } });

test('headlamps light the road at night, less at dusk and in fog, and not by day or on phones', () => {
  const pools = make();
  setPoolWeather('night', pools);
  setOwnPool({ x: 5, y: 3, z: 1 }, { x: .6, y: .5, z: -.8 }, pools);
  assert.equal(pools.count.value, 1);
  assert.deepEqual([...pools.at.slice(0, 4)], [5, 3, 1, 1]);
  assert.ok(Math.abs(Math.hypot(pools.way[0], pools.way[1]) - 1) < 1e-6 && Math.abs(pools.way[2] - .5) < 1e-6, 'unit ground direction and the slope');
  const night = pools.level;
  for (const weather of ['dusk', 'fog']) { setPoolWeather(weather, pools); assert.ok(pools.level > 0 && pools.level < night); }
  for (const weather of ['clear', 'morning']) { setPoolWeather(weather, pools); assert.equal(pools.count.value, 0); }
  pools.off = true;
  setPoolWeather('night', pools);
  setOwnPool(car(0).p, car(0).d, pools);
  assert.equal(pools.count.value, 0);
});

test('the nearest street cars take the slots, and one that is about to lose its slot has faded', () => {
  const pools = make();
  setPoolWeather('night', pools);
  setStreetPools([car(4)], pools);
  assert.equal(pools.count.value, 0, 'no street car before the taxi');
  setOwnPool(car(0).p, car(0).d, pools);
  setStreetPools([car(200), car(POOL_RANGE - 1), car(30), car(10)], pools);
  assert.equal(pools.count.value, 4);
  assert.deepEqual([pools.at[4], pools.at[8], pools.at[12]], [10, 30, POOL_RANGE - 1]);
  assert.ok(pools.at[15] < .1, 'at the edge of the range');
  setStreetPools([10, 20, 30, 40, 50, 50.5].map((x) => car(x)), pools);
  assert.equal(pools.count.value, HEAD_POOLS);
  assert.ok(pools.at[HEAD_POOLS * 4 - 1] < .05 && pools.at[7] > .4);
  setStreetPools([], pools);
  assert.equal(pools.count.value, 1);
});
