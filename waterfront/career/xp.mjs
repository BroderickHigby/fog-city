// What each thing a driver does is worth in XP (waterfront/career). Pure: no DOM, no clock, no storage.
//
// Every fact on the game's event bus (waterfront/game-events.mjs) is worth something:
//   fare        60, plus 4 for each 100 m driven with the rider (a ride-along fare, where the game drives: 10)
//   race        150 to finish, 220 for third, 300 for second, 500 to win; nothing for a forfeit
//   challenge   15 a run, 40 when it is a new best; and once for each challenge, the first time a medal is
//               reached: bronze 150, silver 250 more, gold 400 more (a first run straight to gold: 800)
//   postcard    60, once for each postcard
//   daily       400 for today's shift, plus 25 for each day of the streak after the first (200 at most);
//               100 for doing the same day again
//   flow        a banked chain: its points divided by 20, 150 at most
//   street      6 for a new block, 20 when it is the first block of a street name
//   district    150 at 25, 50 and 75 %, 300 at 100 %, once each
//   relic       120, once for each relic
//   gig         120, 300 or 700 by size (S, M, L)
//   request     50 when a rider's request is met (nothing when it is not)
//   happening   what the happening says (e.xp), 40 to 250; 100 when it says nothing
//   feat        what the feat says (e.xp), 25 to 400; 100 when it says nothing; once for each feat
//   regular     what the regular's ride says (e.xp), 40 to 300; 120 when it says nothing
//   lost        what the return says (e.xp), 30 to 200; 80 when it says nothing; nothing for an item kept
//   grip        what the cable car run says (e.xp), 60 to 300; 150 when it says nothing
//   viewer      what the look through a viewer says (e.xp), 30 to 200; 80 when it says nothing
//   angel       an exit that paid: what it says (e.xp), 25 to 250; 50 when it says nothing; nothing for a stake or a fold
//   coldchain   a delivery made: what it says (e.xp), 60 to 300; 150 when it says nothing; nothing when not delivered
//   mixer       a slip out of the mixer (escaped): what it says (e.xp), 50 to 250; 120 when it says nothing; nothing when caught
//   mission     a mission won: what it says (e.xp), 150 to 450 by its stars; 150 when it says nothing; nothing when it is lost
// Repeating a thing is never a farm: what can be done once pays once, and award() keeps what was paid in
// `seen` (the career record: record.mjs) so that a medal, a postcard, a relic or a district pays nothing twice,
// also when the event comes again after another module's record was lost.
import { MILE, distanceText } from '../units.mjs';

export const XP = Object.freeze({
  fare: 60, farePerMetre: 0.04, fareMaxMetres: 6000, rideAlong: 10,
  raceFinish: 150, raceThird: 220, raceSecond: 300, raceWin: 500, raceTimeout: 50,
  run: 15, runBest: 40, medals: Object.freeze([0, 150, 250, 400]),
  postcard: 60,
  daily: 400, dailyAgain: 100, streakStep: 25, streakMax: 200,
  flowPer: 20, flowMax: 150,
  block: 6, street: 20,
  district: 150, districtDone: 300,
  relic: 120,
  gig: Object.freeze({ S: 120, M: 300, L: 700 }),
  request: 50,
  happening: Object.freeze({ least: 40, most: 250, plain: 100 }),
  feat: Object.freeze({ least: 25, most: 400, plain: 100 }),
  regular: Object.freeze({ least: 40, most: 300, plain: 120 }),
  lost: Object.freeze({ least: 30, most: 200, plain: 80 }),
  grip: Object.freeze({ least: 60, most: 300, plain: 150 }),
  viewer: Object.freeze({ least: 30, most: 200, plain: 80 }),
  angel: Object.freeze({ least: 25, most: 250, plain: 50 }),
  coldchain: Object.freeze({ least: 60, most: 300, plain: 150 }),
  mixer: Object.freeze({ least: 50, most: 250, plain: 120 }),
  mission: Object.freeze({ least: 150, most: 450, plain: 150 }),
});

