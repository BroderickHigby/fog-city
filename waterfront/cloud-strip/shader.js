// The cumulus in the sky, from one baked picture (cumulus.webp, made by bake.mjs). art/sky.js splices
// STRIP_FUNCS in, so the sky dome and the water's reflections show the same clouds.
//
// The picture holds the light a cloud keeps from the left, from the right and from above, not a colour. The
// sun's bearing mixes the three, and the weather preset colours them, so one picture does every time of day.
// It covers the horizon to 34 degrees up. Above that art/sky.js draws its flat cloud layer, which only
// looks flat near the horizon.
import * as T from 'three';
import { STRIP } from './layout.mjs';

const f = (v) => Number(v).toFixed(5);

export const STRIP_PARS = /* glsl */ `
uniform sampler2D tStrip;
uniform vec2 uStrip;      // share of the sky's low clouds drawn from the strip, wrapped drift (strip widths)
uniform float uStripNear; // how much of the near bank of big clouds shows (0: only the small ones low in the sky)
`;

/** Needs fcFlat, fcSkyBase, uSunDir, uSunTint, uGlow, uLow* and tCloud from art/sky.js. */
export const STRIP_FUNCS = /* glsl */ `
#define STRIP_TOP ${f(STRIP.top)}
// lod: the mip level to read (the bearing jumps behind the viewer, so it cannot come from derivatives).
// Crossing the city slides them past a little; much more would stretch them, because the slide turns with the bearing.
vec4 fcStripAt(float u, float v, float lod) {
  return v < 1.0 ? textureLod(tStrip, vec2(u, 1.0 - v), lod) : vec4(0.0);
}
vec4 fcStripClouds(vec3 d, float lod) {
  float el = asin(clamp(d.y, 0.0, 1.0));
  if (el >= STRIP_TOP) return vec4(0.0);
  vec2 look = fcFlat(d.xz);
  float past = dot(cameraPosition.xz, vec2(-look.y, look.x));
  // Each district has its own part of the sky: the whole of it turns slowly as you cross the city, and the wave shifts.
  float turn = dot(cameraPosition.xz, vec2(1.0 / 5200.0, 1.0 / 7300.0));
  float u = (atan(d.x, -d.z) + turn + past / 36000.0) * ${f(1 / STRIP.span)} + uStrip.y;
  // Two banks from one picture: the near one grows and shrinks with a slow wave, and a smaller one stands
  // behind it, turned round and further away, so no two parts of the sky show the same row of clouds.
  float wave = textureLod(tCloud, vec2(u * 0.5 + 0.13, 0.37 + turn * 0.21), 3.0).r;
  float tall = 0.62 + 0.9 * wave;
  vec4 c = uStripNear > 0.0 ? fcStripAt(u, el / STRIP_TOP * tall, lod) : vec4(0.0);
  c.a *= uStripNear;
  float back = -(atan(d.x, -d.z) + turn + past / 80000.0) * ${f(2 / STRIP.span)} + 0.41 - uStrip.y;
  vec4 b = fcStripAt(back, el / STRIP_TOP * (3.1 - 1.2 * wave), lod + 1.0);
  // Without the near bank the sky is a calm one: wide stretches of it have no heaped clouds at all.
  if (uStripNear < 1.0) {
    float some = textureLod(tCloud, vec2(back * 0.5 + 0.6, 0.83 + turn * 0.17), 3.5).g;
    b.a *= mix(smoothstep(0.44, 0.6, some), 1.0, uStripNear);
  }
  b = vec4(b.g, b.r, b.b, b.a);    // turned round: its left is the picture's right
  float keep = b.a * (1.0 - c.a), whole = c.a + keep;
  c = whole > 0.0 ? vec4((c.rgb * c.a + b.rgb * keep) / whole, whole) : vec4(0.0);
  if (c.a <= 0.004) return vec4(0.0);
  // Finer wisps on the edges, slowly moving, so a cloud is never quite the same twice.
  float wisp = textureLod(tCloud, vec2(u * 7.0 + uWindHigh.x * 3.0, el * 4.5), 0.0).b;
  float a = clamp(c.a + (wisp - 0.55) * 2.6 * c.a * (1.0 - c.a), 0.0, 1.0);
  vec2 ahead = fcFlat(d.xz), sun = fcFlat(uSunDir.xz);
  float side = dot(sun, vec2(-ahead.y, ahead.x)), behind = -dot(sun, ahead);
  float level = sqrt(max(1.0 - uSunDir.y * uSunDir.y, 0.0));
  float fromSide = (side > 0.0 ? c.g : c.r) * abs(side) * level;
  float fromBehind = clamp((c.r + c.g) * 0.62, 0.0, 1.0) * max(behind, 0.0) * level;
  float light = fromSide + fromBehind + c.b * (max(uSunDir.y, 0.0) + 0.3);
  vec3 col = mix(uLowShade, uLowLit, smoothstep(0.16, 1.12, light));
  // Against the sun the thin edges glow and the middle stays dark.
  float mu = max(dot(d, uSunDir), 0.0);
  col += uSunTint * ((uGlow.y * 0.5 * pow(mu, 10.0) + uGlow.x * 0.25 * pow(mu, 3.0)) * (1.0 - a * 0.9));
  // Far clouds sink into the air near the horizon.
  float air = 1.0 - smoothstep(0.03, 0.24, d.y);
  col = mix(col, fcSkyBase(normalize(vec3(d.x, 0.03, d.z))), air * 0.62);
  return vec4(col, a * uLow.w * smoothstep(0.004, 0.035, d.y));
}
`;

/** Mip level for a pixel that covers `px` radians. */
export const STRIP_LOD = `log2(max(px * ${f(STRIP.width / STRIP.span * 0.55)}, 1.0))`;

const url = new URL('./cumulus.webp', import.meta.url).href;

/** The picture as a texture. `userData.ready` turns true once it is on the GPU: until then the sky keeps its flat clouds. */
export function stripTexture() {
  if (typeof document === 'undefined') { // Node specs: a clear sky
    const t = new T.DataTexture(new Uint8Array([160, 160, 160, 0]), 1, 1);
    t.needsUpdate = true;
    t.userData.ready = true;
    return t;
  }
  const t = new T.TextureLoader().load(url);
  t.onUpdate = () => { t.userData.ready = true; };
  t.flipY = false;
  t.colorSpace = T.NoColorSpace; t.userData.fcNumbers = true; // (air-perf/texture-gate.js: whole on a computer)
  t.wrapS = T.RepeatWrapping;
  t.wrapT = T.ClampToEdgeWrapping;
  t.minFilter = T.LinearMipmapLinearFilter;
  t.magFilter = T.LinearFilter;
  t.anisotropy = 1;
  return t;
}
