export { fleetDrawLift, FLEET_DRAW_LIFT_M } from './vehicle-ground.mjs';
import {createTileLoader} from '../src/render/gltf-loader.ts';
import {CITY_ASSET_ROOT} from './asset-root.mjs';
import { EV_BASES, FLEET_TIER_FILES } from './fleet-tiers.mjs';
import { pageQuality } from './load-time/quality.js';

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
 * The near body of a family (a phone's: the middle one) read anew by the loader of a view with a renderer of its own, the garage. The bodies
 * above share their pictures with every such car in the streets, and the page closes a picture once the city's renderer has it.
 */
export async function ownVehicleFamily(id, own) {
  const [near, mid] = FLEET_TIER_FILES, load = (file) => own.loadAsync(CITY_ASSET_ROOT + 'models/waterfront-fleet/' + id + file);
  const gltf = pageQuality.handheld || !familiesWithTierFiles.has(id) ? await load(mid) : await load(near).catch(() => load(mid));
  return gltf.scene.getObjectByName(id) ?? gltf.scene;
}
/**
 * The distant mesh of a family (an electric car's is its donor's). A missing grid
 * file or family uses the usual distant mesh, then the middle.
 */
export function vehicleFamilyFar(id) {
  id = EV_BASES.get(id) ?? id;
  const fallback = () => optionalFamily(id, FLEET_TIER_FILES[2]).then(far => far ?? vehicleFamily(id));
  return grid.has(id) ? grid.get(id).then(root => root ?? fallback()) : fallback();
}
/**
 * The family whose distant mesh a street car wears until its own tiers arrive, right after the first picture. The surfers' wagon and the workshop
 * van have one file each (278 and 229 kB), so they start as the plain car and van that they were made from. The first race's street has no van near
 * its grid: there the vans start as the grid's off-roader, and no file but the grid's own is on the line before the first picture.
 */
const STARTERS = new Map([...EV_BASES, ['surf-wagon', 'utility-suv'], ['service-van', 'cargo-van']]);
export function starterFamily(id) {
  const first = STARTERS.get(id) ?? id;
  return grid.size && !grid.has(first) && first.startsWith('cargo-van') ? 'utility-suv' : first;
}
/** The starter for street traffic and parked cars: views that take vehicleFamilyTiers' meshes as soon as they are in. */
export const vehicleFamilyStarter = (id) => vehicleFamilyFar(starterFamily(id));
const tiers = new Map();
/** {near, mid, far} family roots. A tier without its own file is the middle root. */
export function vehicleFamilyTiers(id) {
  if (!tiers.has(id)) {
    // When the starter is available, leave the distance-only download
    // until the normal fleet is streaming. The final tiers are unchanged.
    const base = EV_BASES.get(id) ?? id;
    const midRoot = vehicleFamily(id);
    const distant = () => optionalFamily(base, FLEET_TIER_FILES[2]);
    // A phone at Low draws the middle mesh up close too: the near files are about 2 MB each (device-profile.mjs).
    const near = pageQuality.handheld ? null : optionalFamily(id, FLEET_TIER_FILES[0]);
    const pending = Promise.all([near, midRoot, grid.size ? midRoot.then(distant) : distant()])
      .then(([near, mid, far]) => ({ near: near ?? mid, mid, far: far ?? mid }));
    tiers.set(id, pending);
    pending.catch(() => tiers.delete(id));
  }
  return tiers.get(id);
}
