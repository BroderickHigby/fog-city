// The four wheels of a street family car the player, a rival or a friend drives. They roll with the ground under each
// hub, the front pair steers, and each hub keeps to the road while the body leans and dives over it (as vehicle.js does
// for the player's own car). Works on any object with position and rotation; no three.js needed.
import { wheelTravel } from '../driving-pose.mjs';
import { wheelRollSpeed, wheelSteer } from '../tire-feedback.mjs';

const NAMES = ['FL', 'FR', 'RL', 'RR'];
const TURN = 2 * Math.PI;

/** `root`: the model, standing at the body's own origin; `radius`: the wheel's radius, m. */
export function familyWheels(root, radius) {
  const wheels = NAMES.map((name, i) => {
    const node = root.getObjectByName('wheel_' + name);
    if (!node) return null;
    node.rotation.order = 'YXZ';
    return { node, i, x: node.position.x, y: node.position.y, z: node.position.z };
  }).filter(Boolean);
  return {
    count: wheels.length,
    /** `springs`: the pose placeVehicle returned, or null for a car at rest; `body`: the body's matrix elements (column major). */
    update(c, springs, body, dt) {
      for (const { node, i, x, y, z } of wheels) {
        const steer = wheelSteer(c.steer ?? 0, i);
        node.rotation.y = -steer;
        node.rotation.x = (node.rotation.x - wheelRollSpeed(c, i, steer) * dt / radius) % TURN;
        const height = springs?.wheels?.[i];
        node.position.y = Number.isFinite(height)
          ? y + wheelTravel(y + height, body[1] * x + body[5] * y + body[9] * z + body[13], body[5])
          : y;
      }
    },
  };
}
