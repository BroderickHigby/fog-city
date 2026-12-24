// Live multiplayer: this player's part in the room's race. The room says who is in, where each car
// stands on the grid and when the light goes green; this puts the player's car on its grid slot,
// holds it until the green light, counts its metres along the course, and tells the room when it
// is over the line. Pure: the course, the room's clock and the game's hooks are handed in.
import { advanceProgress, createProgress, crossed, respawnPose, rejoinProgress, respawnSpeed } from '../race/course.mjs';
import { gridSlots } from '../race/field.mjs';
import { shownName } from '../online-safety/hidden.mjs';

/** Sim ticks a second (src/sim/contract.ts DT). */
export const HZ = 60;
export const LIVE = Object.freeze({
  /** On the grid the car says "ready" once the streets round it are built, no sooner than this (ticks) and no later than `readyBy`. */
  settle: 45, readyBy: 15 * HZ,
});
const ON = new Set(['grid', 'countdown', 'racing']);

/**
 * courseOf(id) -> the built course (race/courses.mjs) or null. send(message) -> true when sent.
 * serverNow(): the room's clock (ms). place(pose, course) -> true when the car was put there.
 * release(): the race is over for this player. ready(): the streets round the car are built.
 */
export function createLiveRace({ courseOf, send, serverNow, place, release, ready = () => true, ground = () => 0 }) {
  let me = -1, view = { phase: 'idle' }, mine = null;

  function leave() {
    if (!mine) return;
    mine = null;
    release();
  }
  function begin(m) {
    const course = courseOf(m.course);
    const slots = course ? gridSlots(course, 8) : [];
    const slot = slots[(m.grid?.[me] ?? 0) % Math.max(1, slots.length)];
    const pose = slot && { x: slot.x, z: slot.z, heading: slot.heading, y: ground(slot.x, slot.z) };
    if (!pose || !place(pose, course)) { send({ t: 'race', a: 'quit' }); return; }
    mine = { raceId: m.id, course, slot, pose, onGrid: 0, readySent: false, started: false, ticks: 0, progress: createProgress(slot.s), dist: 0, finishedMs: null, speeds: new Float64Array(HZ) };
  }

  return {
    setMe(slot) { me = slot; },
    /** The room's word on the race (protocol.mjs `race`). */
    onRace(m) {
      view = m;
      if (!ON.has(m.phase) || !m.entrants?.includes(me)) { leave(); return; }
      if (mine?.raceId === m.id) return;
      leave();
      // (a race this page is not on the grid of, such as one found running after a reconnect: not ours)
      if (m.phase !== 'grid') { send({ t: 'race', a: 'quit' }); return; }
      begin(m);
    },
    /** The connection is gone: the race is over for this player. */
    drop() { view = { phase: 'idle' }; leave(); },
    /** Once per sim tick with the player's car. */
    tick(car) {
      const m = mine;
      if (!m) return;
      if (view.phase === 'grid') {
        m.onGrid++;
        if (!m.readySent && ((m.onGrid >= LIVE.settle && ready()) || m.onGrid >= LIVE.readyBy)) m.readySent = send({ t: 'race', a: 'ready' });
        return;
      }
      if (!m.started) {
        // (the green light is a moment on the room's clock, the same moment for every car)
        if (view.phase === 'racing' || (view.phase === 'countdown' && serverNow() >= view.goAt)) m.started = true; else return;
      }
      if (m.finishedMs !== null) return;
      m.ticks++;
      m.speeds[m.ticks % HZ] = car.speed ?? 0;
      const near = m.course.route.nearest(car.x, car.z, m.progress.s);
      m.progress = advanceProgress(m.progress, near, m.course.gates);
      m.dist = near.dist;
      if (crossed(m.progress, m.course.finish, m.course.gates)) {
        m.finishedMs = Math.round(m.ticks / HZ * 1000);
        send({ t: 'race', a: 'finish', ms: m.finishedMs });
      }
    },
    /** The brakes are on: on the grid, until the green light. */
    held: () => Boolean(mine && !mine.started),
    /** In the race from the grid to the line (the R key and the menu ask). */
    racing: () => Boolean(mine && mine.finishedMs === null),
    /** The player's counted metre along the course, for the others' standings; null outside a race. */
    metre: () => (mine?.started ? Math.round(mine.progress.best * 10) / 10 : null),
    /** Seconds to the green light while the room counts down, else null. */
    countdown: () => (mine && !mine.started && view.phase === 'countdown' ? Math.max(0, (view.goAt - serverNow()) / 1000) : null),
    /** The race clock, seconds from the green light. */
    clock: () => (mine?.started ? (mine.finishedMs ?? mine.ticks / HZ * 1000) / 1000 : 0),
    /** R: where to put the car (the grid slot before the start, the course behind the last counted metre after it), or undefined outside a race. */
    reset() {
      const m = mine;
      if (!m || m.finishedMs !== null) return undefined;
      if (!m.started) return { ...m.pose };
      const p = respawnPose(m.course.route, m.progress);
      m.progress = rejoinProgress(m.progress, p);
      return { ...p, y: ground(p.x, p.z), speed: respawnSpeed(m.speeds[(m.ticks + 1) % HZ]) };
    },
    /** Leave the race (the room places this car last). */
    quit() { if (mine) send({ t: 'race', a: 'quit' }); leave(); },
    get view() { return view; },
    get course() { return mine?.course ?? null; },
    get progress() { return mine?.progress ?? null; },
    info: () => ({ phase: view.phase, id: view.id ?? null, course: view.course ?? null, mine: mine && { raceId: mine.raceId, slot: mine.slot.i, started: mine.started, ready: mine.readySent, ticks: mine.ticks,
      best: +mine.progress.best.toFixed(1), gate: mine.progress.gate, dist: +mine.dist.toFixed(1), finish: mine.course.finish, finishedMs: mine.finishedMs } }),
  };
}

/**
 * The name this player sees on a race row the room sent ({ i: slot, name, pid? }): the row's name, or HIDDEN_NAME for a
 * driver the player hid (online-safety/hidden.mjs). The row's pid says who it is. A row without one (a visitor, or an
 * older room server) is the room's player in that slot only while the name is still theirs: a driver who left
 * gives the slot to the next one in, and the time is not the newcomer's.
 */
export function seenName(players, slot, name, pid = null) {
  const p = players?.get(slot);
  return shownName(pid ? { pid, name } : p && p.name === name ? p : { name });
}

/**
 * The order of the race as this player sees it: the cars over the line by their times, then the
 * rest by their counted metres. cars: [{ i, name, metre }] (every entrant, this player too, named as
 * shown); done: the room's [{ i, name, ms, pid? }], named here by seenName with the room's `players`.
 * Returns [{ i, name, ms (null while out), metre, place }].
 */
export function liveStandings(cars, done = [], players = null) {
  const over = new Set(done.map((d) => d.i));
  const out = [...done.map((d) => ({ i: d.i, name: seenName(players, d.i, d.name, d.pid), ms: d.ms, metre: Infinity })),
    ...cars.filter((c) => !over.has(c.i)).sort((a, b) => (b.metre ?? 0) - (a.metre ?? 0)).map((c) => ({ i: c.i, name: c.name, ms: null, metre: c.metre ?? 0 }))];
  out.forEach((row, k) => { row.place = k + 1; });
  return out;
}
