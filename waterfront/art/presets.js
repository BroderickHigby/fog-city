// Weather presets for the waterfront atmosphere. Tuned for ACESFilmicToneMapping at exposure 1.0
// with SRGBColorSpace output (see waterfront/atmosphere.js).
//
// Units and colour conventions:
//   sky.*, clouds.*.lit/shade, bank.color, water.deep: display hex. Each is the colour that part
//     shows on screen by itself; tonemap.js inverts ACES to find its radiance. The sky has four
//     stops: horizon, haze (stops[0] degrees up), mid (stops[1]), zenith; the low two blend from
//     the side away from the sun (horizon, haze) to the side under it (horizonSun, hazeSun).
//   sun.color, hemi.*, glow tint, land albedo: ordinary sRGB hex, used as linear colours.
//   glow.*, sun.disc: scene radiance added on top of the sky (linear, before tone mapping).
//   band: elevation in degrees over which the sky blends into the scene fog colour.
//   clouds.strip: share of the low clouds drawn as heaped cumulus (cloud-strip/); 1 when left out.
//   clouds.near: how much of the bank of big heaped clouds shows; 1 when left out, 0 leaves the small ones low down.
//   wind: metres per second, +x east, +z south (west wind = [+v, 0]).
//   fog.density: THREE.FogExp2 density for the whole scene.
//   land.visibility: metres of clear air for the distant hills; land.fogScale: share of the scene
//     fog density they also get (the hills stand far beyond what the city fog would allow).