export const MEDAL_TIER = Object.freeze({ bronze: 1, silver: 2, gold: 3 });
export const MEDAL_NAMES = Object.freeze(['', 'Bronze', 'Silver', 'Gold']);
/** The district milestones (percent driven) and the bit each takes in `seen.districts[id]`. */
export const MILESTONE_BIT = Object.freeze({ 25: 1, 50: 2, 75: 4, 100: 8 });
/** How many days of the daily shift are remembered (the daily's own history is 60 days). */
export const DAYS_KEPT = 60;
/** The most ids kept of each kind: a guard, far above what the game has (50 relics, 40 postcards, 43 challenges, 41 districts). */
const MOST = Object.freeze({ medals: 400, postcards: 400, relics: 400, districts: 200, feats: 400 });

export const COUNTERS = Object.freeze(['fares', 'rideAlongs', 'fareMetres', 'races', 'wins', 'runs', 'dailies', 'chains', 'blocks', 'names', 'milestones', 'gigs', 'requests', 'happenings', 'feats',
  'regulars', 'returns', 'grips', 'viewers', 'exits', 'deliveries', 'escapes', 'missions']);

/** What has been counted and paid so far: the part of the career record that award() reads and changes. */
export function freshSeen() {
  return { medals: {}, postcards: {}, relics: {}, districts: {}, feats: {}, days: [], counts: Object.fromEntries(COUNTERS.map((k) => [k, 0])) };
}

const num = (v) => (Number.isFinite(v) ? v : 0);
const clip = (text, most = 60) => (typeof text === 'string' && text.trim() ? (text.trim().length > most ? text.trim().slice(0, most - 1) + '…' : text.trim()) : null);
const full = (map, kind) => Object.keys(map).length >= MOST[kind];
const line = (kind, xp, label, detail = null) => ({ kind, xp, label, detail: clip(detail) });
/** An XP amount an event names, kept between the least and the most of its kind (`plain` when it names none). */
const named = (v, r) => (Number.isFinite(v) && v > 0 ? Math.round(Math.min(r.most, Math.max(r.least, v))) : r.plain);

export { distanceText };
const PLACE = ['', '1st', '2nd', '3rd'];
export const placeText = (n) => PLACE[n] ?? n + 'th';

/** The XP for raising a challenge's medal from tier `from` (0: none) to tier `to`: every step on the way counts. */
export function medalXp(from, to) {
  let xp = 0;
  for (let t = Math.max(0, from) + 1; t <= Math.min(3, to); t++) xp += XP.medals[t];
  return xp;
}

/**
 * One game event into XP. `seen` (freshSeen(), kept in the career record) is changed: the counters go up and what
 * can pay only once is marked. `env`: { limits: { blocks, names } (the city's totals: no more street XP than the
 * city has streets), districtName(id), challengeName(id) }, all optional.
 * Returns { kind, xp, label, detail, merge? } or null when the event is worth nothing (`merge`: lines of this kind
 * that follow each other become one line in the log).
 */
