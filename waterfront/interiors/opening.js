// Take a painted door out of the way for a real one: only in this copy of the landmark (copies share their buffers).
import * as THREE from 'three';

/**
 * `by`: [from, to] along z, where the door is; `drop(lo, hi)`: take a triangle away, from the corners of its box (the model's
 * own frame); `split(lo, hi)`: keep only what lies more than `half` to the left or the right of x = 0.
 */
export function cutOpening(model, { by: [z0, z1], drop, split = () => false, half = 0 }) {
  model.updateMatrixWorld(true);
  const home = model.matrixWorld.clone().invert(), m = new THREE.Matrix4(), found = [];
  model.traverse((o) => { if (o.isMesh && o.geometry.index) found.push(o); });
  for (const mesh of found) {
    const { index, attributes } = mesh.geometry, at = attributes.position, cut = [], e = m.multiplyMatrices(home, mesh.matrixWorld).elements;
    const spot = (i) => { const x = at.getX(i), y = at.getY(i), z = at.getZ(i); return [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]]; };
    // (a landmark has a hundred thousand triangles, and the player is on the way: only those by the door are looked at)
    const by = new Uint8Array(at.count); let any = false;
    for (let i = 0; i < at.count; i++) { const z = e[2] * at.getX(i) + e[6] * at.getY(i) + e[10] * at.getZ(i) + e[14]; if (z > z0 && z < z1) { by[i] = 1; any = true; } }
    if (!any) continue;
    const kept = index.array.slice(0, index.count);
    let gone = 0, n = 0;
    for (let i = 0; i < index.count; i += 3) {
      const a = kept[i], b = kept[i + 1], c = kept[i + 2];
      if (by[a] && by[b] && by[c]) {
        const q = [spot(a), spot(b), spot(c)], lo = [0, 1, 2].map((k) => Math.min(q[0][k], q[1][k], q[2][k])), hi = [0, 1, 2].map((k) => Math.max(q[0][k], q[1][k], q[2][k]));
        if (drop(lo, hi)) { gone++; continue; }
        if (split(lo, hi)) { gone++; cut.push(...beside([a, b, c], q, half)); continue; }
      }
      kept[n++] = a; kept[n++] = b; kept[n++] = c;
    }
    if (!gone) continue;
    replace(mesh, kept.slice(0, n), cut);
  }
}

/** Give this mesh the triangles `kept`, and the pieces `cut` ([[vertex, weight], ...] a corner) as a mesh beside it. */
function replace(mesh, kept, cut) {
  const { attributes } = mesh.geometry;
  // Copies of the landmark share their buffers: only this mesh gets a new index, and the pieces beside the door are a mesh of their own.
  const local = new THREE.BufferGeometry();
  for (const [key, attr] of Object.entries(attributes)) local.setAttribute(key, attr);
  local.setIndex(new THREE.BufferAttribute(kept instanceof Array ? new Uint32Array(kept) : kept, 1)); local.boundingSphere = mesh.geometry.boundingSphere; local.boundingBox = mesh.geometry.boundingBox;
  mesh.geometry = local;
  if (!cut.length) return;
  const rest = new THREE.BufferGeometry();
  for (const [key, attr] of Object.entries(attributes)) {
    const size = attr.itemSize, out = new Float32Array(cut.length * size);
    cut.forEach((mix, i) => { for (const [v, weight] of mix) for (let k = 0; k < size; k++) out[i * size + k] += attr.getComponent(v, k) * weight; });
    rest.setAttribute(key, new THREE.BufferAttribute(out, size));
  }
  const piece = new THREE.Mesh(rest, mesh.material);
  piece.name = 'beside-the-door'; piece.matrixAutoUpdate = false; piece.matrix.copy(mesh.matrix);
  piece.castShadow = mesh.castShadow; piece.receiveShadow = mesh.receiveShadow;
  mesh.parent.add(piece); piece.updateMatrixWorld(true);
}

/** The parts of a triangle to the left and to the right of the door, as corners [[vertex, weight], ...]. */
function beside(tri, q, half) {
  const out = [];
  for (const side of [-1, 1]) {
    const far = (c) => side * c.x - half, ring = tri.map((v, k) => ({ x: q[k][0], mix: [[v, 1]] })), clipped = [];
    ring.forEach((a, k) => {
      const b = ring[(k + 1) % 3], da = far(a), db = far(b);
      if (da >= 0) clipped.push(a.mix);
      if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); clipped.push([...a.mix.map(([v, w]) => [v, w * (1 - t)]), ...b.mix.map(([v, w]) => [v, w * t])]); }
    });
    for (let k = 2; k < clipped.length; k++) out.push(clipped[0], clipped[k - 1], clipped[k]);
  }
  return out;
}

/**
 * Take away what an outside model has inside a room: `box` [lo, hi] in the model's own frame, of the meshes `which` picks.
 * A triangle that reaches out of the box keeps its parts out there.
 */
export function cutRoom(model, [lo, hi], which = () => true) {
  model.updateMatrixWorld(true);
  const home = model.matrixWorld.clone().invert(), m = new THREE.Matrix4(), found = [];
  model.traverse((o) => { if (o.isMesh && o.geometry.index && which(o)) found.push(o); });
  for (const mesh of found) {
    const { index, attributes } = mesh.geometry, at = attributes.position, e = m.multiplyMatrices(home, mesh.matrixWorld).elements, kept = [], cut = [];
    const spot = (i) => { const x = at.getX(i), y = at.getY(i), z = at.getZ(i); return [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]]; };
    for (let i = 0; i < index.count; i += 3) {
      const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)], q = tri.map(spot);
      if ([0, 1, 2].some((k) => q.every((c) => c[k] <= lo[k]) || q.every((c) => c[k] >= hi[k]))) { kept.push(...tri); continue; }
      let rest = tri.map((v, k) => ({ at: q[k], mix: [[v, 1]] }));
      const out = [];
      for (let k = 0; k < 3 && rest.length; k++) for (const [side, plane] of [[-1, lo[k]], [1, hi[k]]]) {
        const far = (c) => side * (c.at[k] - plane);
        fan(clipped(rest, far), out); rest = clipped(rest, (c) => -far(c));
      }
      if (rest.length < 3) kept.push(...tri); else cut.push(...out);
    }
    if (kept.length !== index.count) replace(mesh, kept, cut);
  }
}
/** The part of a ring of corners where `far` is not negative. */
function clipped(ring, far) {
  const out = [];
  ring.forEach((a, k) => {
    const b = ring[(k + 1) % ring.length], da = far(a), db = far(b);
    if (da >= 0) out.push(a);
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) { const t = da / (da - db); out.push({ at: a.at.map((x, i) => x + (b.at[i] - x) * t), mix: [...a.mix.map(([v, w]) => [v, w * (1 - t)]), ...b.mix.map(([v, w]) => [v, w * t])] }); }
  });
  return out;
}
const fan = (ring, out) => { for (let k = 2; k < ring.length; k++) out.push(ring[0].mix, ring[k - 1].mix, ring[k].mix); };
