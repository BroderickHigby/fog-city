// Sky light: the image-based light (scene.environment) painted from the atmosphere's own sky for the
// weather on screen, so car paint, glass and every PBR surface reflect and take fill from the sky they
// stand under, not from a photographed street somewhere else.
//
//   const env = skyLightTarget();                             // main.js, in place of the street HDR
//   createAtmosphere(scene, renderer, { environment: false, skyLight: env, ... });
//   // the atmosphere (atmosphere.js) repaints env when a weather is set: at once with
//   // { instant: true }, else halfway through the 2.5 s blend; never in between.
//
// What it paints (linear radiance, the same sky functions as the sky dome, art/sky.js):
// - the sky gradient, glow, high and low clouds and the marine bank; no sun disc and no tight halo
//   (the sun lamp lights that), and the sky's blue a little less saturated in the light (the full
//   blue on every shaded wall reads as a filter; warm light keeps its colour);
// - a hazy city skyline on the horizon (blocks 1 to 4 degrees high, a tower here and there): facades
//   lit by the preset's own sun and hemisphere numbers, lit windows by the weather's window light;
// - the street below the horizon: the preset's environment ground colour, hazing into the air near
//   the horizon. So the lower body of a car and the glass below the horizon line mirror a dark
//   street, and the shaded side of a building takes its fill from the sky and city it faces.
// Brightness: the whole map is scaled so its diffuse light (DIFFUSE_TARGET, below) is what the street
// HDR gave. scene.environmentIntensity, the cab's envMapIntensity and the look's weather multipliers
// keep the values they were tuned with; the light now comes from the right side in the right colour.
//
// Cost: no new render target (the route's one CubeUV target is repainted in place, the same 384 x 512
// half-float layout as the HDR's, so every material keeps its program), no per-frame work. A repaint
// is one draw of 36 vertices plus three's GGX prefilter (18 small draws); the prefilter's scratch
// target lives only for the repaint, as the HDR's did. Two programs (this one and three's GGX filter)
// stay compiled so a weather change does not compile again.
//
// It drives three's PMREMGenerator internals (r186: _setSize, _allocateTargets, _lodMeshes,
// _pingPongRenderTarget, _applyPMREM). skyLightTarget() returns null when they are missing (a three
// upgrade) and main.js falls back to the street HDR; look/sky-light.spec-node.mjs checks them.
import * as T from 'three';
import { SKY_PARS, SKY_FUNCS } from '../art/sky.js';

/** Cube face size: the 512 x 256 street HDR's PMREM size, so the target's CubeUV layout is the same. */
export const SKY_LIGHT_SIZE = 128;
export const SKY_LIGHT_NAME = 'fc-sky-light';
/** The street HDR's diffuse light under the kernel below (look/sky-light.spec-node.mjs measures it). */
export const DIFFUSE_TARGET = 0.944;
/** Share of the sky's blue saturation kept (warm colours keep all of theirs). */
export const COOL_SATURATION = 0.6;
/**
 * Share of that kept at the horizon, rising to all of it 37 degrees up (jefferson-fixes 2026-12-15). A wall in a street
 * takes most of its sky light, and mirrors most of its grazing reflection, from the low sky, which in a city is screened by
 * sunlit fronts and haze: with the blue kept there, shaded red brick turned lilac. Luminance is kept (no gain change).
 */
export const LOW_SKY_BLUE = 0.3;
/** Window light per weather: the same numbers as the city's windows (city/surface.js WEATHER_LOOKS night). */
export const WINDOW_LIGHT = Object.freeze({ clear: 0.04, morning: 0.08, dusk: 0.86, 'blue-hour': 0.99, night: 1, fog: 0.6 });
const GAIN_RANGE = [0.5, 40];

