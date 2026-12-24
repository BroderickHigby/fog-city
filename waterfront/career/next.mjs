// "Do next": three things worth doing now, for the Career page (waterfront/career). Pure: no DOM.
//
// A driver who has just finished something should never have to wonder what else there is. Every candidate has
// a kind and a cost: about how many minutes it is away. The list is the cheapest candidate of three different
// kinds, the cheapest first, so it is never three time trials:
//   rank        the next rank, when it is close ("180 XP to Fog Pilot"), and its prize if it has one
//   challenge   the nearest Playground challenge with no medal yet (when each has one: the nearest not yet gold)
//   daily       today's shift, not driven yet
//   rival       a rival who has asked for a rematch
//   postcard    postcards still to find
//   row         a number of another module that is near a round one ("38 more to reach 250")
//   fare, race, street   what is always there, so the list is never short (fare and race not while a fare is on)
// The view (page.js) collects the facts from the game's hooks and runs an item's action.
import { XP, MEDAL_TIER, medalXp, distanceText } from './xp.mjs';

/** What ordinary play earns in a minute: the cost of a rank that is close. */
const XP_A_MINUTE = 80;
/** How far a cab gets in a minute across town (m), with its stops. */
const METRES_A_MINUTE = 500;
/** The Playground's kinds as it names them (a kind added later reads "Challenge"). */
export const KIND_LABEL = Object.freeze({ jump: 'Stunt jump', trial: 'Time trial', delivery: 'Delivery', drift: 'Drift zone', trap: 'Speed trap', photo: 'Photo hunt', cargo: 'Smooth cargo', oranges: 'Hill spill', curb: 'Curb your wheels' });
/** Ties in cost fall in this order. */
const ORDER = Object.freeze(['rank', 'challenge', 'daily', 'rival', 'postcard', 'row', 'fare', 'race', 'street']);

const count = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const dollars = (cents) => '$' + count(cents / 100);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const item = (kind, cost, kicker, title, line, action = null, tone = 'gold') => ({ kind, cost, kicker, title, line, tone, action });

function rankClose(s) {
  const next = s?.next;
  if (!next || !(next.need > 0)) return null;
  const step = next.xp - (s.floor ?? 0);
  if (next.need > 200 && next.need > step * 0.15) return null;
  const how = next.need <= XP.fare ? 'One fare will do it' : next.need <= XP.raceFinish ? 'A race will do it, or two fares' : next.need <= XP.raceWin ? 'A race win will do it' : 'Nearly there: keep driving';
  // (a rank with a prize says so: "pays $150 and the Marine layer pearl paint")
  const pays = next.cents > 0 ? ' · pays ' + dollars(next.cents) : '';
  const prize = typeof next.prize === 'string' && next.prize ? (pays ? ' and the ' : ' · wins the ') + next.prize : '';
  return item('rank', next.need / XP_A_MINUTE, 'Next rank', count(next.need) + ' XP to ' + next.title, how + pays + prize);
}

function nearestChallenge(list) {
  let open = null, upgrade = null;
  for (const c of Array.isArray(list) ? list : []) {
    if (!c || typeof c.id !== 'string' || !c.id || !isNum(c.d) || c.d < 0) continue;
    const tier = isNum(c.medal) ? c.medal : MEDAL_TIER[c.medal] ?? 0;
    if (tier <= 0) { if (!open || c.d < open.d) open = { ...c, tier: 0 }; }
    else if (tier < 3 && (!upgrade || c.d < upgrade.d)) upgrade = { ...c, tier };
  }
  const c = open ?? upgrade;
  if (!c) return null;
  const kind = KIND_LABEL[c.kind] ?? 'Challenge', more = medalXp(c.tier, 3);
  const pays = c.tier ? more + ' XP more for gold' : 'up to ' + (XP.runBest + more) + ' XP';
  return item('challenge', 1 + c.d / METRES_A_MINUTE, 'Playground', c.name || kind, kind + ' · ' + distanceText(c.d) + ' away · ' + pays,
    { type: 'waypoint', id: c.id, label: 'Set waypoint' }, 'blue');
}

function dailyOpen(d) {
  if (!d || !d.ready || d.done || d.running) return null;
  const streak = Number.isSafeInteger(d.streak) && d.streak > 0 ? d.streak : 0;
  const xp = XP.daily + Math.min(XP.streakMax, streak * XP.streakStep);
  return item('daily', 3, 'Today', 'Today\'s shift', (streak ? 'Keeps your ' + streak + '-day streak' : 'Not driven yet today') + ' · ' + xp + ' XP',
    { type: 'daily', label: 'Start the shift' }, 'mint');
}

function rematchOpen(rivals) {
  const r = (Array.isArray(rivals) ? rivals : []).find((x) => x && typeof x.name === 'string' && x.name);
  return r ? item('rival', 3.5, 'Rival', r.name + ' wants a rematch', 'Win it for their car and ' + XP.raceWin + ' XP', { type: 'garage', label: 'Open the garage' }, 'pink') : null;
}

