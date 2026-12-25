// What sets one street car apart from the next of its model, from its id alone: its license plate, and for a surf wagon
// the boards on its roof. Pure: no three.js, no DOM (drawn by plates.js).
export const PLATES = 32;

/** A steady whole number for a car's id. */
export function carNumber(id) {
  let h = 2166136261;
  for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return (h ^ (h >>> 13)) >>> 0;
}
/** The plate (0 to 31) of a car. */
export const plateOf = (id) => carNumber(id) % PLATES;
/** The invented registrations: digit, two letters, three digits. No I, O or Q, and no pair that spells a word. */
export const REGISTRATIONS = Object.freeze(Array.from({ length: PLATES }, (_, i) => {
  const first = 'BCDFGHJKLMNPRSTVWXYZ', second = 'KXRZTVLWNPJ', h = carNumber('plate' + i);
  return `${1 + ((h >>> 3) % 9)}${first[(i * 7) % first.length]}${second[(i * 3) % second.length]} ${100 + ((h >>> 9) % 900)}`;
}));

/** One surf wagon in ten has a rack with two boards on the roof. */
export const hasBoards = (id) => (carNumber(id) >>> 5) % 10 === 0;
/** The colored board of such a wagon, linear RGB (the other one is sand). */
export const BOARD_COLORS = Object.freeze([[.15, .65, .62], [.86, .2, .13], [.9, .62, .08], [.86, .86, .82], [.08, .2, .5], [.3, .52, .2]]);
export const boardColor = (id) => BOARD_COLORS[(carNumber(id) >>> 12) % BOARD_COLORS.length];
/** How far a wagon's boards stand over its roof (m). */
export const BOARDS_M = .263;
/** The height of a car a walker can stand on: the model's roof, or the top of its boards. */
export const topOf = (model, id) => model.dimensions.bodyHeight + (model.id === 'surf-wagon' && hasBoards(id) ? BOARDS_M : 0);
/** The id a car had on the street: a car taken from the curb or from traffic keeps its plate and its boards. */
export const streetId = (record) => record.fromKerb ?? record.fromTraffic ?? record.id;
