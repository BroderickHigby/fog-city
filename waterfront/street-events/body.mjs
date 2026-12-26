// Where things are on and round a car: what an event fixes to a car of the traffic, and how near the player's car is. Pure.
import { CAR } from '../../src/sim/car.ts';

/** The traffic's cars are drawn this high over their own place (vehicle-ground.mjs FLEET_DRAW_LIFT_M). */
export const LIFT = 0.155;

/** The turn of a car { heading, pitch, roll } as it is drawn, as a quaternion [x, y, z, w] (vehicle-ground.mjs placeVehicle: YXZ), into `out`. */
export function turnOf({ heading, pitch = 0, roll = 0 }, out = [0, 0, 0, 1]) {
  const x = pitch / 2, y = -heading / 2, z = -roll / 2, cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
  out[0] = sx * cy * cz + cx * sy * sz; out[1] = cx * sy * cz - sx * cy * sz; out[2] = cx * cy * sz - sx * sy * cz; out[3] = cx * cy * cz + sx * sy * sz;
  return out;
}
/** a then b (b is turned in a's frame). */
export const times = ([ax, ay, az, aw], [bx, by, bz, bw]) => [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
/** The vector v turned by q. */
export function turned([a, b, c, w], x, y, z) {
  const tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x);
  return [x + w * tx + b * tz - c * ty, y + w * ty + c * tx - a * tz, z + w * tz + a * ty - b * tx];
}
/** A turn by `angle` about one axis, 'x' | 'y' | 'z'. */
export const about = (axis, angle) => { const s = Math.sin(angle / 2); return [axis === 'x' ? s : 0, axis === 'y' ? s : 0, axis === 'z' ? s : 0, Math.cos(angle / 2)]; };

/**
 * A place fixed to a car of the traffic (`c`: its state): `right`, `up` over the road, `back` of its middle (m), turned by `q` in its
 * frame: { x, y, z, q }, ready for a block's put(i, x, y, z, q).
 */
export function mount(c, [right, up, back], q = null, lift = LIFT) {
  const t = turnOf(c), [x, y, z] = turned(t, right, up, back);
  return { x: c.x + x, y: c.y + lift + y, z: c.z + z, q: q ? times(t, q) : t };
}

/** How far (x, z) is from the player's car's body, m: 0 inside it. */
export function gap(car, x, z) {
  const s = Math.sin(car.heading), c = Math.cos(car.heading), dx = x - car.x, dz = z - car.z;
  return Math.hypot(Math.max(0, Math.abs(dx * s - dz * c) - CAR.halfLength), Math.max(0, Math.abs(dx * c + dz * s) - CAR.halfWidth));
}
/** Where (x, z) is from a car: { along (m in front), across (m to its right) }. */
export function inFront(car, x, z) {
  const s = Math.sin(car.heading), c = Math.cos(car.heading), dx = x - car.x, dz = z - car.z;
  return { along: dx * s - dz * c, across: dx * c + dz * s };
}
