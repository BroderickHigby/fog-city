// One dye per outfit. Linear RGB multipliers preserve the original fabric’s
// shading and creases. Slot 0 keeps the original Rocketbox colours.
import { Vector3 } from 'three';
import { characterFor } from '../../src/render/crowd-humans.ts';
import { dyedBody } from '../../src/render/crowd-avatar-compact.ts';
import { RIDER_FILES } from '../occupants/roster.mjs';
import { soonDrawn } from '../air-perf/first-stretch.mjs';
import { discoLook, discoWardrobe } from './disco.mjs';

export const dyes = [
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

export function streetPrint(id) {
  return discoLook(id, RIDER_FILES[characterFor(id, RIDER_FILES.length)]);
}

export function createWardrobe() {
  const dressed = new WeakSet(), styles = new Map(), retro = discoWardrobe();
  let first = true;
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
        if (first) { first = false; if (mesh.skeleton) soonDrawn(retro.sample(mesh)); }
        if (print) return retro.fit(mesh, print, file);
        const key = mesh.material.id * dyes.length + slot;
        if (!styles.has(key)) styles.set(key, dyedBody(mesh.material, dyes[slot]));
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
