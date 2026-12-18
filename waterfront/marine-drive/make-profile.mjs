// Bakes the Marine Drive and lower Long Ave road profiles (profile.json), so every tile can be
// graded on its own, in the sim and in the renderer alike.
//
//   node waterfront/marine-drive/make-profile.mjs                    # summary, from dem-centerline.json
//   node waterfront/marine-drive/make-profile.mjs --dem <a.tif> <b.tif>  # resample the DEM into dem-centerline.json
//   node waterfront/marine-drive/make-profile.mjs --write            # rewrite profile.json
//
// Source. The shipped ground is a 10 m lattice of a 4 by 5 m DEM sample, so the bluff runs onto
// the south half of Marine Drive and the carriageway tilts by up to 5.4 m across 11 m. The road
// itself comes from the USGS 3DEP bare-earth DEM at its 1/3 arc-second-and-finer service
// resolution (about 0.9 by 1.1 m pixels, see README.md for the request and its SHA-256): every
// 2 m along the street line, the median of seven samples from 3 m left to 3 m right of the
// centre line. Those medians are kept in dem-centerline.json.
//
// Profile. A Whittaker smoother (second differences) over the DEM medians removes the DEM's
// paint, kerb and pixel noise and keeps the street's real rise and fall; the grade is capped;
// both ends of Marine Drive meet the shipped ground they fade into. Long Ave keeps its climb:
// where its carriageway still overlaps Marine Drive's (the first 14 m) it takes Marine Drive's
// height, then the smoother eases it into the DEM's climb.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { buildWorld, meshGroundHeight } from '../../src/sim/world.ts';
import { replaceLandmarkWorld } from '../../src/io/landmark-world.ts';
import { toLatLon } from '../../src/geo/project.ts';
import { MARINE_LINE, LONG_LINE, arcLengths, pointAt, project, whittaker, limitGrade } from './corridor.mjs';

export const PROFILE_METHOD = Object.freeze({
  stepM: 2,
  acrossM: Object.freeze([-3, -2, -1, 0, 1, 2, 3]),
  marine: Object.freeze({ lambda: 4e3, maxGrade: 0.05, endBlendM: 24 }),
  long: Object.freeze({ lambda: 2e3, maxGrade: 0.14, sharedM: 14, endBlendM: 24 }),
});

/** The 3DEP requests (same service, pixel grid and options; the second covers upper Long Ave). */
export const DEM_SOURCES = Object.freeze([
  Object.freeze({
    request: 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?bbox=-122.47704,37.80613,-122.46898,37.81109&bboxSR=4326&imageSR=4326&size=806,496&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&adjustAspectRatio=false&f=json',
    sha256: '6bb6bddf90908407bdb18c1b0d130418592035c91a0115ddc76c92baec812e59',
  }),
  Object.freeze({
    request: 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?bbox=-122.47057,37.80550,-122.46954,37.80632&bboxSR=4326&imageSR=4326&size=103,82&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&adjustAspectRatio=false&f=json',
    sha256: 'a3649c2a9de09c65dc34e32f474c865c11f7e4544322eb3c3a2648273133f32e',
  }),
]);
export const DEM_SOURCE = Object.freeze({
  dataset: 'USGS 3D Elevation Program (3DEP) bare-earth DEM, 3DEPElevation ImageServer exportImage',
  requests: DEM_SOURCES,
  pixel: '0.00001 deg (about 0.88 m east-west, 1.11 m north-south), float32 metres NAVD88',
  licence: 'US federal government work, public domain (17 U.S.C. 105)',
  fetched: '2026-11-26',
});

