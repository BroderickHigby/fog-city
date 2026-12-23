// Swaps Coit Tower's far tier in and out by the eye's distance (rule and numbers: far.mjs). The far
// model is loaded the first time it is wanted. Its night lights follow the same table as the near
// model's (src/render/lights.ts), since the city's light tracker only sees the landmark layer.
import { findLandmark } from '../city/find-landmark.mjs';
import { FAR_URL, LANDMARK_NAME, wantFar } from './far.mjs';

export function createCoitFarTier(scene) {
  const s = { root: null, far: null, loading: false, useFar: false, lights: [], night: -1, nextLook: 0, deps: null };
  async function load() {
    s.loading = true;
    try {
      const [{ CITY_ASSET_ROOT }, { createTileLoader }, lights, materials] = await Promise.all([
        import('../asset-root.mjs'), import('../../src/render/gltf-loader.ts'),
        import('../../src/render/lights.ts'), import('../../src/render/materials.ts')]);
      s.deps = { lightIntensity: lights.lightIntensity, night: materials.fcUniforms.fcNight };
      const gltf = await createTileLoader().loadAsync(CITY_ASSET_ROOT + FAR_URL);
      const far = gltf.scene;
      far.name = LANDMARK_NAME + ' far';
      far.position.copy(s.root.position); far.quaternion.copy(s.root.quaternion); far.scale.copy(s.root.scale);
      far.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true; o.receiveShadow = true;
        for (const m of [o.material].flat()) if (m?.name?.startsWith('light_')) s.lights.push(m);
      });
      (s.root.parent ?? scene).add(far);
      s.far = far;
    } catch (err) { console.warn('[coit] far tier', err); }
  }
  return {
    state: s,
    update(eye) {
      if (!eye) return;
      if (!s.root) {
        const now = performance.now();
        if (now < s.nextLook) return;
        s.nextLook = now + 500;
        s.root = findLandmark(scene, LANDMARK_NAME);
        if (!s.root) return;
      }
      const p = s.root.position;
      s.useFar = wantFar(s.useFar, Math.hypot(eye.x - p.x, eye.y - p.y, eye.z - p.z));
      if (s.useFar && !s.far && !s.loading) void load();
      const swap = s.useFar && Boolean(s.far);
      s.root.visible = !swap;
      if (!s.far) return;
      s.far.visible = swap;
      const night = s.deps.night.value;
      if (Math.abs(night - s.night) > 0.01) {
        s.night = night;
        for (const m of s.lights) m.emissiveIntensity = s.deps.lightIntensity(m.name, night);
      }
    },
  };
}
