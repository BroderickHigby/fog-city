// The bay's water as the app draws it, from the web game's own water: waterfront/art/water.js with
// the bay's detail (waterfront/bay-water/shader.js) and the look's far water (look/air.js).
//
// The game draws the bay with one shader over a disc round the eye. Its colour is the water's own
// body, which no light falls on (the preset's deep colour, green-grey within a few hundred metres of
// the shore and blue-grey offshore by its baked distance from the shore, shore-distance.png, lighter
// on the wave faces turned to the wind), mixed with the sky it reflects by the water's Fresnel term;
// its waves are three scrolling tiles of one slope picture (63, 17 and 4.6 m) and a long swell, made
// on the CPU at start (art/noise.js waterSlopeTexture). Past 250 m the clear look caps the mirror's
// share, down to a third at 4.5 km (air.js `fresnelFar`), so the far bay keeps its own blue-green
// and never turns white toward the horizon.
//
// RealityKit runs no shader of the game's: a lit material takes a colour, a glow, a normal picture
// and the light it reflects. So this bakes what the game's shader works out from the place alone:
//   - the waves: the game's own slope picture, its layers at the tile's own whole fractions of
//     their sizes (63 m, 84 m for its second swell, 15.75 m and 4.5 m, a 252 m swell, and its
//     calm and rough patches within the tile), in one normal picture that repeats every 252 m
//     (VisionWaves.png), and the wave faces' light (`diffuseWave`, the body's share by the wind)
//     as a grey picture the glow is multiplied by (VisionWaveLight.png);
//   - the water's own colour: the body as BAY_BODY makes it, at each 20 m square of the field
//     round the course, gathered into BODY_LEVELS colours the export lays as squares of the bay
//     (the app's materials have no vertex colours), drawn as the material's glow;
//   - the far mirror: the sky the bay reflects (the sky picture), lowered where the game caps the
//     mirror, by the distance at which the water reflects each height of the sky from an eye
//     BAY_EYE_M over it, and less the body the glow already draws (the app adds the body where the
//     game mixes it), so the app's body plus its reflection is the game's mix (VisionBaySky.jpg).
// The waves drift as the game's swell does, with the look's low wind (atmosphere.js `phase.w1`).
//
// The surf along the shore and the boats' wakes are baked too (SURF, WAKES below).
//
// Not carried: the whitecaps (in the Golden Gate's tide rip, off the course), the wakes' own
// slope (the Kelvin arms' ridges and the waves inside them), the drift of the patches over kilometres, the view's own cooling of the body at a
// low angle (taken at BODY_NDV), the sun's streak growing rougher far off (RealityKit's sun on a
// roughness of `roughNear`).
//
// The export lays the body's squares and wears them in bay.fcm (bayPack): each level a material that
// is black, glows with its body times the wave light, reflects with the game's F0 and roughness, and
// takes the waves' normal picture at uv (x, -z) / tileM; the app draws a disc in the far body past
// the squares, and drifts every one of the bay's pictures with the wind.
//
//   node visionos/tools/bay-water.mjs           make and write the pictures and the record (about 10 s)
//   node visionos/tools/bay-water.mjs --check   exit 1 if the game's water, the sky or this tool changed since
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DRIVE_WEATHER } from '../core/drive-core.mjs';
import { readPNG } from './road-air.mjs';
import { png } from './capture-ground-edits.mjs';
import { SKY_DIR, SKY_PICTURE, LOOK_LEVEL, readSky, skyDay } from './capture-sky.mjs';
import { writeFCMesh } from './fcmesh.mjs';
import { acesFilmicInverse } from '../../waterfront/art/tonemap.js';
import { LANES, SIZE, laneTrack, laneCycle, boatState } from '../../waterfront/bay-water/lanes.mjs';
import { BOAT_KINDS } from '../core/boats.mjs';

const root = new URL('../../', import.meta.url);
export const BAY_DIR = new URL('visionos/FogCityVision/Resources/Bay/', root);
export const BAY_FILE = new URL('bay.json', BAY_DIR);
export const BAY_FORMAT = 'fog-city-vision-bay-water';
export const BAY_FORMAT_VERSION = 1;
export const WAVES_PICTURE = 'VisionWaves.png';
export const WAVE_LIGHT_PICTURE = 'VisionWaveLight.png';
/** The bay's sky, next to the sky's own picture: the app carries it itself (project.yml lists it). */
export const BAY_SKY_PICTURE = 'VisionBaySky.jpg';
export const BAY_SKY_IMAGE = `visionos/FogCityVision/Resources/Sky/${BAY_SKY_PICTURE}`;
export const JPEG_QUALITY = 0.95;
const TOOL = 'visionos/tools/bay-water.mjs';

/** The wave picture: `tileM` metres a side, `px` texels (25 cm a texel), the game's layers at whole fractions of the tile. */
export const WAVES = Object.freeze({
  tileM: 252, px: 1024,
  // (the game's 63 m swell exactly; its second swell, 81 m on a rotated frame, at 84 m; its chop and
  // ripples, 17 m and 4.6 m on rotated frames, at 15.75 m and 4.5 m; its long swell, 190 m, at the
  // tile; its kilometre fields of calm and rough water at the tile and half of it; its wind streaks,
  // 1500 m along x and 170 m across, at the tile and half of it)
  swell: 63, swellB: 84, chop: 15.75, ripple: 4.5, long: 252, macroA: 252, macroB: 126, streak: [252, 126],
});
/** The glow's picture holds the wave faces' light over this (the game's 1.12 +- 0.26 over 1.12 is 0.77 to 1.23). */
export const WAVE_LIGHT_MAX = 1.25;
/** How many colours the water's body is drawn in, the squares they are laid in, and the view the body is taken at. */
export const BODY_LEVELS = 12;
export const BAY_CELL_M = 20;
export const BODY_NDV = 0.5;
/** The field round the course the body is laid over ([x0, z0, x1, z1], m): the city's tiles and 2 km round, within the game's shore field. */
export const BAY_REGION = Object.freeze([-11000, -4700, 3800, 6500]);
/** The eye's height over the water the far mirror is taken from (the Embarcadero's road 3 to 4 m up, the cab's eye 1.2 m over it). */
export const BAY_EYE_M = 5;
/** bay.fcm: the body's squares in their levels' materials, and the far body's material for the app's disc past them. */
export const BAY_PACK_FILE = 'bay.fcm';
/** The squares' height (the app's water plane, as its disc has stood since the first drive) and the disc's under them past the field. */
export const BAY_Y = -0.05;
export const BAY_FAR_Y = -0.3;
/**
 * The bay's specular level as RealityKit and the preview take it: RealityKit's `specular` (0.5 the
 * dielectric's usual F0 of 0.04, as Unreal's) at 0.25 is F0 0.02, the game's water (water.js
 * `0.02 + 0.98 * pow(1.0 - NdV, 5.0)`).
 */
export const BAY_SPECULAR = 0.25;
/** The bay's sky picture holds the scene's light times this (the clouds' scene light reaches past 1): the app lights from it this much higher. */
export const BAY_SKY_SCALE = 0.5;

/**
 * The surf line along the shore (BAY_FOAM), as the game draws it at its first frame: the 20 m squares
 * of the body's field within `reachM` of the game's shore and on its water side, within `nearM` of
 * the slice's tiles, each a cell of a grey picture of how much foam the game mixes in (`texelM` a
 * texel, `gutterPx` of the world round it so the filter never reads the next cell), with its own
 * `levels` of mips (each cell halving in step), laid `y` up as quads in a see-through glow.
 */
export const SURF = Object.freeze({ reachM: 18, texelM: 0.5, cellPx: 48, gutterPx: 4, levels: 5, nearM: 1000, y: -0.035 });
export const SURF_PICTURE = 'VisionSurf';

/**
 * The wakes the game's water draws behind each boat (BAY_WAVES: a boat's stern wash, its Kelvin arms
 * and its bow wave; BAY_FOAM: their foam, mixed in as the surf's). The shader reads each boat's
 * place, bow, length, speed, beam and strength (bay-water/index.js wakesFrom) and nothing else of the
 * world but the foam's noise, so a wake is a shape in its boat's own frame, carried with the boat:
 * one picture for each kind at each speed its lanes sail it (lanes.mjs boatState; a pingpong lane's
 * boat turns at its ends more slowly). A cell's texel (u, v) lies side = u times the wedge's half
 * width (the shader's own cut-off, back * 0.42 + beam * 1.5) off the track and back = (reach + 2) v^2
 * - 2 metres behind the bow (more texels near the boat, where the wake is fine), each the mean of
 * `supersample`^2 reads, with a `gutterPx` of the world round it and its own `levels` of mips; the
 * export lays `bands` rows of four quads over the wedge, `y` up. The foam's noise is read as from the
 * course, which no boat comes within 500 m of: through the noise picture's last mip, its mean.
 */
