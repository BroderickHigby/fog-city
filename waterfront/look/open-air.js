// Two things the open sky does to a street, for the finish (look/post.js).
//
// Open sky: a street between tall buildings sees a strip of sky, a square sees all of it. The fill lights reach
// both the same, so here each point of the picture looks round itself in the city's roof heights (the far city's
// mask, already loaded) and loses the part of the sky the buildings hide; the light they throw back is a little
// warmer. It is made in the occlusion pass, at its size, and takes that pass's free channel: no new picture,
// nothing to download. The eye opens up in there too: the camera looks round itself the same way, once a frame,
// and the picture is lifted by what it finds, so the street keeps its shading without going gloomy (the sky
// itself is left alone, as a camera's local tone does).
//
// Haze: the air between the eye and a wall takes the colour of the sky low down behind it (warm toward the sun,
// blue away from it) and thins with height, so far streets sit in the same light as the sky.
//
// Strengths are per weather (look/settings.js, `openSky` and `veil`). ?openSky=0 and ?veil=0 turn them off.
import * as T from 'three';
import { MASK } from '../far-city/mask-layout.mjs';
import { acesFilmic } from '../art/tonemap.js';

/** Metres along each look, before the jitter. */
export const STEPS = Object.freeze([9, 20, 42, 85, 170]);
/** Metres at which the open sky starts to give way, and where it has gone: the far city shades its own streets. */
export const FADE = Object.freeze([450, 800]);
/** What a point with no sky at all keeps of the fill: light from the walls and the street. */
export const BOUNCE = Object.freeze([0.68, 0.57, 0.46]);

/** The share of the fill a level point or a wall gets when buildings stand to this sine of elevation all round. */
export const openShare = (sine, wall = false) => (wall ? Math.max(0, 1 - 1.27 * sine + 0.27 * sine ** 3) : 1 - sine * sine);

/** Haze along a ray (0 clear, 1 all haze): `rise` metres it climbs, from `eye` metres up, air thinning over `scale`. */
export function hazeShare(density, distance, eye, rise, scale) {
  const x = Math.min(60, Math.max(-8, rise / scale)), mean = Math.abs(x) < 0.02 ? 1 - x / 2 : (1 - Math.exp(-x)) / x;
  return 1 - Math.exp(-density * distance * Math.exp(-Math.max(0, eye) / scale) * mean);
}

/** For the occlusion pass. SKY_LOOKS: directions a pixel. at: world; n: world normal; spin: 0..1 a pixel. */
export const OPEN_SKY_GLSL = /* glsl */ `
uniform sampler2D tRoofs;      // the far city's mask: roof heights in its blue
uniform float uOpenSky;        // 0 off
uniform mat3 uSkyToWorld;
uniform vec3 uSkyEye;
float openSky(vec3 at, vec3 n, float spin) {
  float side = clamp(length(n.xz) * 1.25 - 0.25, 0.0, 1.0);
  vec2 out2 = side > 0.0 ? normalize(n.xz) : vec2(0.0);
  vec2 from = at.xz + out2 * side * 5.0;   // clear of the wall's own roof
  float sum = 0.0, weight = 0.0;
  for (int i = 0; i < SKY_LOOKS; i++) {
    float a = (float(i) + spin) * ${(Math.PI * 2).toFixed(6)} / float(SKY_LOOKS);
    vec2 dir = vec2(cos(a), sin(a));
    float w = mix(1.0, max(dot(dir, out2), 0.0), side);
    if (w <= 0.01) continue;
    float stretch = 0.8 + 0.45 * fract(spin * 7.0 + float(i) * 0.618), rise = 0.0;
${STEPS.map((m) => `    { float m = ${m.toFixed(1)} * stretch; rise = max(rise, (textureLod(tRoofs, (from + dir * m - vec2(${MASK.x0.toFixed(1)}, ${MASK.z0.toFixed(1)})) / ${MASK.spanM.toFixed(1)}, 0.0).b * ${(255 * MASK.heightStep).toFixed(1)} - at.y - 1.0) / m); }`).join('\n')}
    float s = rise / sqrt(1.0 + rise * rise);
    sum += w * mix(1.0 - s * s, max(1.0 - 1.27 * s + 0.27 * s * s * s, 0.0), side);
    weight += w;
  }
  return weight > 0.0 ? sum / weight : 1.0;
}`;

