// The web game's scanned road and pavement surfaces, as its shaders lay them. The game's city tiles
// (waterfront/city.js loadSurfaceTextures, src/render/surface-textures.ts) put a 1K asphalt scan
// (albedo, normal and occlusion-roughness-metal pictures, public/textures/surfaces/) on every road,
// freeway and junction patch, in world metres (`vFcWorld.xz / fcSurfaceRepeatM`, 3 m a repeat), on
// top of the road's own colour: the albedo divided by the scan's measured mean, held to 0.25..2 and
// mixed in at 0.85, the normal's slope at the scan's strength, the roughness from the scan held to
// 0.54..0.98, a little metal, and the scan's occlusion at 0.4 on the light the sky gives. The
// RealityKit material has no shader to do that per pixel, so the pictures are made here as the
// shader would read them on a road it lays the scan on in full (the weight 1 of every road colour
// in this slice but one, export-scene.mjs), and the road's own colour stays the material's tint:
//
//   colour: the shader's factor `mix(1, clamp(albedo / mean, .25, 2), .85)`, halved (it reaches
//           1.85; the material's tint is the road colour doubled), sRGB-encoded as RealityKit reads
//           a colour picture
//   normal: the scan's normal with its slope scaled and its height held at least 0.2, as NORMAL
//           does; the game's frame is (world +x, world +z, up) for (red, green, blue), the app's road
//           uvs are (x, -z) / 3 m so the tangent frame is (+x, -z, up): green is turned over
//   orm:    occlusion `mix(1, r, .4)`, roughness `clamp(g, .54, .98)`, metal `min(b, .05)`, raw
//
// The pale ground (pavements, plazas, the promenade) takes the 1K concrete scan the same way (1.8 m
// a repeat), each 1.5 by 2.0 m slab of the ground shader's running bond reading its own patch of it,
// with the slabs' joints, tones and a fine grain (src/render/materials.ts): `pavingPictures` bakes
// that over a window of 4 by 4 slabs that repeats (PAVING), for the two shares of paving the slice's
// ground colours take (GROUND_LEVELS).
//
// The sidewalks and kerbs take neither: the game draws its strips (roadside.js createCurbView) in
// harbor-grade/concrete.js's poured concrete, a shader with no picture but Marina Blvd's scan. Its
// saw-cut slabs, joints, per-slab pours, cracks and grain are baked over windows that repeat along a
// strip (SIDEWALKS, `sidewalkPictures`): the ordinary walk's, Marina Blvd's wide walk with the
// concrete scan scored into flags over it, and the Ferry Building forecourt's. Market St's brick
// walk is the game's own paver picture (SIDEWALK_BRICK, `brickPictures`: its bytes, and its relief).
//
// Each picture's rows run as the game uploads the scan (`createImageBitmap(..., { imageOrientation:
// "flipY" })` with `flipY = false`: row 0 is v = 0, z = 0 metres), which is how the app's uvs, with
// their origin at the bottom left and v = -z / 3, read a PNG's rows from the top. The scans are
// decoded in Chromium as the game decodes them; the pictures are committed in
// visionos/FogCityVision/Resources/SurfaceScans with a record (surface-scans.json) of what made
// them, and `--check` holds them to it without a browser.
//
//   node visionos/tools/capture-surface-scans.mjs           decode and write the pictures and the record
//   node visionos/tools/capture-surface-scans.mjs --check   exit 1 if the game's scans or its shader changed since, or a picture did
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
export const SCANS_DIR = new URL('visionos/FogCityVision/Resources/SurfaceScans/', root);
export const SCANS_FILE = new URL('surface-scans.json', SCANS_DIR);
export const SCANS_FORMAT = 'fog-city-vision-surface-scans';
/** 2: the sidewalks' poured concrete (`sidewalk`); 3: Market St's brick (`sidewalk.brick`). */
export const SCANS_FORMAT_VERSION = 3;
export const SURFACE_SOURCE = 'src/render/surface-textures.ts';
const TOOL = 'visionos/tools/capture-surface-scans.mjs';
/** The scans the app lays as the game does: the road's asphalt and the pale ground's concrete. */
export const SCANS_CARRIED = Object.freeze(['asphalt', 'concrete']);
/**
 * The ground's paving, baked over a window of the game's running bond that repeats: 4 slabs of
 * 1.5 m across by 4 rows of 2.0 m (materials.ts `fcP / vec2( 1.5, 2.0 )`, every other row half a
 * slab on), 6 m by 8 m, at 7.8 mm a pixel. Each slab reads its own patch of the scan, turned half
 * the time, as the game's does, from the game's own hash of its id; the slab at the window's edge
 * runs on across it. The game's slabs do not repeat; these repeat every 6 by 8 m.
 */
export const PAVING = Object.freeze({ slabM: [1.5, 2.0], slabs: [4, 4], width: 768, height: 1024, samples: 3 });
/**
 * The two shares of paving the slice's pale ground colours take (materials.ts `fcPaved`, from the
 * colour's spread; all take the whole scan, its weight from the chroma after the warm cast): its
 * pavements (0.91 to 0.96) and its olive verges (0.69 to 0.72). export-scene.mjs lays the nearer
 * on each ground colour and stops if one is more than 0.05 off.
 */
export const GROUND_LEVELS = Object.freeze([
  Object.freeze({ id: 'paved', paved: 0.94, weight: 1 }),
  Object.freeze({ id: 'verge', paved: 0.7, weight: 1 }),
]);
/** The colour picture holds the shader's factor over this (it reaches 1.85); the tint takes it back. */
export const COLOUR_SCALE = 2;
/** The game's scan files (surface-textures.ts: `${SURFACE_TEXTURE_ROOT}${kind}_${channel}.webp`). */
export const scanFile = (kind, channel) => `public/textures/surfaces/${kind}_${channel}.webp`;
const CHANNELS = ['albedo', 'normal', 'orm'];

const sha = (data) => createHash('sha256').update(data).digest('hex');
const readText = (path) => readFileSync(new URL(path, root), 'utf8');

/** The game's own numbers for each scan, read from its SCANS table: { kind: { sizeM, mean, strength } }. */
export function surfaceScanSpecs() {
  const text = readText(SURFACE_SOURCE);
  const out = {};
  for (const m of text.matchAll(/^\s*(\w+): \{ sizeM: ([\d.]+), mean: \[([\d., ]+)\], strength: ([\d.]+) \},$/gm))
    out[m[1]] = { sizeM: Number(m[2]), mean: m[3].split(',').map(Number), strength: Number(m[4]) };
  for (const kind of SCANS_CARRIED) if (!out[kind] || out[kind].mean.length !== 3) throw new Error(`${SURFACE_SOURCE}: no SCANS entry for ${kind}`);
  return out;
}

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The warm cast the game gives neutral pavement (materials.ts: `mix( vec3( 1.0 ), vec3( 1.045, 1.005, 0.94 ), fcPaved )`). */
export const warmPaving = (paved) => [1 + 0.045 * paved, 1 + 0.005 * paved, 1 - 0.06 * paved];
/**
 * How much of the game's paving and of its concrete scan a ground of this linear colour takes
 * (materials.ts patchGrainShader's ground: `fcPaved = 1 - smoothstep( 0.035, 0.12, fcRange )`;
 * surface-textures.ts colour("concrete"), on the colour after the warm cast: `( 1 - smoothstep(
 * 0.27, 0.46, chroma ) ) * smoothstep( 0.10, 0.22, max )`, on level ground above the water line).
 */
