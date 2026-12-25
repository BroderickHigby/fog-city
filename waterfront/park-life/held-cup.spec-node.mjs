// A cup stands upright inside a closed hand, for every one of the crowd's bodies and both hands.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { DataTexture, Group, TextureLoader, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { createNearBodies, outfitOf } from './near-bodies.js';
import { bodyDims, solvePose } from './rig.mjs';

test('the fingers of a real body close around a cup that stays upright', async (t) => {
  const prior = globalThis.self;
  globalThis.self = globalThis;
  t.after(() => { if (prior === undefined) delete globalThis.self; else globalThis.self = prior; });
  t.mock.method(TextureLoader.prototype, 'load', (_, done) => { const map = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); queueMicrotask(() => done(map)); return map; });
  t.mock.method(GLTFLoader.prototype, 'loadAsync', function (url) {
    return this.parseAsync(Uint8Array.from(readFileSync(new URL('../../public/' + url.split('/city-assets/')[1], import.meta.url))).buffer, '');
  });
  const world = new Group(); world.position.set(40, 3, -7); world.rotation.y = 1.1; world.updateMatrixWorld(true);
  const people = CROWD_FILES.flatMap((_, i) => ['wrL', 'wrR'].map((holds) => ({ m: { kind: 'adult', seed: i << 3, d: bodyDims({ height: 1.72, build: 1 }), look: {}, holds }, dist: 3, wx: i, wy: 0, wz: 0, wh: i * 0.7, pose: {} })));
  assert.equal(new Set(people.map((e) => outfitOf(e.m))).size, CROWD_FILES.length);
  const near = createNearBodies(world, people.length);
  for (let i = 0; i < 200 && near.choose(people).size < people.length; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(near.choose(people).size, people.length);
  const at = new Vector3(), upward = new Vector3(), tip = new Vector3();
  // the forearm level in front of the body, and half way up to a sip
  for (const hand of [[0.02, -0.18, -0.32], [-0.02, -0.02, -0.3]]) {
    near.begin();
    for (const e of people) {
      e.pose = { handR: hand, handL: [-hand[0], hand[1], hand[2]] };
      near.draw(e, solvePose(e.m.d, e.pose));
      const tag = `${outfitOf(e.m)} ${e.m.holds} ${hand}`;
      assert.ok(near.held(e.m, e.m.holds, at, upward), tag);
      assert.ok(upward.y > 0.8, `${tag}: the cup leans ${upward.y}`);
      const actor = near.group.children[people.indexOf(e)], cup = world.localToWorld(at.clone());
      const hands = ['L', 'R'].map((side) => [1, 2, 3, 4].map((f) => {
        const v = actor.getObjectByName(`Bip01_${side}_Finger${f}2`).getWorldPosition(tip).sub(cup);
        return v.addScaledVector(upward, -v.dot(upward)).length();
      })).sort((x, y) => Math.max(...x) - Math.max(...y));
      for (const [f, d] of hands[0].entries()) assert.ok(d > 0.028 && d < 0.066, `${tag}: finger ${f + 1} is ${d.toFixed(3)} m from the middle of the cup`);
    }
    near.end(0.1);
  }
});
