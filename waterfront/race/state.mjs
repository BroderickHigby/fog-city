// Race Dax, milestone M1 "honk and race": the challenge, the three-chime start, the race and its
// result, as a pure reducer. Time counts sim ticks (60 Hz), never wall time. The game
// (waterfront/race/index.js) feeds one input per tick and acts on the events that come back.
// No Math.random: line choice comes from the race count, so a replay is exact.

import cues from './start-cues.json' with { type: 'json' };

export const HZ = 60;
export const STAKE_CENTS = 100000;
export const OPENING_REWARD_CENTS = 100000;
export const TIMING = Object.freeze({
  narrateAfter: Math.round(2.5 * HZ), // after the first driving input
  notice: 45 * HZ, // "Honk to race Dax (H)" window
  offer: 8 * HZ, // the stake card; a second honk inside it accepts
  cooldown: 20 * HZ, // after a decline, before the next offer
  fareLine: 30 * HZ, // the fare-on-board line repeats no sooner
  fade: Math.round(0.4 * HZ), // out, then in
  countIn: 60, // the countdown line plays, then the first chime
  firstDigit: 15, // (a start behind the loading picture: no line, the first chime a quarter second after the picture is gone)
  honkGap: Math.round(cues.intervalMs * HZ / 1000),
  honks: Object.freeze([0.3, 0.3, cues.goDelayMs / 1000]), // legacy event timings in seconds
  banner: 3 * HZ,
  result: 10 * HZ, // (owner, 2026-12-03: the result asks nothing and goes by itself; was 20 s)
  left: 8 * HZ, // a race that the player left: the others drive on this long, with nothing of the race on the screen
  leadHold: 2 * HZ, // a lead must last this long to count as a change
  lineGap: 8 * HZ, // at least this long between two race lines
  limit: 12 * 60 * HZ, // a race that runs this long ends as a loss
});
/** The distinct Go cue follows the third chime by 0.6 s. */
export const GO_TICK = TIMING.countIn + (cues.countdown.length - 1) * TIMING.honkGap + Math.round(cues.goDelayMs * HZ / 1000);

export const STAKE_CARD = 'Race Dax: Ferry Building to the Marina. Win $1,000. Lose $1,000. Dax today: Stock. Honk again to accept.';
// Lines from the race plan's script (section 3). M1 shows them as captions only.
export const LINES = Object.freeze({
  narrator: ['Bay FM traffic. A hot pink Spider wants a race. Honk if you dare.'],
  challenge: [
    'Was that a honk or a cry for help? Want to race?',
    'Want to race? A thousand bucks. You can keep the meter running.',
    'You, me, the Marina. I\'m pre-revenue, so I need this.',
    'Nice cab. Does it come in fast? One thousand says no.',
    'A honk! Finally, some inbound interest. Want to race?',
  ],
  menuOffer: ['This is Dax. Pink Spider, Ferry Building, extremely bored. Want to race?'],
  fare: ['Drop your customer first. I don\'t race with witnesses.', 'Finish your fare. I can wait. I\'m between ventures.'],
  decline: ['Thought so.', 'Smart. Protect your downside.', 'No? Fine. I\'ll go disrupt someone else.'],
  countdown: [
    'Three chimes, then Go. Try to keep up.',
    'Wait for Go, cabbie. Three chimes first.',
    'Three chimes. We launch on Go.',
    'Eyes up, cabbie. Three chimes, then Go.',
  ],
  heLeads: [
    'This view of you in my mirror? Ten out of ten.',
    'I\'m not ahead. I\'m early. Like every great founder.',
    'Don\'t worry. Second place is a learning opportunity.',
    'You\'re a fast follower. Emphasis on follower.',
    'First-mover advantage. Look it up later. You have time.',
  ],
  youLead: [
    'I\'m not behind. I\'m in stealth mode.',
    'Fine. I\'m letting you lead. It\'s called servant leadership.',
    'Okay, that pass was rude. I respect it. I hate it.',
    'Enjoy the lead. It\'s a beta. It has bugs.',
    'Okay, who gave the taxi a growth plan?',
  ],
  heWins: [
    'You\'re a thousand down. I\'d call it tuition.',
    'And that\'s the exit. One thousand, please. I accept all forms of regret.',
    'A grand in the hole, cabbie. Honk when you want to make it two.',
    'That\'s a thousand. You can earn it back, one fare at a time.',
  ],
  youWin: [
    'That didn\'t count. My tires were cold. My heart was cold.',
    'A thousand dollars. Fine. Do you take equity?',
    'I let you win. It\'s a retention strategy.',
    'One thousand. I\'m wiring it. Allow three to five business years.',
  ],
  cancel: ['Race off. Nobody saw that.'],
  // (at Go of the first opening race, once: who he is and what is at stake, race/dax-intro.mjs; with the $1,000 while the finish pays it)
  intro: [
    'I\'m Dax. My robots will drive every car in this city. Beat me to the line and I pay you a grand.',
    'I\'m Dax. My robots will drive every car in this city. Beat me to the line, if a human still can.',
  ],
});
/**
 * Dax's line at the end of a race run without the $1,000 stake (a ladder prize, a rematch): the card says
 * "You pay $500", so he must not say a thousand. Another of his recorded lines, or null: he says nothing.
 */
