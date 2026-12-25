// Things that ride on the player's car (cold-chain/, bomb/): the drawn car near a point, and where on it something can stand.
//
// What rides along is a child of the car's sprung body: it then follows the car's pose, its pitch and roll and the renderer's smoothing
// between two ticks exactly, with no lag. (Put into the street from the car's pose each frame, it would shake.)
import * as T from 'three';

/** The player's car near (x, z): its chassis (at the scene's root), its body (the sprung group) and its model, or null. */
export function findCar(scene, x, z) {
  const kids = scene?.children;
  if (!Array.isArray(kids) || !Number.isFinite(x) || !Number.isFinite(z)) return null;
  let best = null, least = 64;
  for (const chassis of kids) {
    if (!chassis?.isGroup || chassis.children.length > 8) continue;
    const dx = chassis.position.x - x, dz = chassis.position.z - z, d = dx * dx + dz * dz;
    if (d >= least) continue;
    const body = chassis.children[0];
    if (!body?.isGroup) continue;
    const model = body.children.find((m) => m?.getObjectByName?.('cab')?.userData?.cabin);
    if (!model) continue;
    best = { chassis, body, model }; least = d;
  }
  return best;
}

const r2 = (v) => Math.round(v * 1000) / 1000;
/**
 * Asks the car itself (`body`: its body group; `model`: its glTF scene in it), in the body's frame (m, facing -z):
 * { box (of the shell), wheel (the steering wheel's place), top(x, z, most) }: how high its surface is there, the glass left out, and nothing
 * above `most` (a roof over the dash); null beside it. A look goes through every triangle under the point: not many in one frame.
 */
export function measureCar({ body, model }) {
  body.updateWorldMatrix(true, true);
  const inv = new T.Matrix4().copy(body.matrixWorld).invert(), local = (p) => p.clone().applyMatrix4(inv);
  const wheelNode = model.getObjectByName('steering_wheel');
  const wheel = wheelNode ? local(wheelNode.getWorldPosition(new T.Vector3())) : new T.Vector3(-0.37, 1, -0.5);
  const shell = model.getObjectByName('body') ?? model, box = new T.Box3(), part = new T.Box3(), m = new T.Matrix4();
  shell.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    part.copy(o.geometry.boundingBox).applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld));
    box.union(part);
  });
  if (box.isEmpty()) box.set(new T.Vector3(-0.95, 0.1, -2.2), new T.Vector3(0.95, 1.5, 2.1));
  const ray = new T.Raycaster();
  function top(x, z, most = box.max.y) {
    // (the car has moved on since)
    body.updateWorldMatrix(true, true); inv.copy(body.matrixWorld).invert();
    const from = new T.Vector3(x, box.max.y + 1, z).applyMatrix4(body.matrixWorld), dir = new T.Vector3(x, box.min.y, z).applyMatrix4(body.matrixWorld).sub(from);
    ray.far = dir.length(); ray.set(from, dir.normalize());
    for (const h of ray.intersectObject(model, true)) {
      if (!h.object.visible || /glass/i.test(h.object.material?.name ?? '')) continue;
      const y = local(h.point).y;
      if (y <= most) return y;
    }
    return null;
  }
  return { box, wheel, top };
}
/** The middle of the rear deck, [x, y, z]: where something big rides in sight of the chase camera. */
export function rearDeck({ box, top }) {
  const z = box.max.z - 0.42;
  return [0, r2(top(0, z) ?? box.max.y - 0.4), r2(z)];
}
/** The passenger's corner of the dash, [x, y, z], where the driver's view stays clear and the chase camera sees it beside the headrest. */
export function dashCorner({ box, wheel, top }) {
  const x = Math.min(-wheel.x + 0.19, box.max.x - 0.36), z = wheel.z - 0.34;
  return [r2(x), r2(top(x, z, wheel.y + 0.3) ?? wheel.y + 0.04), r2(z)];
}
