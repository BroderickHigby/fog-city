import { miraEnvelope } from './envelope.js';
import { coffeeFront } from './coffee.js';
export function addMira(scene) {
  const envelope = miraEnvelope(),
    front = coffeeFront();
  scene.add(envelope, front);
  return {
    update(x, z) {
      front.visible = (x - 201) ** 2 + (z - 618) ** 2 < 220 ** 2;
    },
    dispose() {
      for (const model of [front, envelope]) {
        model.removeFromParent();
        model.traverse((part) => {
          if (!part.isMesh) return;
          part.material.map?.dispose();
          part.material.dispose();
          part.geometry.dispose();
        });
      }
    },
  };
}