export const WAKES = Object.freeze({ cellW: 128, cellH: 256, gutterPx: 4, levels: 5, bands: 48, supersample: 4, y: -0.03 });
export const WAKE_PICTURE = 'VisionWakes';
/**
 * The wakes' sampler: the game works a wake out for each pixel, and from the course every wake lies
 * edge-on hundreds of metres off, where a picture read by the larger of a pixel's spans (as the worn
 * paint's levels are) averages a ferry's trail into the water round it. Read along the trail instead.
 */
export const WAKE_ANISOTROPY = 16;
const SLICE_FILE = 'visionos/FogCityVision/Resources/embarcadero.slice.json';

/** The game's lines this tool mirrors, exactly (the drift guard reads them too). */
export const GAME_LINES = Object.freeze({
  'waterfront/art/water.js': [
    'vec2 s1 = texture2D(tWater, p * (1.0 / 63.0) + uWaterOff.xy).rg * 2.0 - 1.0;',
    'vec2 slope = (s1 * 0.5 + s2 * 0.34 + s3 * 0.24 * (1.0 - far)) * (0.16 * uWater.x * bayRough) * (1.0 + 0.85 * gate) + bayWakeSlope;',
    'vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));',
    'float F = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);',
    'float diffuseWave = clamp(dot(slope, normalize(vec2(.71,-.42))) * 4.0,-.26,.26);',
    'vec3 body = uWaterDeep * (1.12 + diffuseWave * (1.0 - far)) * mix(vec3(1.0), vec3(0.74, 0.92, 1.0), gate);',
    'vec3 col = mix(body, refl, F * mix(1.0, 0.8, gate));',
    'float gate = 1.0 - smoothstep(1300.0, 3200.0, length((p - vec2(-7480.0, -2500.0)) * vec2(1.0, 0.7)));',
  ],
  'waterfront/bay-water/shader.js': [
    'return e > 0.996 ? 1e4 : e * e * uShoreField.w;',
    'float bayPatch = clamp(0.5 + 1.6 * (m1.x * 0.6 + m2.y * 0.4), 0.0, 1.0);',
    'float swap = smoothstep(-0.25, 0.25, m2.x + m1.y * 0.5);',
    's1 = mix(s1, mix(s1, s1b, swap) * (1.0 + 0.35 * abs(swap - 0.5)), uBayMix);',
    's1 += s0 * 0.55 * uBayMix;',
    'float bayRough = mix(1.0, mix(0.55, 1.4, bayPatch) * (1.0 + 0.32 * bayStreak), uBayMix);',
    'float shallow = 1.0 - smoothstep(0.0, 240.0, bayShore);',
    'float deepW = smoothstep(260.0, 900.0, bayShore);',
    'vec3 tint = mix(vec3(1.0), vec3(0.98, 1.12, 0.9) * 1.25, shallow);   // green-grey shallows',
    'tint = mix(tint, vec3(0.9, 0.96, 1.07) * 0.9, deepW);                  // blue-grey offshore',
    'tint *= mix(vec3(0.95, 0.98, 1.04), vec3(1.04, 1.03, 0.95), clamp(NdV * 1.6, 0.0, 1.0));',
    'tint *= mix(0.86, 1.12, bayPatch) * (1.0 + 0.07 * bayStreak * far);',
    'vec3 nearC = lum * vec3(0.84, 1.0, 0.86) * 1.08;',
    'vec3 farC = lum * vec3(0.80, 0.93, 1.02);',
    'body = mix(body, mix(nearC, farC, smoothstep(40.0, 700.0, bayShore)), 0.55 * uBayMix);',
    'body = mix(body, lum2 * vec3(0.66, 0.98, 1.0) * 0.84, 0.6 * gate * uBayMix);',
    'float silt = (1.0 - smoothstep(10.0, 150.0, bayShore)) * smoothstep(-2600.0, -5200.0, p.x);',
    'body = mix(body, lum2 * vec3(1.0, 1.04, 0.74) * 1.05, 0.45 * silt * uBayMix);',
  ],
  'waterfront/look/air.js': [
    'F = min(F, mix(1.0, uLookWater.x, smoothstep(250.0, 4500.0, dist)));',
    'body *= uLookWater.y;',
  ],
  'waterfront/bay-water/shader.js#foam': [
    'float expo = mix(0.3, 1.0, smoothstep(-2600.0, -6200.0, p.x));',
    'float fn = texture2D(tWater, p * (1.0 / 7.3) + uBayDrift.zw * 9.0).g;',
    'float fn2 = texture2D(tWater, ROT_C * p * (1.0 / 23.0) - uBayDrift.xy * 6.0).r;',
    'float broken = smoothstep(0.38, 0.62, fn * 0.55 + fn2 * 0.55);',
    'float wobble = (fn - 0.5) * 6.0 + (fn2 - 0.5) * 4.0;',
    'float edge = 1.0 - smoothstep(1.5, 4.0 + 7.0 * expo, bayShore + wobble);',
    'float surge = 0.5 + 0.5 * sin(uBayTime.x * 0.5 + bayShore * 0.09 + fn2 * 4.0);',
    'float outer = (3.0 + 9.0 * expo) * surge + 3.0;',
    'float line = exp(-pow((bayShore + wobble * 0.5 - outer) / (1.4 + 1.6 * expo), 2.0)) * expo;',
    'float shoreFoam = clamp(edge * (0.35 + 0.65 * broken) + line * broken * 0.8, 0.0, 1.0) * (1.0 - far * 0.7);',
    'vec3 foamLight = vec3(0.7, 0.73, 0.74) * clamp(length(uSunLight) * 0.3, 0.05, 1.0);',
    'col = mix(col, foamLight, foam * 0.8);',
    'const mat2 ROT_C = mat2(0.6, 0.8, -0.8, 0.6);',
  ],
  'waterfront/bay-water/shader.js#wakes': [
    'vec2 d = p - ba.xy;',
    'float ahead = dot(d, ba.zw);',
    'vec2 sideDir = vec2(-ba.w, ba.z);',
    'float side = dot(d, sideDir), as = abs(side);',
    'float L = bb.x, beam = bb.z, v = bb.y;',
    'float back = L * 0.5 - ahead;                       // metres behind the bow',
    'float reach = L * (3.0 + 1.6 * v) + 40.0;',
    'if (back < -2.0 || back > reach || as > back * 0.42 + beam * 1.5) continue;',
    'float fade = 1.0 - back / reach; fade *= fade;',
    'float sp = clamp(v / 6.0, 0.15, 1.2);',
    'float stern = back - L;',
    'float halfW = beam * 0.5 * (1.0 + max(stern, 0.0) * 0.012);',
    'float wash = step(-0.15 * L, stern) * (1.0 - smoothstep(halfW * 0.55, halfW * 1.15, as)) * exp(-max(stern, 0.0) / (L * (3.0 + 1.0 * v)));',
    'float armW = 2.0 + back * 0.06;',
    'float ridge = (as - back * 0.34 - beam * 0.35) / armW;',
    'float arm = exp(-ridge * ridge) * step(0.0, back);',
    'float bow = exp(-pow((as - beam * 0.5) / (beam * 0.3), 2.0)) * exp(-pow((back - L * 0.1) / (L * 0.12 + 1.0), 2.0));',
    'float armFoam = arm * exp(-back / 420.0) / (1.0 + back * 0.006);',
    'float washFoam = wash * exp(-max(stern, 0.0) / 900.0);',
    'bayWake = max(bayWake, bb.w * fade * (washFoam * 1.2 * sp + armFoam * 0.8 * sp + bow * 0.85 * sp));',
    'bayWake *= uBayMix;',
    'float wakeFoam = clamp(bayWake * (0.45 + 0.75 * smoothstep(0.3, 0.6, fn)), 0.0, 1.0);',
    'float foam = max(max(shoreFoam, caps * 0.85) * uBayMix, wakeFoam);',
  ],
  'waterfront/bay-water/index.js': [
    'A[n].set(s.x, s.z, Math.sin(s.heading), -Math.cos(s.heading));',
    'B[n].set(s.length, s.speed, s.beam, s.wake);',
    "if (!o.visible || v < 0.4 || v > 30) continue;",
  ],
  'waterfront/bay-water/boats.js': [
    'states.push({ id: lane.id, kind, x: st.x, z: st.z, heading: st.heading, speed: st.speed, length: size.length, beam: size.beam, wake: size.wake });',
  ],
  'waterfront/atmosphere.js': [
    'sunLight: scale(hexToLinear(sun.color), sun.intensity),',
    'const k = Math.min(1.4, 0.35 + wl * 0.12);',
    'phase.w1 = step(phase.w1, ux * 0.9 * k, uz * 0.9 * k, 63);',
  ],
});
const SOURCES = Object.freeze([
  'waterfront/art/water.js', 'waterfront/art/noise.js', 'waterfront/art/presets.js', 'waterfront/art/tonemap.js',
  'waterfront/bay-water/shader.js', 'waterfront/bay-water/shore-field.js', 'waterfront/bay-water/shore-distance.png',
  'waterfront/bay-water/shore.mjs', 'public/tiles/sf/boundary.json', SLICE_FILE,
  'waterfront/bay-water/lanes.mjs', 'waterfront/bay-water/index.js', 'waterfront/bay-water/boats.js',
  'waterfront/atmosphere.js', 'waterfront/look/air.js', 'waterfront/look/settings.js', 'waterfront/look/day.js', TOOL,
]);

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const read = (path) => readFileSync(new URL(path, root));
const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linearToSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => a.map((v, k) => v + (b[k] - v) * (Array.isArray(t) ? t[k] : t));

