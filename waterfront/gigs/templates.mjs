// The gigs a player can be dealt (waterfront/gigs): each names one thing to do that the game already has,
// counts it from one event of the game's bus (waterfront/game-events.mjs) and pays cash when done.
// Pure: no DOM, no clock, no storage.
//
// A template: { id, size, type, cents, need, title(g), how, rule, field, keys, unit, when(e, g), on(offer, seen), near, w }
//   size   'S' two to four minutes of play, 'M' about ten, 'L' a session's project
//   type   the event that moves it: the three open gigs are always of three different types
//   cents  the pay: S $40 to $80, M $120 to $250, L $400 to $600
//   need   how much makes it done; rule says how an event adds to it (rules.mjs fold):
//            count     one for each event that fits            sum    the event's `field` added up
//            best      the largest `field` of one event        keys   the event's `counts`, the keys that fit `keys`
//            distinct  different values of `field`
//   unit   how the progress reads on the HUD: 'count' "4/12", 'cents' "$42/$150", 'metres' "1.3/4 km",
//          'times' "×2/×3"; a gig with need 1 shows no count
//   when   does this event count (the event's type is checked before)
//   on     is the gig on offer now: false, true, or the list of what it may name ([{ arg, goal, need }]: a
//          district, a kind, a target), best first. `offer` is what the game has (rules.mjs emptyOffer), `seen`
//          what the record has learned from the events. A gig that cannot be done is never dealt.
//   near   with a list: deal one of the first `near` only (the list comes nearest first)
//   w      its weight among the gigs of its type and size; 0: only dealt by hand (the first set)
// The title is a plain order a driver reads at a glance. `how` is one line for the panel: where the thing is.
import { MILE } from '../units.mjs';
import { DISTRICTS, MILESTONES, PLAYGROUND_KINDS, blocksLeft, districtOf, nearestFirst, nextMilestone, playgroundPlace } from './places.mjs';

export const SIZES = Object.freeze(['S', 'M', 'L']);
export const SIZE_NAME = Object.freeze({ S: 'Small', M: 'Medium', L: 'Large' });
/** The pay scale by size, in cents (the six loops agree on it). */
export const PAY = Object.freeze({ S: Object.freeze([4000, 8000]), M: Object.freeze([12000, 25000]), L: Object.freeze([40000, 60000]) });
/** The events a gig can count. */
export const TYPES = Object.freeze(['fare', 'race', 'challenge', 'postcard', 'daily', 'flow', 'street', 'district', 'relic']);
/**
 * How often each type comes up in a slot. Small gigs happen by themselves while the player does the others
 * (streets, flow, a fare), medium ones need a detour, large ones are a small adventure.
 */
export const TYPE_WEIGHT = Object.freeze({
  S: Object.freeze({ street: 3, flow: 3, fare: 2.5, challenge: 1 }),
  M: Object.freeze({ challenge: 3, fare: 2, street: 2, flow: 2, relic: 2, postcard: 1.5, race: 1, district: 1, daily: 0.5 }),
  L: Object.freeze({ challenge: 2.5, race: 2, street: 2, relic: 2, district: 1.5, fare: 1.5, flow: 1.5, postcard: 1.5, daily: 0.5 }),
});

const MEDALS = ['bronze', 'silver', 'gold'];
const rank = (m) => MEDALS.indexOf(m) + 1;
const num = (v) => (Number.isFinite(v) ? v : 0);
const groups = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/** A count with thousands separators, and cents as money, as loops/ui.js writes them (count, money). */
export const count = (n) => groups(Math.round(num(n)));
export function dollars(cents) {
  const c = Math.round(num(cents)), a = Math.abs(c);
  return (c < 0 ? '-' : '') + '$' + groups(Math.floor(a / 100)) + (a % 100 ? '.' + String(a % 100).padStart(2, '0') : '');
}
/** Miles without a trailing zero: "2.5", "3". */
const mi = (m) => String(+(m / MILE).toFixed(1));

