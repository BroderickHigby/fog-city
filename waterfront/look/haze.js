// The haze of every view on Medium and up: three's scene fog, measured along the ray, thinning with height, and
// coloured by the horizon in each pixel's own direction (waterfront/look/index.js).
//
//   const haze = installHaze();                        // once, in createLook, before any program compiles (not on Low)
//   const air = installHazeAir(scene, haze, renderer); // once the atmosphere exists (look.attach)
//   air.frame(camera, weather);                        // every frame, before the render
//
// three mixes its scene fog after tone mapping toward one colour (the atmosphere's horizon colour, averaged across
// the view: atmosphere.js) by each pixel's depth. installHaze changes three's four fog chunks once, so every
// material with fog gets the following with no new program and no new variant (one vec3 varying, one uniform
// array of five vec4; about 40 more ALU operations per fogged pixel, no texture, no pass):
//  - the distance along the ray instead of the depth. The far land and the bay already measure the ray, so a
//    building at the edge of the picture no longer has less haze than the water and hills beside it, and its haze
//    no longer changes as the camera turns;
//  - a haze layer (an exponential height fog): the air is the fog's own density below `floor` metres and thins
//    upward with scale height `height`. The fog takes the mean density along the ray in closed form, so a street
//    view keeps its haze while tower tops, hilltops and views from the air look through thinner air;
//  - the colour of the horizon in the pixel's own compass direction: warm toward the sun, cool away from it (the
//    sky's horizon blend in OkLab, its forward scatter and broad glow, art/sky.js), added as a change from the averaged colour that
//    averages to nothing across the view, so the tuned tint of each weather holds.
// installHazeAir gives the sky's horizon band, the bay's far fog and the far land's fog the same colour (and the
// water and land the same layer, in their fog and in their own aerial perspective: AIR_GLSL, which the far city and
// the Golden Gate Bridge share), so a fogged building, the water under it and the sky behind it meet without a
// step. Numbers per weather: look/settings.js hazeLook. With the uniform at zero (a material compiled without it)
// the chunks give three's fog by the ray: the plain colour and no layer.
import * as T from 'three';
import { acesFilmic, linearToSrgb } from '../art/tonemap.js';
import { toSkyQ, fromSkyQ, skyLobe, SKY_GLOW } from '../art/sky.js';
import { hazeLook } from './settings.js';

// wfHaze[0]: layer share (0: none), 1 / scale height (1/m), floor (m), unused.
// wfHaze[1..4].rgb: the display colour's change as a cubic in c, the cosine of the compass angle between the
// pixel's direction and the sun's (the constant term less the view's average); wfHaze[1].w, wfHaze[2].w: the
// sun's compass direction (x, z), unit or zero.
// (haze-seams) the layer alone (a pass without the fog colour: look/post.js fades its occlusion with it)
export const HAZE_LAYER_GLSL = /* glsl */ `
uniform vec4 wfHaze[ 5 ];
float wfHazeF( float y, vec4 k ) {
	return min( y, k.z ) + ( 1.0 - exp( - max( y - k.z, 0.0 ) * k.y ) ) / k.y;
}
// the layer's mean density along the ray from height y1 to y2 (1 below the floor)
float wfHazeMean( float y1, float y2 ) {
	vec4 k = wfHaze[ 0 ];
	if ( k.x <= 0.0 || k.y <= 0.0 ) return 1.0;
	float dy = y2 - y1;
	float m = abs( dy ) > 1.0 ? ( wfHazeF( y2, k ) - wfHazeF( y1, k ) ) / dy : exp( - max( 0.5 * ( y1 + y2 ) - k.z, 0.0 ) * k.y );
	return mix( 1.0, m, k.x );
}
`;
export const HAZE_GLSL = /* glsl */ `${HAZE_LAYER_GLSL}vec3 wfHazeColour( vec3 rel, vec3 base ) {
	vec2 h = rel.xz;
	float c = dot( h, vec2( wfHaze[ 1 ].w, wfHaze[ 2 ].w ) ) * inversesqrt( max( dot( h, h ), 1e-8 ) );
	vec3 dev = wfHaze[ 1 ].rgb + c * ( wfHaze[ 2 ].rgb + c * ( wfHaze[ 3 ].rgb + c * wfHaze[ 4 ].rgb ) );
	// a display colour: a pass that writes linear light (the harbour mirror) keeps the plain fog colour
	dev *= step( 0.6, linearToOutputTexel( vec4( 0.5 ) ).r );
	return clamp( base + dev, 0.0, 1.0 );
}
`;

