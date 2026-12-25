// The streets of Golden Gate Park that are closed to cars: JFK Promenade and the short roads joined to it. Pure data.
// Owner, 2026-12-24: "there usually aren't cars on this part of JFK". Source: San Francisco ordinance 74-22 (Park Code
// 6.12), https://sfbos.org/sites/default/files/o0074-22.pdf: JFK Drive from Kezar Drive to Transverse Drive, and the
// roads named below. Left out, because only a part of the street edge is closed: Conservatory Drive West (its first
// 500 feet) and Middle Drive West (two gated pieces). Ids: public/tiles/sf/roads.json.
export const CAR_FREE_EDGES = new Set([
  'c7531000', 'c7532000', 'c7533000', 'c7534000', 'c7535000', 'c7536000', 'c7537000', 'c7538000', 'c7539000', 'c7540000', // John F Kennedy Dr
  'c4356000', // Conservatory Dr East, Arguello Blvd to JFK Drive
  'c394000', // 8th Ave, Fulton St to JFK Drive
  'c4324003', // Music Concourse Dr, JFK Drive to Bowl Drive
  'c12011000', // Hagiwara Tea Garden Dr, JFK Drive to Bowl Drive
  'c12238000', // Stow Lake Dr, JFK Drive to Stow Lake Drive East
  'c8933000', // Bernice Rodgers Way
  'c11996000', 'c11997000', 'c11998000', 'c11999000', // Martin Luther King Jr Dr, Chain of Lakes Drive to Lincoln Way
]);
/** True for a street edge (or its id) that no car may stand or drive on. */
export const carFree = (edge) => CAR_FREE_EDGES.has(typeof edge === 'string' ? edge : edge?.id);