/** A target for "points in one chain" from the player's own best: a round number near `v`. */
export function roundNice(v) {
  const step = v < 100 ? 5 : v < 400 ? 10 : v < 1000 ? 50 : v < 4000 ? 100 : v < 10000 ? 500 : 1000;
  return Math.max(step, Math.round(v / step) * step);
}

// The flow's `counts` are moves by type ({ near: 3, drift: 2, air: 1 }). The flow names its own moves, so a key
// is read by the words it says, not by its exact spelling: 'nearMiss', 'big_air' and 'drift2' count, and a
// 'hairpin' is not a jump.
export const NEAR = /\b(near|miss|misses|close)\b/, DRIFT = /\b(drifts?|slides?)\b/, AIR = /\b(air|airtime|airborne|jumps?)\b/;
/** A move's key in plain words: 'bigAir' and 'big_air' read 'big air'. */
const words = (k) => String(k).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[^A-Za-z]+/g, ' ').toLowerCase();
const fits = (k, keys) => keys.test(words(k));
/** The moves in `counts` whose key fits `keys`. */
export function keySum(counts, keys) {
  let n = 0;
  if (counts && typeof counts === 'object') for (const k in counts) if (fits(k, keys) && Number.isFinite(counts[k]) && counts[k] > 0) n += counts[k];
  return n;
}
const sawKey = (seen, keys) => (seen?.keys ?? []).some((k) => fits(k, keys));

// ---------------------------------------------------------------- what is on offer
const playground = (o) => Boolean(o.challenges?.length);
/** A challenge within `metres` of the cab (a small gig is two to four minutes: no long drive first). With no place known: yes. */
const closeBy = (metres) => (o) => playground(o) && (!o.here || o.challenges.some((c) => Number.isFinite(c.x) && Number.isFinite(c.z) && Math.hypot(c.x - o.here.x, c.z - o.here.z) <= metres));
/** The Playground's kinds and districts that are there now and that a title can name. */
const kindsOf = (o) => [...new Set((o.challenges ?? []).map((c) => c.kind))].filter(Boolean);
const districtsOf = (o) => [...new Set((o.challenges ?? []).map((c) => c.district))].filter(Boolean);
const namedKinds = (o) => { const list = kindsOf(o).filter((k) => PLAYGROUND_KINDS[k]).map((arg) => ({ arg })); return list.length ? list : false; };
function namedDistricts(o) {
  // (nearest first: the district of the nearest challenge leads)
  const spots = nearestFirst((o.challenges ?? []).filter((c) => c.district && playgroundPlace(c.district) && Number.isFinite(c.x)), o.here);
  const ids = [...new Set((spots.length ? spots : (o.challenges ?? []).filter((c) => playgroundPlace(c.district))).map((c) => c.district))];
  return ids.length ? ids.map((arg) => ({ arg })) : false;
}
const flow = (o) => Boolean(o.flow);
const streets = (o) => Boolean(o.streets);
const percentOf = (seen, id) => num(seen?.districts?.[id]);
const cityOpen = (seen) => DISTRICTS.some((d) => percentOf(seen, d.id) < 100);
/** New blocks and new street names are on offer while plenty are left (`o.blocks`, `o.names`: the road graph's totals). */
const blocksOpen = (need) => (o, seen) => streets(o) && cityOpen(seen) && num(o.blocks || 15000) - num(seen?.blocks) >= 3 * need;
const namesOpen = (need) => (o, seen) => streets(o) && cityOpen(seen) && num(o.names || 2400) - num(seen?.names) >= 3 * need;
/** The districts with at least twice `need` blocks surely not driven, nearest first. */
const districtBlocks = (need) => (o, seen) => {
  if (!streets(o)) return false;
  const list = nearestFirst(DISTRICTS.filter((d) => d.drive && blocksLeft(d, percentOf(seen, d.id)) >= 2 * need), o.here).map((d) => ({ arg: d.id }));
  return list.length ? list : false;
};
/** The districts whose next milestone is a drive of `minKm` to `maxKm` (a quarter of their streets), nearest first. */
const districtSteps = (minKm, maxKm) => (o, seen) => {
  if (!streets(o)) return false;
  const fits = (d) => d.drive && d.km / 4 > minKm && d.km / 4 <= maxKm && nextMilestone(percentOf(seen, d.id)) !== null;
  const list = nearestFirst(DISTRICTS.filter(fits), o.here).map((d) => ({ arg: d.id, goal: nextMilestone(percentOf(seen, d.id)) }));
  return list.length ? list : false;
};
const relicsLeft = (need) => (o, seen) => Boolean(o.relics) && num(seen?.relics?.total || 50) - num(seen?.relics?.found) >= need;
const yes = () => true;

