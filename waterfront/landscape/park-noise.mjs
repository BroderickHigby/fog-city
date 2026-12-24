// The ground noise of the lawn shaders (src/render/grass-noise.ts) for scripts: the same patches, point by point.
const mix = (a, b, t) => a + (b - a) * t;

/** The lattice hash of src/render/grass-noise.ts, so the blades follow the ground shader's own patches. */
function cellHash(x, z) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(z | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
export function groundNoise(x, z) {
  const i = Math.floor(x), k = Math.floor(z), fx = x - i, fz = z - k, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  return mix(mix(cellHash(i, k), cellHash(i + 1, k), u), mix(cellHash(i, k + 1), cellHash(i + 1, k + 1), u), v);
}
export function groundFbm(x, z) {
  let sum = 0, a = 0.5;
  for (let i = 0; i < 4; i++) { sum += a * groundNoise(x, z); x = x * 2.07 + 13.7; z = z * 2.07 + 13.7; a *= 0.5; }
  return sum;
}
