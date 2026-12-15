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
//             `intensity` and `power` its strength, `fade` the distance (m) where it has gone. It is sky
//             occlusion (look/post.js): `direct` is the share of it still applied to direct sunlight (0: the
//             sun's share of a sunlit face is left alone, as in a modern engine; 1: every light dimmed alike),
//             `bounce` 1 lets a crevice pass its own colour on (bright surfaces less black), 0 grey.
//   shadow    the sun's one shadow map, fitted to what the camera sees: `distance` metres ahead at street
//             level, plus `heightGain` metres for each metre the camera is above the ground, at most
//             `maxDistance`; `mapSize` texels, `filter` 'tent' (a smooth tent 2 texels each way from 4 taps, no
//             per-pixel noise: look/shadow-fit.js) or 'vogel' (three's 5 taps turned per pixel), `radius` the
//             filter's reach in texels (the tent's is 2; the normal bias follows it), `edge` share of the map over
//             which the shadow fades out at its border.
//   anisotropy  texture filtering at grazing angles (the renderer's maximum caps it); mipBias < 0 is sharper.
//   sharpen   contrast-adaptive sharpening of the finished picture, 0 (off) to 1; an edge never grows a
//             rim brighter or darker than its neighbours (look/grade.mjs).
//   grade     display finish (look/grade.mjs), on the picture three tone mapped once (ACES, exposure 1.0):
//             `contrast` on the brightness only, around the 18 % grey card (which stays at display 0.5),
//             through the film curve's own shoulder, so hues stay as rendered; `saturation` (1 as
//             rendered); `rolloff` the tint a highlight whose every channel is bright loses toward white
//             (0 none); `dither` codes of fixed noise before the 8-bit screen (0 off).
//   weather   per weather id: sun, sky-light (hemisphere) and reflection (scene.environmentIntensity)
//             multipliers, the haze (scene fog density) multiplier, and optionally shadowReach (a
//             multiplier on the shadow's reach: moonlight shadows need not reach far). These change the light itself, so they apply on every level that has a sun.
//             Low (the street HDR) keeps the table the presets were tuned with; Medium and up (the sky light) count
//             the sky once (SKY_WEATHER below) and add `skyCut`, the share of the hemisphere's sky taken out of the
//             materials whose environment map already holds that sky (look/sky-fill.js).
//   day       per weather id, set once before the atmosphere is made (look/day.js): `time` the clock
//             time of the sun (Pacific daylight time on day `day` of the year; a page may ask for
//             another with ?time=HH:MM), the bay's body colour and air, and the far land's air.
//   air       per weather id, read every frame (look/air.js): `fresnelFar` caps the water's mirror share
//             far out (a wind-roughened bay shows its own colour, not a white horizon), `body` scales
//             the water's own colour, `town` draws streets, roofs and trees on the far shores (0 off),
//             `lowHaze` scales the white sea haze that sits on the far low shores (1 as the atmosphere has it).

//   cinema    the trailer finish, on only at the `cinema` level (?quality=cinema or Quality: Cinematic in the menus;
//             look/cinema.js): bloom on lamps and windows, light camera motion blur, depth of field on low
//             camera shots, soft sun shafts, a filmic grade, brighter street-light pools and a stronger Coit
//             Tower flood. Off on every other level, so normal play and ?quality=high are unchanged.

export const LOOK_LEVELS = Object.freeze(['low', 'medium', 'high', 'ultra', 'cinema']);
export const DEFAULT_LOOK_LEVEL = 'high';

// Shared by all levels: the light balance of each weather. A street in shadow still sees the sky and the light
// off the opposite buildings. Keep the direct key and evening presets separate from that fill.
const WEATHER = {
  clear: { sun: 1.03, hemi: 0.93, env: 0.94, haze: 1.2 },
  morning: { sun: 1.06, hemi: 0.83, env: 0.81, haze: 1.8 },
  dusk: { sun: 1.05, hemi: 0.8, env: 0.8, haze: 1.6 },
  'blue-hour': { sun: 1.0, hemi: 0.9, env: 0.9, haze: 1.4 },
  night: { sun: 1.0, hemi: 0.95, env: 1, haze: 1.2, shadowReach: 0.5 },
  fog: { sun: 1.0, hemi: 0.95, env: 1, haze: 1.0 },
};

