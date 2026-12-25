// The board with the best times of each race: the player's and those of the rivals, each of them really driven on this device.
// Pure: no DOM, no clock.
//
//   board.begin();  board.add(back, [['dax', 101.2], [ME, 102.4]]);  board.rows(back);   // [{ rank, name, seconds, me, fresh }]
import { FIELD, PACK } from '../race/field.mjs';

const KEY = 'fogcity.phone.board', ROWS = 5;
export const ME = 'me';
const NAMES = new Map([[ME, 'You'], ...[...FIELD, ...PACK].map((it) => [it.id, it.name])]);
const driven = ([id, seconds]) => NAMES.has(id) && Number.isFinite(seconds) && seconds > 0;

/** `storage`: localStorage, or null. `piece`: of the street (tour.mjs). `mine`: { there, back }, the player's best times from before there was a board. */
export function createBoard(storage = null, { piece = 'piers', mine = {} } = {}) {
  const read = () => { try { return JSON.parse(storage?.getItem(KEY) ?? 'null') ?? {}; } catch { return {}; /* storage is optional */ } };
  const saved = read()[piece] ?? {}, ways = Object.fromEntries(['there', 'back'].map((way) => {
    const times = new Map(Object.entries(saved[way] ?? {}).filter(driven));
    if (mine[way] > 0) times.set(ME, Math.min(mine[way], times.get(ME) ?? Infinity));
    return [way, times];
  }));
  const fresh = new Set(); // (`way id` of the times that this race brought)
  return {
    /** A race begins: no time is new any more. */
    begin() { fresh.clear(); },
    /** Times of this race, [id, seconds] each. The same ones may come again, with more of them. */
    add(back, times) {
      const way = back ? 'back' : 'there'; let better = false;
      for (const [id, seconds] of times.filter(driven)) if (seconds < (ways[way].get(id) ?? Infinity)) { ways[way].set(id, seconds); fresh.add(`${way} ${id}`); better = true; }
      if (!better) return;
      const kept = Object.fromEntries(Object.entries(ways).map(([name, times]) => [name, Object.fromEntries(times)]));
      try { storage?.setItem(KEY, JSON.stringify({ ...read(), [piece]: kept })); } catch { /* storage is optional */ }
    },
    /** The five best of one way, and the player's own row below them if it is not there. */
    rows(back) {
      const way = back ? 'back' : 'there';
      return [...ways[way]].sort((a, b) => a[1] - b[1])
        .map(([id, seconds], i) => ({ rank: i + 1, name: NAMES.get(id), seconds, me: id === ME, fresh: fresh.has(`${way} ${id}`) }))
        .filter((it) => it.rank <= ROWS || it.me);
    },
  };
}
