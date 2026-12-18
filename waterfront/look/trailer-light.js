// Trailer light profiles: the light of one trailer preset, by URL only (trailer request D, 2026-12-01).
//
//   ?trailer=california-jump      the cable car scene at California and Powell (S07, S08, S09) gets its own light:
//                                 softer and lighter sun shadows from a finer map, more sky fill in the shade, a warmer
//                                 sun on the building fronts, a less blue grade, and (with ?sky=sunrise) the sun
//                                 8.5 degrees up instead of 3 (more sun on the building fronts).
//   &trailerLight=0               the preset with the old light (for a before/after).
//   ?trailer=race-start-ferry, ?trailer=drift-ferry, or &trailerLight=ferry (any take, the S02 air rig too): the Ferry
//                                 Building in sunrise and morning light (trailer notes v3, item B: "the ferry tower is too
//                                 bright"; the tower read almost white, frame median 185): the render exposure two thirds
//                                 of a stop down, so the tower keeps its colour and shape (drift-takes-2).
//
// waterfront/look/index.js reads it once in createLook (settings before the chunks are patched, presets before the
// atmosphere is made). Normal play and every other preset never see it.
import * as T from 'three';
import { sunriseClock } from './sun.js';

export const TRAILER_LIGHT = Object.freeze({
  // Sutro Tower over the fog (S05 v3, owner 2026-12-02: "the fog is off on the Sutro tower scene and the lighting"): a
  // clear sunrise like the Karl the Fog photographs: a deep blue sky to a pale clean horizon (no lavender band, no pink
  // streaks), the sun 5 degrees up and warm gold on the tower and the fog tops, blue shade, a bright bounce from the white
  // bank under the tower, almost no haze, exposure held so the bank reads white, not grey. The fog bank's own light:
  // trailer/presets.mjs (sutro-fog rise) and trailer/fog-volume.js.
  'sutro-fog': Object.freeze({
    weather: { clear: { sun: 1.2, hemi: 0.95, env: 0.8 } },
    film: { split: 0.12, saturation: 1.08, lift: 0.006 },
    exposure: 0.85,
    sunrise: {
      // look-fix-4: a slightly warmer gold on the tower from the low sun (owner's review; the fog takes less of it: warm .6)
      sun: { color: '#ff9c52', intensity: 4.45 },
      sunWarm: '#ffaa6c',
      hemi: { sky: '#8fb0e0', ground: '#d6d2cc', intensity: 0.85 },
      envIntensity: 0.55,
      elevation: 5, band: [0.5, 12],
      sky: { zenith: '#21509a', mid: '#4f80c4', horizon: '#e6e0d8', haze: '#d3dde9', horizonSun: '#f8c08a', hazeSun: '#fde0bc' },
      clouds: { low: { cover: 0 }, high: { cover: 0, lit: '#fff1e2', shade: '#b4c0d8' }, bank: { amount: 0 } },
      fog: { density: 0.00003 },
    },
  }),
  'california-jump': Object.freeze({
    // a finer shadow map over a longer reach (the long lenses look 300 m down the street), a wider filter with
    // more taps (soft edges without grain), and a lighter shade
    shadow: { mapSize: 8192, distance: 320, radius: 5, intensity: 0.8, taps: 16 },
    // sky fill and reflections in the shade (the shade sides and the near parked cars were almost black)
    weather: { clear: { sun: 1.25, hemi: 1.05, env: 0.85 } },
    ao: { intensity: 1.9 },
    // fine window grids on the far towers shimmer with the long lens: a little softer texture filtering
    mipBias: 0.5,
    // the cinema grade: less cool shade (the street read grey-blue), more colour between the buildings
    film: { split: 0.25, saturation: 1.14, lift: 0.018 },
    // the depth-of-field blur at 4K (look check 2026-12-01: saw-tooth edges on the far towers): a half-size gather
    // with 64 taps turned per pixel and a depth-aware upsample (look/cinema.js); the blur size is the same
    dof: { half: true, taps: 64 },
    // with ?sky=sunrise: a warmer, stronger sun, a less blue sky fill with a warm bounce from the sunlit street,
    // and the sun 8.5 degrees up (16 December: 08:15 PST, compass 128). Look check 2026-12-01: at 11 degrees
    // (08:32) the December sun stands further south and the towers on the south side of California St put the
    // north side's fronts in shade; 8.5 degrees keeps low gold sun on those fronts.
    sunrise: {
      sun: { color: '#ffa060', intensity: 3.1 },
      sunWarm: '#ff9a58',
      hemi: { sky: '#b4b7c6', ground: '#9a7c64', intensity: 1.5 },
      envIntensity: 0.5,
      elevation: 8.5, band: [0.5, 16],
    },
  }),
  // the Ferry Building (drift-takes-2): only the exposure, 2^(-2/3) = 0.63 (two thirds of a stop down); the bloom's display
  // threshold then catches less of the pale stone, so it falls with it
  ferry: Object.freeze({ exposure: 0.63 }),
});

/** Trailer presets that take a light profile of another name (drift-takes-2). */
export const PRESET_LIGHT = Object.freeze({ 'race-start-ferry': 'ferry', 'drift-ferry': 'ferry' });

