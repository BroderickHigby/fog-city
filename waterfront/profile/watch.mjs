// Turns the race's own read-out (race.info() in waterfront/race/index.js) into two events:
// { type: 'start', raceId, courseId } when a race goes to its grid or countdown, and
// { type: 'finish', raceId, courseId, ms } when the player's car crosses the line.
// The race code is not changed: this only reads what info() already reports.
const STARTED = new Set(['grid', 'countdown', 'racing']);
const TIMED = new Set(['racing', 'banner', 'result']);

export function createRaceWatch() {
  let current = null; // { raceId, courseId, finished }
  return {
    update(info) {
      if (!info) return [];
      const events = [];
      const key = info.raceId ?? info.races;
      if (STARTED.has(info.phase) && (!current || current.raceId !== key)) {
        current = { raceId: key, courseId: info.course?.id ?? 'north', finished: false };
        events.push({ type: 'start', raceId: key, courseId: current.courseId });
      }
      const crossed = info.field?.crossed?.player;
      if (current && !current.finished && current.raceId === key && TIMED.has(info.phase) && Number.isFinite(crossed) && crossed > 0) {
        current.finished = true;
        events.push({ type: 'finish', raceId: key, courseId: current.courseId, ms: Math.round(crossed * 1000) });
      }
      if (info.phase === 'idle') current = null;
      return events;
    },
  };
}

/** 83456 -> "1:23.46" */
export function formatTime(ms) {
  const hundredths = Math.round(ms / 10);
  const m = Math.floor(hundredths / 6000);
  return m + ':' + ((hundredths % 6000) / 100).toFixed(2).padStart(5, '0');
}