export function award(seen, type, e, env = {}) {
  if (!seen || !e || typeof e !== 'object') return null;
  const c = seen.counts;
  switch (type) {
    case 'fare': {
      if (e.mode === 'ride_along') { c.rideAlongs++; return line('fare', XP.rideAlong, 'Ride-along fare'); }
      const m = Math.min(XP.fareMaxMetres, Math.max(0, num(e.metres)));
      c.fares++; c.fareMetres += Math.round(m);
      return line('fare', XP.fare + Math.round(m * XP.farePerMetre), 'Fare', m >= 50 ? distanceText(m) : null);
    }
    case 'race': {
      if (e.how === 'forfeit') return null;
      c.races++;
      if (e.won) { c.wins++; return line('race', XP.raceWin, 'Race won', e.rematch ? 'the rematch' : null); }
      if (e.how === 'time') return line('race', XP.raceTimeout, 'Race', 'out of time');
      const place = num(e.position), field = num(e.field);
      if (field >= 4 && place === 2) return line('race', XP.raceSecond, 'Race', '2nd place');
      if (field >= 4 && place === 3) return line('race', XP.raceThird, 'Race', '3rd place');
      return line('race', XP.raceFinish, 'Race finished', place >= 1 ? placeText(place) + ' place' : null);
    }
    case 'challenge': {
      if (typeof e.id !== 'string' || !e.id) return null;
      c.runs++;
      const name = env.challengeName?.(e.id) ?? null;
      const had = seen.medals[e.id] ?? 0, got = MEDAL_TIER[e.medal] ?? 0;
      const xp = e.isNew ? XP.runBest : XP.run;
      if (got > had && (had > 0 || !full(seen.medals, 'medals'))) {
        seen.medals[e.id] = got;
        return line('challenge', xp + medalXp(had, got), MEDAL_NAMES[got] + ' medal', name);
      }
      return line('challenge', xp, e.isNew ? 'New best' : 'Challenge', name);
    }
    case 'postcard': {
      if (typeof e.id !== 'string' || !e.id || seen.postcards[e.id] || full(seen.postcards, 'postcards')) return null;
      seen.postcards[e.id] = 1;
      return line('postcard', XP.postcard, 'Postcard', e.found > 0 && e.total > 0 ? e.found + ' of ' + e.total : null);
    }
    case 'daily': {
      c.dailies++;
      const day = typeof e.day === 'string' && e.day ? e.day : null;
      if (!day || seen.days.includes(day)) return line('daily', XP.dailyAgain, 'Today\'s shift', 'once more');
      seen.days.push(day);
      while (seen.days.length > DAYS_KEPT) seen.days.shift();
      const streak = Number.isSafeInteger(e.streak) && e.streak > 1 ? e.streak : 1;
      return line('daily', XP.daily + Math.min(XP.streakMax, (streak - 1) * XP.streakStep), 'Today\'s shift', streak > 1 ? streak + '-day streak' : null);
    }
    case 'flow': {
      c.chains++;
      const xp = Math.min(XP.flowMax, Math.floor(Math.max(0, num(e.points)) / XP.flowPer));
      return xp > 0 ? line('flow', xp, 'Flow chain', e.moves > 0 ? e.moves + (e.moves === 1 ? ' move' : ' moves') : null) : null;
    }
    case 'street': {
      const most = env.limits ?? {};
      // (every block of the city has paid: a streets record that began again pays nothing twice)
      if (c.blocks >= (most.blocks ?? Infinity)) return null;
      c.blocks++;
      const first = Boolean(e.newName) && c.names < (most.names ?? Infinity);
      if (first) c.names++;
      return { ...line('street', first ? XP.street : XP.block, 'New streets', e.name), merge: true };
    }
    case 'district': {
      const bit = MILESTONE_BIT[e.percent], id = e.district;
      if (!bit || typeof id !== 'string' || !id) return null;
      const had = seen.districts[id] ?? 0;
      if (had & bit || (!had && full(seen.districts, 'districts'))) return null;
      seen.districts[id] = had | bit;
      c.milestones++;
      const done = e.percent === 100;
      return line('district', done ? XP.districtDone : XP.district, env.districtName?.(id) ?? id, done ? 'every street driven' : e.percent + ' % driven');
    }
    case 'relic': {
      if (typeof e.id !== 'string' || !e.id || seen.relics[e.id] || full(seen.relics, 'relics')) return null;
      seen.relics[e.id] = 1;
      return line('relic', XP.relic, 'Relic found', e.name);
    }
    case 'gig': {
      c.gigs++;
      return line('gig', XP.gig[e.size] ?? XP.gig.S, 'Gig done', e.title);
    }
    case 'request': {
      if (!e.met) return null;
      c.requests++;
      return line('request', XP.request, 'Rider\'s request', e.title);
    }
    case 'happening': {
      c.happenings++;
      return line('happening', named(e.xp, XP.happening), 'Happening', e.title);
    }
    case 'feat': {
      if (typeof e.id !== 'string' || !e.id || seen.feats[e.id] || full(seen.feats, 'feats')) return null;
      seen.feats[e.id] = 1;
      c.feats++;
      return line('feat', named(e.xp, XP.feat), 'Feat', e.title);
    }
    case 'regular': {
      c.regulars++;
      return line('regular', named(e.xp, XP.regular), 'A regular\'s ride', e.title);
    }
    case 'lost': {
      if (!e.returned) return null;
      c.returns++;
      return line('lost', named(e.xp, XP.lost), 'Lost item returned', e.title);
    }
    case 'grip': {
      c.grips++;
      return line('grip', named(e.xp, XP.grip), 'Cable car run', e.title);
    }
    case 'viewer': {
      c.viewers++;
      return line('viewer', named(e.xp, XP.viewer), 'Coin viewer', e.title);
    }
    case 'angel': {
      if (e.kind !== 'exit' || !(num(e.cents) > 0)) return null;
      c.exits++;
      return line('angel', named(e.xp, XP.angel), 'Angel exit', e.title);
    }
    case 'coldchain': {
      if (!e.delivered) return null;
      c.deliveries++;
      return line('coldchain', named(e.xp, XP.coldchain), 'Cold chain run', e.title);
    }
    case 'mixer': {
      if (!e.escaped) return null;
      c.escapes++;
      return line('mixer', named(e.xp, XP.mixer), 'Slipped the mixer', e.title);
    }
    case 'mission': {
      if (!e.won) return null;
      c.missions++;
      return line('mission', named(e.xp, XP.mission), 'Mission done', e.name);
    }
    default: return null;
  }
}

