import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AnimationMixer, DataTexture, TextureLoader, Vector3 } from 'three';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { RUNNERS } from '../promenade/runners/index.js';
import { bakeJack } from './jumping-jack.mjs';

test('jumping jacks: on every outfit the hands go out to the sides and over the head, never behind the back', async (t) => {
  const prior = globalThis.self; globalThis.self = globalThis;
  t.after(() => { if (prior === undefined) delete globalThis.self; else globalThis.self = prior; });
  t.mock.method(TextureLoader.prototype, 'load', (_, done) => { const map = new DataTexture(new Uint8Array(4), 1, 1); queueMicrotask(() => done(map)); return map; });
  for (const { id, url } of RUNNERS) {
    const data = readFileSync(typeof url === 'string' && url.startsWith('file:') ? new URL(url) : url);
    const gltf = await createGltfLoader().parseAsync(Uint8Array.from(data).buffer, '');
    for (const standing of [false, true]) {
      const body = gltf.scene, clip = bakeJack(body, gltf.animations, { standing });
      const mixer = new AnimationMixer(body); mixer.clipAction(clip).play();
      const at = (n) => body.worldToLocal(body.getObjectByName('Bip01_' + n).getWorldPosition(new Vector3()));
      let low = Infinity;
      for (let k = 0; k <= 20; k++) {
        mixer.setTime(k / 20 * .999); body.updateMatrixWorld(true);
        const head = at('Head'), tag = `${id} ${standing} ${k}`;
        for (const s of ['L', 'R']) {
          const hand = at(s + '_Hand'), shoulder = at(s + '_UpperArm'), hip = at(s + '_Thigh'), side = Math.sign(hip.x);
          assert.ok(hand.z < shoulder.z + .06, 'hand behind the back: ' + tag + ' ' + (hand.z - shoulder.z));
          if (k === 0) assert.ok(hand.y < shoulder.y - .35 && hand.x * side > Math.abs(hip.x), 'arms down at the sides: ' + tag);
          if (k === 5) assert.ok(hand.x * side > .5, 'arms out to the side: ' + tag + ' ' + hand.toArray());
          if (k === 10) assert.ok(hand.y > head.y + .2, 'hands over the head: ' + tag + ' ' + (hand.y - head.y));
        }
        low = Math.min(low, at('L_Foot').y, at('R_Foot').y);
        if (k === 10 && !standing) assert.ok(Math.abs(at('L_Foot').x - at('R_Foot').x) > .45, 'feet apart: ' + tag);
      }
      mixer.stopAllAction(); mixer.uncacheRoot(body);
    }
  }
});
