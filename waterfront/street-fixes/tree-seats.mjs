// Street trees that are planted far ahead of the cab: the sidewalk under them is not made yet, so they stand on the
// ground, 0.38 m too deep. Their real height is worked out here before the cab reaches them, a few per frame (a
// sidewalk that is not there yet costs half a millisecond), and the next planting uses it.

/** Trees this near get their height; a changed tree nearer than `soon` is planted again at once, others wait for the next planting. */
export const SEAT_REACH_M = 320, SEAT_SOON_M = 170;
const PER_FRAME = 2, MOVED_M = 0.04;

/** `standing(x, z)`: what a thing stands on there, drawn yet or not. `quick(x, z)`: the same from what is drawn now. */
export function createTreeSeats(standing, quick) {
  // (stood: what a tree was planted on. Its sidewalk may be drawn before its turn comes, so `quick` then no longer tells.)
  const tops = new Map(), key = (x, z) => x + ',' + z;
  let queue = [], soon = false, stood = new Map();
  return {
    height(x, z) {
      const k = key(x, z), y = tops.get(k) ?? quick(x, z);
      stood.set(k, y);
      return y;
    },
    /** After a planting around (cx, cz). `trees`: rows [id, x, z, …]. */
    planted(trees, cx, cz) {
      const block = (v) => Math.floor(v / 64);
      queue = trees.filter((t) => Math.hypot(t[1] - cx, t[2] - cz) < SEAT_REACH_M && !tops.has(key(t[1], t[2])))
        // Neighbors one after the other: they share the sidewalk. The queue is read from its end, nearest block last.
        .sort((a, b) => Math.hypot(block(b[1]) * 64 - cx, block(b[2]) * 64 - cz) - Math.hypot(block(a[1]) * 64 - cx, block(a[2]) * 64 - cz) || a[1] - b[1]);
      soon = false;
      stood = new Map(queue.map((t) => [key(t[1], t[2]), stood.get(key(t[1], t[2]))]));
    },
    /** Once per frame with the camera's place: true when trees close by must be planted again. */
    step(x, z) {
      if (!queue.length) return false;
      for (let n = 0; n < PER_FRAME && queue.length; n++) {
        const t = queue.pop(), before = stood.get(key(t[1], t[2])) ?? quick(t[1], t[2]), top = standing(t[1], t[2]);
        tops.set(key(t[1], t[2]), top);
        if (Math.abs(top - before) > MOVED_M && Math.hypot(t[1] - x, t[2] - z) < SEAT_SOON_M) soon = true;
      }
      return !queue.length && soon;
    },
  };
}
