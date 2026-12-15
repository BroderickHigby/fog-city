// Water spray drawn (vehicle-effects, 2026-12-15): the particles of spray.mjs as one instanced draw of
// quads, lit by the scene. Used by the Bay splash (water-crash-view.js) and the tyre droplets on a wet
// road (tire-trails.js); both use one shader program, built the first time either is seen (never at the
// start: both are hidden until then), in place of the splash's flat fireball spheres and the droplets'
// unlit grey points.
//  - Each ball of spray is a quad facing the camera, drawn as a soft sphere of water: thick in its middle,
//    nothing at its rim (its alpha is the depth of water a ray crosses), with a little clumping from a
//    pattern of its own, stretched along its flight (a streak) when it moves fast.
//  - It is a MeshStandardMaterial: the scene's sun, sky light, environment and fog light it like anything
//    else, with the sphere's normal at each pixel, so it has a sunlit side and a shaded side; a thin edge
//    toward a low sun glows (forward scatter); it takes a little sky light in its shade, as cloud does.
//  - Foam lies flat on the water: a soft disc that can open into a ring, laced.
//  - Where it meets the water or the road it thins out by its height over it (no depth texture on the
//    Low to High levels); at the cinema level the late layer's soft depth (look/late.js) also fades it
//    against whatever stands behind it.
import * as T from 'three';
import { markLate, lateUniforms, LATE_GLSL } from '../look/late.js';

export const SPRAY_VIEW = Object.freeze({
  colour: '#e9eff2', // (white water, a little under 1 so the bloom does not burn it flat)
  scatter: .35, power: 6, // forward scatter toward the sun: its share of the sun's light, the phase's sharpness
  skyLift: .05, // sky light scattered through its shaded side
  soft: .35, // m over the water or road over which a ball fades in (at most half its size)
  key: 'fc:spray:1',
});

/** The shader patch (exported for the spec: the source it adds, with no derivatives and no loops). */
export function patchSpray(shader, uniforms) {
  Object.assign(shader.uniforms, uniforms, lateUniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>
attribute vec4 sprPos;   // xyz: its middle (world), w: its size (m across)
attribute vec4 sprAxis;  // xyz: the way it streaks (world), w: its length over its width
attribute vec4 sprLook;  // x: alpha, y: 1 flat foam, z: the ring's hole, w: its pattern
attribute float sprFloor;
uniform float fcSprSoft;
varying vec2 vSprQ;
varying vec4 vSprLook;
varying vec3 vSprR;
varying vec3 vSprU;
varying vec3 vSprF;
varying float vSprAbove;`)
    // (the corner in the world: a ball faces the camera and streaks along its flight; foam lies on the water.
    // The mesh stands at the origin unturned, so `transformed` is the world position for every later chunk.)
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  vec3 sprF = cameraPosition - sprPos.xyz;
  sprF = sprF / max(length(sprF), 1e-4);
  vec3 sprA = sprAxis.xyz - sprF * dot(sprAxis.xyz, sprF);
  float sprAL = length(sprA);
  vec3 sprR = sprAL > 1e-3 ? sprA / sprAL : normalize(cross(vec3(0.0, 1.0, 0.0), sprF) + vec3(1e-4, 0.0, 0.0));
  vec3 sprU = cross(sprF, sprR);
  float sprLong = mix(1.0, max(sprAxis.w, 1.0), clamp(sprAL, 0.0, 1.0));
  vec3 sprWorld = sprPos.xyz + sprR * (position.x * sprPos.w * sprLong) + sprU * (position.y * sprPos.w);
  if (sprLook.y > 0.5) {
    sprR = vec3(1.0, 0.0, 0.0); sprU = vec3(0.0, 0.0, -1.0); sprF = vec3(0.0, 1.0, 0.0);
    sprWorld = sprPos.xyz + vec3(position.x * sprPos.w, 0.0, -position.y * sprPos.w);
  }
  objectNormal = sprF;
  vSprQ = position.xy * 2.0;
  vSprLook = sprLook;
  vSprR = sprR; vSprU = sprU; vSprF = sprF;
  // (its height over the water or road, in shares of the depth it fades in over: at most half its size)
  vSprAbove = (sprWorld.y - sprFloor) / max(min(fcSprSoft, 0.5 * sprPos.w), 1e-3);`)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed = sprWorld;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
varying vec2 vSprQ;
varying vec4 vSprLook;
varying vec3 vSprR;
varying vec3 vSprU;
varying vec3 vSprF;
varying float vSprAbove;
uniform vec3 fcSprSunDir, fcSprSun;
uniform float fcSprPower;
${LATE_GLSL}`)
    // (the depth of water a ray crosses through a ball, with a little clumping; foam: a laced disc or ring)
    .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
  float sprR2 = dot(vSprQ, vSprQ);
  float sprSeed = vSprLook.w;
  float sprClump = 0.74 + 0.26 * sin(vSprQ.x * 5.3 + sprSeed * 37.0) * sin(vSprQ.y * 4.1 - sprSeed * 23.0 + vSprQ.x * 1.7);
  float sprA;
  if (vSprLook.y > 0.5) {
    float sprRad = sqrt(sprR2);
    float sprIn = vSprLook.z > 0.01 ? smoothstep(vSprLook.z - 0.12, vSprLook.z + 0.08, sprRad) : 1.0;
    float sprLace = 0.55 + 0.45 * sin(vSprQ.x * 9.0 + sprSeed * 20.0) * sin(vSprQ.y * 8.3 - sprSeed * 13.0);
    sprA = sprIn * (1.0 - smoothstep(0.62, 1.0, sprRad)) * sprLace;
  } else {
    float sprDepth = sqrt(max(1.0 - sprR2, 0.0));
    sprA = (1.0 - exp(-2.6 * sprDepth * sprClump)) / (1.0 - exp(-2.6)) * smoothstep(0.0, 1.0, vSprAbove);
  }
  diffuseColor.rgb *= 0.94 + 0.06 * sprSeed;
  diffuseColor.a *= clamp(vSprLook.x * sprA, 0.0, 1.0) * lateSoft(vViewPosition.z);`)
    // (the sphere's normal at this pixel; foam keeps the water's)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  if (vSprLook.y < 0.5) {
    vec3 sprN = vSprR * vSprQ.x + vSprU * vSprQ.y + vSprF * sqrt(max(1.0 - sprR2, 0.0));
    normal = normalize((viewMatrix * vec4(sprN, 0.0)).xyz + vec3(0.0, 0.0, 1e-4));
  }`)
    // (toward a low sun its thin parts glow: forward scatter)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  vec3 sprSunView = (viewMatrix * vec4(fcSprSunDir, 0.0)).xyz;
  float sprPhase = max(dot(-normalize(vViewPosition), sprSunView), 0.0);
  totalEmissiveRadiance += fcSprSun * pow(sprPhase, fcSprPower) * (1.0 - 0.6 * diffuseColor.a);`);
  return shader;
}