/** The inputs' hashes: the game's water, the sky picture the bay reflects, this tool. */
export function bayInputs() {
  const out = Object.fromEntries(SOURCES.map((p) => [p, sha(read(p))]));
  const sky = readSky();
  out[`visionos/FogCityVision/Resources/Sky/${SKY_PICTURE}`] = sky ? sky.record.sha256 : 'none';
  return out;
}

/** The game's lines this tool mirrors that are no longer in its files. */
export function missingGameLines() {
  const out = [];
  for (const [key, lines] of Object.entries(GAME_LINES)) {
    const path = key.split('#')[0], text = read(path).toString('utf8');
    for (const line of lines) if (!text.includes(line)) out.push(`${path}: ${line}`);
  }
  return out;
}

/** The game's slope picture (art/noise.js waterSlopeTexture, made on the CPU as the game makes it): bilinear, repeating, two fields of slopes in -1..1. */
export async function gameSlopes() {
  const { waterSlopeTexture } = await import('../../waterfront/art/noise.js');
  const t = waterSlopeTexture(1);
  const { data, width: N } = t.image;
  const at = (u, v, c) => {
    const fx = u * N - 0.5, fy = v * N - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    const px = (x, y) => data[((((y % N) + N) % N) * N + (((x % N) + N) % N)) * 4 + c] / 255;
    return mix(mix(px(x0, y0), px(x0 + 1, y0), tx), mix(px(x0, y0 + 1), px(x0 + 1, y0 + 1), tx), ty);
  };
  // (the picture's mip levels, each texel the mean of four, as the GPU's are, for a read through
  // trilinear filtering at a level of detail: the foam's noise read over a texel of the surf's picture)
  const pyramid = [Float32Array.from(data, (v) => v / 255)];
  for (let n = N; n > 1; n >>= 1) {
    const prev = pyramid[pyramid.length - 1], h = n >> 1, next = new Float32Array(h * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) for (let c = 0; c < 4; c++) {
      next[(y * h + x) * 4 + c] = (prev[((2 * y) * n + 2 * x) * 4 + c] + prev[((2 * y) * n + 2 * x + 1) * 4 + c] + prev[((2 * y + 1) * n + 2 * x) * 4 + c] + prev[((2 * y + 1) * n + 2 * x + 1) * 4 + c]) / 4;
    }
    pyramid.push(next);
  }
  const level = (u, v, c, L) => {
    const n = N >> L, img = pyramid[L];
    const fx = u * n - 0.5, fy = v * n - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    const px = (x, y) => img[((((y % n) + n) % n) * n + (((x % n) + n) % n)) * 4 + c];
    return mix(mix(px(x0, y0), px(x0 + 1, y0), tx), mix(px(x0, y0 + 1), px(x0 + 1, y0 + 1), tx), ty);
  };
  const lodAt = (u, v, c, lod) => {
    const L = clamp(lod, 0, pyramid.length - 1), a = Math.floor(L), t = L - a;
    return t > 0 ? mix(level(u, v, c, a), level(u, v, c, Math.min(a + 1, pyramid.length - 1)), t) : level(u, v, c, a);
  };
  // (the shader's texture2D(...).rg * 2.0 - 1.0, and .ba; raw channels, and raw at a level of detail)
  return {
    size: N, rg: (u, v) => [at(u, v, 0) * 2 - 1, at(u, v, 1) * 2 - 1], ba: (u, v) => [at(u, v, 2) * 2 - 1, at(u, v, 3) * 2 - 1],
    r: (u, v) => at(u, v, 0), g: (u, v) => at(u, v, 1), lod: lodAt,
  };
}

/** The game's slope at a point of the tile (metres from its corner), as water.js and BAY_WAVES add it up with no wakes, out of the Golden Gate, near. */
export function tileSlope(slopes, x, z, waves) {
  const W = WAVES, at = (s, f) => s(x / f, z / f);
  const m1 = at(slopes.rg, W.macroA), m2 = at(slopes.ba, W.macroB);
  const bayPatch = clamp(0.5 + 1.6 * (m1[0] * 0.6 + m2[1] * 0.4), 0, 1);
  const bayStreak = slopes.g(x / W.streak[0], z / W.streak[1]) * 2 - 1;
  let s1 = at(slopes.rg, W.swell);
  const s1b = at(slopes.ba, W.swellB), swap = smoothstep(-0.25, 0.25, m2[0] + m1[1] * 0.5);
  s1 = mix3(s1, s1b, swap).map((v) => v * (1 + 0.35 * Math.abs(swap - 0.5)));
  // (the long swell on the macro field's other half: the long swell and the patches are not one field)
  const s0 = slopes.rg((x / W.long) + 0.5, (z / W.long) + 0.5);
  s1 = s1.map((v, k) => v + s0[k] * 0.55);
  const bayRough = mix(0.55, 1.4, bayPatch) * (1 + 0.32 * bayStreak);
  const s2 = at(slopes.ba, W.chop), s3 = at(slopes.rg, W.ripple);
  const scale = 0.16 * waves * bayRough;
  return [0, 1].map((k) => (s1[k] * 0.5 + s2[k] * 0.34 + s3[k] * 0.24) * scale);
}

/**
 * The wave pictures: at each texel (row j at z = (j + .5) / px * tileM) the normal as the game makes
 * it from its slope, in the tangent frame of a surface facing up with u along +x and v along -z, and the wave
 * face's light, (1.12 + diffuseWave) / 1.12 over WAVE_LIGHT_MAX (sRGB-encoded, as a glow picture is read).
 */
export async function waveTile(waves) {
  const slopes = await gameSlopes(), { tileM, px } = WAVES;
  const normal = new Uint8Array(px * px * 3), light = new Uint8Array(px * px);
  let tilt = 0, most = 0, lit = [Infinity, -Infinity];
  const wind = (() => { const l = Math.hypot(0.71, -0.42); return [0.71 / l, -0.42 / l]; })();
  for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) {
    const x = ((i + 0.5) / px) * tileM, z = ((j + 0.5) / px) * tileM;
    const s = tileSlope(slopes, x, z, waves);
    // (the surface's normal (-sx, 1, -sz) in the frame of its uv: u along +x, v along -z, north,
    // since the app and the preview read a picture from its bottom-left corner and its row j lies at
    // z = (j + .5) / px * tileM; RealityKit's bitangent, normal x tangent, is then -z)
    const n = [-s[0], s[1], 1], l = Math.hypot(...n);
    for (let k = 0; k < 3; k++) normal[(j * px + i) * 3 + k] = Math.round((n[k] / l * 0.5 + 0.5) * 255);
    const a = Math.acos(1 / l);
    tilt += a; most = Math.max(most, a);
    const diffuseWave = clamp((s[0] * wind[0] + s[1] * wind[1]) * 4, -0.26, 0.26), f = (1.12 + diffuseWave) / 1.12;
    lit = [Math.min(lit[0], f), Math.max(lit[1], f)];
    light[j * px + i] = Math.round(linearToSrgb(f / WAVE_LIGHT_MAX) * 255);
  }
  const deg = (r) => +(r * 180 / Math.PI).toFixed(3);
  return { normal, light, stats: { meanTiltDeg: deg(tilt / (px * px)), mostTiltDeg: deg(most), lightRange: lit.map((v) => +v.toFixed(4)) } };
}

/** The game's shore distance field as its shader reads it: metres, 1e4 out of the field and past its reach (bilinear, as three filters it near). */
export function shoreField() {
  return import('../../waterfront/bay-water/shore-field.js').then(({ SHORE_FIELD: F }) => {
    const pic = readPNG(read('waterfront/bay-water/shore-distance.png'));
    if (pic.width !== F.texels || pic.height !== F.texels) throw new Error(`shore-distance.png is ${pic.width} x ${pic.height}, not ${F.texels}`);
    const N = F.texels, c = pic.channels;
    const at = (x, z) => {
      const u = (x - F.x0) / F.size, v = (z - F.z0) / F.size;
      if (u <= 0 || v <= 0 || u >= 1 || v >= 1) return 1e4;
      // (three's linear filter with clamped edges; row 0 the north edge, flipY false)
      const fx = u * N - 0.5, fy = v * N - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const px = (i, j) => pic.px[(clamp(j, 0, N - 1) * N + clamp(i, 0, N - 1)) * c] / 255;
      const e = mix(mix(px(x0, y0), px(x0 + 1, y0), tx), mix(px(x0, y0 + 1), px(x0 + 1, y0 + 1), tx), ty);
      return e > 0.996 ? 1e4 : e * e * F.dmax;
    };
    return { field: F, at };
  });
}

