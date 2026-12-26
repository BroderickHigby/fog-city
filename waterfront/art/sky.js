// Camera-centred sky: gradient, sun and glow, three cloud layers, and a display-space band that
// melts the horizon into the scene fog colour. The same GLSL lights the water's reflections, the
// distant hills' aerial perspective and the environment map, so every part agrees.
//
// The dome is drawn at the far plane (z = w, as three.js draws its own background), after every
// opaque object, so early depth rejection skips the pixels the city already covers.
import * as T from 'three';
import { STARLIGHT } from './starlight.js';
import { STRIP_PARS, STRIP_FUNCS, STRIP_LOD } from '../cloud-strip/shader.js';

export const SKY_PARS = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunTint;
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uHorizon;    // horizon away from the sun
uniform vec3 uHorizonSun; // horizon under the sun
uniform vec3 uHaze;       // ~4 degrees up, away from the sun (dusk: the pink anti-twilight)
uniform vec3 uHazeSun;    // ~4 degrees up, toward the sun (dusk: pale gold)
uniform vec4 uSkyShape;   // warm power, haze stop sin(elev), mid stop sin(elev), starlight
uniform vec4 uGlow;       // wide, mid, tight glow; sun disc radiance
uniform vec2 uSunCos;     // cos(outer radius), cos(inner radius)
uniform vec2 uBand;       // sin(elevation) where the fog band starts and ends
uniform vec4 uLow;        // cover, altitude m, softness, opacity
uniform vec3 uLowLit;
uniform vec3 uLowShade;
uniform vec4 uHigh;       // cover, altitude m, softness, opacity
uniform vec3 uHighLit;
uniform vec3 uHighShade;
uniform vec2 uHighDir;    // unit wind direction of the high layer (streak axis)
uniform vec4 uBank;       // amount, height sin(elev), centre azimuth rad, half width rad
uniform vec4 uBankColor;  // rgb, rim light
uniform vec4 uWindLow;    // wrapped offsets (m): banks xy, detail zw
uniform vec4 uWindHigh;   // wrapped offsets (tile units): high xy; bank drift z
uniform sampler2D tCloud;
${STRIP_PARS}`;

export const SKY_FUNCS = /* glsl */ `
vec2 fcFlat(vec2 v) { float l = length(v); return l > 1e-4 ? v / l : vec2(0.0, -1.0); }

// Four stops up the sky: horizon, haze (about 4 degrees), mid (about 19 degrees), zenith. The two
// low stops change with azimuth from the side away from the sun to the side facing it. A plain
// two-stop blend from peach to blue passes through mauve; real dusk goes through pale gold.
vec3 fcSkyBase(vec3 d) {
  float y = max(d.y, 0.0);
  // clamp: a dot of unit vectors can land a hair outside [-1, 1], and pow() of a negative is NaN
  float cosAz = clamp(dot(fcFlat(d.xz), fcFlat(uSunDir.xz)), -1.0, 1.0);
  float side = 0.5 + 0.5 * cosAz;
  float warm = pow(side, uSkyShape.x);
  vec3 c0 = mix(uHorizon, uHorizonSun, warm);
  vec3 c1 = mix(uHaze, uHazeSun, pow(side, uSkyShape.x * 1.4));
  // piecewise linear in sqrt(elevation): no flat spots at the stops, so no visible bands
  float t = sqrt(y), t1 = sqrt(uSkyShape.y), t2 = sqrt(uSkyShape.z);
  vec3 col;
  if (t < t1) col = mix(c0, c1, t / t1);
  else {
    // The two upper blends overlap around the mid stop. A hard change of slope there drew a visible
    // line across the dusk sky.
    vec3 lower = mix(c1, uMid, min((t - t1) / (t2 - t1), 1.2));
    vec3 upper = mix(uMid, uZenith, max((t - t2) / (1.0 - t2), -0.12));
    col = max(mix(lower, upper, smoothstep(t2 - 0.1, t2 + 0.14, t)), vec3(0.0));
  }
  float mu = max(dot(d, uSunDir), 0.0);
  col += uSunTint * (uGlow.x * pow(mu, 3.0) * exp(-y * 9.0) + uGlow.y * pow(mu, 42.0) + uGlow.z * pow(mu, 720.0));
  return col;
}

