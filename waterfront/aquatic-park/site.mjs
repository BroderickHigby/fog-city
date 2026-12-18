import {municipalSurface} from './municipal-site.mjs';
import {cutStandBed, standSurface} from './stands-site.mjs';
import {clubSandSurface} from '../hyde-pier/clubs-shore.mjs';
// USGS NAIP trace in the city's metre grid. The top of the beach stairs is the datum for
// the continuous cove promenade; the heights between these stations are interpolated.
export const SHORE = [
  [-2876, -1329, 5.03, 7, 9], [-2860, -1310, 4.54, 7, 10], [-2840, -1293, 4.2, 7, 11],
  [-2820, -1278, 4.1, 7, 11], [-2800, -1266, 4.0, 8, 13], [-2780, -1257, 3.95, 8, 14],
  [-2760, -1250, 3.9, 8, 14], [-2740, -1244, 3.85, 9, 17], [-2720, -1238, 3.8, 9, 19],
  [-2700, -1235, 3.8, 10, 21], [-2680, -1235, 3.8, 10, 24], [-2660, -1237, 3.8, 10, 27],
  [-2640, -1241, 3.8, 10, 29], [-2620, -1248, 3.8, 9, 31], [-2600, -1257, 3.8, 9, 32],
  [-2580, -1271, 3.75, 9, 32], [-2560, -1285, 3.65, 8, 30], [-2540, -1300, 3.55, 8, 26],
  [-2520, -1316, 3.45, 8, 22], [-2500, -1333, 3.35, 8, 18], [-2480, -1350, 3.20, 8, 12],
  [-2468, -1361, 3.1, 8, 8],
];
export const STEPS = { count: 5, run: 0.79, rise: 0.21 };
/**
 * The lower promenade (owner's note 2026-11-30: "a sidewalk between the stairs and the beach sand part"):
 * a paved walk at the foot of the beach steps, its seaward edge a low kerb down to the sand. It runs from
 * the west end of the bathhouse lawn to the foot of the east ramp: there a ramp in place of the steps climbs
 * from it to the upper promenade, where the Jefferson St slope (shoreContact) comes in. It narrows to nothing
 * at the club beach (hyde-pier/clubs-shore.mjs), whose sand starts at the foot of the last stair.
 */
