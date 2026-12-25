// The ground of Corona Heights, laid over the terrain: straw in clumps, olive in the hollows, red-brown earth where it
// is steep or bare, broken chert round the crest, dark drifts of scrub. ground.png says where the open ground ends.
// The patches are the noise of wild-hill/rules.mjs, so the standing grass has the color of the ground under it.
import * as T from 'three';
import { grassNoiseGLSL } from '../../src/render/grass-noise.ts';
import { lawnBlades, LAWN_BLADES_GLSL } from '../landscape/lawn-blades.js';
import { planGround } from '../city-parks/build.js';
import { BOUNDS, PEAKS } from './plan.mjs';

const f = (v) => v.toFixed(5);
const [X0, Z0, X1, Z1] = BOUNDS;

export function coronaGroundMaterial(mask, renderer) {
  const material = new T.MeshStandardMaterial({ name: 'corona-heights:ground', roughness: 1, metalness: 0, envMapIntensity: 0.4, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { hillMask: { value: mask }, lawnBladesMap: lawnBlades(renderer) });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 hillXZ;\nvarying float hillSlope;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nhillXZ = position.xz; hillSlope = 1. - normalize(normal).y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 hillXZ;
varying float hillSlope;
uniform sampler2D hillMask;
${grassNoiseGLSL('hill')}
${LAWN_BLADES_GLSL}`).replace('#include <color_fragment>', `#include <color_fragment>
      vec2 p = hillXZ;
      float open = texture2D(hillMask, (p - vec2(${f(X0)}, ${f(Z0)})) / vec2(${f(X1 - X0)}, ${f(Z1 - Z0)})).r;
      float pixel = max(length(dFdx(vViewPosition)), length(dFdy(vViewPosition))), near1 = 1. - smoothstep(.02, .3, pixel);
      float n1 = hillNoise(p * .019 + 3.7), n2 = hillNoise(p * .071 + 9.1), n3 = hillNoise(p * .31 + 1.3), tuft = hillNoise(p * .85), grit = hillNoise(p * 11.);
      open = smoothstep(.35, .65, open + (tuft - .5) * .35);
      if (open < .02) discard;
      float dry = clamp(.86 + .8 * (n1 - .5) + .5 * (n2 - .5), 0., 1.);
      float clump = mix(1., .62 + .72 * tuft, near1 * .6 + .4 * (1. - smoothstep(.3, 1.6, pixel)));
      vec3 straw = mix(vec3(.12, .128, .046), mix(vec3(.345, .25, .104), vec3(.215, .152, .06), n3), dry) * clump * (1. + lawnBlades(p) * .9);
      float crest = 1. - smoothstep(9., 34., distance(p, vec2(${f(PEAKS[0][0])}, ${f(PEAKS[0][1])})) + (n3 - .5) * 16.);
      // Thin grass over red-brown earth where it is steep, rubble of chert round the crest.
      float bare = smoothstep(.56, .84, n2 * .5 + tuft * .25 + hillSlope * .8 + crest * .55);
      vec3 earth = mix(vec3(.19, .088, .054), vec3(.3, .185, .112), n3) * (.7 + .6 * hillNoise(p * 2.9)) * (.8 + .4 * grit * near1);
      vec3 c = mix(straw, earth, .8 * bare);
      float brush = smoothstep(.55, .72, hillNoise(p * .05 + vec2(17., 4.))) * smoothstep(.2, .5, n2 * .6 + tuft * .4) * (1. - crest);
      c = mix(c, vec3(.05, .062, .029) * (.6 + .8 * n3), .5 * brush);
      diffuseColor = vec4(c, open);`);
  };
  material.customProgramCacheKey = () => 'corona-heights-ground-v2';
  return material;
}

/** The hill's ground as one mesh; `picture` is the decoded ground.png. */
export function coronaGround(picture, ground, renderer) {
  // (flipY before the first draw: the texture gate decodes a picture with the setting it sees first)
  const mask = Object.assign(new T.Texture(picture), { name: 'corona-heights-ground', flipY: false, colorSpace: T.NoColorSpace, needsUpdate: true });
  const mesh = new T.Mesh(planGround({ x0: X0, z0: Z0, x1: X1, z1: Z1 }, ground), coronaGroundMaterial(mask, renderer));
  mesh.name = 'Corona Heights ground'; mesh.receiveShadow = true;
  return mesh;
}
