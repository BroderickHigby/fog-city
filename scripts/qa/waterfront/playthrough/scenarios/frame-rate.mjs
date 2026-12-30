// Frames a second on six rides, with the real clock and every picture drawn: in one page the first drive while the rest of the city still
// arrives, three streets by car and a run along the wharf, and in a new page a race with the full field. For a real computer:
// frame-pair.mjs plays it in two built games in turn and compares them. It is not in the nightly run (on request only).
// The bot drives as a player does, so the traffic is not the same twice: compare two plays of one build before two builds.
// PT_FRAMES_OUT: the file for every frame's time, written after each ride. PT_FRAMES_SECONDS (60), PT_FRAMES_QUALITY (high),
// PT_FRAMES_RIDES (all six, as first,race), PT_FRAMES_RATIO (the game's own choice): how many pixels the game draws for one of the page's.
import { writeFileSync } from 'node:fs';
import { StepFailed } from '../session.mjs';
import { RIDES, STOP_MS, errorLines, rideNumbers } from '../../frame-pair.mjs';
import { densify, loadRoads, planRoute, streetGraph } from './street-plan.mjs';
import { getOut } from './on-foot.mjs';
import { putAtSpeed } from './car-numbers.mjs';
import { pickCourse } from './races.mjs';

const TOP = 15, LANE = 2.4; // (m/s, 34 mph, and metres right of a street's middle: the bot keeps to both)
/** The streets by car: the car's first place and way, and the end. */
export const STREETS = Object.freeze({
  first: { from: null, to: { x: -1420, z: -1370 } }, // (from where the drive starts, at the Ferry Building)
  bay: { from: { x: -1184, z: -1213, heading: -1.75 }, to: { x: -3700, z: -806 } },
  marina: { from: { x: -3790, z: -1214, heading: -1.66 }, to: { x: -5195, z: -991, heading: -1.41 } },
  sunset: { from: { x: -5735, z: 3456, heading: -1.62 }, to: { x: -7820, z: 3571 } },
});
/** The run on foot: along Jefferson Street, on its south sidewalk, to the far end and back until the time is over. */
const WHARF = Object.freeze({ car: { x: -1952, z: -1410, heading: -1.72 }, ends: [{ x: -2380, z: -1333 }, { x: -1975, z: -1404 }] });

let graph = null;
/** The points of a street ride. Without a page, so a test can ask for them. */
export async function streetOf({ from, to }) {
  graph ??= streetGraph(await loadRoads(), (e) => !['footway', 'path', 'service'].includes(e.kind));
  const way = planRoute(graph, from, to);
  if (!way) throw new StepFailed('No street leads there', { from, to });
  return densify(way.points);
}
/** In the right lane at the first of the points, the nose along them. */
export function laneStart(points) {
  const [a] = points, b = points.find((p) => Math.hypot(p[0] - a[0], p[1] - a[1]) > 8) ?? points.at(-1), heading = Math.atan2(b[0] - a[0], a[1] - b[1]);
  return { x: a[0] + LANE * Math.cos(heading), z: a[1] + LANE * Math.sin(heading), heading };
}
/** The car at another place. (its old way ends first: the bot would press R for it, far from its points) */
async function carTo(s, p) {
  await s.goal({ kind: 'brake' });
  await s.quiet('moved', 5);
  if (!await putAtSpeed(s, () => s.eval((q) => window.__waterfront.placeCar(q.x, q.z, q.heading, 0), p))) throw new StepFailed('The game did not take the car there', p);
}

