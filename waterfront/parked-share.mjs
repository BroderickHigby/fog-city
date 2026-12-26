// How many cars stand at the curb, and which ones stand beside each other. Pure: no three.js, no DOM.
// Owner, 2026-12-24: "I think there are too many cars in Marina Boulevard ... there's too many cars in general." The rows
// were nearly closed, and often two of the same car in a row. Both sources of curb cars read this file: the cars the
// player can shove from the start (parked.mjs) and the rest of the city's rows (street-life/plan.mjs). A place is empty
// or taken when the row is planned, so no car comes or goes in view.

/**
 * How many parked cars the city has, for every source of them: 0 none, 1 the thinned rows and lots described below.
 * Owner, 2026-12-25: "And getting rid of all the cars that are parked." To bring some back, raise this one number;
 * ?parked=1 (or .5) does the same for one page. The player's own cars, and one the player took and left, are not counted here.
 */
export const PARKED_LEVEL = 0;
export function parkedLevel(search = globalThis.location?.search ?? '') {
  const asked = new URLSearchParams(search).get('parked');
  return asked === null || asked === '' || !Number.isFinite(Number(asked)) ? PARKED_LEVEL : Math.min(1, Math.max(0, Number(asked)));
}
/** Does the car with this id (any stable text) stand at that level? The same cars each time, and a higher level only adds cars. */
export function keepsParked(id, level = parkedLevel()) {
  let h = 2166136261;
  for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 0x5bd1e995);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296 < level;
}
/** The cars of a list of records ({ id }) that stand at the level. */
export const thinParked = (cars, level = parkedLevel()) => cars.filter((v) => keepsParked(v.id, level));

/** The streets of the main drive, Ferry Building to Fort Point, those beside it (the spec holds the list to the route), and the park's roads. */
export const OPEN_STREETS = new Set(['The Embarcadero', 'Beach St', 'Mason St', 'Bay St', 'Laguna St', 'Marina Blvd', 'Marina Green Dr', 'Old Mason St', 'Crissy Field Ave', 'Long Ave', 'Marine Dr',
  // the roads of Golden Gate Park that stay open to cars (the closed ones: car-free.mjs)
  'John F Kennedy Dr', 'Martin Luther King Jr Dr', 'Conservatory Dr West', 'Nancy Pelosi Dr', 'Music Concourse Dr', 'Hagiwara Tea Garden Dr', 'Stow Lake Dr',
  'Transverse Dr', 'Middle West Dr', 'Bowling Green Dr', 'Chain of Lakes Dr', 'Metson Rd', 'Overlook Dr', 'Kezar Dr']);
/** The share of the earlier rows that is left away from the main drive (and of the few mapped cars everywhere). */
export const CURB_SHARE = 0.5;
/**
 * On the main drive cars stand alone, with at least OPEN_GAP_M (over 65 feet) of free curb between them: a car
 * that slid off gets back on the road (owner, the same day: "there being so many cars, it's hard to get back on track",
 * "I'm basically either hitting a car or a person"). There is one place in
 * each OPEN_STEP_M, moved up to OPEN_SHIFT_M along, and OPEN_SHARE of them are taken. A place does not depend on the
 * places before it, so two tiles planned apart agree at their border.
 */
export const OPEN_GAP_M = 20.5, OPEN_STEP_M = 34, OPEN_SHIFT_M = 8, OPEN_SHARE = 0.77;
/** The same free curb between the middles of two cars, and the part of it that stays free at each end of a street. */
export const OPEN_APART_M = OPEN_GAP_M + 5.4, OPEN_END_M = OPEN_GAP_M / 2;

const LOOKS = {
  'utility-suv': 'suv', 'surf-wagon': 'suv', 'bay-crossover': 'suv', suv: 'suv', wagon: 'suv', // (one body: the wagon adds boards)
  sedan: 'sedan', 'bay-fastback': 'sedan', 'compact-hatch': 'hatch', hatch: 'hatch', 'short-pickup': 'pickup', pickup: 'pickup',
  'cargo-van': 'van', 'cargo-van-rack': 'van', 'service-van': 'van', van: 'van',
};
/** What a fleet model or a curb car type looks like in passing: two with one look never stand side by side. */
export const carLook = (id) => LOOKS[id] ?? id;
