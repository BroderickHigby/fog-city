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

test('visitors wait for their building, clear when away and replay after reset', () => {
  let level;
  const visitors = createNeighborhoodWalkers(null, world, () => level);
  const step = (focus = inside) => visitors.step(focus, car, null, DT);
  assert.deepEqual(step(), []);
  level = grade;
  const first = structuredClone(step());
  assert.ok(first.some(p => p.role === 'market vendor'));
  assert.ok(first.some(p => p.tote));
  assert.ok(first.some(p => p.chat));
  assert.ok(visitors.nearby(first[0]).some(p => p.id === first[0].id));
  assert.deepEqual(step({x:500,z:100}), []);
  assert.deepEqual(visitors.nearby(first[0]), []);
  visitors.reset();
  assert.deepEqual(step(), first);
});

test('shoppers clear the door posts, produce counters and each other in both directions', () => {
  const visitors = createNeighborhoodWalkers(null, world, () => grade);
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
  const visitors = createNeighborhoodWalkers(null, world, () => grade);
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
