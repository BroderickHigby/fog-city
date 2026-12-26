// Smoke: soft clouds that always face the camera, all of them in one draw. A pool like the others (pool.js), whose blocks have one
// hand more:
//
//   look(i, { thick, seed, turn, floor })   how much one sees of it (0 to 1), which cloud it is (any number: let it grow a little
//                                           and the cloud rolls), how far it has turned (rad), and the height of the ground under
//                                           it (m), where it thins out instead of being cut off
//
// It takes the sun, the night and the fog like everything else, and close to the camera it thins, so it never hides the road.
// (It was a gray ball first, and read as a balloon.)
import * as T from 'three';
import { LATE_GLSL, lateUniforms, markLate } from '../../look/late.js';
import { createPool } from './pool.js';

const VERTEX = /* glsl */`
attribute vec4 fcSmoke; // thick, seed, turn, floor
varying vec3 vSmoke;    // across and up in the cloud (-1 to 1), m over the ground
varying vec2 vSmokeOf;  // thick, seed
`;
const FRAGMENT = /* glsl */`
varying vec3 vSmoke;
varying vec2 vSmokeOf;
float smokeHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float smokeNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f *= f * (3.0 - 2.0 * f);
  return mix(mix(smokeHash(i), smokeHash(i + vec2(1.0, 0.0)), f.x), mix(smokeHash(i + vec2(0.0, 1.0)), smokeHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

function smokeMaterial() {
  const material = new T.MeshLambertMaterial({ transparent: true, depthWrite: false });
  material.name = 'street:smoke';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, lateUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERTEX)
      // (the camera's right, up and back in the world: the cloud faces it, and is lit like a ball)
      .replace('#include <beginnormal_vertex>', /* glsl */`
  vec3 smokeRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), smokeTop = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]), smokeBack = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
  float smokeC = cos(fcSmoke.z), smokeS = sin(fcSmoke.z);
  vec3 smokeAt = smokeRight * (smokeC * position.x - smokeS * position.y) + smokeTop * (smokeS * position.x + smokeC * position.y);
  vec3 objectNormal = normalize(smokeAt * 0.8 + smokeBack * 0.45 + vec3(0.0, 0.55, 0.0));`)
      .replace('#include <begin_vertex>', /* glsl */`
  vec3 transformed = smokeAt;
  vSmoke = vec3(position.xy, instanceMatrix[3].y + smokeAt.y * instanceMatrix[1].y - fcSmoke.w);
  vSmokeOf = fcSmoke.xy;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAGMENT + LATE_GLSL)
      .replace('#include <alphamap_fragment>', /* glsl */`#include <alphamap_fragment>
  vec2 smokeQ = vSmoke.xy * 1.6 + vSmokeOf.y * vec2(7.3, 3.1);
  float smokeN = 0.52 * smokeNoise(smokeQ) + 0.3 * smokeNoise(smokeQ * 2.3 + 11.0) + 0.18 * smokeNoise(smokeQ * 5.1 + 5.0);
  float smokeR = length(vSmoke.xy);
  // (billows with an eaten edge, clear before the side of the picture they are drawn on)
  float smokeBody = (1.0 - smoothstep(0.2, 0.92, smokeR + (0.5 - smokeN) * 1.05)) * (1.0 - smoothstep(0.72, 1.0, smokeR));
  diffuseColor.rgb *= 0.7 + 0.6 * smokeN;
  diffuseColor.a *= vSmokeOf.x * smokeBody * smoothstep(0.0, 0.45, vSmoke.z) * smoothstep(1.0, 4.5, vViewPosition.z) * lateSoft(vViewPosition.z);`);
  };
  material.customProgramCacheKey = () => 'street:smoke:1';
  return material;
}

export function createSmoke({ scene, size, name = 'smoke' }) {
  const geometry = new T.PlaneGeometry(2, 2);
  const looks = new T.InstancedBufferAttribute(new Float32Array(size * 4), 4).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('fcSmoke', looks);
  const pool = createPool({ scene, geometry, material: smokeMaterial(), size, name });
  let changed = false;
  markLate(pool.mesh);
  return {
    ...pool,
    take(n) {
      const block = pool.take(n);
      if (!block) return null;
      return {
        ...block,
        look(i, { thick = 1, seed = 0, turn = 0, floor = -1e4 } = {}) { looks.setXYZW(block.from + i, thick, seed, turn, floor); changed = true; },
      };
    },
    flush() { pool.flush(); if (changed) looks.needsUpdate = true; changed = false; },
  };
}
