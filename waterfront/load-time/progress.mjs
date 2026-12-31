// How far the start of the game is, as a share of the whole wait: the model behind the loading bar
// (./bar.js draws it). Pure: no DOM and no clock of its own, so ./progress.spec-node.mjs replays
// recorded loads through it.
//
// A share of the wait is a statement about time, so the bar is aimed at a moment: the game shows
// (the loading picture goes, ../menu-starts/curtain.mjs). That moment is estimated again whenever
// the page learns something:
//   bytes    what the start still has to download, at the speed this connection has shown. The
//            build writes the start's files and their sizes into the page (./opening-plan.mjs).
//   stages   what is still to build after the downloads (streets, city, first frame, the last things
//            near the player), at the speed this device has shown. The stage times are those of the reference Mac (REFERENCE).
//   the rest while the picture stands in front of the first frame, what it still waits for: files and graphics programs,
//            counted by the game (main.js, ./signals.mjs signalLeft), at the pace in which they came until then.
// From where it is, the bar then runs straight to HOLD_AT at that moment (past the moment the next
// mark is due, at LATE_PACE: no long task carries it far ahead). A good estimate gives a straight
// line. An estimate that was too short makes the bar slow down: it never stops and never goes back,
// and it reaches the end only when the game says the street is on screen.
// (On a slow computer the parts of the start tell more than what is left: ./slow-wait.mjs.)
import { createSlowWait, SLOW_FROM } from './slow-wait.mjs';

/** Start-up marks (./timings.js markLoad) the bar listens for, in order. */
export const STAGES = ['world', 'streets', 'city', 'built', 'playable', 'shown'];
/**
 * Seconds each part takes on the reference Mac (M5 Max, Chrome, 2026-12-13) when no download holds
 * it up: `first` from the page opening to the 'world' mark, each other part up to its own mark;
 * `shown` from the first frame, drawn behind the picture, to the end of the picture.
 * Measure them again after a change to the start (scripts/qa/waterfront/load-bar.mjs prints them).
 */
export const REFERENCE = Object.freeze({ first: 1.75, streets: 1.1, city: 0.95, built: 0.6, playable: 0.9, shown: 2 });
/**
 * Safari is slower in the same stages, most of all on the first frame, where each shader is
 * translated for Metal (the same Mac, 2026-12-13: 1.7, 1.6, 0.55 and 3.8 s after a 1.0 s world build).
 */
export const WEBKIT = Object.freeze({ first: 1, streets: 1.3, city: 1.4, built: 0.75, playable: 3.1, shown: 1.5 });
/**
 * A first visit has all of this between the first frame and the end of the picture: the last files of the near streets, and
 * the graphics programs, which the browser makes one after the other and keeps for the next visit. Counted at the start by the
 * Ferry Building; the seconds of a program are the reference Mac's (2026-12-25: first frame after 7.7 s, the picture went after 26.7).
 */
export const FIRST_VISIT = Object.freeze({ bytes: 4e6, programs: 180, programS: 0.1, tail: 1.2 });
/**
 * The browser makes the programs of the start while the page builds the street, where that has a list of them (./program-list.mjs, making()).
 * The stages up to the first frame are then shorter. After it the picture stays for the page's own work: `frames` seconds on every device,
 * and `work` times the device's speed, or until the last `bytes` are here (the files of the first view, on a slow line; STILL has them by the start). When the near city is
 * there, the hand-over and the last frames take `last` seconds more.
 * The graphics process may be behind. A program is asked for by the page, which has more to do: the list takes `slower` times the seconds
 * of its programs while the page still finds more things for the picture, and `found` times once it has them all: then the page only draws, and the
 * list goes quicker than its price says. `after` seconds later the picture goes. What stands along the way of the first half mile is made behind it
 * too, until `by`, in seconds since the player wanted the game (air-perf/first-stretch.mjs MADE_BY_MS). (On a slow line the last bytes last longer.)
 * (40 played starts, 2026-12-30, with the speeds of an M5 Max and three lines, on the slow one at all ten starts: progress.visits.json.)
 */