/** The game's body at a place (BAY_BODY, no patch, streak or wake: the tile's own; `deep` the scene-linear uWaterDeep), linear. */
export function bayBody({ shore, x, z, deep, body = 1, NdV = BODY_NDV }) {
  const p = [x, z];
  const gate = 1 - smoothstep(1300, 3200, Math.hypot((p[0] + 7480) * 1, (p[1] + 2500) * 0.7));
  let b = deep.map((v) => v * 1.12);
  b = mix3(b, b.map((v, k) => v * [0.74, 0.92, 1.0][k]), gate);
  const shallow = 1 - smoothstep(0, 240, shore), deepW = smoothstep(260, 900, shore);
  let tint = mix3([1, 1, 1], [0.98 * 1.25, 1.12 * 1.25, 0.9 * 1.25], shallow);
  tint = mix3(tint, [0.9 * 0.9, 0.96 * 0.9, 1.07 * 0.9], deepW);
  const view = clamp(NdV * 1.6, 0, 1);
  tint = tint.map((v, k) => v * mix([0.95, 0.98, 1.04][k], [1.04, 1.03, 0.95][k], view));
  tint = tint.map((v) => v * mix(0.86, 1.12, 0.5));
  b = b.map((v, k) => v * tint[k]);
  const lum = b[0] * 0.3 + b[1] * 0.55 + b[2] * 0.15;
  const nearC = [0.84, 1.0, 0.86].map((v) => v * lum * 1.08), farC = [0.80, 0.93, 1.02].map((v) => v * lum);
  b = mix3(b, mix3(nearC, farC, smoothstep(40, 700, shore)), 0.55);
  const lum2 = b[0] * 0.3 + b[1] * 0.55 + b[2] * 0.15;
  b = mix3(b, [0.66, 0.98, 1.0].map((v) => v * lum2 * 0.84), 0.6 * gate);
  const silt = (1 - smoothstep(10, 150, shore)) * smoothstep(-2600, -5200, p[0]);
  b = mix3(b, [1.0, 1.04, 0.74].map((v) => v * lum2 * 1.05), 0.45 * silt);
  // (the look's air: `body` scales the water's own colour)
  return b.map((v) => v * body);
}

/** k-means of weighted colours into k: the centres and each colour's centre. */
function levels(colours, weights, k) {
  const order = [...colours.keys()].sort((a, b) => weights[b] - weights[a]);
  const centres = [colours[order[0]].slice()];
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  while (centres.length < k) {
    let best = -1, bestD = -1;
    for (const i of order) { const d = Math.min(...centres.map((c) => d2(c, colours[i]))) * Math.sqrt(weights[i]); if (d > bestD) { bestD = d; best = i; } }
    if (bestD <= 0) break;
    centres.push(colours[best].slice());
  }
  const near = (c) => { let j = 0, b = Infinity; centres.forEach((q, i) => { const d = d2(q, c); if (d < b) { b = d; j = i; } }); return j; };
  for (let it = 0; it < 40; it++) {
    const sum = centres.map(() => [0, 0, 0, 0]);
    colours.forEach((c, i) => { const j = near(c); for (let q = 0; q < 3; q++) sum[j][q] += c[q] * weights[i]; sum[j][3] += weights[i]; });
    centres.forEach((c, j) => { if (sum[j][3] > 0) for (let q = 0; q < 3; q++) c[q] = sum[j][q] / sum[j][3]; });
  }
  return { centres, near };
}

/**
 * The water's own colour over BAY_REGION: the body at each BAY_CELL_M square's middle (its shore
 * distance as the shader reads it), gathered into BODY_LEVELS colours, and the squares as rectangles
 * of one colour each (greedy: as wide, then as long, as one colour runs). The levels ordered from the
 * shore out (by the mean distance of their squares); `far` the body out of the field's reach.
 */
export async function bodyLevels({ deep, body = 1 }) {
  const { at } = await shoreField();
  const [x0, z0, x1, z1] = BAY_REGION, C = BAY_CELL_M;
  const nx = Math.round((x1 - x0) / C), nz = Math.round((z1 - z0) / C);
  if (nx * C !== x1 - x0 || nz * C !== z1 - z0) throw new Error('bay: the region is not whole squares');
  // (the squares' colours, quantised to keep the k-means small: the same colour, one entry)
  const key = new Map(), colours = [], weights = [], cellColour = new Int32Array(nx * nz), shoreOf = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + (i + 0.5) * C, z = z0 + (j + 0.5) * C, shore = at(x, z);
    const c = bayBody({ shore, x, z, deep, body }), k = c.map((v) => v.toFixed(5)).join(',');
    let id = key.get(k);
    if (id === undefined) { id = colours.length; key.set(k, id); colours.push(c); weights.push(0); }
    weights[id]++; cellColour[j * nx + i] = id; shoreOf[j * nx + i] = Math.min(shore, 1000);
  }
  const { centres, near } = levels(colours, weights, BODY_LEVELS);
  const ofColour = colours.map(near), level = new Int32Array(nx * nz);
  const reach = centres.map(() => [0, 0]);
  for (let c = 0; c < nx * nz; c++) { level[c] = ofColour[cellColour[c]]; reach[level[c]][0] += shoreOf[c]; reach[level[c]][1]++; }
  // (ordered from the shore out)
  const order = centres.map((_, j) => j).sort((a, b) => reach[a][0] / Math.max(reach[a][1], 1) - reach[b][0] / Math.max(reach[b][1], 1));
  const rank = new Int32Array(centres.length); order.forEach((j, r) => { rank[j] = r; });
  for (let c = 0; c < nx * nz; c++) level[c] = rank[level[c]];
  const colour = order.map((j) => centres[j]);
  // the rectangles
  const used = new Uint8Array(nx * nz), rects = colour.map(() => []);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i; if (used[c]) continue;
    const L = level[c];
    let w = 1; while (i + w < nx && !used[c + w] && level[c + w] === L) w++;
    let h = 1;
    grow: while (j + h < nz) { for (let q = 0; q < w; q++) { const d = (j + h) * nx + i + q; if (used[d] || level[d] !== L) break grow; } h++; }
    for (let r = 0; r < h; r++) used.fill(1, (j + r) * nx + i, (j + r) * nx + i + w);
    rects[L].push([x0 + i * C, z0 + j * C, x0 + (i + w) * C, z0 + (j + h) * C]);
  }
  // the miss: each square's own body against its level's (sRGB levels of 255, as the eye sees a step)
  const s = (v) => linearToSrgb(Math.max(0, v)) * 255;
  let missSum = 0, missMost = 0;
  for (let c = 0; c < nx * nz; c++) {
    const a = colours[cellColour[c]], b = colour[level[c]];
    const m = Math.max(...[0, 1, 2].map((k) => Math.abs(s(a[k]) - s(b[k]))));
    missSum += m; missMost = Math.max(missMost, m);
  }
  const far = bayBody({ shore: 1e4, x: 0, z: -3000, deep, body });
  return {
    colour, rects, level, nx, nz, far,
    stats: { squares: nx * nz, distinct: colours.length, rectangles: rects.reduce((a, r) => a + r.length, 0), meanMiss: +(missSum / (nx * nz)).toFixed(3), mostMiss: +missMost.toFixed(3) },
  };
}

/**
 * How much foam the game's shore mixes into its water at (x, z), at its first frame (BAY_FOAM's
 * surf: its clock and drifts at 0, near the eye; no wakes, and no whitecaps, which start 60 m out).
 * Its noise is read as the GPU reads it over a patch `footM` across (trilinear, at the level whose
 * texel is that wide): 0 reads the picture's own texels, 2.85 cm of the 7.3 m tile.
 */
export function surfFoam(slopes, at, x, z, footM = 0) {
  const shore = at(x, z), N = slopes.size;
  const lod = (tileM) => (footM > 0 ? Math.log2(Math.max(1, footM / (tileM / N))) : 0);
  const expo = mix(0.3, 1, smoothstep(-2600, -6200, x));
  const fn = slopes.lod(x / 7.3, z / 7.3, 1, lod(7.3));
  // (ROT_C * p: GLSL's mat2(0.6, 0.8, -0.8, 0.6) has the columns (0.6, 0.8) and (-0.8, 0.6))
  const fn2 = slopes.lod((0.6 * x - 0.8 * z) / 23, (0.8 * x + 0.6 * z) / 23, 0, lod(23));
  const broken = smoothstep(0.38, 0.62, fn * 0.55 + fn2 * 0.55);
  const wobble = (fn - 0.5) * 6 + (fn2 - 0.5) * 4;
  const edge = 1 - smoothstep(1.5, 4 + 7 * expo, shore + wobble);
  const surge = 0.5 + 0.5 * Math.sin(shore * 0.09 + fn2 * 4);
  const outer = (3 + 9 * expo) * surge + 3;
  const line = Math.exp(-(((shore + wobble * 0.5 - outer) / (1.4 + 1.6 * expo)) ** 2)) * expo;
  return clamp(edge * (0.35 + 0.65 * broken) + line * broken * 0.8, 0, 1);
}

