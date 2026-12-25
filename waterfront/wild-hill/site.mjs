// What stops a car on a wild hill.
const EIGHT = Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)]);
/** Solid outcrops: `rocks` as wild-hill/bake.mjs lists them. */
export const rockColliders = (id, rocks) => rocks.map(([x, y, z, r, tall, turn], i) => {
  const c = Math.cos(turn), s = Math.sin(turn);
  // The drawn rock is longer than wide (index.js LONG, WIDE); the collider stays a little inside it.
  return { id: id + '-rock-' + i, baseY: y - 1.2, topY: y + tall * 0.8, footprint: EIGHT.map(([a, b]) => [x + a * r * 1.05 * c + b * r * 0.62 * s, z - a * r * 1.05 * s + b * r * 0.62 * c]) };
});
