// How the Conservatory of Flowers looks once it is open. The sun comes through the whitewashed panes (they cast no
// shadow, the white bars do), the panes glow by day, and the globe lamps take over after dark.
import * as THREE from 'three';
import { houseLight } from '../interiors/inside.js';

/** Panes let the sun in; frames and walls still cast. */
const CLEAR = /whitewash|window|glazing|glass/i;

/** A plain copy of a glTF mesh's shape, in the house's frame, with four-byte normals. */
function shape(mesh) {
  const g = mesh.geometry, n = g.attributes.position.count, out = new THREE.BufferGeometry(), v = new THREE.Vector3();
  const position = new Float32Array(n * 3), normal = new Int8Array(n * 4), color = new Uint8Array(n * 4).fill(255);
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(g.attributes.position, i).toArray(position, i * 3);
    v.fromBufferAttribute(g.attributes.normal, i).normalize();
    normal[i * 4] = v.x * 127; normal[i * 4 + 1] = v.y * 127; normal[i * 4 + 2] = v.z * 127;
    for (let k = 0; k < 3; k++) color[i * 4 + k] = Math.round(g.attributes.color.getComponent(i, k) * 255);
  }
  out.setAttribute('position', new THREE.BufferAttribute(position, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
  out.setAttribute('color', new THREE.BufferAttribute(color, 4, true));
  out.setIndex(new THREE.BufferAttribute(Uint16Array.from(g.index.array), 1));
  return out;
}

/** Every plant as one multi-draw. `show(eye)` leaves out the small ones far from the eye. */
export function plantBeds(kinds, at, material, low = false) {
  const shapes = kinds.map(shape), sum = (f) => shapes.reduce((t, g) => t + f(g), 0);
  const mesh = new THREE.BatchedMesh(at.length, sum((g) => g.attributes.position.count), sum((g) => g.index.count), material);
  mesh.name = 'conservatory-plants';
  mesh.sortObjects = false; mesh.frustumCulled = false; mesh.perObjectFrustumCulled = true;
  mesh.castShadow = false; mesh.receiveShadow = true;
  const ids = shapes.map((g) => { g.computeBoundingSphere(); return mesh.addGeometry(g); });
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), tint = new THREE.Color();
  const placed = at.map(([kind, x, y, z, turn, size, tone]) => {
    const id = mesh.addInstance(ids[kind]);
    mesh.setMatrixAt(id, m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, turn), new THREE.Vector3(size, size, size)));
    mesh.setColorAt(id, tint.setScalar(tone));
    // (a leaf of a small plant is under two pixels past this)
    const reach = (low ? 11 : 20) * Math.max(.6, shapes[kind].boundingSphere.radius * size) + (low ? 2 : 6);
    return { id, x, z, reach, seen: true };
  });
  shapes.forEach((g) => g.dispose());
  let last = null;
  return { mesh, show([u, v]) {
    if (last && Math.hypot(u - last[0], v - last[1]) < 1.5) return;
    last = [u, v];
    for (const p of placed) {
      const seen = Math.hypot(p.x - u, p.z - v) < p.reach;
      if (seen !== p.seen) mesh.setVisibleAt(p.id, p.seen = seen);
    }
  } };
}

export const conservatoryLook = {
  open(model) {
    model.traverse((o) => { if (o.isMesh && CLEAR.test(o.material.name)) o.castShadow = false; });
    return [0, 1].map((k) => ({ door: 0, node: model.getObjectByName(`door-leaf-${k}`), turn: k ? 1 : -1 })).filter((leaf) => leaf.node);
  },
  build(root, { low }) {
    const group = new THREE.Group(), kinds = [], rest = [], { lit, light } = houseLight([.2, .215, .19], [.42, .3, .18]);
    group.name = 'conservatory-inside';
    let at = [], lining = null, lamps = null;
    root.traverse((o) => {
      if (o.userData.at) at = o.userData.at;
      if (o.isMesh) { if (o.name.startsWith('plant')) kinds[+/\d+/.exec(o.name)[0]] = o; else rest.push(o); }
    });
    const beds = plantBeds(kinds, at, lit(kinds[0].material.clone(), { near: true }), low);
    for (const o of rest) {
      if (o.name === 'lining') lining = o.material = new THREE.MeshBasicMaterial({ name: 'conservatory-lining', map: o.material.map, vertexColors: true, side: o.material.side });
      else if (o.name === 'lamps') { lamps = o.material; lamps.emissive.setRGB(1, .8, .52); }
      else lit(o.material);
      if (o.name === 'water') { o.material.roughness = .08; o.material.envMapIntensity = 1.4; }
      o.castShadow = false; o.receiveShadow = o.name !== 'lining' && o.name !== 'lamps';
      group.add(o);
    }
    group.add(beds.mesh);
    const day = new THREE.Color(.86, .9, .84), dark = new THREE.Color(.1, .08, .062);
    return { group, update({ eye, night }) {
      light(night);
      lining.color.copy(day).lerp(dark, night);
      lamps.emissiveIntensity = .15 + 2.6 * night;
      beds.show(eye);
    } };
  },
};
