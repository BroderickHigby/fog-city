// One dye per outfit. Linear RGB multipliers preserve the original fabric’s
// shading and creases. Slot 0 keeps the original Rocketbox colours.
import { Vector3 } from 'three';
import { characterFor } from '../../src/render/crowd-humans.ts';
import { RIDER_FILES } from '../occupants/roster.mjs';
import { discoLook, discoWardrobe } from './disco.mjs';

const dyes = [
  null,
  new Vector3(.36, .61, .92),  // slate
  new Vector3(1.56, .59, .34), // terracotta
  new Vector3(.28, .72, .61),  // pine
  new Vector3(.42, .40, .39),  // charcoal
  new Vector3(1.57, 1.21, .83), // sandstone
  new Vector3(.87, .34, .41),  // claret
];

// Several distant body types share the same grey hoodie. Deal each outfit
// once per block of neighbours, then choose a compatible body from the bake.
export function createWalkingLooks(variants) {
  const choices = new Map();
  for (const variant of variants) {
    if (variant.child || variant.id === 'runner') continue;
    for (const outfit of variant.outfits) {
      if (!choices.has(outfit)) choices.set(outfit, []);
      choices.get(outfit).push(variant);
    }
  }
  const deck = [...choices];
  return (id, roll) => {
    const [outfit, bodies] = deck[characterFor(id, deck.length)];
    return { outfit, variant: bodies[Math.floor(roll * bodies.length)] };
  };
}

// characterFor deals each body once per roster. Rotate its clothes on each
// deal, shifting by model so a cluster of consecutive IDs wears different hues.
export function dyeSlot(id) {
  const model = characterFor(id, RIDER_FILES.length);
  return (Math.floor(id / RIDER_FILES.length) + 3 * model) % dyes.length;
}

function dyed(original, slot) {
  const material = original.clone();
  material.onBeforeCompile = shader => {
    shader.uniforms.fabricDye = { value: dyes[slot] };
    shader.fragmentShader = 'uniform vec3 fabricDye;\n' + shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      // The compact avatar's first roughness texel is the body. Face and
      // hair use the other texels. Isolate the saturated red, magenta and
      // blue textiles from warm hands, necks and arms on the body map.
      if (vRoughnessMapUv.x < .33) {
        vec3 c = diffuseColor.rgb;
        float cool = smoothstep(.012, .042, c.b - c.g);
        float red = smoothstep(.01, .08, c.r - 5. * c.g) * smoothstep(-.005, .002, c.b - c.g);
        float light = dot(c, vec3(.30, .55, .15));
        diffuseColor.rgb = mix(c, light * fabricDye, max(cool, red));
      }`);
  };
  return material;
}

export function streetPrint(id) {
  return discoLook(id, RIDER_FILES[characterFor(id, RIDER_FILES.length)]);
}

export function createWardrobe() {
  const dressed = new WeakSet(), styles = new Map(), retro = discoWardrobe();
  return {
    dress(root, id) {
      if (dressed.has(root)) return;
      dressed.add(root);
      const slot = dyeSlot(id);
      const file = RIDER_FILES[characterFor(id, RIDER_FILES.length)];
      const print = discoLook(id, file);
      if (!slot && !print) return;
      root.traverse(mesh => {
        if (!mesh.userData.crowdCompact || !mesh.material.roughnessMap) return;
        if (print) return retro.fit(mesh, print, file);
        const key = mesh.material.id * dyes.length + slot;
        if (!styles.has(key)) {
          styles.set(key, dyed(mesh.material, slot));
          // (a body that goes takes its picture along: crowd-humans.ts)
          mesh.material.map?.addEventListener('dispose', () => styles.delete(key));
        }
        mesh.material = styles.get(key);
      });
    },
    dispose() {
      retro.dispose();
      for (const material of styles.values()) material.dispose();
      styles.clear();
    },
  };
}
