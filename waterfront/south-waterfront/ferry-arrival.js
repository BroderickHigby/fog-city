// The full PBR landmark streams in two parts. At a waterfront start, draw
// its colour-only twin in the meantime. Both use the same clock and survey datum.
import { ModelRegistry } from '../../src/render/model-registry.ts';
import { LandmarkLayer } from '../../src/render/landmark-layer.ts';
import { fcUniforms } from '../../src/render/materials.ts';
import { disposeObject } from '../../src/render/tile-streamer.ts';
import { southGable } from './ferry-gable.js';
import { southDisplays } from './ferry-displays.js';
import { addFerryHall } from './ferry-hall.js';

// The west clock surround and arcade are photographic panels set into the
// stone. Give them the same sky fill so their seams don't show in shade.
const towerStone = new Set(['tower_sandstone', 'tower_sandstone_trim', 'clock-surround', 'tower-arcade-band']);

function towerDaylight(model) {
  model.traverse(mesh => {
    const source = mesh.material;
    if (!towerStone.has(source?.name)) return;
    const material = source.clone();
    material.onBeforeCompile = function (shader, renderer) {
      source.onBeforeCompile.call(this, shader, renderer);
      shader.uniforms.fcNight = fcUniforms.fcNight;
      shader.fragmentShader = 'uniform float fcNight;\n' + shader.fragmentShader.replace(
        '#include <lights_fragment_end>', `#include <lights_fragment_end>
        float vertical = 1.0 - smoothstep(.25, .85, abs(dot(nonPerturbedNormal, viewMatrix[1].xyz)));
        // Keep the authored contrast in direct sun and under the cornices.
        vec3 bounce = max(vec3(0.), diffuseColor.rgb * vec3(.38, .44, .54) - .8 * reflectedLight.directDiffuse);
        reflectedLight.indirectDiffuse += bounce * vertical * (1.0 - smoothstep(.08, .60, fcNight));`);
    };
    material.customProgramCacheKey = () => 'ferry-tower-daylight-v1';
    mesh.material = material;
  });
}

export function loadFerryPreview(loader) {
  return loader.loadAsync(new URL('./ferry-preview.glb', import.meta.url).href)
    .then(gltf => gltf.scene, error => { console.warn('[city] Ferry preview', error); return null; });
}

export function ferryArrival(root, loader, near, setShadows, preloaded) {
  let preview = near && (preloaded ?? loadFerryPreview(loader));
  let layer, hall, closed = false, stage = 'pending';
  function furnish(model) {
    towerDaylight(model);
    const interior = addFerryHall(model, hall);
    if (!hall) interior.add(southDisplays(), southGable());
    return interior;
  }
  function retire() {
    if (!layer) return;
    layer.group.removeFromParent();
    disposeObject(layer.group);
    layer = null;
  }
  return {
    get stage() { return stage; },
    place(entry, ground, fallbacks) {
      if (!preview) return;
      const registry = new ModelRegistry({
        load: async () => {
          const scene = await preview;
          preview = null;
          if (!scene) throw Error('Ferry preview unavailable');
          return scene;
        },
        clone: scene => scene,
        fallback: () => null,
      }, {});
      const pending = new LandmarkLayer({landmarks:[entry]}, registry, ground, () => {}, model => {
        if (closed || stage === 'detail') { disposeObject(model); return; }
        hall = furnish(model);
        setShadows(model);
        layer = pending;
        root.add(layer.group);
        fallbacks.retire(entry.id);
        stage = 'preview';
      });
    },
    detail(model) {
      // Reparent the hall before retiring the temporary shell. A person already
      // walking in the market sees the same interior throughout the handoff.
      furnish(model);
      hall = null;
      stage = 'detail';
      retire();
    },
    update(minute) { layer?.update(minute); },
    dispose() { closed = true; retire(); },
  };
}
