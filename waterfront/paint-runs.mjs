// Where a street's lane paint is kept while the player drives (markings.js, createNeighborhoodMarkings).
// The paint of the city is streamed in square cells round the car. A street belongs to the cell its middle
// is in, which is right for a city block. A long road without a junction (the Great Highway from Lincoln Way
// to Sloat Boulevard is one record of 3.2 km) had its paint in one cell in the middle, so a car anywhere else
// on it drove over bare asphalt. Such a road is cut into runs, and each run belongs to the cell it lies in.

/** Longest run, metres: with cells of 250 m, a car on any part of a street has its paint. */
export const RUN_M = 250;

/** The runs of one street: [{ from, to, x, z }], metres along it and the point its cell is taken from. */
export function paintRuns(points, longest = RUN_M) {
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const length = at.at(-1);
  if (length <= longest * 1.5) { const [x, z] = points[Math.floor(points.length / 2)]; return [{ from: -Infinity, to: Infinity, x, z }]; }
  const n = Math.ceil(length / longest), out = [];
  for (let k = 0; k < n; k++) {
    const s = length * (k + .5) / n, i = Math.max(1, at.findIndex(v => v >= s)), t = (s - at[i - 1]) / (at[i] - at[i - 1]);
    out.push({ from: k ? length * k / n : -Infinity, to: k < n - 1 ? length * (k + 1) / n : Infinity,
      x: points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t, z: points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t });
  }
  return out;
}