/** The foam's colour (water.js foamLight): pale grey times the look's sun light's strength, scene-linear. */
export async function foamLight(weather = DRIVE_WEATHER, level = LOOK_LEVEL) {
  const day = await skyDay(weather, level);
  const { hexToLinear } = await import('../../waterfront/art/tonemap.js');
  const sun = hexToLinear(day.sun.color).map((v) => v * day.sun.intensity);
  const k = clamp(Math.hypot(...sun) * 0.3, 0.05, 1);
  return [0.7, 0.73, 0.74].map((v) => +(v * k).toFixed(6));
}

/** The game's shore lines' side of a point near them (shore.mjs: + on land, - on the water; Infinity past 40 m). */
async function shoreSide() {
  const { shoreSegments, signedShoreDistance } = await import('../../waterfront/bay-water/shore.mjs');
  const segments = shoreSegments(JSON.parse(read('public/tiles/sf/boundary.json').toString('utf8')));
  const B = 100, pad = 40, buckets = new Map();
  for (const sg of segments) {
    const [ax, az, bx, bz] = sg;
    for (let j = Math.floor((Math.min(az, bz) - pad) / B); j <= Math.floor((Math.max(az, bz) + pad) / B); j++)
      for (let i = Math.floor((Math.min(ax, bx) - pad) / B); i <= Math.floor((Math.max(ax, bx) + pad) / B); i++) {
        const k = `${i},${j}`;
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k).push(sg);
      }
  }
  return (x, z) => {
    const near = buckets.get(`${Math.floor(x / B)},${Math.floor(z / B)}`);
    if (!near) return Infinity;
    const d = signedShoreDistance(near, x, z);
    return Math.abs(d) > pad ? Infinity : d;
  };
}

/** The squares the surf is drawn on ([x, z] of each north-west corner), north to south, west to east. */
export async function surfSquares() {
  const { at } = await shoreField();
  const side = await shoreSide();
  const slice = JSON.parse(read(SLICE_FILE).toString('utf8'));
  const tiles = slice.tiles.map((t) => {
    const g = t.ground, size = (g.nx - 1) * g.cellSizeM;
    return [g.x0 - SURF.nearM, g.z0 - SURF.nearM, g.x0 + size + SURF.nearM, g.z0 + size + SURF.nearM];
  });
  const [x0, z0, x1, z1] = BAY_REGION, C = BAY_CELL_M, out = [];
  for (let z = z0; z < z1; z += C) for (let x = x0; x < x1; x += C) {
    const cx = x + C / 2, cz = z + C / 2;
    if (!tiles.some(([a, b, c, d]) => cx > a && cx < c && cz > b && cz < d)) continue;
    let wet = false;
    for (let j = 0; j <= 4 && !wet; j++) for (let i = 0; i <= 4 && !wet; i++) {
      const px = x + i * 5, pz = z + j * 5;
      if (at(px, pz) < SURF.reachM && side(px, pz) < 0) wet = true;
    }
    if (wet) out.push([x, z]);
  }
  return out;
}

/**
 * The surf's pictures: each square a cell of `cellPx` (its 20 m at `texelM` and a gutter of the world
 * round it), the foam the game mixes in (its share times 0.8) as grey, cells packed `cols` a row in
 * the squares' order, empty squares left out; and the cells' own mip levels, each the one before
 * halved within the cells.
 */
export async function surfPictures(squares) {
  const slopes = await gameSlopes(), { at } = await shoreField();
  const { cellPx: P, gutterPx: G, texelM: T, levels } = SURF;
  const kept = [], values = [];
  for (const [x, z] of squares) {
    const v = new Float32Array(P * P);
    let most = 0;
    for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) {
      const f = surfFoam(slopes, at, x + (i - G + 0.5) * T, z + (j - G + 0.5) * T, T) * 0.8;
      v[j * P + i] = f; if (f > most) most = f;
    }
    // (a square whose foam never reaches 1 level of 255 inside it is left out)
    let inside = 0;
    for (let j = G; j < P - G; j++) for (let i = G; i < P - G; i++) inside = Math.max(inside, v[j * P + i]);
    if (inside * 255 < 1) continue;
    kept.push([x, z]); values.push(v);
  }
  return { squares: kept, ...cellPictures(values, P, P, Math.max(1, Math.ceil(Math.sqrt(kept.length))), levels) };
}

/** A boat's wake reach, behind its bow (BAY_WAVES: past it the boat adds nothing). */
export const wakeReach = (boat) => boat.length * (3 + 1.6 * boat.speed) + 40;

/** The wedge's half width `back` metres behind the bow (BAY_WAVES's cut-off: wider than it, the boat adds nothing). */
export const wakeHalf = (boat, back) => back * 0.42 + boat.beam * 1.5;

/** Metres behind the bow of a wake picture's row at `t` (0 at the bow's end of the cell, 1 at the reach): squared, so the rows near the boat are finest. */
export const wakeBack = (reach, t) => (t >= 0 ? (reach + 2) * t * t - 2 : -2 - (reach + 2) * t * t);

/**
 * How much foam one boat's wake makes `side` metres off its track and `back` metres behind its bow
 * (BAY_WAVES's loop for one boat: `bayWake` before BAY_FOAM's noise). `boat` is the shader's
 * uBoatB: { length, speed, beam, strength }. (GLSL's pow of a negative base is undefined; the
 * game's pow(x, 2.0) is read as x squared, as the browser's own GL draws it.)
 */
export function wakeAt(boat, side, back) {
  const L = boat.length, beam = boat.beam, v = boat.speed, as = Math.abs(side);
  const reach = L * (3 + 1.6 * v) + 40;
  if (back < -2 || back > reach || as > back * 0.42 + beam * 1.5) return 0;
  let fade = 1 - back / reach; fade *= fade;
  const sp = clamp(v / 6, 0.15, 1.2);
  const stern = back - L;
  const halfW = beam * 0.5 * (1 + Math.max(stern, 0) * 0.012);
  // (GLSL's step(edge, x) is 1 where x >= edge)
  const wash = (stern >= -0.15 * L ? 1 : 0) * (1 - smoothstep(halfW * 0.55, halfW * 1.15, as)) * Math.exp(-Math.max(stern, 0) / (L * (3 + 1 * v)));
  const armW = 2 + back * 0.06;
  const ridge = (as - back * 0.34 - beam * 0.35) / armW;
  const arm = Math.exp(-ridge * ridge) * (back >= 0 ? 1 : 0);
  const bow = Math.exp(-(((as - beam * 0.5) / (beam * 0.3)) ** 2)) * Math.exp(-(((back - L * 0.1) / (L * 0.12 + 1)) ** 2));
  const armFoam = arm * Math.exp(-back / 420) / (1 + back * 0.006);
  const washFoam = wash * Math.exp(-Math.max(stern, 0) / 900);
  return boat.strength * fade * (washFoam * 1.2 * sp + armFoam * 0.8 * sp + bow * 0.85 * sp);
}

/**
 * The wakes' shapes: each kind at every speed lanes.mjs boatState gives one of its lanes' boats over
 * the lane's cycle (sampled `steps` times), with the kind's SIZE (the shader's length, beam and
 * strength) and its reach; in BOAT_KINDS order, then slowest first.
 */
export function wakeShapes(steps = 4000) {
  const seen = new Map();
  for (const lane of LANES) {
    const track = lane.mode === 'pingpong' ? laneTrack(lane) : null, cycle = laneCycle(lane, track);
    for (let k = 0; k < steps; k++) {
      const { speed } = boatState(lane, (k / steps) * cycle, track);
      const key = `${lane.kind}|${speed}`;
      if (seen.has(key)) continue;
      const size = SIZE[lane.kind];
      const shape = { kind: BOAT_KINDS[lane.kind], name: lane.kind, speed, length: size.length, beam: size.beam, strength: size.wake };
      seen.set(key, { ...shape, reach: wakeReach(shape) });
    }
  }
  return [...seen.values()].sort((a, b) => a.kind - b.kind || a.speed - b.speed);
}

