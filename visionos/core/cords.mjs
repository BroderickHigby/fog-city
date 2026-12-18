// A cord from one point to another as a basis the app draws a unit cord by (the game's lines a
// pixel wide: the park's kite strings, Marina Green's kite lines): Y runs from a to b (its length),
// X and Z of unit length square to it, X across it from the world's up (from east when it hangs
// straight). The cord's place is a.

/** [X, Y, Z] of the cord from a to b (each [x, y, z]). */
export function cordBasis(a, b) {
  const y = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], length = Math.hypot(...y) || 1;
  const u = y.map((v) => v / length);
  let x = Math.abs(u[1]) < 0.99 ? [u[2], 0, -u[0]] : [0, -u[2], u[1]];
  const xl = Math.hypot(...x);
  x = x.map((v) => v / xl);
  const z = [x[1] * u[2] - x[2] * u[1], x[2] * u[0] - x[0] * u[2], x[0] * u[1] - x[1] * u[0]];
  return [x, y, z];
}