const median = (v) => { const s = v.slice().sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;

/** Stations every stepM metres along a line, up to lengthM. */
function stations(points, lengthM = Infinity) {
  const cum = arcLengths(points), L = Math.min(cum.at(-1), lengthM), n = Math.floor(L / PROFILE_METHOD.stepM) + 1;
  return { cum, L, list: Array.from({ length: n }, (_, i) => pointAt(points, cum, Math.min(L, i * PROFILE_METHOD.stepM))) };
}

/** DEM medians across the carriageway at every station (from 3DEP GeoTIFFs; the first that covers a point). */
export async function demCenterline(tifPaths) {
  const { parseGeoTiff } = await import('../../pipeline/lib/geotiff.ts');
  const rasters = tifPaths.map((path) => parseGeoTiff(new Uint8Array(readFileSync(path))));
  const dem = (x, z) => {
    const { lat, lon } = toLatLon(x, z);
    const r = rasters.find((r) => lon >= r.west && lon <= r.west + r.width * r.dLon && lat <= r.north && lat >= r.north - r.height * Math.abs(r.dLat));
    if (!r) throw new Error(`no DEM covers ${x.toFixed(1)}, ${z.toFixed(1)}`);
    const at = (i, j) => r.data[Math.max(0, Math.min(r.height - 1, j)) * r.width + Math.max(0, Math.min(r.width - 1, i))];
    const fx = (lon - r.west) / r.dLon - 0.5, fy = (r.north - lat) / Math.abs(r.dLat) - 0.5, i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
    return at(i, j) * (1 - tx) * (1 - ty) + at(i + 1, j) * tx * (1 - ty) + at(i, j + 1) * (1 - tx) * ty + at(i + 1, j + 1) * tx * ty;
  };
  const line = (points) => stations(points).list.map((p) => r2(median(PROFILE_METHOD.acrossM.map((d) => dem(p.x + p.dz * d, p.z - p.dx * d)))));
  return { source: DEM_SOURCE, stepM: PROFILE_METHOD.stepM, acrossM: PROFILE_METHOD.acrossM, marine: line(MARINE_LINE), long: line(LONG_LINE) };
}

/** The shipped ground (the sim's drawn lattice) from world.colliders.bin. */
export function shippedGround(repoRoot) {
  const bytes = new Uint8Array(readFileSync(new URL('public/tiles/sf/world.colliders.bin', repoRoot)));
  const world = buildWorld(replaceLandmarkWorld(decodeColliderPack(bytes).tiles, 'sf').tiles, null, null);
  return (x, z) => meshGroundHeight(world, x, z);
}

/** Smoothed profiles from the DEM medians; the ends of Marine Drive blend into the shipped ground. */
export function makeProfiles(dem, ground) {
  const m = PROFILE_METHOD;
  // Marine Drive: both ends pinned to the shipped ground at the line's ends (the grade fades out there).
  const ms = stations(MARINE_LINE), n = dem.marine.length;
  const y = dem.marine.slice(), w = y.map(() => 1);
  const startY = ground(MARINE_LINE[0][0], MARINE_LINE[0][1]), endY = ground(...MARINE_LINE.at(-1));
  const blend = Math.round(m.marine.endBlendM / m.stepM);
  for (let i = 0; i <= blend; i++) {
    const t = (i / blend) ** 2;
    y[i] = startY + (y[i] - startY) * t; y[n - 1 - i] = endY + (y[n - 1 - i] - endY) * t;
  }
  w[0] = w[n - 1] = 1e7;
  const marine = limitGrade(whittaker(y, w, m.marine.lambda), m.stepM, m.marine.maxGrade);
  const junctionS = ms.cum[10]; // MARINE_LINE[10] is n51484000
  const f = junctionS / m.stepM, i = Math.floor(f), t = f - i;
  const atJunction = marine[i] + (marine[i + 1] - marine[i]) * t;
  // Long Ave shares Marine Drive's surface where the two carriageways overlap (sharedM up from
  // the junction): those stations are pinned to Marine Drive's profile beside them.
  const ly = dem.long.slice(), lw = ly.map(() => 1), ls = stations(LONG_LINE).list, mc = ms.cum, ln = ly.length;
  for (let k = 0; k * m.stepM <= m.long.sharedM; k++) {
    const q = project(MARINE_LINE, mc, ls[k].x, ls[k].z), g = Math.min(n - 1, q.s / m.stepM), a = Math.floor(g), b = Math.min(n - 1, a + 1);
    ly[k] = marine[a] + (marine[b] - marine[a]) * (g - a); lw[k] = 1e7;
  }
  // The top meets Lincoln Blvd on the shipped ground (the grade fades out there).
  const topY = ground(...LONG_LINE.at(-1)), lblend = Math.round(m.long.endBlendM / m.stepM);
  for (let i = 0; i <= lblend; i++) { const t = (i / lblend) ** 2; ly[ln - 1 - i] = topY + (ly[ln - 1 - i] - topY) * t; }
  lw[ln - 1] = 1e7;
  const long = limitGrade(whittaker(ly, lw, m.long.lambda), m.stepM, m.long.maxGrade);
  return { marine, long, junctionS, atJunction };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = new URL('../../', import.meta.url), here = (f) => new URL(f, import.meta.url);
  const demArg = process.argv.indexOf('--dem');
  if (demArg > 0) {
    const dem = await demCenterline(process.argv.slice(demArg + 1).filter((a) => !a.startsWith('--')));
    writeFileSync(here('dem-centerline.json'), JSON.stringify(dem).replace(/\],"/g, '],\n"') + '\n');
    console.log(`wrote dem-centerline.json: ${dem.marine.length} + ${dem.long.length} stations`);
  }
  if (!existsSync(here('dem-centerline.json'))) throw new Error('dem-centerline.json is missing: run with --dem <3dep.tif>');
  const dem = JSON.parse(readFileSync(here('dem-centerline.json'), 'utf8'));
  const ground = shippedGround(root);
  const { marine, long, junctionS, atJunction } = makeProfiles(dem, ground);
  const grade = (h) => Math.max(...h.slice(1).map((v, i) => Math.abs(v - h[i]) / PROFILE_METHOD.stepM));
  const lattice = stations(MARINE_LINE).list.map((p) => ground(p.x, p.z));
  console.log(`marine: ${marine.length} stations; shipped centre line ${Math.min(...lattice).toFixed(2)}..${Math.max(...lattice).toFixed(2)} m, max grade ${(100 * grade(lattice)).toFixed(1)}%; DEM ${Math.min(...dem.marine).toFixed(2)}..${Math.max(...dem.marine).toFixed(2)} m, max grade ${(100 * grade(dem.marine)).toFixed(1)}%; profile ${Math.min(...marine).toFixed(2)}..${Math.max(...marine).toFixed(2)} m, max grade ${(100 * grade(marine)).toFixed(2)}%`);
  console.log(`long:   ${long.length} stations; DEM max grade ${(100 * grade(dem.long)).toFixed(1)}%, profile max grade ${(100 * grade(long)).toFixed(2)}%; junction ${atJunction.toFixed(3)} m at s ${junctionS.toFixed(1)}`);
  if (process.argv.includes('--write')) {
    const out = {
      description: 'Road heights (y, metres NAVD88 = the game\'s sea-level frame) every stepM metres of arc length: marine along MARINE_LINE (n54193000 east of Torpedo Wharf to n51483000 at Fort Point), long along LONG_LINE (n51484000 up Long Ave to n51328000 at Lincoln Blvd). Baked by make-profile.mjs from dem-centerline.json (USGS 3DEP) and the shipped colliders.',
      method: PROFILE_METHOD, stepM: PROFILE_METHOD.stepM, junctionS: r3(junctionS), marine: marine.map(r3), long: long.map(r3),
    };
    writeFileSync(here('profile.json'), JSON.stringify(out).replace(/\],"/g, '],\n"') + '\n');
    console.log('wrote profile.json');
  }
}
