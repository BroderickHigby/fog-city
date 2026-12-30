// What the speed blur (look/speed-blur.js) must know of the drive, written once per drawn frame by the race
// layer (race/index.js frame()), read when the picture is finished. `cars` are the cars that move with the
// view: the player's first, then the nearest rivals. They stay sharp.
export const speedState = { dt: 0, speed: 0, boost: 0, cars: [] };
export const BLUR_CARS = 5;

/** cars: [{ x, y, z, heading, pitch }] (pitch: the road's grade under it, m per m forward). */
export function setSpeedState(dt, player, rivals = [], boost = 0) {
  speedState.dt = dt;
  speedState.boost = boost;
  speedState.speed = player ? Math.hypot(player.speed ?? 0, player.lateral ?? 0) : 0;
  if (!player) { speedState.cars = []; return; }
  const near = rivals.filter(Boolean).map((c) => [c, Math.hypot(c.x - player.x, c.z - player.z)])
    .filter(([, d]) => d < 60).sort((a, b) => a[1] - b[1]).slice(0, BLUR_CARS - 1).map(([c]) => c);
  speedState.cars = [player, ...near];
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** m/s: 35 mph the blur begins, 80 mph it is whole. */
export const BLUR_FROM = 15.6, BLUR_FULL = 35.8;
/**
 * The share of this frame's own movement to smear: about one 70th of a second of it whatever the frame rate, faded
 * in by speed. From 80 to 135 mph it grows by a third. 0 on a held clock or a long gap.
 */
export function blurShare({ dt, speed, boost = 0 }) {
  if (!(dt > 0) || dt > .2) return 0;
  return smooth(BLUR_FROM, BLUR_FULL, speed + (boost ? 6 : 0)) * Math.min(1, (.85 + .25 * smooth(BLUR_FULL, 60, speed)) / 60 / dt);
}

/** The car's box, as the blur's onCar() tests it (2.75 m along, 1.3 m aside, 0.05 to 2.4 m up the grade), on the screen:
 *  [min u, min v, max u, max v] padded by `pad`, or the whole screen when a corner is behind the camera. `project(x, y, z)`
 *  gives [u, v] or null. Only the depth under this box can be a car, so a tap outside every box needs no depth read. */
export function carScreenBox(c, project, pad = 0) {
  const fx = Math.sin(c.heading), fz = -Math.cos(c.heading), g = c.pitch ? Math.tan(c.pitch) : 0, y0 = c.y ?? 0;
  let x0 = Infinity, v0 = Infinity, x1 = -Infinity, v1 = -Infinity;
  for (const along of [-2.75, 2.75]) for (const side of [-1.3, 1.3]) for (const up of [0.05, 2.4]) {
    const q = project(c.x + fx * along - fz * side, y0 + up + along * g, c.z + fz * along + fx * side);
    if (!q) return [-1, -1, 2, 2];
    x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); v0 = Math.min(v0, q[1]); v1 = Math.max(v1, q[1]);
  }
  return [x0 - pad, v0 - pad, x1 + pad, v1 + pad];
}
