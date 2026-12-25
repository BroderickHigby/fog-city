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
 * The share of this frame's own movement to smear: about one 85th of a second of it whatever the frame rate, faded
 * in by speed. From 80 to 145 mph it grows by half again. 0 on a held clock or a long gap.
 */
export function blurShare({ dt, speed, boost = 0 }) {
  if (!(dt > 0) || dt > .2) return 0;
  return smooth(BLUR_FROM, BLUR_FULL, speed + (boost ? 6 : 0)) * Math.min(1, (.7 + .35 * smooth(BLUR_FULL, 65, speed)) / 60 / dt);
}