// ---------------------------------------------------------------- what counts
const drove = (e) => e.mode !== 'ride_along';
const medal = (e) => rank(e.medal) > 0;
const betterMedal = (e) => rank(e.medal) > rank(e.previousMedal);
const atLine = (e) => e.how === 'line';
const top3 = (e) => num(e.position) >= 1 && e.position <= 3;

// ---------------------------------------------------------------- one line of help
const HOW = Object.freeze({
  fare: 'Find a fare (E), then pick up the rider. Ride along does not count.',
  race: 'Start race (T) is at the top right. Racing Dax stakes $1,000.',
  rematch: 'A rival asked for a rematch. Menu, Garage and shop, Rivals: Race the rematch. No stake.',
  playground: 'The map (L) shows every Playground challenge. Drive to one, then Start (Y).',
  postcard: 'Menu, Postcard album: an empty frame says where to stand. Photo (P) takes the picture.',
  daily: 'Three fares, then a race. It starts from the start screen, under More (reload the page to get there).',
  flow: 'Near misses, drifts and jumps in free roam build a chain. It banks as tips when it ends clean.',
  tips: 'Tips come from the chains you bank in free roam.',
  blocks: 'Any block you have not driven before counts.',
  names: 'The first block of a street you have never driven counts.',
  district: 'Every district counts the streets you have driven. Pass 25, 50, 75 or 100% in any one.',
  relic: 'A faint beam marks a relic. The Relics page has a riddle for each one.',
});

const cityPlace = (id) => districtOf(id) ?? { name: 'that district', at: 'in that district' };
const part = (goal) => (goal >= 100 ? 'all' : goal + '%');

function T(id, size, type, cents, need, title, opts = {}) {
  return Object.freeze({ id, size, type, cents, need, title, how: null, rule: 'count', field: null, keys: null, unit: 'count', when: yes, on: yes, near: 0, w: 1, ...opts });
}

