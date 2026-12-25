// Street reflections in car paint. A car's clear coat shows the street sliding over it: a bright sky, a dark
// line of buildings at the horizon, the grey road under it, and at night the street lamps passing along the
// bonnet and lit windows along the doors. The environment picture alone (one blurred street) never moves, so
// the paint read as plastic.
//
// No extra draw, texture or render pass: the paint's own environment lookup is finished in its shader. The
// reflected ray meets an imagined street wall REACH metres away at a place fixed in the world, so the picture
// slides as the car drives and turns. Only sharp layers show it (the clear coat; a rough base keeps the
// environment picture). Not on Low (phones): the material is left as it was. ?shine=0 turns it off.
import * as T from 'three';
import { pageQuality } from '../load-time/quality.js';
import { fcUniforms } from '../../src/render/materials.ts';

const flag = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('shine');
/** Whether this page's cars get the street reflections. */
export const shineOn = pageQuality.level !== 'low' && flag !== '0';

export const SCUFFS = 6;

/** One set for every car: day brightness of the horizon, the high sky and the walls, and the share of the coat that shows the street. */
export const shine = { value: new T.Vector4(5.5, 2.2, 4, .92) };

const PARS = /* glsl */ `
uniform float fcNight;
uniform float fcHouses; // 1: rooflines go up and down; 0: one straight line, for a car with a wide curved tail
uniform vec4 fcShine;   // how bright by day: the horizon sky, the high sky, the walls; the share of the street in the coat
vec3 fcWorldFromView(vec3 v) { return (vec4(v, 0.0) * viewMatrix).xyz; }
vec3 fcStreet(vec3 env, vec3 R, float rough) {
  float sharp = 1.0 - smoothstep(0.16, 0.42, rough);
  if (sharp <= 0.0) return env;
  vec3 P = cameraPosition - fcWorldFromView(vViewPosition);
  float flat_ = max(length(R.xz), 1e-3), up = R.y / flat_;
  vec2 way = R.xz / flat_;
  const float REACH = 15.0;
  vec2 hit = P.xz + way * REACH;          // the place on the street wall, fixed in the world
  float y = 0.9 + up * REACH;             // its height over the road, m
  float along = dot(hit, vec2(0.79, 0.61)) + dot(hit, vec2(-0.61, 0.79));
  float wide = fwidth(along);
  // rooflines: smooth sums, so a curved panel never shimmers
  float roof = 3.9 + (1.5 * sin(along * 0.21) + 1.0 * sin(along * 0.57 + 1.3) + 0.6 * sin(along * 1.13 + 4.0)) * fcHouses;
  float soft = 0.4 + rough * 6.0 + wide * 0.6; // (no sharper: the meshes' packed normals would show as blocks)
  float wall = 1.0 - smoothstep(roof - soft, roof + soft, y);
  float road = 1.0 - smoothstep(-0.4 - soft * 0.5, 0.5, y);
  float detail = 1.0 - smoothstep(0.5, 2.0, wide);
  float bays = 0.5 + 0.5 * sin(along * 1.9) * detail;
  float floors = 0.5 + 0.5 * sin(y * 1.95) * detail;
  vec3 skyDay = mix(vec3(0.95, 0.99, 1.03) * fcShine.x, vec3(0.42, 0.7, 1.15) * fcShine.y, smoothstep(0.1, 1.1, up));
  // pale fronts with dark windows, over a dark row of parked cars: the row draws the line that a door shows
  vec3 wallDay = mix(vec3(0.5, 0.47, 0.42), vec3(0.1, 0.11, 0.13), smoothstep(0.1, 1.0, bays) * smoothstep(0.1, 1.0, floors) * detail) * fcShine.z;
  float row = 1.25 + 0.3 * sin(along * 1.2) * detail * fcHouses;
  wallDay = mix(vec3(0.03), wallDay, smoothstep(row - soft, row + soft, y));
  vec3 day = mix(mix(skyDay, wallDay, wall), vec3(0.075, 0.078, 0.082) * fcShine.z, road);
  vec3 col = day;
  if (fcNight > 0.01) {
    float lit = step(0.62, fract(sin(floor(along / 3.3) * 12.99 + floor(y / 3.2) * 78.23) * 43758.5));
    vec3 wallNight = vec3(0.07, 0.075, 0.1) + vec3(1.0, 0.62, 0.3) * lit * smoothstep(0.35, 0.9, bays) * smoothstep(0.3, 0.8, floors) * 4.5 * detail;
    vec3 night = mix(mix(vec3(0.16, 0.2, 0.36), wallNight, wall), vec3(0.05, 0.048, 0.05), road);
    // street lamps 7.5 m up, one each 19 m of world: a soft warm spot that runs along the car
    if (R.y > 0.06) {
      vec2 q = R.xz / R.y * 6.6, c = (fract((P.xz + q) / 19.0) - 0.5) * 19.0;
      night += vec3(1.0, 0.72, 0.42) * 20.0 * exp(-dot(c, c) * 0.42) * (1.0 - smoothstep(18.0, 42.0, length(q)));
    }
    // (the scene's reflections are halved again at full night: main.js reflectionIntensity)
    col = mix(day, night * (1.0 + smoothstep(0.7, 1.0, fcNight)), fcNight);
  }
  // (at a grazing angle the coat reflects nearly all of it: held back, so the bonnet and deck keep their lettering)
  float facing = sqrt(max(0.0, 0.5 + 0.5 * dot(R, normalize(fcWorldFromView(vViewPosition)))));
  col *= mix(0.3, 1.0, smoothstep(0.1, 0.62, facing));
  return mix(env, col, sharp * fcShine.w);
}
`;

