// The web game's own Marina Green visitors (waterfront/marina-trail/green-visitors.js) run in Node,
// for the tests and the reference fixtures that hold the drive core's visitors (core/green-visitors.mjs)
// and the app's pose (FogCityDriveKit GreenPose.swift, tools/near-pose.mjs nearGreen) to them: the
// module on a page that draws nothing (game-crowd.mjs withoutPage), its models loaded from the
// repository as its loader would fetch them (GLTFLoader's load reading the file: a crowd body's URL
// under the asset root is the public folder's, a runner's its own file, each without its pictures).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
// (imported before the page stand-in: the game's models' root outside a page, '/city-assets/', is the public folder)
import { CITY_ASSET_ROOT } from '../../waterfront/asset-root.mjs';
import { GREEN } from '../core/green-visitors.mjs';
import { withoutImages } from './game-occupants.mjs';
import { withoutPage } from './game-crowd.mjs';

const root = new URL('../../', import.meta.url);
const [CX, CZ] = GREEN.centre;

/**
 * A lawn that is not flat, so a couple's heads are not level and the pose's partnerHeightDelta and
 * the kiss's reach both matter (the module takes any ground; the drive's is the slice's).
 */
export const GREEN_LAWN = (x, z) => 2.1 + 0.013 * (x - CX) - 0.007 * (z - CZ) + 0.03 * Math.sin(0.9 * x) * Math.cos(0.7 * z);

/** The game's bones whose places the checks compare (green-visitors.js info()'s `joints`). */
export const GREEN_JOINTS = Object.freeze(['Head', 'MUpperLip', 'MBottomLip', 'L_Hand', 'R_Hand', 'L_Foot', 'R_Foot']);

/**
 * Runs `use({ make(ground, seed), settle(game) })` with the game's module on its page stand-in:
 * `make` is green-visitors.js createGreenVisitors on a scene of its own; `settle(game)` waits until
 * the groups of a visit that started in the last update have their models (the page's load after
 * the frame). Throws if an outfit failed to load.
 */
export async function withGameGreen(use) {
  const load = GLTFLoader.prototype.load;
  GLTFLoader.prototype.load = function (url, onLoad, onProgress, onError) {
    try {
      const path = url.startsWith('file:') ? fileURLToPath(url) : fileURLToPath(new URL('public/' + url.slice(CITY_ASSET_ROOT.length), root));
      const bytes = new Uint8Array(withoutImages(readFileSync(path)));
      this.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '', onLoad, onError);
    } catch (error) { onError?.(error); }
  };
  const failed = [], warn = console.warn;
  console.warn = (...args) => { if (String(args[0]).includes('Marina Green')) failed.push(args.map(String).join(' ')); else warn(...args); };
  try {
    return await withoutPage(async () => {
      const { createGreenVisitors } = await import('../../waterfront/marina-trail/green-visitors.js');
      const make = (ground, seed) => createGreenVisitors(new THREE.Scene(), ground, seed);
      const settle = async (game) => {
        const { planned } = game.info();
        for (let i = 0; i < 400 && game.info().groups.length < planned; i++) await new Promise((r) => setTimeout(r, 2));
      };
      const out = await use({ make, settle });
      if (failed.length) throw new Error(`Marina Green's outfits did not all load: ${failed.join('; ')}`);
      return out;
    });
  } finally {
    GLTFLoader.prototype.load = load;
    console.warn = warn;
  }
}
