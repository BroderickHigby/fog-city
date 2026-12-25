// How many cars stand at the curb, and which ones stand beside each other. Pure: no three.js, no DOM.
// Owner, 2026-12-24: "I think there are too many cars in Marina Boulevard ... there's too many cars in general." The rows
// were nearly closed, and often two of the same car in a row. Both sources of curb cars read this file: the cars the
// player can shove from the start (parked.mjs) and the rest of the city's rows (street-life/plan.mjs). A place is empty
// or taken when the row is planned, so no car comes or goes in view.

/** The streets of the main drive, Ferry Building to Fort Point, and those beside it (the spec holds the list to the route). */
export const OPEN_STREETS = new Set(['The Embarcadero', 'Beach St', 'Mason St', 'Bay St', 'Laguna St', 'Marina Blvd', 'Marina Green Dr', 'Old Mason St', 'Crissy Field Ave', 'Long Ave', 'Marine Dr']);
/** The share of the earlier rows that is left away from the main drive (and of the few mapped cars everywhere). */
export const CURB_SHARE = 0.5;
/**
 * On the main drive cars stand alone, and then the curb is free for OPEN_GAP_M to OPEN_GAP_M + OPEN_GAP_MORE_M: a car
 * that slid off gets back on the road (owner, the same day: "there being so many cars, it's hard to get back on track",
 * "I'm basically either hitting a car or a person"). OPEN_SHARE: the chance that a place after the gap is taken.
 */
export const OPEN_GAP_M = 20, OPEN_GAP_MORE_M = 26, OPEN_SHARE = 0.5;

const LOOKS = {
  'utility-suv': 'suv', 'surf-wagon': 'suv', 'bay-crossover': 'suv', suv: 'suv', wagon: 'suv', // (one body: the wagon adds boards)
  sedan: 'sedan', 'bay-fastback': 'sedan', 'compact-hatch': 'hatch', hatch: 'hatch', 'short-pickup': 'pickup', pickup: 'pickup',
  'cargo-van': 'van', 'cargo-van-rack': 'van', 'service-van': 'van', van: 'van',
};
/** What a fleet model or a curb car type looks like in passing: two with one look never stand side by side. */
export const carLook = (id) => LOOKS[id] ?? id;
