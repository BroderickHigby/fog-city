// The ground between the lawns of a city park, from its baked plan (make-parks.py): asphalt paths with worn, ragged
// edges, planted beds with bark and ivy, green courts and rubber play areas, the earth of ball fields, and the lawns the survey left out.
import * as T from 'three';
import { grassNoiseGLSL } from '../../src/render/grass-noise.ts';
import { lawnBlades, LAWN_BLADES_GLSL } from '../landscape/lawn-blades.js';
import { MOWN_PARS, MOWN_DEEP, MOWN_DRY } from '../landscape/mown-lawn.mjs';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';

const vec = (v) => `vec3(${v.map((x) => x.toFixed(4)).join(',')})`;
let shared = null;
function textures(renderer) {
  if (shared) return shared;
  const loader = new T.TextureLoader(), anisotropy = Math.min(8, renderer?.capabilities?.getMaxAnisotropy?.() ?? 4);
  const tile = (url, space) => { const t = loader.load(url); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = anisotropy; t.colorSpace = space; return t; };
  return (shared = {
    turf: tile(new URL('../landscape/turf-detail.webp', import.meta.url).href, T.NoColorSpace),
    asphalt: tile(CITY_ASSET_ROOT + 'textures/surfaces/asphalt_albedo.webp', T.SRGBColorSpace),
  });
}

