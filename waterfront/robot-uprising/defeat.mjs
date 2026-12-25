// The robots have won (owner, 2026-12-25: "I should fall down ... I should respawn"): he goes down, time runs slow, the
// picture turns gray under one big word, and three seconds later he stands beside his car, whole. Pure: seconds of the
// clock on the wall, whatever the game's own time does. The word and its look are this game's own.
export const DEFEAT = Object.freeze({
  word: 'FLATTENED',
  slow: .35, slowFor: 1.5, after: .7, // how fast time runs, for how long, and then
  dark: 2.55, back: 3,                // from when the picture goes dark, and when he is back
  calm: 6,                            // s after that in which no robot begins
});
/** t: s since he went down, or null. */
export const createDefeat = () => ({ t: null });
export const beginDefeat = (d) => { d.t = 0; };
/** How fast time runs now. */
export const paceOf = (d) => (d.t === null ? 1 : d.t < DEFEAT.slowFor ? DEFEAT.slow : DEFEAT.after);
/** One tick of the game (`dt` of the game's time): true once, when he is to come back. */
export function stepDefeat(d, dt) {
  if (d.t === null) return false;
  d.t += dt / paceOf(d);
  if (d.t < DEFEAT.back) return false;
  d.t = null; return true;
}
/** Places to stand beside a car, the best first: the driver's side, then all round it, then farther off. {x, z, heading} */
export function placesBeside(car, half, room = .75) {
  const fx = Math.sin(car.heading), fz = -Math.cos(car.heading), out = [];
  for (const more of [0, .8, 2, 4, 7, 11, 16, 22]) {
    const w = half.hw + room + more, l = half.hl + room + more;
    for (const [a, c] of [[.3, -w], [.3, w], [-1.6, -w], [-1.6, w], [2.2, -w], [2.2, w], [-l, 0], [l, 0], [-l, -w], [-l, w], [l, -w], [l, w]]) out.push({ x: car.x + fx * a - fz * c, z: car.z + fz * a + fx * c, heading: car.heading });
  }
  return out;
}
