// Lively fares, the screen side: what the fare shows and when. Pure: no DOM, no clock, no sound.
// index.js feeds it what the game and the sticky loop say each frame and draws the cues it returns.
//
// Pick-up: hail (the rider waves hard) -> run (to the stopped cab) -> hop-in (jumps in) -> ride. On
// the way into the ride: the rider's line as a caption, then the meter starts with a flourish.
// Drop-off: hop-out -> the pay: a tip pop (with the 'cash' sound hook) -> the rating ("★★★★★ Fast!")
// and the parting line -> the next fare's arrow once the next pick-up is known.

import { faceOf, isWild, ratingOf } from '../bumps/rules.mjs';

export const SHOW = Object.freeze({
  caption: 4.2, // s the pick-up line stays
  flourishAfter: .7, // s after the line, the meter's flourish
  flourish: 1.4,
  tip: 1.8,
  ratingAfter: .75, // s after the tip pop
  rating: 2.6,
  parting: 3.2,
  nextAfter: 1.2, // s after the rating at the earliest
  next: 2.4,
  giveUp: 12, // s: a drop with no pay (cancelled) ends the show
});

/** A fresh show. */
export const createShow = () => ({ stage: 'idle', trip: null, t: 0, pending: [], paid: null, count: 0 });

const STARS = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);

/**
 * The passenger's rating of a ride from its pay (sticky/fare-run.mjs payFor): { stars, word, text }.
 * Late: 2 stars. A poor ride (a crash or a jump on a calm rider's trip): 3. Otherwise 4, and 5 for a
 * fast one (more than a third of the speed tip), a combo (×2 or more) or a smooth bonus. The word
 * names the best of it. A ride with the bump meter goes by the meter alone, as the face on it did.
 */
export function rateRide(pay) {
  if (!pay) return { stars: 4, word: 'Thanks!', text: STARS(4) + ' Thanks!' };
  if (Number.isFinite(pay.bumps)) { const r = ratingOf(isWild(pay.mood), pay.bumps); return { ...r, text: STARS(r.stars) + ' ' + r.word }; }
  if (pay.late) return { stars: 2, word: 'Late…', text: STARS(2) + ' Late…' };
  const poor = pay.line && pay.poorLine && pay.line === pay.poorLine;
  const fastShare = pay.fare > 0 ? pay.speedTip / Math.max(1, pay.fare * .5) : 0;
  let word = 'Thanks!', stars = 4;
  if (poor) { stars = 3; word = 'Bumpy!'; }
  else if (fastShare >= .33) { stars = 5; word = 'Fast!'; }
  else if ((pay.multiplier ?? 1) > 1) { stars = 5; word = 'Stylish!'; }
  else if (pay.calm > 0) { stars = 5; word = 'Smooth!'; }
  return { stars, word, text: STARS(stars) + ' ' + word };
}

/** The tip of a pay (cents): everything over the meter's own fare. */
export const tipCents = (pay) => Math.max(0, (pay?.total ?? 0) - (pay?.fare ?? 0));

/**
 * One frame. obs: { tripId, phase ('pickup' | 'drop' | 'complete' | 'expired' | null), rider (the
 * passenger's state or null), mood ({ name, line } or null), pay (this trip's pay or null), target
 * (true while the game marks a pick-up or drop-off) }. Returns { show, cues }; each cue is
 * { type, ... } once: 'hail', 'run', 'hop-in', 'caption' { who, text, seconds }, 'flourish',
 * 'hop-out', 'tip' { cents, total, and with the bump meter bumps, tip, face }, 'sound' { id }, 'rating' { stars, word, text },
 * 'parting' { text }, 'next', 'end'.
 */
