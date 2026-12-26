// Cornices, door steps, small door roofs and awnings on the house fronts from Bay Street to the Marina: one list of corners in
// the order of the race, one plain material, two draws at most. Shapes and tones: house-trim-shape.mjs.
import * as T from 'three';
import FRONTS from './house-fronts.json';
import { houseTrim } from './house-trim-shape.mjs';
import { drawStretches } from '../stretches.mjs';

const SEEN_M = 260;

/** Add them. Returns { group, update(dt, camera), dispose(), info() }. */
export async function build({ scene, shadows = true }) {
  const group = new T.Group(), shape = houseTrim(FRONTS), drop = function () { this.array = null; }; let bytes = 0;
  const put = (a) => { bytes += a.array.byteLength; a.onUpload(drop); return a; };
  const position = put(new T.BufferAttribute(new Float32Array(shape.position), 3)), normal = put(new T.BufferAttribute(Int8Array.from(shape.normal, (v) => Math.round(v * 127)), 3, true)), color = put(new T.BufferAttribute(Uint8Array.from(shape.color, (v) => Math.min(255, Math.round(v * 255))), 3, true));
  const material = new T.MeshStandardMaterial({ name: 'phone-house-trim', vertexColors: true, roughness: .9, metalness: 0 });
  const meshes = shape.pieces.slice(0, 2).map((first) => {
    const g = new T.BufferGeometry(); g.setAttribute('position', position); g.setAttribute('normal', normal); g.setAttribute('color', color); g.setDrawRange(first.start, first.count); g.boundingSphere = new T.Sphere(new T.Vector3(), 1e5);
    const mesh = new T.Mesh(g, material); mesh.name = 'phone-house-trim'; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.receiveShadow = shadows; group.add(mesh); return mesh;
  });
  const pieces = shape.pieces.map(({ start, count, box }) => ({ start, count, box: new T.Box3(new T.Vector3(...box.slice(0, 3)), new T.Vector3(...box.slice(3))), on: false }));
  group.name = 'phone-house-trim'; scene.add(group);
  const frustum = new T.Frustum(), seenBy = new T.Matrix4();
  function update(dt, camera) {
    frustum.setFromProjectionMatrix(seenBy.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const p of pieces) p.on = p.box.distanceToPoint(camera.position) < SEEN_M && frustum.intersectsBox(p.box);
    drawStretches(pieces, meshes);
  }
  return { group, update, dispose() { group.removeFromParent(); for (const m of meshes) m.geometry.dispose(); material.dispose(); }, info: () => ({ MB: +(bytes / 1e6).toFixed(2), triangles: shape.position.length / 9, draws: meshes.filter((m) => m.visible).length }) };
}
