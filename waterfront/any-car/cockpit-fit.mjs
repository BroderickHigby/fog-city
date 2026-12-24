// Where the driver sits in each street family's near model, and the opening the driver looks
// through. Metres in the model's frame (+x right, +y up, -z ahead, the ground at y = 0), read from
// the glass of public/models/waterfront-fleet/. Pure numbers: cockpit.js builds the inside from
// them, and occupants/ seats the driver's body.

/**
 * seat: the shift [y, z] of the driver, the steering wheel and the dials from their places in the
 *   player's own car (occupants/seat-pose.mjs).
 * glass: the windshield's lower and upper edge, each [z, y] on the car's middle line.
 * belt: the height of the side windows' lower edge. roof: the lining's height.
 * eye: how far [up, ahead] of the driver's eyes the camera stands, for a clear view of the road.
 * half: half the inside width [at the belt, at the roof]. rear: z of the wall behind the seats.
 */
const LOW = { seat: [-.03, .2], glass: [[-.98, .985], [-.07, 1.4]], belt: .985, roof: 1.425, half: [.76, .58], rear: 1.25, eye: [0, .16] };
const TALL = { seat: [.2, .1], glass: [[-1, 1.2], [-.33, 1.64]], belt: 1.16, roof: 1.685, half: [.83, .65], rear: 1.75, eye: [0, .16] };
const VAN = { seat: [.34, -.36], glass: [[-1.42, 1.24], [-.68, 1.93]], belt: 1.235, roof: 2.01, half: [.87, .77], rear: .42, eye: [0, .16] };
export const COCKPITS = Object.freeze({
  'compact-hatch': { ...LOW, half: [.73, .58] },
  sedan: LOW,
  'bay-fastback': { ...LOW, seat: [-.04, .26], glass: [[-.95, .955], [.05, 1.39]], belt: .96, roof: 1.415, eye: [0, .08] },
  'utility-suv': TALL,
  'surf-wagon': { ...TALL, glass: [[-1, 1.2], [-.24, 1.66]] },
  'bay-crossover': { ...TALL, seat: [.14, .1], glass: [[-1.02, 1.12], [-.24, 1.665]], belt: 1.08, roof: 1.68, half: [.83, .66], rear: 1.2 },
  'short-pickup': { ...TALL, half: [.79, .64], rear: .74 },
  'cargo-van': VAN,
  'service-van': VAN,
  'cargo-van-rack': { ...VAN, seat: [.29, -.36], glass: [[-1.42, 1.23], [-.76, 1.77]], roof: 1.84, half: [.87, .79] },
});
export const cockpitFit = (family) => COCKPITS[family] ?? LOW;
