// Integrate the colour of repeated punched windows and narrow fins as their width falls
// below a screen pixel. This follows the actual projection, including review-camera zoom.
import { Color } from 'three';
import { addPyramidBase } from './pyramid-base.mjs';

export function stabilizeTower(model) {
  const pyramid = model.name === 'landmark:600-montgomery';
  if (!pyramid) return;
  addPyramidBase(model);
  const names = ['glass_dark','precast_white','precast_shade'];
  const average = new Color(0xc7c4bd);
  const patched = new Map();
  const apply = original => {
    if (!names.includes(original.name) || !original.isMeshStandardMaterial) return original;
    if (patched.has(original)) return patched.get(original);
    const material = original.clone();
    if (material.name === 'glass_dark') {
      material.polygonOffset = true;
      material.polygonOffsetFactor = -1;
      material.polygonOffsetUnits = -3;
    }
    const previous = original.onBeforeCompile;
    material.onBeforeCompile = function(shader,renderer) {
      previous.call(this,shader,renderer);
      shader.uniforms.towerAverage = {value:average};
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
        '#include <common>\nuniform vec3 towerAverage;')
        .replace('#include <color_fragment>', `#include <color_fragment>
        float metresPerPixel = max(length(dFdx(vViewPosition)), length(dFdy(vViewPosition)));
        float towerFade = smoothstep(0.48, 2.4, metresPerPixel);
        diffuseColor.rgb = mix(diffuseColor.rgb, towerAverage, towerFade * .92);`)
        .replace('#include <metalnessmap_fragment>',`#include <metalnessmap_fragment>
        roughnessFactor = mix(roughnessFactor,.71,towerFade);
        metalnessFactor = mix(metalnessFactor,.04,towerFade);`);
    };
    material.customProgramCacheKey = () => 'filtered-tower-' + model.name;
    patched.set(original,material);
    return material;
  };
  model.traverse(node => {
    if (node.isMesh) node.material = Array.isArray(node.material) ? node.material.map(apply) : apply(node.material);
  });
}
