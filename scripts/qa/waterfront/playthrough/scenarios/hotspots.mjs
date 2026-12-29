// Places where the bots (and the game's own Ride along driver) got stuck, played again so a fix stays fixed.
// Each one is a fare shift from a start of the menu, as a player plays it, up to the fare whose way goes
// through the place. The run fails when the car is stuck, R is pressed, or the game rescues its driver
// within `place.r` metres of the place, and when no fare goes near the place any more (the scenario then
// tests nothing: move it to a fare that does).
import { StepFailed } from '../session.mjs';
import { driveFare } from './fares.mjs';

const HOTSPOTS = [
  {
    // Fare 3 from Columbus Avenue picked up on Taylor St 15 m past the right turn from Broadway, beside the
    // parked row: every bot cut the corner into the row (Dec 13 and 14: seeds 1, 2, 3) and Ride along was
    // rescued there. The fix (journey.mjs guidedCurb): a stop needs a straight run-in of CLEARWAY_BEFORE_M.
    id: 'hotspot-nob-hill', title: 'Nob Hill: Taylor St just past Broadway (fare 3 from Columbus Avenue)',
    start: 'north-beach', fares: 3, place: { x: -1746, z: -185, r: 25, name: 'Taylor St at Broadway' },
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
      // (the stops the bot was sent to: a pickup and a drop-off for each fare)
      const stops = [], drive = s.drive.bind(s);
      let fare = 0;
      s.drive = (what, goal, ...rest) => { if (goal?.stop) stops.push({ fare, x: +goal.stop.x.toFixed(1), z: +goal.stop.z.toFixed(1) }); return drive(what, goal, ...rest); };
      for (fare = 1; fare <= h.fares; fare++) if (!await driveFare(s, fare)) break;
      s.drive = drive;
      await s.step(`No car stuck at ${h.place.name}`, async () => {
        await s.goal({ kind: 'brake' });
        const bad = s.findings.filter((f) => BAD.has(f.type) && near(f, h.place));
        if (bad.length) throw new StepFailed(`${bad.length} findings at ${h.place.name}: ${[...new Set(bad.map((f) => f.type))].join(', ')}`, { findings: bad.map(({ type, x, z, step }) => ({ type, x, z, step })) });
        // (the fare's way must still go by the place, or this run proves nothing)
        const passed = stops.some((p) => near(p, h.place, h.place.r + 60));
        if (!passed) throw new StepFailed(`No fare of the first ${h.fares} stops within ${h.place.r + 60} m of ${h.place.name}: the scenario no longer drives through it`, { stops });
        return { stops: stops.filter((p) => near(p, h.place, h.place.r + 60)) };
      });
    },
  };
}

export const scenarios = HOTSPOTS.map(scenarioFor);
