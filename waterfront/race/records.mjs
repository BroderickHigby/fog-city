// The player's own race records and the way up the ladder: per course the best time and the best place,
// kept in this browser. The course list shows them, the result card compares the race just driven with them
// and offers the next course to race. Pure apart from the storage object handed in: no three.js, no DOM.
//
// A rival's rematch and a race the player did not finish keep no record. The opening race keeps one under its
// own course id ('opening'). The race's money
// is not here (settle.mjs), and nothing here changes a race.
import { ladderOf } from './ladder.mjs';

export const RECORDS_KEY = 'fog-city-race-records.v1';
/** A podium place goes on to the next level; a place below it races the level again (ladder.mjs: 4th or worse pays). */
export const PODIUM = 3;

const isRecord = (r) => Boolean(r) && Number.isFinite(r.seconds) && r.seconds > 0 && Number.isInteger(r.place) && r.place >= 1;

/** The records of this browser. With no storage (a private window) they last for the page. */
export function createRaceRecords(storage = null) {
  let courses = {};
  try {
    const kept = JSON.parse(storage?.getItem(RECORDS_KEY) ?? 'null')?.courses;
    if (kept && typeof kept === 'object') courses = Object.fromEntries(Object.entries(kept).filter(([, r]) => isRecord(r)));
  } catch { /* a broken record starts again */ }
  return {
    /** { seconds, place, races } or null */
    get: (id) => (Object.hasOwn(courses, id) ? { ...courses[id] } : null),
    all: () => ({ ...courses }),
    /** Counts a finished race. Returns { seconds, place, before (the record it met, or null) }. */
    finished(id, { seconds, place }) {
      if (!isRecord({ seconds, place })) return null;
      const before = this.get(id);
      courses = { ...courses, [id]: {
        seconds: Math.min(seconds, before?.seconds ?? Infinity),
        place: Math.min(place, before?.place ?? Infinity),
        races: (before?.races ?? 0) + 1,
      } };
      try { storage?.setItem(RECORDS_KEY, JSON.stringify({ courses })); } catch { /* full or blocked: keep it in memory */ }
      return { seconds, place, before };
    },
  };
}

/** The result card's "Best time" row for what finished() returned: none for a race with no record. */
export function bestRows(done, clock) {
  if (!done) return [];
  const { seconds, before } = done;
  if (!before) return [['Best time', 'First finish']];
  const by = before.seconds - seconds;
  return [['Best time', by > 0 ? 'New best by ' + by.toFixed(1) + ' s' : clock(before.seconds) + ' (+' + (-by).toFixed(1) + ' s)']];
}

/** The course list's line for a course: "Your best 1:19.7 · 2nd", or '' before the first finish. */
export const bestLine = (record, clock, ordinal) => (record ? 'Your best ' + clock(record.seconds) + ' · ' + ordinal(record.place) : '');

/** { won, of }: the ladder courses the player has come first on. */
export function ladderWins(courses, records) {
  const ladder = ladderOf(courses);
  return { won: ladder.filter((c) => records.get(c.id)?.place === 1).length, of: ladder.length };
}

/**
 * The course the result card offers after a race on `course` that ended at `place`: the next level up after a
 * podium place. Null off the ladder, below the podium (the Rematch button races the same course) and
 * at the top.
 */
export function nextUp(courses, course, place) {
  if (!(course?.level >= 1) || !(place >= 1 && place <= PODIUM)) return null;
  return ladderOf(courses).find((c) => c.level > course.level) ?? null;
}