export const LOWER_WALK = { west: -2760, taper: 6, width: 4.2, kerb: 0.18, rampWest: -2500, rampEast: -2470, east: -2468 };
// Sand starts past the short stone landing beside the Sea Scouts pier.
export const WEST_SAND_START = -2860;
export const SHOREFRONT_Y = 3.8;
/** Ghirardelli Square and the two Fontana towers, drawn by backdrop.js in place of the generic footprints. */
export const BACKDROP_IDS = Object.freeze([
  '201006.0000879', '201006.0000879-tower', '201006.0000969', '201006.0000969-tower', '201006.0001585',
  '201006.0002024', '201006.0002024-tower', '201006.0088391', '201006.0003524', '201006.0003692',
]);
export const AQUATIC_IDS = new Set(['201006.0002196', '201006.0002196-tower', '201006.0016308', ...BACKDROP_IDS]);
// Bathhouse outline from DataSF. +s follows the main facade east, +t points inland.
export const BATHHOUSE = { origin: [-2698.2, -1206.1], length: 77.8, north: -8.5, south: 10 };
const ux = 0.9873, uz = -0.1587;
export const museumPoint = (s, t) => [BATHHOUSE.origin[0] + s * ux - t * uz, BATHHOUSE.origin[1] + s * uz + t * ux];
export const museumLocal = (x, z) => {
  const dx = x - BATHHOUSE.origin[0], dz = z - BATHHOUSE.origin[1];
  return [dx * ux + dz * uz, -dx * uz + dz * ux];
};
export const EAST_LAWN = [[-2536,-1281],[-2504,-1306],[-2475,-1329],[-2465,-1309],[-2494,-1277],[-2516,-1260],[-2547,-1249],[-2554,-1257]];
export const WEST_LAWN = [[-2800,-1251],[-2773,-1242],[-2759,-1238],[-2759,-1215],[-2795,-1208],[-2806,-1230]];
export const SCOUTS = {
  deck: [[-2874,-1341],[-2860,-1352],[-2836,-1328],[-2858,-1310]],
  cabin: [[-2868,-1338],[-2859,-1345],[-2844,-1329],[-2853,-1322]],
  base: 3.9,
};
const lerp = (a, b, t) => a + (b - a) * t;
export const fade = (t) => { const a = Math.max(0, Math.min(1, t)); return a * a * (3 - 2 * a); };
const firstX = SHORE[0][0], lastX = SHORE.at(-1)[0];
// Van Ness Ave (road c15101000) at the cove. Protect the surveyed west-side road apron
// while the terrain under the beach is cut back on the opposite side of the promenade.
const TERMINAL = [[-2825.49,-1244.77],[-2867.46,-1296.97],[-2887.87,-1348.77],[-2898.8,-1404.25]];
function terminalClearance(x,z) {
  let distance = Infinity;
  for (let i = 1; i < TERMINAL.length; i++) {
    const [ax,az] = TERMINAL[i-1], [bx,bz] = TERMINAL[i];
    const dx=bx-ax, dz=bz-az;
    const u=Math.max(0, Math.min(1, ((x-ax)*dx + (z-az)*dz) / (dx*dx+dz*dz)));
    distance=Math.min(distance, Math.hypot(x-ax-u*dx,z-az-u*dz));
  }
  // At the exposed tip, preserve the lattice samples that interpolate back across the road.
  const apron = lerp(5.8, 10.5, fade((-1298-z)/18));
  return fade((distance-apron)/8);
}
function shoreSection(x) {
  const index = SHORE.findIndex(p => x <= p[0]);
  const i = index < 0 ? SHORE.length - 1 : Math.max(1, index);
  const a = SHORE[i - 1], b = SHORE[i], t = (x - a[0]) / (b[0] - a[0]);
  const sand = lerp(a[4], b[4], t);
  const lower = x < LOWER_WALK.west ? 0 : Math.min(LOWER_WALK.width, sand * 0.45) * fade((x - LOWER_WALK.west) / LOWER_WALK.taper)
    * fade((LOWER_WALK.east - x) / 20);
  return { z: lerp(a[1], b[1], t), y: lerp(a[2], b[2], t), walk: lerp(a[3], b[3], t), sand, lower };
}
/** 0 west of the east ramp, 1 at its top (the upper promenade's height): the ramp rises eastward. */
export const rampRise = (x) => Math.max(0, Math.min(1, (x - LOWER_WALK.rampWest) / (LOWER_WALK.rampEast - LOWER_WALK.rampWest)));
/** The height of the stair band at offset d (0 > d >= -STEPS.count*STEPS.run) from the promenade edge. */
export function stairY(x, section, d) {
  const steps = section.y - Math.ceil(-d / STEPS.run) * STEPS.rise;
  if (x < LOWER_WALK.rampWest) return steps;
  const u = rampRise(x);
  const foot = section.y - STEPS.count * STEPS.rise;
  return foot + (section.y - foot) * u;
}
/** The lower promenade's height: the foot of the steps. */
export const lowerWalkY = (section) => section.y - STEPS.count * STEPS.rise;
export function shoreAt(x) {
  return x >= firstX && x <= lastX ? shoreSection(x) : null;
}
export function beachY(section, offset) {
  const stairWidth = STEPS.count * STEPS.run, lower = section.lower ?? 0;
  const t = Math.max(0, Math.min(1, (-offset - stairWidth - lower) / (section.sand - lower)));
  // Steeper upper sand and broad wet intertidal shelf. The last metre continues below mean water.
  // Past the lower promenade the sand starts one kerb below its paving.
  const top = section.y - STEPS.count * STEPS.rise - (lower > 0 ? LOWER_WALK.kerb : 0.06);
  return lerp(top, -0.14, t ** 0.76);
}
export function shoreSurface(x, z) {
  const apron = municipalSurface(x,z);
  if (apron) return apron;
  const seating = standSurface(x,z);
  if (seating) return seating;
  const s = shoreAt(x);
  if (!s) return clubSandSurface(x,z);
  const d = z - s.z, stair = STEPS.run * STEPS.count;
  if (d >= 0 && d <= s.walk) return { y: s.y, kind: 'pavement' };
  if (d >= -stair && d < 0) return { y: stairY(x, s, d), kind: 'pavement' };
  if (s.lower > 0 && d < -stair && d >= -stair - s.lower) return { y: lowerWalkY(s), kind: 'pavement' };
  if (x >= WEST_SAND_START && d < -stair && d >= -stair - s.sand) return { y: beachY(s, d), kind: 'sand' };
  return null;
}
/** The drawn promenade's inland edge: a slope this wide from the walk down to the ground (model.js). */
export const WALK_SLOPE_M = 3.6;
/**
 * The tyres' height over the ground `g` (the road's 0), less `lift`, on the promenade and on its
 * sloped inland edge ({ h, ramp }), or null off both. The walk stands up to 14 cm over the street and the lawn
 * at the end of Jefferson St (drive notes 2026-11-29: the car met it as a kerb); its inland edge is
 * drawn as a 3.6 m slope down to the ground, so the tyres ride that slope: a ramp, no edge.
 */