// Medium and up (env-balance 2026-12-15; look/sky-fill.spec-node.mjs). There the environment map is the sky light
// painted from this sky (look/sky-light.js), scaled to the street HDR's diffuse light, and the hemisphere is a second
// sky on top: a shaded street on the clear afternoon took 2.6 times the light of the visible sky, at dusk 3.2 times,
// so sunlit and shaded faces differed by only 2:1. Here the sky is counted once: `env` brings the map to the sky's
// own brightness (a mirror shows the sky as bright as the dome), `skyCut` takes the hemisphere's sky out of the
// materials that have the map, down to half a sky (the light the sunlit city sends back, which the map's thin skyline
// lacks), and `sun` keeps the sunlit faces about as bright as before (clear: the street; dusk: a front facing the sun,
// but the dusk sun stays dimmer than the morning's, as golden light has it, so that front loses a fifth of a stop).
// Clear: sunlit to shaded street 2.1:1 -> 3.6:1, a wall facing the sun 2.2:1 -> 3.7:1. Dusk: a front facing the sun
// 2.9:1 -> 5.3:1 (golden light's 4:1 of sun over fill; dusk-exposure later set 2.8:1, below). The morning already
// counts its sky about once and a half (a weak hemisphere, a map at the sky's own level): unchanged. Blue hour, night
// and fog: unchanged.
const SKY_WEATHER = {
  ...WEATHER,
  clear: { sun: 1.44, hemi: 0.93, env: 0.62, haze: 1.2, skyCut: 0.55 },
  // (dusk-exposure 2026-12-15; look/sky-fill.spec-node.mjs) Dusk's dome is the art's deep blue, so the map, held to
  // it, gave open ground in shade a quarter of the sun's light (4.2:1, a magenta 8800 K): lawns, roads and cars went
  // near black. With the sun 2.4 degrees up a clear sky gives the ground about half the sun's light (about 2:1 in the
  // light the eye sees: the beam has 4.4 times the sky's power, but reddened to about 55 lm/W against the sky's 130).
  // So the hemisphere carries the rest of the twilight sky's light: twice Low's, blue-violet on open ground (13400 K),
  // the city's colour on walls (a small cut keeps that, and gives materials without the map about the same sky); the
  // map and its mirrors are unchanged. Open ground in shade gains 0.8 of a stop (sun to it 2.25:1); a front facing the
  // sun keeps its light (the sun gives back what the fill adds; sun to fill 2.8:1 there). The dome, clouds and water
  // do not read these multipliers.
  dusk: { sun: 1.04, hemi: 1.6, env: 0.35, haze: 1.6, skyCut: 0.1 },
};

/** The weather table of a level: Low the tuned one (street HDR), every other level the sky light's. */
export function weatherTable(level) {
  return level === 'low' ? WEATHER : SKY_WEATHER;
}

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
  dusk: { fresnelFar: 1, body: 1, town: 0.6 },
  'blue-hour': { fresnelFar: 1, body: 1, town: 0.5 },
  night: { fresnelFar: 1, body: 1, town: 0 },
  fog: { fresnelFar: 1, body: 1, town: 0 },
};

// The haze of Medium and up (look/haze.js; Low keeps three's fog): `share` of the haze layer (0: the plain fog),
// its `floor` (m: below it the air has the fog's own density, so street views keep their haze) and its scale
// `height` above (m: the air thins by e every `height` metres), and `follow`, the share of the horizon's own colour
// change across the view (warm toward the sun, cool away; 0: one colour). The marine fog keeps its tuned wall.
const HAZE = {
  clear: { share: 0.6, height: 500, floor: 25, follow: 1 },
  morning: { share: 0.7, height: 260, floor: 25, follow: 1 },
  dusk: { share: 0.6, height: 320, floor: 25, follow: 1 },
  'blue-hour': { share: 0.5, height: 400, floor: 25, follow: 1 },
  night: { share: 0.5, height: 400, floor: 25, follow: 1 },
  fog: { share: 0, height: 400, floor: 25, follow: 0.5 },
};
const HAZE_NONE = Object.freeze({ share: 0, height: 400, floor: 25, follow: 0 });

/** The haze layer and colour of a weather id (an unknown id: the plain fog). A copy. */
export function hazeLook(id) {
  return { ...(Object.hasOwn(HAZE, id) ? HAZE[id] : HAZE_NONE) };
}

// The trailer finish (look/cinema.js). Bloom works on the display picture, so its threshold is a display value;
// day and night ends blend by the shared night uniform. Shaft strengths are per weather.
const CINEMA_OFF = { on: false };
const CINEMA = {
  on: true,
  pixelRatio: 2,
  // (bloom-hdr, 2026-12-15: threshold, knee and cap are scene light, the picture taken back through the ACES curve
  // (look/cinema-math.mjs): display white is 25.7, display 0.93 is 2.5. A lamp head or clock face keeps the halo it had
  // with the old display-scale numbers; a lit stone front or pale smoke keeps a fifth of it or less)
  bloom: {
    levels: 6,
    day: { threshold: 4, knee: 2, intensity: 0.0017 },
    night: { threshold: 1, knee: 0.8, intensity: 0.0142 },
    fogBoost: 1.5,               // fog scatters lamp light: wider, stronger halos
    cap: 12,                     // a clipped area gives no more light than a lamp head (display 0.99)
    karis: 1,                    // the first downsample weighs each box by 1 / (1 + karis x its light): no flashing glints
  },
  shafts: { clear: 0.22, morning: 0.32, dusk: 0.3, 'blue-hour': 0.12, night: 0, fog: 0.55, samples: 40 },
  dof: { maxPx: 9, fNumber: 1.2, lowFrom: 2.5, lowTo: 9, minFocus: 3, taps: 32 },
  motion: { strength: 0.6, maxPx: 22, nearFrom: 7, nearTo: 14, samples: 10 },
  film: { vignette: 0.22, grain: 0.022, split: 0.6, lift: 0.012, aberration: 0.8, saturation: 1.04 },
  lights: { pools: 1.9, heads: 1.6, floods: 1.0, coit: 1.2, coitCrown: 0.8 },
};

