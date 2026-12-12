// Distance tiers for the street fleet. Each family may ship three files in
// public/models/waterfront-fleet/: <id>.lod0.glb (near), <id>.glb (middle) and
// <id>.lod2.glb (far). A missing near or far file falls back to the middle file.
export const FLEET_TIER_FILES = ['.lod0.glb', '.glb', '.lod2.glb'];
// One shared mid mesh per electric variant. Its donor supplies the distant
// silhouette during startup and the inexpensive far tier once driving.
export const EV_BASES = new Map([['bay-fastback', 'sedan'], ['bay-crossover', 'utility-suv']]);

// A car is near under 25 m and far beyond 90 m. It changes tier only when it is
// this many metres past the edge, so a car on the edge does not flicker.
export const FLEET_TIER_EDGES_M = [25, 90];
export const FLEET_TIER_HYSTERESIS_M = [3, 6];

// A trailer take may ask for the near (full-detail) file for every car within `nearUnder` metres of the viewer
// (california-jump/detail.mjs, ?trailer=california-jump only). 0: the edges above, as in every game.
export const FLEET_TIER_OVERRIDE = { nearUnder: 0 };

/** Tier index for a car `distance` metres from the viewer: 0 near, 1 middle, 2 far. */
export function fleetTier(distance, previous) {
  if (FLEET_TIER_OVERRIDE.nearUnder > 0 && distance < FLEET_TIER_OVERRIDE.nearUnder) return 0;
  const [near, far] = FLEET_TIER_EDGES_M;
  const tier = distance < near ? 0 : distance < far ? 1 : 2;
  if (previous === undefined || previous === tier) return tier;
  const edge = tier > previous ? previous : previous - 1;
  return Math.abs(distance - FLEET_TIER_EDGES_M[edge]) > FLEET_TIER_HYSTERESIS_M[edge] ? tier : previous;
}

/** [near, middle, far] sources to unique sources plus the index of each tier in that list. */
export function tierSlots(sources) {
  const unique = [...new Set(sources)];
  return { unique, slot: sources.map((s) => unique.indexOf(s)) };
}
