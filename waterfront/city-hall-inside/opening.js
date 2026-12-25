// The middle arch of the Polk Street front is drawn shut, with its bronze door painted on one pane and the foot of the
// wall running across it. This takes both out of the way for the real door: only in this copy of the landmark.
import * as THREE from 'three';
import { DOOR } from './plan.mjs';

const A = DOOR.half + .02;
/** Is the triangle's box within the door's pane, from its sill to its crown? */
const isPane = (lo, hi) => lo[0] > -A && hi[0] < A && lo[1] > -.1 && hi[1] < 6 && lo[2] > -47.5 && hi[2] < -47.3;
/** The plinth of the whole pavilion in front of the door. */
const isPlinth = (lo, hi) => lo[0] < -A && hi[0] > A && hi[1] > .5 && hi[1] < 1 && lo[2] > -48.5 && hi[2] < -47.9;

export function cutOpening(model) {
  model.updateMatrixWorld(true);
  const home = model.matrixWorld.clone().invert(), m = new THREE.Matrix4(), found = [];
  model.traverse((o) => { if (o.isMesh && o.geometry.index) found.push(o); });
  for (const mesh of found) {
    const { index, attributes } = mesh.geometry, at = attributes.position, cut = [], e = m.multiplyMatrices(home, mesh.matrixWorld).elements;
    const spot = (i) => { const x = at.getX(i), y = at.getY(i), z = at.getZ(i); return [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]]; };
    // (a landmark has a hundred thousand triangles, and the player is on the way: only those by the door are looked at)
    const by = new Uint8Array(at.count); let any = false;
    for (let i = 0; i < at.count; i++) { const z = e[2] * at.getX(i) + e[6] * at.getY(i) + e[10] * at.getZ(i) + e[14]; if (z > -48.5 && z < -47.3) { by[i] = 1; any = true; } }
    if (!any) continue;
    const kept = index.array.slice(0, index.count);
    let gone = 0, n = 0;
    for (let i = 0; i < index.count; i += 3) {
      const a = kept[i], b = kept[i + 1], c = kept[i + 2];
      if (by[a] && by[b] && by[c]) {
        const q = [spot(a), spot(b), spot(c)], lo = [0, 1, 2].map((k) => Math.min(q[0][k], q[1][k], q[2][k])), hi = [0, 1, 2].map((k) => Math.max(q[0][k], q[1][k], q[2][k]));
        if (isPane(lo, hi)) { gone++; continue; }
        if (isPlinth(lo, hi)) { gone++; cut.push(...beside([a, b, c], q)); continue; }
      }
      kept[n++] = a; kept[n++] = b; kept[n++] = c;
    }
    if (!gone) continue;
    // Copies of the landmark share their buffers: only this mesh gets a new index, and the pieces beside the door are a mesh of their own.
    const local = new THREE.BufferGeometry();
    for (const [key, attr] of Object.entries(attributes)) local.setAttribute(key, attr);
    local.setIndex(new THREE.BufferAttribute(kept.slice(0, n), 1)); local.boundingSphere = mesh.geometry.boundingSphere; local.boundingBox = mesh.geometry.boundingBox;
    mesh.geometry = local;
    if (!cut.length) continue;
    const rest = new THREE.BufferGeometry();
    for (const [key, attr] of Object.entries(attributes)) {
      const size = attr.itemSize, out = new Float32Array(cut.length * size);
      cut.forEach((mix, i) => { for (const [v, weight] of mix) for (let k = 0; k < size; k++) out[i * size + k] += attr.getComponent(v, k) * weight; });
      rest.setAttribute(key, new THREE.BufferAttribute(out, size));
    }
    const piece = new THREE.Mesh(rest, mesh.material);
    piece.name = 'city-hall-beside-the-door'; piece.matrixAutoUpdate = false; piece.matrix.copy(mesh.matrix);
    piece.castShadow = mesh.castShadow; piece.receiveShadow = mesh.receiveShadow;
    mesh.parent.add(piece); piece.updateMatrixWorld(true);
  }
}

/** The parts of a triangle to the left and to the right of the door, as corners [[vertex, weight], ...]. */
function beside(tri, q) {
  const out = [];
  for (const side of [-1, 1]) {
    const far = (c) => side * c.x - A, ring = tri.map((v, k) => ({ x: q[k][0], mix: [[v, 1]] })), clipped = [];
    ring.forEach((a, k) => {
      const b = ring[(k + 1) % 3], da = far(a), db = far(b);
      if (da >= 0) clipped.push(a.mix);
      if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); clipped.push([...a.mix.map(([v, w]) => [v, w * (1 - t)]), ...b.mix.map(([v, w]) => [v, w * t])]); }
    });
    for (let k = 2; k < clipped.length; k++) out.push(clipped[0], clipped[k - 1], clipped[k]);
  }
  return out;
}
