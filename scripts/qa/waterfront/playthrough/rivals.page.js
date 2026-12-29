// Who of the rivals stands still in a race: for the scenarios that play a whole race with the field round the player.
// pt.rivals.watch(): from now on every rival is looked at twice a second of the game. pt.rivals.take(): ends that and returns
// [{ name, seconds, at, x, z, spins, hits, resets }], one for each time in which a rival did less than 7 mph for more than 3 seconds
// before its finish: how long, the metre of the course and the place where it stood, and the spins, hits and put-backs in that time.
// Runs in the page before the game, with `pt` in reach (session.mjs addonScript).
/* global pt */
{
  const SLOW = 3, LONG = 3, EVERY = 30;
  let on = false, last = 0, still = new Map(), stood = [];
  const end = (key, tick) => {
    const a = still.get(key);
    still.delete(key);
    if (a && (tick - a.tick) / 60 > LONG) stood.push({ name: a.name, seconds: +((tick - a.tick) / 60).toFixed(1), at: Math.round(a.s), x: a.x, z: a.z, spins: a.now.spins - a.spins, hits: a.now.hits - a.hits, resets: a.now.resets - a.resets });
  };
  const look = () => {
    if (!on) return;
    requestAnimationFrame(look);
    const i = window.__waterfront?.info(), f = i?.race?.field;
    if (!f || i.simTick - last < EVERY) return;
    last = i.simTick;
    for (const c of f.cars) {
      const slow = i.race.phase === 'racing' && c.v < SLOW && f.crossed[c.key] === undefined;
      if (!slow) { end(c.key, i.simTick); continue; }
      if (!still.has(c.key)) still.set(c.key, { ...c, tick: i.simTick });
      still.get(c.key).now = c;
    }
  };
  pt.rivals = {
    watch() { still = new Map(); stood = []; last = 0; if (!on) { on = true; requestAnimationFrame(look); } return true; },
    take() { on = false; const tick = window.__waterfront?.info().simTick ?? 0; for (const key of [...still.keys()]) end(key, tick); return stood; },
  };
}
