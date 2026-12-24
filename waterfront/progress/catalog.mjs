// Progress S5: the catalogue (data only). Paints, horns and taxi upgrades the player buys with the
// game's own fare and race money (waterfront/taximeter.mjs), and the seven rival cars, won in a
// rematch (rivals-story.mjs), never sold. Prices are integer cents. Nothing here names a place:
// the city is open from the start (the owner's ruling, 2026-11-29), and no item locks or unlocks
// a district, a street, a course or a sight (open-city.spec-node.mjs).
//
// Money in the game (the "shifts to buy" table is in the build's CHANGE.md): a shift of fares is
// about $400; the race purse is $500, $250, $100, $50 for 1st to 4th; the stake against Dax is
// $1,000 either way.

import { RIVAL_COLORS } from '../fleet-colors.mjs';

/** The kinds the store keeps. A kind for a place does not exist, on purpose. */
export const KINDS = Object.freeze(['paint', 'horn', 'upgrade', 'car']);

const paint = (id, name, about, price, colour, extra = {}) => Object.freeze({ kind: 'paint', id, name, about, price, colour, finish: 'solid', ...extra });
/**
 * Paints, cheapest first. `colour` is the body colour; a two-tone paint has `top` (the roof and the
 * pillars above the belt line); a pearl paint shimmers (`finish: 'pearl'`).
 */
export const PAINTS = Object.freeze([
  paint('taxi-yellow', 'Taxi yellow', 'The colour the city hails. Yours from day one.', 0, '#f2b51d', { stock: true }),
  paint('harbor-blue', 'Harbor blue', 'A calm, deep blue for long nights on the Embarcadero.', 15000, '#1f5f9e'),
  paint('cable-car-red', 'Cable car red', 'A deep red that says the fare is going uphill.', 18000, '#a3161d'),
  paint('fog-grey', 'Fog grey', 'You and Karl the Fog, finally matching.', 20000, '#8d969c'),
  paint('presidio-green', 'Presidio green', 'The green of cypress trees in the rain.', 25000, '#27513a'),
  paint('sunset-orange', 'Sunset orange', 'Ocean Beach at six in the evening, on wheels.', 28000, '#e8692a'),
  paint('midnight-black', 'Midnight black', 'Quiet, glossy, and a little bit dramatic.', 32000, '#16181d'),
  paint('international-orange', 'International orange', 'The bridge colour. Tourists will photograph you.', 36000, '#c0362c'),
  paint('sourdough-cream', 'Sourdough cream', 'Warm and soft, like a fresh loaf at the wharf.', 40000, '#e9dcc0'),
  paint('pearl-white', 'Pearl white', 'A white that shifts to pink and blue in the light.', 48000, '#eeeae4', { finish: 'pearl' }),
  paint('muni-two-tone', 'Streetcar two-tone', 'Cream on top, green below, like a heritage streetcar.', 54000, '#2f6b4a', { finish: 'two-tone', top: '#efe4c8' }),
  paint('painted-lady', 'Painted lady', 'Lavender body, cream roof. Very Alamo Square.', 60000, '#8b77b8', { finish: 'two-tone', top: '#f3ead8' }),
]);

const horn = (id, name, about, price, extra = {}) => Object.freeze({ kind: 'horn', id, name, about, price, ...extra });
/** Horns. The stock horn is the game's own sample; the rest are drawn by horns.mjs (synthesis, no file). */
export const HORNS = Object.freeze([
  horn('stock', 'Stock horn', 'The honest beep that came with the taxi.', 0, { stock: true }),
  horn('foghorn', 'Foghorn', 'A low, two-note groan from the bay.', 10000),
  horn('cable-bell', 'Cable car bell', 'Ding ding. Everyone moves out of the way.', 15000),
  horn('tugboat', 'Tugboat', 'One deep toot with a lot of confidence.', 20000),
  horn('chime', 'Doorbell chime', 'A polite three-note chime. Very sorry to bother you.', 25000),
  horn('sea-lion', 'Sea lion', 'Three short barks, straight from Pier 39.', 30000),
  horn('fanfare', 'Fanfare', 'Four rising notes for every green light.', 40000),
]);

