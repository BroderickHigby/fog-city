// The rivals after a race. The race is over ten seconds after its result, and all its cars went at that moment, also the one
// parked beside the player (found with scripts/qa/waterfront/car-pops.mjs, 2026-12-25; owner, 2026-12-24: "the cars just
// disappear"). Now a rival stays, solid and at rest, until the player can not see it.

/** The rivals ([{ key, d }]) that stay: those the player sees (`seen`: a car state -> boolean). A wreck (`loose`) goes with the race's physics. */
export const staying = (list, { seen, loose = null }) => list.filter((it) => !loose?.has(it.key) && Boolean(seen?.(it.d.car)));
/** How often (ticks) the ones that stay are looked at again. */
export const LOOK_TICKS = 15;

/**
 * Can the player see a car at `c` ({ x, z })? `eye`: the camera, { x, z, dx, dz } (where it looks). In front of it, 75 degrees
 * to each side, or right beside it. A house between them does not count: a roof over a wall is still a car in view.
 */
export const VIEW = Object.freeze({ far: 420, beside: 25, cos: .26 });
export function mayBeSeen(eye, c) {
  if (!eye) return false;
  const x = c.x - eye.x, z = c.z - eye.z, d = Math.hypot(x, z);
  return d < VIEW.beside || (d < VIEW.far && x * eye.dx + z * eye.dz > VIEW.cos * d);
}
