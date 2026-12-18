// Race Dax: the forfeit record (race plan 2.7, "Forfeit, safe with several tabs").
// A reload, a closed tab or "Start in another neighborhood" after Go costs the stake.
//  - Accept writes a pending record (stage 'start'). Go moves it to stage 'leg1'.
//  - The tab holds a navigator.locks lock named after the race while the race runs.
//  - On load a pending record counts only when a request with `ifAvailable` gets that lock, so a
//    second tab never books a loss for a race that still runs in the first tab.
//  - Without navigator.locks the record carries a heartbeat; one older than 6 s is a dead race.
//  - A dead 'leg1' record books the stake as a loss under the race's own money id (the wallet
//    ignores a repeated id, so a race that booked its result at the line cannot pay twice).
//    A dead 'start' record (left before Go) costs nothing, as a cancel before Go costs nothing.
// The record lives in the same storage as the wallet (localStorage), under its own key.

export const FORFEIT_KEY = 'fog-city-waterfront.race-pending.v1';
export const HEARTBEAT_MS = 2000;
export const DEAD_MS = 6000;

export function createForfeit({ storage = null, locks = null, now = () => Date.now() } = {}) {
  let mine = null, release = null;
  function readAll() {
    try {
      const value = JSON.parse(storage?.getItem(FORFEIT_KEY) ?? '{}');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch { return {}; }
  }
  function writeAll(all) {
    try {
      if (Object.keys(all).length) storage?.setItem(FORFEIT_KEY, JSON.stringify(all));
      else storage?.removeItem(FORFEIT_KEY);
    } catch { /* Storage is optional: without it there is no forfeit record. */ }
  }
  const put = (record) => { const all = readAll(); all[record.lock] = record; writeAll(all); };
  const drop = (lock) => { const all = readAll(); if (Object.hasOwn(all, lock)) { delete all[lock]; writeAll(all); } };
  const valid = (r) => r && typeof r.lock === 'string' && typeof r.money === 'string' && Number.isSafeInteger(r.stakeCents) && r.stakeCents > 0;

  /** Is the race behind this record dead? Calls `then(dead)` while it holds the race's lock (when locks exist). */
  async function whenDead(record, then) {
    if (locks?.request) {
      try { return await locks.request(record.lock, { ifAvailable: true }, (lock) => then(lock !== null)); }
      catch { return then(false); }
    }
    return then(!(now() - (record.beat ?? 0) < DEAD_MS));
  }

  return {
    /** Accept: a pending record before Go, and the race's lock for as long as this tab runs it. */
    begin({ lock, money, stakeCents }) {
      this.end();
      mine = { lock, money, stakeCents, stage: 'start', beat: now() };
      put(mine);
      if (locks?.request) {
        const held = new Promise((resolve) => { release = resolve; });
        locks.request(lock, () => held).catch(() => {});
      }
    },
    /** Go ('leg1'): from now on leaving the race costs the stake. */
    stage(stage) {
      if (!mine) return;
      mine = { ...mine, stage, beat: now() };
      put(mine);
    },
    /** The heartbeat for a browser without navigator.locks (written every 2 s at most). */
    beat() {
      if (!mine || now() - mine.beat < HEARTBEAT_MS) return;
      mine = { ...mine, beat: now() };
      put(mine);
    },
    /** The race booked its money at the line, or it was cancelled: no record, no lock. With `lock`: only that race's. */
    end(lock) {
      if (lock !== undefined && mine?.lock !== lock) return;
      if (mine) drop(mine.lock);
      mine = null;
      release?.();
      release = null;
    },
    pending: () => mine && { ...mine },
    /**
     * On load: settle every pending record of a dead race. `book(money, deltaCents)` books the
     * loss (it may return a promise). Resolves to the records booked as a loss.
     */
    async recover(book) {
      const lost = [];
      for (const [lock, record] of Object.entries(readAll())) {
        if (mine?.lock === lock) continue;
        if (!valid(record)) { drop(lock); continue; }
        await whenDead(record, async (dead) => {
          if (!dead) return;
          if (record.stage !== 'start') {
            await book(record.money, -record.stakeCents);
            lost.push(record);
          }
          drop(lock);
        });
      }
      return lost;
    },
  };
}