// The display finish of Medium, High and Ultra (grade-tonemap 2026-12-15). Before: contrast 1.12 on each channel
// and saturation 1.05, which also pushed the mid-tone blues and greens (sky, bay, lawns) away from grey,
// past the colours the sky presets ask for. Now the contrast acts on brightness alone, stronger above mid grey
// (sunlit surfaces gain range up the film shoulder; shade about as deep as before), the colours stay as
// rendered, pale highlights go toward white, and the 8-bit screen gets a code of dither.
const GRADE = Object.freeze({ contrast: 1.2, saturation: 1, rolloff: 0.35, dither: 1 });

const TABLE = {
  low: {
    post: false, msaa: 0,
    ao: { on: false, scale: 0.5, samples: 0, radius: 0.6, radiusPerMetre: 0.012, maxRadius: 8, intensity: 0, power: 1, bias: 0.02, fade: 1600, direct: 0.25, bounce: 1 },
    shadow: { on: false, mapSize: 1024, distance: 60, heightGain: 0, maxDistance: 60, filter: 'tent', radius: 1, edge: 0.05, intensity: 0.7 },
    anisotropy: 4, mipBias: 0,
    sharpen: 0,
    grade: { contrast: 1, saturation: 1, rolloff: 0, dither: 0 },
    cinema: CINEMA_OFF,
  },
  // (?quality=medium, the level a MacBook Air gets: air-perf 2026-12-01. High's light, shade and grade, with
  // fewer AO taps and 2x MSAA. 2026-12-03: the sun shadow is High's 3072 px again; at 1024 px the shade on
  // a car beside the camera was smeared bands, and Safari runs every Mac at this level)
  medium: {
    post: true, msaa: 2,
    ao: { on: true, scale: 0.5, samples: 8, radius: 0.9, radiusPerMetre: 0.022, maxRadius: 16, intensity: 2.6, power: 1.4, bias: 0.12, fade: 2200, direct: 0.25, bounce: 1 },
    shadow: { on: true, mapSize: 3072, distance: 80, heightGain: 2.2, maxDistance: 450, filter: 'tent', radius: 2, edge: 0.06, intensity: 1 },
    anisotropy: 8, mipBias: -0.2,
    sharpen: 0.3,
    grade: GRADE,
    cinema: CINEMA_OFF,
  },
  high: {
    post: true, msaa: 4,
    ao: { on: true, scale: 0.5, samples: 12, radius: 0.9, radiusPerMetre: 0.022, maxRadius: 16, intensity: 2.6, power: 1.4, bias: 0.12, fade: 2200, direct: 0.25, bounce: 1 },
    shadow: { on: true, mapSize: 3072, distance: 80, heightGain: 2.2, maxDistance: 450, filter: 'tent', radius: 2, edge: 0.06, intensity: 1 },
    anisotropy: 16, mipBias: -0.2,
    sharpen: 0.3,
    grade: GRADE,
    cinema: CINEMA_OFF,
  },
  ultra: {
    post: true, msaa: 4,
    ao: { on: true, scale: 1, samples: 16, radius: 0.9, radiusPerMetre: 0.022, maxRadius: 16, intensity: 2.6, power: 1.4, bias: 0.1, fade: 2600, direct: 0.25, bounce: 1 },
    shadow: { on: true, mapSize: 4096, distance: 150, heightGain: 4, maxDistance: 1000, filter: 'vogel', radius: 2.5, edge: 0.06, intensity: 1 },
    anisotropy: 16, mipBias: -0.3,
    sharpen: 0.35,
    grade: GRADE,
    cinema: CINEMA_OFF,
  },
  // the trailer level: ultra's light and shade, a finer picture, and the cinema finish
  cinema: {
    post: true, msaa: 4,
    ao: { on: true, scale: 1, samples: 16, radius: 0.9, radiusPerMetre: 0.022, maxRadius: 16, intensity: 2.6, power: 1.4, bias: 0.1, fade: 2600, direct: 0.25, bounce: 1 },
    shadow: { on: true, mapSize: 4096, distance: 150, heightGain: 4, maxDistance: 1000, filter: 'vogel', radius: 2.5, edge: 0.06, intensity: 1 },
    // (mip bias +0.25 and a light sharpen: the trailer's frames are still pictures of fine window grids on
    // dark towers, which shimmer and look noisy close up at a negative bias; trailer review 2026-12-01)
    anisotropy: 16, mipBias: 0.25,
    sharpen: 0.1,
    grade: { contrast: 1.1, saturation: 1.04, rolloff: 0, dither: 0 },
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
  return merge({ level: id, ...TABLE[id], weather: weatherTable(id), day: DAY, air: AIR }, overrides);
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