export const LISTED = Object.freeze({ streets: 0.4, city: 0.5, built: 0.2, playable: 0.2, frames: 1.8, work: 0.6, bytes: 6.5e6, last: 1, slower: 1.05, found: 0.85, after: 0.15, by: 9, tail: 0.1 });
/**
 * What a start loads from its first picture to the moment the photo goes, by its id (window.__fcStart): on a slow line this is most of that wait. Five
 * starts read the streets of their own surroundings first and need 2.4 to 4 MB then. Golden Gate Park sees the Academy of Sciences and the map of its own
 * lawns and paths. The four others need 2.3 to 3.3 MB, but they read the streets of the whole city before their first picture, 6 MB that `first` does not
 * count, so the plan comes to that picture too early and makes up for it here: LISTED.bytes, at Twin Peaks a little more.
 */
export const STILL = Object.freeze({ ferry: 4e6, 'golden-gate': 4e6, california: 4e6, chinatown: 4e6, 'north-beach': 4e6, 'golden-gate-park': 16e6, 'twin-peaks': 7.5e6 });
/**
 * The first page may have made the map of the city ready before the press (./early-city.mjs). This is then left of `first`, on the
 * reference Mac. (2026-12-29: the 'world' mark 0.3 s after the press instead of 1.6.)
 */
export const MAP_READY_FIRST_S = 0.35;
/**
 * All the work on that map in small pieces, on the reference Mac: of the whole city, and of the near streets alone. After the press the
 * game's code comes beside it, and the same work takes BESIDE_CODE times as long. (Played starts, 2026-12-29.)
 */
export const REFERENCE_MAP_S = 0.78, REFERENCE_NEAR_MAP_S = 0.6, BESIDE_CODE = 1.5;
/** What the seconds of that work are measured against (createLoadProgress prepared): near: only the near streets; done: how much was ready at the press. */
export const mapReference = ({ near = false, done = 1 } = {}) => (near ? REFERENCE_NEAR_MAP_S : REFERENCE_MAP_S) * (BESIDE_CODE - done * (BESIDE_CODE - 1));
/** While the picture still finds more to wait for, this share of the time that it has waited is still to come, at least. */
const MORE = 0.4;
/** The long task that builds the world, on the reference Mac: bar.js times it to learn the device's speed. */
export const REFERENCE_PREPARE_S = 0.8;
/** The straight part of the bar ends here; the rest waits for the first frame. */
export const HOLD_AT = 0.97;
/** After HOLD_AT the bar creeps: [seconds, share] steps. It is at the last share until the frame comes. */
const OVERTIME = [[3, 0.985], [20, 0.995]];
/** After the last file is in, the city still places it and draws: seconds on the reference Mac. */
const TAIL_S = 0.7;
/** A stage that takes longer than expected keeps this share of its time ahead of it. */
const STAGE_FLOOR = 0.15;
/** A 'world' mark within this many times the device's own time for it: the downloads did not hold the start up. */
const FAST_WITHIN = 1.4;
/** This share of the plan's bytes in hand is all of them (bar.js counts a file still arriving at 98 % at most). */
const ALL_IN = 0.98;
/**
 * Past the moment the next mark is due, the path goes on at this share of its speed. While one long
 * task runs, nothing aims the bar again and the compositor moves it along the last path: on a device
 * slower than taken, the bar then slows down there instead of running far ahead (measured in the
 * cloud with a 4 times slower processor: 86 % at 12 s of a 49 s wait without this).
 */
export const LATE_PACE = 0.25;
/** The next mark is taken as due no sooner than this: the bar aims again every 0.2 s (bar.js TICK_MS) while the page is free. */
const DUE_MIN_S = 0.5;
/** Bytes a second assumed until the connection has shown its speed (40 Mbit/s). */
export const DEFAULT_RATE = 5e6;
/** The connection has shown its speed after this long with this many bytes in. */
const RATE_AFTER_S = 0.5, RATE_AFTER_BYTES = 192e3;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * plan: { first, late }: bytes the start downloads before and after the 'world' mark (0: unknown,
 * the bar then goes by the stages alone).
 * cpu: how many times slower than the reference Mac the device is taken to be until it is measured.
 * rate: bytes a second the connection is taken to give until it is measured.
 * profile: per-stage factors for a browser engine (WEBKIT).
 * learned: seconds each stage took on this device in an earlier visit (result() of that load); a
 * stage it names is taken at that time, whatever cpu and profile say.
 * firstVisit: the browser has nothing of the game yet (FIRST_VISIT).
 * mapDone: how much of the map the first page had made ready when the player wanted the game (0 to 1).
 * still: the bytes that this start loads after its first picture (STILL, LISTED.bytes).
 * place: the start (../sticky/opening-starts.mjs), for the last part of a slow computer's wait (./slow-wait.mjs).
 * All times are seconds since the page opened, or since the player wanted the game (bar.js). A mark before that moment has a time below 0.
 */