export const PLAN_GLSL = /* glsl */ `
varying vec2 planXZ;
uniform sampler2D planMap, fcTurfScan, planAsphalt;
uniform vec4 planFrame;
#ifdef PLAN_GRANITE
uniform vec4 planStone;
#endif
${grassNoiseGLSL('lawn')}
${LAWN_BLADES_GLSL}${MOWN_PARS}
vec4 planGround(vec2 xz, vec3 toEye) {
  vec3 p = texture2D(planMap, (xz - planFrame.xy) / planFrame.zw).rgb;
  float pixel = max(length(dFdx(xz)), length(dFdy(xz))), fine = 1. - smoothstep(.02, .5, pixel);
  float grain = texture2D(fcTurfScan, xz * .87).b, clump = texture2D(fcTurfScan, mat2(.8,.6,-.6,.8) * xz * .093).b;
  float n = lawnNoise(xz * .9), broad = lawnNoise(xz * .13 + 11.);
  // Metres inside the path's edge; grass creeps over it.
  float d = (p.r * 255. - 128.) / 24.;
#ifndef PLAN_GRANITE
  d += fine * ((grain - .5) * .16 + (n - .5) * .14);
#endif
  float onPath = smoothstep(-pixel - .02, pixel + .02, d);
  float onBed = smoothstep(.35, .65, p.g + fine * (grain - .5) * .3) * (1. - onPath);
  float paved = smoothstep(.62, .72, p.b);
  float onLawn = smoothstep(.12, .3, p.b) * (1. - smoothstep(.42, .49, p.b));
  // The skinned infield of a ball field: raked red-brown earth, its edge a little ragged.
  float earthy = p.b + fine * (grain - .5) * .03;
  float onEarth = smoothstep(.43, .49, earthy) * (1. - smoothstep(.6, .66, p.b)) * (1. - onPath);
  vec3 asphalt = mix(vec3(.17, .165, .155), texture2D(planAsphalt, xz / 3.).rgb * 1.45, .6 * fine) * (.86 + .28 * broad);
  asphalt = mix(asphalt, vec3(.15, .125, .085), .55 * (1. - smoothstep(0., .45, d)) * n);
#ifdef PLAN_GRANITE
  // A paved square: granite slabs 0.9 by 1.35 m in three grays, a dark band every 8.1 m both ways, swept joints. The
  // pattern runs with the streets round it, and each part fades before it is finer than a pixel.
  vec2 at = xz - planStone.xy; at = vec2(dot(at, planStone.zw), at.y * planStone.z - at.x * planStone.w) * vec2(1., -1.);
  vec2 course = vec2(at.x / 1.35 + .5 * mod(floor(at.y / .9), 2.), at.y / .9), id = floor(course), inSlab = fract(course) * vec2(1.35, .9);
  float shade = lawnHash(id), seam = min(min(inSlab.x, 1.35 - inSlab.x), min(inSlab.y, .9 - inSlab.y));
  vec2 ring = abs(mod(at + 4.05, 8.1) - 4.05);
  float band = 1. - smoothstep(.45 - pixel, .45 + pixel, min(ring.x, ring.y));
  float near = 1. - smoothstep(.12, .5, pixel);
  vec3 slab = mix(vec3(.335, .315, .285), mix(vec3(.27, .255, .232), vec3(.39, .37, .335), step(.35, shade) * .5 + step(.8, shade) * .5), near);
  slab = mix(slab, vec3(.165, .16, .155) * (.9 + .2 * mix(.5, shade, near)), band);
  slab *= (1. - .42 * near * (1. - smoothstep(.004, .004 + max(pixel, .008), seam))) * (.9 + .2 * broad) * (1. + fine * (grain - .5) * .2);
  // Rain and shoes leave it darker beside walls and beds.
  asphalt = slab * (1. - .22 * (1. - smoothstep(0., .9, d)) * (.5 + n));
#endif
  // Leaf litter with low ground cover in it (cover.mjs grows the standing leaves): leaves the size of a hand at the
  // feet, clumps farther off. The painted blades, read larger and turned, are the light and shade on the leaves.
  float leaf = texture2D(lawnBladesMap, mat2(.6,.8,-.8,.6) * xz * .31).r - .5, small = texture2D(lawnBladesMap, xz * 1.3).r - .5;
  float cover = smoothstep(.3, .56, lawnNoise(xz * .42 + 5.) * .5 + clump * .5 + (grain - .5) * .5 + leaf * .7 + (broad - .5) * .3);
  vec3 litter = mix(vec3(.062, .05, .031), vec3(.13, .1, .058), smoothstep(-.25, .3, small + leaf * .5));
  vec3 ivy = lawnOlive(mix(vec3(.034, .07, .02), vec3(.075, .125, .035), n * .6 + grain * .4), .3);
  vec3 bed = mix(litter, ivy, cover) * max(.25, 1. + leaf * 1.5 + small * 1.1 + (clump - .5) * .5);
  vec3 lawn = mownLawn(mix(${vec(MOWN_DEEP)}, ${vec(MOWN_DRY)}, broad), xz, toEye);
  vec3 play = vec3(.062, .12, .098) * (.88 + .24 * lawnNoise(xz * 2.3)) * (.94 + .12 * grain);
  vec3 earth = mix(vec3(.25, .145, .09), vec3(.33, .215, .14), broad * .7 + n * .3) * (.86 + .28 * grain) * (1. + small * .3);
  vec3 c = mix(mix(bed, lawn, onLawn * (1. - onBed)), earth, onEarth);
  c = mix(mix(c, asphalt, onPath), play, paved);
  return vec4(c, max(max(onPath, onBed), max(paved, max(onLawn, onEarth))));
}
`;

export function createPlanMaterial(texture, plan, renderer) {
  const { turf, asphalt } = textures(renderer);
  const material = new T.MeshStandardMaterial({ name: 'city-park-ground', defines: plan.granite ? { PLAN_GRANITE: 1 } : {}, roughness: plan.granite ? 0.82 : 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      planMap: { value: texture }, planFrame: { value: new T.Vector4(plan.x0, plan.z0, plan.x1 - plan.x0, plan.z1 - plan.z0) },
      fcTurfScan: { value: turf }, planAsphalt: { value: asphalt }, lawnBladesMap: lawnBlades(renderer),
      ...(plan.granite ? { planStone: { value: new T.Vector4(...plan.granite) } } : {}),
    });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 planXZ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nplanXZ = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + PLAN_GLSL).replace('#include <color_fragment>', `#include <color_fragment>
      vec4 planned = planGround(planXZ, normalize((vec4(vViewPosition, 0.) * viewMatrix).xyz));
      if (planned.a < .02) discard;
      diffuseColor = planned;`);
  };
  material.customProgramCacheKey = () => 'city-park-ground-v5';
  return material;
}
