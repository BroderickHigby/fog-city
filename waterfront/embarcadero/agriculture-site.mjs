// Agriculture Building, 101 The Embarcadero. Only its straight public street elevation is registered.
const a = [103.28, 142.51], b = [134.36, 184.99];
const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
const tx = (b[0] - a[0]) / length, tz = (b[1] - a[1]) / length;

export const AGRICULTURE = {
  id: '201006.0001038', tile: 't0_0', a, b, length, baseY: 1.36, footY: -.05, topY: 15.76,
};

// World metres. Station increases southeast from the northwest corner; positive depth is indoors.
export function agriculturePoint(station, depth, worldY) {
  return [a[0] + tx * station + tz * depth, worldY, a[1] + tz * station - tx * depth];
}