export function lineAtTheEnd(text, stake) {
  if (stake || !/thousand|grand/i.test(text)) return text;
  return LINES.heWins.includes(text) ? LINES.heLeads[1] : LINES.youWin.includes(text) ? LINES.youWin[2] : null;
}
const pick = (list, n) => list[((n % list.length) + list.length) % list.length];

/** The phases from the offer to the result card in which F, E, fares and ride-along are locked. */
export const LOCKED = Object.freeze(['grid', 'countdown', 'racing', 'banner']);

export function createRaceState() {
  return {
    phase: 'idle', t: 0, tick: 0,
    firstInputAt: null, narrated: false, noticeUntil: -1,
    cooldownUntil: 0, fareLineAt: -Infinity, offerCount: 0, declines: 0,
    raceId: 0, openingRun: false, staged: false, races: 0, wins: 0, losses: 0,
    startTick: 0, leader: null, pendingLeader: null, pendingSince: 0, leadChanges: 0,
    lineAt: -Infinity, used: [],
    winner: null, raceTicks: 0, gapM: 0, deltaCents: 0, how: null,
  };
}
export const locked = (s) => LOCKED.includes(s.phase);
export const brakesHeld = (s) => s.phase === 'grid' || s.phase === 'countdown';
export const racing = (s) => s.phase === 'racing';
/** The player left the race that ran: over for them at once, no banner, no card, no rematch by a honk (issue 491). The others drive on. */
export const wasLeft = (s) => s.phase === 'result' && s.how === 'forfeit';
/** Where R (Recover, the reset prompt, the flip reset) puts the car: the race respawn while racing; on the grid and
 * in the countdown the player's own grid slot (the street pose can face against the course: owner, 2026-12-03,
 * "i started facing the wrong way in a race"); otherwise the nearest street. */
export const resetKind = (s) => (racing(s) ? 'respawn' : brakesHeld(s) ? 'grid' : 'street');

/** Dax waits for a honk (H): his call is open and nothing blocks a race (a fare, on foot: `blocked`). He says it; no line on the screen (few words, 2026-12-25). */
export const noticeOpen = (s, blocked = null) => !blocked && s.phase === 'idle' && s.tick < s.noticeUntil && s.tick >= s.cooldownUntil;

function line(events, who, list, n) { events.push({ type: 'caption', who, text: pick(list, n) }); }
function to(s, phase) { return { ...s, phase, t: 0 }; }
function raceLine(s, events, list, n, force = false) {
  // (one race line at a time, none twice in one race)
  if (!force && s.tick - s.lineAt < TIMING.lineGap) return s;
  for (let k = 0; k < list.length; k++) {
    const text = pick(list, n + k);
    if (s.used.includes(text)) continue;
    events.push({ type: 'caption', who: 'Dax', text });
    return { ...s, lineAt: s.tick, used: [...s.used, text] };
  }
  return s;
}

/**
 * One sim tick. `input`:
 *  driving   the player is in driver mode with a driving input this tick (starts the narrator clock)
 *  horn      true on the tick the horn goes down (a rising edge)
 *  blocked   null, or why no race can start now: 'fare' | 'foot' | 'mode' | 'busy'
 *  player, dax  race progress in route metres (from course.mjs), during the race
 *  finished  null | 'player' | 'dax' (course.mjs says who crossed the line first)
 *  gapM      the gap in metres between the cars
 * Returns { state, events }.
 */
