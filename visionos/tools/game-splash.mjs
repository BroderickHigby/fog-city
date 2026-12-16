// The splash the web game draws where the cab goes into the bay (waterfront/water-crash-view.js
// createWaterCrashView), made here as main.js makes it (one view in the scene, drawn each frame
// with water-crash.mjs info()), in a scene of its own. three.js builds and poses it in Node without
// a page: nothing in the view draws, it only places, sizes, colours and fades its meshes.
//
// export-scene.mjs takes its two shapes from it (the cloud's sphere and the ring of spray); the
// kit's WaterSplash mirrors its draw (browser code: three.js), and the numbers here, the game's
// own draw at a run of moments, are the kit's test (Fixtures/reference-splash.json, written by
// export-reference.mjs).
import { Group } from 'three';
import { createWaterCrashView } from '../../waterfront/water-crash-view.js';

export const SPLASH_SOURCE = 'waterfront/water-crash-view.js';

/** The game's view in a scene of its own: its draw, and its root (children: core, stem, ten lobes, ring). */
export function gameWaterSplash() {
  const scene = new Group();
  const draw = createWaterCrashView(scene);
  const root = scene.children[0];
  if (scene.children.length !== 1 || root.children.length !== 13) throw new Error('the game\'s water crash view is not a root of 13 meshes');
  const [core, stem, ...rest] = root.children, ring = rest.pop();
  if (ring.geometry.type !== 'TorusGeometry' || [core, stem, ...rest].some((m) => m.geometry !== core.geometry || m.geometry.type !== 'IcosahedronGeometry'))
    throw new Error('the game\'s water crash view: not one sphere for the cloud and a torus for the ring');
  return { draw, root, parts: { core, stem, lobes: rest, ring }, names: ['core', 'stem', ...rest.map((_, i) => `lobe-${i}`), 'ring'] };
}

const round = (v, d = 9) => Math.round(v * 10 ** d) / 10 ** d;

/**
 * The game's draw at a run of moments of a crash, for the kit's mirror: whether it shows, where its
 * root is, and each part's place, size, colour (three's working colour: linear) and opacity, in the
 * root's frame, in the order of `names`.
 */
export function splashReference() {
  const { draw, root, names } = gameWaterSplash();
  const hit = { x: -283.4680181690513, y: 0, z: -388.5438572112598, heading: 0.9570964858346597 };
  const ages = [0, 1 / 60, 0.05, 0.1, 0.2, 0.3, 0.5, 0.7, 0.85, 0.9, 1.05, 1.08, 1.2, 1.3, 1.5, 1.7, 1.9, 1.97, 1.98, 2.07];
  const frames = ages.map((age) => {
    draw({ event: { hit, spawn: { x: 0, z: 0, heading: 0 }, id: 1 }, age });
    if (!root.visible) return { age, visible: false };
    return {
      age, visible: true, root: root.position.toArray().map((v) => round(v)),
      parts: root.children.map((m) => ({
        position: m.position.toArray().map((v) => round(v)), scale: m.scale.toArray().map((v) => round(v)),
        color: [m.material.color.r, m.material.color.g, m.material.color.b].map((v) => round(v)), opacity: round(m.material.opacity),
      })),
    };
  });
  // (and no splash while the cab drives)
  draw({ event: null, age: 0 });
  if (root.visible) throw new Error('the game\'s splash shows with no crash');
  return { source: SPLASH_SOURCE, hit, names, frames };
}
