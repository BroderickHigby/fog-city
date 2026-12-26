// Time trial: between landmarks, along the streets. The race course builder (race/courses.mjs buildCourse)
// joins the road nodes; the gates and the progress are the race's own (race/course.mjs).
// Pure: no DOM, no three.js, no clock.
import { buildCourse } from '../../race/courses.mjs';
import { createProgress, advanceProgress, crossed, wrongWay } from '../../race/course.mjs';
import { clock, makeRun, medalFor, parClock } from './shared.mjs';
import { countdownText, miles } from '../../units.mjs';

const RULES = Object.freeze({ cruise: 21 }); // m/s: par = route length / cruise

/** Trial points from the time: 1,000 at par, more when faster. Par = the route length at RULES.cruise. */
export const trialPar = (length) => Math.round(length / RULES.cruise);
export function trialScore(seconds, par) {
  const score = Math.round(1000 * par / Math.max(1, seconds));
  // Summing frame times can put an exact finish a few picoseconds past par.
  const atPar = Math.abs(seconds - par) < 1e-9;
  return { score, medal: medalFor(atPar ? par : seconds, [par * 1.35, par * 1.15, par], true), detail: clock(seconds) + ' · par ' + parClock(par) };
}

export const trial = Object.freeze({
  id: 'trial', label: 'Time trial', colour: '#62b8ff', glyph: 'T',
  rules: RULES,
  placed: true,
  countsUp: true,
  icon(g) { // a stopwatch
    g.beginPath(); g.arc(0, 0.12, 0.46, 0, Math.PI * 2); g.stroke();
    g.fillRect(-0.12, -0.66, 0.24, 0.2);
    g.beginPath(); g.moveTo(0, 0.12); g.lineTo(0.2, -0.14); g.stroke();
  },
  /**
   * Road `stops` (race/courses.mjs format), and `bounds` [x0, x1, z0, z1] round them where they lie outside
   * COURSE_RULES.bounds (../areas/README.md). With `env.roads`: the course, its par and the start on its line.
   */
  resolve(c, { roads = null } = {}) {
    if (!roads) return { ...c }; // (no streets to build on: the start comes with the course)
    const course = buildCourse(roads, { id: c.id, name: c.name, stops: c.stops, start: 15, runOut: 20, bounds: c.bounds });
    return { ...c, course, par: trialPar(course.length), start: { x: course.startPose.x, z: course.startPose.z, heading: course.startPose.heading } };
  },
  goal: (c) => `Par ${parClock(c.par)} · ${miles(c.course.length)} mi`,
  task: () => 'Race to the finish!',
  /** `extra.course`: the course to run (the challenge's own when left out). */
  createRun(ch, extra = {}) {
    const c = extra.course ?? ch.course, par = ch.par;
    return makeRun({ progress: createProgress(c.start) }, (s, st, events, hud) => {
      const car = s.car;
      const near = c.route.nearest(car.x, car.z);
      st.progress = advanceProgress(st.progress, near, c.gates);
      if (crossed(st.progress, c.finish, c.gates)) return { status: 'done', result: { ...trialScore(s.t, par), seconds: s.t }, hud: st.hud, events };
      if (s.t > par * 3) return { status: 'failed', reason: 'Out of time.', hud: st.hud, events };
      const ahead = c.route.at(Math.min(c.finish, st.progress.best + 45));
      const left = Math.max(0, c.finish - st.progress.best), toGo = countdownText(left) + ' to go';
      hud({ clock: s.t, progress: 1 - left / c.length, target: { x: ahead.x, z: ahead.z, label: toGo, way: true },
        lines: [wrongWay(st.progress) ? 'Wrong way!' : near.dist > 25 ? 'Back to the route' : 'Par ' + parClock(par)] });
    });
  },
});