// three r186's fog chunk lines (the anchors) and what takes their place. `vFogDepth` stays the distance variable,
// so a material that scales it in its own copy of the chunk (marine-drive/render.js bridgeFog) still does.
const FOG_EXP2 = 'float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );';
const FOG_LINEAR = 'float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );';
const FOG_MIX = 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );';
const FOG_OPEN = '#ifdef USE_FOG';
const RAY = `#ifdef USE_FOG
	// (look/haze.js) the distance along the ray: the depth times the ray's slant to the view axis; the layer's density
	vec3 wfHazeBack = vec3( viewMatrix[ 0 ][ 2 ], viewMatrix[ 1 ][ 2 ], viewMatrix[ 2 ][ 2 ] );
	float wfHazeRay = clamp( length( vWfHazeRel ) / max( - dot( vWfHazeRel, wfHazeBack ), 1e-3 ), 1.0, 3.0 );
	float wfHazeLayer = wfHazeMean( cameraPosition.y, cameraPosition.y + vWfHazeRel.y );`;

/** three's four fog chunks with the haze (a new object), or null when an anchor is missing. */
export function patchFogChunks(chunks) {
  const frag = chunks.fog_fragment;
  if (![FOG_EXP2, FOG_LINEAR, FOG_MIX, FOG_OPEN].every((a) => frag?.includes(a))) return null;
  if (!chunks.fog_vertex?.includes('mvPosition') || !chunks.fog_pars_vertex || !chunks.fog_pars_fragment) return null;
  return {
    fog_pars_vertex: `${chunks.fog_pars_vertex}\n#ifdef USE_FOG\n\tvarying vec3 vWfHazeRel;\n#endif\n`,
    // the camera-to-vertex offset in world space (the view rotation is orthonormal: its transpose undoes it)
    fog_vertex: `${chunks.fog_vertex}\n#ifdef USE_FOG\n\tvWfHazeRel = mvPosition.xyz * mat3( viewMatrix );\n#endif\n`,
    // WF_HAZE: a material's own air (the far city, the bridge: AIR_GLSL) may read the layer and the varying
    fog_pars_fragment: `${chunks.fog_pars_fragment}\n#ifdef USE_FOG\n\t#define WF_HAZE\n\tvarying vec3 vWfHazeRel;\n${HAZE_GLSL}#endif\n`,
    fog_fragment: frag.replace(FOG_OPEN, RAY)
      .replace(FOG_EXP2, 'float wfHazeD = fogDensity * vFogDepth * wfHazeRay * wfHazeLayer;\n\t\tfloat fogFactor = 1.0 - exp( - wfHazeD * wfHazeD );')
      .replace(FOG_LINEAR, 'float fogFactor = smoothstep( fogNear, fogFar, vFogDepth * wfHazeRay * wfHazeLayer );')
      .replace(FOG_MIX, 'gl_FragColor.rgb = mix( gl_FragColor.rgb, wfHazeColour( vWfHazeRel, fogColor ), fogFactor );'),
  };
}

/** The one uniform every fogged material shares (a typed array: three's uniform cloning keeps it shared). */
export const HAZE_UNIFORM = { value: new Float32Array(20) };

/**
 * Patch three's fog chunks (once) and hand the haze uniform to every built-in material with fog and to
 * UniformsLib.fog (the ShaderMaterials that copy it). Call before any program compiles. Returns the uniform, or
 * null when three's chunks are not the ones this was written for (the fog is then left as three has it).
 */