export function shoreContact(x, z, g, lift = 0) {
  const shore = shoreSurface(x, z);
  if (shore) return { h: shore.y - g - lift, ramp: false };
  const s = shoreAt(x);
  if (!s) return null;
  const d = z - s.z;
  if (d <= s.walk || d > s.walk + WALK_SLOPE_M) return null;
  return { h: (1 - (d - s.walk) / WALK_SLOPE_M) * (s.y - g - lift), ramp: true };
}
export function aquaticGrade(x, z, original) {
  if (x < firstX - 18 || x > lastX + 18) return original;
  const s = shoreSection(x);
  const d = z - s.z;
  const stairWidth = STEPS.count * STEPS.run;
  // A lattice triangle can reach ten metres beyond the sand outline. Carry the excavation
  // through those vertices before tapering underground, including behind the two endpoints.
  const alongSand = fade((x - firstX + 18) / 9) * fade((lastX + 18 - x) / 9);
  const alongLand = fade((x - firstX) / 16) * fade((lastX + 7 - x) / 14);
  const along = lerp(alongSand, alongLand, fade((d + stairWidth) / (stairWidth + 1)));
  const dryProfile = s.y - 0.36 + Math.min(0, d) * STEPS.rise / STEPS.run;
  // The west shore crosses the lattice diagonally. Its low vertices need extra clearance
  // from the sand surface because a single triangle also reaches the raised promenade.
  const westClearance = 0.86 * fade((-2780 - x) / 35);
  const sandProfile = beachY(s, d) - 0.92 - westClearance;
  const cap = lerp(sandProfile, dryProfile, fade((d + stairWidth + 1.5) / 4));
  const shoreBlend = fade((s.walk + 14 - d) / 12) * fade((d + stairWidth + s.sand + 22) / 10);
  let next = lerp(original, Math.min(original, cap), along * shoreBlend * (x < -2805 ? terminalClearance(x,z) : 1));
  next = cutStandBed(x,z,next);
  if (x >= -2709 && x <= -2616 && d > 4) {
    const [a, b] = museumLocal(x, z);
    const w = fade((a + 14) / 9) * fade((BATHHOUSE.length + 14 - a) / 9) * fade((b + 22) / 10) * fade((11 - b) / 7);
    next = lerp(next, Math.min(next, SHOREFRONT_Y - 0.24), w);
  }
  return next;
}
