// Room for the chase camera (chase.js). A car that stands close behind the player's hides the whole view, as a wall
// does, so the camera comes in front of it. The player's Foschia carries the camera 1.4 m above the road, lower than
// most roofs: it stood inside the truck or the van behind at a light and at a pickup (the playthrough bots, 2026-12-24).

/** The camera stays this far from a car's body (m). */
const GAP = .25;
/** A car's hood and trunk: its first and last `ends` m rise to `low` of its height. From `box` m of height on it is a van, a truck or a streetcar, as high at its ends. */
const SHAPE = Object.freeze({ ends: 1.05, low: .74, box: 1.9 });

/** The vehicles in a list of what the car can meet (circles that carry a `body`: street-vehicles.mjs vehicleBody), each once. */
export function carsAmong(obstacles) {
  const out = new Map();
  for (const { body } of obstacles) if (body?.box && body.height > 1 && Number.isFinite(body.y)) out.set(body.key, body);
  return [...out.values()];
}

/** Is a camera at (x, y, z) in one of these cars, or closer to it than GAP? */
export function insideCar(cars, x, y, z) {
  return cars.some((c) => {
    const { heading, hl, hw } = c.box, s = Math.sin(heading), co = Math.cos(heading), dx = x - c.x, dz = z - c.z;
    const along = Math.abs(dx * s - dz * co), across = Math.abs(dx * co + dz * s);
    if (along > hl + GAP || across > hw + GAP || y < c.y - 1) return false;
    const top = c.height < SHAPE.box && along > hl - SHAPE.ends ? c.height * SHAPE.low : c.height;
    return y < c.y + top + GAP;
  });
}

/** How deep over a car's body the boom may reach for each metre it stands above it: past that the car's roof or hood fills the bottom of the picture. */
const OVER = .65;
/**
 * The same boom where it passes over these cars: up to the point from which too much of a roof or a hood would show, or
 * Infinity. (Owner, 2026-12-24: the roof of the car behind filled the bottom third of the picture.)
 */
export function boomOver(cars, at, back) {
  const start = cars.length ? at(0) : null;
  let most = Infinity;
  for (const c of cars) {
    if (insideCar([c], start.x, c.y, start.z)) continue;
    let from = null;
    for (let r = .6; r < Math.min(back + .1, most); r += .1) {
      const p = at(r), over = insideCar([c], p.x, c.y, p.z);
      if (!over) { if (from !== null) break; continue; }
      from ??= r;
      if (insideCar([c], p.x, p.y - OVER * (r - from), p.z)) { most = Math.max(.5, r - .1); break; }
    }
  }
  return most;
}

/**
 * How long the camera's boom may be (m): up to the first point of it that is in one of these cars, or Infinity when all
 * `back` metres of it are free. at(r): the point of the boom r metres behind the player's car, { x, y, z }.
 */
export function boomRoom(cars, at, back) {
  // (a car that the player's own drives through, in the moment after a reset, has no place behind it: it is left out)
  const start = cars.length ? at(0) : null, others = cars.filter((c) => !insideCar([c], start.x, c.y, start.z));
  if (others.length) for (let r = .6; r < back + .1; r += .1) { const p = at(r); if (insideCar(others, p.x, p.y, p.z)) return Math.max(.5, r - .1); }
  return Infinity;
}