export function groundShares(rgb) {
  const max0 = Math.max(...rgb), min0 = Math.min(...rgb);
  const paved = 1 - smoothstep(0.035, 0.12, max0 - min0);
  const warm = warmPaving(paved), c = rgb.map((v, k) => v * warm[k]);
  const max = Math.max(...c), min = Math.min(...c), chroma = (max - min) / Math.max(max, 0.001);
  return { paved, weight: (1 - smoothstep(0.27, 0.46, chroma)) * smoothstep(0.1, 0.22, max) };
}
/**
 * How much of the asphalt scan the game lays on a road of this linear colour, on a level road above
 * the water line (surface-textures.ts colour("asphalt"): `smoothstep(.65, .95, up) * smoothstep(-.2,
 * .45, y) * (1 - smoothstep(.12, .2, max)) * (1 - smoothstep(.23, .42, chroma))`).
 */
export function asphaltWeight(rgb) {
  const max = Math.max(rgb[0], rgb[1], rgb[2]), min = Math.min(rgb[0], rgb[1], rgb[2]);
  const chroma = (max - min) / Math.max(max, 0.001);
  return (1 - smoothstep(0.12, 0.2, max)) * (1 - smoothstep(0.23, 0.42, chroma));
}

/** What the pictures are made from: the game's scans and shader, and this tool. */
export function scanInputs() {
  return {
    [SURFACE_SOURCE]: sha(readText(SURFACE_SOURCE)),
    [SIDEWALK_SOURCE]: sha(readText(SIDEWALK_SOURCE)),
    [SIDEWALK_BRICK.file]: sha(readFileSync(new URL(SIDEWALK_BRICK.file, root))),
    ...Object.fromEntries(SCANS_CARRIED.flatMap((kind) => CHANNELS.map((ch) => [scanFile(kind, ch), sha(readFileSync(new URL(scanFile(kind, ch), root)))]))),
    [TOOL]: sha(readText(TOOL)),
  };
}

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));

/**
 * The three pictures from the decoded scan (RGBA rows as the game uploads them), as the shader reads
 * them where it lays the scan in full: { colour (RGB, sRGB), normal (RGB), orm (RGB), stats }.
 */
export function scanPictures({ albedo, normal, orm, width, height }, spec) {
  const n = width * height;
  const colour = new Uint8Array(n * 3), nrm = new Uint8Array(n * 3), rm = new Uint8Array(n * 3);
  let factorSum = 0, factorMax = 0, clampedLow = 0, clampedHigh = 0;
  const weight = 1;
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      // (`clamp( textureGrad( fcSurfaceAlbedo, ... ).rgb / fcSurfaceMean, vec3( 0.25 ), vec3( 2.0 ) )`: the albedo is sampled
      // through an sRGB texture, so as linear light)
      const rel = toLinear(albedo[i * 4 + k] / 255) / spec.mean[k];
      if (rel < 0.25) clampedLow++; else if (rel > 2) clampedHigh++;
      // (`diffuseColor.rgb *= mix( vec3( 1.0 ), fcSurfaceRelative, fcSurfaceWeight * 0.85 )`)
      const factor = 1 + (Math.min(2, Math.max(0.25, rel)) - 1) * weight * 0.85;
      factorSum += factor; factorMax = Math.max(factorMax, factor);
      colour[i * 3 + k] = byte(toSrgb(factor / COLOUR_SCALE));
    }
    // (`fcSurfaceN = texture.xyz * 2.0 - 1.0; fcSurfaceN.xy *= fcSurfaceNormalStrength * fcSurfaceWeight * fcSurfaceFlip;
    // normal = normalize( fcSurfaceT * fcSurfaceN.x + fcSurfaceB * fcSurfaceN.y + normal * max( fcSurfaceN.z, 0.2 ) )`, the
    // asphalt's flip 1; T world +x, B world +z, the app's frame +x, -z)
    const x = (normal[i * 4] / 255 * 2 - 1) * spec.strength * weight;
    const y = (normal[i * 4 + 1] / 255 * 2 - 1) * spec.strength * weight;
    const z = Math.max(normal[i * 4 + 2] / 255 * 2 - 1, 0.2);
    const l = Math.hypot(x, y, z);
    nrm[i * 3] = byte((x / l + 1) / 2); nrm[i * 3 + 1] = byte((-y / l + 1) / 2); nrm[i * 3 + 2] = byte((z / l + 1) / 2);
    // (`fcSurfaceAo = mix( 1.0, fcSurfaceData.r, fcSurfaceWeight * 0.4 )`, `clamp( fcSurfaceData.g, 0.54, 0.98 )`,
    // `min( fcSurfaceData.b, 0.05 )`; the ORM picture is raw, not sRGB)
    const r = orm[i * 4] / 255, g = orm[i * 4 + 1] / 255, b = orm[i * 4 + 2] / 255;
    rm[i * 3] = byte(1 + (r - 1) * weight * 0.4); rm[i * 3 + 1] = byte(Math.min(0.98, Math.max(0.54, g))); rm[i * 3 + 2] = byte(Math.min(b, 0.05));
  }
  return {
    colour, normal: nrm, orm: rm,
    stats: { meanFactor: Number((factorSum / (n * 3)).toFixed(4)), maxFactor: Number(factorMax.toFixed(4)), clampedLow, clampedHigh },
  };
}

// GLSL's float arithmetic, as the game's hashes run on the GPU (each step rounded to a float).
const f = Math.fround;
const fract = (x) => f(x - Math.floor(x));
/** materials.ts GRAIN_PARS fcRand. */
function fcRand(px, py) {
  let x = fract(f(px * f(123.34))), y = fract(f(py * f(456.21)));
  const d = f(f(x * f(x + f(45.32))) + f(y * f(y + f(45.32))));
  x = f(x + d); y = f(y + d);
  return fract(f(x * y));
}
/** materials.ts GRAIN_PARS fcN, on a lattice that wraps every `wrap` cells (the window's own repeat). */
function fcN(x, y, wrapX, wrapY) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const r = (i, j) => fcRand(((ix + i) % wrapX + wrapX) % wrapX, ((iy + j) % wrapY + wrapY) % wrapY);
  const a = r(0, 0), b = r(1, 0), c = r(0, 1), d = r(1, 1);
  return a + (b - a) * ux + (c - a) * uy * (1 - ux) + (d - b) * uy * ux;
}
/** surface-textures.ts colour("concrete"): a slab's patch offset `fract( sin( vec2( dot( id, ... ) ) ) * 43758.5453 )`. */
function slabOffset(idx, idy) {
  const a = f(f(idx * f(127.1)) + f(idy * f(311.7))), b = f(f(idx * f(269.5)) + f(idy * f(183.3)));
  return [fract(f(f(Math.sin(a)) * f(43758.5453))), fract(f(f(Math.sin(b)) * f(43758.5453)))];
}
/**
 * A scan picture's texel, bilinear and wrapped, at (u, v) with rows as the game uploads them (row 0
 * at v = 0); `value(byte, channel)` reads a texel as the GPU does before it filters (an sRGB
 * picture's as linear light).
 */
