// The web game's own skinned bodies for the figure crowds' nearest people (waterfront/park-life/
// near-bodies.js createNearBodies: the race's fans, the park's groups, the places' crowds) run in
// Node, for the tests and the reference fixtures that hold the app's pose of them (FogCityDriveKit
// CrowdBodyPose.swift, tools/near-pose.mjs nearFigure) to the game's: the module on a page that
// draws nothing (game-crowd.mjs withoutPage), its outfits fetched from the repository as the page
// fetches them (the asset root's URL is the public folder's), without their pictures (three.js
// parses none in Node: the crowd's compaction of them into one atlas then keeps the authored
// primitives, the same vertices on the same bones).
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
// (imported before the page stand-in: the game's models' root outside a page, '/city-assets/', is the public folder)
import { CITY_ASSET_ROOT } from '../../waterfront/asset-root.mjs';
import { withoutImages } from './game-occupants.mjs';
import { withoutPage } from './game-crowd.mjs';

const root = new URL('../../', import.meta.url);

/**
 * Runs `use({ make(max, options), settle(near, members), poseOf(near, e, j), module })` with the
 * game's module on its page stand-in: `make` is createNearBodies on a group of its own; `settle`
 * fetches the outfits of `members` (its ahead()) and waits for them; `poseOf` draws one person
 * (begin, choose, draw, end: the body posed at once, as for anybody within 12 m) and gives their
 * body's anchor, the lift draw() returned and each bone's world matrix by name; `ready(near, m)`
 * tells whether m's own outfit is loaded. Throws if an outfit failed to load.
 */
export async function withGameFigureBodies(use) {
  const fetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const text = String(url);
    if (!text.startsWith(CITY_ASSET_ROOT)) throw new Error(`the page fetched ${text}`);
    const buf = withoutImages(readFileSync(new URL('public/' + text.slice(CITY_ASSET_ROOT.length), root)));
    return { ok: true, status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
  };
  try {
    return await withoutPage(async () => {
      const module = await import('../../waterfront/park-life/near-bodies.js');
      const make = (max, options) => module.createNearBodies(new THREE.Group(), max, options);
      // (choose() takes one further than CLOSE_M only in their own outfit, when it is ready: no stand-in)
      const ready = (near, m) => near.choose([{ m, dist: 99 }]).size === 1;
      const settle = async (near, members) => {
        for (let i = 0; i < 4000; i++) {
          near.ahead(members.map((m) => ({ m, dist: 1 })));
          if (near.info().templates.includes('failed')) throw new Error('an outfit did not load');
          if (members.every((m) => ready(near, m))) return;
          await new Promise((r) => setTimeout(r, 5));
        }
        throw new Error('the outfits did not load');
      };
      const at = new THREE.Vector3();
      const poseOf = (near, e, j, dt = 1 / 60) => {
        near.begin();
        const chosen = near.choose([e]);
        if (!chosen.has(e)) throw new Error('no body for the person');
        const lift = near.draw(e, j);
        near.end(dt);
        // (the one body drawn: end() hides every other)
        const anchor = near.group.children.find((a) => a.visible);
        anchor.updateMatrixWorld(true);
        const bones = new Map();
        anchor.traverse((o) => { if (o.isBone && !bones.has(o.name)) bones.set(o.name, o.matrixWorld.toArray()); });
        return { anchor, lift, bones, scale: anchor.scale.x, place: anchor.getWorldPosition(at).toArray() };
      };
      return await use({ make, settle, poseOf, ready, module });
    });
  } finally {
    globalThis.fetch = fetch;
  }
}

/**
 * Each crowd file's own height as near-bodies.js load() measures it (`rec.height = box.max.y -
 * box.min.y` of the loaded scene's Box3), by file (CROWD_FILES' names): what pose scales the
 * anchor by (`s = e.m.d.H / b.height`), read back from a body drawn at a height of 1.72 m
 * standing still (to a part in 1e16).
 */
export async function gameFigureHeights() {
  const { CROWD_FILES } = await import('../../src/render/crowd-humans.ts');
  const { bodyDims, solvePose } = await import('../../waterfront/park-life/rig.mjs');
  return withGameFigureBodies(async ({ make, settle, poseOf }) => {
    const near = make(1, { shoeContact: true }), heights = new Map();
    for (const [i, file] of CROWD_FILES.entries()) {
      // (outfitOf reads the file from seed >>> 3)
      const m = { kind: 'adult', role: 'visitor', seed: 8 * i, d: bodyDims({ height: 1.72, build: 0 }) };
      await settle(near, [m]);
      const pose = {}, got = poseOf(near, { m, wx: 0, wy: 0, wz: 0, wh: 0, dist: 1, pose }, solvePose(m.d, pose));
      heights.set(file, m.d.H / got.scale);
    }
    return heights;
  });
}
