// How the de Young looks once it is open. Its light is painted into the model (de_young_inside.py), so the rooms are
// unlit materials with one brightness for the day and one for the evening, and no lamp is added to the city.
import * as THREE from 'three';
import plan from './plan.json' with { type: 'json' };

const BY_DAY = 1.04, BY_NIGHT = .66, LAMPS = 1.25;

/** Two bronze and glass leaves, hinged at the sides of the street door. */
function doorLeaves() {
  const { at: [u, v], half, height } = plan.door, w = half - .02, bronze = new THREE.MeshBasicMaterial({ name: 'de-young-door', color: 0x4a3c30 });
  const pane = new THREE.MeshBasicMaterial({ name: 'de-young-door-glass', color: 0xc4d6d8, transparent: true, opacity: .18, side: THREE.DoubleSide, depthWrite: false });
  return [0, 1].map((k) => {
    const leaf = new THREE.Group(), to = k ? -1 : 1; // (the leaf reaches from its hinge to the middle)
    leaf.name = 'de-young-door-leaf-' + k;
    const bar = (x, y, bw, bh, depth = .05) => { const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, depth), bronze); m.position.set(to * x, y, 0); leaf.add(m); };
    const top = height - .02;
    bar(.05, top / 2, .1, top); bar(w - .05, top / 2, .1, top); bar(w / 2, .12, w, .24); bar(w / 2, top - .06, w, .12);
    bar(w - .2, 1.15, .035, 1.3, .16);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(w - .2, top - .36), pane);
    glass.position.set((to * w) / 2, .24 + (top - .36) / 2, 0);
    leaf.add(glass);
    leaf.position.set(u - to * half, plan.floor, v);
    return { door: 0, node: leaf, turn: k ? 1 : -1 };
  });
}

export const deYoungLook = {
  leaves: null,
  open() { return this.leaves = doorLeaves(); },
  build(root) {
    const group = new THREE.Group(), rooms = [], lamps = [];
    group.name = 'de-young-inside';
    const parts = [];
    root.traverse((o) => { if (o.isMesh) parts.push(o); });
    for (const o of parts) {
      o.castShadow = o.receiveShadow = false;
      (o.material.name === 'de_young_in_lamp' ? lamps : rooms).push(o.material);
      if (o.material.map) o.material.map.anisotropy = 8;
      group.add(o);
    }
    for (const { node } of this.leaves) group.add(node);
    return { group, update({ night }) {
      const k = BY_DAY + (BY_NIGHT - BY_DAY) * night;
      for (const m of rooms) m.color.setScalar(k);
      for (const m of lamps) m.color.setScalar(k * LAMPS);
    } };
  },
};