function sampler(rgba, width, height, value = (b) => b / 255) {
  const values = new Float32Array(width * height * 3);
  for (let i = 0; i < width * height; i++) for (let k = 0; k < 3; k++) values[i * 3 + k] = value(rgba[i * 4 + k], k);
  return (u, v, k) => {
    const x = u * width - 0.5, y = v * height - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), tx = x - x0, ty = y - y0;
    const at = (i, j) => values[((((y0 + j) % height) + height) % height * width + (((x0 + i) % width) + width) % width) * 3 + k];
    return (at(0, 0) * (1 - tx) + at(1, 0) * tx) * (1 - ty) + (at(0, 1) * (1 - tx) + at(1, 1) * tx) * ty;
  };
}

/**
 * The ground's paving over the PAVING window, as the game's ground shader and the concrete scan
 * lay it on a ground taking `paved` of the paving and `weight` of the scan: { colour (RGB, sRGB),
 * normal (RGB), orm (RGB), stats }. Column q is x = (q + .5) * 6 m / width, row p is z = (p + .5)
 * * 8 m / height, so the app's uvs (x / 6, -z / 8) read a PNG's rows from the top as the asphalt's do.
 * Per pixel, PAVING.samples squared samples are averaged (the game filters the scan and the joints by
 * the pixel's footprint; the picture's mips take over from there).
 *
 *   colour: `diffuse *= 1 + paved * ( slabTone - joint * .12 ) + fcFine * .065` (materials.ts, the
 *           joints and tone at full sight, fcFine on a lattice wrapping with the window) times the
 *           concrete scan's factor (as the asphalt's), over COLOUR_SCALE; the warm cast and the
 *           ground's colour are the tint
 *   normal: the scan's normal (turned with its slab), then `fcReliefNormal` of `paved * ( fcFine *
 *           .0007 - joint * .003 )` m of relief, in the app's frame (+x, -z, up)
 *   orm:    the scan's, as the asphalt's
 */
export function pavingPictures({ albedo, normal, orm, width: W, height: H }, spec, { paved, weight }, window = PAVING) {
  const { slabM: [SX, SZ], slabs: [NX, NZ], width, height, samples: S } = window;
  const spanX = SX * NX, spanZ = SZ * NZ, px = spanX / width, pz = spanZ / height;
  const fineX = Math.round(spanX * 48), fineZ = Math.round(spanZ * 48);
  if (Math.abs(fineX - spanX * 48) > 1e-9 || Math.abs(fineZ - spanZ * 48) > 1e-9 || NZ % 2) throw new Error('the paving window must hold whole fine cells and an even count of rows');
  const albedoAt = sampler(albedo, W, H, (b) => toLinear(b / 255)), normalAt = sampler(normal, W, H), ormAt = sampler(orm, W, H);
  const out = { colour: new Uint8Array(width * height * 3), normal: new Uint8Array(width * height * 3), orm: new Uint8Array(width * height * 3) };
  // (the relief's height at a point, for its slope: joints and fine grain)
  const jointAt = (x, z) => {
    const sy = z / SZ, sx = x / SX + ((Math.floor(sy) % 2) + 2) % 2 * 0.5;
    const ex = Math.min(sx - Math.floor(sx), 1 - (sx - Math.floor(sx))), ey = Math.min(sy - Math.floor(sy), 1 - (sy - Math.floor(sy)));
    // (`1 - smoothstep( 0.002, 0.004 + sa.x, se.x ) * smoothstep( 0.002, 0.004 + sa.y, se.y )`, sa: the sample's own footprint, which the averaging gives)
    return 1 - smoothstep(0.002, 0.004, ex) * smoothstep(0.002, 0.004, ey);
  };
  const fineAt = (x, z) => fcN(x * 48, z * 48, fineX, fineZ) - 0.5;
  const reliefAt = (x, z) => paved * (fineAt(x, z) * 0.0007 - jointAt(x, z) * 0.003);
  let factorMax = 0, factorSum = 0;
  for (let p = 0; p < height; p++) for (let q = 0; q < width; q++) {
    const c = [0, 0, 0], n = [0, 0, 0], r = [0, 0, 0];
    for (let a = 0; a < S; a++) for (let b = 0; b < S; b++) {
      const x = (q + (b + 0.5) / S) * px, z = (p + (a + 0.5) / S) * pz;
      // the slab and its patch (surface-textures.ts: `fcSlab = vFcWorld.xz / vec2( 1.5, 2.0 ); fcSlab.x += mod( floor(
      // fcSlab.y ), 2.0 ) * 0.5;`), the one at the window's right edge running on into its left
      const sy = z / SZ, row = Math.floor(sy);
      let sx = x / SX + (row % 2) * 0.5, wx = x;
      if (sx < 1 && row % 2) { sx += NX; wx += spanX; }
      const id = [Math.floor(sx), row], off = slabOffset(id[0], id[1]);
      const flip = off[0] > 0.5 ? -1 : 1;
      const u = (wx / spec.sizeM) * flip + off[0] * 7, v = (z / spec.sizeM) * flip + off[1] * 7;
      // the scan's factor (`clamp( albedo / mean, .25, 2 )` mixed at `.85 * weight`)
      const scan = [0, 1, 2].map((k) => 1 + (Math.min(2, Math.max(0.25, albedoAt(u, v, k) / spec.mean[k])) - 1) * weight * 0.85);
      // the paving (materials.ts): the slab's tone, its joints, the fine grain
      const tone = (fcRand(id[0], id[1]) - 0.5) * 0.07;
      const joint = jointAt(x, z), fine = fineAt(x, z);
      const paving = 1 + paved * (tone - joint * 0.12) + fine * 0.065;
      for (let k = 0; k < 3; k++) { c[k] += scan[k] * paving; factorSum += scan[k] * paving; factorMax = Math.max(factorMax, scan[k] * paving); }
      // the scan's normal, turned with its patch, in the game's frame (x, z across, y up)
      const nx = (normalAt(u, v, 0) * 2 - 1) * spec.strength * weight * flip, nz = (normalAt(u, v, 1) * 2 - 1) * spec.strength * weight * flip;
      const ny = Math.max(normalAt(u, v, 2) * 2 - 1, 0.2), l = Math.hypot(nx, ny, nz);
      // the relief's slope (fcReliefNormal: the normal less the height's gradient across the surface)
      const e = Math.min(px, pz) / S;
      const gx = (reliefAt(x + e, z) - reliefAt(x - e, z)) / (2 * e), gz = (reliefAt(x, z + e) - reliefAt(x, z - e)) / (2 * e);
      const m = [nx / l - gx, ny / l, nz / l - gz], lm = Math.hypot(...m);
      for (let k = 0; k < 3; k++) n[k] += m[k] / lm;
      r[0] += 1 + (ormAt(u, v, 0) - 1) * weight * 0.4; r[1] += Math.min(0.98, Math.max(0.54, ormAt(u, v, 1))); r[2] += Math.min(ormAt(u, v, 2), 0.05);
    }
    const i = (p * width + q) * 3, ss = S * S;
    for (let k = 0; k < 3; k++) out.colour[i + k] = byte(toSrgb(c[k] / ss / COLOUR_SCALE));
    const ln = Math.hypot(n[0], n[1], n[2]);
    // (the app's frame: red along +x, green along -z, blue up)
    out.normal[i] = byte((n[0] / ln + 1) / 2); out.normal[i + 1] = byte((-n[2] / ln + 1) / 2); out.normal[i + 2] = byte((n[1] / ln + 1) / 2);
    for (let k = 0; k < 3; k++) out.orm[i + k] = byte(r[k] / ss);
  }
  return { ...out, stats: { meanFactor: Number((factorSum / (width * height * S * S * 3)).toFixed(4)), maxFactor: Number(factorMax.toFixed(4)) } };
}

