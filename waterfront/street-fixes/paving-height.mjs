// Where a street tree, a sign, a signal or a hydrant stands: on the raised sidewalk when there is one, else on the
// ground. The survey gives a place and no height, and the sidewalk's top is 0.38 m above the terrain, so an object
// put on the terrain stood 0.38 m deep in the concrete (a hydrant was half gone).
//
// The sidewalks of the guided route are all known at the start; those of the side streets are made in chunks near
// the cab, so an object farther off asks for the planned chunk (neighborhood-curbs.mjs plannedStoneTop).
// Pure data (no three.js).

/** Places kept: a palm asks for its height again each time its distance tier changes. */
const KEPT = 20000;

/**
 * `ground(x, z)`: the terrain; `tops`: functions (x, z) => a paved surface's height or null, the first answer stands.
 * Returns (x, z) => the height an object stands on.
 */
export function createPavingHeight(ground, tops) {
  const kept = new Map();
  return (x, z) => {
    const key = x + ',' + z;
    let top = kept.get(key);
    if (top === undefined) {
      top = null;
      for (const read of tops) if ((top = read(x, z) ?? null) !== null) break;
      if (kept.size >= KEPT) kept.clear();
      kept.set(key, top);
    }
    return top ?? ground(x, z);
  };
}
