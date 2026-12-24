// The microclimates of the cold chain runs (waterfront/cold-chain): the air, the sun and the bay breeze where the cab
// is, by district and by the game's weather. Pure: no DOM, no three.js, no clock, no storage.
//
// San Francisco on a summer afternoon: the fog belt in the west (the Sunset, the Richmond, the Presidio) sits in the low
// 60s °F under the marine layer, while the east in the lee of Twin Peaks (the Mission, Potrero Hill, Dogpatch) is in the
// mid 70s. The city is "cut in two by Twin Peaks", fog to the west and sun to the east. The numbers are round (°C) and
// follow typical August afternoon highs; they are a game's map of who is warmer, not a forecast.
//
// The weather is the game's own and global (ctx.get().weather): it moves the air and the sun everywhere and never
// changes which district is warmer. This module only reads it.
//
// The bay breeze: on the streets along the water (BREEZY) the air is a little cooler and the wind adds to the airflow
// over the cargo. That is what makes the Embarcadero the cool way and the streets inland the warm way.

/** °C to °F, for what the player reads (the game speaks mph: the dough and the air are told in °F). */
export const toF = (c) => c * 9 / 5 + 32;
/** °F to °C. */
export const toC = (f) => (f - 32) * 5 / 9;

/** The belts of the city: how much sun a district sees in each weather. */
export const BELTS = Object.freeze(['west', 'middle', 'east']);

/**
 * Each district's air on a clear summer afternoon (°C) and its belt. The 41 districts of public/tiles/sf/districts.json.
 * The fog belt west of Twin Peaks is cool and often grey; the north shore and the hills are mild; the sunny east is warm.
 */
export const DISTRICT_AIR = Object.freeze({
  // the fog belt: under the marine layer most summer afternoons
  'outer-richmond': [15, 'west'], 'sunset-parkside': [15, 'west'], 'lincoln-park': [15, 'west'], seacliff: [15, 'west'],
  lakeshore: [15, 'west'], 'twin-peaks': [15, 'west'], 'golden-gate-park': [16, 'west'], 'inner-richmond': [16, 'west'],
  'inner-sunset': [16, 'west'], presidio: [16, 'west'], 'west-of-twin-peaks': [17, 'west'], 'oceanview-merced-ingleside': [17, 'west'],
  // the middle: the north shore, the hills, the edge of the fog
  'presidio-heights': [17, 'middle'], 'lone-mountain-usf': [17, 'middle'], marina: [17, 'middle'], 'treasure-island': [17, 'middle'],
  'pacific-heights': [18, 'middle'], 'russian-hill': [18, 'middle'], 'north-beach': [19, 'middle'], 'financial-district-south-beach': [19, 'middle'],
  'nob-hill': [19, 'middle'], japantown: [19, 'middle'], 'western-addition': [19, 'middle'], 'haight-ashbury': [19, 'middle'],
  'outer-mission': [19, 'middle'], chinatown: [20, 'middle'], 'castro-upper-market': [20, 'middle'], 'hayes-valley': [20, 'middle'],
  'glen-park': [20, 'middle'],
  // the sunny east, in the lee of Twin Peaks
  'mission-bay': [21, 'east'], tenderloin: [21, 'east'], 'south-of-market': [22, 'east'], excelsior: [21, 'east'],
  'visitacion-valley': [21, 'east'], 'mclaren-park': [21, 'east'], 'noe-valley': [22, 'east'], portola: [22, 'east'],
  'bayview-hunters-point': [22, 'east'], 'potrero-hill': [22, 'east'], 'bernal-heights': [23, 'east'], mission: [24, 'east'],
});
/** Off every district (the bay, a bridge, the edge of the map): mild and open to the wind. */
export const NOWHERE = Object.freeze([17, 'middle']);

/**
 * The weather presets of the game (art/presets.js WEATHER_CHOICES): the change to the air (°C), the sun in each belt
 * (0 to 1: west, middle, east) and the strength of the bay breeze (0 to 1).
 */
export const WEATHER = Object.freeze({
  morning: Object.freeze({ air: -3, sun: Object.freeze([0, 0.3, 0.6]), breeze: 0.5 }),
  clear: Object.freeze({ air: 0, sun: Object.freeze([0.45, 0.85, 1]), breeze: 1 }),
  golden: Object.freeze({ air: -1, sun: Object.freeze([0.3, 0.6, 0.75]), breeze: 0.9 }),
  dusk: Object.freeze({ air: -3, sun: Object.freeze([0, 0.1, 0.15]), breeze: 0.8 }),
  'blue-hour': Object.freeze({ air: -3, sun: Object.freeze([0, 0, 0]), breeze: 0.7 }),
  night: Object.freeze({ air: -5, sun: Object.freeze([0, 0, 0]), breeze: 0.5 }),
  // (marine fog: the whole city is grey and cool, the fog belt coolest; the east still sees some sun; the fog comes in
  // on the sea breeze, so the waterfront is as breezy as on a clear afternoon)
  fog: Object.freeze({ air: -3, west: -1, sun: Object.freeze([0, 0.15, 0.55]), breeze: 1 }),
});
export const DEFAULT_WEATHER = 'clear';

