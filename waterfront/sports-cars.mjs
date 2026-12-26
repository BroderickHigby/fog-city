// Parked sports cars the player can take: which parking slots get one, the show cars at the
// two waterfront starts, their bold paint, and which one a walker stands next to.
// Pure helpers over createParked's records ({ id, model, state, seed, ... }); no three.js.

const isVan = (model) => /^(cargo|service)-van/.test(model.id);
/**
 * The model at place `at` of the street list, but three vans in four become another car: two of the list's seven are
 * vans, and a long van stood beside every second stretch of the race line. (h: other bits of the slot's seed)
 */
export function parkedPick(specs, at, h) {
  const model = specs[at % specs.length];
  if (!isVan(model) || h % 4 === 0) return model;
  const others = specs.filter((spec) => !isVan(spec));
  return others.length ? others[(h >>> 2) % others.length] : model;
}

/** About one parked car in 25 is a sports car (bits independent of the slot skip and model pick). */
export function parkedModel(h, specs, sports) {
  return (h >>> 16) % 25 === 0 ? sports[(h >>> 9) % sports.length] : parkedPick(specs, h >>> 5, h >>> 13);
}

/** Keep a car's assigned paint. Otherwise draw from its sports tints or the street palette. */
export function parkedTint(v, colors) {
  if (v.paint != null) return v.paint;
  const palette = v.model.tints ?? colors;
  return palette[(v.tint ?? (v.seed >>> 12)) % palette.length];
}

/**
 * Near each anchor (a start pose { x, z, heading, reach? = 160 m }) turn the nearest legal parked
 * cars into one of each sports family, preferring slots ahead of the start. Anchor i paints them
 * with tint i. The second car of each pair is `occupied`: a driver sits in it.
 */
export function placeShowCars(cars, anchors, sports) {
  const placed = [];
  anchors.forEach((anchor, a) => {
    const reach = anchor.reach ?? 160;
    const fx = Math.sin(anchor.heading), fz = -Math.cos(anchor.heading);
    const free = [];
    for (const v of cars) {
      if (v.taken || v.model.sports || placed.includes(v)) continue;
      const dx = v.state.x - anchor.x, dz = v.state.z - anchor.z, d = Math.hypot(dx, dz);
      if (d > 7 && d < reach) free.push({ v, score: d - (dx * fx + dz * fz > 0 ? 25 : 0) });
    }
    free.sort((p, q) => p.score - q.score);
    sports.forEach((model, i) => {
      const v = free[i]?.v;
      if (!v) return;
      // The nearer show car is empty; the next one has its driver in it (waterfront/driver-takeover).
      Object.assign(v, { model, mass: model.mass, tint: a, show: true, occupied: i % 2 === 1 });
      placed.push(v);
    });
  });
  return placed;
}

/** Distance from (x, z) to a parked car's body rectangle, metres (0 inside it). */
export function bodyDistance(v, x, z) {
  const { x: cx, z: cz, heading } = v.state, s = Math.sin(heading), c = Math.cos(heading);
  const dx = x - cx, dz = z - cz;
  const along = dx * s - dz * c, across = dx * c + dz * s;
  const { halfLength, halfWidth } = v.model.dimensions;
  return Math.hypot(Math.max(0, Math.abs(along) - halfLength), Math.max(0, Math.abs(across) - halfWidth));
}

/** The free parked sports car nearest a walker within `reach` metres of its body, or null. */
export function sportsNear(cars, at, reach = 2.5, usable = () => true) {
  let best = null, nearest = reach;
  for (const v of cars) {
    if (!v.model.sports || v.taken) continue;
    if (Math.abs(v.state.x - at.x) > reach + 3 || Math.abs(v.state.z - at.z) > reach + 3) continue;
    const d = bodyDistance(v, at.x, at.z);
    if (d <= nearest && usable(v)) { best = v; nearest = d; }
  }
  return best;
}

/** A parked record for a car that starts with the player in it (?cab=<id>). */
export function rideRecord(model, state) {
  return { id: 'parked:ride:' + model.id, model, mass: model.mass, home: state, state, seed: 0, tint: 0, awake: false, taken: true, occupied: false };
}