/** Pictures of cells `cols` a row, each `values` a cell (row 0 at its top), with `levels` of mips each halved within its cell. */
function cellPictures(values, PW, PH, cols, levels) {
  const rows = Math.max(1, Math.ceil(values.length / cols)), pictures = [];
  let cell = values;
  for (let k = 0; k < levels; k++) {
    const pw = PW >> k, ph = PH >> k, W = cols * pw, H = rows * ph, bytes = new Uint8Array(W * H);
    cell.forEach((v, n) => {
      const ox = (n % cols) * pw, oy = Math.floor(n / cols) * ph;
      for (let j = 0; j < ph; j++) for (let i = 0; i < pw; i++) bytes[(oy + j) * W + ox + i] = Math.round(clamp(v[j * pw + i], 0, 1) * 255);
    });
    pictures.push({ width: W, height: H, bytes });
    if (k + 1 < levels) cell = cell.map((v) => {
      const w = pw >> 1, h = ph >> 1, d = new Float32Array(w * h);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) d[j * w + i] = (v[2 * j * pw + 2 * i] + v[2 * j * pw + 2 * i + 1] + v[(2 * j + 1) * pw + 2 * i] + v[(2 * j + 1) * pw + 2 * i + 1]) / 4;
      return d;
    });
  }
  return { cols, rows, pictures };
}

/**
 * The wakes' pictures: a cell a shape (wakeShapes order), how much foam the game mixes in (its
 * share times 0.8, as the surf's) over the wedge behind the bow, and the noise's mean it was read at.
 */
export async function wakePictures(shapes) {
  const slopes = await gameSlopes();
  // (BAY_FOAM's fn, read from 500 m and more: the GPU's last mip of the 7.3 m tile, the picture's mean green)
  const fnFar = slopes.lod(0.5, 0.5, 1, 99);
  const noise = 0.45 + 0.75 * smoothstep(0.3, 0.6, fnFar);
  const { cellW: PW, cellH: PH, gutterPx: G, supersample: S, levels } = WAKES;
  const values = shapes.map((shape) => {
    const v = new Float32Array(PW * PH);
    for (let j = 0; j < PH; j++) for (let i = 0; i < PW; i++) {
      let sum = 0;
      for (let b = 0; b < S; b++) for (let a = 0; a < S; a++) {
        const u = ((i - G + (a + 0.5) / S) / (PW - 2 * G)) * 2 - 1;
        const back = wakeBack(shape.reach, (j - G + (b + 0.5) / S) / (PH - 2 * G));
        sum += clamp(wakeAt(shape, u * wakeHalf(shape, back), back) * noise, 0, 1) * 0.8;
      }
      v[j * PW + i] = sum / (S * S);
    }
    return v;
  });
  const cols = Math.max(1, Math.ceil(Math.sqrt((values.length * PH) / PW)));
  return { ...cellPictures(values, PW, PH, cols, levels), noise: +noise.toFixed(6), fnFar: +fnFar.toFixed(6) };
}

/** The look's water: the scene-linear deep colour (atmosphere.js displayHexToScene), its waves and mirror, the air's cap and body. */
export async function bayLook(weather = DRIVE_WEATHER, level = LOOK_LEVEL) {
  const preset = await skyDay(weather, level);
  const { displayHexToScene } = await import('../../waterfront/art/tonemap.js');
  const { PRESETS } = await import('../../waterfront/art/presets.js');
  const { lookSettings, airLook } = await import('../../waterfront/look/settings.js');
  const air = airLook(lookSettings(level), weather);
  const wind = PRESETS[weather].clouds.wind.low;
  // (atmosphere.js: the swell's phase steps by the low wind's direction times 0.9 k each second, over its 63 m tile)
  const wl = Math.hypot(wind[0], wind[1]) || 1, k = Math.min(1.4, 0.35 + wl * 0.12);
  const drift = [wind[0] / wl * 0.9 * k, wind[1] / wl * 0.9 * k];
  return {
    water: preset.water, deep: displayHexToScene(preset.water.deep), air: { fresnelFar: air.fresnelFar ?? 1, body: air.body ?? 1 },
    wind, driftMps: drift.map((v) => +v.toFixed(4)),
  };
}

/** The Fresnel term the game's water uses (water.js), at a view NdV. */
export const fresnel = (NdV) => 0.02 + 0.98 * (1 - NdV) ** 5;

/**
 * The share of the sky the bay's picture keeps at a height `el` (radians) over the horizon: the
 * water that reflects it from BAY_EYE_M up lies `BAY_EYE_M / tan(el)` off, where the game caps its
 * mirror (min(F, cap)); the app's mirror is F (the same Fresnel), so the picture keeps min(F, cap) / F.
 */
export function mirrorShare(el, fresnelFar) {
  const d = BAY_EYE_M / Math.tan(Math.max(el, 1e-5)), F = fresnel(Math.sin(Math.max(el, 0)));
  const cap = mix(1, fresnelFar, smoothstep(250, 4500, d));
  return Math.min(F, cap) / F;
}

async function pageDecode({ jpeg, width, height }) {
  const img = new Image();
  img.src = `data:image/jpeg;base64,${jpeg}`;
  await img.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, width, height);
  const px = ctx.getImageData(0, 0, width, height).data;
  let s = '';
  for (let i = 0; i < px.length; i += 0x8000) s += String.fromCharCode.apply(null, px.subarray(i, i + 0x8000));
  return btoa(s);
}

async function pageEncode({ rgba, width, height, quality }) {
  const bin = atob(rgba), px = new Uint8ClampedArray(bin.length);
  for (let i = 0; i < bin.length; i++) px[i] = bin.charCodeAt(i);
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  canvas.getContext('2d').putImageData(new ImageData(px, width, height), 0, 0);
  const url = canvas.toDataURL('image/jpeg', quality);
  return url.slice(url.indexOf(',') + 1);
}

/**
 * The bay's sky: the sky picture (u = 0.5 + compass azimuth / 2 pi, top row the zenith) as the light
 * the game's water mixes in. The game mixes its sky into the water in its scene's light, before its
 * tone curve (water.js `fcSkyBase(R)`, the whole picture then tone mapped), where the sky picture is
 * the sky after it: so each pixel is taken back through the curve (tonemap.js acesFilmicInverse, the
 * game's exposure 1). Above the horizon it is then (L - body) times the mirror's share at its height
 * (the app's glow adds the body the game mixes in: body + F (L - body) is the game's (1 - F) body +
 * F L); below it, the sky above mirrored, as the game turns every reflected ray up (`R.y = abs(R.y)`).
 * Stored times BAY_SKY_SCALE, so the scene light of the clouds fits in the picture.
 */
export function baySkyPixels(skyPx, W, H, { body, fresnelFar, scale = BAY_SKY_SCALE }) {
  const out = new Uint8Array(W * H * 4), toLinear = Float32Array.from({ length: 256 }, (_, i) => srgbToLinear(i / 255));
  const half = H / 2;
  for (let y = 0; y < half; y++) {
    const el = (0.5 - (y + 0.5) / H) * Math.PI, keep = mirrorShare(el, fresnelFar), m = H - 1 - y;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, j = (m * W + x) * 4;
      const L = acesFilmicInverse([toLinear[skyPx[i]], toLinear[skyPx[i + 1]], toLinear[skyPx[i + 2]]]);
      for (let k = 0; k < 3; k++) {
        const v = Math.max(0, L[k] - body[k]) * keep * scale;
        out[i + k] = out[j + k] = Math.round(linearToSrgb(Math.min(1, v)) * 255);
      }
      out[i + 3] = out[j + 3] = 255;
    }
  }
  return out;
}

