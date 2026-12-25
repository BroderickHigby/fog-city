// The shared look of every view: one table of numbers that a quality level can pick or scale.
//
//   import { lookSettings, LOOK_LEVELS } from './look/settings.js';
//   const s = lookSettings('high');                         // a copy, safe to change
//   const s2 = lookSettings('high', { ao: { intensity: 0.8 } }); // with overrides (deep merge)
//   const s3 = scaleLook(lookSettings('high'), 0.5);       // half the cost-bearing numbers
//
// What each group does (waterfront/look/index.js applies it):
//   post      false: the frame goes straight to the screen (no ambient occlusion, sharpening or grade);
//             true: the scene renders into an off-screen picture first (look/post.js) and is finished there.
//   msaa      multisample count of that picture (0, 2, 4); the canvas's own antialias stays as main.js made it.
//   ao        screen-space ambient occlusion from the depth buffer: `scale` is its resolution against
//             the screen, `samples` taps a pixel, `radius` metres at the camera, growing by `radiusPerMetre`
//             of distance up to `maxRadius` (so a street corner and a whole block both get shade),
//             `intensity` and `power` its strength, `fade` the distance (m) where it has gone.
//   shadow    the sun's one shadow map, fitted to what the camera sees: `distance` metres ahead at street
//             level, plus `heightGain` metres for each metre the camera is above the ground, at most
//             `maxDistance`; `mapSize` texels, `radius` filter softness in texels, `edge` share of the map
//             over which the shadow fades out at its border.
//   anisotropy  texture filtering at grazing angles (the renderer's maximum caps it); mipBias < 0 is sharper.
//   sharpen   contrast-adaptive sharpening of the finished picture, 0 (off) to 1.
//   grade     display-space finish: contrast around mid grey, saturation.
//   weather   per weather id: sun, sky-light (hemisphere) and reflection (scene.environmentIntensity)
//             multipliers, the haze (scene fog density) multiplier, and optionally shadowReach (a
//             multiplier on the shadow's reach: moonlight shadows need not reach far). With the post passes on:
//             bloom (look/bloom.js: display threshold, knee, intensity), sunAir (light in the air toward the sun:
//             colour, strength 0..1, tight: a higher number gathers it closer round the sun) and mist (drifting banks
//             of thicker fog: extra fog a metre, metres it thins over with height, drift in m/s). The others change the light itself, so they apply on every level that has a sun.
//   day       per weather id, set once before the atmosphere is made (look/day.js): `time` the clock
//             time of the sun (Pacific daylight time on day `day` of the year; a page may ask for
//             another with ?time=HH:MM), the bay's body colour and air, and the far land's air.
//   air       per weather id, read every frame (look/air.js): `fresnelFar` caps the water's mirror share
//             far out (a wind-roughened bay shows its own colour, not a white horizon), `body` scales
//             the water's own colour, `town` draws streets, roofs and trees on the far shores (0 off),
//             `lowHaze` scales the white sea haze that sits on the far low shores (1 as the atmosphere has it).

//   cast      per weather: strength of the building shadows past the shadow map (look/far-shadow.js), 0 or absent: none

//   openSky   per weather: how far tall buildings hide the sky's light from a street (look/open-air.js), 0 or absent: none
//   veil      per weather: haze in the sky's own colour (look/open-air.js): share a metre, metres it thins over with
//             height, the furthest metre that counts (the far hills carry their own air)

//   cinema    the trailer finish, on only at the `cinema` level (?quality=cinema or Quality: Cinematic in the menus;
//             look/cinema.js): bloom on lamps and windows, light camera motion blur, depth of field on low
//             camera shots, soft sun shafts, a filmic grade, brighter street-light pools and a stronger Coit
//             Tower flood. Off on every other level, so normal play and ?quality=high are unchanged.

export const LOOK_LEVELS = Object.freeze(['low', 'medium', 'high', 'ultra', 'cinema']);
export const DEFAULT_LOOK_LEVEL = 'high';