export function installHaze({ chunks = T.ShaderChunk, shaderLib = T.ShaderLib, uniformsLib = T.UniformsLib, uniform = HAZE_UNIFORM } = {}) {
  if (!chunks.fog_vertex?.includes('vWfHazeRel')) {
    const next = patchFogChunks(chunks);
    if (!next) { console.warn('[look] fog chunks: anchor not found; the haze is left as three has it'); return null; }
    Object.assign(chunks, next);
  }
  for (const lib of Object.values(shaderLib ?? {})) if (lib?.uniforms?.fogColor) lib.uniforms.wfHaze = uniform;
  if (uniformsLib?.fog) uniformsLib.fog.wfHaze = uniform;
  return uniform;
}

// ------------------------------------------------------------------------- the colour, on the CPU
/**
 * The linear radiance of the horizon at c, the cosine of the compass angle from the sun, as art/sky.js fcSkyBase
 * draws it at the horizon: its two horizon stops blended in OkLab (uSkyQ), the broad forward scatter that lights
 * the sun's side (uSkyMie.w) and the wide glow, without the sun's own halo (the aureole and core), so a fogged
 * building against the sunset is not lit up by it. sky: linear { horizon, horizonSun, sunTint, sunDir, warmPow,
 * glowWide, mie } (mie: the forward-scatter gain, 0 when left out).
 */
export function horizonLinear(sky, c) {
  const side = Math.min(1, Math.max(0, 0.5 + 0.5 * c));
  const w = side ** sky.warmPow;
  const q0 = toSkyQ(sky.horizon), q1 = toSkyQ(sky.horizonSun);
  const mu = c * Math.hypot(sky.sunDir[0], sky.sunDir[2]);
  const lit = 1 + (Number(sky.mie) || 0) * skyLobe(SKY_GLOW.broad, Math.max(1 - mu, 0));
  const g = sky.glowWide * Math.max(mu, 0) ** 3;
  return fromSkyQ(q0.map((v, i) => v + (q1[i] - v) * w)).map((v, i) => v * lit + sky.sunTint[i] * g);
}

/** The display colour (sRGB 0..1) of the horizon at c (horizonLinear, tone mapped as the scene is). */
export function horizonDisplay(sky, c, { exposure = 1, aces = true } = {}) {
  const lin = horizonLinear(sky, c);
  const disp = aces ? acesFilmic(lin, exposure) : lin.map((x) => Math.min(1, Math.max(0, x)));
  return disp.map(linearToSrgb);
}

const NODES = 16;
/** The best cubic in c (Chebyshev nodes) through horizonDisplay: [a0, a1, a2, a3], each [r, g, b]. */
export function fitHorizon(sky, options) {
  const t = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let j = 0; j < NODES; j++) {
    const phi = (Math.PI * (j + 0.5)) / NODES, f = horizonDisplay(sky, Math.cos(phi), options);
    for (let k = 0; k < 4; k++) {
      const tk = (2 / NODES) * Math.cos(k * phi);
      for (let i = 0; i < 3; i++) t[k][i] += f[i] * tk;
    }
  }
  // T0 = 1 (counted half), T1 = c, T2 = 2c^2 - 1, T3 = 4c^3 - 3c
  return [
    t[0].map((v, i) => v / 2 - t[2][i]),
    t[1].map((v, i) => v - 3 * t[3][i]),
    t[2].map((v) => 2 * v),
    t[3].map((v) => 4 * v),
  ];
}

export const cubic = (a, c) => a[0].map((v, i) => v + c * (a[1][i] + c * (a[2][i] + c * a[3][i])));

// the atmosphere's own taps across the view (atmosphere.js updateFogColour): seven, weighted toward the middle
const TAPS = [-3, -2, -1, 0, 1, 2, 3].map((i) => [i / 3, 1 - 0.55 * Math.abs(i / 3)]);

