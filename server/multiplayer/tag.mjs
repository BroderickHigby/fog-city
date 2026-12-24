// Tag in a room: one driver is "it" and passes it on by getting close to another. Drivers join and leave as
// they like and nobody is moved to a start line. The room decides who is tagged, from the places the cars
// send anyway. Whoever has been free (in the game and not "it") the longest when the time is up wins.
import { TAG } from '../../waterfront/multiplayer/protocol.mjs';

/** players: the room's Map(slot -> { name, pose }). racing(slot): in the room's race. */
export function createTag({ now, players, broadcast, send, racing }) {
  let game = null, seq = 0;
  // game: { phase: 'wait' | 'on' | 'result', id, by, byPlayer, in: Map(slot -> free ms), it, itAt, until, at (free time counted up to), rows }

  /** A driver as the others see them: the name as it is now (a reported one may have been reset) and the public id. */
  const seen = (p) => ({ name: p?.name ?? '?', ...(p?.pid ? { pid: p.pid } : {}) });
  /** Adds the time since the last count to everyone who is free. */
  function countUp() {
    if (game?.phase !== 'on') return;
    const t = Math.min(now(), game.until), dt = t - game.at;
    game.at = t;
    if (dt > 0) for (const [slot, free] of game.in) if (slot !== game.it) game.in.set(slot, free + dt);
  }
  function view() {
    if (!game) return { t: 'tag', phase: 'idle', now: now() };
    countUp();
    const { phase, id, by, until } = game, from = seen(game.byPlayer);
    const out = { t: 'tag', phase, id, by, byName: from.name, ...(from.pid ? { byPid: from.pid } : {}), until, now: now() };
    if (phase === 'result') return { ...out, rows: game.rows.map(({ i, player, free, place }) => ({ i, ...seen(player), free, place })) };
    return { ...out, in: [...game.in].map(([slot, free]) => [slot, Math.round(free)]), ...(phase === 'on' ? { it: game.it, from: game.itAt + TAG.headStartMs } : {}) };
  }
  const tell = () => broadcast(view());
  const makeIt = (slot) => { game.it = slot; game.itAt = now(); };

  function end() {
    countUp();
    if (game.phase !== 'on') { game = null; tell(); return; }
    const rows = [...game.in].map(([slot, free]) => ({ i: slot, player: players.get(slot), free: Math.round(free) }))
      .sort((a, b) => b.free - a.free).map((row, k) => ({ ...row, place: k + 1 }));
    game = { phase: 'result', id: game.id, by: game.by, byPlayer: game.byPlayer, until: now() + TAG.resultMs, rows };
    tell();
  }
  function join(player) {
    if (racing(player.slot)) { send(player, { t: 'err', code: 'tag', message: 'Finish your race first.' }); return; }
    if (game.in.has(player.slot)) return;
    countUp();
    game.in.set(player.slot, 0);
    if (game.phase === 'wait' && game.in.size >= 2) {
      // (the driver who started it is "it": the others get away first)
      const t = now();
      Object.assign(game, { phase: 'on', at: t, until: t + TAG.playMs });
      makeIt(game.in.has(game.by) ? game.by : [...game.in.keys()][0]);
    }
    tell();
  }

  return {
    get on() { return game !== null; },
    view,
    action(player, a) {
      if (a === 'start') {
        if (!game || game.phase === 'result') {
          if (racing(player.slot)) { join(player); return; }
          game = { phase: 'wait', id: ++seq, by: player.slot, byPlayer: player, in: new Map(), it: null, until: now() + TAG.aloneMs };
        }
        join(player);
      } else if (a === 'join') {
        if (game && game.phase !== 'result') join(player);
      } else if (a === 'leave') this.leave(player.slot);
    },
    /** A driver leaves the game (by choice, for a race, or with the room). */
    leave(slot) {
      if (!game?.in?.has(slot)) return;
      countUp();
      if (game.phase === 'on' && game.in.size <= 2) { end(); return; }
      game.in.delete(slot);
      if (!game.in.size) { game = null; tell(); return; }
      // ("it" left: the driver who has been free the longest takes over)
      if (game.it === slot) makeIt([...game.in].reduce((a, b) => (b[1] > a[1] ? b : a))[0]);
      tell();
    },
    /** A car has moved: does "it" touch someone? */
    moved(slot) {
      if (game?.phase !== 'on' || !game.in.has(slot) || now() < game.itAt + TAG.headStartMs || now() >= game.until) return;
      const it = players.get(game.it)?.pose;
      if (!it) return;
      let best = null;
      for (const other of slot === game.it ? game.in.keys() : [slot]) {
        const p = players.get(other)?.pose;
        if (other === game.it || !p || Math.abs(p[1] - it[1]) > TAG.level) continue;
        const d = Math.hypot(p[0] - it[0], p[2] - it[2]);
        if (d <= TAG.reach && (!best || d < best.d)) best = { slot: other, d };
      }
      if (best) { countUp(); makeIt(best.slot); tell(); }
    },
    tick() {
      if (!game || now() < game.until) return;
      if (game.phase === 'result') { game = null; tell(); } else end();
    },
  };
}
