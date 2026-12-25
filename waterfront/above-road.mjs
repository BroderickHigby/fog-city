// The last word on where a car is drawn: never deeper in the road than a tire gives. The springs, the body's own
// lag and a landing on a bent street each put it a little low, and together they drew it up to a foot under the asphalt.
import { FLOOR } from './kerb-physics.mjs';
import { wheelTravel } from './driving-pose.mjs';
import { wheelOffsets } from './suspension.mjs';

export const ABOVE_ROAD = Object.freeze({
  give: .035, // m: a loaded tire's own squash, drawn as sinking
  most: 1, // m: a road farther over the car than this is another road (an underpass)
});

// The outer edge of a tire: out from its middle, and points up its side and round it, m.
const HUB = .34;
const EDGE = Object.freeze({ out: .11, up: [0, .34, .68], round: [-.2, .2] });

/** How far to raise a placed car (chassis and body matrices up to date), m. `lift`: the drawn road over `ground`. */
export function sunkIn(chassis, body, springs, ground, lift = 0) {
  const a = chassis.matrix.elements, b = body.matrix.elements;
  let deep = 0;
  const at = (x, y, z) => {
    const bx = b[0] * x + b[4] * y + b[8] * z + b[12], by = b[1] * x + b[5] * y + b[9] * z + b[13], bz = b[2] * x + b[6] * y + b[10] * z + b[14];
    const road = ground(a[0] * bx + a[4] * by + a[8] * bz + a[12], a[2] * bx + a[6] * by + a[10] * bz + a[14]);
    const under = road + lift - (a[1] * bx + a[5] * by + a[9] * bz + a[13]);
    if (under > deep) deep = under;
  };
  for (let i = 0; i < 4; i++) {
    const [x, z] = wheelOffsets[i];
    at(x, wheelTravel(springs.wheels?.[i] ?? 0, b[1] * x + b[9] * z + b[13], b[5]), z);
  }
  for (const [x, z, y] of FLOOR) at(x, y, z);
  // (a car going over leans on the outer edge of its tires: rollover.mjs only knows the body's own box)
  if (springs.turn) wheelOffsets.forEach(([x, z], i) => {
    const hung = wheelTravel(HUB + (springs.wheels?.[i] ?? 0), b[1] * x + b[5] * HUB + b[9] * z + b[13], b[5]); // (as vehicle.js hangs it)
    for (const y of EDGE.up) for (const r of EDGE.round) at(x + Math.sign(x) * EDGE.out, y + hung, z + r);
  });
  return deep > ABOVE_ROAD.most ? 0 : Math.max(0, deep - ABOVE_ROAD.give);
}
