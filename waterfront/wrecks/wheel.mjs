// A wheel torn off in a wreck: it bounces, rolls on by itself, leans into a turn as it slows, falls over and lies flat.
// (The box solver of the other parts would make it tumble like a brick.) Pure: no three.js, no clock, no random.
// State: center x, y, z; vx, vy, vz; way (bearing it rolls along); spin and lean (rad); rest.
const G = 9.81;
export const makeWheel = ({ x, y, z, vx, vy, vz, r = .34, lean = .08 }) =>
  ({ x, y, z, vx, vy, vz, r, cy: r, way: Math.atan2(vx, -vz), spin: 0, lean, fall: 0, rest: false, q: [0, 0, 0, 1] });

export function moveWheel(w, dt, floor) {
  if (w.rest) return;
  const flat = .11, high = Math.max(flat, w.r * Math.cos(w.lean) + flat * Math.abs(Math.sin(w.lean)));
  w.vy -= G * dt;
  let v = Math.hypot(w.vx, w.vz);
  if (v > .3) w.way = Math.atan2(w.vx, -w.vz);
  w.x += w.vx * dt; w.z += w.vz * dt; w.y += w.vy * dt;
  if (w.y <= floor + high) {
    w.y = floor + high;
    w.vy = w.vy < -1.2 ? -w.vy * .45 : 0;
    const over = Math.abs(w.lean) > 1.2, slow = Math.max(0, v - (over ? 6 : .9 + .02 * v * v) * dt);
    // (it steers the way it leans, and a slow wheel cannot hold itself up)
    const turn = over || v < .5 ? 0 : Math.min(1.6, G * Math.tan(Math.min(.6, Math.abs(w.lean))) / v) * Math.sign(w.lean) * dt;
    w.way += turn; v = slow;
    w.vx = Math.sin(w.way) * v; w.vz = -Math.cos(w.way) * v;
    const hold = Math.min(1, v / 4);
    w.fall += (G / w.r * Math.sin(w.lean) * .5 * (1 - hold) - 3 * hold * (w.lean - .06 * Math.sign(w.lean))) * dt;
    w.fall *= 1 - .6 * dt;
    w.lean += w.fall * dt;
    if (Math.abs(w.lean) >= Math.PI / 2) {
      w.lean = Math.sign(w.lean) * Math.PI / 2; w.fall = Math.abs(w.fall) > 1 ? -w.fall * .25 : 0;
      if (v < .1 && w.fall === 0) { w.rest = true; w.vx = w.vy = w.vz = 0; }
    }
  }
  w.spin -= v / w.r * dt;
  // (turned about its own axle, then leaned, then along its way: -way about y, lean about z, spin about x)
  const [a, b, c] = [-w.way / 2, -w.lean / 2, w.spin / 2], [sy, cy, sz, cz, sx, cx] = [Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b), Math.sin(c), Math.cos(c)];
  const yz = [sy * sz, sy * cz, cy * sz, cy * cz];
  w.q = [yz[3] * sx + yz[0] * cx, yz[1] * cx + yz[2] * sx, yz[2] * cx - yz[1] * sx, yz[3] * cx - yz[0] * sx];
}
