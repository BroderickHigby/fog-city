// The unexpected-restart report (owner, 2026-12-03: "I switched the time of day and then it crashed": Safari
// had put the game back at the start menu, with no script error to read). A browser that kills a heavy tab
// reloads the page without a word, so the page leaves itself a note: a small record in sessionStorage,
// refreshed every few seconds while the game runs and removed when the page is left the ordinary way
// (pagehide). A record still there when the page starts means the last run ended without leaving: main.js
// reports it once (analytics.mjs, anonymous) with what the game was doing. Pure: storage and clock passed in.

export const CRASH_REPORT = Object.freeze({ key: 'fogcity.run', beatMs: 5000 });

/** The record of a run that never left (and clears it), or null. */
export function takeLastRun(storage, key = CRASH_REPORT.key) {
  try {
    const v = JSON.parse(storage?.getItem?.(key) ?? 'null');
    storage?.removeItem?.(key);
    return v && typeof v === 'object' && Number.isFinite(v.started) && Number.isFinite(v.at) ? v : null;
  } catch { return null; }
}

/** What to report of a run that never left: whole numbers and short ids only, nothing about the player. */
export function restartReport(run) {
  if (!run) return null;
  const s = (ms) => Math.max(0, Math.round(ms / 1000));
  return {
    mode: String(run.mode ?? 'unknown').slice(0, 20), weather: String(run.weather ?? 'unknown').slice(0, 20), quality: String(run.quality ?? 'unknown').slice(0, 20),
    played_s: s(run.at - run.started),
    // (how long before the end the time of day was last changed; null when it never was)
    since_weather_change_s: Number.isFinite(run.weatherAt) ? s(run.at - run.weatherAt) : null,
    weather_changes: Math.max(0, Math.floor(Number(run.weatherChanges) || 0)),
    graphics_lost: Boolean(run.graphicsLost), racing: Boolean(run.racing),
  };
}

/** This run's record: begin(), note(fields) to change what it says, beat() to refresh it, end() when the page is left. */
export function createRunRecord(storage, { key = CRASH_REPORT.key, now = () => Date.now() } = {}) {
  let run = null;
  const write = () => { if (!run || !storage) return false; try { storage?.setItem?.(key, JSON.stringify(run)); return true; } catch { return false; } };
  return {
    begin(fields = {}) { const t = now(); run = { started: t, at: t, weatherChanges: 0, ...fields }; return write(); },
    note(fields) { if (!run) return false; run = { ...run, ...fields, at: now() }; return write(); },
    weatherChanged(weather) { if (!run) return false; const t = now(); run = { ...run, weather, weatherAt: t, weatherChanges: run.weatherChanges + 1, at: t }; return write(); },
    beat(fields = {}) { return this.note(fields); },
    end() { run = null; try { storage?.removeItem?.(key); } catch { /* nothing to remove */ } },
    info: () => (run ? { ...run } : null),
  };
}
