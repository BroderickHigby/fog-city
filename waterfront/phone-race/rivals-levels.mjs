// How far each level of detail of a rival's car goes, in metres from the camera. No three.js here, so it is tested in node.
export const VIEW = Object.freeze({ near: 13, nearest: 2, mid: 45, hide: 420, behind: 30, most: 8 });
/** The detail level of each car. distances: metres from the camera, null for a car that is not drawn. */
export function levels(distances, V = VIEW) {
  const close = distances.map((d, i) => [d, i]).filter(([d]) => d !== null && d < V.near).sort((a, b) => a[0] - b[0]).slice(0, V.nearest).map(([, i]) => i);
  return distances.map((d, i) => (d === null || d > V.hide ? null : close.includes(i) ? 'near' : d < V.mid ? 'mid' : 'far'));
}