const upgrade = (id, name, about, price, extra = {}) => Object.freeze({ kind: 'upgrade', id, name, about, price, ...extra });
/**
 * Taxi upgrades (race only; a board run races the stock car). Each keeps the people caps of
 * src/sim/race-driving.ts (side acceleration 22 m/s^2, path turn 1.2 rad/s): upgrades.mjs.
 */
export const UPGRADES = Object.freeze([
  upgrade('drift-refill', 'Drift refill', 'A drift fills the nitro a quarter faster.', 80000),
  upgrade('brakes', 'Better brakes', 'Stops from 100 km/h about 5 percent shorter.', 150000),
  upgrade('nitro-tank', 'Larger nitro tank', 'One more nitro bottle: five in place of four.', 250000),
]);

/**
 * The seven rival cars (waterfront/race/field.mjs): each in its rival's paint, won in the rematch.
 * Not for sale (`price: null`). `model` is the game's car model id, `rival` the rival's id.
 */
export const CARS = Object.freeze([
  Object.freeze({ kind: 'car', id: 'dax-spider', rival: 'dax', name: 'Dax\'s Riptide Spider', about: 'Pink, loud and very fast. Exactly like Dax.', model: 'riptide-spider', paint: RIVAL_COLORS.dax, price: null }),
  Object.freeze({ kind: 'car', id: 'priya-roadster', rival: 'priya', name: 'Priya\'s Longshore GT', about: 'A clean teal roadster with a perfect racing line.', model: 'longshore-roadster', paint: RIVAL_COLORS.priya, price: null }),
  Object.freeze({ kind: 'car', id: 'moss-sedan', rival: 'moss', name: 'Moss\'s black sedan', about: 'A black cab that has never braked early.', model: 'taxi-sedan', paint: RIVAL_COLORS.moss, price: null }),
  Object.freeze({ kind: 'car', id: 'juno-hatch', rival: 'juno', name: 'Juno\'s lime hatch', about: 'A small lime hatch that drives mostly sideways.', model: 'compact-hatch', paint: RIVAL_COLORS.juno, price: null }),
  Object.freeze({ kind: 'car', id: 'tobias-suv', rival: 'tobias', name: 'Tobias\'s slate SUV', about: 'Wide, heavy and always in your way.', model: 'utility-suv', paint: RIVAL_COLORS.tobias, price: null }),
  Object.freeze({ kind: 'car', id: 'lark-sedan', rival: 'lark', name: 'Lark\'s orange sedan', about: 'Saves its nitro for the very last straight.', model: 'sedan', paint: RIVAL_COLORS.lark, price: null }),
  Object.freeze({ kind: 'car', id: 'wes-pickup', rival: 'wes', name: 'Wes\'s red pickup', about: 'A little dented. Wes says it came like that.', model: 'short-pickup', paint: RIVAL_COLORS.wes, price: null }),
]);
/** The car the player starts with: the taxi (owned, not a rival's). */
export const TAXI = Object.freeze({ kind: 'car', id: 'taxi', name: 'Your taxi', about: 'The cab. Yellow unless you say so.', model: 'taxi', price: null, stock: true });

/** The player's other car: chosen in the garage in place of the taxi (../player-car.mjs), for fares and races alike. */
export const FOSCHIA = Object.freeze({ kind: 'car', id: 'foschia-spider', name: 'Foschia Spider', about: 'Two seats, no roof. Italian for fog.', model: 'foschia-spider', price: null, stock: true });

/** Every item by kind. */
export const CATALOG = Object.freeze({ paint: PAINTS, horn: HORNS, upgrade: UPGRADES, car: Object.freeze([TAXI, FOSCHIA, ...CARS]) });
/** The item of `kind` with `id`, or null. */
export const itemOf = (kind, id) => CATALOG[kind]?.find((it) => it.id === id) ?? null;
/** The items owned from the start of every kind. */
export const STOCK = Object.freeze(Object.fromEntries(KINDS.map((k) => [k, Object.freeze(CATALOG[k].filter((it) => it.stock).map((it) => it.id))])));
/** Items with a price (the shop). */
export const forSale = () => [...PAINTS, ...HORNS, ...UPGRADES].filter((it) => it.price > 0);
/** "$1,500" for a price in cents (whole dollars). */
export const priceText = (cents) => '$' + String(Math.round(cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