// The colour of the air itself near the horizon in direction d: the horizon blend plus only the
// broad forward-scatter glow. Hills and far water fade toward this, not toward the sun's halo,
// so land against the sunset stays a dark silhouette instead of turning into a bright smear.
vec3 fcAir(vec3 d) {
  float cosAz = clamp(dot(fcFlat(d.xz), fcFlat(uSunDir.xz)), -1.0, 1.0);
  float side = 0.5 + 0.5 * cosAz;
  vec3 c = mix(uHorizon, uHorizonSun, pow(side, uSkyShape.x));
  float mu = max(dot(normalize(vec3(d.x, 0.0, d.z) + vec3(0.0, 1e-4, 0.0)), uSunDir), 0.0);
  return c + uSunTint * (uGlow.x * 0.5 * pow(mu, 3.0));
}

// Low banks (stratocumulus) on a flat layer. detail < 0: one fetch, for reflections.
vec4 fcFlatClouds(vec3 d, float detail) {
  if (uLow.x <= 0.001 || d.y < 0.008) return vec4(0.0);
  float dist = uLow.y / d.y;
  vec2 p = d.xz * dist;
  float range = 1.0 - smoothstep(24000.0, 72000.0, dist);
  vec4 a = texture2D(tCloud, (p + uWindLow.xy) * (1.0 / 32000.0));
  // fBm sums bunch around 0.5; stretch them so cover reads as the share of sky covered
  float shape = 0.5 + (a.r * 0.6 + a.g * 0.4 - 0.5) * 3.0;
  float dens = shape;
  if (detail > 0.0) {
    vec4 b = texture2D(tCloud, (p + uWindLow.zw) * (1.0 / 6400.0));
    dens += (b.g * 0.42 + b.b * 0.38 + b.a * 0.2 - 0.5) * 1.1 * detail;
    // overhead the banks are close: erode their edges with a finer scale (1600 m tile)
    float overhead = smoothstep(0.15, 0.45, d.y);
    if (overhead > 0.0) dens += (texture2D(tCloud, (p + uWindLow.zw) * (1.0 / 1600.0)).b - 0.5) * 0.2 * overhead;
  }
  float c0 = 1.0 - uLow.x;
  float alpha = smoothstep(c0, c0 + uLow.z, dens) * uLow.w * range;
  if (alpha <= 0.002) return vec4(0.0);
  float core = smoothstep(c0, c0 + uLow.z * 3.0, dens);
  float rim = 0.5;
  if (detail >= 0.0) {
    vec2 toSun = fcFlat(uSunDir.xz) * 1500.0;
    vec4 s = texture2D(tCloud, (p + toSun + uWindLow.xy) * (1.0 / 32000.0));
    rim = clamp(0.55 + (shape - (0.5 + (s.r * 0.6 + s.g * 0.4 - 0.5) * 3.0)) * 1.8, 0.0, 1.0);
  }
  float side = clamp(0.5 + 0.5 * dot(fcFlat(d.xz), fcFlat(uSunDir.xz)), 0.0, 1.0);
  float light = clamp(rim * 0.5 + pow(side, 2.2) * 0.62 - core * 0.38, 0.0, 1.0);
  vec3 col = mix(uLowShade, uLowLit, light);
  float mu = max(dot(d, uSunDir), 0.0);
  col += uSunTint * (uGlow.y * 0.07 * pow(mu, 10.0) * (1.0 - core));
  col = mix(col, fcSkyBase(normalize(vec3(d.x, 0.02, d.z))), smoothstep(6000.0, 52000.0, dist) * 0.82);
  return vec4(col, alpha);
}

${STRIP_FUNCS}
// The low clouds: the baked cumulus up to 34 degrees, the flat layer above it and in thick fog.
vec4 fcLowClouds(vec3 d, float detail) {
#ifdef FC_ENV
  return fcFlatClouds(d, detail);   // made once at the start, before the strip has arrived
#else
  float px = length(fwidth(d));
  if (uStrip.x <= 0.001) return fcFlatClouds(d, detail);
  float high = smoothstep(0.5, 0.72, d.y), flatShare = max(1.0 - uStrip.x, high * 0.7);
  vec4 near = high < 1.0 ? fcStripClouds(d, detail < 0.0 ? 4.0 : ${STRIP_LOD}) : vec4(0.0);
  near.a *= uStrip.x;
  if (flatShare <= 0.001) return near;
  vec4 flatC = fcFlatClouds(d, detail);
  flatC.a *= flatShare;
  float a = near.a + flatC.a * (1.0 - near.a);
  return a > 0.002 ? vec4((near.rgb * near.a + flatC.rgb * flatC.a * (1.0 - near.a)) / a, a) : vec4(0.0);
#endif
}

