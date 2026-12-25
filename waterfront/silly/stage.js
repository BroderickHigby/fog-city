// Draws every silly thing in one go: one BatchedMesh, one material, one instance for each thing. Render only.
import * as T from 'three';
import { makeShapes, PARTY } from './shapes.js';

const UP = new T.Vector3(0, 1, 0), WHITE = new T.Color(1, 1, 1);

/** Further than this a thing is drawn plain (m). */
export const PLAIN = 38;

/** rest(): resolves in a later frame; awaited between two shapes, so that no frame pays for all of them. */
export async function createStage(scene, most = 520, rest = () => Promise.resolve()) {
  const shapes = [];
  for (const s of makeShapes()) { shapes.push(s); await rest(); }
  const points = shapes.reduce((n, [, near, far]) => n + near.attributes.position.count + (far?.attributes.position.count ?? 0), 0);
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0, name: 'silly things' });
  const mesh = new T.BatchedMesh(most, points, 0, material);
  mesh.name = 'silly things'; mesh.castShadow = true; mesh.receiveShadow = true; mesh.sortObjects = false;
  // (each thing has its own box, tested by the batch itself)
  mesh.frustumCulled = false; mesh.perObjectFrustumCulled = true;
  const ids = {};
  for (const [name, near, far] of shapes) { const a = mesh.addGeometry(near); (ids[name] ??= []).push([a, far ? mesh.addGeometry(far) : a]); near.dispose(); far?.dispose(); }
  const party = PARTY.map((c) => new T.Color(c));
  const free = [], live = new Set();
  for (let i = 0; i < most; i++) { const id = mesh.addInstance(ids.string[0][0]); mesh.setVisibleAt(id, false); mesh.setColorAt(id, WHITE); free.push(id); }
  scene.add(mesh);
  const m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), p = new T.Vector3(), k = new T.Vector3(), a = new T.Vector3();
  return {
    mesh, material,
    /** Gives an item its place in the batch: false when the batch is full. */
    take(it) {
      const id = free.pop();
      if (id === undefined) return false;
      const set = ids[it.kind], n = Math.abs(it.tone | 0);
      it.slot = id; it.shown = false; it.pair = set[n % set.length]; it.plain = true; live.add(id);
      mesh.setGeometryIdAt(id, it.pair[1]); mesh.setColorAt(id, it.kind === 'balloon' ? party[n % party.length] : WHITE);
      return true;
    },
    give(it) { if (it.slot === undefined) return; mesh.setVisibleAt(it.slot, false); live.delete(it.slot); free.push(it.slot); it.slot = undefined; },
    /** Moves an item to where it is now. far: metres from the eye. */
    put(it, far = 0) {
      if (it.slot === undefined) return;
      const on = !it.hide && (it.kind !== 'string' || Boolean(it.from));
      if (on !== it.shown) { mesh.setVisibleAt(it.slot, on); it.shown = on; }
      if (!on) return;
      const plain = far > (it.kind === 'envelope' ? 3 : 1) * (it.plain ? PLAIN - 4 : PLAIN);
      if (plain !== it.plain) { mesh.setGeometryIdAt(it.slot, it.pair[plain ? 1 : 0]); it.plain = plain; }
      if (it.kind === 'string') { p.set(it.from.x, it.from.y, it.from.z); a.set(it.to.x - it.from.x, it.to.y - it.from.y, it.to.z - it.from.z); const l = a.length() || 0.01, w = it.thick ?? 1; q.setFromUnitVectors(UP, a.divideScalar(l)); k.set(w, l, w); }
      else { p.set(it.x, it.y, it.z); if (it.leanX !== undefined) q.setFromEuler(e.set(-it.leanZ, 0, it.leanX, 'XYZ')); else q.setFromEuler(e.set(-it.tip, -it.yaw, it.roll, 'YXZ')); k.setScalar(it.size); }
      mesh.setMatrixAt(it.slot, m.compose(p, q, k));
    },
    info: () => ({ live: live.size, free: free.length, points }),
    dispose() { mesh.removeFromParent(); mesh.dispose(); material.dispose(); },
  };
}
