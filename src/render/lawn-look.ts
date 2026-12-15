// How a mown lawn (src/render/grass.ts: the DataSF lawns, the Ferry Building's front lawn among them) takes
// colour and light. One source for the GLSL and for its plain-number mirror, which the node specs check.
//
//  - Patches: a real lawn is never one green. Three octaves of world-metre value noise (about 17, 6 and 2 m)
//    give damper, darker and bluer ground (a fifth of the lawn), straw-tinted dry spots (a tenth) and a
//    soft mottle of growth. The tint keeps the lawn's mean brightness, so near blades, the turf under them
//    and far turf stay one colour; the blades take the same tint at their roots.
//  - Clumps: the blade scan (landscape/turf-detail.webp: normal x, y and luminance) at three scales. The
//    finest two fade by mip as before; the third, ~2.4 cm texels, keeps tufts and clumps visible to 40 m
//    and more, where the fine scan has averaged to grey. Its slopes, and those of the two finer scales,
//    tilt the normal, so the sun picks the clumps out. The third scale and its relief run where the sun
//    casts shadows (Medium, High, Cinematic); Low keeps the two existing texture reads.
//  - Sun: grass is not a Lambert surface. Down-sun (the sun behind the eye) its blades hide their own
//    shadows and the lawn is lighter (the canopy "hot spot"); looking toward a low sun the blade sides
//    in their own shade face the eye, and the lit blades glow yellow-green with the light they let through.
//    Both scale the sun's diffuse light only, so shade cast on the lawn stays shade. Off at night.
//  - Grazing: seen low across the lawn, blade sides hide the soil and thatch between them, so the finest
//    detail loses contrast and the lawn is a little lighter.
// Cost: ALU only on Low (four value noises, a few dot products); one more texture read of the same 1 MB
// scan on the levels with sun shadows. No new uniforms besides the city's fcNight, no new programs.
// The coastal meadows (landscape/ground.js and blades.js) take the same sun response, weighted by turf cover.
// On the levels with sun shadows the DataSF lawns also take LAWN_SKY (an irrigated green, gentler patches) and
// LAWN_CANOPY (the canopy's reflection of the sky's light): ALU only; Low and the coastal meadows keep their look.

/** Patch layout: noise wavelengths in metres, the noise bands of damp and dry ground, and their tints (linear RGB). */
export const LAWN_PATCH = Object.freeze({
  wideM: 17, midM: 6.1, smallM: 1.9,
  damp: Object.freeze({ from: 0.27, to: 0.43, tint: Object.freeze([0.72, 0.82, 0.86]) }),
  dry: Object.freeze({ from: 0.58, to: 0.8, tint: Object.freeze([1.9, 1.35, 1.45]) }),
  /** The growth mottle: low growth thinner and cooler, high growth fuller and warmer. */
  sparse: Object.freeze([0.88, 0.92, 0.96]),
  lush: Object.freeze([1.12, 1.08, 1.0]),
});

/**
 * The canopy's response to the sun's direct light: `hot` the brightening at the antisolar point,
 * `hotWidth` how fast it falls with phase, `shade` the darkening of blade sides seen toward the sun,
 * `glow` (linear RGB) the light the blades transmit when the eye looks toward the sun across them.
 */
export const LAWN_SUN = Object.freeze({ hot: 0.32, hotWidth: 9, shade: 0.12, glow: Object.freeze([0.5, 0.8, 0.12]) });

/**
 * The DataSF lawns on the levels with the sky light and sun shadows (Medium and up; three defines USE_SHADOWMAP
 * there, as for the tuft scale). There the sky is counted once (look/sky-fill.js), the clear sun is stronger and
 * warmer against the fill and the grade keeps hues, so LAWN_PATCH's olive and its straw spots read
 * yellow-brown by day, and the shaded lawn at dusk sinks to brown-black in the film curve's toe. Here:
 *  - `green`, on the vertex green: an irrigated park lawn, fuller in green and lower in red (modelled through
 *    ACES and the grade at about sRGB 109, 146, 75 in the clear afternoon sun at the Ferry Building: CIELAB hue
 *    128 and chroma 42, between the olive of before, 119 and 35, and the old saturated 2.3:1 green, 131 and 47);
 *  - patches as in LAWN_PATCH (same noise and shares), gentler: damp ground a deeper green, dry spots a lighter
 *    yellow-green rather than straw, the growth mottle a few percent of fuller and thinner turf.
 * Low keeps LAWN_PATCH and the vertex green as they are.
 */
