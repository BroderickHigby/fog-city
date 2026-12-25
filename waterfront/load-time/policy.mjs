// The load gate's rules as plain functions (waterfront/load-time/index.js uses them; the node spec
// tests them without a browser). A policy is waterfront/load-time/policy.json:
//   start     key patterns let through at once (what the start sequence waits for)
//   shuffled  keys the build also writes byte-shuffled as <file>.s4
//   places    key -> { r: radius in metres, p: [[x, z], ...] places it is used }: district loading
//   seen      key -> [[x, z], ...]: where a file fetched right after the menu is playable stands (the
//             landmarks of content/landmarks.json, big files seen from far): nearest first, so the
//             spawn's landmark (the Ferry Building at the Ferry start) comes first, not last
//   rest      key patterns: plain data (never held otherwise) that nothing of the near street needs: it waits like a model
//   first     key patterns: what stands along every street near by; it goes before all other held files, and the loading
//             picture waits for it (./near-first.mjs)
//   standIn   key patterns: files that something of the same shape stands in for until they come, so the picture does
//             not wait for them although they are used right here
//   soon      pattern -> metres: files with no one place (the street fleet's near and middle tiers) that
//             are fetched as if they stood this far from the viewer
// What stands in many places (a kind of tree, lamp or bench) has no line here: its part of the game tells where (./used-at.mjs).
import { EV_BASES } from '../fleet-tiers.mjs';
import { toldPlace } from './used-at.mjs';

/** Files the gate may hold: models, buffers and images. JSON, scripts and audio go at once (but for policy "rest"). */
export const HEAVY = /\.(glb|gltf|bin|webp|png|jpe?g|ktx2|hdr|exr|avif)(\?|#|$)/i;

/**
 * Kit files that streaming layers place all over the city (street furniture, patios, bike-share,
 * trees, people, cars, shared textures): never district-loaded, whatever one run saw. Their own
 * layers already load them by distance; the gate only keeps them out of the start.
 */
export const KITS = /^(models\/(street|street-furniture|patio|bike-share|vegetation|crowd|anim|waterfront-fleet|props|storefront-icons|storefront-interiors)\/|models\/(hydrant|traffic-cone|pigeon|dog|humanoid-[\w-]+)\.\w+$|textures\/)/;

/** A request's key: its path under the asset root or the waterfront folder, as policy.json names it. */
export function assetKey(url, base = 'http://127.0.0.1/') {
  let p;
  try { p = new URL(url, base).pathname; } catch { return null; }
  p = decodeURIComponent(p);
  const at = p.indexOf('/city-assets/');
  if (at >= 0) return p.slice(at + '/city-assets/'.length);
  // A built game may itself be mounted under /waterfront/. Resolve hashed files first.
  if (/\/assets\/[^/]+-[\w-]{8}\.\w+$/.test(p)) return 'asset:' + p.replace(/^.*\/assets\/(.+)-[\w-]{8}(\.\w+)$/, '$1$2'); // a vite build asset
  const wf = p.indexOf('/waterfront/');
  if (wf >= 0) return 'waterfront/' + p.slice(wf + '/waterfront/'.length);
  // The dev server serves public/ at the root.
  return p.replace(/^\//, '');
}

/** classify(url) -> 'start' | 'ready' | 'near', and placesFor(key), for one policy. */
export function makeClassifier(policy, { base, holdOnly = null } = {}) {
  // Only an explicitly selected EV has to exist before enterRide can finish.
  const cab = base && new URL(base, 'http://127.0.0.1/').searchParams.get('cab');
  const startRide = EV_BASES.has(cab) ? 'models/waterfront-fleet/' + cab + '.glb' : null;
  const start = (policy.start ?? []).map((s) => new RegExp(s)), rest = (policy.rest ?? []).map((s) => new RegExp(s));
  const places = new Map(Object.entries(policy.places ?? {}));
  for (const [key, p] of Object.entries(policy.seen ?? {})) if (!places.has(key)) places.set(key, { r: 0, p });
  const soon = Object.entries(policy.soon ?? {}).map(([s, d]) => [new RegExp(s), { r: 0, p: null, d }]);
  const byBasename = new Map();
  for (const [key, entry] of places) {
    const name = key.split('/').pop();
    byBasename.set(name, byBasename.has(name) ? null : entry); // null: two files share the name
  }
  const placesFor = (key) => {
    if (!key) return null;
    // A vite build names an imported file <name>-<hash>.<ext>: find it by its name when only one file has it.
    const place = toldPlace(key) ?? (key.startsWith('asset:') ? byBasename.get(key.slice(6)) : places.get(key));
    return place ?? soon.find(([r]) => r.test(key))?.[1] ?? null;
  };
  const classify = (url) => {
    if (/^(blob|data):/.test(url)) return 'start';
    const key = assetKey(url, base);
    if (!HEAVY.test(url)) return key !== null && rest.some((r) => r.test(key)) ? 'ready' : 'start';
    if (key === null || key === startRide) return 'start';
    if (start.some((r) => r.test(key)) || (holdOnly && !holdOnly.test(key))) return 'start';
    return placesFor(key)?.r && !KITS.test(key) ? 'near' : 'ready';
  };
  return { classify, placesFor, shuffled: new Set(policy.shuffled ?? []) };
}

/** Metres from the viewer to the nearest place a file is used (Infinity when unknown). */
export function distanceTo(place, v) {
  if (place?.uses) return Math.min(...place.uses.map((use) => distanceTo(use, v)));
  if (place?.d !== undefined) return place.d;
  if (!place?.p?.length || !v) return Infinity;
  let best = Infinity;
  for (const [x, z] of place.p) best = Math.min(best, Math.hypot(x - v.x, z - v.z));
  return best;
}

/** Close enough to fetch: inside the radius, and farther out the higher the viewer flies (1.5 m per metre over 20 m). */
export function inReach(place, v) {
  return distanceTo(place, v) <= place.r + Math.max(0, (v?.y ?? 0) - 20) * 1.5;
}