/** The cubic averaged across a view facing compass azimuth `az` (radians) with horizontal field `hfov`. */
export function viewAverage(a, sun, az, hfov) {
  const sum = [0, 0, 0];
  let ws = 0;
  for (const [t, w] of TAPS) {
    const b = az + t * hfov * 0.5;
    const v = cubic(a, Math.sin(b) * sun[0] - Math.cos(b) * sun[1]);
    for (let i = 0; i < 3; i++) sum[i] += v[i] * w;
    ws += w;
  }
  return sum.map((v) => v / ws);
}

/**
 * Fill the haze uniform's 20 numbers. layer: { share, height, floor } (share 0: none); follow: the share of the
 * horizon's colour change (0: the plain fog colour); sky: as horizonDisplay (null: no colour change); view:
 * { az, hfov } of the camera.
 */
export function writeHaze(out, { layer = null, follow = 0, sky = null, view = null, exposure = 1, aces = true } = {}) {
  out.fill(0);
  if (layer && layer.share > 0 && layer.height > 0) {
    out[0] = Math.min(1, layer.share); out[1] = 1 / layer.height; out[2] = Number(layer.floor) || 0;
  }
  if (!sky || !view || !(follow > 0)) return out;
  const l = Math.hypot(sky.sunDir[0], sky.sunDir[2]);
  if (!(l > 1e-4)) return out;
  const sun = [sky.sunDir[0] / l, sky.sunDir[2] / l];
  const a = fitHorizon(sky, { exposure, aces });
  const avg = viewAverage(a, sun, view.az, view.hfov);
  const k = Math.min(1, follow);
  const terms = [a[0].map((v, i) => v - avg[i]), a[1], a[2], a[3]];
  if (!terms.flat().every(Number.isFinite)) return out;
  terms.forEach((rgb, n) => rgb.forEach((v, i) => { out[4 + n * 4 + i] = v * k; }));
  out[7] = sun[0]; out[11] = sun[1];
  return out;
}

// the shader's sums in plain numbers (specs)
/** The layer's mean density between heights y1 and y2 (as wfHazeMean). */
export function hazeMean(y1, y2, { share = 0, height = 0, floor = 0 } = {}) {
  if (!(share > 0) || !(height > 0)) return 1;
  const F = (y) => Math.min(y, floor) + height * (1 - Math.exp(-Math.max(y - floor, 0) / height));
  const dy = y2 - y1;
  const m = Math.abs(dy) > 1 ? (F(y2) - F(y1)) / dy : Math.exp(-Math.max(0.5 * (y1 + y2) - floor, 0) / height);
  return 1 + (m - 1) * Math.min(1, share);
}
/** The fog colour (display) a pixel in direction `rel` gets from the uniform's numbers and the scene's fog colour. */
export function hazeColour(u, rel, base) {
  const l = Math.hypot(rel[0], rel[2]);
  const c = l > 1e-4 ? (rel[0] * u[7] + rel[2] * u[11]) / l : 0;
  return [0, 1, 2].map((i) => Math.min(1, Math.max(0, base[i] + u[4 + i] + c * (u[8 + i] + c * (u[12 + i] + c * u[16 + i])))));
}

