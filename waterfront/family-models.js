import { crossingBlend } from './soma-streets/crossing.mjs';
import {createTileLoader} from '../src/render/gltf-loader.ts';
import {CITY_ASSET_ROOT} from './asset-root.mjs';
import { EV_BASES, FLEET_TIER_FILES } from './fleet-tiers.mjs';

// Keep the tyre contact halfway through the raised ribbon at the prepared pavement joints.
export const FLEET_DRAW_LIFT_M = .10;
export function fleetDrawLift(x,z) {
  return FLEET_DRAW_LIFT_M-.075*crossingBlend(x,z);
}
const models = new Map();
const loader = createTileLoader();
// The grid can draw a car as soon as any tier is decoded. Keep the best result
// independent of completion order. Looking it up must never start another fetch.
const ready = new Map();
function decoded(id, file, gltf) {
  const root = gltf.scene.getObjectByName(id) ?? gltf.scene;
  const tier = FLEET_TIER_FILES.indexOf(file);
  if (!ready.has(id) || tier < ready.get(id).tier) ready.set(id, { tier, root });
  return root;
}
export function loadedFamily(id) {
  return ready.get(id)?.root;
}

export function vehicleFamily(id) {
  if (!models.has(id)) {
    const file = FLEET_TIER_FILES[1];
    const pending = loader.loadAsync(CITY_ASSET_ROOT + 'models/waterfront-fleet/' + id + file)
      .then(gltf => decoded(id, file, gltf));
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

const optional = new Map(); // url -> pending root or null (each tier file is fetched once)
function optionalFamily(id, file) {
  if (!familiesWithTierFiles.has(id)) return Promise.resolve(null);
  const url = CITY_ASSET_ROOT+'models/waterfront-fleet/'+id+file;
  if (!optional.has(url)) {
    const pending = loader.loadAsync(url)
      .then(gltf => decoded(id, file, gltf))
      .catch(() => null);
    optional.set(url, pending);
  }
  return optional.get(url);
}
/**
 * The family's far tier alone (its .lod2 file, about 130 KB), or the middle root when it has no tier
 * files: what the street fleet draws until vehicleFamilyTiers(id) has the near and middle files.
 * The start (the menu) waits only for these; the near and middle tiers follow.
 */
export function vehicleFamilyFar(id) {
  id = EV_BASES.get(id) ?? id;
  return optionalFamily(id, FLEET_TIER_FILES[2]).then((far) => far ?? vehicleFamily(id));
}
const tiers = new Map();
/** {near, mid, far} family roots. A tier without its own file is the middle root. */
export function vehicleFamilyTiers(id) {
  if (!tiers.has(id)) {
    const pending = Promise.all([optionalFamily(id, FLEET_TIER_FILES[0]), vehicleFamily(id), optionalFamily(EV_BASES.get(id) ?? id, FLEET_TIER_FILES[2])])
      .then(([near, mid, far]) => ({ near: near ?? mid, mid, far: far ?? mid }));
    tiers.set(id, pending);
    pending.catch(() => tiers.delete(id));
  }
  return tiers.get(id);
}