// Shared by all levels: the light balance of each weather. A street in shadow still sees the sky and the light
// off the opposite buildings. Keep the direct key and evening presets separate from that fill.
const WEATHER = {
  // (the clear day, Dec 24: pale sidewalks and white walls stood close to white, so the sun is a tenth lower)
  clear: { sun: 0.93, hemi: 0.92, env: 1, haze: 2.6, cast: 1, openSky: 1, veil: { density: 0.0003, height: 160, reach: 1800 }, bloom: { threshold: 0.97, knee: 0.03, intensity: 0.25 }, sunAir: { color: '#fff0d8', strength: 0.22, tight: 7 }, clouds: { strength: 0.8, drift: 9 }, gate: { amount: 0.2, top: 50, drift: 6, lit: '#f4f6f8', shade: '#a9b8c9' } },
  morning: { sun: 1.06, hemi: 0.83, env: 0.81, haze: 1.8, cast: 1, openSky: 1, veil: { density: 0.0003, height: 130, reach: 1800 }, bloom: { threshold: 0.95, knee: 0.05, intensity: 0.4 }, sunAir: { color: '#ffe0b0', strength: 0.5, tight: 5 }, clouds: { strength: 0.6, drift: 7 }, gate: { amount: 1, top: 76, drift: 5, lit: '#ffeedd', shade: '#a3b1c6' } },
  golden: { sun: 1.05, hemi: 0.95, env: 0.85, haze: 1.8, cast: 1, openSky: 1, veil: { density: 0.0005, height: 140, reach: 1800 }, bloom: { threshold: 0.94, knee: 0.06, intensity: 0.45 }, sunAir: { color: '#ffc27a', strength: 0.46, tight: 5 }, clouds: { strength: 0.5, drift: 7 }, gate: { amount: 0.45, top: 62, drift: 5, lit: '#ffeedd', shade: '#a3b1c6' } },
  dusk: { sun: 1.05, hemi: 0.95, env: 0.8, haze: 1.6, cast: 1, openSky: 0.9, veil: { density: 0.0005, height: 130, reach: 2500 }, bloom: { threshold: 0.92, knee: 0.08, intensity: 0.5 }, street: { gain: 1.3, gap: [0.96, 0.97, 1], warm: 0.8, shine: 0.45, sky: [0.62, 0.34, 0.33] }, sunAir: { color: '#ffae72', strength: 0.42, tight: 5 }, gate: { amount: 1, top: 76, drift: 5, lit: '#ffc49a', shade: '#7f7391' } },
  'blue-hour': { sun: 1.0, hemi: 0.9, env: 0.9, haze: 1.4, bloom: { threshold: 0.8, knee: 0.18, intensity: 1.3 }, street: { gain: 1.8, gap: [0.8, 0.88, 1.0], warm: 0.9, shine: 0.75, sky: [0.07, 0.1, 0.2] } },
  night: { sun: 1.0, hemi: 0.95, env: 1, haze: 1.2, shadowReach: 0.5, bloom: { threshold: 0.86, knee: 0.12, intensity: 1.05 }, street: { gain: 2.4, gap: [0.66, 0.76, 0.95], warm: 1 } },
  fog: { sun: 1.0, hemi: 0.95, env: 1, haze: 1.0, bloom: { threshold: 0.86, knee: 0.12, intensity: 1 }, street: { gain: 1.2, gap: [0.9, 0.93, 0.98], warm: 0.8 }, mist: { amount: 0.02, height: 26, drift: 1.6 } },
};

// The clear afternoon: a late-spring sun low in the west (16:30 PDT, compass 265, 44 degrees up), so
// the air views that look north or east see each block's cast shade on the side, not hidden behind it.
// Water and air from the Commons aerials: a deep blue-green bay, clear air to 4 km, the East Bay and
// Marin shores hazy but readable at 10 to 20 km.
const DAY = {
  clear: {
    time: '16:30', day: 150,
    sunWarm: '#ffd6a6',            // the sun's colour 8 degrees up; the preset colour from 40 degrees
    water: { deep: '#113a40', haze: 36000 },
    land: { visibility: 90000, hazeHeight: 110, lowBoost: 0.3, fogScale: 0.2 },
  },
};