/** The bay breeze: the air on a breezy street is this much cooler (°C, at full breeze) ... */
export const BREEZE_AIR = 1.5;
/** ... and the wind adds this much airflow over the cargo (m/s, at full breeze). */
export const BREEZE_WIND = 6;
/** The streets along the water where the bay (or the ocean) breeze blows. Names as in public/tiles/sf/roads.json. */
export const BREEZY = Object.freeze(['The Embarcadero', 'Terry A Francois Blvd', 'Jefferson St', 'Marina Blvd', 'Marina Green Dr', 'Great Hwy', 'Marine Dr', 'Cargo Way']);

/**
 * The climate where the cab is, written into `out` and returned: { air (°C), sun (0 to 1), wind (m/s), breeze (0 or 1),
 * district (id or null), belt }. `district` is the id of the district the cab is in (or null), `breezy` whether it is on a
 * breezy street (createBreeze), `weather` a preset id (an unknown one reads as clear).
 */
export function climate(district, breezy, weather, out = {}) {
  const w = WEATHER[weather] ?? WEATHER[DEFAULT_WEATHER];
  const [base, belt] = DISTRICT_AIR[district] ?? NOWHERE;
  const b = BELTS.indexOf(belt);
  let air = base + w.air + (belt === 'west' ? (w.west ?? 0) : 0);
  const breeze = breezy ? 1 : 0;
  air -= BREEZE_AIR * w.breeze * breeze;
  out.air = air;
  out.sun = w.sun[b] ?? 0;
  out.wind = BREEZE_WIND * w.breeze * breeze;
  out.breeze = breeze;
  out.district = DISTRICT_AIR[district] ? district : null;
  out.belt = belt;
  return out;
}

// ---------------------------------------------------------------- the district of a place
function inRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], zi = ring[i][1], xj = ring[j][0], zj = ring[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
/**
 * The id of the district (ctx.geography.districts.districts: [{ id, polygons, bbox }]) at (x, z), or null. `hint` is the
 * id found last time: tried first, since the cab stays in one district for minutes. (The lines of angel/days.mjs,
 * copied: the loops modules never import each other.)
 */
export function districtAt(districts, x, z, hint = null) {
  if (!Array.isArray(districts) || !Number.isFinite(x) || !Number.isFinite(z)) return null;
  const inside = (d) => {
    const b = d?.bbox;
    if (Array.isArray(b) && (x < b[0] || z < b[1] || x > b[2] || z > b[3])) return false;
    for (const poly of d?.polygons ?? []) {
      if (!Array.isArray(poly) || !poly.length) continue;
      if (!Array.isArray(poly[0][0])) { if (inRing(x, z, poly)) return true; continue; }
      const [outer, ...holes] = poly;
      if (inRing(x, z, outer) && !holes.some((h) => inRing(x, z, h))) return true;
    }
    return false;
  };
  if (hint) { const d = districts.find((q) => q?.id === hint); if (d && inside(d)) return d.id; }
  for (const d of districts) if (d?.id !== hint && inside(d)) return d.id ?? null;
  return null;
}

// ---------------------------------------------------------------- the breezy streets
const CELL = 60;
const cellKey = (cx, cz) => cx * 100003 + cz;

/**
 * The breezy streets of the road file (ctx.roads: { edges: [{ name, kind, widthM, points }] }), indexed in 60 m cells:
 * at(x, z) is true on one of them (within half its width and 6 m of curb). Built once at attach (a few hundred edges).
 * Returns { at(x, z), segments (count), lines() ([[x, z], ...] polylines, for the map) }.
 */
export function createBreeze(roads, names = BREEZY) {
  const wanted = new Set(names);
  const segs = []; // [ax, az, bx, bz, reach]
  const lines = [];
  for (const e of roads?.edges ?? []) {
    if (!wanted.has(e?.name) || !Array.isArray(e.points) || e.points.length < 2) continue;
    if (e.kind === 'stairs' || e.kind === 'path') continue;
    const reach = Math.max(10, (Number(e.widthM) || 10) / 2 + 6);
    lines.push(e.points);
    for (let i = 1; i < e.points.length; i++) {
      const a = e.points[i - 1], b = e.points[i];
      if (!Number.isFinite(a[0] + a[1] + b[0] + b[1])) continue;
      segs.push([a[0], a[1], b[0], b[1], reach]);
    }
  }
  const cells = new Map();
  segs.forEach((s, i) => {
    const r = s[4];
    const x0 = Math.floor((Math.min(s[0], s[2]) - r) / CELL), x1 = Math.floor((Math.max(s[0], s[2]) + r) / CELL);
    const z0 = Math.floor((Math.min(s[1], s[3]) - r) / CELL), z1 = Math.floor((Math.max(s[1], s[3]) + r) / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const k = cellKey(cx, cz);
      let list = cells.get(k);
      if (!list) cells.set(k, (list = []));
      list.push(i);
    }
  });
  function at(x, z) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    const list = cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return false;
    for (const i of list) {
      const [ax, az, bx, bz, r] = segs[i];
      const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz;
      let t = L > 0 ? ((x - ax) * dx + (z - az) * dz) / L : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = ax + dx * t - x, ez = az + dz * t - z;
      if (ex * ex + ez * ez <= r * r) return true;
    }
    return false;
  }
  return { at, segments: segs.length, lines: () => lines };
}