// The brightness measure: a light-weighted average of luminance over the sphere with kernel
// K(e) = 0.6 max(sin e, 0) / PI + 0.4 cos(e) / PI^2 (e: elevation; it integrates to 1). That is 60 %
// the light on a roof and 40 % the light on the walls around, sampled in 8 elevation rings of 12
// directions, starting at the sun's azimuth. RING_EDGES bound each ring; RING_ELEV is where it samples.
export const RING_EDGES = Object.freeze([-90, -40, -12, -1.5, 6, 17, 35, 57, 90]);
export const RING_ELEV = Object.freeze([-60, -22, -5, 2.5, 11, 25, 45, 72]);
export const RING_AZIMUTHS = 12;

/** Each ring's share of the kernel (they sum to 1). */
export function ringWeights() {
  const r = Math.PI / 180;
  const up = (x) => Math.max(0, Math.sin(x)) ** 2 / 2; // integral of max(sin e, 0) cos e de
  const side = (x) => x / 2 + Math.sin(2 * x) / 4;     // integral of cos^2 e de
  return RING_ELEV.map((_, i) => {
    const a = RING_EDGES[i] * r, b = RING_EDGES[i + 1] * r;
    return 2 * Math.PI * ((0.6 / Math.PI) * (up(b) - up(a)) + (0.4 / Math.PI ** 2) * (side(b) - side(a)));
  });
}

/** Haze over the skyline and the far street for a fog density (scene FogExp2 at ~450 m, plus distance air). */
export function skylineHaze(fogDensity) {
  const k = (Number(fogDensity) || 0) * 450;
  return 0.2 + 0.75 * (1 - Math.exp(-k * k));
}

/** The uEnvLight uniform for a resolved preset (atmosphere resolvePreset) and its weather id. */
export function skyLightParams(state, id) {
  return [WINDOW_LIGHT[id] ?? 0, skylineHaze(state?.fogDensity), COOL_SATURATION, DIFFUSE_TARGET];
}

const glslFloats = (list) => list.map((v) => v.toFixed(6)).join(', ');

const LIGHT_PARS = /* glsl */ `
uniform vec3 uEnvGround;
uniform vec3 uSunLight;
uniform vec3 uHemiSky;
uniform vec3 uHemiGround;
uniform vec4 uEnvLight; // window light, skyline haze, blue saturation kept, diffuse target
`;

// fcHash: a sine-free hash, so every GPU draws the same skyline.
const LIGHT_FUNCS = /* glsl */ `
float fcHash(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }

vec3 fcSkyLight(vec3 d, float detail) {
  vec3 col = fcSkyBase(d);
  float mu = max(dot(d, uSunDir), 0.0);
  col -= uSunTint * (uGlow.z * pow(mu, 720.0)); // the tight halo belongs to the sun disc: the sun lamp lights it
  vec4 hi = fcHighClouds(d);
  col = mix(col, hi.rgb, hi.a);
  vec4 lo = fcLowClouds(d, detail);
  col = mix(col, lo.rgb, lo.a);
  if (abs(d.y) < 0.4) { vec4 bk = fcBank(d); col = mix(col, bk.rgb, bk.a); }
  col = max(col, vec3(0.0));
  // keep the warm light, tame the blue: share uEnvLight.z of the saturation where blue leads red
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float cool = clamp((col.b - col.r) / max(col.b, 1e-4), 0.0, 1.0);
  float keepBlue = uEnvLight.z * mix(${LOW_SKY_BLUE.toFixed(2)}, 1.0, smoothstep(0.0, 0.6, d.y));
  col = mix(vec3(l), col, 1.0 - (1.0 - keepBlue) * cool);
  vec2 f = fcFlat(d.xz);
  if (d.y > -0.04 && d.y < 0.2) {
    // the city on the horizon: blocks in 10-degree runs, a tower here and there, roofline detail
    float u = atan(f.x, -f.y) * (0.5 / PI) + 0.5;
    float c1 = floor(u * 37.0), c2 = floor(u * 89.0), c3 = floor(u * 211.0);
    float top = 0.022 + 0.04 * fcHash(c1) + 0.07 * max(0.0, fcHash(c2 + 31.7) - 0.72) / 0.28 * fcHash(c2 + 3.1)
      + 0.008 * fcHash(c3 + 7.3);
    float albedo = 0.3 * (0.65 + 0.7 * fcHash(c2 + 11.3));
    // a facade faces back along -d: the sun lights the ones on the far side from it
    float sunOn = max(-(f.x * uSunDir.x + f.y * uSunDir.z), 0.0) * 0.75;
    vec3 facade = albedo * (uSunLight * sunOn + 0.5 * (uHemiSky + uHemiGround)) * RECIPROCAL_PI;
    facade += uEnvLight.x * (0.25 + 0.75 * fcHash(c2 + 5.7)) * vec3(0.05, 0.036, 0.021);
    facade = mix(facade, fcAir(d), uEnvLight.y);
    float building = smoothstep(-0.035, -0.02, d.y) * (1.0 - smoothstep(top - 0.004, top + 0.004, d.y));
    col = mix(col, facade, building);
  }
  if (d.y < -0.02) {
    // the street: the preset's ground, lamp-lit after dark, hazing into the air toward the horizon
    vec3 street = uEnvGround + uEnvLight.x * vec3(0.008, 0.0055, 0.003);
    street = mix(street, fcAir(d), uEnvLight.y * 0.8 * smoothstep(-0.12, -0.02, d.y));
    col = mix(col, street, 1.0 - smoothstep(-0.035, -0.02, d.y));
  }
  return col;
}
`;