const AIR = {
  clear: { fresnelFar: 0.32, body: 1.0, town: 1, lowHaze: 0.3 },
  morning: { fresnelFar: 0.55, body: 1.0, town: 1, lowHaze: 0.7 },
  golden: { fresnelFar: 0.7, body: 1, town: 0.9, lowHaze: 0.8 },
  dusk: { fresnelFar: 1, body: 1, town: 0.6 },
  'blue-hour': { fresnelFar: 1, body: 1, town: 0.5 },
  night: { fresnelFar: 1, body: 1, town: 0 },
  fog: { fresnelFar: 1, body: 1, town: 0 },
};

// The trailer finish (look/cinema.js). Bloom works on the display picture, so its threshold is a display value;
// day and night ends blend by the shared night uniform. Shaft strengths are per weather.
const CINEMA_OFF = { on: false };
const CINEMA = {
  on: true,
  pixelRatio: 2,
  bloom: {
    levels: 6,
    day: { threshold: 0.9, knee: 0.08, intensity: 0.12 },
    night: { threshold: 0.72, knee: 0.25, intensity: 0.45 },
    fogBoost: 1.5,               // fog scatters lamp light: wider, stronger halos
  },
  shafts: { clear: 0.22, morning: 0.32, golden: 0.34, dusk: 0.3, 'blue-hour': 0.12, night: 0, fog: 0.55, samples: 40 },
  dof: { maxPx: 9, fNumber: 1.2, lowFrom: 2.5, lowTo: 9, minFocus: 3, taps: 32 },
  motion: { strength: 0.6, maxPx: 22, nearFrom: 7, nearTo: 14, samples: 10 },
  film: { vignette: 0.22, grain: 0.022, split: 0.6, lift: 0.012, aberration: 0.8, saturation: 1.04 },
  lights: { pools: 1.9, heads: 1.6, floods: 1.0, coit: 1.2, coitCrown: 0.8 },
};

const TABLE = {
  low: {
    post: false, msaa: 0,
    ao: { on: false, scale: 0.5, samples: 0, radius: 0.6, radiusPerMetre: 0.012, maxRadius: 8, intensity: 0, power: 1, bias: 0.02, fade: 1600 },
    shadow: { on: false, mapSize: 1024, distance: 60, heightGain: 0, maxDistance: 60, radius: 1, edge: 0.05, intensity: 0.7 },
    anisotropy: 4, mipBias: 0,
    sharpen: 0,
    grade: { contrast: 1, saturation: 1 },
    cinema: CINEMA_OFF,
  },
  // (?quality=medium, the level a MacBook Air gets: air-perf 2026-12-01. High's light, shade and grade, with
  // fewer AO taps and 2x MSAA. 2026-12-03: the sun shadow is High's 3072 px again; at 1024 px the shade on
  // a car beside the camera was smeared bands, and Safari runs every Mac at this level)
  medium: {
    post: true, msaa: 2,
    ao: { on: true, scale: 0.5, samples: 8, radius: 0.9, radiusPerMetre: 0.022, maxRadius: 16, intensity: 2.6, power: 1.4, bias: 0.12, fade: 2200 },
    shadow: { on: true, mapSize: 3072, distance: 80, heightGain: 2.2, maxDistance: 450, radius: 2.5, edge: 0.06, intensity: 1 },
    anisotropy: 8, mipBias: -0.2,
    sharpen: 0.3,
    grade: { contrast: 1.12, saturation: 1.05 },
    cinema: CINEMA_OFF,
  },
  high: {
    post: true, msaa: 4,
    ao: { on: true, scale: 0.5, samples: 12, radius: 0.9, radiusPerMetre: 0.022, maxRadius: 16, intensity: 2.6, power: 1.4, bias: 0.12, fade: 2200 },
    shadow: { on: true, mapSize: 3072, distance: 80, heightGain: 2.2, maxDistance: 450, radius: 2.5, edge: 0.06, intensity: 1 },
    anisotropy: 16, mipBias: -0.2,
    sharpen: 0.3,
    grade: { contrast: 1.12, saturation: 1.05 },
    cinema: CINEMA_OFF,
  },
  ultra: {
    post: true, msaa: 4,
    ao: { on: true, scale: 1, samples: 16, radius: 0.9, radiusPerMetre: 0.022, maxRadius: 16, intensity: 2.6, power: 1.4, bias: 0.1, fade: 2600 },
    shadow: { on: true, mapSize: 4096, distance: 150, heightGain: 4, maxDistance: 1000, radius: 2.5, edge: 0.06, intensity: 1 },
    anisotropy: 16, mipBias: -0.3,
    sharpen: 0.35,
    grade: { contrast: 1.12, saturation: 1.05 },
    cinema: CINEMA_OFF,
  },
  // the trailer level: ultra's light and shade, a finer picture, and the cinema finish
  cinema: {
    post: true, msaa: 4,
    ao: { on: true, scale: 1, samples: 16, radius: 0.9, radiusPerMetre: 0.022, maxRadius: 16, intensity: 2.6, power: 1.4, bias: 0.1, fade: 2600 },
    shadow: { on: true, mapSize: 4096, distance: 150, heightGain: 4, maxDistance: 1000, radius: 2.5, edge: 0.06, intensity: 1 },
    // (mip bias +0.25 and a light sharpen: the trailer's frames are still pictures of fine window grids on
    // dark towers, which shimmer and look noisy close up at a negative bias; trailer review 2026-12-01)
    anisotropy: 16, mipBias: 0.25,
    sharpen: 0.1,
    grade: { contrast: 1.1, saturation: 1.04 },
    cinema: CINEMA,
  },
};

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
function merge(base, extra) {
  const out = structuredClone(base);
  if (!isObj(extra)) return out;
  for (const [k, v] of Object.entries(extra)) out[k] = isObj(v) && isObj(out[k]) ? merge(out[k], v) : v;
  return out;
}