export const LAWN_SKY = Object.freeze({
  green: Object.freeze([0.84, 1.1, 0.96]),
  damp: Object.freeze([0.8, 0.88, 0.87]),
  dry: Object.freeze([1.32, 1.16, 1.04]),
  sparse: Object.freeze([1.05, 0.94, 0.98]),
  lush: Object.freeze([0.96, 1.06, 1.0]),
});

/**
 * The canopy's reflection of the sky's light (same levels). A lawn is a layer of blades, not a matte plane: seen
 * low across it, the eye meets the lit blade sides and none of the shaded gaps and thatch between them, so under
 * diffuse light it is brighter than straight down (the "bowl" of measured grass BRDFs). The Ross-Thick volume
 * kernel (the MODIS/Ross-Li canopy model), averaged over a uniform sky (cosine-weighted), is to within 0.012
 * `fit[0] + fit[1] / (mu + fit[2])`, mu the cosine of the view against the vertical; its white-sky mean is
 * `white`. `volume` is the volume share against the isotropic one (f_vol / f_iso: about 0.6 for grassland in
 * green light, more for upright turf). The response, normalised so the lawn's albedo stays its mean over every
 * view, scales the sky's diffuse light (hemisphere and environment) only: 0.87 seen from above, 1.0 at 54 degrees,
 * 1.36 at 80, held at 1.49 from 84 degrees to the horizon (`muMin`: the turbid-layer model is extrapolated there,
 * and measured lawns stop brightening as the blades shade one another). The sun keeps its own response (LAWN_SUN).
 */
export const LAWN_CANOPY = Object.freeze({ volume: 0.7, fit: Object.freeze([-0.458, 0.5756, 0.296] as const), white: 0.1892, muMin: 0.1 });