function postcardsLeft(p) {
  if (!p || !isNum(p.found) || !isNum(p.total) || p.total <= p.found) return null;
  const left = p.total - p.found;
  const title = p.found <= 0 ? 'Find your first postcard' : left === 1 ? 'One postcard left to find' : count(left) + ' postcards left to find';
  return item('postcard', 4, 'Album', title, 'Photograph a sight in photo mode · ' + XP.postcard + ' XP each', { type: 'album', label: 'Open the album' }, 'violet');
}

/** The round numbers a count is measured against: 1, 3, 5, 10, 25, 50, 100, 250, ... */
function* ladder() {
  yield 1; yield 3; yield 5;
  for (let p = 10; p <= 1e9; p *= 10) { yield p; yield p * 2.5; yield p * 5; }
}
/** The next round number above `value` and the one before it; `of` (the whole) is the last one. */
export function roundAbove(value, of = null) {
  const whole = isNum(of) && of > 0 ? of : Infinity;
  if (!isNum(value) || value < 0 || value >= whole) return null;
  let before = 0;
  for (const step of ladder()) {
    if (step >= whole) break;
    if (step > value) return { goal: step, before };
    before = step;
  }
  return Number.isFinite(whole) ? { goal: whole, before } : null;
}

function rowNear(rows, pages) {
  let best = null;
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || r.module === 'career' || typeof r.label !== 'string' || !r.label || !isNum(r.value) || r.value < 1) continue;
    const at = roundAbove(r.value, r.of);
    if (!at) continue;
    const left = at.goal - r.value, reach = Math.max(1, Math.round((at.goal - at.before) * 0.2));
    if (left > reach) continue;
    // (the units differ, a block is seconds and a gig is minutes: the fewest left is taken as the nearest)
    const cost = 2 + Math.min(3, left / 2);
    if (!best || cost < best.cost) best = { r, at, left, cost };
  }
  if (!best) return null;
  const { r, at, left } = best;
  const page = (Array.isArray(pages) ? pages : []).find((p) => p && p.module === r.module && typeof p.id === 'string') ?? null;
  const all = isNum(r.of) && at.goal === r.of;
  const line = count(Math.ceil(left)) + ' more ' + (all ? 'and you have every one' : 'to reach ' + count(at.goal));
  return item('row', best.cost, page?.title ?? 'Nearly there', r.label + ': ' + count(r.value) + (isNum(r.of) ? ' of ' + count(r.of) : ''), line,
    page ? { type: 'page', id: page.id, label: 'Open ' + (page.title ?? 'the page') } : null, 'mint');
}

/**
 * The suggestions. `facts`, every part optional:
 *   standing     ranks.mjs standing(xp); its `next` may carry `prize`, the name of the next rank's prize
 *   challenges   [{ id, kind, name, d (m from the player), medal (0 to 3, or 'bronze' | 'silver' | 'gold' | null) }]
 *   daily        { ready (today's shift is loaded), done (driven today), running, streak }
 *   rivals       [{ id, name }] who have asked for a rematch
 *   postcards    { found, total }
 *   rows         the other modules' summary rows: [{ module, id, label, value, of? }]
 *   pages        the panel's other pages: [{ id, module, title }]
 *   touch        true on a touch screen: no key is named
 *   fare         true while a fare is on (on the way to a rider or one aboard): no fare and no race offered
 * Returns at most `most` items of different kinds, the cheapest first:
 *   { kind, cost, kicker, title, line, tone,
 *     action: { type: 'waypoint' | 'daily' | 'garage' | 'album' | 'page' | 'fare' | 'race', id?, label } | null }
 */
export function doNext(facts = {}, { most = 3 } = {}) {
  const f = facts && typeof facts === 'object' ? facts : {};
  const all = [rankClose(f.standing), nearestChallenge(f.challenges), dailyOpen(f.daily), rematchOpen(f.rivals), postcardsLeft(f.postcards), rowNear(f.rows, f.pages)];
  if (!f.fare) {
    all.push(item('fare', 5, 'Taxi', 'Drive a fare', (f.touch ? 'From ' + XP.fare + ' XP, more for a longer ride' : 'Press E to find a rider · from ' + XP.fare + ' XP'),
      { type: 'fare', label: f.touch ? 'Find a fare' : 'Find a rider' }));
    all.push(item('race', 6, 'Race', 'Race Dax', (f.touch ? '' : 'Press T · ') + XP.raceFinish + ' XP to finish, ' + XP.raceWin + ' to win',
      { type: 'race', label: 'Choose a course' }, 'pink'));
  }
  const streets = (Array.isArray(f.pages) ? f.pages : []).find((p) => p && p.module === 'streets' && typeof p.id === 'string');
  if (streets) all.push(item('street', 7, 'Streets', 'Drive a street you have not driven', XP.block + ' XP a block, ' + XP.street + ' for a new street name', { type: 'page', id: streets.id, label: 'Open ' + (streets.title ?? 'Streets') }, 'mint'));
  const list = all.filter(Boolean).sort((a, b) => a.cost - b.cost || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  const out = [], kinds = new Set();
  for (const c of list) {
    if (kinds.has(c.kind) || out.length >= most) continue;
    kinds.add(c.kind);
    out.push(c);
  }
  return out;
}
