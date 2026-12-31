// The ten-minute route's second game: the getaway (owner, 2026-12-24: "dropping off passengers seems more like work than an
// actual fun game", "the second thing I should do should be like one of the fun examples"). It starts right where the opening
// race ends, at whatever speed the car has. The mission itself is waterfront/missions; this file asks for it and turns its
// end into the route's one result: the race, the getaway, three stars, the best time from this start.
// Pure apart from the one call in playSecond.
import { createRun } from './presidio-run.mjs';

export const SECOND = Object.freeze({ id: 'getaway', name: 'Getaway' });

/** This device's best time is kept for each opening race: the six are not the same length. */
export const bestKey = (start) => 'fogcity.openingRun.v2:' + start;

/**
 * The race's result comes when its place has had the screen: has the player gone on by then, with a ride or another race? A ride that is
 * over stays the game's last one (phase 'complete') and is none: with it, a second opening race showed no result and never came to the
 * board.
 */
export const wentOn = (fare, racePhase) => (Boolean(fare) && fare.phase !== 'complete') || ['grid', 'countdown', 'racing'].includes(racePhase);

/** Starts the getaway here and now. False (the player drives on, free) when the missions are not there or can't start. */
export function playSecond(missions, retry = false) {
  try { return missions?.play?.(SECOND.id, retry ? { from: 'loop', retry: true } : { from: 'loop' }) === true; }
  catch { return false; }
}

/** The getaway's end `e` ({ type, id, from, stars, cents, seconds }) in a run that waits for it; any other event changes nothing. */
export function secondDone(run, e) {
  if (run.phase !== 'mission' || !run.race || e?.id !== SECOND.id || e.from !== 'loop') return run;
  // (the player left it: that is fine, there is no card)
  if (e.type === 'cancel') return createRun();
  if (e.type !== 'finish' && e.type !== 'fail') return run;
  const won = e.type === 'finish';
  const mission = { won, stars: won ? e.stars ?? 0 : 0, cents: e.cents ?? 0, seconds: e.seconds ?? 0 };
  const seconds = run.race.seconds + mission.seconds;
  const stars = [
    { id: 'podium', got: run.race.place <= 3, text: 'Race: top three', next: 'Next star: top three in the race' },
    { id: 'away', got: won, text: 'Getaway: away', next: 'Next star: get away' },
    { id: 'clean', got: mission.stars >= 3, text: 'Getaway: 3 stars', next: 'Next star: a getaway with 3 stars' },
  ];
  return { ...run, phase: 'done', mission, result: { won, seconds, ms: Math.round(seconds * 1000), cents: (run.race.cents ?? 0) + mission.cents, stars,
    starCount: stars.filter((s) => s.got).length, next: stars.find((s) => !s.got)?.next ?? null } };
}
