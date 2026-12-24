// The relics' rules: the radar's bands, who the player is, the pick-up, the nearest four, the pay.
import assert from 'node:assert/strict';
import test from 'node:test';
import { RELICS, SETS } from './relics.mjs';
import {
  BAND_WORDS, BEAM_M, CAR_REACH_M, FOOT_REACH_M, LIVE_M, LIVE_MAX, PAY, RADAR_M,
  band, compass, createScanner, mayFind, passesWithin, playerSpot, progress, rewardsFor, rough, walletId,
} from './rules.mjs';

test('the light shows from 300 m; the radar is quiet beyond 170 m and has five warmer steps inside it', () => {
  assert.deepEqual([BEAM_M, RADAR_M], [300, 170]);
  assert.equal(band(171), 0);
  assert.equal(band(Infinity), 0);
  assert.equal(band(NaN), 0);
  assert.deepEqual([170, 121, 120, 76, 75, 41, 40, 15, 14, 0].map((d) => band(d)), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  assert.equal(BAND_WORDS.length, 6);
  for (let b = 1; b <= 5; b++) assert.ok(BAND_WORDS[b].length >= 3 && BAND_WORDS[b].length <= 12, BAND_WORDS[b]);
  assert.equal(new Set(BAND_WORDS).size, 6);
});

test('a band does not flicker at its edge: colder only once clearly past it', () => {
  assert.equal(band(125, 2), 2, 'just outside Warm stays Warm');
  assert.equal(band(135, 2), 1, 'well outside goes colder');
  assert.equal(band(74, 2), 3, 'warmer is taken at once');
  assert.equal(band(180, 1), 1, 'the radar stays up a little past its range');
  assert.equal(band(190, 1), 0);
  assert.equal(band(180, 0), 0, 'and does not wake there');
  assert.equal(band(15, 5), 5);
  assert.equal(band(16, 5), 4);
});

test('the player is the walker on foot, the car at the wheel, and nobody otherwise', () => {
  const out = {};
  const car = { x: 10, z: 20, speed: 3 };
  assert.deepEqual({ ...playerSpot({ car, walking: null }, { driving: true }, out) }, { x: 10, z: 20, reach: CAR_REACH_M, onFoot: false });
  assert.deepEqual({ ...playerSpot({ car, walking: { x: 1, z: 2 } }, { driving: false, onFoot: true }, out) }, { x: 1, z: 2, reach: FOOT_REACH_M, onFoot: true });
  assert.equal(playerSpot({ car, walking: null }, { driving: false }, out), null, 'a tram ride, free flight');
  assert.equal(playerSpot({ car, walking: null }, { driving: true, intro: true }, out), null, 'the start screen');
  assert.equal(playerSpot(null, { driving: true }, out), null);
  assert.equal(playerSpot({ car: { x: NaN, z: 0 } }, { driving: true }, out), null);
  assert.ok(CAR_REACH_M === 5 && FOOT_REACH_M === 3);
});

test('no relic is picked up in a race, a Playground run, under a menu or on the start screen', () => {
  assert.equal(mayFind({ racing: false, run: null, menu: false, intro: false }), true);
  assert.equal(mayFind({ racing: false, run: null, fare: 'drop', shift: true }), true, 'a fare or a shift does not stop a find');
  assert.equal(mayFind({ racing: true }), false);
  assert.equal(mayFind({ run: { id: 'x', kind: 'trial' } }), false);
  assert.equal(mayFind({ menu: true }), false);
  assert.equal(mayFind({ intro: true }), false);
  assert.equal(mayFind(null), false);
});

test('a fast car does not skip a relic between two frames, and a placed car does not collect on the way', () => {
  // 60 m/s at 5 frames a second: 12 m a frame, straight past the relic at 2 m
  assert.equal(passesWithin(-6, 2, 6, 2, 0, 0, 5), true);
  assert.equal(passesWithin(-6, 6, 6, 6, 0, 0, 5), false, 'a pass at 6 m is a miss');
  assert.equal(passesWithin(0, 4.9, 0, 4.9, 0, 0, 5), true, 'standing inside the reach');
  assert.equal(passesWithin(0, 5.1, 0, 5.1, 0, 0, 5), false);
  // (the car is put 400 m away: the line crosses the relic, the car never was there)
  assert.equal(passesWithin(-200, 0, 200, 0, 0, 0, 5), false);
  assert.equal(passesWithin(-200, 0, 3, 0, 0, 0, 5), true, 'placed onto it counts');
  assert.equal(passesWithin(-30, 0, -8, 0, 0, 0, 5), false, 'a step that ends short');
});

test('the scan finds the nearest unfound relics, nearest first, and skips found ones', () => {
  const relics = [{ x: 0, z: 0 }, { x: 100, z: 0 }, { x: 200, z: 0 }, { x: 300, z: 0 }, { x: 350, z: 0 }, { x: 5000, z: 0 }];
  const s = createScanner(relics), found = new Uint8Array(relics.length);
  s.scan(10, 0, found);
  assert.deepEqual([...s.live], [0, 1, 2, 3]);
  assert.deepEqual([...s.liveD].map(Math.round), [10, 90, 190, 290]);
  assert.equal(s.nearest, 0); assert.equal(Math.round(s.distance), 10);
  found[0] = 1; found[2] = 1;
  s.scan(10, 0, found);
  assert.deepEqual([...s.live], [1, 3, 4, -1], 'the far one is outside the pool reach');
  assert.equal(s.nearest, 1);
  s.scan(4000, 0, found);
  assert.deepEqual([...s.live], [-1, -1, -1, -1]);
  assert.equal(s.nearest, 5, 'the nearest is known at any distance'); assert.equal(Math.round(s.distance), 1000);
  s.scan(4000, 0, found, Infinity);
  assert.deepEqual([...s.live], [5, 4, 3, 1], 'with ?relics=show the nearest four at any distance');
  found.fill(1);
  s.scan(0, 0, found);
  assert.equal(s.nearest, -1); assert.equal(s.distance, Infinity);
  assert.ok(LIVE_MAX === 4 && LIVE_M > BEAM_M);
});

test('on the real fifty, never more than four are in the pool and usually one or none', () => {
  const s = createScanner(RELICS), found = new Uint8Array(RELICS.length);
  let most = 0;
  for (const r of RELICS) {
    s.scan(r.x, r.z, found);
    assert.equal(RELICS[s.live[0]].id, r.id);
    const n = [...s.live].filter((i) => i >= 0).length;
    most = Math.max(most, n);
  }
  assert.ok(most <= LIVE_MAX);
});

test('a relic pays $50, the tenth of its set $250 more, the fiftieth $1,000 more: each once', () => {
  assert.deepEqual({ ...PAY }, { relic: 5000, set: 25000, all: 100000 });
  const has = new Set();
  const paid = new Set();
  let total = 0, sets = 0, alls = 0;
  const wallets = new Set();
  for (const r of RELICS) {
    has.add(r.id);
    const pays = rewardsFor(r, RELICS, (id) => has.has(id), (k) => paid.has(k));
    assert.equal(pays[0].kind, 'relic'); assert.equal(pays[0].wallet, 'relic:' + r.id); assert.equal(pays[0].cents, 5000);
    for (const p of pays) {
      assert.ok(!wallets.has(p.wallet), 'paid twice: ' + p.wallet); wallets.add(p.wallet);
      total += p.cents;
      if (p.kind === 'set') { sets++; paid.add(p.key); assert.equal(p.key, r.set); }
      if (p.kind === 'all') { alls++; paid.add(p.key); }
    }
  }
  assert.equal(sets, 5); assert.equal(alls, 1);
  assert.equal(total, 50 * 5000 + 5 * 25000 + 100000);
  // (a bonus already marked paid is not offered again)
  const again = rewardsFor(RELICS[0], RELICS, () => true, (k) => paid.has(k));
  assert.deepEqual(again.map((p) => p.kind), ['relic']);
  assert.equal(walletId.set('ai'), 'relic:set:ai'); assert.equal(walletId.all(), 'relic:all');
  assert.ok(!RELICS.some((r) => r.id === 'all' || r.id.startsWith('set:')), 'no relic id can collide with a bonus id');
});

test('the count by set', () => {
  const has = new Set(RELICS.filter((r) => r.set === 'web2').map((r) => r.id).concat(RELICS[0].id));
  const p = progress(RELICS, SETS, (id) => has.has(id));
  assert.equal(p.found, 11); assert.equal(p.total, 50); assert.equal(p.setsDone, 1);
  assert.deepEqual(p.sets.map((s) => [s.id, s.found, s.total, s.done]), [['dotcom', 1, 10, false], ['web2', 10, 10, true], ['apps', 0, 10, false], ['crypto', 0, 10, false], ['ai', 0, 10, false]]);
});

test('the way to the nearest one, in words: a compass point and a rounded distance', () => {
  assert.equal(compass(0, 0, 0, -100), 'north');
  assert.equal(compass(0, 0, 100, 0), 'east');
  assert.equal(compass(0, 0, 0, 100), 'south');
  assert.equal(compass(0, 0, -100, 0), 'west');
  assert.equal(compass(0, 0, 100, -100), 'north-east');
  assert.equal(compass(0, 0, -100, 100), 'south-west');
  assert.equal(compass(0, 0, -100, -30), 'west', 'the nearest of the eight');
  assert.deepEqual([10, 330, 649, 951, 1234, 9940, 12600].map(rough), ['50 ft', '0.2 mi', '0.4 mi', '0.6 mi', '0.8 mi', '6.2 mi', '7.8 mi']);
  assert.equal(rough(Infinity), '');
});