function vertexShader() {
  const w = ringWeights().map((x) => x / RING_AZIMUTHS);
  const s = RING_ELEV.map((e) => Math.sin(e * Math.PI / 180));
  return /* glsl */ `
#include <common>
// the vertex stage samples the cloud texture at its base level, explicitly
#undef texture2D
#define texture2D(s, uv) textureLod(s, uv, 0.0)
attribute vec3 outputDirection;
varying vec3 vOutputDirection;
varying float vGain;
${SKY_PARS}
${LIGHT_PARS}
${SKY_FUNCS}
${LIGHT_FUNCS}
const float RING_SIN[${s.length}] = float[${s.length}](${glslFloats(s)});
const float RING_W[${w.length}] = float[${w.length}](${glslFloats(w)});
void main() {
  vOutputDirection = outputDirection;
  // the map's brightness measure (every vertex finds the same): scale it to the target
  vec2 sun = fcFlat(uSunDir.xz);
  float a0 = atan(sun.x, -sun.y);
  float m = 0.0;
  for (int i = 0; i < ${s.length}; i++) {
    float se = RING_SIN[i], ce = sqrt(max(1.0 - se * se, 0.0));
    float shift = 0.5 * float(i % 2);
    for (int j = 0; j < ${RING_AZIMUTHS}; j++) {
      float az = a0 + (float(j) + shift) * (2.0 * PI / ${RING_AZIMUTHS}.0);
      vec3 d = vec3(sin(az) * ce, se, -cos(az) * ce);
      m += RING_W[i] * dot(fcSkyLight(d, -1.0), vec3(0.2126, 0.7152, 0.0722));
    }
  }
  vGain = clamp(uEnvLight.w / max(m, 1e-4), ${GAIN_RANGE[0].toFixed(1)}, ${GAIN_RANGE[1].toFixed(1)});
  gl_Position = vec4(position, 1.0);
}
`;
}

const FRAGMENT = /* glsl */ `
#include <common>
varying vec3 vOutputDirection;
varying float vGain;
${SKY_PARS}
${LIGHT_PARS}
${SKY_FUNCS}
${LIGHT_FUNCS}
void main() {
  gl_FragColor = vec4(fcSkyLight(normalize(vOutputDirection), 1.0) * vGain, 1.0);
}
`;

const INTERNALS = ['_setSize', '_allocateTargets', '_applyPMREM'];
/** Whether this three's PMREMGenerator has the internals the sky light paints through. */
export function skyLightSupported(generator = new T.PMREMGenerator(null)) {
  return INTERNALS.every((k) => typeof generator[k] === 'function')
    && ['_lodMeshes', '_pingPongRenderTarget', '_cubeSize', '_ggxMaterial'].every((k) => k in generator);
}

