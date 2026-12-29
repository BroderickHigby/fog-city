// Places where the bots (and the game's own Ride along driver) got stuck, played again so a fix stays fixed.
// Each one starts at a place of the menu. The bot drives to the hotspot the way it got stuck there (`way`), stops where it stopped then,
// and plays a fare shift from there. The run fails when the car is stuck, R is pressed, or the game rescues its driver within `place.r`
// metres of the place. (Until Dec 2026 a fare of the shift went through the place. Rides are shorter now, and none did any more.)
import { StepFailed } from '../session.mjs';
import { driveFare } from './fares.mjs';
import { densify, loadRoads, planRoute, streetGraph } from './street-plan.mjs';
import { isDispatchStreet } from '../../../../../waterfront/city-dispatch.mjs';

const HOTSPOTS = [
  {
    // Fare 3 from Columbus Avenue picked up on Taylor St 15 m past the right turn from Broadway, beside the
    // parked row: every bot cut the corner into the row (Dec 13 and 14: seeds 1, 2, 3) and Ride along was
    // rescued there. The fix (journey.mjs guidedCurb): a stop needs a straight run-in of CLEARWAY_BEFORE_M.
    id: 'hotspot-nob-hill', title: 'Nob Hill: right from Broadway into Taylor St, a stop just past the corner, then three fares',
    start: 'north-beach', fares: 3, place: { x: -1746, z: -185, r: 25, name: 'Taylor St at Broadway' },
    way: { words: 'up Broadway and right into Taylor St', over: 'c3160000:f', dir: 'c12449000:f', metres: 14 },
  },
];
const BAD = new Set(['stuck', 'reset-pressed', 'softlock', 'moved']);
const near = (p, place, r = place.r) => Math.hypot(p.x - place.x, p.z - place.z) < r;

function scenarioFor(h) {
  return {
    id: h.id,
    title: h.title,
    query: { view: h.start },
    minutes: 25,
    async run(s) {
      const open = await s.step('Open the game and press Drive', async () => {
        const v = await s.boot({ view: h.start });
        if (v.mode === 'intro') await s.click('#drive');
        await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
        return { bootSeconds: s.bootSeconds };
      });
      if (!open.ok) return;
      const there = await s.step(`Drive ${h.way.words}, and stop just past the corner`, async () => {
        const c = s.last.car, way = planRoute(streetGraph(await loadRoads(), isDispatchStreet), { x: c.x, z: c.z, heading: c.heading }, { dir: h.way.dir, metres: h.way.metres });
        if (!way?.dirs.includes(h.way.over)) throw new StepFailed(`The way to ${h.place.name} does not come round that corner any more: the scenario tests something else`, { way: way?.dirs });
        const points = densify([[c.x, c.z], ...way.points]), [end, before] = [points.at(-1), points.at(-2)];
        const stop = { x: end[0], z: end[1], heading: Math.atan2(end[0] - before[0], before[1] - end[1]) }, left = (v) => Math.hypot(v.car.x - stop.x, v.car.z - stop.z);
        if (!near(stop, h.place)) throw new StepFailed(`The stop is ${Math.round(Math.hypot(stop.x - h.place.x, stop.z - h.place.z))} m from ${h.place.name}`, { stop });
        await s.drive('the stop past the corner', { kind: 'points', points, stop }, (v) => left(v) < 8 && Math.abs(v.car.speed) < .5, { sim: 240, stall: 90, progress: (v) => -left(v) });
        await s.picture('at-the-corner');
        return { metres: way.metres, off: +left(s.last).toFixed(1) };
      });
      if (!there.ok) return;
      for (let fare = 1; fare <= h.fares; fare++) if (!await driveFare(s, fare)) break;
      await s.step(`No car stuck at ${h.place.name}`, async () => {
        await s.goal({ kind: 'brake' });
        const bad = s.findings.filter((f) => BAD.has(f.type) && near(f, h.place));
        if (bad.length) throw new StepFailed(`${bad.length} findings at ${h.place.name}: ${[...new Set(bad.map((f) => f.type))].join(', ')}`, { findings: bad.map(({ type, x, z, step }) => ({ type, x, z, step })) });
        return { findings: 0 };
      });
    },
  };
}

export const scenarios = HOTSPOTS.map(scenarioFor);
