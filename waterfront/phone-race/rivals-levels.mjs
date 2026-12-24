// How far each level of detail of a rival's car goes, in metres from the camera. No three.js here, so it is tested in node.
export const VIEW = Object.freeze({ near: 13, nearest: 2, mid: 45, hide: 420, behind: 30, most: 15 });
/** The detail level of each car. distances: metres from the camera, null for a car that is not drawn. */
export function levels(distances, V = VIEW) {
  const close = distances.map((d, i) => [d, i]).filter(([d]) => d !== null && d < V.near).sort((a, b) => a[0] - b[0]).slice(0, V.nearest).map(([, i]) => i);
  return distances.map((d, i) => (d === null || d > V.hide ? null : close.includes(i) ? 'near' : d < V.mid ? 'mid' : 'far'));
}

const WAY = Object.freeze({ back: -3, front: 2.6, side: 1.9, room: .3 });
/**
 * A car right behind the player's is under the camera, which then looks past its wheel and its windshield. Such a car is not
 * drawn until it is clear of the view again. ahead, beside: metres from the camera to its middle, along and across the view;
 * was: it was in the way before (it comes back a little later, so that it does not flicker).
 */
export function inTheWay(ahead, beside, was = false, W = WAY) {
  const room = was ? W.room : 0;
  return Math.abs(beside) < W.side + room && ahead > W.back - room && ahead < W.front + room;
}