export const TEMPLATES = Object.freeze([
  // ---------------- fares: the cab's own trade
  T('first-fares', 'M', 'fare', 12000, 2, (g) => `Finish ${g.need} fares`, { w: 0, when: drove, how: HOW.fare }),
  T('fare-1', 'S', 'fare', 5000, 1, () => 'Finish a fare', { when: drove, how: HOW.fare }),
  T('fare-2', 'S', 'fare', 7000, 2, (g) => `Finish ${g.need} fares`, { when: drove, how: HOW.fare }),
  T('fare-cash-s', 'S', 'fare', 6000, 3000, (g) => `Earn ${dollars(g.need)} in fares`, { rule: 'sum', field: 'cents', unit: 'cents', when: drove, how: HOW.fare }),
  T('fare-4', 'M', 'fare', 15000, 4, (g) => `Finish ${g.need} fares`, { when: drove, how: HOW.fare }),
  T('fare-cash-m', 'M', 'fare', 17000, 10000, (g) => `Earn ${dollars(g.need)} in fares`, { rule: 'sum', field: 'cents', unit: 'cents', when: drove, how: HOW.fare }),
  T('fare-long', 'M', 'fare', 12000, 1, () => 'Finish a fare of half a mile or more', { when: (e) => drove(e) && num(e.metres) >= MILE / 2, how: 'Most fares are this long. Ride along does not count.' }),
  T('fare-far', 'M', 'fare', 16000, Math.ceil(2.5 * MILE), (g) => `Drive riders ${mi(g.need)} miles in all`, { rule: 'sum', field: 'metres', unit: 'metres', when: drove, how: HOW.fare }),
  T('fare-12', 'L', 'fare', 45000, 12, (g) => `Finish ${g.need} fares`, { when: drove, how: HOW.fare }),
  T('fare-cash-l', 'L', 'fare', 55000, 40000, (g) => `Earn ${dollars(g.need)} in fares`, { rule: 'sum', field: 'cents', unit: 'cents', when: drove, how: HOW.fare }),

  // ---------------- races: a wager against Dax, or a rival's rematch (no stake)
  T('race-finish', 'M', 'race', 15000, 1, () => 'Finish a race', { when: atLine, how: HOW.race }),
  T('race-top3', 'M', 'race', 22000, 1, () => 'Finish a race in the top 3', { when: (e) => atLine(e) && !e.rematch && top3(e), how: HOW.race }),
  T('race-win', 'L', 'race', 55000, 1, () => 'Win a race', { when: (e) => e.won === true && e.how !== 'forfeit', how: HOW.race }),
  T('race-rematch', 'M', 'race', 18000, 1, () => 'Race a rematch', { when: (e) => Boolean(e.rematch) && e.how !== 'forfeit', on: (o) => Boolean(o.rematch), how: HOW.rematch }),
  T('race-rematch-win', 'L', 'race', 50000, 1, () => 'Win a rematch', { when: (e) => Boolean(e.rematch) && e.won === true, on: (o) => Boolean(o.rematch), how: HOW.rematch }),

  // ---------------- the Playground: jumps, trials, deliveries, drift zones, speed traps, photo hunts
  T('first-medal', 'L', 'challenge', 40000, 1, () => 'Win a Playground medal', { w: 0, when: medal, on: playground, how: HOW.playground }),
  T('pg-try', 'S', 'challenge', 6000, 1, () => 'Finish a Playground challenge', { on: closeBy(1200), how: HOW.playground }),
  T('pg-best', 'S', 'challenge', 7000, 1, () => 'Set a new Playground best', { when: (e) => e.isNew === true, on: closeBy(1200), how: 'A first run sets one. So does beating your own score. The map (L) shows every challenge.' }),
  T('pg-medal', 'M', 'challenge', 15000, 1, () => 'Win a Playground medal', { when: medal, on: playground, how: HOW.playground }),
  T('pg-new-medal', 'M', 'challenge', 20000, 1, () => 'Win a new Playground medal', { when: betterMedal, on: (o) => playground(o) && o.challenges.some((c) => o.medals?.[c.id] !== 'gold'),
    how: 'A better medal than you had on that challenge. Bronze counts where you had none.' }),
  T('pg-kind', 'M', 'challenge', 17000, 1, (g) => `Win a medal ${PLAYGROUND_KINDS[g.arg]?.at ?? 'in the Playground'}`, { when: (e, g) => medal(e) && e.kind === g.arg, on: namedKinds, how: HOW.playground }),
  T('pg-district', 'M', 'challenge', 18000, 1, (g) => `Win a medal ${playgroundPlace(g.arg)?.at ?? 'in the Playground'}`, { when: (e, g) => medal(e) && e.district === g.arg, on: namedDistricts, near: 5, how: HOW.playground }),
  T('pg-gold', 'L', 'challenge', 50000, 1, () => 'Win a gold medal', { when: (e) => e.medal === 'gold', on: playground, how: 'Gold takes a near-perfect run. The start card of a challenge shows its target.' }),
  T('pg-kinds-3', 'L', 'challenge', 45000, 3, (g) => `Win medals in ${g.need} kinds of challenge`, { rule: 'distinct', field: 'kind', when: medal, on: (o) => kindsOf(o).length >= 3, how: HOW.playground }),
  T('pg-medals-5', 'L', 'challenge', 50000, 5, (g) => `Win medals in ${g.need} challenges`, { rule: 'distinct', field: 'id', when: medal, on: (o) => num(o.challenges?.length) >= 5, how: HOW.playground }),
  T('pg-districts-3', 'L', 'challenge', 48000, 3, (g) => `Win medals in ${g.need} districts`, { rule: 'distinct', field: 'district', when: (e) => medal(e) && Boolean(e.district), on: (o) => districtsOf(o).length >= 3, how: HOW.playground }),

  // ---------------- the postcard album
  T('postcard-1', 'M', 'postcard', 16000, 1, () => 'Take a new postcard photo', { on: (o) => num(o.postcardsLeft) >= 1, how: HOW.postcard }),
  T('postcard-3', 'L', 'postcard', 45000, 3, (g) => `Take ${g.need} new postcard photos`, { on: (o) => num(o.postcardsLeft) >= 3, how: HOW.postcard }),

  // ---------------- today's shift
  T('daily-finish', 'M', 'daily', 22000, 1, () => 'Finish today\'s shift', { on: (o) => Boolean(o.daily), how: HOW.daily }),
  T('daily-top3', 'L', 'daily', 40000, 1, () => 'Finish top 3 in today\'s shift', { when: top3, on: (o) => Boolean(o.daily), how: 'Three fares, then a race: finish it third or better. Start screen, under More (reload the page to get there).' }),

  // ---------------- flow: free roam scores
  T('flow-moves-s', 'S', 'flow', 5000, 3, (g) => `Bank a ${g.need}-move chain`, { rule: 'best', field: 'moves', on: flow, how: HOW.flow }),
  T('flow-x2', 'S', 'flow', 5000, 2, (g) => `Bank a ×${g.need} chain`, { rule: 'best', field: 'chain', unit: 'times', on: flow, how: HOW.flow }),
  T('flow-near-s', 'S', 'flow', 6000, 5, (g) => `Bank ${g.need} near misses`, { rule: 'keys', keys: NEAR, on: (o, seen) => flow(o) && sawKey(seen, NEAR), how: 'Pass close to moving cars at speed. They count when the chain banks.' }),
  T('flow-tips-s', 'S', 'flow', 5000, 500, (g) => `Earn ${dollars(g.need)} in tips`, { rule: 'sum', field: 'cents', unit: 'cents', on: flow, how: HOW.tips }),
  T('flow-drift-s', 'S', 'flow', 6000, 4, (g) => `Bank ${g.need} drifts`, { rule: 'keys', keys: DRIFT, on: (o, seen) => flow(o) && sawKey(seen, DRIFT), how: 'Slide a corner in free roam. They count when the chain banks.' }),
  T('flow-air-s', 'S', 'flow', 6000, 3, (g) => `Bank ${g.need} jumps`, { rule: 'keys', keys: AIR, on: (o, seen) => flow(o) && sawKey(seen, AIR), how: 'The hill crests give air for free. They count when the chain banks.' }),
  T('flow-moves-m', 'M', 'flow', 14000, 6, (g) => `Bank a ${g.need}-move chain`, { rule: 'best', field: 'moves', on: flow, how: HOW.flow }),
  T('flow-x3', 'M', 'flow', 16000, 3, (g) => `Bank a ×${g.need} chain`, { rule: 'best', field: 'chain', unit: 'times', on: flow, how: HOW.flow }),
  T('flow-near-m', 'M', 'flow', 15000, 15, (g) => `Bank ${g.need} near misses`, { rule: 'keys', keys: NEAR, on: (o, seen) => flow(o) && sawKey(seen, NEAR), how: 'Pass close to moving cars at speed. They count when the chain banks.' }),
  T('flow-tips-m', 'M', 'flow', 18000, 3000, (g) => `Earn ${dollars(g.need)} in tips`, { rule: 'sum', field: 'cents', unit: 'cents', on: flow, how: HOW.tips }),
  // (the points of a chain are the flow's own scale: the target comes from the player's best chain so far)
  T('flow-points', 'M', 'flow', 17000, 0, (g) => `Bank ${count(g.need)} points in one chain`, { rule: 'best', field: 'points', how: HOW.flow,
    on: (o, seen) => (flow(o) && num(seen?.flows) >= 3 && num(seen?.points) >= 20 ? [{ need: roundNice(0.75 * seen.points) }] : false) }),
  T('flow-tips-l', 'L', 'flow', 45000, 10000, (g) => `Earn ${dollars(g.need)} in tips`, { rule: 'sum', field: 'cents', unit: 'cents', on: flow, how: HOW.tips }),
  T('flow-moves-l', 'L', 'flow', 50000, 10, (g) => `Bank a ${g.need}-move chain`, { rule: 'best', field: 'moves', on: flow, how: HOW.flow }),

  // ---------------- streets driven for the first time
  T('first-blocks', 'S', 'street', 4000, 8, (g) => `Drive ${g.need} new blocks`, { w: 0, on: streets, how: HOW.blocks }),
  T('street-blocks-s', 'S', 'street', 5000, 12, (g) => `Drive ${g.need} new blocks`, { on: blocksOpen(12), how: HOW.blocks }),
  T('street-names-s', 'S', 'street', 5000, 3, (g) => `Drive ${g.need} new streets`, { when: (e) => e.newName === true, on: namesOpen(3), how: HOW.names }),
  T('street-district-s', 'S', 'street', 6000, 8, (g) => `Drive ${g.need} new blocks ${cityPlace(g.arg).at}`, { when: (e, g) => e.district === g.arg, on: districtBlocks(8), near: 2,
    how: (g) => `Any block ${cityPlace(g.arg).at} that you have not driven before counts.` }),
  T('street-blocks-m', 'M', 'street', 15000, 60, (g) => `Drive ${g.need} new blocks`, { on: blocksOpen(60), how: HOW.blocks }),
  T('street-names-m', 'M', 'street', 16000, 20, (g) => `Drive ${g.need} new streets`, { when: (e) => e.newName === true, on: namesOpen(20), how: HOW.names }),
  T('street-district-m', 'M', 'street', 18000, 20, (g) => `Drive ${g.need} new blocks ${cityPlace(g.arg).at}`, { when: (e, g) => e.district === g.arg, on: districtBlocks(20), near: 6,
    how: (g) => `Any block ${cityPlace(g.arg).at} that you have not driven before counts.` }),
  T('street-blocks-l', 'L', 'street', 45000, 200, (g) => `Drive ${g.need} new blocks`, { on: blocksOpen(200), how: HOW.blocks }),
  T('street-names-l', 'L', 'street', 45000, 50, (g) => `Drive ${g.need} new streets`, { when: (e) => e.newName === true, on: namesOpen(50), how: HOW.names }),
  T('street-district-l', 'L', 'street', 50000, 80, (g) => `Drive ${g.need} new blocks ${cityPlace(g.arg).at}`, { when: (e, g) => e.district === g.arg, on: districtBlocks(80),
    how: (g) => `Any block ${cityPlace(g.arg).at} that you have not driven before counts.` }),

  // ---------------- a district's share of driven streets (25, 50, 75, 100 %)
  T('district-any', 'L', 'district', 45000, 1, () => 'Reach a district milestone', { on: (o, seen) => streets(o) && cityOpen(seen), how: HOW.district }),
  T('district-quick', 'M', 'district', 22000, 1, (g) => `Drive ${part(g.goal)} of ${cityPlace(g.arg).name}`, { when: (e, g) => e.district === g.arg && num(e.percent) >= g.goal, on: districtSteps(0, 4), near: 4,
    how: 'A small district: every street you drive there for the first time counts toward it.' }),
  T('district-named', 'L', 'district', 55000, 1, (g) => `Drive ${part(g.goal)} of ${cityPlace(g.arg).name}`, { when: (e, g) => e.district === g.arg && num(e.percent) >= g.goal, on: districtSteps(4, 10), near: 8,
    how: 'Every street you drive there for the first time counts toward it. The Streets page shows where you stand.' }),

  // ---------------- relics
  T('relic-1', 'M', 'relic', 18000, 1, () => 'Find a relic', { on: relicsLeft(1), how: HOW.relic }),
  T('relic-2', 'L', 'relic', 45000, 2, (g) => `Find ${g.need} relics`, { on: relicsLeft(2), how: HOW.relic }),
]);