/** What the panel says under "What earns XP": [label, what it pays], in the order a new driver meets them. */
export const XP_GUIDE = Object.freeze([
  ['A fare', XP.fare + ' XP, and about ' + Math.round(XP.farePerMetre * MILE / 5) * 5 + ' more for each mile'],
  ['A race', XP.raceFinish + ' XP to finish, ' + XP.raceSecond + ' for second, ' + XP.raceWin + ' to win'],
  ['A challenge', XP.run + ' XP, ' + XP.runBest + ' for a new best'],
  ['A first medal', 'Bronze ' + XP.medals[1] + ', silver ' + (XP.medals[1] + XP.medals[2]) + ', gold ' + (XP.medals[1] + XP.medals[2] + XP.medals[3]) + ' XP, once for each challenge'],
  ['A postcard', XP.postcard + ' XP'],
  ['Today\'s shift', XP.daily + ' XP, more on a streak'],
  ['A new street', XP.street + ' XP, and ' + XP.block + ' for each new block'],
  ['A district milestone', XP.district + ' XP, ' + XP.districtDone + ' when every street is driven'],
  ['A flow chain', 'Up to ' + XP.flowMax + ' XP when it is banked'],
  ['A gig', XP.gig.S + ', ' + XP.gig.M + ' or ' + XP.gig.L + ' XP by size'],
  ['A relic', XP.relic + ' XP'],
  ['A rider\'s request met', XP.request + ' XP'],
  ['A happening', XP.happening.least + ' to ' + XP.happening.most + ' XP'],
  ['A feat', XP.feat.least + ' to ' + XP.feat.most + ' XP, once for each'],
  ['A regular\'s ride', XP.regular.least + ' to ' + XP.regular.most + ' XP'],
  ['A lost item returned', XP.lost.least + ' to ' + XP.lost.most + ' XP'],
  ['A cable car run at the grip', XP.grip.least + ' to ' + XP.grip.most + ' XP'],
  ['A coin viewer', XP.viewer.least + ' to ' + XP.viewer.most + ' XP'],
  ['An angel exit that paid', XP.angel.least + ' to ' + XP.angel.most + ' XP'],
  ['A cold chain delivery', XP.coldchain.least + ' to ' + XP.coldchain.most + ' XP'],
  ['Out of the mixer uncornered', XP.mixer.least + ' to ' + XP.mixer.most + ' XP'],
  ['A mission', XP.mission.least + ' to ' + XP.mission.most + ' XP by its stars'],
]);