/** How far the eye opens where no sky is seen (1 in the open). */
export const EYE = 0.95;
/** For the composite's vertex shader: the lift for all but the sky, from the sky the camera sees. */
export const EYE_GLSL = /* glsl */ `
#define SKY_LOOKS 12
${OPEN_SKY_GLSL}
varying float vEye;
void eye() { vEye = uOpenSky > 0.0 ? 1.0 + ${EYE.toFixed(2)} * uOpenSky * (1.0 - openSky(uSkyEye, vec3(0.0, 1.0, 0.0), 0.0)) : 1.0; }`;

/** For the composite, after castShade (look/far-shadow.js), whose picture says where the sun gets in. */
export const OPEN_AIR_GLSL = /* glsl */ `
uniform float uOpen;        // open sky: strength
uniform vec4 uVeil;         // haze a metre, height it thins over (m), furthest metre, how fast it warms toward the sun
uniform vec3 uVeilAway;     // the low sky away from the sun, under it (display colours, linear)
uniform vec3 uVeilSun;
uniform vec3 uVeilDir;      // toward the sun (world)
varying float vEye;
// brighter in the middle, black and white stay where they are
vec3 openEye(vec3 lin) { return lin * vEye / (1.0 + lin * (vEye - 1.0)); }
vec3 openShade(vec3 lin, float sky, vec3 at, vec3 n, float dist) {
  // The sun's light does not come from the open sky: a sunlit face loses only its smaller share of fill.
  float sunny = max(dot(n, uVeilDir), 0.0);
  if (uCast.w > 0.0) {
    vec2 uv = (at.xz + n.xz * 6.5 - vec2(${MASK.x0.toFixed(1)}, ${MASK.z0.toFixed(1)})) / ${MASK.spanM.toFixed(1)};
    sunny *= 1.0 - smoothstep(0.8, 3.2, texture2D(tCast, uv).r - at.y);
  }
  vec3 fill = vec3(0.30, 0.345, 0.43) / (vec3(0.30, 0.345, 0.43) + sunny);
  vec3 left = mix(vec3(${BOUNCE.map((v) => v.toFixed(3)).join(', ')}), vec3(1.0), sky);
  return lin * mix(vec3(1.0), left, fill * uOpen * (1.0 - smoothstep(${FADE[0].toFixed(1)}, ${FADE[1].toFixed(1)}, dist)));
}
vec3 veil(vec3 lin, vec3 way, float dist) {   // way: from the eye to the point, dist: metres
  float reach = min(dist, uVeil.z);           // past the furthest metre that counts, neither length nor height adds more
  float x = clamp(way.y * reach / max(dist, 0.01) / uVeil.y, -8.0, 60.0), mean = abs(x) < 0.02 ? 1.0 - 0.5 * x : (1.0 - exp(-x)) / x;
  float column = uVeil.x * reach * exp(-max(uEye.y, 0.0) / uVeil.y) * mean;
  // (rounding can take the dot product just past -1, and pow of a negative number is undefined)
  float side = max(0.5 + 0.5 * dot(normalize(way.xz + vec2(1e-4)), normalize(uVeilDir.xz + vec2(1e-4))), 0.0);
  // blue light is scattered most, so it fills in first
  return mix(mix(uVeilAway, uVeilSun, pow(side, uVeil.w)), lin, exp(-column * vec3(0.86, 1.0, 1.24)));
}`;

let roofs = null;
/** The far city hands over its mask when it has loaded (null when it goes). */
export function setRoofs(texture) { roofs = texture; }
/** The mask, once its picture is on the graphics card's list (version 0: the texture gate still holds it back). */
export const roofMask = () => (roofs?.version ? roofs : null);

const away = new T.Vector3(), under = new T.Vector3();
/** The haze's two colours from the sky's own uniforms (art/sky.js), as the finish's linear display colours. */
export function veilColors(uniforms, exposure = 1) {
  if (!uniforms?.uHaze) return null;
  away.fromArray(acesFilmic(uniforms.uHaze.value.toArray(), exposure));
  under.fromArray(acesFilmic(uniforms.uHazeSun.value.toArray(), exposure));
  return { away, sun: under, warm: uniforms.uSkyShape.value.x * 1.4 };
}