// The sidewalks and kerbs. The game draws its route's and side streets' strips (roadside.js
// createCurbView) in harbor-grade/concrete.js's poured concrete: CONCRETE_SRGB.deck times the
// shader's hgConcrete (the strips' vertex colours are not read). Its pattern runs in the strip's own
// metres (`slab`: along the street, across from the kerb line) and in world metres (`local`).
/** The game's poured concrete (its shader, `hgConcrete`, and its Marina Blvd branch). */
export const SIDEWALK_SOURCE = 'waterfront/harbor-grade/concrete.js';
/**
 * The windows baked, each repeating along a strip: the ordinary sidewalk (`part` 0: slabs 1.83 m
 * along by 2.44 m across, their first joint 0.5 m in from the kerb line), 20 slabs (36.6 m) at 7.5
 * mm a pixel, across 0.05 m inside the kerb line to 0.1 m past the strip's 2.35 m; and Marina Blvd's
 * 6.25 m walk (`part` -3: wide panels 3.65 by 3.05 m, the concrete scan scored into 1.52 m flags
 * over them), 10 panels and 24 flags (36.5 m: a flag 1.5208 m) at 1 cm; and the Ferry Building
 * forecourt's strips (`part` -5, street-fixes/forecourt.mjs FERRY_PAVING: the ordinary slabs, each
 * slab's pour changing at its own joints, the concrete scan over them at 2.85 m), 10 slabs (18.3 m)
 * at 1 cm.
 */
export const SIDEWALKS = Object.freeze({
  deck: Object.freeze({ part: 0, slabM: [1.83, 2.44], slabs: 20, across: [-0.05, 2.45], width: 4880, height: 334, samples: 2 }),
  marina: Object.freeze({ part: -3, slabM: [3.65, 3.05], slabs: 10, flags: 24, scanM: 3.4, wearM: 6.8, across: [-0.05, 6.35], width: 3650, height: 640, samples: 2 }),
  ferry: Object.freeze({ part: -5, slabM: [1.83, 2.44], slabs: 10, scanM: 2.85, wearM: 7.1, across: [-0.05, 2.45], width: 1830, height: 250, samples: 2 }),
});

/**
 * Market St's brick walk (`part` -1, city-surfaces/neighborhoods.mjs sidewalkFinish): roadside.js
 * loads pier39/plaza-pavers.webp (sRGB, repeating) and concrete.js lays it where the strip is more
 * than 0.22 m in from the kerb line, in world metres (`texture2D( uSidewalkBrick, vHgLocal.xz / 3.2
 * )`: the material's origin is whole repeats off the city's), as the colour itself times (.62, .42,
 * .36) dry, its height `.004 * dot( paver, vec3( .3, .59, .11 ) )` and roughness .93; the 0.22 m
 * by the kerb is the ordinary pour (the deck window). (While the texture gate holds the picture back
 * its alpha is 0 and the game shows the paver's mean colour, `mix( vec3( .367, .231, .129 ), bond.rgb,
 * bond.a )`: the app's picture is always there, so the picture's own colour.)
 */
export const SIDEWALK_BRICK = Object.freeze({ file: 'waterfront/pier39/plaza-pavers.webp', part: -1, sizeM: 3.2, tint: Object.freeze([0.62, 0.42, 0.36]), heightM: 0.004, luma: Object.freeze([0.3, 0.59, 0.11]), roughness: 0.93, kerbBandM: 0.22, normalEvery: 2 });

/**
 * The brick's pictures from the decoded paver (RGBA rows as the game uploads them, row 0 at the
 * picture's v = 0): { colour (RGB: the paver's own bytes), normal (RGB), stats }. Laid at uvs (x,
 * -z) / 3.2 m, as the ground's paving, so the rows run as the game's; the normal is concrete.js
 * hgBump's `dHdxy * 2.0` from the height's slope between texels (wrapping, as the paver repeats),
 * in the app's frame (red along +x, green along -z, blue up), at half the paver's size
 * (`normalEvery` 2: the height averaged over 2 by 2 texels, 3.1 mm; the game takes its slope at
 * the screen's pixel, which is about that from the cab's seat to the walk).
 */
export function brickPictures({ rgba, width, height }, brick = SIDEWALK_BRICK) {
  const n = width * height, colour = new Uint8Array(n * 3), h = new Float64Array(n);
  const sum = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    let l = 0;
    for (let k = 0; k < 3; k++) { colour[i * 3 + k] = rgba[i * 4 + k]; const lin = toLinear(rgba[i * 4 + k] / 255); l += brick.luma[k] * lin; sum[k] += lin * brick.tint[k]; }
    h[i] = brick.heightM * l;
  }
  const E = brick.normalEvery, nw = width / E, nh = height / E;
  if (!Number.isInteger(nw) || !Number.isInteger(nh)) throw new Error(`the paver's ${width} x ${height} does not halve`);
  const hn = new Float64Array(nw * nh);
  for (let p = 0; p < nh; p++) for (let q = 0; q < nw; q++) {
    let t = 0;
    for (let i = 0; i < E; i++) for (let j = 0; j < E; j++) t += h[(p * E + i) * width + q * E + j];
    hn[p * nw + q] = t / (E * E);
  }
  const normal = new Uint8Array(nw * nh * 3);
  const px = brick.sizeM / nw, pz = brick.sizeM / nh, at = (p, q) => hn[((p + nh) % nh) * nw + ((q + nw) % nw)];
  let steep = 0;
  for (let p = 0; p < nh; p++) for (let q = 0; q < nw; q++) {
    const gx = (at(p, q + 1) - at(p, q - 1)) / (2 * px), gz = (at(p + 1, q) - at(p - 1, q)) / (2 * pz);
    // (the world normal (-2 dh/dx, 1, -2 dh/dz): red its x, green its -z)
    const m = [-2 * gx, 2 * gz, 1], l = Math.hypot(...m), o = (p * nw + q) * 3;
    steep = Math.max(steep, Math.hypot(m[0], m[1]));
    for (let k = 0; k < 3; k++) normal[o + k] = byte((m[k] / l + 1) / 2);
  }
  return { colour, normal, normalSize: [nw, nh], stats: { meanColour: sum.map((v) => Number((v / n).toFixed(4))), maxSlope: Number(steep.toFixed(4)) } };
}