export const PRESETS = {
  // A damp late-spring dusk: the sun is 2.4 degrees up in the west-northwest, setting behind the
  // Marin Headlands just right of the Golden Gate. Peach low sky in the NW, rich blue overhead, a
  // marine layer waits on the horizon outside the Gate, the East Bay hills catch the last light.
  dusk: {
    sun: { azimuth: 296, elevation: 2.4, color: '#ffae74', intensity: 3.0, disc: 22, radius: 0.42 },
    hemi: { sky: '#7d93c8', ground: '#3d3330', intensity: 1.45 },
    envIntensity: 0.55,
    sky: {
      zenith: '#162b62', mid: '#4b67a3', horizon: '#7b7f9d', horizonSun: '#f2a271',
      haze: '#ad97ae', hazeSun: '#f1c99f', warmPow: 2.6, stops: [4, 20],
      glow: { tint: '#ffb27a', wide: 0.55, mid: 0.9, tight: 4.5 },
      band: [0, 1.2], ground: '#20232c',
    },
    clouds: {
      low: { cover: 0.46, altitude: 1800, softness: 0.24, opacity: 0.94, lit: '#efa27b', shade: '#3c4163' },
      high: { cover: 0.42, altitude: 8200, softness: 0.3, opacity: 0.62, lit: '#ffc6a2', shade: '#76789f' },
      bank: { amount: 0.92, height: 2.1, azimuth: 278, width: 80, color: '#c2a7a3', rim: 1.0 },
      wind: { low: [5.5, -1.4], high: [9, 2.5], bank: 0.0009 },
    },
    fog: { density: 0.0002 },
    water: { deep: '#122a34', waves: 0.8, roughNear: 0.075, roughFar: 0.24, spec: 1.35, haze: 8500 },
    land: { visibility: 30000, hazeHeight: 120, lowBoost: 0.7, fogScale: 0.12 },
  },

  // A thick marine layer at early evening: the sun is a pale disc, the road reads at 100 m and
  // buildings dissolve by about 250 m. The sky is the fog itself, a touch brighter overhead.
  fog: {
    sun: { azimuth: 284, elevation: 9, color: '#f4ece2', intensity: 0.55, disc: 1.4, radius: 0.55 },
    hemi: { sky: '#b0bac5', ground: '#585a59', intensity: 1.75 },
    envIntensity: 0.7,
    sky: {
      zenith: '#9ba4af', mid: '#939ca6', horizon: '#7b848d', horizonSun: '#a19f9a',
      haze: '#858d96', hazeSun: '#9e9d99', warmPow: 2.0, stops: [6, 30],
      glow: { tint: '#fff2de', wide: 0.12, mid: 0.28, tight: 0.7 },
      band: [0, 26], ground: '#4d5357',
    },
    clouds: {
      strip: 0,   // no heaped clouds inside the fog
      low: { cover: 0.88, altitude: 260, softness: 0.55, opacity: 0.38, lit: '#adb2b8', shade: '#7a8189' },
      high: { cover: 0, altitude: 8000, softness: 0.3, opacity: 0, lit: '#ffffff', shade: '#ffffff' },
      bank: { amount: 0, height: 1, azimuth: 280, width: 60, color: '#8a9096', rim: 0 },
      wind: { low: [3.2, -0.4], high: [0, 0], bank: 0 },
    },
    fog: { density: 0.0072 },
    water: { deep: '#2b3539', waves: 0.38, roughNear: 0.13, roughFar: 0.32, spec: 0.18, haze: 600 },
    land: { visibility: 300, hazeHeight: 200, lowBoost: 1, fogScale: 1 },
  },

  // A clear, breezy afternoon: high sun in the south-southwest, deep blue sky, scattered fair
  // weather cumulus, thin cirrus, and the white marine layer still sitting offshore.
  clear: {
    sun: { azimuth: 232, elevation: 36, color: '#fff1df', intensity: 3.4, disc: 60, radius: 0.32 },
    // shade on the ground is lit by the blue sky (photos: 81 100 141 on asphalt), walls get warm bounce from below
    hemi: { sky: '#90bff8', ground: '#8c7b66', intensity: 1.75 },
    envIntensity: 0.5,
    sky: {
      zenith: '#285aad', mid: '#5b8ccc', horizon: '#b6cadc', horizonSun: '#d5dde0',
      haze: '#9dbce0', hazeSun: '#bcd0e0', warmPow: 2.0, stops: [5, 24],
      glow: { tint: '#fff4e2', wide: 0.18, mid: 0.45, tight: 2.6 },
      band: [0, 0.8], ground: '#5d5852',
    },
    clouds: {
      near: 0,    // photos of the piers: a calm deep blue, a few soft clouds low down, thin high cloud
      low: { cover: 0.12, altitude: 1400, softness: 0.2, opacity: 0.82, lit: '#eef0f0', shade: '#a9b7cb' },
      high: { cover: 0.38, altitude: 8500, softness: 0.8, opacity: 0.27, lit: '#ffffff', shade: '#d3deec' },
      bank: { amount: 0.85, height: 1.2, azimuth: 268, width: 62, color: '#dfe4e8', rim: 0.25 },
      wind: { low: [7, -1], high: [12, 3], bank: 0.0006 },
    },
    fog: { density: 0.00006 },
    water: { deep: '#1d4250', waves: 1.15, roughNear: 0.06, roughFar: 0.17, spec: 1.6, haze: 15000 },
    land: { visibility: 42000, hazeHeight: 160, lowBoost: 0.8, fogScale: 0.5 },
  },
};

// Morning sunlight approaches Marina Boulevard from the Bay. Reverse the afternoon
// shadow direction and keep enough cool skylight to show north-facing stucco colours.
PRESETS.morning = {
  ...PRESETS.clear,
  sun: { azimuth: 82, elevation: 17, color: '#ffe1b0', intensity: 2.75, disc: 32, radius: .36 },
  hemi: { sky: '#b6cce1', ground: '#948368', intensity: 1.55 },
  envIntensity: .49,
  sky: {
    zenith: '#4d78ac', mid: '#81a8cc', horizon: '#b4c2c6', horizonSun: '#edd4ad',
    haze: '#aec7d5', hazeSun: '#f6dfb9', warmPow: 2.8, stops: [5, 24],
    glow: { tint: '#ffe2ad', wide: .19, mid: .48, tight: 2.4 }, band: [0, 1.4], ground: '#4e514e',
  },
  clouds: {
    ...PRESETS.clear.clouds, near: 1,
    low: {cover:.22,altitude:1550,softness:.25,opacity:.80,lit:'#fff0d7',shade:'#9aa8bb'},
    high: {cover:.26,altitude:8200,softness:.28,opacity:.43,lit:'#fff3df',shade:'#afbcd1'},
  },
  fog: { density: .00013 },
};

