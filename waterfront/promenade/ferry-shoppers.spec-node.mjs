import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { buildWorld, circleBlockedBand, meshGroundHeight } from '../../src/sim/world.ts';
import { DT } from '../../src/sim/contract.ts';
import { ferryArcadeFootWorld } from '../south-waterfront/ferry-arcade-foot.mjs';
import { ferryTransform } from '../south-waterfront/plan.mjs';
import { createNeighborhoodWalkers } from './neighborhood-walks.mjs';

const pack = readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url));
const world = buildWorld(decodeColliderPack(pack).tiles.filter(tile =>
  ['t0_0', 't0_-1', 't-1_-1', 't-1_0'].includes(tile.tileId)));
const foot = ferryArcadeFootWorld(world);
const ferry = ferryTransform();
const grade = meshGroundHeight(world, ferry.x, ferry.z);
const car = { x: 100, z: 170, heading: 0 };
function at(u, v) {
  const [x,z] = ferry.toWorld(u,v);
  return {x,z,y:grade + .18};
}
const inside = at(0,27);

test('market collision contacts are identical with an immediate, delayed or missing landmark', () => {
  const approach = at(0,-4);
  function replay(loadedAt) {
    let tick = 0;
    // Exercise the former render callback seam. No shopper may wait for it.
    const walkers = createNeighborhoodWalkers(null, world, () => tick >= loadedAt ? grade : undefined);
    const contacts = [];
    for (; tick < 120; tick++) {
      walkers.step(approach, car, null, DT);
      contacts.push(walkers.nearby(approach));
    }
    return contacts;
  }
  const ready = replay(0);
  assert.equal(ready[0].length, 5);
  assert.deepEqual(replay(60), ready);
  assert.deepEqual(replay(Infinity), ready);
});

test('visitors use the surveyed floor, clear when away and replay after reset', () => {
  const visitors = createNeighborhoodWalkers(null, world);
  const step = (focus = inside) => visitors.step(focus, car, null, DT);
  const first = structuredClone(step());
  assert.equal(first.find(p => p.role === 'market vendor').y, inside.y);
  assert.ok(first.some(p => p.tote));
  assert.ok(first.some(p => p.chat));
  assert.ok(visitors.nearby(first[0]).some(p => p.id === first[0].id));
  assert.deepEqual(step({x:500,z:100}), []);
  assert.deepEqual(visitors.nearby(first[0]), []);
  visitors.reset();
  assert.deepEqual(step(), first);
});

test('shoppers clear the door posts, produce counters and each other in both directions', () => {
  const visitors = createNeighborhoodWalkers(null, world);
  const passed = new Set(), paused = new Set();
  const check = at(0, 1.68);
  const produce = at(-1.94, 6.9);
  for (let i=0; i<120/DT; i++) {
    const people = visitors.step(inside, car, null, DT);
    if (i % 12) continue;
    for (let j=0; j<people.length; j++) {
      const p = people[j];
      // Counters separate the staff area from the player collision space.
      if (p.role === 'market vendor') continue;
      assert.ok(!circleBlockedBand(foot,p.x,p.z,.33,p.y+.05,p.y+1.76), 'blocked visitor ' + p.id);
      if (Math.hypot(p.x-check.x,p.z-check.z) < 1.03) passed.add(p.id);
      if (p.mode === 'pause' && Math.hypot(p.x-produce.x,p.z-produce.z)<.2) paused.add(p.id);
      for (let k=0; k<j; k++) {
        const q = people[k];
        const dx = q.x-p.x, dz = q.z-p.z;
        assert.ok(dx*dx + dz*dz > .8*.8);
      }
    }
  }
  assert.ok(passed.size >= 6);
  assert.ok(paused.size >= 6);
});

test('a person in the doorway stops an incoming shopper, who resumes after they pass', () => {
  const visitors = createNeighborhoodWalkers(null, world);
  const player = at(-.91, 1.68);
  const step = walker => visitors.step(inside, car, walker, DT);
  const target = at(-.91, .2);
  const shopper = step(player).find(p => Math.hypot(p.x-target.x,p.z-target.z)<.05);
  assert.ok(shopper);
  for (let i=0; i<2/DT; i++) step(player);
  assert.equal(shopper.v, 0);
  assert.ok(Math.hypot(player.x-shopper.x,player.z-shopper.z) >= .82);
  for (let i=0; i<1/DT; i++) step(null);
  assert.ok(shopper.v > .8);
});

test('conversations take independent turns and merchants attend to nearby customers', () => {
  const visitors = createNeighborhoodWalkers(null, world);
  let served = false, staggered = false;
  for (let i = 0; i < 7 / DT; i++) {
    const crowd = visitors.step(inside, car, at(.57, 30), DT);
    const pairs = crowd.filter(p => p.mode === 'talk');
    assert.equal(pairs.length, 12);
    for (let j = 0; j < pairs.length; j += 2) assert.notEqual(pairs[j].chat, pairs[j + 1].chat);
    if (pairs[0].chat !== pairs[2].chat) staggered = true;
    const speaking = crowd.filter(p => p.role === 'market vendor' && p.chat);
    assert.ok(speaking.length <= 1);
    if (speaking.length) served = true;
  }
  assert.ok(staggered && served);
  assert.ok(!visitors.step(inside, car, null, DT).some(p => p.role === 'market vendor' && p.chat));
});