export function stepRace(state, input = {}) {
  const events = [];
  let s = { ...state, tick: state.tick + 1, t: state.t + 1 };
  const { driving = false, horn = false, blocked = null } = input;
  if (s.firstInputAt === null && driving && !blocked) s.firstInputAt = s.tick;
  switch (s.phase) {
    case 'idle': {
      // (Dax does not make the offer by himself: his card stood over the road 45 s into a free drive, unasked.)
      if (!s.narrated && s.firstInputAt !== null && s.tick - s.firstInputAt >= TIMING.narrateAfter && !blocked) {
        s = { ...s, narrated: true, noticeUntil: s.tick + TIMING.notice };
        line(events, 'Bay FM', LINES.narrator, 0);
        events.push({ type: 'notice' });
      }
      if (horn && s.tick < s.noticeUntil) {
        if (blocked === 'fare') {
          if (s.tick - s.fareLineAt >= TIMING.fareLine) { line(events, 'Dax', LINES.fare, s.offerCount); s.fareLineAt = s.tick; }
        } else if (!blocked && s.tick >= s.cooldownUntil) {
          s = { ...to(s, 'offered'), offerCount: s.offerCount + 1 };
          line(events, 'Dax', LINES.challenge, s.offerCount - 1);
          events.push({ type: 'offer', by: 'honk' });
        }
      }
      break;
    }
    case 'offered': {
      if (blocked) { s = to(s, 'idle'); events.push({ type: 'withdrawn', reason: blocked }); break; }
      if (horn && s.t > 1) { s = accept(s, events); break; }
      if (s.t >= TIMING.offer) {
        s = { ...to(s, 'idle'), cooldownUntil: s.tick + TIMING.cooldown, declines: s.declines + 1 };
        line(events, 'Dax', LINES.decline, s.declines - 1);
        events.push({ type: 'declined' });
      }
      break;
    }
    case 'grid': {
      if (s.t === TIMING.fade) events.push({ type: 'grid' });
      // (the countdown waits for Dax to pull up beside the player: input.gridReady, true by default)
      if (s.t >= 2 * TIMING.fade && input.gridReady !== false) {
        s = to(s, 'countdown');
        if (s.staged) s.t = TIMING.countIn - TIMING.firstDigit;
        else s = raceLine(s, events, LINES.countdown, s.raceId - 1, true);
      }
      break;
    }
    case 'countdown': {
      for (let n = 0; n < cues.countdown.length; n++) {
        if (s.t === TIMING.countIn + n * TIMING.honkGap) events.push({ type: 'honk', n: n + 1, seconds: TIMING.honks[n] });
      }
      if (s.t >= GO_TICK) {
        s = { ...to(s, 'racing'), startTick: s.tick, leader: null, pendingLeader: null };
        events.push({ type: 'go' });
      }
      break;
    }
    case 'racing': {
      const { player = 0, dax = 0, finished = null, gapM = 0 } = input;
      s.gapM = gapM;
      // The leader by more than 2 m; a change counts once it has held for two seconds.
      const now = player > dax + 2 ? 'player' : dax > player + 2 ? 'dax' : s.leader ?? s.pendingLeader;
      if (now !== s.pendingLeader) s = { ...s, pendingLeader: now, pendingSince: s.tick };
      if (now && now !== s.leader && s.tick - s.pendingSince >= TIMING.leadHold) {
        const first = s.leader === null;
        s = { ...s, leader: now, leadChanges: s.leadChanges + (first ? 0 : 1) };
        if (!first) events.push({ type: 'lead', leader: now });
        s = raceLine(s, events, now === 'dax' ? LINES.heLeads : LINES.youLead, s.leadChanges + s.raceId);
      }
      const timedOut = s.tick - s.startTick >= TIMING.limit;
      if (finished || timedOut) s = finish(s, events, finished ?? 'dax', timedOut ? 'time' : 'line');
      break;
    }
    case 'banner': {
      if (s.t >= TIMING.banner) { s = to(s, 'result'); events.push({ type: 'result' }); }
      break;
    }
    case 'result': {
      if (horn && !blocked && !wasLeft(s)) { s = accept(s, events, true); break; }
      // (`keep`: the choice after the race is counting down to the next one, race-end/: the card stays while the count runs or a
      //  rider's stop holds it, and its own timer waits; a rider who stops for a drink keeps the next race, issue 833)
      if (input.keep && !wasLeft(s)) { s.t = Math.min(s.t, TIMING.result - 1); break; }
      if (s.t >= (wasLeft(s) ? TIMING.left : TIMING.result)) { s = { ...to(s, 'idle'), cooldownUntil: s.tick + 60 }; events.push({ type: 'end' }); }
      break;
    }
    default: break;
  }
  return { state: s, events };
}