/** The settings of a level (unknown levels give the default), with optional deep overrides. */
export function lookSettings(level = DEFAULT_LOOK_LEVEL, overrides = null) {
  const id = LOOK_LEVELS.includes(level) ? level : DEFAULT_LOOK_LEVEL;
  return merge({ level: id, ...TABLE[id], weather: WEATHER, day: DAY, air: AIR }, overrides);
}

/** Light multipliers of a weather id (clear when unknown). */
export function weatherLook(settings, id) {
  return settings.weather?.[id] ?? settings.weather?.clear ?? { sun: 1, hemi: 1, env: 1, haze: 1 };
}

/** Per-frame water and shore settings of a weather id (no change when unknown). */
export function airLook(settings, id) {
  return settings.air?.[id] ?? { fresnelFar: 1, body: 1, town: 0 };
}

/**
 * Scale the cost-bearing numbers of `settings` by k (0..1 cheaper, above 1 dearer): AO samples and
 * resolution, shadow map size and reach. A quality level can start from a table row and scale it.
 */
export function scaleLook(settings, k) {
  const s = structuredClone(settings);
  const f = Math.max(0.1, Number(k) || 1);
  s.ao.samples = Math.max(4, Math.round(s.ao.samples * f));
  s.ao.scale = Math.min(1, Math.max(0.25, s.ao.scale * Math.sqrt(f)));
  s.shadow.mapSize = 2 ** Math.round(Math.log2(Math.min(8192, Math.max(512, s.shadow.mapSize * f))));
  s.shadow.maxDistance = Math.max(s.shadow.distance, s.shadow.maxDistance * Math.sqrt(f));
  return s;
}

/** The level a page asks for: ?look=<level> first, then ?quality=low, medium or cinema, else the default. */
export function lookLevelFromParams(params) {
  const asked = params?.get?.('look');
  if (LOOK_LEVELS.includes(asked)) return asked;
  const quality = params?.get?.('quality');
  if (quality === 'low') return 'low';
  if (quality === 'medium') return 'medium';
  if (quality === 'cinema') return 'cinema';
  return DEFAULT_LOOK_LEVEL;
}
