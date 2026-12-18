// The passenger's pose across the walker/rider handoff. The promenade draws the walking fare on
// its own skinned body (CrowdHumans); waterfront/boarding draws the same character on the
// occupants' rider body while getting in and out. At each switch the body that takes over starts
// in the other one's last pose, so nothing jumps:
// - boarding: promenade/view.js records the walker's drawn pose every frame (walker()); the
//   boarding starts from the last one (lastWalker()) and blends into its own motion.
// - alighting: the boarding module leaves its final pose here (seedWalker()); the first frames of
//   the walker blend out of it (walker() again, right after the body is posed).
// Render-only. No DOM, network, clock or Math.random.
import * as T from 'three';

/** The walker blends out of the alighting's last pose over this long (s). */
export const BLEND_OUT_S = 0.35;
/** A seed not used within this long (s of walker frames) is dropped. */
const SEED_LIFE_S = 30;

const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

export function createPassengerHandoff() {
  let last = null, seed = null;
  const _q = new T.Quaternion(), _m = new T.Matrix4(), _p = new T.Vector3(), _r = new T.Quaternion(), _s = new T.Vector3();
  function bonesOf(root) {
    const list = [];
    root.traverse((o) => { if (o.isBone) list.push(o); });
    return list;
  }
  return {
    /**
     * promenade/view.js, right after the passenger's skinned body is posed this frame
     * (humans.add(...) returned true): blend a pending seed in, then record the drawn pose.
     */
    walker(id, root, dt = 0) {
      if (!root) return;
      const bones = bonesOf(root);
      if (seed && seed.id === id) {
        // the first frame the walker shows is the seed itself
        const w = seed.used ? 1 - smooth((seed.age += Math.max(0, dt)) / BLEND_OUT_S) : 1;
        seed.used = true;
        if (w > 0) {
          const index = seed.index ??= new Map(seed.pose.names.map((n, i) => [n, i]));
          for (const b of bones) {
            const i = index.get(b.name);
            if (i === undefined) continue;
            _q.fromArray(seed.pose.quat, i * 4); b.quaternion.slerp(_q, w);
            b.position.x += (seed.pose.pos[i * 3] - b.position.x) * w;
            b.position.y += (seed.pose.pos[i * 3 + 1] - b.position.y) * w;
            b.position.z += (seed.pose.pos[i * 3 + 2] - b.position.z) * w;
          }
          // the root: from the seed's world transform toward the walker's own
          root.updateWorldMatrix(true, false);
          _m.copy(root.parent ? root.parent.matrixWorld : _m.identity()).invert().multiply(seed.pose.matrixWorld).decompose(_p, _r, _s);
          root.position.lerp(_p, w); root.quaternion.slerp(_r, w);
          root.updateMatrixWorld(true);
        } else seed = null;
      }
      if (seed && seed.id !== id && (seed.age += Math.max(0, dt)) > SEED_LIFE_S) seed = null;
      root.updateWorldMatrix(true, true);
      const n = bones.length;
      if (!last || last.pose.names.length !== n) last = { id, matrixWorld: new T.Matrix4(), pose: { names: [], pos: new Float32Array(n * 3), quat: new Float32Array(n * 4), scale: new Float32Array(n * 3) } };
      last.id = id;
      last.matrixWorld.copy(root.matrixWorld);
      bones.forEach((b, i) => { last.pose.names[i] = b.name; b.position.toArray(last.pose.pos, i * 3); b.quaternion.toArray(last.pose.quat, i * 4); b.scale.toArray(last.pose.scale, i * 3); });
    },
    /** The passenger `id`'s last drawn walker pose ({matrixWorld, pose}), or null. */
    lastWalker(id) { return last && last.id === id ? last : null; },
    /** The pose the walker `id` starts in when it next appears ({names, pos, quat, scale, matrixWorld}). */
    seedWalker(id, pose) { seed = { id, pose, age: 0, index: null }; },
    /** For tests. */
    info() { return { last: last?.id ?? null, seed: seed ? { id: seed.id, age: seed.age } : null }; },
  };
}
