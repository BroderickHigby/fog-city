// Bent metal on the player's car: where a crash hit, the body goes in and folds. In a roll each corner that meets the road
// bends its own place. Render only: nothing here feeds the sim, and damage never changes how the car drives (owner,
// 2026-12-24). Pure: no three.js. bend.js moves the metal, dent-shader.js breaks the light on the folds.
export const DENT = Object.freeze({
  from: 11, full: 27, least: .05, most: .34, worst: .42, // m/s; m: a 60 mph wall pushes the metal in by a foot
  road: Object.freeze({ from: 2.2, full: 6.5, least: .05, most: .2 }), // a corner of a rolling car on the road
  // The whole nose or tail of a hard crash caves in and buckles up: m more at `full`, and how far round the mark it goes.
  cave: Object.freeze({ from: 18, full: 32, more: .3, reach: Object.freeze([1.3, 1, 1.45]) }),
  marks: 6, reach: Object.freeze([.95, .65, .9]), near: .8,
});

export const createDents = () => ({ list: [] });

/**
 * Mark a crash: hit { x, y, z } on the body (car frame: x right, y up, z back), speed m/s, `road`: a rolling car's corner
 * on the road. The same place gets worse. Returns { ...mark, more } (`more`: m deeper than before), or null.
 */
export function addDent(dents, hit) {
  const of = hit?.road ? DENT.road : DENT;
  if (!hit || hit.x === undefined || !(hit.speed >= of.from)) return null;
  const end = Math.abs(hit.z) / 2.25, side = Math.abs(hit.x) / .96, cave = !hit.road && end > side ? Math.max(0, Math.min(1, (hit.speed - DENT.cave.from) / (DENT.cave.full - DENT.cave.from))) : 0;
  const depth = cave * DENT.cave.more + of.least + (of.most - of.least) * Math.min(1, (hit.speed - of.from) / (of.full - of.from)), y = hit.y ?? .62;
  const old = dents.list.find((d) => Math.hypot(d.x - hit.x, d.y - y, d.z - hit.z) < DENT.near);
  if (old) {
    const was = old.depth;
    old.depth = Math.min(Math.max(was, DENT.worst + cave * DENT.cave.more), Math.max(was, depth) + .02);
    if (cave > 0) old.reach = DENT.cave.reach;
    return { ...old, more: old.depth - was };
  }
  // (in and a little up at an end, in at a side, down on the roof)
  const way = y > .95 ? [-.3 * Math.sign(hit.x), -1, 0] : end > side ? [0, .25 + .2 * cave, -Math.sign(hit.z)] : [-Math.sign(hit.x), .1, 0];
  const mark = { x: hit.x, y, z: hit.z, depth, way, reach: cave > 0 ? DENT.cave.reach : DENT.reach };
  dents.list.push(mark);
  if (dents.list.length > DENT.marks) dents.list.shift();
  return { ...mark, more: depth };
}

/** The folds, -1 to 1, with sharp ridges as in torn sheet metal (the shader's own sum). */
export const foldAt = (x, y, z) => .55 * (1 - 2 * Math.abs(Math.sin(x * 7.5 + y * 5.5 + Math.sin(z * 7)))) + .45 * (1 - 2 * Math.abs(Math.sin(z * 8.5 - y * 9.5 + x * 3)));

/** The share of a mark's depth that a place on the body goes in, 0 to 1. */
export function shareAt(d, x, y, z) {
  const a = (x - d.x) / d.reach[0], b = (y - d.y) / d.reach[1], c = (z - d.z) / d.reach[2], k = 1 - a * a - b * b - c * c;
  return k > 0 ? k * k : 0;
}

/** How far in the metal is at a place on the body, m, before the folds. */
export const dentAt = (dents, x, y, z) => dents.list.reduce((most, d) => Math.max(most, d.depth * shareAt(d, x, y, z)), 0);
