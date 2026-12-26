// A rider's request, the rules: which request a rider makes when they get in, how the ride is judged, what it
// pays, and the words. Pure: no DOM, no clock, no Math.random (the choice comes from the trip's id).
//
// The kinds (KINDS), each judged from the facts the game hands the loops every frame (ctx.get()):
//   scenic   "the scenic way": pass within a sight's radius (sights.mjs). Offered only when a sight lies at most
//            TUNE.detour metres off the fare's own route (fare.streetRoute between the pickup and the drop).
//   late     "I'm late": arrive with TUNE.lateShare of the fare's own clock left (fare.allowance; fare.left at the
//            drop, the clock main.js prices the fare by), and never less than TUNE.lateLeast seconds.
//   spill    "don't spill": no hit (car.hits), no person touched (car.personBumps), no hard landing (a touchdown
//            faster than TUNE.hardLanding m/s, car.landingSpeed).
//   quiet    "quiet, please": no horn and no bang (a hit). The horn is not in the game's state: index.js counts the
//            presses of the game's own horn inputs (H, the touch horn, the pad's first button).
//   air      "catch some air": one flight of TUNE.airTicks or more (car.airTicks). Offered only on a route that
//            crosses a crest (TUNE.crest: the grade falls by that much over 40 m).
//   drift    "drift for me": a slide held on the ground for TUNE.driftTicks (the flow module's idea of a slide:
//            sideways 2.5 m/s or more at 7 m/s or more, over when it falls under 1.2 m/s).
// Left out: a near miss (car.nearMisses counts people who dived out of the way: never a goal), the flat way
// home (a flat way cannot be told from the route alone without a search of the road graph).
//
// When: about one fare in two (TUNE.askShare, from the trip id), and always after TUNE.dryRun fares in a row
// without one; never on the player's first fare (the game teaches the fare then), never on a fare the game
// drives (Ride along, autopilot), never the kind asked last. In a fare shift the rider has a mood
// (sticky/fare-run.mjs MOODS, with a line of their own at the pickup); the request keeps to it (MOOD_KINDS), so a
// tourist who asked for "slowly" never asks for air.
import { distanceText } from '../units.mjs';

export const TUNE = Object.freeze({
  askShare: 0.55, dryRun: 2,
  detour: 180, detourFull: 900, sample: 10,
  lateShare: 0.25, lateLeast: 8,
  hardLanding: 4.5,
  airTicks: 30, crest: 0.2,
  slip: 2.5, slipEnd: 1.2, slipSpeed: 7, driftTicks: 45,
  // A tip stays under this share of the fare's quote, in steps of 50 cents.
  tipShare: 0.45,
});

