import { crossingBlend } from './soma-streets/crossing.mjs';
import {createTileLoader} from '../src/render/gltf-loader.ts';
import {CITY_ASSET_ROOT} from './asset-root.mjs';
import { FLEET_TIER_FILES } from './fleet-tiers.mjs';
import { browserProfile } from './device-profile.mjs';

// Keep the tyre contact halfway through the raised ribbon at the prepared pavement joints.
export const FLEET_DRAW_LIFT_M = .10;
export function fleetDrawLift(x,z) {
  return FLEET_DRAW_LIFT_M-.075*crossingBlend(x,z);
}
const models = new Map();
const loader = createTileLoader();
export function vehicleFamily(id) {
  if (!models.has(id)) {
    const pending = loader.loadAsync(CITY_ASSET_ROOT+'models/waterfront-fleet/'+id+'.glb').then(file=>file.scene.getObjectByName(id) ?? file.scene);
    models.set(id,pending);
    pending.catch(()=>models.delete(id));
  }
  return models.get(id);
}

// Only these families ship separate near and far meshes in waterfront-fleet.
const familiesWithTierFiles = new Set([
  'cargo-van', 'cargo-van-rack', 'compact-hatch', 'longshore-roadster',
  'riptide-spider', 'sedan', 'short-pickup', 'utility-suv',
]);

async function optionalFamily(id, file) {
  if (!familiesWithTierFiles.has(id)) return null;
  const url = CITY_ASSET_ROOT+'models/waterfront-fleet/'+id+file;
  try {
    const head = await fetch(url, {method:'HEAD'});
    if (!head.ok || /text\/html/i.test(head.headers.get('content-type') ?? '')) return null;
    const gltf = await loader.loadAsync(url);
    return gltf.scene.getObjectByName(id) ?? gltf.scene;
  } catch {
    return null;
  }
}
const tiers = new Map();
/** {near, mid, far} family roots. A tier without its own file is the middle root. */
export function vehicleFamilyTiers(id) {
  if (!tiers.has(id)) {
    // Phones draw the middle mesh up close too: the near files are about 2 MB each (device-profile.mjs).
    const near = typeof location !== 'undefined' && browserProfile().lite ? null : optionalFamily(id, FLEET_TIER_FILES[0]);
    const pending = Promise.all([near, vehicleFamily(id), optionalFamily(id, FLEET_TIER_FILES[2])])
      .then(([near, mid, far]) => ({ near: near ?? mid, mid, far: far ?? mid }));
    tiers.set(id, pending);
    pending.catch(() => tiers.delete(id));
  }
  return tiers.get(id);
}