// ------------------------------------------------------------------- one air for the custom shaders
// (haze-seams) The far land's aerial perspective (art/landforms.js), which the far city (far-city/air.mjs) and the
// Golden Gate Bridge (marine-drive/render.js) take too: past the first AIR_CLEAR_M metres of clear air the light is
// lost to the colour of the air (Beer-Lambert over half the land's visibility), more in the low sea haze
// (exp(-height / haze height)). Its optical depth follows the haze layer: `layer` is wfHazeMean along the ray, the
// factor the scene fog, the bay and the land's share of the fog already take. A street view (the whole ray under
// the layer's floor) is as it was; from Coit Tower, the bridges and the air, water, hills, far city and bridge thin
// with the city instead of standing milky around it. land: uLandAir (visibility m, haze height m, low boost, -).
export const AIR_CLEAR_M = 1400;
export const AIR_GLSL = /* glsl */ `
float wfAirAmount( float dist, float height, float layer, vec4 land ) {
	float low = exp( - max( height, 0.0 ) / max( land.y, 1.0 ) );
	float depth = max( dist - ${AIR_CLEAR_M.toFixed(1)}, 0.0 ) * layer / max( 0.5 * land.x, 1.0 );
	return clamp( ( 1.0 - exp( - depth ) ) * ( 1.0 + land.z * low * smoothstep( 1200.0, 9000.0, dist ) ), 0.0, 1.0 );
}
`;
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** wfAirAmount in plain numbers: the air's share (0..1) at ray distance `dist` for a point `height` m up. land: [visibility, haze height, low boost, ...]. */
export function airAmount(dist, height, land, layer = 1) {
  const [visibility, hazeHeight, lowBoost] = land;
  const low = Math.exp(-Math.max(height, 0) / Math.max(hazeHeight, 1));
  const depth = (Math.max(dist - AIR_CLEAR_M, 0) * layer) / Math.max(0.5 * visibility, 1);
  return Math.min(1, Math.max(0, (1 - Math.exp(-depth)) * (1 + lowBoost * low * sstep(1200, 9000, dist))));
}
/** The bay's own air (art/water.js): its share at ray distance `dist` over the water's haze distance, along the layer. */
export const waterAirAmount = (dist, hazeM, layer = 1) => 1 - Math.exp(-(dist * layer) / Math.max(hazeM, 1));
/** The scene fog's share as the patched chunk takes it (FogExp2 along the ray, the layer's mean density). */
export const fogAmount = (density, dist, layer = 1) => 1 - Math.exp(-((density * dist * layer) ** 2));

// ------------------------------------------------------------------- the atmosphere's own shaders
// The sky's horizon band, the bay's far fog and the far land's fog take the same colour; water and land the layer,
// in the fog and in their own air before tone mapping (the bay's fcAir, the land's wfAirAmount).
const FOG_UNIFORM = 'uniform vec3 fogColor;';
const SKY_BAND = 'gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 1.0 - smoothstep(uBand.x, uBand.y, d.y));';
const WATER_AIR = 'col = mix(col, fcAir(-V), 1.0 - exp(-dist / uWater2.x));';
const WATER_FOG = 'float fogF = 1.0 - exp(-fogDensity * fogDensity * dist * dist);';
const WATER_MIX = 'gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, max(fogF, edge));';
const LAND_AIR_AP = 'float ap = clamp((1.0 - exp(-max(dist - 1400.0, 0.0) / (uLandAir.x * .5))) * (1.0 + uLandAir.z * low * smoothstep(1200.0, 9000.0, dist)), 0.0, 1.0);';
const LAND_FOG = 'float fd = fogDensity * uLandAir.w * dist;';
const LAND_MIX = 'gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogF);';

function swap(src, pairs) {
  let out = src;
  for (const [a, b] of pairs) {
    if (!out?.includes(a)) return null;
    out = out.replace(a, b);
  }
  return out;
}
const withFuncs = [FOG_UNIFORM, `${FOG_UNIFORM}\n${HAZE_GLSL}`];
export const patchSkyHaze = (src) => swap(src, [withFuncs,
  [SKY_BAND, 'gl_FragColor.rgb = mix(gl_FragColor.rgb, wfHazeColour(d, fogColor), 1.0 - smoothstep(uBand.x, uBand.y, d.y));']]);
export const patchWaterHaze = (src) => swap(src, [withFuncs,
  [WATER_AIR, 'float wfHazeM = wfHazeMean(cameraPosition.y, vWorld.y);\n  col = mix(col, fcAir(-V), 1.0 - exp(-dist * wfHazeM / uWater2.x));'],
  [WATER_FOG, 'float fogF = 1.0 - exp(-fogDensity * fogDensity * dist * dist * wfHazeM * wfHazeM);'],
  [WATER_MIX, 'gl_FragColor.rgb = mix(gl_FragColor.rgb, wfHazeColour(vWorld - cameraPosition, fogColor), max(fogF, edge));']]);
