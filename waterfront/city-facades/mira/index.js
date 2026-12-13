import { miraEnvelope } from './envelope.js';
import { coffeeFront } from './coffee.js';

function release(model) {
  model.removeFromParent();
  model.traverse((part) => {
    if (!part.isMesh) return;
    part.material.map?.dispose();
    part.material.dispose();
    part.geometry.dispose();
  });
}

export function addMira(scene) {
  const envelope = miraEnvelope();
  scene.add(envelope);
  let front;
  return {
    update(x, z) {
      // The café includes its storefront. Keep the original visibility range,
      // but only build it on approach and give U-turns a little extra room.
      const distanceSq = (x - 201) ** 2 + (z - 618) ** 2;
      if (!front && distanceSq < 220 ** 2) {
        front = coffeeFront();
        scene.add(front);
      }
      if (front && distanceSq > 280 ** 2) {
        release(front);
        front = undefined;
      }
      if (front) front.visible = distanceSq < 220 ** 2;
    },
    dispose() {
      if (front) release(front);
      release(envelope);
    },
  };
}