export const KINDS = Object.freeze({
  scenic: Object.freeze({
    id: 'scenic', title: 'Scenic way', cents: 900, tone: 'violet', glyph: '◎',
    asks: Object.freeze([
      'Go past {sight}? It\'s for my story.',
      'Swing by {sight}. My followers expect it.',
      'Pass {sight}? I\'m pitching an app about it.',
      'My AI trip planner insists on {sight}.',
      'By {sight}, please. I need a keynote backdrop.',
    ]),
    met: Object.freeze(['Perfect. My story is viral-adjacent now.', 'Got it. The algorithm will love this.', 'Gorgeous. I\'m adding it to my pitch deck.']),
    missed: Object.freeze(['We missed it. I\'ll use a filter. Still five stars.', 'No sight today. My followers will cope. Five stars.']),
  }),
  late: Object.freeze({
    id: 'late', title: 'I\'m late', cents: 800, tone: 'coral', glyph: '»',
    asks: Object.freeze([
      'My demo day starts in ten minutes.',
      'My seed round closes at the top of the hour.',
      'I\'m late for my own launch party. Again.',
      'The investors are already in the lobby.',
      'My standup is in five. I\'m the one standing up.',
    ]),
    met: Object.freeze(['Made it! I\'ll mention you in my keynote.', 'Early, even. That never happens in tech.', 'On time. My calendar app is speechless.']),
    missed: Object.freeze(['A bit late. I\'ll call it fashionable. Five stars.', 'Late, but so is my product. Still five stars.']),
  }),
  spill: Object.freeze({
    id: 'spill', title: 'Don\'t spill', cents: 500, tone: 'gold', glyph: '\u2615\uFE0E',
    asks: Object.freeze([
      'I\'m holding a pour-over. Please.',
      'This cold brew cost nineteen dollars. Gently.',
      'Careful, my prototype is made of glass. Mostly.',
      'I have a seven-layer cake for the offsite.',
      'I rate every ride. Spills are a two out of ten.',
    ]),
    met: Object.freeze(['Not a drop. Five stars and a follow.', 'The pour-over survived. So did my faith.', 'Ten out of ten. I\'m updating my rubric.']),
    missed: Object.freeze(['Bit of a spill. I\'ll call it a feature. Five stars.', 'The cake is now a pivot. Still five stars.']),
  }),
  quiet: Object.freeze({
    id: 'quiet', title: 'Quiet, please', cents: 400, tone: 'blue', glyph: '⊘',
    asks: Object.freeze([
      'I\'m on a call with my board. No horn, please.',
      'Recording a podcast about focus. Shh.',
      'I\'m a robot learning small talk. Silence is lesson four.',
      'My meditation app bills by the minute.',
      'In a meeting with myself. It\'s important.',
    ]),
    met: Object.freeze(['Call went great. You were very on mute.', 'Not a sound. Very enterprise-grade.', 'Lesson four complete. You are a good human.']),
    missed: Object.freeze(['My board heard that. They loved it, probably. Five stars.', 'That made the podcast. Still five stars.']),
  }),
  air: Object.freeze({
    id: 'air', title: 'Catch some air', cents: 700, tone: 'mint', glyph: '⤴',
    asks: Object.freeze([
      'Get me some air for my content.',
      'Hit a hill. My drone needs the shot.',
      'My followers want airtime. Literal airtime.',
      'Make my smartwatch think I\'m flying.',
    ]),
    met: Object.freeze(['That clip goes straight to my reel.', 'My drone got it. You\'re a natural.', 'My watch says I flew. Five stars.']),
    missed: Object.freeze(['No air today. Still five stars.', 'Grounded, like my startup. Still five stars.']),
  }),
  drift: Object.freeze({
    id: 'drift', title: 'Drift for me', cents: 600, tone: 'pink', glyph: '≈',
    asks: Object.freeze([
      'Do the sideways thing. For the reel.',
      'Drift a corner. I\'ll call it a growth curve.',
      'Make it slide. My VC loves a pivot.',
      'Corner sideways. My ring counts it as cardio.',
    ]),
    met: Object.freeze(['Sideways and stylish. Five stars.', 'That was a pivot I\'d fund.', 'My ring logged it as cardio. Thank you.']),
    missed: Object.freeze(['No slide today. Still five stars.', 'Straight and narrow. My VC is disappointed. Five stars.']),
  }),
});
export const KIND_IDS = Object.freeze(Object.keys(KINDS));

/** The kinds a rider of each fare-shift mood (sticky/fare-run.mjs MOODS) may ask for. An unknown mood: any. */
export const MOOD_KINDS = Object.freeze({
  hurry: Object.freeze(['late', 'air', 'quiet']),
  tourist: Object.freeze(['scenic', 'spill']),
  founder: Object.freeze(['quiet', 'spill', 'late']),
  local: Object.freeze(['air', 'drift', 'scenic', 'late']),
  foodie: Object.freeze(['spill', 'late', 'scenic']),
});

