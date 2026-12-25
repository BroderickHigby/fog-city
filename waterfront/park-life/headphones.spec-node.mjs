import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { DataTexture, Group, Matrix4, TextureLoader, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { ACTIVITIES, castGroup } from './activities.mjs';
import { figureHeadphones, BAND_HEIGHT, SHELL_EDGE } from './headphones.js';
import { createNearBodies, outfitOf, parkPrint } from './near-bodies.js';
import { placeGroups } from './places.mjs';
import { Props } from './props.js';
import { solvePose } from './rig.mjs';

const disco = placeGroups().find(g => g.activity === 'silent-disco');
const cast = castGroup(disco);

test('instanced headphones follow both ears on turned, leaning heads', () => {
  const props = new Props(), matrix = new Matrix4(), band = new Matrix4();
  for (const m of cast) {
    const d = m.d;
    const { head, Rh } = solvePose(d, { hTurn: 1.1, hTilt: -.24, hNod: .18 });
    const col = i => [Rh[i], Rh[i+3], Rh[i+6]];
    const height = figureHeadphones(matrix, { ...m, look: { print: parkPrint(m) } }, head, col(0), col(1), col(2));
    props.begin();
    props.headphones(matrix, height, m.i % 4);
    props.end();
    for (const part of ['headphones', 'headphoneShells', 'headphoneBand']) {
      const mesh = props.kinds[part].mesh;
      assert.equal(mesh.count, 1);
      mesh.getMatrixAt(0, band);
      assert.ok(new Vector3().setFromMatrixPosition(band).distanceTo(new Vector3().setFromMatrixPosition(matrix)) < 1e-6);
    }
    const crown = new Vector3(0, BAND_HEIGHT, 0).applyMatrix4(band);
    assert.ok(crown.distanceTo(new Vector3(...head)) > d.headR * (parkPrint(m) ? 1.8 : 1.1));
    for (const sign of [-1, 1]) {
      const ear = new Vector3(...head);
      for (const [i, amount] of [sign * .98 * .9, .02 * 1.04, .05 * .98].entries()) {
        ear.addScaledVector(new Vector3(...col(i)), amount * d.headR);
      }
      ear.applyMatrix4(matrix.clone().invert());
      assert.ok(ear.x * sign > .056 && ear.x * sign < SHELL_EDGE);
      assert.ok(Math.hypot(ear.y, ear.z) < 1e-6);
    }
  }
});

// Select the patch of skin at each ear from the real model, before posing.
function earPatch(mesh) {
  const { position, skinWeight, skinIndex, uv2 } = mesh.geometry.attributes;
  const head = mesh.skeleton.bones.findIndex(o => o.name === 'Bip01_Head');
  const pivot = new Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[head].clone().invert());
  const ears = [[], []];
  for (let i = 0; i < position.count; i++) {
    if (skinIndex.getX(i) !== head || skinWeight.getX(i) < .98 || uv2.getY(i) > .75) continue;
    const x = position.getX(i);
    if (Math.abs(x) < .073 || Math.abs(x) > .105) continue;
    if (Math.abs(position.getZ(i) - pivot.z) > .018 || Math.abs(position.getY(i) - pivot.y - .08) > .024) continue;
    ears[x > 0 ? 1 : 0].push(i);
  }
  return ears;
}

function toeRise(mesh) {
  const p = mesh.geometry.attributes.position, v = new Vector3();
  let shoe = Infinity, toe = Infinity;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) >= .23) continue;
    mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
    shoe = Math.min(shoe, v.y);
    if (p.getZ(i) < -.08) toe = Math.min(toe, v.y);
  }
  return toe - shoe;
}

test('real skinned dancers keep ear contact through jumps and level shoes on planted beats', async t => {
  // Replace browser IO only. Exercise the actual loader, wardrobe, poses and shoe correction.
  const prior = globalThis.self;
  globalThis.self = globalThis;
  t.after(() => { if (prior === undefined) delete globalThis.self; else globalThis.self = prior; });
  t.mock.method(TextureLoader.prototype, 'load', (_, done) => {
    const map = new DataTexture(new Uint8Array([255,255,255,255]), 1, 1);
    queueMicrotask(() => done(map));
    return map;
  });
  t.mock.method(GLTFLoader.prototype, 'loadAsync', function(url) {
    const data = readFileSync(new URL('../../public/' + url.split('/city-assets/')[1], import.meta.url));
    return this.parseAsync(Uint8Array.from(data).buffer, '');
  });
  const roster = new Map();
  for (let seed = 0; seed < 1000; seed++) {
    const m = { ...cast[roster.size % cast.length], seed };
    const print = parkPrint(m);
    const key = outfitOf(m) + (print ? ':disco' : '');
    if (!roster.has(key)) roster.set(key, { m: { ...m, look: { print } } });
  }
  assert.equal(roster.size, CROWD_FILES.length + 8);
  const dancers = [...roster.values()];
  const world = new Group();
  world.position.set(-12, 5, 81);
  world.rotation.y = .53;
  world.updateMatrixWorld(true);
  const near = createNearBodies(world, dancers.length, { shoeContact: true });
  near.choose(dancers);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(near.choose(dancers).size, dancers.length);
  const out = new Matrix4(), point = new Vector3();
  for (const time of [.4, 3.4, 10, 19.8, 20.55, 21.2]) {
    const frame = ACTIVITIES[disco.activity].frame(disco, time, cast);
    near.begin();
    for (const [i, e] of dancers.entries()) {
      const s = frame.members[i % cast.length];
      Object.assign(e, { wx: s.x, wy: s.lift + 1, wz: s.z, wh: s.heading, pose: s.pose });
      near.draw(e, solvePose(e.m.d, e.pose));
      const stretch = near.headphones(e.m, out);
      assert.ok(stretch > .78 && stretch < 1.9, outfitOf(e.m));
      const actor = near.group.children[i];
      actor.updateMatrixWorld(true);
      const mesh = actor.getObjectByProperty('isSkinnedMesh', true);
      if (!s.lift) assert.ok(toeRise(mesh) < .01, 'raised toe on ' + outfitOf(e.m));
      const ears = e.ears ??= earPatch(mesh);
      const intoCups = out.premultiply(world.matrixWorld).invert().multiply(mesh.matrixWorld);
      for (const [side, patch] of ears.entries()) {
        const tag = outfitOf(e.m) + ' ' + time + ' ' + side;
        assert.ok(patch.length, 'missing ear ' + tag);
        for (const k of patch) {
          mesh.getVertexPosition(k, point).applyMatrix4(intoCups);
          const x = side ? point.x : -point.x;
          assert.ok(x > .056 && x < SHELL_EDGE && Math.hypot(point.y, point.z) < .035, tag + ' ' + point.toArray());
        }
      }
    }
    near.end(.1);
  }
});
