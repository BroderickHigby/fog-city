// The leaderboard hook for the waterfront game. main.js calls attachProfile({ race }) once, only
// with ?board=1 in the page URL, so the board is off by default. With no server the game runs as
// before: the panel says "offline" and race times are kept on this device.
import { boardUrl, createBoardClient, recordLocal } from './api.mjs';
import { createProfilePanel } from './panel.js';
import { createResultsCard } from './results.js';
import { createRaceWatch } from './watch.mjs';

export function attachProfile({ race, pollMs = 250 }) {
  let storage = null;
  try { storage = localStorage; } catch { /* private mode: identity lasts this page only */ }
  const meta = document.querySelector('meta[name="fog-city-board"]')?.getAttribute('content') ?? null;
  const client = createBoardClient({ base: boardUrl(location.search, meta), storage });
  const panel = createProfilePanel({ client });
  const card = createResultsCard();
  const watch = createRaceWatch();
  const runs = new Map(); // raceId -> Promise of the start call

  async function finish({ raceId, courseId, ms }, courseName) {
    const local = recordLocal(storage, courseId, ms);
    const started = await (runs.get(raceId) ?? Promise.resolve({ offline: true }));
    runs.delete(raceId);
    const base = { courseName, timeMs: ms, bestMs: local.best, improved: local.improved };
    if (!started.ok) {
      card.show({ ...base, note: client.off ? 'Saved on this device.' : 'Board offline. Saved on this device.' });
      return;
    }
    const r = await client.finishRun(started.data.runToken, courseId, ms);
    if (r.ok) card.show({ ...base, bestMs: r.data.best.ms, improved: r.data.improved, rank: r.data.rank, of: r.data.of });
    else card.show({ ...base, note: r.offline ? 'Board offline. Saved on this device.' : 'Not counted on the board: ' + r.message });
  }

  const timer = setInterval(() => {
    let info;
    try { info = race.info(); } catch { return; }
    for (const e of watch.update(info)) {
      if (e.type === 'start') runs.set(e.raceId, client.startRun(e.courseId));
      else finish(e, info.course?.name).catch((error) => console.warn('leaderboard:', error));
    }
  }, pollMs);

  return { client, panel, card, stop: () => clearInterval(timer) };
}