/** concrete.js hgHash, which is materials.ts's fcRand line for line. */
const hgHash = fcRand;
/** concrete.js hgHash1: `fract( sin( n * 12.9898 ) * 43758.5453 )`. */
const hgHash1 = (n) => fract(f(f(Math.sin(f(n * f(12.9898)))) * f(43758.5453)));
/** concrete.js hgNoise, its lattice wrapping every `wrap` cells along x when `wrap` is given. */
function hgNoise(x, y, wrap = 0) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const i0 = wrap ? ((ix % wrap) + wrap) % wrap : ix, i1 = wrap ? (i0 + 1) % wrap : ix + 1;
  const a = hgHash(i0, iy), b = hgHash(i1, iy), c = hgHash(i0, iy + 1), d = hgHash(i1, iy + 1);
  const lo = a + (b - a) * ux, hi = c + (d - c) * ux;
  return lo + (hi - lo) * uy;
}
/** hgNoise on a lattice that wraps every `wx` cells along x and `wy` along y (the grain's turned lattice, below). */
function hgNoise2(x, y, wx, wy) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const i0 = ((ix % wx) + wx) % wx, i1 = (i0 + 1) % wx, j0 = ((iy % wy) + wy) % wy, j1 = (j0 + 1) % wy;
  const a = hgHash(i0, j0), b = hgHash(i1, j0), c = hgHash(i0, j1), d = hgHash(i1, j1);
  const lo = a + (b - a) * ux, hi = c + (d - c) * ux;
  return lo + (hi - lo) * uy;
}
/** concrete.js grainP: the grain's noise read on the slab's axes turned (`mat2( 0.79, 0.61, -0.61, 0.79 ) * slab`), lest it weave. */
export const GRAIN_TURN = Object.freeze([0.79, 0.61]);
/** concrete.js hgFbm (four octaves); wrapping, each octave doubles exactly (the game's 2.03) so it wraps too. */
function hgFbm(x, y, wrap = 0) {
  let s = 0, amp = 0.5;
  for (let i = 0; i < 4; i++) {
    s += amp * hgNoise(x, y, wrap ? wrap * 2 ** i : 0);
    x = x * (wrap ? 2 : 2.03) + 17.1; y = y * 2.03 + 17.1; amp *= 0.5;
  }
  return s;
}
/** concrete.js hgLine: an antialiased dark line of half width w at distance d. */
const hgLine = (d, w, fw) => 1 - smoothstep(w - fw, w + fw, d);
const mix = (a, b, t) => a + (b - a) * t;

/**
 * The sidewalk at (a, y) metres of a strip (along, across) in a window: { tint (RGB), h (m) }, as
 * concrete.js hgConcrete gives a deck (`part` 0 or Marina's -3: no lot, paint, wall, coping or kerb
 * face) at a sample's footprint `fp` m, then roadside.js's Marina Blvd branch for `part` -3. What the
 * game reads in world metres (`local.xz`: its pour mottle, broad wash, warm or cool cast, stains,
 * spots, Marina's wear) is read in the strip's (along, across) here, so it repeats with the window:
 * each such frequency is rounded to whole repeats of the window (`tile`), as are the slabs' own
 * noises; hashes of a slab, joint or flag take its number within the window.
 */
