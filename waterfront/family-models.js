export { fleetDrawLift, FLEET_DRAW_LIFT_M } from './vehicle-ground.mjs';
import {createTileLoader} from '../src/render/gltf-loader.ts';
import {CITY_ASSET_ROOT} from './asset-root.mjs';
import { EV_BASES, FLEET_TIER_FILES } from './fleet-tiers.mjs';

const models = new Map();
const loader = createTileLoader();
// The grid can draw a car as soon as any tier is decoded. Keep the best result
// independent of completion order. Looking it up must never start another fetch.
const ready = new Map();
function decoded(id, file, gltf) {
  const root = gltf.scene.getObjectByName(id) ?? gltf.scene;
  const tier = FLEET_TIER_FILES.indexOf(file);
  // The far file's paint: every copy of it carries the pop-in fade's code (pop-in-fade/index.js fleetFarFade).
  if (tier === 2) root.traverse((o) => { if (o.isMesh && o.material) o.material.userData.fcFleetFar = true; });
  if (!ready.has(id) || tier < ready.get(id).tier) ready.set(id, { tier, root });
  return root;
}
export function loadedFamily(id) {
  return ready.get(id)?.root;
}

// Replace the six distant starters on the opening grid with one shared
// download. Never displace a full mid or near body that won the race.
const grid = new Map();
export function loadGridFleet({ file, families }) {
  const fleet = loader.loadAsync('./assets/' + file).catch(() => null);
  for (const id of families) {
    grid.set(id, fleet.then(gltf => {
      const root = gltf?.scene.getObjectByName(id);
      if (!root) return null;
      if (!ready.has(id) || ready.get(id).tier === 2) ready.set(id, { tier: 2, root });
      return root;
    }));
  }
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
 * The starter for street traffic and parked cars until the full tiers arrive.
 * A missing grid file or family uses the usual distant mesh, then the middle.
 */
export function vehicleFamilyFar(id) {
  id = EV_BASES.get(id) ?? id;
  const fallback = () => optionalFamily(id, FLEET_TIER_FILES[2]).then(far => far ?? vehicleFamily(id));
  return grid.has(id) ? grid.get(id).then(root => root ?? fallback()) : fallback();
}
const tiers = new Map();
/** {near, mid, far} family roots. A tier without its own file is the middle root. */
export function vehicleFamilyTiers(id) {
  if (!tiers.has(id)) {
    // When the starter is available, leave the distance-only download
    // until the normal fleet is streaming. The final tiers are unchanged.
    const base = EV_BASES.get(id) ?? id;
    const midRoot = vehicleFamily(id);
    const distant = () => optionalFamily(base, FLEET_TIER_FILES[2]);
    const pending = Promise.all([optionalFamily(id, FLEET_TIER_FILES[0]), midRoot, grid.has(base) ? midRoot.then(distant) : distant()])
      .then(([near, mid, far]) => ({ near: near ?? mid, mid, far: far ?? mid }));
    tiers.set(id, pending);
    pending.catch(() => tiers.delete(id));
  }
  return tiers.get(id);
}
