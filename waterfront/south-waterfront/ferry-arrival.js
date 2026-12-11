// The full PBR landmark streams in two parts. At a waterfront start, draw
// its colour-only twin in the meantime. Both use the same clock and survey datum.
import { ModelRegistry } from '../../src/render/model-registry.ts';
import { LandmarkLayer } from '../../src/render/landmark-layer.ts';
import { disposeObject } from '../../src/render/tile-streamer.ts';
import { southGable } from './ferry-gable.js';
import { southDisplays } from './ferry-displays.js';
import { addFerryHall } from './ferry-hall.js';

export function ferryArrival(root, loader, near, setShadows) {
  let preview = near && loader.loadAsync(new URL('./ferry-preview.glb', import.meta.url).href)
    .then(gltf => gltf.scene, error => { console.warn('[city] Ferry preview', error); return null; });
  let layer, hall, grade, closed = false, stage = 'pending';
  function furnish(model) {
    const interior = addFerryHall(model, hall);
    if (!hall) interior.add(southDisplays(), southGable());
    grade = model.position.y;
    return interior;
  }
  function retire() {
    if (!layer) return;
    layer.group.removeFromParent();
    disposeObject(layer.group);
    layer = null;
  }
  return {
    get grade() { return grade; },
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