export async function makeBay() {
  const missing = missingGameLines();
  if (missing.length) throw new Error(`bay: the game's water has changed (${missing.slice(0, 3).join(' | ')}): read it again before baking`);
  const look = await bayLook();
  const t0 = Date.now();
  const tile = await waveTile(look.water.waves);
  const bodies = await bodyLevels({ deep: look.deep, body: look.air.body });
  const sky = readSky();
  if (!sky) throw new Error('no sky picture: run node visionos/tools/capture-sky.mjs');
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  let skyBytes, browserName;
  try {
    const page = await browser.newPage();
    const W = sky.record.width, H = sky.record.height;
    const skyPx = new Uint8Array(Buffer.from(await page.evaluate(pageDecode, { jpeg: sky.bytes.toString('base64'), width: W, height: H }), 'base64'));
    const rgba = baySkyPixels(skyPx, W, H, { body: bodies.far, fresnelFar: look.air.fresnelFar });
    skyBytes = Buffer.from(await page.evaluate(pageEncode, { rgba: Buffer.from(rgba).toString('base64'), width: W, height: H, quality: JPEG_QUALITY }), 'base64');
    browserName = `${browser.browserType().name()} ${browser.version()}`;
  } finally {
    await browser.close();
  }
  const normalBytes = png(WAVES.px, WAVES.px, tile.normal, 3), lightBytes = png(WAVES.px, WAVES.px, tile.light, 1);
  const surf = await surfPictures(await surfSquares());
  const surfFiles = surf.pictures.map((p, k) => ({ name: `${SURF_PICTURE}${k ? `-${k}` : ''}.png`, bytes: png(p.width, p.height, p.bytes, 1) }));
  const shapes = wakeShapes(), wakes = await wakePictures(shapes);
  const wakeFiles = wakes.pictures.map((p, k) => ({ name: `${WAKE_PICTURE}${k ? `-${k}` : ''}.png`, bytes: png(p.width, p.height, p.bytes, 1) }));
  const fixed = (c) => c.map((v) => +v.toFixed(6));
  const record = {
    format: BAY_FORMAT, formatVersion: BAY_FORMAT_VERSION,
    inputs: bayInputs(),
    source: "the game's water shader (waterfront/art/water.js, bay-water/shader.js, look/air.js) baked by place: its wave slopes, its water's own colour by its shore distance field, its far mirror's cap",
    weather: DRIVE_WEATHER, lookLevel: LOOK_LEVEL,
    water: look.water, deep: fixed(look.deep), air: look.air, wind: look.wind,
    waves: {
      ...WAVES, normal: WAVES_PICTURE, light: WAVE_LIGHT_PICTURE, lightMax: WAVE_LIGHT_MAX, driftMps: look.driftMps,
      // (u along +x, v along -z, a surface facing up: the normal's x and y are along the tangent and the bitangent)
      frame: 'normal in the tangent frame of a surface facing up with u = x / tileM and v = -z / tileM (the picture read from its bottom-left corner); texel (i, j), row 0 at the top, at x = (i + .5) / px * tileM, z = (j + .5) / px * tileM',
      sha256: { normal: sha(normalBytes), light: sha(lightBytes) }, ...tile.stats,
    },
    body: {
      levels: BODY_LEVELS, cellM: BAY_CELL_M, region: BAY_REGION, NdV: BODY_NDV,
      colours: bodies.colour.map(fixed), far: fixed(bodies.far), ...bodies.stats,
    },
    sky: { file: BAY_SKY_PICTURE, eyeM: BAY_EYE_M, fresnelFar: look.air.fresnelFar, from: SKY_PICTURE, scale: BAY_SKY_SCALE, light: 'scene, before the tone curve (tonemap.js acesFilmicInverse)', sha256: sha(skyBytes), width: sky.record.width, height: sky.record.height },
    surf: {
      ...SURF, pictures: surfFiles.map((f) => f.name), sha256: surfFiles.map((f) => sha(f.bytes)),
      cols: surf.cols, rows: surf.rows, width: surf.pictures[0].width, height: surf.pictures[0].height,
      foamLight: await foamLight(), time: 0,
      // (each square's north-west corner, in the pictures' order: cell n at column n % cols, row floor(n / cols))
      squares: surf.squares,
    },
    wakes: {
      ...WAKES, pictures: wakeFiles.map((f) => f.name), sha256: wakeFiles.map((f) => sha(f.bytes)),
      cols: wakes.cols, rows: wakes.rows, width: wakes.pictures[0].width, height: wakes.pictures[0].height,
      foamLight: await foamLight(), noise: wakes.noise, fnFar: wakes.fnFar,
      frame: "a boat's own: x = side (starboard +), z = back - length / 2 (its model's middle at the origin, its bow toward -z)",
      // (cell n at column n % cols, row floor(n / cols), in this order)
      shapes: shapes.map((w) => ({ ...w, reach: +w.reach.toFixed(6) })),
    },
    capturedWith: { browser: browserName, platform: process.platform, seconds: Math.round((Date.now() - t0) / 1000) },
  };
  return { record, normalBytes, lightBytes, skyBytes, surfFiles, wakeFiles, bodies };
}

/** One level's (or the far body's) material: black, glowing with the body times the wave light, the game's mirror and roughness, the waves' normal. */
function bayMaterial(name, colour, water, extra = {}) {
  return {
    name, base: [0, 0, 0, 1], roughness: water.roughNear, metallic: 0, specular: BAY_SPECULAR,
    normalTex: 0, emissive: colour.map((v) => +(v * WAVE_LIGHT_MAX).toFixed(6)), emissiveTex: 1, wrap: 'repeat', water: true, ...extra,
  };
}

/** The squares of one level as quads at BAY_Y facing up: uv (x, -z) / tileM, tangents along +x. */
export function levelPart(rects, material, tileM = WAVES.tileM) {
  const n = rects.length, positions = new Float32Array(n * 12), normals = new Float32Array(n * 12), tangents = new Float32Array(n * 12);
  const uvs = new Float32Array(n * 8), indices = new Uint32Array(n * 6);
  rects.forEach(([x0, z0, x1, z1], r) => {
    // (north-west, south-west, south-east, north-east: counterclockwise seen from above)
    [[x0, z0], [x0, z1], [x1, z1], [x1, z0]].forEach(([x, z], c) => {
      const v = r * 4 + c;
      positions.set([x, BAY_Y, z], v * 3); normals.set([0, 1, 0], v * 3); tangents.set([1, 0, 0], v * 3);
      uvs.set([x / tileM, -z / tileM], v * 2);
    });
    indices.set([0, 1, 2, 0, 2, 3].map((k) => r * 4 + k), r * 6);
  });
  return { material, positions, normals, tangents, uvs, indices };
}

/** The surf's squares as quads at SURF.y facing up, each on its cell of the surf's pictures. */
export function surfPart(surf, material) {
  const n = surf.squares.length, C = BAY_CELL_M, { cellPx: P, gutterPx: G } = surf, W = surf.width, H = surf.height;
  const positions = new Float32Array(n * 12), normals = new Float32Array(n * 12), uvs = new Float32Array(n * 8), indices = new Uint32Array(n * 6);
  surf.squares.forEach(([x, z], q) => {
    const col = q % surf.cols, row = Math.floor(q / surf.cols);
    const u0 = (col * P + G) / W, u1 = (col * P + P - G) / W;
    // (the picture's rows run north to south from its top; uv's origin is its bottom-left corner)
    const vN = 1 - (row * P + G) / H, vS = 1 - (row * P + P - G) / H;
    [[x, z, u0, vN], [x, z + C, u0, vS], [x + C, z + C, u1, vS], [x + C, z, u1, vN]].forEach(([px, pz, u, v], c) => {
      const k = q * 4 + c;
      positions.set([px, surf.y, pz], k * 3); normals.set([0, 1, 0], k * 3); uvs.set([u, v], k * 2);
    });
    indices.set([0, 1, 2, 0, 2, 3].map((k) => q * 4 + k), q * 6);
  });
  return { material, positions, normals, uvs, indices };
}

/**
 * One wake shape (`wakes.shapes[n]`) as `bands` rows of four quads over its wedge, in its boat's frame
 * (x the side, starboard +; z = back - length / 2; facing up at `wakes.y`), on its cell of the
 * wakes' pictures: each row at its own distance behind the bow (wakeBack), its five corners at the
 * wedge's -1, -0.5, 0, 0.5 and 1 half widths.
 */
export function wakePart(wakes, n, material) {
  const shape = wakes.shapes[n], R = wakes.bands, C = 5, { cellW: PW, cellH: PH, gutterPx: G } = wakes, W = wakes.width, H = wakes.height;
  const col = n % wakes.cols, row = Math.floor(n / wakes.cols);
  const count = (R + 1) * C, positions = new Float32Array(count * 3), normals = new Float32Array(count * 3), uvs = new Float32Array(count * 2);
  const indices = new Uint32Array(R * (C - 1) * 6);
  for (let r = 0; r <= R; r++) {
    const t = r / R, back = wakeBack(shape.reach, t), half = wakeHalf(shape, back);
    // (the picture's rows run from the bow's end at its top; uv's origin is its bottom-left corner)
    const v = 1 - (row * PH + G + t * (PH - 2 * G)) / H;
    for (let c = 0; c < C; c++) {
      const u = (c / (C - 1)) * 2 - 1, k = r * C + c;
      positions.set([u * half, wakes.y, back - shape.length / 2], k * 3);
      normals.set([0, 1, 0], k * 3);
      uvs.set([(col * PW + G + ((u + 1) / 2) * (PW - 2 * G)) / W, v], k * 2);
    }
  }
  let i = 0;
  for (let r = 0; r < R; r++) for (let c = 0; c < C - 1; c++) {
    // (as the surf's quads: the near-port, far-port, far-starboard and near-starboard corners, counterclockwise seen from above)
    const a = r * C + c, b = (r + 1) * C + c;
    indices.set([a, b, b + 1, a, b + 1, a + 1], i);
    i += 6;
  }
  return { material, positions, normals, uvs, indices };
}

/**
 * bay.fcm and the scene's record of it: the body's squares (bodyLevels, from the look's water as the
 * committed pictures were made) in node `bay-levels`, a part a level, and the far body's material.
 * Throws when the committed pictures are stale or no longer the levels' (run the tool).
 */