export function stepShow(show, obs, dt) {
  const cues = [];
  let s = { ...show, t: show.t + dt, pending: show.pending.filter((p) => p.at > show.t + dt || (cues.push(p.cue), false)) };
  const go = (stage) => { s = { ...s, stage, t: 0, pending: s.pending.map((p) => ({ ...p, at: p.at - s.t })) }; };
  const later = (after, cue) => { s.pending = [...s.pending, { at: s.t + after, cue }]; };
  const { tripId = null, phase = null, rider = null, mood = null, pay = null, target = false } = obs ?? {};
  // a new trip (or a fare called off before the ride) starts over
  if (tripId && tripId !== s.trip && (phase === 'pickup' || phase === 'drop')) {
    // (the next fare came while the last one's rating was up: its arrow first)
    if (show.stage === 'paid') cues.push({ type: 'next' });
    s = { ...createShow(), trip: tripId, count: show.count + 1 };
  }
  switch (s.stage) {
    case 'idle':
      if (tripId && phase === 'pickup') { go('hail'); cues.push({ type: 'hail' }); }
      else if (tripId && phase === 'drop') { go('ride'); }
      break;
    case 'hail':
      if (rider === 'approaching') { go('run'); cues.push({ type: 'run' }); }
      else if (rider === 'boarding') { go('hop-in'); cues.push({ type: 'hop-in' }); }
      else if (phase === 'drop') go('ride');
      else if (!tripId || phase === 'expired') { go('idle'); cues.push({ type: 'end' }); }
      break;
    case 'run':
      if (rider === 'boarding') { go('hop-in'); cues.push({ type: 'hop-in' }); }
      else if (rider === 'waiting' || rider === 'hailing') go('hail'); // (the cab rolled off again)
      else if (phase === 'drop') go('ride');
      else if (!tripId || phase === 'expired') { go('idle'); cues.push({ type: 'end' }); }
      break;
    case 'hop-in':
      if (rider === 'boarded' || phase === 'drop') {
        go('ride');
        if (mood?.line) cues.push({ type: 'caption', who: mood.name ?? 'Passenger', text: mood.line, seconds: SHOW.caption });
        later(SHOW.flourishAfter, { type: 'flourish' });
      } else if (rider === 'waiting' || rider === 'hailing') go('hail');
      else if (!tripId || phase === 'expired') { go('idle'); cues.push({ type: 'end' }); }
      break;
    case 'ride':
      if (rider === 'exiting' || rider === 'alighting') { go('hop-out'); cues.push({ type: 'hop-out' }); }
      if (pay && !s.paid) s = paid(s, pay, cues, later);
      else if (phase === 'expired') { go('idle'); cues.push({ type: 'end' }); }
      else if (!tripId && s.stage === 'ride') go('hop-out'); // (the fare is over: the pay is on its way)
      break;
    case 'hop-out':
      if (pay && !s.paid) s = paid(s, pay, cues, later);
      else if (!s.paid && s.t > SHOW.giveUp) { go('idle'); cues.push({ type: 'end' }); }
      break;
    case 'paid':
      // the next fare's arrow: once the next pick-up is known, and not before the rating has had its moment
      if (target && s.t >= SHOW.ratingAfter + SHOW.nextAfter) { go('idle'); s.trip = null; cues.push({ type: 'next' }); }
      else if (s.t > SHOW.giveUp) { go('idle'); s.trip = null; cues.push({ type: 'end' }); }
      break;
  }
  return { show: s, cues };
}

function paid(s, pay, cues, later) {
  const tip = tipCents(pay), rating = rateRide(pay);
  // (with the bump meter: the whole pay, and the one line of the ride, its bumps and the tip of the meter)
  cues.push({ type: 'tip', cents: tip, total: pay.total ?? 0, ...(Number.isFinite(pay.bumps) ? { bumps: pay.bumps, tip: pay.tip, face: faceOf(isWild(pay.mood), pay.bumps) } : {}) });
  cues.push({ type: 'sound', id: 'cash' });
  later(SHOW.ratingAfter, { type: 'rating', ...rating });
  if (pay.line) later(SHOW.ratingAfter, { type: 'parting', text: pay.line });
  return { ...s, stage: 'paid', t: 0, paid: { tip, rating }, pending: s.pending.map((p) => ({ ...p, at: p.at - s.t })) };
}
