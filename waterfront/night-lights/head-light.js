import { POOL_UNIFORMS, headPools } from './head-pools.mjs';
import { pageQuality } from '../load-time/quality.js';

// (phones keep the shorter road and paint shaders)
const ON = pageQuality.level !== 'low';
if (!ON) headPools.off = true;

/**
 * Add the headlamps' light (head-pools.mjs) to a lit road or road paint shader. `world`: the name of
 * its world position varying, which its fragment shader must already declare.
 */
export function addHeadLight(shader, world) {
  if (!ON || shader.fragmentShader.includes('headPool(')) return;
  Object.assign(shader.uniforms, {
    headCount: headPools.count, headAt: { value: headPools.at }, headWay: { value: headPools.way },
  });
  shader.fragmentShader = POOL_UNIFORMS + '\n' + shader.fragmentShader.replace('#include <lights_fragment_end>', `
          #include <lights_fragment_end>
          if (headCount > 0) reflectedLight.directDiffuse += diffuseColor.rgb * vec3(5.6, 5.3, 4.7) * headPool(${world});`);
}
