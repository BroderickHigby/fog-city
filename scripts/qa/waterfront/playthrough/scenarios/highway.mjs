// Out of a moving car in the tunnels and on the bridges of the highway (#920). There the city has two heights at one place, the road and the hill over
// it or the street below it, and a rule that asks for "the ground" gets the wrong one: for days a driver who jumped out in a tunnel stood on the
// hill, 17 to 67 feet over the car. The robot jumps out once in every tunnel, on the long bridges and in a street, and reads where the driver is.
// On the bridges it also leaves the car right before it hits the wall, until the empty car has turned over once: then it must stand on the bridge again.
import { StepFailed } from '../session.mjs';
import { HAND } from '../bot-core.mjs';
import { ROAD, lineOf, putAtSpeed } from './car-numbers.mjs';
import { ROOT } from './street-plan.mjs';

const FEET = 3.28084, MPH = 2.23694, STATION_M = 5;
/** What a driver may do, in metres over the road: roll and get up (never higher than a car's roof and a half), and stand on it at the end. */
export const LIMITS = Object.freeze({ highest: 3, lowest: -.6, stands: .6 });

/** The stretches of one kind of the highway's lines ([{ id, at: [[x, z, y, …, kind (8)], …] }]) that are at least `least` metres long: [{ line, from, to }], both ends in stations. */
export function stretches(lines, kind, least) {
  const out = [];
  for (const { id, at } of lines) for (let i = 0, from = -1; i <= at.length; i++) {
    const inside = i < at.length && at[i][8] === kind;
    if (inside && from < 0) from = i;
    if (!inside && from >= 0) { if ((i - from) * STATION_M >= least) out.push({ line: id, from, to: i - 1 }); from = -1; }
  }
  return out;
}

/** What went wrong between the jump and the end: `rows` = [[seconds, metres over the road], …] of the driver on foot, in order. */
export function falls(rows, limits = LIMITS) {
  if (!rows.length) return ['the driver did not come out of the car'];
  const over = rows.map((r) => r[1]), high = Math.max(...over), low = Math.min(...over), end = over.at(-1), out = [], feet = (m) => Math.round(Math.abs(m) * FEET);
  if (Math.abs(end) > limits.stands) out.push(`the driver stands ${feet(end)} feet ${end > 0 ? 'over' : 'under'} the road at the end`);
  if (high > limits.highest) out.push(`the driver was ${feet(high)} feet over the road`);
  if (low < limits.lowest) out.push(`the driver was ${feet(low)} feet under the road`);
  return out;
}

/** What an empty car may do that hit the wall of a bridge: it was on its roof (`over`, radians from upright), and at the end it stands on its wheels (`upright`) on the road (`stands`, metres). */
export const ROOF = Object.freeze({ over: 2, upright: .3, stands: .6, lowest: -.6 });
/** How far a body is from upright, in radians: 0 on its wheels, pi on its roof. `up`: how upright it is, 1 to -1 (the height of its own up direction). */
export const tilt = (up) => Math.acos(Math.max(-1, Math.min(1, up)));
/** What went wrong with it: `rows` = [[seconds, metres over the road, radians from upright], …] of the empty car, in order. `null` when it did not turn over at all. */
export function overturned(rows, limits = ROOF) {
  if (!rows.some((r) => r[2] >= limits.over)) return null;
  const [, end, lean] = rows.at(-1), low = Math.min(...rows.map((r) => r[1])), out = [], feet = (m) => Math.round(Math.abs(m) * FEET);
  if (lean > limits.upright) out.push(`the car does not stand on its wheels at the end (${Math.round(lean * 180 / Math.PI)} degrees)`);
  if (Math.abs(end) > limits.stands) out.push(`the car stands ${feet(end)} feet ${end > 0 ? 'over' : 'under'} the road at the end`);
  if (low < limits.lowest) out.push(`the car was ${feet(low)} feet under the road`);
  return out;
}

/** In the page: where the driver and the car are and how the car lies, in every picture of the game while it is on. */
const install = () => {
  const w = window.__waterfront, N = window.__highway = { rows: [], on: false };
  // (a car that rolls keeps its lean in `tumble.body.q`, waterfront/rollover.mjs; its springs' roll and pitch are 0 meanwhile)
  const up = ({ roll, pitch, tumble }) => { const q = tumble?.body?.q; return q ? 1 - 2 * (q[0] ** 2 + q[2] ** 2) : Math.cos(roll) * Math.cos(pitch); };
  const look = () => { requestAnimationFrame(look); if (!N.on) return; const { onFoot: p, car: c, simTick, suspension } = w.info(); N.rows.push([simTick / 60, p ? [p.x, p.y, p.z] : null, [c.x, c.y, c.z], up(suspension)]); };
  requestAnimationFrame(look);
  return true;
};