export async function bayPack() {
  const why = bayStale();
  if (why) throw new Error(`bay: the committed pictures are stale (${why}): run node ${TOOL}`);
  const { record, normal, light, surf, wakes } = readBay();
  const look = await bayLook(record.weather, record.lookLevel);
  const bodies = await bodyLevels({ deep: look.deep, body: look.air.body });
  const off = bodies.colour.findIndex((c, j) => c.some((v, k) => Math.abs(v - record.body.colours[j][k]) > 1e-5));
  if (off >= 0 || bodies.colour.length !== record.body.colours.length) throw new Error(`bay: level ${off} is not the one bay.json holds: run node ${TOOL}`);
  const images = [
    { bytes: normal, mime: 'image/png', name: record.waves.normal },
    { bytes: light, mime: 'image/png', name: record.waves.light },
  ];
  const materials = record.body.colours.map((c, k) => bayMaterial(`bay-body-${k}`, c, record.water, { level: k }));
  materials.push(bayMaterial('bay-far', record.body.far, record.water));
  const parts = bodies.rects.map((rects, k) => levelPart(rects, k));
  const node = 'bay-levels', nodes = [{ name: node, parts }];
  // the surf line along the shore: see-through by the game's foam, glowing in its foam light, no mirror
  let surfView = null;
  if (record.surf && surf.length) {
    const first = images.length;
    surf.forEach((bytes, k) => images.push({ bytes, mime: 'image/png', name: record.surf.pictures[k] }));
    materials.push({
      name: 'bay-surf', base: [0, 0, 0, 1], roughness: 1, metallic: 0, specular: 0, emissive: record.surf.foamLight,
      opacityTex: first, opacityMips: surf.slice(1).map((_, k) => first + 1 + k), alpha: 'blend', depthWrite: false, wrap: 'clamp', surf: true,
    });
    nodes.push({ name: 'bay-surf', parts: [surfPart(record.surf, materials.length - 1)] });
    surfView = { node: 'bay-surf', material: 'bay-surf', squares: record.surf.squares.length, triangles: record.surf.squares.length * 2, y: record.surf.y, texelM: record.surf.texelM, levels: surf.length };
  }
  // the boats' wakes: a node a shape, in its boat's frame, see-through by the game's foam as the surf is
  let wakesView = null;
  if (record.wakes && wakes.length) {
    const first = images.length;
    wakes.forEach((bytes, k) => images.push({ bytes, mime: 'image/png', name: record.wakes.pictures[k] }));
    materials.push({
      name: 'bay-wake', base: [0, 0, 0, 1], roughness: 1, metallic: 0, specular: 0, emissive: record.wakes.foamLight,
      opacityTex: first, opacityMips: wakes.slice(1).map((_, k) => first + 1 + k), alpha: 'blend', depthWrite: false, wrap: 'clamp', anisotropy: WAKE_ANISOTROPY, wake: true,
    });
    const material = materials.length - 1;
    const cells = record.wakes.shapes.map((w, n) => {
      const name = `bay-wake-${n}`;
      nodes.push({ name, parts: [wakePart(record.wakes, n, material)] });
      return { node: name, kind: w.kind, speed: w.speed, length: w.length, reach: w.reach };
    });
    wakesView = {
      material: 'bay-wake', y: record.wakes.y, bands: record.wakes.bands, triangles: record.wakes.bands * 4 * 2, levels: wakes.length,
      frame: record.wakes.frame, cells,
    };
  }
  const bytes = writeFCMesh({ materials, images, nodes, meta: { kind: 'bay', source: TOOL } });
  const rectangles = bodies.rects.reduce((a, r) => a + r.length, 0);
  return {
    bytes,
    view: {
      file: BAY_PACK_FILE,
      source: `the game's water (${[...new Set(Object.keys(GAME_LINES).map((k) => k.split('#')[0]))].join(', ')}) baked by ${TOOL} into Resources/Bay and ${BAY_SKY_PICTURE}`,
      node, y: BAY_Y, farY: BAY_FAR_Y, farMaterial: 'bay-far',
      materials: materials.map((m) => m.name),
      tileM: WAVES.tileM, uv: 'u = x / tileM, v = -z / tileM', driftMps: record.waves.driftMps,
      levels: bodies.colour.length, cellM: BAY_CELL_M, region: BAY_REGION, rectangles, triangles: rectangles * 2,
      roughness: record.water.roughNear, specular: BAY_SPECULAR, lightMax: WAVE_LIGHT_MAX,
      sky: { image: BAY_SKY_IMAGE, sha256: record.sky.sha256, scale: record.sky.scale },
      ...(surfView ? { surf: surfView } : {}),
      ...(wakesView ? { wakes: wakesView } : {}),
    },
  };
}

/** The committed record and pictures, checked against each other; null when there is none. */
export function readBay() {
  if (!existsSync(BAY_FILE)) return null;
  const record = JSON.parse(readFileSync(BAY_FILE, 'utf8'));
  const normal = readFileSync(new URL(record.waves.normal, BAY_DIR)), light = readFileSync(new URL(record.waves.light, BAY_DIR));
  const sky = readFileSync(new URL(record.sky.file, SKY_DIR));
  if (sha(normal) !== record.waves.sha256.normal || sha(light) !== record.waves.sha256.light) throw new Error(`bay: the wave pictures are not the ones bay.json names (run node ${TOOL})`);
  if (sha(sky) !== record.sky.sha256) throw new Error(`bay: ${record.sky.file} is not the picture bay.json names (run node ${TOOL})`);
  const surf = (record.surf?.pictures ?? []).map((name, k) => {
    const bytes = readFileSync(new URL(name, BAY_DIR));
    if (sha(bytes) !== record.surf.sha256[k]) throw new Error(`bay: ${name} is not the picture bay.json names (run node ${TOOL})`);
    return bytes;
  });
  const wakes = (record.wakes?.pictures ?? []).map((name, k) => {
    const bytes = readFileSync(new URL(name, BAY_DIR));
    if (sha(bytes) !== record.wakes.sha256[k]) throw new Error(`bay: ${name} is not the picture bay.json names (run node ${TOOL})`);
    return bytes;
  });
  return { record, normal, light, sky, surf, wakes };
}

/** Why the committed bay is stale, or null when it is what the game's water and sky make now. */
export function bayStale() {
  let got;
  try { got = readBay(); } catch (e) { return e.message; }
  if (!got) return 'no bay.json yet';
  if (got.record.format !== BAY_FORMAT || got.record.formatVersion !== BAY_FORMAT_VERSION) return 'another format';
  const missing = missingGameLines();
  if (missing.length) return `the game's water changed: ${missing[0]}`;
  const now = bayInputs();
  const changed = Object.keys({ ...now, ...got.record.inputs }).filter((k) => now[k] !== got.record.inputs[k]);
  if (changed.length) return `changed since: ${changed.slice(0, 6).join(', ')}${changed.length > 6 ? ` and ${changed.length - 6} more` : ''}`;
  return null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = bayStale();
    if (why) { console.error(`The bay's pictures are stale (${why}): run node ${TOOL}`); process.exit(1); }
    console.log(`The bay's pictures are up to date (${WAVES_PICTURE}, ${WAVE_LIGHT_PICTURE}, ${BAY_SKY_PICTURE})`);
  } else {
    const { record, normalBytes, lightBytes, skyBytes, surfFiles, wakeFiles } = await makeBay();
    mkdirSync(BAY_DIR, { recursive: true });
    writeFileSync(new URL(WAVES_PICTURE, BAY_DIR), normalBytes);
    writeFileSync(new URL(WAVE_LIGHT_PICTURE, BAY_DIR), lightBytes);
    for (const f of [...surfFiles, ...wakeFiles]) writeFileSync(new URL(f.name, BAY_DIR), f.bytes);
    writeFileSync(new URL(BAY_SKY_PICTURE, SKY_DIR), skyBytes);
    writeFileSync(BAY_FILE, JSON.stringify(record, null, 1) + '\n');
    const mb = (b) => (b.length / 1e6).toFixed(2);
    console.log(`wrote ${WAVES_PICTURE} (${mb(normalBytes)} MB), ${WAVE_LIGHT_PICTURE} (${mb(lightBytes)} MB), ${BAY_SKY_PICTURE} (${mb(skyBytes)} MB) and bay.json in ${record.capturedWith.seconds} s`);
    console.log(`waves: mean tilt ${record.waves.meanTiltDeg} deg, most ${record.waves.mostTiltDeg} deg, light ${record.waves.lightRange}; drift ${record.waves.driftMps} m/s`);
    console.log(`surf: ${record.surf.squares.length} squares in ${record.surf.cols} x ${record.surf.rows} cells, ${record.surf.width} x ${record.surf.height} px, ${surfFiles.map((f) => mb(f.bytes)).join(' + ')} MB; foam light ${record.surf.foamLight}`);
    console.log(`wakes: ${record.wakes.shapes.length} shapes in ${record.wakes.cols} x ${record.wakes.rows} cells, ${record.wakes.width} x ${record.wakes.height} px, ${wakeFiles.map((f) => mb(f.bytes)).join(' + ')} MB; noise ${record.wakes.noise}`);
    console.log(`body: ${record.body.colours.length} levels over ${record.body.squares} squares (${record.body.distinct} colours) in ${record.body.rectangles} rectangles; miss mean ${record.body.meanMiss}, most ${record.body.mostMiss} levels of 255; far ${record.body.far}`);
  }
}
