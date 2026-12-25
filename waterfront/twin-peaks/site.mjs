// What Twin Peaks changes in the world a car meets: the outcrops stop it, and the survey's 81-foot "building" at the
// lookout (a radio mast, read from the air as a solid block) is a low radio house with a mast on it (index.js).
import data from './hill.json' with { type: 'json' };

export const RADIO_HOUSE = '201006.0156289', RADIO_ROOF_M = 4.2;

const EIGHT = Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)]);
export const rockColliders = () => data.rocks.map(([x, y, z, r, tall, turn], i) => {
  const c = Math.cos(turn), s = Math.sin(turn);
  // The drawn rock is longer than wide (index.js LONG, WIDE); the collider stays a little inside it.
  return { id: 'twin-peaks-rock-' + i, baseY: y - 1.2, topY: y + tall * 0.8, footprint: EIGHT.map(([a, b]) => [x + a * r * 1.05 * c + b * r * 0.62 * s, z - a * r * 1.05 * s + b * r * 0.62 * c]) };
});
/** The radio house as tall as it is, for the drawing and the world. */
export const lowRadioHouse = (tile) => (tile.buildings.some((b) => b.id === RADIO_HOUSE)
  ? { ...tile, buildings: tile.buildings.map((b) => (b.id === RADIO_HOUSE ? { ...b, topY: b.baseY + RADIO_ROOF_M } : b)) } : tile);