/** The route's environment target: three's PMREM layout for a 128 px cube (as the street HDR's). */
export function skyLightTarget() {
  if (!skyLightSupported()) return null;
  const size = SKY_LIGHT_SIZE;
  const rt = new T.WebGLRenderTarget(3 * Math.max(size, 16 * 7), 4 * size, {
    magFilter: T.LinearFilter, minFilter: T.LinearFilter, generateMipmaps: false, type: T.HalfFloatType,
    format: T.RGBAFormat, colorSpace: T.LinearSRGBColorSpace, depthBuffer: false,
  });
  rt.texture.mapping = T.CubeUVReflectionMapping;
  rt.texture.name = SKY_LIGHT_NAME;
  rt.scissorTest = false;
  return rt;
}

/**
 * The painter for a skyLightTarget(). shared: the atmosphere's sky uniforms (art/sky.js createSkyUniforms).
 * Returns null for any other target. { needs(id), bake(state, id), dispose() }.
 */
export function createSkyLight(renderer, shared, target) {
  if (!target || target.texture?.name !== SKY_LIGHT_NAME) return null;
  const gen = new T.PMREMGenerator(renderer);
  if (!skyLightSupported(gen)) { gen.dispose(); return null; }
  const uEnvLight = { value: new T.Vector4() };
  const material = new T.ShaderMaterial({
    name: SKY_LIGHT_NAME,
    uniforms: { ...shared, uEnvLight },
    vertexShader: vertexShader(),
    fragmentShader: FRAGMENT,
    blending: T.NoBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const camera = new T.OrthographicCamera();
  let baked = null;

  // three's planes, filter material and scratch target (allocated on the GPU only while painting)
  function ready() {
    gen._setSize(SKY_LIGHT_SIZE);
    if (gen._pingPongRenderTarget === null) gen._allocateTargets().dispose(); // (its own spare target is never drawn)
    gen._lodMeshes[0].material = material;
    if (gen._lodMeshes[1]) gen._lodMeshes[1].material = gen._ggxMaterial;
  }

  // Both programs compile in the background during loading (KHR_parallel_shader_compile), for the
  // target's colour space, so the first paint does not wait on them.
  function warm() {
    if (typeof renderer.compileAsync !== 'function') return;
    ready();
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    try {
      for (const mesh of gen._lodMeshes.slice(0, 2)) renderer.compileAsync(mesh, camera).catch(() => {});
    } finally { renderer.setRenderTarget(prev); }
  }

  const onRestored = () => { baked = null; };
  renderer.domElement?.addEventListener?.('webglcontextrestored', onRestored);

  /** Paint the map for `state` (a resolved preset whose numbers are in the shared uniforms now). */
  function bake(state, id) {
    uEnvLight.value.fromArray(skyLightParams(state, id));
    const prev = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    const xr = renderer.xr?.enabled ?? false, autoClear = renderer.autoClear;
    if (renderer.xr) renderer.xr.enabled = false;
    renderer.autoClear = false;
    try {
      ready();
      const size = gen._cubeSize;
      target.scissorTest = true;
      target.viewport.set(0, 0, 3 * size, 2 * size);
      target.scissor.copy(target.viewport);
      renderer.setRenderTarget(target);
      renderer.render(gen._lodMeshes[0], camera);
      gen._applyPMREM(target);
      baked = id;
    } finally {
      renderer.setRenderTarget(prev, face, mip);
      if (renderer.xr) renderer.xr.enabled = xr;
      renderer.autoClear = autoClear;
      target.scissorTest = false;
      target.viewport.set(0, 0, target.width, target.height);
      target.scissor.copy(target.viewport);
      gen._pingPongRenderTarget?.dispose(); // GPU memory back until the next paint, as the HDR's generator did
    }
  }

  function dispose() {
    renderer.domElement?.removeEventListener?.('webglcontextrestored', onRestored);
    material.dispose();
    gen.dispose();
  }

  warm();
  return { needs: (id) => baked !== id, bake, dispose, material, uniforms: { uEnvLight } };
}