function accept(s, events, rematch = false) {
  const next = { ...to(s, 'grid'), raceId: s.raceId + 1, openingRun: false, staged: false, used: [], lineAt: -Infinity, winner: null, how: null, deltaCents: 0, leadChanges: 0, gapM: 0 };
  events.push({ type: 'accept', rematch, raceId: next.raceId });
  return next;
}
function finish(s, events, winner, how) {
  // Only the guided start pays for completing the route, regardless of place.
  const deltaCents = s.openingRun ? (how === 'line' ? OPENING_REWARD_CENTS : 0)
    : how === 'forfeit' ? 0 // (leaving is free: owner, 2026-12-24, "I shouldn't be stuck having to do this other mission")
    : winner === 'player' ? STAKE_CENTS : -STAKE_CENTS;
  const next = { ...to(s, 'banner'), winner, how, deltaCents, raceTicks: s.tick - s.startTick, races: s.races + 1,
    wins: s.wins + (winner === 'player' ? 1 : 0), losses: s.losses + (winner === 'dax' ? 1 : 0) };
  events.push({ type: 'finish', winner, how, deltaCents, raceId: s.raceId, seconds: next.raceTicks / HZ });
  if (s.openingRun) return next; // no wager or Dax payout line
  const list = how === 'forfeit' ? LINES.cancel : winner === 'player' ? LINES.youWin : LINES.heWins;
  return raceLine(next, events, list, s.raceId - 1, true);
}

/** The menu's "Race Dax": the offer card at once, anywhere a race may start. */
export function requestRace(state, blocked = null) {
  const events = [];
  if (state.phase !== 'idle' && state.phase !== 'result') return { state, events };
  if (blocked) {
    if (blocked === 'fare') line(events, 'Dax', LINES.fare, state.offerCount);
    return { state, events };
  }
  const s = { ...to(state, 'offered'), offerCount: state.offerCount + 1, cooldownUntil: 0 };
  line(events, 'Dax', LINES.menuOffer, 0);
  events.push({ type: 'offer', by: 'menu' });
  return { state: s, events };
}

/**
 * The "Start race" button (owner, 2026-11-29, item 11): one press, no offer card, no second honk.
 * From idle or an open offer straight to the grid; blocked (a fare, on foot) nothing happens but the
 * fare line. The grid then waits until everything on it is ready (stepRace input gridReady) before the countdown.
 * `staged`: the player already stands on this grid: no transport, no fade and no line to read, the first digit comes at
 * once. `seen` false: the loading picture is still in front of it (menu-starts/curtain.mjs), and the count begins when it is gone.
 */
export function startNow(state, blocked = null, staged = false, openingRun = false, seen = true) {
  const events = [];
  if (state.phase !== 'idle' && state.phase !== 'offered') return { state, events };
  if (blocked) {
    if (blocked === 'fare') line(events, 'Dax', LINES.fare, state.offerCount);
    return { state, events };
  }
  const s = accept({ ...state, offerCount: state.offerCount + 1 }, events);
  s.openingRun = openingRun;
  events.at(-1).by = 'button';
  if (!staged) return { state: s, events };
  events.push({ type: 'grid' });
  if (!seen) return { state: { ...s, staged: true, t: 2 * TIMING.fade }, events };
  events.push({ type: 'honk', n: 1, seconds: TIMING.honks[0] });
  return { state: { ...to(s, 'countdown'), t: TIMING.countIn }, events };
}

/** A pause during the three-honk countdown (waterfront/race/pause.mjs): the countdown starts again. */
export function restartCountdown(state) {
  if (state.phase !== 'countdown') return { state, events: [] };
  return { state: to(state, 'countdown'), events: [{ type: 'restart' }] };
}

/**
 * The race stops from outside (the Restart button, the menu's "Back to the shift"). Before Go
 * nothing happens; after Go it is a race left, which counts as not won, costs nothing and shows no result. On the result card it closes the card.
 */
export function stopRace(state) {
  const events = [];
  if (state.phase === 'racing') {
    const s = to(finish(state, events, 'dax', 'forfeit'), 'result'); // (wasLeft)
    events.push({ type: 'result' });
    return { state: s, events };
  }
  if (state.phase === 'offered' || state.phase === 'grid' || state.phase === 'countdown') {
    if (state.phase !== 'offered') line(events, 'Dax', LINES.cancel, 0);
    events.push({ type: 'cancelled', from: state.phase });
    if (state.phase !== 'offered') events.push({ type: 'end' });
    return { state: { ...to(state, 'idle'), cooldownUntil: state.tick + 60 }, events };
  }
  if (state.phase === 'banner' || state.phase === 'result') {
    events.push({ type: 'end' });
    return { state: { ...to(state, 'idle'), cooldownUntil: state.tick + 60 }, events };
  }
  return { state, events };
}

/** The menu's words for it: after Go, a race for money costs what last place does; the opening race and a rematch cost nothing. */
export const leaveLabel = () => 'Leave race';