export const patchLandHaze = (src) => swap(src, [[FOG_UNIFORM, `${FOG_UNIFORM}\n${HAZE_GLSL}${AIR_GLSL}`],
  [LAND_AIR_AP, 'float wfHazeM = wfHazeMean(cameraPosition.y, cameraPosition.y + vRel.y);\n  float ap = wfAirAmount(dist, vHeight, wfHazeM, uLandAir);'],
  [LAND_FOG, 'float fd = fogDensity * uLandAir.w * dist * wfHazeM;'],
  [LAND_MIX, 'gl_FragColor.rgb = mix(gl_FragColor.rgb, wfHazeColour(vRel, fogColor), fogF);']]);

const vec = (v) => [v.x, v.y, v.z];

/**
 * The atmosphere's sky, water and land take the haze (by text, before their programs compile), and each frame
 * fills the uniform for the camera and weather. haze: installHaze's uniform (null: nothing to do).
 */
export function installHazeAir(scene, haze, renderer = null) {
  const done = { sky: false, water: false, land: false };
  const stats = { share: 0, follow: 0, frames: 0 };
  if (!haze) return { frame() {}, info: () => ({ on: false }) };
  for (const [name, key, fn] of [['atmosphere-sky', 'sky', patchSkyHaze], ['atmosphere-water', 'water', patchWaterHaze], ['atmosphere-landforms', 'land', patchLandHaze]]) {
    const m = scene?.getObjectByName(name)?.material;
    if (!m?.fragmentShader || !m.uniforms) continue;
    const next = fn(m.fragmentShader);
    if (!next) { console.warn(`[look] ${name}: haze anchor not found; its fog keeps the plain colour`); done[key] = 'skipped'; continue; }
    m.fragmentShader = next;
    m.uniforms.wfHaze = haze;
    m.needsUpdate = true;
    done[key] = true;
  }
  const U = scene?.getObjectByName('atmosphere-sky')?.material?.uniforms;
  const dir = new T.Vector3();
  let cur = null, last = null;
  return {
    /** Fill the uniform for this camera and weather (the layer eases over a weather change, as the sky does). */
    frame(camera, weather, now = globalThis.performance?.now?.() ?? 0) {
      const want = hazeLook(weather);
      const dt = last === null ? 0 : Math.min(0.25, Math.max(0, (now - last) / 1000));
      last = now;
      if (!cur) cur = { ...want };
      else {
        const k = 1 - Math.exp(-dt / 0.8);
        for (const p of ['share', 'height', 'floor', 'follow']) {
          cur[p] += (want[p] - cur[p]) * k;
          if (Math.abs(want[p] - cur[p]) <= 1e-3 * Math.max(1, Math.abs(want[p]))) cur[p] = want[p];
        }
      }
      let sky = null, view = null;
      if (U?.uHorizon && camera?.getWorldDirection) {
        sky = {
          horizon: vec(U.uHorizon.value), horizonSun: vec(U.uHorizonSun.value), sunTint: vec(U.uSunTint.value),
          sunDir: vec(U.uSunDir.value), warmPow: U.uSkyShape.value.x, glowWide: U.uGlow.value.x, mie: U.uSkyMie?.value?.w ?? 0,
        };
        camera.getWorldDirection(dir);
        const vfov = ((camera.fov ?? 60) * Math.PI) / 180;
        view = { az: Math.atan2(dir.x, -dir.z), hfov: 2 * Math.atan(Math.tan(vfov / 2) * (camera.aspect ?? 1)) };
      }
      writeHaze(haze.value, {
        layer: cur, follow: cur.follow, sky, view,
        exposure: renderer?.toneMappingExposure ?? 1, aces: renderer ? renderer.toneMapping !== T.NoToneMapping : true,
      });
      stats.share = +cur.share.toFixed(3); stats.follow = +cur.follow.toFixed(3); stats.frames++;
    },
    info: () => ({ on: true, ...done, ...stats }),
  };
}