export function sidewalkSampler(win, scan) {
  const [SA, SB] = win.slabM, N = win.slabs, W = SA * N, B0 = 0.5, wide = win.part === -3, ferry = win.part === -5;
  const tile = (freq) => { const L = Math.max(1, Math.round(W * freq)); return { k: L / W, L }; };
  // (the grain on its turned lattice: a step of the window along the strip moves it whole cells along both turned axes)
  const [C, S] = GRAIN_TURN;
  const turned = (freq, swap = false) => {
    const along = swap ? [S, C] : [C, S], Lx = Math.max(1, Math.round(W * along[0] * freq)), Ly = Math.max(1, Math.round(W * along[1] * freq));
    return { kx: Lx / (W * along[0]), ky: Ly / (W * along[1]), Lx, Ly };
  };
  const G = { grit41: turned(41), grit97: turned(97, true), pit: turned(38), dark: turned(150), pale: turned(120) };
  const T = Object.fromEntries(Object.entries({ grit41: 41, grit97: 97, pit: 38, dark: 150, pale: 120, cloud: 0.9, broom: 55, wobB: 0.45,
    mottle: 0.35, mottle2: 2.1, big: 0.045, hue: 0.07, stain: 0.16, spots: 2.3 }).map(([name, freq]) => [name, tile(freq)]));
  const wrapN = (k, n) => ((k % n) + n) % n;
  const FL = wide ? W / win.flags : 0;
  const scanK = wide || ferry ? tile(1 / win.scanM).k : 0, wearK = wide || ferry ? tile(1 / win.wearM).k : 0;
  return (a, y, fp) => {
    const foot = fp, fine = 1 - smoothstep(0.012, 0.05, foot), mid = 1 - smoothstep(0.05, 0.22, foot);
    const tint = [1, 1, 1];
    let h = 0;
    const lx = a, lz = y;
    // pour mottle and fine aggregate, pitting
    const mottle = hgFbm(lx * T.mottle.k, lz * 0.35, T.mottle.L) - 0.5;
    const mottle2 = hgFbm(lx * T.mottle2.k + 7, lz * 2.1 + 7, T.mottle2.L) - 0.5;
    // (concrete.js: `vec2 grainP = mat2( 0.79, 0.61, -0.61, 0.79 ) * slab;` grit at 41 and, its axes swapped, 97; pits at 38)
    const gx = C * a - S * y, gy = S * a + C * y;
    const grit = (hgNoise2(gx * G.grit41.kx, gy * G.grit41.ky, G.grit41.Lx, G.grit41.Ly) - 0.5) * fine + (hgNoise2(gy * G.grit97.kx + 3, gx * G.grit97.ky + 3, G.grit97.Lx, G.grit97.Ly) - 0.5) * fine * 0.6;
    const pit = smoothstep(0.84, 0.95, hgNoise2(gx * G.pit.kx + 17, gy * G.pit.ky + 17, G.pit.Lx, G.pit.Ly)) * fine;
    const grain = (1 + mottle * 0.16 + mottle2 * 0.07 + grit * 0.13) * (1 - pit * 0.12);
    h += grit * 0.0009 - pit * 0.0012;
    // saw-cut slabs: the joints across the walk (jittered, skewed, wobbling, every fifth wider)
    const b = y - B0, kc = Math.floor(a / SA + 0.5);
    let dA = 1e3, kNear = kc, cut = 0, expansion = 0;
    for (let i = -1; i <= 1; i++) {
      const k = kc + i, kw = wrapN(k, N);
      const jitter = (hgHash1(kw) - 0.5) * 0.22, skew = (hgHash1(kw + 7.7) - 0.5) * 0.035;
      const wob = (hgNoise(kw * 3.1, b * 0.6) - 0.5) * 0.025;
      const jointX = k * SA + jitter + b * skew + wob, d = Math.abs(a - jointX);
      if (d < dA) { dA = d; kNear = k; cut = jointX; expansion = kw % 5 < 0.5 ? 1 : 0; }
    }
    // and along it, with the deck's joint 0.5 m in from the kerb line
    const jb = Math.floor(b / SB + 0.5);
    const wobB = (hgNoise(a * T.wobB.k, jb * 5.3, T.wobB.L) - 0.5) * 0.03 + (hgHash1(jb + 91) - 0.5) * 0.08;
    let dB = Math.abs(b - (jb * SB + wobB));
    if (y < 0.6) dB = Math.min(dB, Math.abs(y - 0.5));
    const wA = mix(0.0045, 0.0095, expansion) * (0.75 + hgHash1(wrapN(kNear, N) + 3.3) * 0.5);
    const wB = 0.0042 * (0.75 + hgHash1(jb + 5.5) * 0.5);
    const lineA = hgLine(dA, wA, fp) * mid, lineB = hgLine(dB, wB, fp) * mid;
    const grime = ((1 - smoothstep(0, 0.11, dA)) * (1 - lineA) + (1 - smoothstep(0, 0.09, dB)) * (1 - lineB)) * mid;
    const avgJ = (1 - mid) * (wA / SA + wB / SB) * 3;
    const joints = Math.min(1, Math.max(0, Math.max(lineA * mix(0.42, 0.62, expansion), lineB * 0.36) + avgJ * 0.7));
    // each slab's pour: tint, repairs and soaked slabs, the broad wash and cast, aggregate (the pour
    // keyed by the slab between its own cuts, every window's part under 0.5: `if (part < 0.5) cell =
    // vec2( kNear - step( a, cut ), jb - step( b, jb * SB + wobB ) )`)
    const own = win.part < 0.5;
    const ck = own ? kNear - (cut >= a ? 1 : 0) : kc, cy = own ? jb - (jb * SB + wobB >= b ? 1 : 0) : jb, cx = wrapN(ck, N);
    const s1 = hgHash(cx + 0.31, cy + 0.31), s2 = hgHash(cx + 4.7, cy + 4.7), s3 = hgHash(cx + 8.2, cy + 8.2);
    const slab = [(1 + (s2 - 0.5) * 0.05), (1 + (s3 - 0.5) * 0.02), (1 - (s2 - 0.5) * 0.05)].map((c) => c * (1 + (s1 - 0.5) * 0.14));
    const repair = hgHash(cx + 13.3, cy + 13.3) >= 0.94 ? 1 : 0, soaked = hgHash(cx + 21.7, cy + 21.7) >= 0.95 ? 1 : 0;
    const big = hgFbm(lx * T.big.k + 3, lz * 0.045 + 3, T.big.L) - 0.5, hue = hgFbm(lx * T.hue.k + 41, lz * 0.07 + 41, T.hue.L) - 0.5;
    const dark = smoothstep(0.8, 0.97, hgNoise2(gx * G.dark.kx, gy * G.dark.ky, G.dark.Lx, G.dark.Ly)) * fine, pale = smoothstep(0.86, 0.98, hgNoise2(gx * G.pale.kx + 9, gy * G.pale.ky + 9, G.pale.Lx, G.pale.Ly)) * fine;
    const slabAll = (1 + repair * 0.13) * (1 - soaked * 0.14) * (1 + big * 0.32) * (1 - dark * 0.22) * (1 + pale * 0.16);
    const cast = [1 + hue * 0.08, 1, 1 - hue * 0.08];
    // within a slab: trowel cloud, broom grain, stains, spots, a hairline crack in some
    const cloud = hgFbm(a * T.cloud.k + cx * 3.7, y * 0.9 + cy * 3.7, T.cloud.L) - 0.5;
    const broom = (hgNoise(a * T.broom.k, b * 1.8 + cx, T.broom.L) - 0.5) * fine;
    const stain = smoothstep(0.6, 0.82, hgFbm(lx * T.stain.k + 11, lz * 0.16 + 11, T.stain.L)) * 0.16;
    const spots = smoothstep(0.86, 0.93, hgNoise(lx * T.spots.k + 5, lz * 2.3 + 5, T.spots.L)) * 0.12 * fine;
    let crack = 0;
    if (hgHash(cx + 9.1, cy + 9.1) < 0.16) {
      const ox = ck * SA, oy = cy * SB + B0, ang = f(hgHash(cx + 2.2, cy + 2.2) * f(3.14159));
      const dx = Math.cos(ang), dy = Math.sin(ang), qx = a - ox, qy = y - oy, along = qx * dx + qy * dy;
      const off = qx * -dy + qy * dx + (hgNoise(along * 3, cy) - 0.5) * 0.12;
      const lenMask = 1 - smoothstep(0.3, 0.9, Math.abs(along) / Math.max(SA, SB));
      crack = hgLine(Math.abs(off), 0.0016, fp) * lenMask * mid;
    }
    const within = (1 + cloud * 0.11 + broom * 0.07) * (1 - joints) * (1 - grime * 0.1) * (1 - crack * 0.5) * (1 - stain) * (1 - spots);
    for (let k = 0; k < 3; k++) tint[k] = grain * slab[k] * slabAll * cast[k] * within;
    h += -lineA * mix(0.004, 0.008, expansion) - lineB * 0.004 + broom * 0.0007 + cloud * 0.0006 - crack * 0.0015;
    if (wide) {
      // roadside.js's Marina Blvd branch: the concrete scan in 1.52 m flags, each its own patch and tone
      const flag = Math.floor(a / FL + 0.5), fw = wrapN(flag, win.flags);
      const off = [fract(f(f(Math.sin(f(f(fw * f(127.1)) + f(3.1)))) * f(43758.5453))), fract(f(f(Math.sin(f(f(fw * f(269.5)) + f(7.7)))) * f(43758.5453)))];
      const mJoint = (1 - smoothstep(0.004, 0.004 + 1.5 * fp, Math.abs(a - flag * FL))) * (1 - smoothstep(0.04, 0.12, fp));
      const u = a * scanK + off[0] * 5, v = y / win.scanM + off[1] * 5;
      const sc = [scan(u, v, 0), scan(u, v, 1), scan(u, v, 2)];
      const tone = 0.21 * sc[0] + 0.72 * sc[1] + 0.07 * sc[2];
      const other = scan(lz / win.wearM, lx * wearK, 1);
      const wear = Math.min(1.28, Math.max(0.69, 0.7 + tone * 0.84 + other * 0.2));
      const flagTone = (1 + (off[1] - 0.5) * 0.08) * (1 - mJoint * 0.42);
      [0.93, 0.96, 1].forEach((c, k) => { tint[k] *= flagTone * c * wear; });
      h += -mJoint * 0.003 + (tone - 0.35) * 0.0018;
    }
    if (ferry) {
      // roadside.js's forecourt branch: the concrete scan at 2.85 m, its wear at 7.1 m, the kerb's edge darker
      const sc = [0, 1, 2].map((k) => scan(a * scanK, y / win.scanM, k));
      const tone = 0.21 * sc[0] + 0.72 * sc[1] + 0.07 * sc[2] - 0.35;
      const wear = scan(lz / win.wearM, lx * wearK, 1) - 0.35;
      const curb = 1 - smoothstep(0, 0.18, y);
      const shade = Math.min(1.28, Math.max(0.63, 0.98 + tone * 0.98 + wear * 0.36 - 0.13 * curb));
      [0.92, 0.96, 0.99].forEach((c, k) => { tint[k] *= c * shade; });
      h += tone * 0.0016;
    }
    return { tint, h };
  };
}

