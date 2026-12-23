// Oracle Park. The stadium is built in code (waterfront/ballpark/). The landmark model
// (content/landmarks.json "oracle-park", drawn by assets/blender/models/oracle_park.py) adds the statue
// of Willie Mays, the ORACLE PARK signs, the team band and banners, the Coca-Cola script on the bottle,
// the scoreboard clock and flags, the kayaks in McCovey Cove and the lights on the plaza palms.
// This layer, once the landmark is in the scene:
//  - puts the model's field datum on the drawn field (the model is authored against the field level);
//  - past 2,200 m shows the far tier (public/models/oracle-park_far.glb, under 3,000 triangles) in place
//    of the code-built ballpark and the landmark model, and follows the night with its lights.
// One call from main.js each frame, after ballpark.update(camera): oraclePark(scene, eye, ballpark).
import { findLandmark } from '../city/find-landmark.mjs';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { fcUniforms } from '../../src/render/materials.ts';
import { LIGHT_NIGHT_INTENSITY, lightBaseName, isLightMaterial } from '../../src/render/lights.ts';
import { HOME } from '../ballpark/plan.mjs';
import { LANDMARK_NAME, alignedY, farNightLevel, useFarTier } from './tiers.mjs';

let state = null;

function lightMaterials(root) {
  const out = [];
  const seen = new Set();
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [o.material].flat()) {
      if (!m || seen.has(m) || !m.emissive || !isLightMaterial(m.name ?? '')) continue;
      seen.add(m);
      out.push({ material: m, base: lightBaseName(m.name) });
    }
  });
  return out;
}

function loadFar(s) {
  s.farLoading = true;
  createTileLoader().loadAsync(CITY_ASSET_ROOT + (s.farUrl ?? 'models/oracle-park_far.glb')).then((gltf) => {
    const far = gltf.scene;
    far.name = LANDMARK_NAME + ' far';
    far.position.copy(s.root.position);
    far.quaternion.copy(s.root.quaternion);
    far.scale.copy(s.root.scale);
    far.visible = false;
    far.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; } });
    s.farLights = lightMaterials(far);
    s.night = -1;
    (s.root.parent ?? s.scene).add(far);
    s.far = far;
  }).catch((err) => console.warn('[oracle-park] far tier', err));
}

/** State for tests and pictures (the page exposes it as globalThis.__oraclePark). */
export function oracleParkInfo() {
  const s = state;
  if (!s) return { found: false };
  return { found: Boolean(s.root), far: Boolean(s.far), useFar: s.useFar, aligned: s.aligned, y: s.root ? +s.root.position.y.toFixed(3) : null,
    modelVisible: s.root ? s.root.visible : false, farLights: s.farLights.length };
}
if (typeof globalThis !== 'undefined') globalThis.__oraclePark = oracleParkInfo;

/** Per frame: find the landmark, align it to the field, swap the far tier by distance. */
export function oraclePark(scene, eye, ballpark) {
  if (!scene || !eye) return;
  if (!state || state.scene !== scene) state = { scene, root: null, nextLook: 0, far: null, farLoading: false, useFar: false, farLights: [], night: -1, aligned: false, farUrl: null };
  const s = state;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (!s.root) {
    if (now < s.nextLook) return;
    s.nextLook = now + 500;
    const root = findLandmark(scene, LANDMARK_NAME);
    if (!root) return;
    s.root = root;
    const model = root.children.find((c) => c.userData?.oraclePark) ?? root;
    s.farUrl = typeof model.userData?.far === 'string' ? model.userData.far : null;
    const y = alignedY(root.position.y, ballpark?.fieldY, model.userData?.fieldY, root.scale.y);
    s.aligned = y !== root.position.y || Number.isFinite(model.userData?.fieldY);
    root.position.y = y;
    root.updateMatrixWorld(true);
  }
  const dist = Math.hypot(eye.x - HOME[0], eye.y - s.root.position.y, eye.z - HOME[1]);
  // globalThis.__oracleParkFar = true | false forces a tier (tests and pictures).
  const forced = globalThis.__oracleParkFar;
  s.useFar = typeof forced === 'boolean' ? forced : useFarTier(s.useFar, dist);
  if (s.useFar && !s.far && !s.farLoading) loadFar(s);
  const swap = s.useFar && Boolean(s.far);
  s.root.visible = !swap;
  // ballpark.update(camera) has just set its own visibility for this frame; the far tier takes over past the switch.
  if (swap && ballpark?.group) ballpark.group.visible = false;
  if (s.far) {
    s.far.visible = swap;
    const night = fcUniforms.fcNight.value;
    if (swap && Math.abs(night - s.night) > 0.01) {
      s.night = night;
      for (const { material, base } of s.farLights) material.emissiveIntensity = farNightLevel(LIGHT_NIGHT_INTENSITY, base, night);
    }
  }
}