// Golden hour: the sun nine degrees up in the west, about an hour before it sets. It comes down the east-west
// streets and along the waterfront, warms every wall that faces it and throws shadows a block long; the sky
// overhead is still blue. Dry roads and dark lamps, unlike the wet dusk after it.
PRESETS.golden = {
  ...PRESETS.clear,
  sun: { azimuth: 281, elevation: 9, color: '#ffc27c', intensity: 3.5, disc: 40, radius: .38 },
  hemi: { sky: '#9db4d8', ground: '#8f7152', intensity: 1.42 },
  envIntensity: .48,
  sky: {
    zenith: '#2f5597', mid: '#6d93c0', horizon: '#aeb6c0', horizonSun: '#f3cd92',
    haze: '#a3b6ca', hazeSun: '#f5d9a8', warmPow: 2.4, stops: [5, 24],
    glow: { tint: '#ffcf8c', wide: .36, mid: .7, tight: 3.2 }, band: [0, 1.4], ground: '#4b4640',
  },
  clouds: {
    ...PRESETS.clear.clouds, near: 1,
    low: { cover: .24, altitude: 1500, softness: .2, opacity: .92, lit: '#ffe0b0', shade: '#7f86a3' },
    high: { cover: .3, altitude: 8300, softness: .3, opacity: .5, lit: '#ffe2ba', shade: '#a9afc6' },
    bank: { ...PRESETS.clear.clouds.bank, color: '#e6cfae', rim: .6 },
  },
  fog: { density: .00015 },
  water: { ...PRESETS.clear.water, deep: '#1a3f4c', spec: 1.5, haze: 11000 },
  land: { visibility: 34000, hazeHeight: 150, lowBoost: .75, fogScale: .3 },
};

// Cool diffuse skylight after sunset. Warm windows and streetlights carry the street
// scene while a narrow pink band still marks the western horizon.
PRESETS['blue-hour'] = {
  ...PRESETS.dusk,
  sun: { azimuth: 296, elevation: -4.2, color: '#dd9fa0', intensity: 0, disc: 0, radius: .32 },
  hemi: { sky: '#a2b4df', ground: '#706a79', intensity: 1.05 },
  envIntensity: .32,
  sky: {
    zenith: '#1b2b59', mid: '#45568b', horizon: '#79839c', horizonSun: '#b68b99',
    haze: '#777fa5', hazeSun: '#c4a0ad', warmPow: 2.6, stops: [3, 18],
    glow: { tint: '#e9a8aa', wide: .025, mid: .032, tight: 0 }, band: [0, 1.6], ground: '#232637',
  },
  clouds: {
    ...PRESETS.dusk.clouds,
    low: {cover:.30,altitude:1800,softness:.24,opacity:.86,lit:'#9a87a4',shade:'#414966'},
    high: {cover:.26,altitude:8400,softness:.30,opacity:.48,lit:'#b395aa',shade:'#596186'},
    bank: {...PRESETS.dusk.clouds.bank,amount:.65,color:'#8d8da6',rim:.06},
  },
  fog: { density: .00016 },
  water: {...PRESETS.dusk.water,deep:'#17253c',spec:.22},
};

