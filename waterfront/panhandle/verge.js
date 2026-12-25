// The grass between the Panhandle's sidewalk and its lawn (ggp-ground/kerbs.js draws the shape). It shares the
// lawn's painted blades and turf picture, both at the same ground points, so the two read as one lawn.
import * as T from 'three';
import { lawnBlades, LAWN_BLADES_GLSL } from '../landscape/lawn-blades.js';

/** @param turf the turf detail picture that the park grounds share (groundTextures(renderer).turf) */
export function panhandleVerge(renderer, turf) {
  const mat = new T.MeshStandardMaterial({ color: new T.Color('#37532a'), roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  mat.name = 'panhandle-verge';
  mat.onBeforeCompile = (s) => {
    s.uniforms.vergeTurf = { value: turf }; s.uniforms.lawnBladesMap = lawnBlades(renderer);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vergeXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvergeXZ = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vergeXZ; uniform sampler2D vergeTurf;' + LAWN_BLADES_GLSL)
      .replace('#include <map_fragment>', `#include <map_fragment>
      // (the turf picture reads as zero, also its alpha, until the texture gate lets it in)
      vec2 vergeA = texture2D(vergeTurf, mat2(.8, .6, -.6, .8) * vergeXZ * .093).ba, vergeB = texture2D(vergeTurf, vergeXZ * .87).ba;
      float vergeWide = (vergeA.x - .5) * vergeA.y;
      float vergeFine = 1. - smoothstep(.02, .7, max(length(dFdx(vergeXZ)), length(dFdy(vergeXZ))));
      diffuseColor.rgb *= 1. + vergeFine * (vergeB.x - .5) * vergeB.y * .84 + vergeWide * .5;
      diffuseColor.rgb *= 1. + lawnBlades(vergeXZ) * 1.15;
      // some drier tufts
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.32, 1.08, .92), smoothstep(.0, .22, vergeWide) * .8);`);
  };
  mat.customProgramCacheKey = () => 'panhandle-verge-v1';
  return mat;
}
