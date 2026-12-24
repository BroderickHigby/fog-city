// The streets of Golden Gate Park that are closed to cars (owner, 2026-12-24: "there usually aren't cars on this part of
// JFK Boulevard"): no traffic drives there and no car is parked there. The player may. Cars still cross at the open streets.
// Source: San Francisco ordinance 74-22, https://sfbos.org/sites/default/files/o0074-22.pdf
/** Ids of street edges (public/tiles/sf/roads.json). */
export const CAR_FREE_EDGES = Object.freeze([
  // John F Kennedy Dr, Kezar Dr to Transverse Dr
  'c7531000', 'c7532000', 'c7533000', 'c7534000', 'c7535000', 'c7536000', 'c7537000', 'c7538000', 'c7539000', 'c7540000',
  'c4356000', // Conservatory Dr East
  'c394000', // 8th Ave
  'c4324003', // Music Concourse Dr
  'c12011000', // Hagiwara Tea Garden Dr
  'c12238000', // Stow Lake Dr
  'c8933000', // Bernice Rodgers Way
  'c11996000', 'c11997000', 'c11998000', 'c11999000', // Martin Luther King Jr Dr
]);
const closed = new Set(CAR_FREE_EDGES);
/** Is this street (an edge or its id) closed to cars? */
export const carFree = (edge) => closed.has(edge?.id ?? edge);