// High streaks (cirrus, altocumulus), stretched along the upper wind.
vec4 fcHighClouds(vec3 d) {
  if (uHigh.x <= 0.001 || d.y < 0.02) return vec4(0.0);
  float dist = uHigh.y / d.y;
  vec2 p = d.xz * dist + cameraPosition.xz * 1.6;   // moves on faster than you do, so districts differ
  vec2 q = vec2(dot(p, uHighDir), dot(p, vec2(-uHighDir.y, uHighDir.x)) * 2.6) * (1.0 / 52000.0) + uWindHigh.xy;
  // Soft copies of the picture, softer still far away: a veil of ice, not brush strokes.
  float soft = 3.0 + log2(1.0 / max(d.y, 0.02)) * 0.6;
  vec4 a = textureLod(tCloud, q, soft);
  // the second read is drawn out along the wind: fibres of ice, not flakes
  vec4 b = textureLod(tCloud, q * vec2(1.0, 4.0) + vec2(0.37, 0.11), soft + 1.0);
  float dens = 0.5 + (a.r * 0.6 + a.g * 0.18 + b.g * 0.22 - 0.5) * 1.9;
  float c0 = 1.0 - uHigh.x;
  float alpha = smoothstep(c0 - 0.16, c0 + uHigh.z * 1.8, dens) * uHigh.w * (1.0 - smoothstep(50000.0, 170000.0, dist));
  if (alpha <= 0.002) return vec4(0.0);
  float side = clamp(0.5 + 0.5 * dot(fcFlat(d.xz), fcFlat(uSunDir.xz)), 0.0, 1.0);
  vec3 col = mix(uHighShade, uHighLit, pow(side, 1.6));
  float mu = max(dot(d, uSunDir), 0.0);
  col += uSunTint * (uGlow.y * 0.12 * pow(mu, 8.0));
  col = mix(col, fcSkyBase(normalize(vec3(d.x, 0.03, d.z))), smoothstep(22000.0, 130000.0, dist) * 0.7);
  return vec4(col, alpha);
}

// The marine layer waiting on the horizon outside the Gate: a lumpy band in one compass sector.
vec4 fcBank(vec3 d) {
  if (uBank.x <= 0.001) return vec4(0.0);
  float az = atan(d.x, -d.z);
  float dAz = abs(mod(az - uBank.z + PI, 2.0 * PI) - PI);
  float sector = 1.0 - smoothstep(uBank.w * 0.45, uBank.w, dAz);
  if (sector <= 0.0) return vec4(0.0);
  float u = az / (2.0 * PI);
  // A low wall of fog: long gentle swells along the horizon, soft rounded tops, no spikes.
  float n1 = textureLod(tCloud, vec2(u * 4.0 + uWindHigh.z, 0.29), 0.0).r;
  float n2 = textureLod(tCloud, vec2(u * 13.0 - uWindHigh.z * 2.0, 0.71), 0.0).g;
  float top = uBank.y * sector * (0.35 + 0.9 * n1 + 0.22 * (n2 - 0.5));
  if (top <= 0.0005) return vec4(0.0);
  float h = d.y / top;   // 0 at the waterline, 1 at the top of the bank
  float alpha = (1.0 - smoothstep(0.35, 1.0, h)) * uBank.x;
  // the inside of the bank: faint vertical billows drifting with it
  float n3 = textureLod(tCloud, vec2(u * 29.0 + uWindHigh.z * 3.0, clamp(h, 0.0, 1.0) * 0.18 + 0.4), 0.0).b;
  float rimBand = smoothstep(0.3, 1.0, h);
  float mu = max(dot(d, uSunDir), 0.0);
  vec3 col = uBankColor.rgb * (0.88 + 0.16 * n3 + 0.12 * clamp(h, 0.0, 1.0));
  col += uSunTint * (uBankColor.a * (uGlow.x * 0.7 * pow(mu, 6.0) + uGlow.y * 0.3 * pow(mu, 30.0)) * rimBand);
  return vec4(col, alpha);
}
`;

const VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
#ifdef FC_REVERSED_DEPTH
  p.z = 0.0;
#else
  p.z = p.w;
#endif
  gl_Position = p;
}
`;

const FRAGMENT = /* glsl */ `
#include <common>
#include <dithering_pars_fragment>
${SKY_PARS}
uniform vec3 fogColor;
uniform vec3 uEnvGround;
varying vec3 vDir;
${SKY_FUNCS}
${STARLIGHT}
void main() {
  vec3 d = normalize(vDir);
  vec3 col = fcSkyBase(d);
#ifndef FC_ENV
  if (uSkyShape.w > 0.0) col += fcStars(d) * uSkyShape.w;
  float mu = dot(d, uSunDir);
  col += uSunTint * (uGlow.w * smoothstep(uSunCos.x, uSunCos.y, mu) * smoothstep(-0.004, 0.012, d.y));
#endif
  vec4 hi = fcHighClouds(d);
  col = mix(col, hi.rgb, hi.a);
  vec4 lo = fcLowClouds(d, 1.0);
  col = mix(col, lo.rgb, lo.a);
  vec4 bk = fcBank(d);
  col = mix(col, bk.rgb, bk.a);
#ifdef FC_ENV
  col = mix(col, uEnvGround, 1.0 - smoothstep(-0.22, 0.0, d.y));
#endif
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
#ifndef FC_ENV
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 1.0 - smoothstep(uBand.x, uBand.y, d.y));
#endif
  #include <dithering_fragment>
}
`;

