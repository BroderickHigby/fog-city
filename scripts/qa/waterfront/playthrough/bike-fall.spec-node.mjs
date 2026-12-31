// node --test scripts/qa/waterfront/playthrough/bike-fall.spec-node.mjs
// The rules of the robot that falls from the bike (scenarios/bike-fall.mjs), without a game.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { prepareWorld } from '../../../../waterfront/world.mjs';
import { circleBlocked } from '../../../../src/sim/world.ts';
import { FALL, SQUARE, fallWrong, ridden, wreckWrong } from './scenarios/bike-fall.mjs';
import { atWall } from './scenarios/wall-crash.mjs';

/** One look every tenth of a second: 1 s on the bike, `foot` s on foot, then in the seat until 9 s. `lay`: the bike stays a bike. */
const fall = ({ foot = 3, lay = true, bike = true, parts = 0 } = {}) => Array.from({ length: 91 }, (_, k) => { const t = k / 10, down = t >= 1 && t < 1 + foot; return [100 + t, down, down ? lay : t < 1 || bike, t >= 1 ? 4 + parts : 4]; });

test('a good fall: off the bike, which stays there, and on it again within six seconds', () => {
  assert.deepEqual(ridden(fall()), { off: 1, back: 3, lay: true, bike: true, parts: 0 });
  assert.equal(fallWrong(ridden(fall()), { alone: true }), '');
  assert.equal(fallWrong(ridden(fall({ foot: FALL.back - .1 }))), '');
});

test('what the game did until December 31 is wrong: on foot for good, back in a car, a car that lies there, parts of a car', () => {
  const wrong = (o, alone) => fallWrong(ridden(fall(o)), { alone });
  assert.match(wrong({ foot: 99 }), /still stands on foot/);
  assert.match(wrong({ foot: 7 }), /only after 7 s/);
  assert.match(wrong({ bike: false }), /sits in a car/);
  assert.match(wrong({ lay: false }), /became a car/);
  assert.match(wrong({ parts: 5 }, true), /5 parts of a car/);
  assert.equal(wrong({ parts: 5 }), ''); // (in a race they may be another car's)
  assert.match(fallWrong(ridden(fall({ foot: 0 }))), /not thrown off/);
});

test('the same crash in the car: thrown out, and back at the wheel of the car', () => {
  const wrong = (o) => wreckWrong(ridden(fall({ lay: false, bike: false, parts: 6, ...o })));
  assert.equal(wrong(), '');
  assert.equal(wrong({ foot: 7 }), '', 'a wreck may take longer than a bike');
  assert.match(wrong({ foot: 99 }), /still stands on foot/);
  assert.match(wrong({ foot: 0 }), /not thrown out/);
  assert.match(wrong({ bike: true }), /sits on a bike/);
});

test('a wall stands square before the bike, in the free drive and in the race', () => {
  const tile = (name) => fs.readFileSync(new URL(`../../../../public/tiles/sf/${name}`, import.meta.url));
  const { world } = prepareWorld(tile('world.colliders.bin'), JSON.parse(tile('roads.json')), JSON.parse(tile('boundary.json')));
  // (how far the way is free at `side` metres beside the bike's middle, for a body of 0.3 m)
  const free = ({ x, z, heading }, side) => { const s = Math.sin(heading), c = Math.cos(heading); for (let d = 0; d < 60; d += .25) if (circleBlocked(world, x + c * side + s * d, z + s * side - c * d, .3)) return d; return Infinity; };
  for (const at of [atWall(26), SQUARE]) {
    const ways = [-2, -1, 0, 1, 2].map((side) => free(at, side));
    assert.ok(Math.min(...ways) > 5 && Math.max(...ways) < 32, `the wall is ${ways.join(', ')} m ahead`);
    assert.ok(Math.max(...ways) - Math.min(...ways) <= .5, `the wall stands across the way: ${ways.join(', ')}`);
  }
});
