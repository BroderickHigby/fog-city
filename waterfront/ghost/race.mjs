// Ghost races: one ghost through one race. Each sim tick it reads the race's clock, records the
// player's run and, at the line, keeps it when it is the player's best on this device. Each drawn
// frame it places the ghost car where that run was at this moment of the race, and says how far
// ahead or behind the player is. No three.js and no DOM here: the view, the HUD line and the
// board are handed in, so node tests drive a whole race.
import { decodeGhost, ghostGap, ghostPoseAt } from './codec.mjs';
import { HZ, createGhostRecorder } from './run.mjs';
import { formatTime } from '../profile/watch.mjs';
import { courseRecord } from '../sticky/board.mjs';
import { shownName } from '../online-safety/hidden.mjs';

const WAITING = new Set(['grid', 'countdown']);

/**
 * race: { clock() -> { phase, raceId, courseId, ticks, crossed } } (waterfront/race/index.js).
 * shelf: createGhostShelf(). view: { load(), setLabel(text), update(pose, viewer), hide() }.
 * line: { show(text, tone), hide() } (tone: 'ahead' | 'behind' | null). board: () => the
 * leaderboard client or null ({ ghost(courseId, who) }).
 */
export function createGhostRace({ race, shelf, view, line, board = () => null }) {
  let current = null; // { raceId, courseId, recorder, ghost, name, ms, own, cursor, gap, run, finished }
  const pose = {};

  function show(c, found, own) {
    if (current !== c || !found) return false;
    const ghost = decodeGhost(found.data);
    if (!ghost) return false;
    // (a driver the player hid races as a nameless ghost: online-safety/hidden.mjs)
    Object.assign(c, { ghost, name: own ? 'Your best' : shownName({ name: found.name }), ms: found.ms, own, cursor: { i: 0 }, gap: null });
    view.setLabel(c.name + ' · ' + formatTime(c.ms));
    view.load();
    return true;
  }

  async function choose(c) {
    const choice = shelf.choice;
    if (choice === 'off') return;
    const record = courseRecord(c.courseId);
    const mine = shelf.best(record.id);
    const client = record.shared ? board() : null;
    if (choice !== 'best' && client?.ghost) {
      const r = await client.ghost(record.id, choice);
      // (the board's own answer for this player is their run: it reads "Your best")
      if (r.ok && r.data.ghost && show(c, r.data.ghost, Boolean(r.data.ghost.me))) return;
    }
    show(c, mine, true);
  }

  function begin(clock) {
    current = { raceId: clock.raceId, courseId: clock.courseId, recorder: createGhostRecorder(), ghost: null, run: null, finished: false };
    view.hide(); line.hide();
    choose(current).catch((error) => console.warn('ghost:', error));
  }

  return {
    /** Once per sim tick, after the race's own tick. `car`: the player's car ({ x, y, z, heading }). */
    tick(car) {
      const clock = race.clock();
      if (clock.phase === 'idle' || clock.phase === 'offered') { if (current) { current = null; view.hide(); line.hide(); } return; }
      if (!current || current.raceId !== clock.raceId) {
        if (!WAITING.has(clock.phase) && clock.phase !== 'racing') return;
        begin(clock);
      }
      const c = current;
      if (c.finished) return;
      if (clock.crossed === null) {
        if (clock.phase !== 'racing') return;
        c.recorder.tick(clock.ticks, car);
        if (c.ghost && clock.ticks % 6 === 0) c.gap = ghostGap(c.ghost, c.cursor, car.x, car.z, clock.ticks / HZ);
        return;
      }
      // (over the line: the race leaves 'racing' on that same tick, so the run ends on the sample before it)
      if (clock.phase === 'grid' || clock.phase === 'countdown') return;
      c.finished = true;
      // (the time as the leaderboard reads it: hundredths of a second, waterfront/profile/watch.mjs)
      const ms = Math.round(+clock.crossed.toFixed(2) * 1000);
      const data = c.recorder.finish(ms);
      c.run = data && { ms, data };
      if (data) shelf.keep(courseRecord(c.courseId).id, ms, data);
    },
    /** Once per drawn frame. alpha: the part of a sim tick since the last one; viewer: { x, z }. */
    frame(alpha, viewer) {
      const c = current;
      if (!c?.ghost) return;
      const clock = race.clock();
      const waiting = WAITING.has(clock.phase);
      if (!waiting && clock.phase !== 'racing') { view.hide(); line.hide(); return; }
      const seconds = waiting ? 0 : (clock.ticks + alpha) / HZ;
      ghostPoseAt(c.ghost, seconds, pose);
      // (past its last sample the ghost is home: it leaves the street)
      if (pose.done && !waiting) view.hide(); else view.update(pose, viewer);
      if (waiting || c.finished) line.show('Ghost: ' + c.name + ' ' + formatTime(c.ms), null);
      else if (c.gap === null) line.show('Ghost: ' + c.name, null);
      else line.show('Ghost ' + (c.gap > 0 ? '+' : '−') + Math.abs(c.gap).toFixed(1) + ' s', c.gap > 0 ? 'behind' : 'ahead');
    },
    /** The player's packed run of this race once they are over the line: { ms, data }, or null. */
    recorded: (raceId) => (current && current.raceId === raceId ? current.run : null),
    info: () => (current ? { raceId: current.raceId, courseId: current.courseId, ghost: current.ghost ? { name: current.name, ms: current.ms, own: current.own, samples: current.ghost.count } : null,
      gap: current.gap ?? null, recording: current.recorder.count, run: current.run && { ms: current.run.ms, chars: current.run.data.length } } : null),
  };
}
