// Do the rivals obey the player's laws? One whole seeded race on the real city's course: every rival's
// and the test driver's own speed changes, tick by tick, and any jump in place. Runs in a few seconds a race.
import { DT, G, MPH, velocity } from './rig.mjs';

const part = (list, p) => { list.sort((a, b) => a - b); return list[Math.min(list.length - 1, Math.floor(list.length * p))]; };

/** options as field-race.mjs runFieldRace. Quiet ticks only (no hit within half a second, on the ground). */
export function watchRace(runFieldRace, options) {
  const seen = new Map();
  const result = runFieldRace({ ...options, onTick: ({ rivals, car, tick }) => {
    for (const it of [{ key: 'player', car }, ...rivals.map((r) => ({ key: r.key, car: r.d.car, d: r.d }))]) {
      const c = it.car, w = velocity(c), s = seen.get(it.key) ?? { drive: [], brake: [], turn: [], top: 0, jumps: [], prev: null, quiet: 0 };
      seen.set(it.key, s);
      const p = s.prev;
      if (p) {
        const away = Math.hypot(c.x - p.c.x, c.z - p.c.z), travel = Math.max(Math.hypot(w.x, w.z), Math.hypot(p.w.x, p.w.z)) * DT;
        const hit = c.hits !== p.c.hits || c.sinceContact < 30 || (it.d?.hits ?? 0) !== p.hits;
        s.quiet = hit || c.grounded === false || away > travel + .3 ? 0 : s.quiet + 1;
        if (away > travel + .6) s.jumps.push({ tick, metres: away });
        if (s.quiet > 30) {
          const v = Math.hypot(w.x, w.z), dv = v - Math.hypot(p.w.x, p.w.z);
          s.top = Math.max(s.top, v);
          (dv > 0 ? s.drive : s.brake).push(Math.abs(dv) / DT / G);
          if (v > 5) s.turn.push(Math.abs(p.w.x * w.z - p.w.z * w.x) / v / DT / G);
        }
      }
      s.prev = { c, w, hits: it.d?.hits ?? 0 };
    }
  } });
  const row = (list) => ({ topMph: Math.max(...list.map((s) => s.top)) * MPH, driveG: part(list.flatMap((s) => s.drive), .999), brakeG: part(list.flatMap((s) => s.brake), .999), turnG: part(list.flatMap((s) => s.turn), .999), jumps: list.reduce((n, s) => n + s.jumps.length, 0) });
  const rivals = [...seen].filter(([k]) => k !== 'player').map(([, s]) => s);
  return { player: row([seen.get('player')]), rivals: row(rivals), resets: result.rivals.reduce((n, r) => n + r.resets + r.watch, 0), respawns: result.playerRespawns, jumps: rivals.flatMap((s) => s.jumps) };
}