/** Shared uniform objects: every atmosphere material holds these same {value} wrappers. */
export function createSkyUniforms(cloudTexture, strip = null) {
  const v3 = () => ({ value: new T.Vector3() });
  return {
    uSunDir: { value: new T.Vector3(0, 1, 0) },
    uSunTint: v3(), uZenith: v3(), uMid: v3(), uHorizon: v3(), uHorizonSun: v3(), uHaze: v3(), uHazeSun: v3(),
    uSkyShape: { value: new T.Vector4() },
    uGlow: { value: new T.Vector4() }, uSunCos: { value: new T.Vector2(0.9999, 1) },
    uBand: { value: new T.Vector2(0, 0.02) },
    uLow: { value: new T.Vector4() }, uLowLit: v3(), uLowShade: v3(),
    uHigh: { value: new T.Vector4() }, uHighLit: v3(), uHighShade: v3(),
    uHighDir: { value: new T.Vector2(1, 0) },
    uBank: { value: new T.Vector4() }, uBankColor: { value: new T.Vector4() },
    uWindLow: { value: new T.Vector4() }, uWindHigh: { value: new T.Vector4() },
    uEnvGround: v3(),
    uSunLight: v3(), uHemiSky: v3(), uHemiGround: v3(),
    tCloud: { value: cloudTexture },
    tStrip: { value: strip }, uStripNear: { value: 1 },
    uStrip: { value: new T.Vector2() },
  };
}

/** Per-material fog uniforms; three.js fills them from scene.fog every frame. */
export function fogUniforms() {
  return T.UniformsUtils.clone(T.UniformsLib.fog);
}

export function createSkyMaterial(shared, { env = false, reversedDepth = false } = {}) {
  const defines = {};
  if (env) defines.FC_ENV = '';
  if (reversedDepth) defines.FC_REVERSED_DEPTH = '';
  return new T.ShaderMaterial({
    name: env ? 'fc-sky-env' : 'fc-sky',
    uniforms: { ...shared, ...fogUniforms() },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    defines,
    side: T.BackSide,
    depthWrite: false,
    depthTest: true,
    depthFunc: T.LessEqualDepth,
    fog: true,
    // The environment is linear HDR: dithering there would push black below zero.
    dithering: !env,
  });
}

export function createSkyMesh(material) {
  const mesh = new T.Mesh(new T.SphereGeometry(1, 32, 16), material);
  mesh.name = 'atmosphere-sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1002;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

// ---- CPU mirror of fcSkyBase at the horizon, for the scene fog colour ----

const flat = (x, z) => { const l = Math.hypot(x, z); return l > 1e-4 ? [x / l, z / l] : [0, -1]; };

/** Linear sky radiance on the horizon at compass azimuth `az` (radians), bank included. */
export function horizonRadiance(s, az) {
  const dx = Math.sin(az), dz = -Math.cos(az);
  const [sx, sz] = flat(s.sunDir[0], s.sunDir[2]);
  const cosAz = Math.min(1, Math.max(-1, dx * sx + dz * sz));
  const w = (0.5 + 0.5 * cosAz) ** s.warmPow;
  const mu = Math.max(dx * s.sunDir[0] + dz * s.sunDir[2], 0);
  const glow = s.glowWide * mu ** 3 + s.glowMid * mu ** 42 + s.glowTight * mu ** 720;
  const out = [0, 0, 0];
  for (let i = 0; i < 3; i++) out[i] = s.horizon[i] + (s.horizonSun[i] - s.horizon[i]) * w + s.sunTint[i] * glow;
  // The marine layer covers the horizon in its sector; blend its average tone in.
  const dAz = Math.abs(((az - s.bankAz + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
  const e0 = s.bankHalfWidth * 0.45, e1 = s.bankHalfWidth;
  const t = Math.min(1, Math.max(0, (dAz - e0) / Math.max(e1 - e0, 1e-4)));
  const sector = 1 - t * t * (3 - 2 * t);
  const k = s.bankAmount * sector * 0.85;
  for (let i = 0; i < 3; i++) out[i] += (s.bankColor[i] - out[i]) * k;
  return out;
}