const SCUFF_PARS = /* glsl */ `
uniform mat4 fcToCar;
uniform vec4 fcScuff[${SCUFFS}];
float fcScuffAt = 0.0;
float fcNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1, 0), vec2(127.1, 311.7)), dot(i + vec2(0, 1), vec2(127.1, 311.7)), dot(i + vec2(1, 1), vec2(127.1, 311.7)))) * 43758.5453);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}
`;
// Rubbed paint: scratches run along the car, primer grey where the hit was hardest, dull all over the patch.
const SCUFF_COLOUR = /* glsl */ `
#include <color_fragment>
{
  vec3 fcCar = (fcToCar * vec4(cameraPosition - fcWorldFromView(vViewPosition), 1.0)).xyz;
  for (int i = 0; i < ${SCUFFS}; i++) {
    if (fcScuff[i].w <= 0.0) continue;
    vec3 d = (fcCar - fcScuff[i].xyz) / vec3(0.78, 0.36, 0.85);
    fcScuffAt = max(fcScuffAt, fcScuff[i].w * (1.0 - smoothstep(0.25, 1.0, length(d))));
  }
  if (fcScuffAt > 0.0) {
    float run = fcCar.z + fcCar.x;
    float lines = fcNoise(vec2(run * 2.2, fcCar.y * 95.0)) * 0.6 + fcNoise(vec2(run * 6.0, fcCar.y * 230.0)) * 0.4;
    // (long thin bands along the car: cells of 20 by 12 cm showed as soft grey squares between the scratches)
    float patchy = fcNoise(vec2(run * 1.6, fcCar.y * 38.0) + 7.0) * 0.6 + fcNoise(vec2(run * 4.0, fcCar.y * 130.0) + 3.0) * 0.4;
    float cut = 1.0 - smoothstep(0.46, 0.7, lines + (1.0 - fcScuffAt) * 0.34);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.62 + 0.03, fcScuffAt * (0.35 + 0.5 * patchy));
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.4, 0.39, 0.37), vec3(0.13), smoothstep(0.42, 0.68, patchy)), cut * fcScuffAt * 0.85);
  }
}`;

/** The scuff uniforms of one car (scuffs.mjs fills them). */
export function scuffUniforms() {
  return { fcToCar: { value: new T.Matrix4() }, fcScuff: { value: Array.from({ length: SCUFFS }, () => new T.Vector4()) } };
}

/** Finish one car paint material in place. `scuffs`: scuffUniforms() for a car that can be marked. `look`: this car's
 *  own four numbers in place of `shine`, and straight rooflines: the supercar's bumper turns through the whole street,
 *  and a dozen houses in one panel looked like wet paint. Idempotent. */
export function streetShine(material, scuffs = null, look = null) {
  if (!shineOn || material.userData.fcShine) return material;
  material.userData.fcShine = true;
  const before = material.onBeforeCompile, key = material.customProgramCacheKey.bind(material);
  const own = Object.hasOwn(material, 'onBeforeCompile');
  const oldKey = own ? key() : '';
  material.onBeforeCompile = function (shader, renderer) {
    if (own) before.call(this, shader, renderer);
    shader.uniforms.fcNight = fcUniforms.fcNight;
    shader.uniforms.fcShine = look ? { value: new T.Vector4(...look) } : shine;
    shader.uniforms.fcHouses = { value: look ? 0 : 1 };
    const lookup = T.ShaderChunk.envmap_physical_pars_fragment.replace(
      /(vec4 envMapColor = textureCubeUV\( envMap, envMapRotation \* reflectVec, roughness \);\s*)return envMapColor\.rgb \* envMapIntensity;/,
      '$1return fcStreet( envMapColor.rgb, reflectVec, roughness ) * envMapIntensity;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <envmap_physical_pars_fragment>', PARS + (scuffs ? SCUFF_PARS : '') + lookup);
    if (scuffs) {
      Object.assign(shader.uniforms, scuffs);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <color_fragment>', SCUFF_COLOUR)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.75, fcScuffAt);')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= 1.0 - 0.85 * fcScuffAt;\n#endif');
    }
  };
  material.customProgramCacheKey = () => oldKey + '|street-shine-4' + (scuffs ? '-scuffs' : '');
  return material;
}