/**
 * A sidewalk window's pictures: { colour (RGB, sRGB), normal (RGB), stats }. Column q is a = (q +
 * .5) * span / width metres along, row p is y = across[0] + (p + .5) * (across[1] - across[0]) /
 * height across, so uvs (a / span, -(y - across[0]) / (across[1] - across[0])) read a PNG's rows from
 * the top as the road's do. Per pixel, `samples` squared samples are averaged at their own
 * footprint (the shader's `fwidth`). colour: the shader's tint over COLOUR_SCALE (the deck colour
 * is the material's tint); normal: concrete.js hgBump's `dHdxy * 2.0` from the averaged height's
 * slope between pixels, in the strip's frame (red along, green against the across direction as
 * the uvs' v runs, blue up). `scan` (Marina only): the concrete scan as `sampler` reads it.
 */
export function sidewalkPictures(win, scan = null) {
  const { width, height, samples: S, across: [y0, y1] } = win;
  const span = win.slabM[0] * win.slabs, px = span / width, py = (y1 - y0) / height, fp = Math.min(px, py) / S;
  if ((win.part === -3 || win.part === -5) && !scan) throw new Error('Marina Blvd\'s walk and the forecourt need the concrete scan');
  const at = sidewalkSampler(win, scan);
  const colour = new Uint8Array(width * height * 3), normal = new Uint8Array(width * height * 3), hs = new Float64Array(width * height);
  const sum = [0, 0, 0];
  let max = 0;
  for (let p = 0; p < height; p++) for (let q = 0; q < width; q++) {
    const c = [0, 0, 0];
    let hh = 0;
    for (let i = 0; i < S; i++) for (let j = 0; j < S; j++) {
      const got = at((q + (j + 0.5) / S) * px, y0 + (p + (i + 0.5) / S) * py, fp);
      for (let k = 0; k < 3; k++) c[k] += got.tint[k];
      hh += got.h;
    }
    const o = (p * width + q) * 3;
    for (let k = 0; k < 3; k++) { const v = c[k] / (S * S); sum[k] += v; max = Math.max(max, v); colour[o + k] = byte(toSrgb(Math.min(1, v / COLOUR_SCALE))); }
    hs[p * width + q] = hh / (S * S);
  }
  for (let p = 0; p < height; p++) for (let q = 0; q < width; q++) {
    const hAt = (pp, qq) => hs[Math.min(height - 1, Math.max(0, pp)) * width + ((qq % width) + width) % width];
    const gx = (hAt(p, q + 1) - hAt(p, q - 1)) / (2 * px);
    const gy = (hAt(p + 1, q) - hAt(p - 1, q)) / ((Math.min(height - 1, p + 1) - Math.max(0, p - 1)) * py);
    const n = [-2 * gx, -2 * gy, 1], l = Math.hypot(...n), o = (p * width + q) * 3;
    normal[o] = byte((n[0] / l + 1) / 2); normal[o + 1] = byte((-n[1] / l + 1) / 2); normal[o + 2] = byte((n[2] / l + 1) / 2);
  }
  const n = width * height;
  return { colour, normal, stats: { meanTint: sum.map((v) => Number((v / n).toFixed(4))), maxTint: Number(max.toFixed(4)) } };
}

