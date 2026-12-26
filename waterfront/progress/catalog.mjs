// Progress S5: the catalogue (data only). Paints, horns and taxi upgrades the player buys with the
// game's own fare and race money (waterfront/taximeter.mjs), and the seven rival cars, won in a
// rematch (rivals-story.mjs), never sold. Prices are integer cents. Nothing here names a place:
// the city is open from the start (the owner's ruling, 2026-11-29), and no item locks or unlocks
// a district, a street, a course or a sight (open-city.spec-node.mjs).
// The earned paints and horns (below the shop's own in each list) are never sold either: `price: null`
// and an `earn` rule, granted by waterfront/career/rewards.mjs through fogCityProgress.grant().
//
// Money in the game (the "shifts to buy" table is in the build's CHANGE.md): a shift of fares is
// about $400; the race purse is $500, $250, $100, $50 for 1st to 4th; the stake against Dax is
// $1,000 either way.

import { RIVAL_COLORS } from '../fleet-colors.mjs';

/** The kinds the store keeps. A kind for a place does not exist, on purpose. */
export const KINDS = Object.freeze(['paint', 'horn', 'upgrade', 'car']);

/**
 * What earns an item that is never sold (career/rewards.mjs grants it):
 *   { by: 'rank', rank }           reaching a career rank (career/ranks.mjs)
 *   { by: 'relic-set', set, name } every relic of one set (relics/relics.mjs SETS: its id and name)
 *   { by: 'relic-all', count }     all the relics (relics/relics.mjs RELICS: count of them)
 *   { by: 'city', percent }        that share of the city's streets driven (a streets-driven city milestone)
 * None names a place, and none locks one: each rewards driving, it opens nothing (open-city.spec-node.mjs).
 */
const byRank = (rank) => Object.freeze({ by: 'rank', rank });
const bySet = (set, name) => Object.freeze({ by: 'relic-set', set, name });
const byAll = (count) => Object.freeze({ by: 'relic-all', count });
const byCity = (percent) => Object.freeze({ by: 'city', percent });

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
  // (earned, never sold: a career rank, a relic set, all the relics, a share of the city driven)
  paint('curb-scrape-silver', 'Curb-scrape silver', 'A silver that hides the scrapes from every curb you hug.', null, '#b9c0c6', { earn: byRank(3) }),
  paint('marine-layer-pearl', 'Marine layer pearl', 'A soft gray pearl that rolls in like the fog at four o\'clock.', null, '#a3aeb7', { finish: 'pearl', earn: byRank(6) }),
  paint('graveyard-navy', 'Graveyard shift navy', 'A blue so dark it is nearly 3 a.m.', null, '#16213f', { earn: byRank(9) }),
  paint('presto-plum', 'Hey presto plum', 'Now you see the traffic jam. Now you do not.', null, '#5b2552', { earn: byRank(18) }),
  paint('motorcade-black', 'Motorcade black', 'Black below, silver on top. The motorcade is just you.', null, '#121418', { finish: 'two-tone', top: '#c3c9cf', earn: byRank(24) }),
  paint('medallion-gold', 'Medallion gold', 'The gold of the medallion on the mirror, polished at every red light.', null, '#c8962a', { finish: 'pearl', earn: byRank(30) }),
  paint('street-sign-green', 'Street sign green', 'The green of the sign on every corner you have now turned.', null, '#1e6f47', { earn: byCity(10) }),
  paint('beta-lime', 'Beta badge lime', 'Lime green with a glossy white roof. Still in beta.', null, '#86c23a', { finish: 'two-tone', top: '#f3f5ee', earn: bySet('web2', 'Web 2.0') }),
  paint('cold-storage-pearl', 'Cold storage pearl', 'An icy blue that was worth a fortune for one week in 2021.', null, '#b3dcef', { finish: 'pearl', earn: bySet('crypto', 'Crypto Winter') }),
  paint('hallucination-pearl', 'Hallucination pearl', 'It is purple. It is also, it insists, green. It is very sure.', null, '#7a5ccf', { finish: 'pearl', earn: bySet('ai', 'AI Gold Rush') }),
  paint('boom-and-bust', 'Boom and bust', 'Gold on top, rust below: every boom in town on one cab.', null, '#7d4226', { finish: 'two-tone', top: '#e0b64c', earn: byAll(50) }),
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
  // (earned, never sold)
  horn('tip-jar', 'Tip jar', 'A bright cash-drawer ding. The riders take the hint.', null, { earn: byRank(12) }),
  horn('robot-small-talk', 'Robot small talk', 'Two rising chirps in perfect robotaxi. They answer, then stop.', null, { earn: byRank(15) }),
  horn('sonar-ping', 'Sonar ping', 'One long ping into the fog. Something pings back.', null, { earn: byRank(21) }),
  horn('human-error', 'Human error', 'A loud, slightly wrong, entirely human honk. No algorithm would choose it.', null, { earn: byRank(27) }),
  horn('hilltop-echo', 'Hilltop echo', 'One honk on a hilltop, three more back from the valleys.', null, { earn: byCity(25) }),
  horn('dial-up', 'Dial-up', 'A modem connecting in 1998, squeezed into one honk. Stay off the phone.', null, { earn: bySet('dotcom', 'Dot-com') }),
  horn('push-alert', 'Push alert', 'Two bright dings, like a phone that wants you back.', null, { earn: bySet('apps', 'App Rush') }),
]);

const upgrade = (id, name, about, price, extra = {}) => Object.freeze({ kind: 'upgrade', id, name, about, price, ...extra });
/**
 * Taxi upgrades (race only; a board run races the stock car). Each keeps the people caps of
 * src/sim/race-driving.ts (side acceleration 22 m/s^2, path turn 1.2 rad/s): upgrades.mjs.
 */
export const UPGRADES = Object.freeze([
  upgrade('drift-refill', 'Drift refill', 'A drift fills the nitro a quarter faster.', 80000),
  upgrade('brakes', 'Better brakes', 'Stops from 60 mph about 5 percent shorter.', 150000),
  upgrade('nitro-tank', 'Larger nitro tank', 'One more nitro bottle: nine in place of eight.', 250000),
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
/** Items with a price (the shop). The earned ones have none. */
export const forSale = () => [...PAINTS, ...HORNS, ...UPGRADES].filter((it) => it.price > 0);
/** The items that are earned, never sold (each has an `earn` rule), paints first. */
export const EARNED = Object.freeze([...PAINTS, ...HORNS].filter((it) => it.earn));
/** What earns an item, in a few words, where a price would stand: "Rank 6", "Dot-com relic set". */
export function earnText(earn) {
  switch (earn?.by) {
    case 'rank': return 'Rank ' + earn.rank;
    case 'relic-set': return earn.name + ' relic set';
    case 'relic-all': return 'All ' + earn.count + ' relics';
    case 'city': return earn.percent + '% of the city';
    default: return 'Earned';
  }
}
/** How it is earned, to finish "Not for sale: ... to earn it." */
export function earnHow(earn) {
  switch (earn?.by) {
    case 'rank': return 'reach rank ' + earn.rank + ' in your career';
    case 'relic-set': return 'find every ' + earn.name + ' relic';
    case 'relic-all': return 'find all ' + earn.count + ' relics';
    case 'city': return 'drive ' + earn.percent + '% of the city\'s streets';
    default: return 'keep driving';
  }
}
/** "$1,500" for a price in cents (whole dollars). */
export const priceText = (cents) => '$' + String(Math.round(cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
