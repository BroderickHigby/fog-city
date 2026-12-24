// The leaderboard hook for the waterfront game. main.js calls attachProfile({ race }) once.
// A hosted page that names its board (the fog-city-board meta tag) shows it to every player;
// a page on this machine needs ?board=1 (api.mjs boardSetup). With no server the game runs as
// before: the panel says "offline" and race times are kept on this device.
// A player is made on the server only when someone opens the panel or starts a race (or reports a name).
import { boardSetup, createBoardClient, recordLocal } from './api.mjs';
import { registerOnlineService } from '../online-safety/accounts.mjs';
import { needsRules } from '../online-safety/rules.mjs';
import { COURSES } from '../race/courses.mjs';
import { courseRecord } from '../sticky/board.mjs';
import { RUN } from '../sticky/presidio-run.mjs';
import { createProfilePanel } from './panel.js';
import { createResultsCard } from './results.js';
import { createRaceWatch } from './watch.mjs';

export function attachProfile({ race, ghosts = null, pollMs = 250 }) {
  let storage = null;
  try { storage = localStorage; } catch { /* private mode: identity lasts this page only */ }
  const tag = document.querySelector('meta[name="fog-city-board"]');
  const setup = boardSetup(location.search, tag && { url: tag.getAttribute('content'), email: tag.dataset.email }, location.hostname);
  if (!setup.on) return null;
  // (inside the apps, no player is made until the player agrees to the rules for online play: the panel asks)
  const client = createBoardClient({ base: setup.base, storage, waits: () => needsRules() });
  const courses = [{ id: RUN.id, name: RUN.name }, ...COURSES.flatMap(({ id, name }) => {
    const record = courseRecord(id);
    return record.shared ? [{ id: record.id, name }] : [];
  })];
  const panel = createProfilePanel({ client, email: setup.email, courses });
  // ("Delete my online data", the leaderboard's part: the player on the board and what this device keeps of it.
  // The button in this panel and the one in the Multiplayer panel both run it; online-safety/accounts.mjs)
  registerOnlineService('leaderboard', {
    label: 'your leaderboard player (name, times, ghosts, email)',
    async remove() {
      let r = await client.deleteData();
      // (a player the board no longer knows has nothing left there: what this device keeps goes too)
      if (r.status === 401) r = await client.deleteData();
      if (r.offline) return { offline: true };
      if (!r.ok) return { ok: false, message: r.message };
      // (the panel shows "not joined"; a hiccup there does not undo the delete)
      await panel?.refresh().catch((error) => console.warn('leaderboard:', error));
      return { ok: true };
    },
  });
  ghosts?.useBoard(client, panel?.element ?? null);
  const card = createResultsCard();
  const watch = createRaceWatch();
  const runs = new Map(); // raceId -> Promise of the start call

  async function finish({ raceId, ms }, { id: courseId, shared }, info) {
    const local = recordLocal(storage, courseId, ms);
    const base = { courseName: info.course?.name, timeMs: ms, bestMs: local.best, improved: local.improved };
    if (!shared) {
      // The guided finish already shows the local best and pickup instructions.
      if (!info.openingRun) card.show({ ...base, note: 'Local time only. No online ranking.' });
      return;
    }
    const started = await (runs.get(raceId) ?? Promise.resolve({ offline: true }));
    runs.delete(raceId);
    if (!started.ok) {
      card.show({ ...base, note: client.off ? 'Saved on this device.' : 'Board offline. Saved on this device.' });
      return;
    }
    const r = await client.finishRun(started.data.runToken, courseId, ms);
    if (r.ok) {
      // (a new best on the board: its run goes up too, so others can race it as a ghost)
      const run = r.data.improved ? ghosts?.recorded(raceId) : null;
      if (run && run.ms === ms) client.saveGhost(courseId, ms, run.data).catch(() => {});
      card.show({ ...base, bestMs: r.data.best.ms, improved: r.data.improved, rank: r.data.rank, of: r.data.of });
      if (panel?.element.open) void panel.showTop();
    } else card.show({ ...base, note: r.offline ? 'Board offline. Saved on this device.' : 'Not counted on the board: ' + r.message });
  }

  const timer = setInterval(() => {
    let info;
    try { info = race.info(); } catch { return; }
    if (info.phase === 'idle') runs.clear();
    for (const e of watch.update(info)) {
      // (the first race on this device makes the player; "Delete my online data" keeps it off until they join again)
      const record = courseRecord(e.courseId);
      if (e.type === 'start') {
        if (record.shared) runs.set(e.raceId, client.ensurePlayer().then(() => client.startRun(record.id)));
      } else finish(e, record, info).catch((error) => console.warn('leaderboard:', error));
    }
  }, pollMs);

  return { client, panel, card, stop: () => clearInterval(timer) };
}
