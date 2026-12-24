// "Do next": three things worth doing now, for the Career page (waterfront/career). Pure: no DOM.
//
// A driver who has just finished something should never have to wonder what else there is. Every candidate has
// a kind and a cost: about how many minutes it is away. The list is the cheapest candidate of three different
// kinds, the cheapest first, so it is never three time trials:
//   challenge   the nearest Playground challenge with no medal yet (when each has one: the nearest not yet gold)
//   daily       today's shift, not driven yet
//   rival       a rival who has asked for a rematch
//   postcard    postcards still to find
//   feat        a feat that is more than half done ("7 of 10 fares")
//   fare, race, street   what is always there, so the list is never short (fare and race not while a fare is on)
// Each is one short row: what to do, at most a few words under it, and what it brings at the right end. (The next
// rank is not among them: the page says it at the top.)
// The view (page.js) collects the facts from the game's hooks and runs an item's action.
import { XP, MEDAL_TIER, medalXp, distanceText } from './xp.mjs';

/** How far a cab gets in a minute across town (m), with its stops. */
const METRES_A_MINUTE = 500;
/** The Playground's kinds as it names them (a kind added later reads "Challenge"). */
export const KIND_LABEL = Object.freeze({ jump: 'Stunt jump', trial: 'Time trial', delivery: 'Delivery', drift: 'Drift zone', trap: 'Speed trap', photo: 'Photo hunt', cargo: 'Smooth cargo', oranges: 'Hill spill', curb: 'Curb your wheels' });
/** Ties in cost fall in this order. */
const ORDER = Object.freeze(['challenge', 'daily', 'rival', 'postcard', 'feat', 'fare', 'race', 'street']);

const count = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const item = (kind, cost, title, { line = null, gain = null, action = null, tone = 'gold' } = {}) => ({ kind, cost, title, line, gain, tone, action });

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
  return item('challenge', 1 + c.d / METRES_A_MINUTE, c.name || kind, {
    line: kind + ' · ' + distanceText(c.d) + (c.tier ? ' · go for gold' : ''), gain: (c.tier ? more : XP.runBest + more) + ' XP',
    action: { type: 'waypoint', id: c.id, label: 'Set waypoint' }, tone: 'blue' });
}

function dailyOpen(d) {
  if (!d || !d.ready || d.done || d.running) return null;
  const streak = Number.isSafeInteger(d.streak) && d.streak > 0 ? d.streak : 0;
  const xp = XP.daily + Math.min(XP.streakMax, streak * XP.streakStep);
  return item('daily', 3, 'Today\'s shift', { line: streak ? 'Keeps your ' + streak + '-day streak' : null, gain: xp + ' XP',
    action: { type: 'daily', label: 'Start the shift' }, tone: 'mint' });
}

function rematchOpen(rivals) {
  const r = (Array.isArray(rivals) ? rivals : []).find((x) => x && typeof x.name === 'string' && x.name);
  return r ? item('rival', 3.5, r.name + ' wants a rematch', { line: 'Win their car', gain: XP.raceWin + ' XP', action: { type: 'garage', label: 'Open the garage' }, tone: 'pink' }) : null;
}

function postcardsLeft(p) {
  if (!p || !isNum(p.found) || !isNum(p.total) || p.total <= p.found) return null;
  const left = p.total - p.found;
  const title = p.found <= 0 ? 'Find your first postcard' : left === 1 ? 'One postcard left to find' : count(left) + ' postcards left to find';
  return item('postcard', 4, title, { gain: XP.postcard + ' XP', action: { type: 'album', label: 'Open the album' }, tone: 'violet' });
}

/** The feat with the fewest left to do, of those at least half done. */
function featNear(feats, pages) {
  let best = null;
  for (const f of Array.isArray(feats) ? feats : []) {
    if (!f || typeof f.name !== 'string' || !f.name || !isNum(f.have) || !isNum(f.need) || f.have * 2 < f.need || f.have >= f.need) continue;
    if (!best || f.need - f.have < best.need - best.have) best = f;
  }
  if (!best) return null;
  const page = (Array.isArray(pages) ? pages : []).find((p) => p && p.module === 'feats' && typeof p.id === 'string') ?? null;
  return item('feat', 2 + Math.min(4, best.need - best.have), best.name, { line: count(best.have) + ' of ' + count(best.need) + ' ' + (best.unit ?? ''), gain: isNum(best.xp) ? best.xp + ' XP' : null,
    action: page ? { type: 'page', id: page.id, label: 'Open ' + (page.title ?? 'the page') } : null, tone: 'mint' });
}

/**
 * The suggestions. `facts`, every part optional:
 *   challenges   [{ id, kind, name, d (m from the player), medal (0 to 3, or 'bronze' | 'silver' | 'gold' | null) }]
 *   daily        { ready (today's shift is loaded), done (driven today), running, streak }
 *   rivals       [{ id, name }] who have asked for a rematch
 *   postcards    { found, total }
 *   feats        feats begun and not done: [{ name, xp, have, need, unit }]
 *   pages        the panel's other pages: [{ id, module, title }]
 *   touch        true on a touch screen: its fare button has another name
 *   fare         true while a fare is on (on the way to a rider or one aboard): no fare and no race offered
 * Returns at most `most` items of different kinds, the cheapest first:
 *   { kind, cost, title, line (or null), gain ("60 XP", "$150", or null), tone,
 *     action: { type: 'waypoint' | 'daily' | 'garage' | 'album' | 'page' | 'fare' | 'race', id?, label } | null }
 */
export function doNext(facts = {}, { most = 3 } = {}) {
  const f = facts && typeof facts === 'object' ? facts : {};
  const all = [nearestChallenge(f.challenges), dailyOpen(f.daily), rematchOpen(f.rivals), postcardsLeft(f.postcards), featNear(f.feats, f.pages)];
  if (!f.fare) {
    all.push(item('fare', 5, 'Drive a fare', { gain: XP.fare + ' XP', action: { type: 'fare', label: f.touch ? 'Find a fare' : 'Find a rider' } }));
    all.push(item('race', 6, 'Race Dax', { gain: XP.raceWin + ' XP', action: { type: 'race', label: 'Choose a course' }, tone: 'pink' }));
  }
  const streets = (Array.isArray(f.pages) ? f.pages : []).find((p) => p && p.module === 'streets' && typeof p.id === 'string');
  if (streets) all.push(item('street', 7, 'Drive a new street', { gain: XP.street + ' XP', action: { type: 'page', id: streets.id, label: 'Open ' + (streets.title ?? 'Streets') }, tone: 'mint' }));
  const list = all.filter(Boolean).sort((a, b) => a.cost - b.cost || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  const out = [], kinds = new Set();
  for (const c of list) {
    if (kinds.has(c.kind) || out.length >= most) continue;
    kinds.add(c.kind);
    out.push(c);
  }
  return out;
}
