// The rooms carry their own light in their colors (drawn.js), so no lamp shines on a walker in them: at night the player
// was a black shape in a bright hall. The body gets the light of the room it stands in, warm at night, faint by day.
import { Vector3 } from 'three';

const NIGHT = [.46, .37, .28], DAY = [.12, .12, .12];

export function createRoomLight() {
  const light = { value: new Vector3() }, lit = new WeakSet();
  let level = 0, last = null;
  /** Before the body is drawn for the first time: the light is part of its shader from the start, and nothing is built at the door. */
  function prepare(root) {
    root.traverse((o) => {
      for (const material of o.isMesh ? [o.material].flat() : []) {
        if (lit.has(material) || !material.isMeshStandardMaterial) continue;
        lit.add(material);
        const before = material.onBeforeCompile, key = material.customProgramCacheKey();
        material.onBeforeCompile = (shader, renderer) => {
          before.call(material, shader, renderer);
          shader.uniforms.roomLight = light;
          shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 roomLight;')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * roomLight * ( .7 + .3 * normal.y );');
        };
        material.customProgramCacheKey = () => key + '|room-light';
        material.needsUpdate = true;
      }
    });
  }
  return {
    /** Each picture, after the body is placed. `inside`: is the player in a house; `night`: 0 to 1. */
    update(root, inside, night, dt) {
      if (!root) return;
      if (root !== last) { last = root; prepare(root); }
      level += ((inside ? 1 : 0) - level) * (1 - Math.exp(-dt * 5));
      if (level < .002) level = 0;
      light.value.fromArray(NIGHT.map((n, k) => level * (DAY[k] + (n - DAY[k]) * night)));
    },
    get level() { return level; },
  };
}