export const scenario = {
  id: 'highway-out-of-the-car', task: '#920', title: 'Out of a moving car in every tunnel, on the bridges of the highway and in a street: the driver and the empty car stay on the road',
  minutes: 40, query: { view: 'crissy' },
  async run(s) {
    const { highwayLines, DECK, TUNNEL } = await import(new URL('file://' + ROOT + '/waterfront/highway/index.mjs').href), all = highwayLines(), at = new Map(all.map((l) => [l.id, l.at]));
    const speeds = (process.env.PT_HIGHWAY_MPH ?? '40').split(',').map(Number);
    const open = await s.step('Open the game and press Drive', async () => {
      await s.boot({ view: 'crissy', events: 'off' });
      await s.click('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      await s.goal({ kind: 'idle' });
      await s.eval(install);
      await s.pass(2);
    });
    if (!open.ok) return;
    /** Out of the car at `mph`; `way` = the points ahead, `heights(points)` = metres over the road of each of the points [x, y, z]. */
    const jump = async (name, mph, put, way, heights, offset) => {
      await s.goal({ kind: 'brake' });
      await s.quiet('moved', 4);
      if (!await putAtSpeed(s, () => s.eval((q) => window.__waterfront.placeCar(q.x, q.z, q.heading, q.v, q.y), put))) throw new StepFailed('The game did not take the car there', put);
      await s.goal({ kind: 'points', points: way, top: put.v, offset });
      await s.pass(.7);
      const before = (await s.eval(() => window.__waterfront.info().car)), [car] = await heights([[before.x, before.y, before.z]]);
      if (Math.abs(car) > 1) throw new StepFailed('The car itself is not on the road', { car: before, over: car });
      await s.eval(() => { const N = window.__highway; N.rows = []; N.on = true; window.__pt.setWarp(true, 1 / 30); });
      await s.tap(HAND.door, 6);
      await s.goal({ kind: 'idle' });
      await s.pass(6);
      const seen = await s.eval(() => { const N = window.__highway; N.on = false; window.__pt.setWarp(true, 1 / 10); return N.rows; });
      await s.picture(`${name}-${mph}`);
      const foot = seen.filter((r) => r[1]), over = await heights(foot.map((r) => r[1])), rows = foot.map((r, i) => [+(r[0] - foot[0][0]).toFixed(2), +over[i].toFixed(2)]), wrong = falls(rows), end = seen.at(-1)?.[2];
      const result = { seconds: rows.at(-1)?.[0] ?? 0, highestFeet: rows.length ? +(Math.max(...rows.map((r) => r[1])) * FEET).toFixed(1) : null, standsFeet: rows.length ? +(rows.at(-1)[1] * FEET).toFixed(1) : null, carFeet: end ? +((await heights([end]))[0] * FEET).toFixed(1) : null };
      // (back into the car: the next place takes it with the driver in the seat)
      await s.eval((q) => window.__waterfront.placeCar(q.x, q.z, q.heading, 0, q.y), put);
      await s.pass(1);
      if (wrong.length) throw new StepFailed(wrong.join('; '), { ...result, rows: rows.filter((_, k) => k % 6 === 0).slice(0, 40) });
      return result;
    };
    /** Metres over a line of the highway, for each of the points [x, y, z]. */
    const overLine = (line) => async (points) => points.map(([x, y, z]) => y - line.reduce((best, q) => (Math.hypot(q[0] - x, q[1] - z) < Math.hypot(best[0] - x, best[1] - z) ? q : best))[2]);
    const places = [...stretches(all, TUNNEL, 150).map((p) => ({ ...p, what: 'tunnel' })), ...stretches(all, DECK, 300).map((p) => ({ ...p, what: 'bridge' }))];
    for (const p of places) for (const mph of speeds) await s.step(`Out of the car at ${mph} mph, ${p.what} ${p.line} ${p.from}`, async () => {
      const line = at.get(p.line), k = p.from + Math.floor((p.to - p.from) * .3), a = line[k], b = line[k + 1], heading = Math.atan2(b[0] - a[0], -(b[1] - a[1])), off = Math.min(2, a[4] / 2);
      return jump(`${p.what}-${p.line}-${p.from}`, mph, { x: a[0] + Math.cos(heading) * off, z: a[1] + Math.sin(heading) * off, y: a[2], heading, v: mph / MPH },
        line.slice(k, k + 40).map((q) => [q[0], q[1]]), overLine(line), off);
    });
    // (the street: the straight of the Great Highway where the car robots measure)
    for (const mph of speeds) await s.step(`Out of the car at ${mph} mph, in a street`, async () => {
      const put = { ...lineOf(ROAD, 600, 2), v: mph / MPH }, y = await s.eval((q) => window.__waterfront.surfaceProbe([[q.x, q.z]])[0][0], put);
      // (the probe gives the ground, and how high the tires stand over it)
      return jump('street', mph, { ...put, y }, Array.from({ length: 40 }, (_, n) => lineOf(ROAD, 600 + n * 5)).map((q) => [q.x, q.z]),
        async (points) => (await s.eval((at) => window.__waterfront.surfaceProbe(at), points.map((q) => [q[0], q[2]]))).map((h, i) => points[i][1] - h[0] - h[1]), 2);
    });
    // An empty car on its roof on a bridge. From 60 mph on, a wall met at 45 degrees can turn the car over, but not every time: the bridges take turns, faster and faster,
    // until it has lain on its roof once. The driver leaves it in the moment before the wall.
    await s.step('An empty car that turns over on a bridge stands on its wheels on the bridge again', async () => {
      const tried = [];
      for (const mph of [80, 100, 120]) for (const p of places.filter((q) => q.what === 'bridge')) {
        const line = at.get(p.line), k = p.from + Math.floor((p.to - p.from) * .5), a = line[k], b = line[k + 1], ahead = Math.atan2(b[0] - a[0], -(b[1] - a[1])), left = Math.min(4, a[3] - 2), over = overLine(line);
        const put = { x: a[0] - Math.cos(ahead) * left, z: a[1] - Math.sin(ahead) * left, y: a[2] };
        await s.goal({ kind: 'idle' });
        await s.quiet('moved', 6);
        // (first to the bridge at rest: a far move brings the photo; then at speed, with the door's button in the same moment)
        if (!await putAtSpeed(s, () => s.eval((q) => window.__waterfront.placeCar(q.x, q.z, q.heading, 0, q.y), { ...put, heading: ahead }))) throw new StepFailed('The game did not take the car there', put);
        await s.pass(1);
        await s.eval((q) => { const N = window.__highway; N.rows = []; N.on = true; window.__pt.setWarp(true, 1 / 30); window.__pt.tap(q.door, 6); return window.__waterfront.placeCar(q.x, q.z, q.heading, q.v, q.y); }, { ...put, heading: ahead + Math.PI / 4, v: mph / MPH, door: HAND.door });
        await s.pass(1.2);
        await s.picture(`over-${p.line}-${p.from}-${mph}`);
        await s.pass(11);
        const seen = await s.eval(() => { const N = window.__highway; N.on = false; window.__pt.setWarp(true, 1 / 10); return N.rows; }), high = await over(seen.map((r) => r[2]));
        await s.picture(`after-${p.line}-${p.from}-${mph}`);
        const rows = seen.map((r, i) => [+(r[0] - seen[0][0]).toFixed(2), +high[i].toFixed(2), +tilt(r[3]).toFixed(2)]), wrong = overturned(rows), out = seen.some((r) => r[1]);
        tried.push({ bridge: `${p.line} ${p.from}`, mph, out, mostDegrees: Math.round(Math.max(...rows.map((r) => r[2])) * 180 / Math.PI), endFeet: +(rows.at(-1)[1] * FEET).toFixed(1), endDegrees: Math.round(rows.at(-1)[2] * 180 / Math.PI) });
        await s.eval((q) => window.__waterfront.placeCar(q.x, q.z, q.heading, 0, q.y), { ...put, heading: ahead });
        await s.pass(1);
        if (!out || !wrong) continue; // (the driver was still in it, or it stayed on its wheels: the next one)
        if (wrong.length) throw new StepFailed(wrong.join('; '), { tried, rows: rows.filter((_, i) => i % 10 === 0).slice(0, 50) });
        return { tried };
      }
      throw new StepFailed('The car did not turn over on any bridge, at 80, 100 or 120 mph', { tried });
    });
  },
};