export const scenarios = [{
  id: 'frame-rate', title: 'Frames a second on six rides, with the real clock', task: '#417', onRequest: true, minutes: 30,
  page: [new URL('../on-foot.page.js', import.meta.url), new URL('./races.page.js', import.meta.url), new URL('../frame-rate.page.js', import.meta.url)],
  async run(s) {
    const seconds = Number(process.env.PT_FRAMES_SECONDS ?? 60), wanted = process.env.PT_FRAMES_RIDES?.split(',') ?? RIDES.map(([id]) => id), ratio = process.env.PT_FRAMES_RATIO, out = { revision: null, drawn: null, rides: [], failed: [] };
    const save = () => { if (process.env.PT_FRAMES_OUT) writeFileSync(process.env.PT_FRAMES_OUT, JSON.stringify({ ...out, errors: errorLines(s.errors) })); };
    /** A step, and whether it went well. The file names the ones that failed. */
    const step = async (name, fn) => { const { ok } = await s.step(name, fn); if (!ok) { out.failed.push(name); save(); } return ok; };
    /** One ride: `begin` brings the car or the walker there and gives the goal; then `seconds` seconds are counted, and how far it went.
     *  turn(v): the next goal, for a way that is shorter than the ride. */
    const ride = async (id, begin, turn = () => null) => {
      if (!wanted.includes(id)) return;
      const name = RIDES.find((r) => r[0] === id)[1];
      await step(name, async () => {
        const more = await begin();
        await s.eval((stop) => window.__pt.meter.start(stop), STOP_MS);
        const end = Date.now() + seconds * 1000;
        let at = null, way = 0, next = null;
        const look = (v) => {
          const p = v.onFoot ?? v.car;
          if (at) way += Math.hypot(p.x - at.x, p.z - at.z);
          at = { x: p.x, z: p.z };
          next = turn(v);
          return next !== null || Date.now() >= end;
        };
        while (Date.now() < end) {
          await s.until(`${seconds} seconds of the ride`, look, { sim: seconds * 4 + 60, wall: seconds + 120, every: 2000 });
          if (next && Date.now() < end) await s.goal(next);
        }
        const got = await s.eval(() => window.__pt.meter.stop());
        out.rides.push({ id, name, way: Math.round(way), ...got });
        save();
        const n = rideNumbers(got.times);
        return { ...more, meters: Math.round(way), fps: +n.fps.toFixed(1), lost: +n.lost.toFixed(2), median: n.median, p95: n.p95, worst: n.worst, jerks: n.jerks, stops: got.stops };
      });
    };
    const along = async (points) => { await s.goal({ kind: 'points', points, top: TOP, offset: LANE }); return { points: points.length }; };
    const toStreet = (id) => async () => {
      const points = await streetOf(STREETS[id]), at = laneStart(points);
      await carTo(s, at);
      const more = await along(points);
      await s.pass(5); // (the street's own models come in, and the car gets up to its speed)
      return more;
    };

    s.o.findingPictures = s.o.coveredPictures = 0; // (a picture holds the page: it would count as a stop)
    const query = { view: 'ferry', quality: process.env.PT_FRAMES_QUALITY ?? 'high', raceCars: '24', ...(ratio ? { pixelRatio: ratio } : {}) };
    const drive = async () => {
      out.revision = s.revision;
      await s.warp(false);
      await s.click('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 30, wall: 90 });
      out.drawn = await s.eval(() => { const c = document.querySelector('#world canvas'); return c ? `${c.width} x ${c.height}` : null; });
      return { bootSeconds: s.bootSeconds, revision: s.revision, drawn: out.drawn };
    };
    // (a start that fails, or a city that is not whole, would be measured as if it were the ride: no ride then)
    if (!await step('Open the game and press Drive, with the real clock', async () => { await s.boot(query); return drive(); })) return;
    await ride('first', async () => { const { x, z, heading } = (await s.view()).car; return along(await streetOf({ from: { x, z, heading }, to: STREETS.first.to })); });
    const whole = await step('The rest of the city', async () => {
      await s.goal({ kind: 'brake' });
      const v = await s.until('the whole city', (v) => v.cityLoad.settled && v.extra.wholeCity, { sim: 600, wall: 300 });
      return { tiles: v.cityLoad.tiles };
    });
    if (!whole) return;
    for (const id of ['bay', 'marina', 'sunset']) await ride(id, toStreet(id));
    const run = (to) => ({ kind: 'walk', to, run: true, within: 3 });
    let leg = 0;
    await ride('wharf', async () => {
      await carTo(s, WHARF.car);
      await s.pass(3);
      const got = await getOut(s);
      await s.goal(run(WHARF.ends[0]));
      return got;
    }, (v) => (v.onFoot && Math.hypot(v.onFoot.x - WHARF.ends[leg % 2].x, v.onFoot.z - WHARF.ends[leg % 2].z) < 6 ? run(WHARF.ends[++leg % 2]) : null));
    if (wanted.includes('race')) {
      // (a new page: after five places the first one holds half the city, and a race is mostly the first thing of a visit)
      if (!await step('A new page for the race', async () => { await s.reload(query); return drive(); })) return;
      await pickCourse(s, 'north');
      await ride('race', async () => {
        await s.goal({ kind: 'race', launch: true });
        await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 120 });
        return { cars: await s.eval(() => window.__waterfront.info().race.field.size) };
      });
    }
    save();
  },
}];
