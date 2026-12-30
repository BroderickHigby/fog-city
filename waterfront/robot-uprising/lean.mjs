// How the street leans where something lies on it (effects.js: the marks of a fire). Pure.
/** The middle one of three. */
const middle = (a, b, c) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
/** The rise of the street at a place, in metres a metre: `vx` to the east, `vz` to the south. It takes three steps in a row each way and the
 *  middle one counts, so that one curb or one wall beside the place does not tip it. 0 where nobody knows the ground. */
export function leanAt(ground, x, y, z, step = 1.6) {
  const along = (dx, dz) => {
    if (!ground) return 0;
    const [a, b, c, d] = [-1.5, -.5, .5, 1.5].map((k) => ground(x + dx * k * step, z + dz * k * step, y + 1)), rise = middle(b - a, c - b, d - c) / step;
    return Math.abs(rise) < .5 ? rise : 0;
  };
  return { vx: along(1, 0), vz: along(0, 1) };
}