/** The light profile a page asks for (a copy), or null. Only `?trailer=<id with a profile>`, never normal play. */
export function trailerLightFromParams(params) {
  const asked = params?.get?.('trailerLight');
  if (asked === '0' || asked === 'off') return null;
  // (&trailerLight=<profile>: that profile for any take, such as the S02 air rig at the Ferry Building; drift-takes-2)
  const trailer = params?.get?.('trailer');
  const id = asked && Object.hasOwn(TRAILER_LIGHT, asked) ? asked : trailer && Object.hasOwn(PRESET_LIGHT, trailer) ? PRESET_LIGHT[trailer] : trailer;
  if (!id || !Object.hasOwn(TRAILER_LIGHT, id)) return null;
  return { id, ...structuredClone(TRAILER_LIGHT[id]) };
}

/** The look settings with the profile laid over (a copy). Shadow, fill, ambient occlusion, mip bias, grade, focus blur and exposure. */
export function trailerSettings(settings, profile) {
  const s = structuredClone(settings);
  if (!profile) return s;
  const { taps, ...shadow } = profile.shadow ?? {};
  s.shadow = { ...s.shadow, ...shadow };
  s.shadow.maxDistance = Math.max(s.shadow.maxDistance ?? 0, s.shadow.distance);
  if (taps) s.shadowTaps = taps;
  s.weather = { ...s.weather };
  for (const [w, v] of Object.entries(profile.weather ?? {})) s.weather[w] = { ...(s.weather[w] ?? {}), ...v };
  if (profile.ao && s.ao) s.ao = { ...s.ao, ...profile.ao };
  if (profile.mipBias !== undefined) s.mipBias = profile.mipBias;
  if (profile.film && s.cinema?.on && s.cinema.film) s.cinema = { ...s.cinema, film: { ...s.cinema.film, ...profile.film } };
  if (profile.dof && s.cinema?.on && s.cinema.dof) s.cinema = { ...s.cinema, dof: { ...s.cinema.dof, ...profile.dof } };
  // (the render exposure, renderer.toneMappingExposure: look/index.js sets it; drift-takes-2)
  if (Number.isFinite(profile.exposure)) s.exposure = profile.exposure;
  s.trailerLight = profile.id;
  return s;
}

/**
 * After applySunrise (look/sunrise.js) and before applyDay: the sunrise preset's sun, sky fill and band, and the
 * clock time when the sun is `elevation` degrees up on the day (unless the page gives ?time). Returns the clock or null.
 */
export function trailerSunrise(presets, dayTable, profile, { time = null, dayOfYear = null } = {}) {
  const r = profile?.sunrise, p = presets?.clear;
  if (!r || !p) return null;
  const sun = { ...(p.__lookSun ?? p.sun), ...r.sun };
  presets.clear = { ...p, sun, __lookSun: sun, hemi: { ...p.hemi, ...r.hemi }, envIntensity: r.envIntensity ?? p.envIntensity };
  // (a profile may also lay its own sky, clouds and haze over the sunrise's: sutro-fog, S05 v3)
  if (r.sky) presets.clear.sky = { ...presets.clear.sky, ...r.sky };
  if (r.clouds) presets.clear.clouds = Object.fromEntries(Object.entries({ ...presets.clear.clouds, ...r.clouds }).map(([k, v]) => [k, { ...(presets.clear.clouds?.[k] ?? {}), ...v }]));
  if (r.fog) presets.clear.fog = { ...presets.clear.fog, ...r.fog };
  const day = dayOfYear ?? dayTable?.clear?.day ?? 350;
  const h = sunriseClock(day, r.elevation) ?? 9;
  const clock = time ?? `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
  if (dayTable) dayTable.clear = { ...(dayTable.clear ?? {}), time: clock, elevation: r.band, sunWarm: r.sunWarm };
  return clock;
}

// The PCF filter of three r186 takes 5 Vogel-disk taps turned per pixel; a wide radius with 5 taps is grainy.
// `taps` of them, the same pattern (the turn per pixel stays), for a soft edge. Once, before any program compiles.
const PCF5 = /shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0, 5, phi \)[\s\S]*?\) \* 0\.2;/;
export function softShadowChunk(source, taps) {
  const n = Math.max(5, Math.min(32, Math.round(Number(taps) || 5)));
  if (!PCF5.test(source)) return source;
  return source.replace(PCF5, `shadow = 0.0;\n\t\t\t\tfor ( int i = 0; i < ${n}; i ++ ) shadow += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, ${n}, phi ) * radius, shadowCoord.z ) );\n\t\t\t\tshadow /= ${n}.0;`);
}

let softInstalled = 0;
export function installSoftShadow(taps, chunks = T.ShaderChunk) {
  if (!taps || softInstalled) return softInstalled;
  const before = chunks.shadowmap_pars_fragment;
  chunks.shadowmap_pars_fragment = softShadowChunk(before, taps);
  softInstalled = chunks.shadowmap_pars_fragment !== before ? taps : 0;
  return softInstalled;
}