/**
 * createSprayView(scene, { capacity, name }): one draw of up to `capacity` particles.
 * Returns { mesh, write(list) (spray.mjs particles), info() }.
 */
export function createSprayView(scene, { capacity = 96, name = 'water-spray' } = {}) {
  const plane = new T.PlaneGeometry(1, 1);
  const geo = new T.InstancedBufferGeometry();
  geo.setIndex(plane.getIndex());
  for (const k of ['position', 'normal', 'uv']) geo.setAttribute(k, plane.getAttribute(k));
  const attr = (n) => new T.InstancedBufferAttribute(new Float32Array(capacity * n), n).setUsage(T.DynamicDrawUsage);
  const pos = attr(4), axis = attr(4), look = attr(4), floor = attr(1);
  geo.setAttribute('sprPos', pos); geo.setAttribute('sprAxis', axis); geo.setAttribute('sprLook', look); geo.setAttribute('sprFloor', floor);
  geo.instanceCount = 0;
  const uniforms = { fcSprSunDir: { value: new T.Vector3(0, 1, 0) }, fcSprSun: { value: new T.Color(0, 0, 0) }, fcSprPower: { value: SPRAY_VIEW.power }, fcSprSoft: { value: SPRAY_VIEW.soft } };
  const material = new T.MeshStandardMaterial({ color: SPRAY_VIEW.colour, roughness: 1, metalness: 0, transparent: true, depthWrite: false });
  material.name = 'fc:spray';
  material.onBeforeCompile = (shader) => patchSpray(shader, uniforms);
  material.customProgramCacheKey = () => SPRAY_VIEW.key;
  const mesh = new T.Mesh(geo, material);
  mesh.name = name; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = false;
  // (after the cars' glass, with the tyre smoke)
  mesh.renderOrder = 2; mesh.visible = false;
  scene?.add(mesh);
  markLate(mesh);
  let lights = null, shown = 0;
  const way = new T.Vector3(), zero = new T.Vector3();
  /** The sun and the sky light (found once they are in the scene). */
  function light() {
    // (a light taken out of the scene, by a change of quality or sky: found afresh)
    if (lights && ((lights.sun && !lights.sun.parent) || (lights.sky && !lights.sky.parent))) lights = null;
    if (!lights && scene?.traverse) {
      let sun = null, sky = null;
      scene.traverse((o) => { if (o.isDirectionalLight && (!sun || o.intensity > sun.intensity)) sun = o; if (o.isHemisphereLight && !sky) sky = o; });
      if (sun || sky) lights = { sun, sky };
    }
    const sun = lights?.sun, sky = lights?.sky;
    if (sun) {
      way.copy(sun.position).sub(sun.target?.position ?? zero);
      if (way.lengthSq() > 1e-8) uniforms.fcSprSunDir.value.copy(way.normalize());
      uniforms.fcSprSun.value.copy(sun.color).multiplyScalar(sun.intensity * SPRAY_VIEW.scatter);
    } else uniforms.fcSprSun.value.setRGB(0, 0, 0);
    if (sky) material.emissive.copy(sky.color).multiplyScalar(sky.intensity * SPRAY_VIEW.skyLift); else material.emissive.setRGB(0, 0, 0);
  }
  return {
    mesh,
    /** This frame's particles (spray.mjs; the first `count` of `list`); none hides the draw. */
    write(list, count = list?.length ?? 0) {
      let n = 0;
      const P = pos.array, A = axis.array, L = look.array, F = floor.array;
      for (let k = 0; k < count && n < capacity; k++) {
        const p = list[k];
        if (!(p.alpha > .003) || !(p.size > 0)) continue;
        const i = n * 4;
        P[i] = p.x; P[i + 1] = p.y; P[i + 2] = p.z; P[i + 3] = p.size;
        A[i] = p.ax ?? 0; A[i + 1] = p.ay ?? 1; A[i + 2] = p.az ?? 0; A[i + 3] = p.stretch ?? 1;
        L[i] = Math.min(1, p.alpha); L[i + 1] = p.flat ? 1 : 0; L[i + 2] = p.hole ?? 0; L[i + 3] = p.seed ?? .5;
        F[n] = p.floor ?? -1e4;
        n++;
      }
      geo.instanceCount = n;
      mesh.visible = n > 0;
      if (n) {
        for (const a of [pos, axis, look, floor]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
        light();
      }
      shown = n;
      return n;
    },
    info: () => ({ shown, capacity }),
  };
}