/** Blade-scan scales (texture repeats per metre) and how far their detail reaches (pixel footprint in metres). */
export const LAWN_SCAN = Object.freeze({
  blades: 0.73, clumps: 0.137, tufts: 0.041,
  /** Footprints where the relief of each scale fades out, and where the tuft scale fades in. */
  fineFade: Object.freeze([0.012, 0.06] as const), midFade: Object.freeze([0.1, 0.55] as const), tuftsIn: Object.freeze([0.004, 0.03] as const),
  relief: 0.42,
});

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, x: number): number => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** The GLSL lattice hash of grass-noise.ts, bit for bit, as a float in [0, 1). */
export function lawnHash(ix: number, iz: number): number {
  let h = (Math.imul(ix >>> 0, 0x27d4eb2d) ^ Math.imul(iz >>> 0, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** The value noise of grass-noise.ts (smoothstep between lattice hashes). */
export function lawnNoise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  return mix(mix(lawnHash(ix, iz), lawnHash(ix + 1, iz), ux), mix(lawnHash(ix, iz + 1), lawnHash(ix + 1, iz + 1), ux), uz);
}

/** The three octaves and the damp and dry weights at ground (x, z); `small` also warps the finest scan. */
export function lawnPatches(x: number, z: number): { wide: number; mid: number; small: number; damp: number; dry: number } {
  const qx = 0.8 * x - 0.6 * z, qz = 0.6 * x + 0.8 * z;
  const wide = lawnNoise(qx / LAWN_PATCH.wideM + 7.31, qz / LAWN_PATCH.wideM + 7.31);
  const mid = lawnNoise(z / LAWN_PATCH.midM + 2.93, x / LAWN_PATCH.midM + 2.93);
  const small = lawnNoise(qx / LAWN_PATCH.smallM + 1.67, qz / LAWN_PATCH.smallM + 1.67);
  const damp = 1 - smooth(LAWN_PATCH.damp.from, LAWN_PATCH.damp.to, wide * 0.7 + mid * 0.3);
  const dry = smooth(LAWN_PATCH.dry.from, LAWN_PATCH.dry.to, mid * 0.65 + small * 0.2 + wide * 0.15);
  return { wide, mid, small, damp, dry };
}

/**
 * The lawn's patch tint at (x, z): a linear RGB multiplier, as the shaders compute it. `sky`: the levels with the
 * sky light (LAWN_SKY: its gentler patches and its green on the vertex colour).
 */
export function lawnPatchTint(x: number, z: number, sky = false): [number, number, number] {
  const { small, damp, dry } = lawnPatches(x, z);
  const t = sky ? LAWN_SKY : { damp: LAWN_PATCH.damp.tint, dry: LAWN_PATCH.dry.tint, sparse: LAWN_PATCH.sparse, lush: LAWN_PATCH.lush, green: [1, 1, 1] };
  const out: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) out[c] = t.green[c]! * mix(1, t.damp[c]!, damp) * mix(1, t.dry[c]!, dry) * mix(t.sparse[c]!, t.lush[c]!, small);
  return out;
}

/** The diffuse-sky Ross-Thick kernel at mu = |cos| of the view against the vertical (LAWN_CANOPY.fit). */
export function lawnCanopyKernel(mu: number): number {
  const [a, b, c] = LAWN_CANOPY.fit;
  return a + b / (clamp01(Math.abs(mu)) + c);
}

/** The multiplier on the lawn's diffuse sky light at mu (LAWN_CANOPY), as the shader computes it. */
export function lawnCanopySky(mu: number): number {
  const v = LAWN_CANOPY.volume;
  return (1 + v * lawnCanopyKernel(Math.max(LAWN_CANOPY.muMin, Math.abs(mu)))) / (1 + v * LAWN_CANOPY.white);
}

/**
 * The multiplier on the sun's diffuse light. `phase` is the cosine between the directions to the sun and
 * to the eye (1: the sun behind the eye), `graze` 1 - |cos| of the view against the vertical, `night` 0..1.
 */
export function lawnSunResponse(phase: number, graze: number, night = 0): [number, number, number] {
  const p = Math.max(-1, Math.min(1, phase)), toward = clamp01(-p);
  const hot = 1 / (1 + LAWN_SUN.hotWidth * (1 - p));
  const base = 1 + LAWN_SUN.hot * hot - LAWN_SUN.shade * toward * graze, glow = toward * toward * toward * graze;
  return [0, 1, 2].map(c => mix(base + LAWN_SUN.glow[c]! * glow, 1, clamp01(night))) as [number, number, number];
}

/** A GLSL float literal. */
const f = (v: number): string => (Number.isInteger(v) ? v.toFixed(1) : String(Math.round(v * 1e5) / 1e5));
const v3 = (c: readonly number[]): string => `vec3( ${c.map(f).join(", ")} )`;

/** Needs grassNoiseGLSL("lawn") before it. Vertex and fragment shaders alike. */
export const LAWN_PATCH_GLSL = /* glsl */ `
vec3 lawnPatchTint( vec2 p, out float small ) {
  vec2 q = mat2( 0.8, 0.6, -0.6, 0.8 ) * p;
  float wide = lawnNoise( q * ${f(1 / LAWN_PATCH.wideM)} + 7.31 );
  float mid = lawnNoise( p.yx * ${f(1 / LAWN_PATCH.midM)} + 2.93 );
  small = lawnNoise( q * ${f(1 / LAWN_PATCH.smallM)} + 1.67 );
  float damp = 1.0 - smoothstep( ${f(LAWN_PATCH.damp.from)}, ${f(LAWN_PATCH.damp.to)}, wide * 0.7 + mid * 0.3 );
  float dry = smoothstep( ${f(LAWN_PATCH.dry.from)}, ${f(LAWN_PATCH.dry.to)}, mid * 0.65 + small * 0.2 + wide * 0.15 );
  #ifdef USE_SHADOWMAP
  // (LAWN_SKY) the levels with the sky light: an irrigated green, gentler patches
  return ${v3(LAWN_SKY.green)} * mix( vec3( 1.0 ), ${v3(LAWN_SKY.damp)}, damp ) * mix( vec3( 1.0 ), ${v3(LAWN_SKY.dry)}, dry )
    * mix( ${v3(LAWN_SKY.sparse)}, ${v3(LAWN_SKY.lush)}, small );
  #else
  return mix( vec3( 1.0 ), ${v3(LAWN_PATCH.damp.tint)}, damp ) * mix( vec3( 1.0 ), ${v3(LAWN_PATCH.dry.tint)}, dry )
    * mix( ${v3(LAWN_PATCH.sparse)}, ${v3(LAWN_PATCH.lush)}, small );
  #endif
}
`;

/**
 * After <lights_fragment_end> of the DataSF lawn surface and its blades (grass.ts; not the coastal meadows): the
 * canopy's reflection of the sky's light (LAWN_CANOPY) on the levels with the sky light. ALU only.
 */
export const LAWN_CANOPY_GLSL = (() => {
  const v = LAWN_CANOPY.volume, n = 1 + v * LAWN_CANOPY.white, [a, b, c] = LAWN_CANOPY.fit;
  return /* glsl */ `
#ifdef USE_SHADOWMAP
{
  // Seen low across the lawn the eye meets lit blade sides, not the gaps between them (Ross-Thick, lawn-look.ts).
  vec3 lawnUpCanopy = ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz;
  float lawnMu = clamp( abs( dot( lawnUpCanopy, geometryViewDir ) ), ${f(LAWN_CANOPY.muMin)}, 1.0 );
  reflectedLight.indirectDiffuse *= ${f((1 + v * a) / n)} + ${f((v * b) / n)} / ( lawnMu + ${f(c)} );
}
#endif
`;
})();

/** The sun response (fragment shaders). Declares fcNight, which injectUniforms() supplies. */
export const LAWN_SUN_GLSL = /* glsl */ `
uniform float fcNight;
vec3 lawnSunResponse( float phase, float graze ) {
  phase = clamp( phase, -1.0, 1.0 );
  float toward = clamp( - phase, 0.0, 1.0 );
  float hot = 1.0 / ( 1.0 + ${f(LAWN_SUN.hotWidth)} * ( 1.0 - phase ) );
  vec3 response = vec3( 1.0 + ${f(LAWN_SUN.hot)} * hot - ${f(LAWN_SUN.shade)} * toward * graze )
    + ${v3(LAWN_SUN.glow)} * ( toward * toward * toward * graze );
  return mix( response, vec3( 1.0 ), clamp( fcNight, 0.0, 1.0 ) );
}
`;

/**
 * After <lights_fragment_end>: the sun's diffuse light through the canopy response. `weight` (a GLSL float
 * expression) limits it to grass on a ground that is only partly turf.
 */
export function lawnLightGLSL(weight = ""): string {
  const response = "lawnSunResponse( dot( directionalLights[ 0 ].direction, geometryViewDir ), lawnGrazeLight )";
  return /* glsl */ `
#if NUM_DIR_LIGHTS > 0
{
  // The camera's up in view space is a unit vector (the view matrix is a rotation and a move).
  vec3 lawnUpView = ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz;
  float lawnGrazeLight = 1.0 - abs( dot( lawnUpView, geometryViewDir ) );
  reflectedLight.directDiffuse *= ${weight ? `mix( vec3( 1.0 ), ${response}, clamp( ${weight}, 0.0, 1.0 ) )` : response};
}
#endif
`;
}
export const LAWN_LIGHT_GLSL = lawnLightGLSL();

/** Fragment declarations of the lawn surface (after grassNoiseGLSL("lawn")). */
export function lawnSurfacePars(scan: boolean): string {
  return `varying vec2 vGrassXZ;\n${scan ? "uniform sampler2D fcTurfScan;\n" : ""}${LAWN_PATCH_GLSL}${LAWN_SUN_GLSL}`;
}

/** After <color_fragment> of the lawn surface: patches, the blade scan or its fallback grain, grazing. */
export function lawnSurfaceColor(scan: boolean): string {
  const s = LAWN_SCAN;
  return /* glsl */ `
  float lawnSmall;
  vec3 lawnTint = lawnPatchTint( vGrassXZ, lawnSmall );
  // Metres of ground per screen pixel; along the view the 8x anisotropic filter resolves eight texels a pixel.
  float lawnFootA = length( dFdx( vGrassXZ ) ), lawnFootB = length( dFdy( vGrassXZ ) );
  float lawnFoot = max( min( lawnFootA, lawnFootB ), max( lawnFootA, lawnFootB ) * 0.125 );
  vec3 lawnUpSurface = ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz;
  float lawnGraze = 1.0 - abs( dot( lawnUpSurface, normalize( vViewPosition ) ) );
  ${scan ? `
  // Different directions and scales prevent the scan lining up in rows.
  vec3 lawnBladeTex = texture2D( fcTurfScan, vGrassXZ * ${f(s.blades)} + lawnSmall * 0.3 ).rgb;
  vec3 lawnClumpTex = texture2D( fcTurfScan, mat2( 0.8, 0.6, -0.6, 0.8 ) * vGrassXZ * ${f(s.clumps)} ).rgb;
  // Seen low across the lawn, blade sides hide the gaps between them.
  float lawnOpen = 1.0 - 0.45 * lawnGraze;
  diffuseColor.rgb *= mix( 1.0, clamp( lawnBladeTex.b * 1.99, 0.5, 1.6 ), 0.87 * lawnOpen ) * mix( 1.0, clamp( lawnClumpTex.b * 1.99, 0.7, 1.35 ), 0.61 );
  #ifdef USE_SHADOWMAP
  // Tufts and clumps that stay readable at 40 m and more, where the finer scan has averaged out.
  vec3 lawnTuftTex = texture2D( fcTurfScan, mat2( -0.28, 0.96, -0.96, -0.28 ) * vGrassXZ * ${f(s.tufts)} + 0.37 ).rgb;
  float lawnTuftsIn = smoothstep( ${f(s.tuftsIn[0])}, ${f(s.tuftsIn[1])}, lawnFoot );
  diffuseColor.rgb *= mix( 1.0, clamp( lawnTuftTex.b * 1.99, 0.72, 1.32 ), 0.7 * lawnTuftsIn );
  #endif` : `
  diffuseColor.rgb *= 1. + (lawnNoise(vGrassXZ * 24.) - .5) * .31 * (1. - smoothstep(.012,.05,lawnFoot));`}
  diffuseColor.rgb *= lawnTint * ( 1.0 + 0.08 * lawnGraze );
`;
}

/** After <normal_fragment_maps> of the lawn surface (scan only): the clumps' slopes tilt the normal. */
export function lawnSurfaceRelief(scan: boolean): string {
  if (!scan) return "";
  const s = LAWN_SCAN;
  // A slope read through a rotated sample turns back by the transposed rotation.
  return /* glsl */ `
  {
    vec2 lawnSlope = ( vec2( lawnBladeTex.r, 1.0 - lawnBladeTex.g ) - 0.5 ) * ( 1.0 - smoothstep( ${f(s.fineFade[0])}, ${f(s.fineFade[1])}, lawnFoot ) )
      + mat2( 0.8, -0.6, 0.6, 0.8 ) * ( vec2( lawnClumpTex.r, 1.0 - lawnClumpTex.g ) - 0.5 ) * ( 1.0 - smoothstep( ${f(s.midFade[0])}, ${f(s.midFade[1])}, lawnFoot ) ) * 0.6;
    #ifdef USE_SHADOWMAP
    lawnSlope += mat2( -0.28, -0.96, 0.96, -0.28 ) * ( vec2( lawnTuftTex.r, 1.0 - lawnTuftTex.g ) - 0.5 ) * lawnTuftsIn * 0.5;
    #endif
    normal = normalize( normal + ( viewMatrix * vec4( lawnSlope.x, 0.0, lawnSlope.y, 0.0 ) ).xyz * ${f(s.relief)} * faceDirection );
  }
`;
}

/** After <color_vertex> of the lawn blades: their roots take the turf's patch tint. */
export const LAWN_BLADE_TINT = /* glsl */ `
  float lawnBladeSmall;
  vColor.rgb *= lawnPatchTint( position.xz, lawnBladeSmall );
`;