export const TEMPLATE = Object.freeze(Object.fromEntries(TEMPLATES.map((t) => [t.id, t])));
/** The first three gigs of a new player, dealt by hand: easy, and each teaches one part of the game. */
export const FIRST_SET = Object.freeze({ M: 'first-fares', S: 'first-blocks', L: 'first-medal' });

/** The title of a gig ({ tpl, need, arg, goal }): a plain order. Never throws: an unknown gig has an empty title. */
export function titleOf(gig) {
  const t = TEMPLATE[gig?.tpl];
  if (!t) return '';
  try { return String(t.title(gig)); } catch { return ''; }
}
/** One line of help for the panel, or null. */
export function howOf(gig) {
  const t = TEMPLATE[gig?.tpl];
  if (!t?.how) return null;
  try { return typeof t.how === 'function' ? String(t.how(gig)) : t.how; } catch { return null; }
}

/** The progress as the HUD writes it ("4/12", "$42/$150", "0.8/2.5 mi", "×2/×3"); empty for a gig with one step. */
export function progressText(gig) {
  const t = TEMPLATE[gig?.tpl];
  if (!t || gig.need <= 1) return '';
  const have = Math.max(0, Math.min(gig.need, num(gig.have)));
  if (t.unit === 'cents') return '$' + groups(Math.floor(have / 100)) + '/' + dollars(gig.need);
  // (rounded down, so the last tenth shows only when it is driven)
  if (t.unit === 'metres') return Math.floor((have / MILE) * 10) / 10 + '/' + mi(gig.need) + ' mi';
  if (t.unit === 'times') return '×' + +Math.max(1, have).toFixed(1) + '/×' + gig.need;
  return count(have) + '/' + count(gig.need);
}
/** The progress in words for the panel ("4 of 12 blocks" is the title's job: here "4 of 12", "$42 of $150"). */
export const progressWords = (gig) => progressText(gig).replace('/', ' of ');
/** The share done, 0 to 1. */
export const share = (gig) => (gig?.need > 0 ? Math.max(0, Math.min(1, num(gig.have) / gig.need)) : 0);
/**
 * The one gig the HUD shows (tracker.js): a finished one (its pay), else the one that moved last, else the one nearest
 * to done, the small one first when two are level. `gigs`: the open gigs in the order of SIZES (null: an empty slot);
 * `moved`: the index of the one that moved last, or -1. Returns an index, -1 when none is open.
 */
export function leadOf(gigs, moved = -1) {
  const done = gigs.findIndex((g) => g?.done);
  if (done >= 0) return done;
  if (gigs[moved]) return moved;
  let best = -1;
  for (let i = 0; i < gigs.length; i++) if (gigs[i] && (best < 0 || share(gigs[i]) > share(gigs[best]))) best = i;
  return best;
}

export { MILESTONES };