export function createLoadProgress({ first = 0, late = 0 } = {}, { cpu = 1.8, rate = DEFAULT_RATE, profile = null, learned = null, firstVisit = false, mapDone = 0, still = LISTED.bytes, place } = {}) {
  const ref = { ...REFERENCE };
  if (profile) for (const key of Object.keys(ref)) ref[key] *= profile[key] ?? 1;
  const reached = new Map(); // mark -> time
  let got = 0, k = cpu, timed = false, done = null; // timed: k is this device's measured speed
  let since = null, base = 0, best = 0, heard = 0; // the connection: watched since, bytes in hand then, its best average, the last report
  let allIn = null; // when every byte of the plan was in hand
  let rest = null; // what the picture still waits for: { files, programs }, counted once and now ({ from, now }), and since when that is all of it (whole)
  let seen = 0; // bytes a second that the connection gives at least, as the files show that are in
  let list = null; // the programs that are made ahead: { awaited, all, at }: seconds that those still take which the picture waits for in any case, and all of them
  let made = null; // when the last program of that list was made
  const slowWait = createSlowWait(place);
  let lowest = false; // the page has the lowest picture level, in a browser that makes graphics programs beside it
  /** Does the wait go by the parts of a slow computer's start? Not with such a list, not where this release was played before (its programs are kept), and not on a quick computer. */
  const bySlowParts = () => lowest && firstVisit && !list && !(timed && k < SLOW_FROM);
  /** The seconds that its files need at least, on this connection (slow-wait.mjs eta). */
  const slowFiles = (t) => ({ world: Math.max(0, first - got) / speed(t), city: Math.max(0, first + late - got) / speed(t), near: FIRST_VISIT.bytes / speed(t) });
  let knots = [[0, 0], [0, 0]]; // the bar's path: [time, share], straight between
  /** Seconds a stage takes on this device. For the last one, `shown`: programS, the seconds of one program. */
  const takes = (stage, programS = FIRST_VISIT.programS) => (stage === 'first' ? 1 - mapDone * (1 - MAP_READY_FIRST_S / REFERENCE.first) : 1) * (learned?.[stage] > 0 ? learned[stage]
    : list && LISTED[stage] ? k * LISTED[stage]
      : stage !== 'shown' || !firstVisit ? k * ref[stage]
        : list ? Math.max(LISTED.frames + k * LISTED.work, still / speed()) + LISTED.tail
          : Math.max(k * ref.shown, FIRST_VISIT.bytes / speed(), FIRST_VISIT.programs * programS) + FIRST_VISIT.tail);

  /** Bytes a second since the first report, or null while that is too short to tell. */
  const measured = (t = heard) => {
    const until = Math.min(t, allIn ?? t); // (nothing comes any more when all is in)
    return since === null || got - base < RATE_AFTER_BYTES || until - since < RATE_AFTER_S ? null : Math.max((got - base) / (until - since), 1);
  };
  /**
   * Bytes a second: the average since the bar began to watch (files complete in bursts, the average does not). It falls while
   * nothing is asked for, and a browser's guess before that can be far too low: the files that are in show more.
   */
  const speed = (t) => Math.max(measured(t) ?? rate, seen);
  /** Seconds until all of a count is here, at the pace of those that came since the first frame. */
  const paced = (key, seconds) => { const came = rest.now.done[key] - rest.from.done[key]; return rest.now[key] > 0 ? rest.now[key] * (came >= 5 ? seconds / came : FIRST_VISIT.programS * 2) : 0; };
  /** Seconds until the picture goes, by the programs of the list that it waits for: those of the first drive, and until LISTED.by all of them. */
  const madeIn = (t) => {
    if (!list) return 0;
    if (!(list.all > 0)) return made === null ? 0 : Math.max(0, LISTED.after - (t - made));
    const still = (seconds) => (seconds > 0 ? Math.max(0, seconds * (Number.isFinite(rest?.whole) ? LISTED.found : LISTED.slower) - (t - list.at)) + LISTED.after : 0);
    return Math.max(0, still(list.awaited), Math.min(still(list.all), LISTED.by - t + LISTED.tail));
  };
  /** Seconds from t to the moment the game shows: the page's own work, or the graphics process if that is behind. */
  const eta = (t) => (done !== null ? 0 : bySlowParts() ? slowWait.eta(t, slowFiles(t)) : Math.max(pageEta(t), madeIn(t)));
  function pageEta(t) {
    const r = speed(t);
    const tail = Math.min(k * TAIL_S, takes('built') + takes('playable'));
    if (!reached.has('world')) {
      const network = Math.max(0, first - got) / r;
      const device = Math.max(0, takes('first') - t);
      const build = takes('streets') + takes('city') + takes('built') + takes('playable');
      const ready = Math.max(network, device, 0.1) + Math.max(build, late / r + tail);
      return ready + takes('shown');
    }
    let build = 0, current = null, from = reached.get('world');
    for (const stage of STAGES.slice(1)) {
      if (reached.has(stage)) { from = reached.get(stage); continue; }
      current ??= stage;
      if (stage !== 'shown') build += takes(stage);
    }
    if (!current) return 0.05;
    if (current === 'shown' && rest && t - rest.from.at > 0.5) {
      // (counted: what is left, or on a first visit what such a start still has before it, whichever is more)
      const seconds = rest.now.at - rest.from.at, known = Math.max(paced('files', seconds), list ? 0 : paced('programs', seconds));
      // (more is found while it comes: until that is over, the wait that is left is taken as a share of the one so far)
      const came = rest.now.done.programs - rest.from.done.programs;
      const each = came >= 20 ? Math.min(FIRST_VISIT.programS, seconds / came) : FIRST_VISIT.programS; // (a quicker graphics chip)
      const usual = rest.whole === null ? Math.max(takes('shown', each) - (t - from), MORE * (t - from)) : list ? LISTED.last - (t - rest.whole) : 0;
      return Math.max(known + (list ? LISTED : FIRST_VISIT).tail / 2, usual) - Math.min(t - rest.now.at, known);
    }
    const over = (stage) => Math.min(Math.max(0, t - from), takes(stage) * (1 - STAGE_FLOOR));
    if (current === 'shown') return Math.max(takes('shown') - over('shown'), 0.05);
    // On a slow connection the city stage waits for the street's own files (tiles, cars, people).
    const network = reached.has('city') ? 0 : Math.max(0, first + late - got) / r + tail;
    const ready = Math.max(build - over(current), network, 0.05);
    return ready + takes('shown');
  }
  /** Seconds from t to the next mark (STAGES), as eta() takes it. */
  function due(t) {
    if (bySlowParts()) return Math.max(slowWait.due(t, slowFiles(t)), DUE_MIN_S);
    const r = speed(t);
    if (!reached.has('world')) {
      // The world is built in one long task once its files are in (until bar.js has timed that task).
      const network = Math.max(0, first - got) / r + (timed ? 0 : k * REFERENCE_PREPARE_S);
      return Math.max(network, takes('first') - t, DUE_MIN_S);
    }
    let from = reached.get('world');
    for (const stage of STAGES.slice(1)) {
      if (reached.has(stage)) { from = reached.get(stage); continue; }
      const own = Math.max(from + takes(stage) - t, takes(stage) * STAGE_FLOOR);
      const files = reached.has('city') ? 0 : Math.max(0, first + late - got) / r;
      return Math.max(own, files, DUE_MIN_S);
    }
    return DUE_MIN_S;
  }
  /** Where the bar is at t. */
  function shown(t) {
    if (t <= knots[0][0]) return knots[0][1];
    for (let i = 1; i < knots.length; i++) {
      const [t1, v1] = knots[i];
      if (t >= t1) continue;
      const [t0, v0] = knots[i - 1];
      return v0 + (v1 - v0) * (t - t0) / (t1 - t0);
    }
    return knots.at(-1)[1];
  }
  /** Aim again from where the bar is. Returns the path from t: [[seconds from t, share], ...]. */
  function aim(t) {
    const from = shown(t);
    if (done === null && from < HOLD_AT - 0.0005) { // (closer than that it goes on along the path it has, into the creep)
      let at = t + Math.max(0.05, eta(t));
      knots = [[t, from]];
      // Straight to HOLD_AT at that moment, but past the moment the next mark is due at LATE_PACE.
      const next = t + due(t);
      if (next < at - 0.05) {
        knots.push([next, from + (HOLD_AT - from) * (next - t) / (at - t)]);
        at = next + (at - next) / LATE_PACE;
      }
      knots.push([at, HOLD_AT]);
      for (const [seconds, share] of OVERTIME) knots.push([(at += seconds), share]);
    }
    return [[0, from], ...knots.filter(([at]) => at > t).map(([at, share]) => [at - t, share])];
  }
  return {
    /** Bytes of the start received so far, in all (it never goes down). The first report starts the watch. */
    bytes(total, t) {
      if (since === null) { since = t; base = total; }
      heard = t;
      if (total > got) got = total;
      if (allIn === null && first + late > 0 && got >= ALL_IN * (first + late)) allIn = t;
      best = Math.max(best, measured(t) ?? 0);
    },
    /**
     * What the picture still waits for at t: { files, programs, done: { files, programs }, whole }: how many are left, how many
     * are here, and whether that is all of it (while the city is still being built, more is found).
     */
    left(count, t) { if (count) rest = { from: rest?.from ?? { ...count, at: t }, now: { ...count, at: t }, whole: count.whole ? rest?.whole ?? t : null }; },
    /** The connection gives this much at least (bytes a second), as the files show that are in (bar.js lineSeen). */
    line(least) { seen = Math.max(seen, least); },
    /** The start has a list of its programs, and they are made ahead: [seconds that those take which the picture waits for in any case, seconds for all]. null: no such list here. */
    making(seconds, t) {
      if (list?.all > 0 && seconds?.[1] === 0) made = t;
      list = seconds === null ? null : { awaited: seconds[0], all: seconds[1], at: t };
    },
    mark(name, t) { slowWait.mark(name, t); if (STAGES.includes(name) && !reached.has(name)) reached.set(name, t); },
    /** The page draws at the lowest picture level (./quality.js), in a browser that makes graphics programs beside it. */
    slow(on) { lowest = on; },
    /** The way of the first half minute: the second when its turn behind the picture ends, or whether it may still get one (slow-wait.mjs). */
    way(state) { slowWait.way(state); },
    /** The device took `seconds` for the task that builds the world (REFERENCE_PREPARE_S on the reference Mac), or for the map beside the first page (mapReference). */
    prepared(seconds, reference = REFERENCE_PREPARE_S) { if (seconds > 0) { k = clamp(seconds / reference, 0.6, 8); timed = true; slowWait.device(k); } },
    /** The game shows: run to the end in `seconds`. */
    finish(t, seconds = 0.25) {
      if (done === null) { done = t; knots = [[t, shown(t)], [t + seconds, 1]]; }
      return aim(t);
    },
    eta, shown, aim,
    /**
     * Once the game shows: seconds each stage took, for `learned` on the next visit. `own` names the
     * stages whose time is the device's own and not the downloads'. `fast` says the 'world' mark came
     * about when this device alone would reach it: then the first part and the streets are the
     * device's own. The city waits for the street's own files (tiles, cars, people): it is the
     * device's own only if every file of the plan was in when it began. The two stages after it run
     * with every file in hand. The last one waits for the near streets, on this device and its usual line.
     */
    result() {
      if (done === null || !reached.has('world')) return null;
      const fast = timed && reached.get('world') <= FAST_WITHIN * k * ref.first;
      const out = { first: reached.get('world') }, own = fast && !mapDone ? ['first'] : [];
      let from = reached.get('world');
      for (const stage of STAGES.slice(1)) {
        const at = stage === 'shown' ? done : reached.get(stage);
        if (!(at >= from)) return null;
        out[stage] = at - from;
        const filesIn = stage !== 'city' || (allIn !== null && allIn <= from);
        // (what the first page has built, it built with pauses: ./early-game.mjs)
        if (from >= 0 && (stage === 'built' || stage === 'playable' || stage === 'shown' || (fast && filesIn))) own.push(stage);
        from = at;
      }
      return { ...out, fast, own };
    },
    info: (t = done ?? 0) => ({
      got, cpu: +k.toFixed(2), rate: Math.round(speed(t)), best: Math.round(best), done, reached: Object.fromEntries(reached),
      left: rest && { ...rest.now, whole: rest.whole !== null }, making: list && [list.awaited, list.all], link: seen,
    }),
  };
}
