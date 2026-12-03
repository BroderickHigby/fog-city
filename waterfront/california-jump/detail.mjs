// Full detail for the California jump's trailer takes (look check 4K, 2026-12-01: "parked and far cars are boxes",
// "the riders are peg figures"). Only ?trailer=california-jump; every other page gets null and nothing changes.
//
//   cars    every kerb car (street-life) within `cars.range` m of a camera in the shot's box draws from the fleet's
//           near (full-detail) file, up to `cars.max` of them; moving and parked fleet cars within `fleetNear` m of
//           the viewer take their near tier too (fleet-tiers.mjs)
//   people  the cable car's riders as the skinned crowd bodies out to `riders` m (front boards: cablecar-jump/riders.js;
//           the seated riders, the back boards and the gripman: california-jump/people.js), and `bystanders` people
//           on the pavements at the Powell St crossing, most of them filming with phones
//   rails   the California line's rail heads and cable slot in the road (rails.js)
// &detail=0 turns it off (a before/after).
// Pure (no three.js): index.js lays it over the shared tables at import time, before the city is made.

/** The Powell St crossing on California St (street-signs corner n25002000), frame metres. */
export const CROSSING = Object.freeze({ x: -1355.2, z: 389.2 });

export const DETAIL = Object.freeze({
  // the cameras of the shot stand up the hill west of the crossing (front 156 m, field 118 m, tight 95 m, drone)
  cars: Object.freeze({ box: Object.freeze([CROSSING.x - 330, CROSSING.z - 180, CROSSING.x + 200, CROSSING.z + 180]), range: 200, max: 64 }),
  fleetNear: 200,
  riders: 250,
  bystanders: 10,
  // the cable car's rails and slot in the street (rails.js): about 3,000 triangles, two draws
  rails: true,
});

/** The detail a page asks for (a copy), or null. */
export function trailerDetail(params) {
  if (params?.get?.('trailer') !== 'california-jump') return null;
  const off = params.get('detail');
  if (off === '0' || off === 'off') return null;
  return structuredClone(DETAIL);
}

/** Lay the detail over the shared tables: the real-car zones and source, the fleet tier rule. Returns what it set. */
export function installDetail(detail, { zones, source, tiers }) {
  if (!detail) return null;
  const zone = Object.freeze({ ...detail.cars, box: Object.freeze([...detail.cars.box]) });
  if (zones && !zones.some((z) => z.trailer)) zones.push(Object.freeze({ ...zone, trailer: 'california-jump' }));
  if (source) source.near = true;
  if (tiers) tiers.nearUnder = detail.fleetNear;
  return { zone, near: Boolean(source), fleetNear: tiers ? detail.fleetNear : 0 };
}