/** A small string hash (FNV-1a), the same as the fare shift's: the same trip always gets the same choice. */
export function hash(text) {
  let h = 0x811c9dc5;
  const s = String(text);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
// (a second, independent number from the same trip: the hash of the id with a salt)
const pick = (tripId, salt, n) => (n > 0 ? hash(tripId + '#' + salt) % n : 0);

/**
 * What the fare's own route offers: the sight nearest to it (at most TUNE.detour off it) and the steepest crest.
 * `route`: fare.streetRoute ({ at(s) -> { x, z } }); `fromS`, `toS`: the pickup's and the drop's s on it;
 * `sights`: sights.mjs SIGHTS; `ground(x, z)`: the game's height, or null (then no crest is known).
 * Returns { sight: { id, name, x, z, radius, off } | null, crest } (crest: the largest fall of the grade over 40 m).
 */
export function routeFacts(route, fromS, toS, sights, ground = null) {
  const out = { sight: null, crest: 0 };
  if (!route?.at || !Number.isFinite(fromS) || !Number.isFinite(toS)) return out;
  const a = Math.min(fromS, toS), b = Math.max(fromS, toS);
  const xs = [], zs = [];
  for (let s = a; s < b + TUNE.sample; s += TUNE.sample) { const p = route.at(Math.min(s, b)); xs.push(p.x); zs.push(p.z); }
  // (a short ride has no time for a long way round: short-rides.mjs)
  const detour = TUNE.detour * Math.min(1, (b - a) / TUNE.detourFull);
  let best = null;
  for (const sight of sights ?? []) {
    let d = Infinity;
    for (let i = 0; i < xs.length; i++) { const e = Math.hypot(xs[i] - sight.x, zs[i] - sight.z); if (e < d) d = e; }
    const off = Math.max(0, d - sight.radius);
    if (off <= detour && (!best || off < best.off)) best = { id: sight.id, name: sight.name, x: sight.x, z: sight.z, radius: sight.radius, off: Math.round(off) };
  }
  out.sight = best;
  if (typeof ground === 'function' && xs.length >= 5) {
    const h = xs.map((x, i) => ground(x, zs[i]));
    const step = 2 * TUNE.sample;
    for (let i = 2; i < h.length - 2; i++) {
      const before = (h[i] - h[i - 2]) / step, after = (h[i + 2] - h[i]) / step;
      if (Number.isFinite(before) && Number.isFinite(after) && before - after > out.crest) out.crest = before - after;
    }
    out.crest = Math.round(out.crest * 100) / 100;
  }
  return out;
}

/**
 * The request a rider makes as they get in, or { kind: null, why }.
 * facts: { tripId, firstFare (the player has no fare paid yet), driven (the player drives: not Ride along, not
 * autopilot), mood (the fare shift's mood id or null), last (the kind asked last or null), dry (fares in a row
 * without a request), route (routeFacts()), allowance (s) }.
 */
export function chooseRequest(facts) {
  const { tripId, firstFare = false, driven = true, mood = null, last = null, dry = 0, route = null, allowance = 0 } = facts ?? {};
  if (!tripId) return { kind: null, why: 'no trip' };
  if (!driven) return { kind: null, why: 'the game drives' };
  if (firstFare) return { kind: null, why: 'first fare' };
  if (dry < TUNE.dryRun && pick(tripId, 'ask', 1000) >= TUNE.askShare * 1000) return { kind: null, why: 'quiet rider' };
  const can = {
    scenic: Boolean(route?.sight), late: allowance > 0, spill: true, quiet: true,
    air: (route?.crest ?? 0) >= TUNE.crest, drift: true,
  };
  const moods = mood && MOOD_KINDS[mood] ? MOOD_KINDS[mood] : KIND_IDS;
  const open = moods.filter((k) => can[k] && k !== last);
  if (!open.length) return { kind: null, why: 'nothing fits' };
  const kind = open[pick(tripId, 'kind', open.length)];
  return { kind, sight: kind === 'scenic' ? route.sight : null };
}

/** The tip for a request met on a fare that quoted `quoteCents`: the kind's, kept under TUNE.tipShare of the quote. */
export function tipFor(kind, quoteCents) {
  const k = KINDS[kind];
  if (!k) return 0;
  const cap = Math.floor((Math.max(0, quoteCents || 0) * TUNE.tipShare) / 50) * 50;
  return Math.max(0, Math.min(k.cents, cap));
}

/** The rider's words for the request, the thanks and the shrug: one each, from the trip id. */
export function riderLine(kind, tripId, sight = null) {
  const k = KINDS[kind];
  if (!k) return '';
  return k.asks[pick(tripId, 'ask-line', k.asks.length)].replace('{sight}', sight?.name ?? 'the sights');
}
export const verdictLine = (kind, tripId, met) => {
  const k = KINDS[kind];
  if (!k) return '';
  const list = met ? k.met : k.missed;
  return list[pick(tripId, met ? 'met' : 'missed', list.length)];
};

// ------------------------------------------------------------------------------------------- the judge
/**
 * A request in progress, judged frame by frame. `car`: the car as the rider gets in (its counters are the
 * baseline); `fare`: the fare at that moment ({ allowance, left }); `horns`: the horn presses counted so far.
 * The object is changed in place by stepJudge (nothing is made on a frame).
 */
export function createJudge(kind, { car = {}, fare = {}, horns = 0, sight = null } = {}) {
  const allowance = Math.max(0, fare.allowance ?? 0);
  return {
    kind, sight, state: 'open', // 'open', 'met' (a goal reached for good), 'missed' (a goal lost for good)
    why: null,
    hits: car.hits ?? 0, people: car.personBumps ?? 0, landing: car.landingSpeed ?? 0, horns,
    need: Math.max(TUNE.lateLeast, Math.ceil(allowance * TUNE.lateShare)), left: fare.left ?? allowance, overdue: 0,
    distance: sight ? Math.hypot((car.x ?? 0) - sight.x, (car.z ?? 0) - sight.z) : null, bearing: 0,
    air: 0, slide: 0, best: 0,
  };
}

/**
 * One frame of the ride: `car` (ctx.get().car), `fare` (ctx.get().fare, phase 'drop'), `horns` (presses so far),
 * `ticks` (sim ticks since the last frame). Returns true when the judge's state changed this frame.
 */
export function stepJudge(j, car, fare, horns, ticks) {
  if (!j || !car) return false;
  const before = j.state;
  if (fare && Number.isFinite(fare.left)) { j.left = fare.left; j.overdue = fare.overdue ?? 0; }
  const hit = (car.hits ?? 0) > j.hits || (car.personBumps ?? 0) > j.people;
  switch (j.kind) {
    case 'scenic': {
      if (!j.sight) break;
      const dx = j.sight.x - car.x, dz = j.sight.z - car.z;
      j.distance = Math.hypot(dx, dz);
      j.bearing = Math.atan2(dx, -dz) - (car.heading ?? 0);
      if (j.state === 'open' && j.distance <= j.sight.radius) j.state = 'met';
      break;
    }
    case 'late':
      if (j.state === 'open' && (j.left < j.need || j.overdue > 0)) { j.state = 'missed'; j.why = 'late'; }
      break;
    case 'spill': {
      const landing = car.landingSpeed ?? 0;
      if (j.state === 'open' && hit) { j.state = 'missed'; j.why = 'bump'; }
      else if (j.state === 'open' && landing !== j.landing && landing > TUNE.hardLanding) { j.state = 'missed'; j.why = 'landing'; }
      j.landing = landing;
      break;
    }
    case 'quiet':
      if (j.state === 'open' && horns > j.horns) { j.state = 'missed'; j.why = 'horn'; }
      else if (j.state === 'open' && hit) { j.state = 'missed'; j.why = 'bang'; }
      break;
    case 'air': {
      const air = car.grounded === false ? Math.max(car.airTicks ?? 0, 0) : 0;
      if (air > j.best) j.best = air;
      if (j.state === 'open' && j.best >= TUNE.airTicks) j.state = 'met';
      break;
    }
    case 'drift': {
      const lateral = Math.abs(car.lateral ?? 0), v = Math.hypot(car.speed ?? 0, car.lateral ?? 0);
      if (lateral >= TUNE.slip && v >= TUNE.slipSpeed) { if (car.grounded !== false) j.slide += ticks; }
      else if (lateral < TUNE.slipEnd || v < TUNE.slipSpeed) j.slide = 0;
      if (j.slide > j.best) j.best = j.slide;
      if (j.state === 'open' && j.best >= TUNE.driftTicks) j.state = 'met';
      break;
    }
    default: break;
  }
  return j.state !== before;
}

/**
 * The verdict at the drop-off. `fare`: the fare as it was paid (ctx.get().fare at the 'fare' event, phase
 * 'complete': its last `left` and `overdue`), or null; `depleted`: the fare paid nothing. A goal that holds to the end
 * (spill, quiet, late) is met when nothing broke it; a goal to reach (scenic, air, drift) when it was reached.
 */
export function verdict(j, fare = null, depleted = false) {
  if (!j) return false;
  if (fare && Number.isFinite(fare.left)) { j.left = fare.left; j.overdue = fare.overdue ?? 0; }
  if (depleted) return false;
  if (j.kind === 'late') return j.state !== 'missed' && j.left >= j.need && !(j.overdue > 0);
  if (j.kind === 'spill' || j.kind === 'quiet') return j.state !== 'missed';
  return j.state === 'met';
}

/**
 * A number that changes when the card's words would: index.js asks cardText() only then, so a frame where
 * nothing the card says has moved makes no strings.
 */
export function cardKey(j) {
  if (!j) return -1;
  const st = j.state === 'met' ? 1 : j.state === 'missed' ? 2 : 0;
  let n = 0;
  switch (j.kind) {
    case 'scenic': { const d = j.distance ?? 0; n = (d >= 1000 ? Math.round(d / 100) * 100 : Math.round(d / 10) * 10) * 8 + ARROWS.indexOf(arrow(j.bearing)); break; }
    case 'late': n = Math.ceil(j.left - j.need); break;
    case 'air': case 'drift': n = Math.round(j.best / 6); break;
    default: n = 0;
  }
  return n * 4 + st;
}

/**
 * The calm screen of a fare (loops/quiet.mjs isCalm) shows the card for a moment only: `ask` ticks when the rider asks,
 * `news` ticks when the request is met or missed, and on the way to a sight while it is within `nearM` metres.
 */
export const CALM = Object.freeze({ ask: 360, news: 240, nearM: 250 });
/** One ride's moments: step(judge, asked, ticks) once a frame gives true while the calm screen shows the card. */
export function createMoments() {
  let left = 0, asked = false, state = 'open';
  return (j, askedNow, ticks) => {
    left = Math.max(0, left - ticks);
    if (askedNow && !asked) { asked = true; left = CALM.ask; }
    if (j.state !== state) { state = j.state; if (asked) left = Math.max(left, CALM.news); }
    return left > 0 || (asked && j.kind === 'scenic' && j.state === 'open' && j.distance <= CALM.nearM);
  };
}

const ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
/** The arrow toward a bearing relative to the car's heading (radians, clockwise). */
export function arrow(rel) {
  const turn = ((rel % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return ARROWS[Math.round(turn / (Math.PI / 4)) % 8];
}
const secs = (ticks) => (ticks / 60).toFixed(1);

/**
 * The card's words for a judge now: { title, value, goal, state } (value: the live number, a few characters;
 * goal: what the rider wants, a few words). The same judge gives the same text: index.js writes only changes.
 */
export function cardText(j) {
  const k = KINDS[j?.kind];
  if (!k) return null;
  const met = j.state === 'met', missed = j.state === 'missed';
  let value = '', goal = '';
  switch (j.kind) {
    case 'scenic':
      goal = 'Pass ' + (j.sight?.name ?? 'the sight');
      value = met ? '✓ seen' : distanceText(j.distance ?? 0) + ' ' + arrow(j.bearing);
      break;
    case 'late': {
      const spare = Math.ceil(j.left - j.need);
      goal = 'Arrive before this runs out';
      value = missed ? 'too slow' : spare + ' s';
      break;
    }
    case 'spill':
      goal = 'No bumps, no hard landings';
      value = missed ? (j.why === 'landing' ? 'splash' : 'spilled') : 'steady';
      break;
    case 'quiet':
      goal = 'No horn, no bangs';
      value = missed ? (j.why === 'horn' ? 'honked' : 'bang') : 'shh';
      break;
    case 'air':
      goal = 'Take a crest at speed';
      value = met ? '✓ ' + secs(j.best) + ' s' : secs(j.best) + ' / ' + secs(TUNE.airTicks) + ' s';
      break;
    case 'drift':
      goal = 'Slide through a corner';
      value = met ? '✓ ' + secs(j.best) + ' s' : secs(j.best) + ' / ' + secs(TUNE.driftTicks) + ' s';
      break;
    default: break;
  }
  return { title: k.title, value, goal, state: j.state };
}