/** A PNG (8-bit RGB) with each row filtered as it compresses best (Paeth, Sub, Up or none), zlib at level 9. */
export function encodeFilteredPNG(width, height, rgb) {
  const stride = width * 3, raw = Buffer.alloc((stride + 1) * height);
  const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
  const row = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    let best = null, bestType = 0, bestCost = Infinity;
    for (const type of [0, 1, 2, 4]) {
      let cost = 0;
      for (let i = 0; i < stride; i++) {
        const x = rgb[y * stride + i], a = i >= 3 ? rgb[y * stride + i - 3] : 0, b = y > 0 ? rgb[(y - 1) * stride + i] : 0, c = i >= 3 && y > 0 ? rgb[(y - 1) * stride + i - 3] : 0;
        const v = (x - (type === 0 ? 0 : type === 1 ? a : type === 2 ? b : paeth(a, b, c))) & 255;
        row[i] = v; cost += v < 128 ? v : 256 - v;
      }
      if (cost < bestCost) { bestCost = cost; bestType = type; best = Uint8Array.from(row); }
    }
    raw[y * (stride + 1)] = bestType;
    raw.set(best, y * (stride + 1) + 1);
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Runs in the page (no closures: Playwright sends the source). A scan decoded as surface-textures.ts imageTexture decodes it. */
async function pageDecode({ webp }) {
  const bytes = Uint8Array.from(atob(webp), (c) => c.charCodeAt(0));
  const blob = new Blob([bytes], { type: 'image/webp' });
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d', { colorSpace: 'srgb' });
  ctx.drawImage(bitmap, 0, 0);
  const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
  let binary = '';
  for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return { width: bitmap.width, height: bitmap.height, rgba: btoa(binary) };
}

export async function captureSurfaceScans({ log = console.log } = {}) {
  const specs = surfaceScanSpecs();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><html><body></body></html>');
    const files = new Map(), scans = {};
    for (const kind of SCANS_CARRIED) {
      const decoded = {};
      for (const ch of CHANNELS) {
        const got = await page.evaluate(pageDecode, { webp: readFileSync(new URL(scanFile(kind, ch), root)).toString('base64') });
        // (surface-textures.ts: "Surface scan must be 1024 by 1024 pixels")
        if (got.width !== 1024 || got.height !== 1024) throw new Error(`${scanFile(kind, ch)}: ${got.width} x ${got.height}, the game takes 1024 x 1024`);
        decoded[ch] = Buffer.from(got.rgba, 'base64');
        decoded.width = got.width; decoded.height = got.height;
      }
      const keep = (ch, width, height, rgb) => {
        const png = encodeFilteredPNG(width, height, rgb);
        const name = `${kind}-${ch}.png`;
        files.set(name, png);
        scans[kind].files[ch] = { file: name, sha256: sha(png), bytes: png.length };
      };
      if (kind === 'asphalt') {
        // the road: the scan as the shader reads it, 3 m a repeat
        const made = scanPictures(decoded, specs[kind]);
        scans[kind] = { ...specs[kind], weight: 1, colourScale: COLOUR_SCALE, width: decoded.width, height: decoded.height, stats: made.stats, files: {} };
        for (const ch of ['colour', 'normal', 'orm']) keep(ch, decoded.width, decoded.height, made[ch]);
      } else {
        // the pale ground: the paving window at each share of paving (the normal and the scan's
        // roughness from the pavements' share, which most of the ground takes)
        scans[kind] = { ...specs[kind], colourScale: COLOUR_SCALE, window: PAVING, levels: GROUND_LEVELS, width: PAVING.width, height: PAVING.height, stats: {}, files: {} };
        for (const [i, level] of GROUND_LEVELS.entries()) {
          const made = pavingPictures(decoded, specs[kind], level);
          scans[kind].stats[level.id] = made.stats;
          keep(`${level.id}-colour`, PAVING.width, PAVING.height, made.colour);
          if (i === 0) { keep('normal', PAVING.width, PAVING.height, made.normal); keep('orm', PAVING.width, PAVING.height, made.orm); }
        }
        // the sidewalks: concrete.js's poured slabs, and Marina Blvd's walk with the scan in it
        const scan = sampler(decoded.albedo, decoded.width, decoded.height, (b) => toLinear(b / 255));
        scans.sidewalk = { source: SIDEWALK_SOURCE, colourScale: COLOUR_SCALE, windows: SIDEWALKS, stats: {}, files: {} };
        for (const [id, win] of Object.entries(SIDEWALKS)) {
          const made = sidewalkPictures(win, win.part < 0 ? scan : null);
          scans.sidewalk.stats[id] = made.stats;
          for (const ch of ['colour', 'normal']) {
            const png = encodeFilteredPNG(win.width, win.height, made[ch]), name = `sidewalk-${id}-${ch}.png`;
            files.set(name, png);
            scans.sidewalk.files[`${id}-${ch}`] = { file: name, sha256: sha(png), bytes: png.length };
          }
        }
        // Market St's brick: the game's paver picture, decoded as the game's TextureLoader uploads it
        const paver = await page.evaluate(pageDecode, { webp: readFileSync(new URL(SIDEWALK_BRICK.file, root)).toString('base64') });
        const bricks = brickPictures({ rgba: Buffer.from(paver.rgba, 'base64'), width: paver.width, height: paver.height });
        scans.sidewalk.brick = { ...SIDEWALK_BRICK, width: paver.width, height: paver.height, stats: bricks.stats };
        for (const ch of ['colour', 'normal']) {
          const [w, h] = ch === 'colour' ? [paver.width, paver.height] : bricks.normalSize;
          const png = encodeFilteredPNG(w, h, bricks[ch]), name = `sidewalk-brick-${ch}.png`;
          files.set(name, png);
          scans.sidewalk.files[`brick-${ch}`] = { file: name, sha256: sha(png), bytes: png.length };
        }
        log(`sidewalk: ${JSON.stringify(scans.sidewalk.stats)}; pictures ${Object.values(scans.sidewalk.files).map((f) => `${f.file} ${(f.bytes / 1e6).toFixed(2)} MB`).join(', ')}`);
      }
      log(`${kind}: ${JSON.stringify(scans[kind].stats)}; pictures ${Object.values(scans[kind].files).map((f) => `${f.file} ${(f.bytes / 1e6).toFixed(2)} MB`).join(', ')}`);
    }
    const record = {
      format: SCANS_FORMAT, formatVersion: SCANS_FORMAT_VERSION,
      inputs: scanInputs(),
      source: `${SURFACE_SOURCE} loadSurfaceTextures, as waterfront/city.js lays the scans on the city's roads; ${SIDEWALK_SOURCE}, as waterfront/roadside.js draws the sidewalks`,
      scans,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform },
    };
    return { record, files };
  } finally {
    await browser.close();
  }
}

/** The committed record and pictures, checked against each other; null when there is none. */
export function readSurfaceScans() {
  if (!existsSync(SCANS_FILE)) return null;
  const record = JSON.parse(readFileSync(SCANS_FILE, 'utf8'));
  const files = new Map();
  for (const [kind, scan] of Object.entries(record.scans)) {
    for (const [ch, info] of Object.entries(scan.files)) {
      const url = new URL(info.file, SCANS_DIR);
      if (!existsSync(url)) throw new Error(`surface scans: ${info.file} is missing (run node ${TOOL})`);
      const bytes = readFileSync(url);
      if (sha(bytes) !== info.sha256) throw new Error(`surface scans: ${info.file} is not the picture its record names (run node ${TOOL})`);
      files.set(`${kind}/${ch}`, bytes);
    }
  }
  return { record, files };
}

/** Why the committed pictures are stale, or null when they are what the game's scans and shader make now. */
export function surfaceScansStale() {
  let got;
  try { got = readSurfaceScans(); } catch (e) { return e.message; }
  if (!got) return 'no pictures yet';
  if (got.record.format !== SCANS_FORMAT || got.record.formatVersion !== SCANS_FORMAT_VERSION) return 'another format';
  const now = scanInputs();
  const changed = Object.keys({ ...now, ...got.record.inputs }).filter((k) => now[k] !== got.record.inputs[k]);
  if (changed.length) return `changed since the capture: ${changed.join(', ')}`;
  const specs = surfaceScanSpecs();
  for (const kind of SCANS_CARRIED) {
    const s = got.record.scans[kind];
    if (!s) return `no pictures for ${kind}`;
    if (JSON.stringify([s.sizeM, s.mean, s.strength]) !== JSON.stringify([specs[kind].sizeM, specs[kind].mean, specs[kind].strength])) return `${kind}'s numbers changed`;
  }
  if (!got.record.scans.sidewalk?.brick) return 'no sidewalk pictures';
  return null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = surfaceScansStale();
    if (why) { console.error(`The road's surface scans are stale (${why}): run node ${TOOL}`); process.exit(1); }
    console.log(`The road's surface scans are up to date (${SCANS_CARRIED.join(', ')}, and the sidewalks')`);
  } else {
    const started = Date.now();
    const { record, files } = await captureSurfaceScans();
    if (existsSync(SCANS_DIR)) rmSync(SCANS_DIR, { recursive: true });
    mkdirSync(SCANS_DIR, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(new URL(name, SCANS_DIR), bytes);
    writeFileSync(SCANS_FILE, JSON.stringify(record, null, 2) + '\n');
    console.log(`wrote ${files.size} pictures and ${fileURLToPath(SCANS_FILE)} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  }
}