// After dark the moon supplies the directional light and its reflection on the Bay.
// A low veil of city light picks out the horizon while the sky above it stays dark.
PRESETS.night = {
  // (owner, 2026-12-04: "at nighttime you can't even see anything ... bright enough that there aren't any black
  // spots". The moon and the sky fill are up by about a half, and the fill from below is the warm light a lit street
  // throws back onto walls and the undersides of things, so facades read as buildings instead of black cut-outs.)
  sun: { azimuth: 302, elevation: 15, color: '#bbd1ff', intensity: .62, disc: 2.6, radius: .29 },
  hemi: { sky: '#7f95c0', ground: '#86705a', intensity: 1.02 },
  envIntensity: .16,
  sky: {
    zenith: '#081125', mid: '#13223b', horizon: '#35445a', horizonSun: '#35485f',
    haze: '#26344c', hazeSun: '#2c4058', warmPow: 2, stops: [4, 21],
    glow: { tint: '#c2d6ff', wide: .001, mid: .008, tight: .044 },
    band: [0, 1.3], ground: '#101622', stars: .54,
  },
  clouds: {
    low: { cover: .23, altitude: 1600, softness: .26, opacity: .52, lit: '#485772', shade: '#142136' },
    high: { cover: .16, altitude: 8000, softness: .31, opacity: .42, lit: '#53627d', shade: '#232d42' },
    bank: { amount: .42, height: 1.3, azimuth: 276, width: 64, color: '#344456', rim: .03 },
    wind: { low: [3.5, -.7], high: [7.2, 1.4], bank: .0004 },
  },
  fog: { density: .00022 },
  water: { deep: '#172a39', waves: .78, roughNear: .09, roughFar: .20, spec: .26, haze: 9000 },
  land: { visibility: 17000, hazeHeight: 110, lowBoost: .65, fogScale: .27 },
};

// Lighting, pavement and ambient audio have different owners. The existing lamp and
// pavement states can be reused independently (blue hour has dry roads and lit lamps).
export const WEATHER_CHOICES = Object.freeze({
  morning: {label:'Early morning', lamps:'clear', pavement:'clear', roadFilm:0},
  clear: {label:'Clear afternoon', lamps:'clear', pavement:'clear', roadFilm:0},
  golden: {label:'Golden hour', lamps:'clear', pavement:'clear', roadFilm:0},
  dusk: {label:'Wet dusk', lamps:'dusk', pavement:'dusk', roadFilm:1},
  'blue-hour': {label:'Blue hour', lamps:'dusk', pavement:'clear', roadFilm:0},
  night: {label:'Night', lamps:'dusk', pavement:'clear', roadFilm:0},
  fog: {label:'Marine fog', lamps:'fog', pavement:'fog', roadFilm:.5},
});
export const WEATHER_IDS = Object.freeze(Object.keys(PRESETS));
export const DEFAULT_WEATHER = 'dusk';

// Local clock at the waterfront, including Pacific daylight saving time. A shared
// weather link always takes precedence, so postcard cameras remain reproducible.
export function sanFranciscoTimePreset(date = new Date()) {
  const hour = Number(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23',
  }).format(date));
  if (hour < 6 || hour >= 20) return 'night';
  if (hour < 10) return 'morning';
  if (hour < 18) return 'clear';
  return 'blue-hour';
}

/**
 * The weather a page opens in (first-race polish 2026-12-03, owner: "make the race start in the daytime"): the one
 * its link names (`?weather=<id>`), the city's own clock for `?weather=auto`, and golden hour for anything else (the
 * ten-minute loop's light, 2026-12-24: a low sun, street lamps off), so a first visit at night still meets the game,
 * and its first race, in sunlight.
 */
export const OPENING_WEATHER = 'golden';
export function startingWeatherFor(params, date = new Date()) {
  const asked = params?.get?.('weather') ?? null;
  if (asked !== null && Object.hasOwn(WEATHER_CHOICES, asked)) return asked;
  return asked === 'auto' ? sanFranciscoTimePreset(date) : OPENING_WEATHER;
}
