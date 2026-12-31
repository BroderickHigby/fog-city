// Something new in the street every minute of a free drive (#559, waterfront/street-events): robots to bowl over, a row of robots for high fives, giant balls on a hill,
// a money van, a race from a light, a loose unicorn, judges for a jump. All seven were finished on 2026-12-25, and a join lost the one line that switches them on: for five
// days nobody saw them, and no test said so. So one robot drives from sight to sight and notes what a player would react to, and another one takes riders: with a rider
// aboard, on foot, in a race and in a mission none may come.
import { StepFailed } from '../session.mjs';
import { ROOT, densify, loadRoads, planRoute, streetGraph } from './street-plan.mjs';
import { bookFare, dropOff, pickUp } from './fares.mjs';
import { getOut } from './on-foot.mjs';

const page = [new URL('../words.page.js', import.meta.url), new URL('../on-foot.page.js', import.meta.url), new URL('./surprises.page.js', import.meta.url)];
/** From one to the next for as long as the drive goes on: flat streets and hills, wide ones and narrow ones (playground/directions.mjs PLACES). */
const SIGHTS = ['fishermans-wharf', 'union-square', 'city-hall', 'the-castro', 'haight-ashbury', 'painted-ladies', 'chinatown', 'oracle-park', 'ferry-building', 'mission-dolores'];
const MPH = 2.237;

export const middle = (list) => (list.length ? [...list].sort((a, b) => a - b)[list.length >> 1] : null);

/** The seconds without anything new, from the end of one thing to the beginning of the next one, from second 0 to `end`. `things`: [{ began, over }], in any order. */
export function waits(things, end) {
  const out = [];
  let till = 0;
  for (const { began, over } of [...things].sort((a, b) => a.began - b.began)) {
    if (began > till) out.push(+(began - till).toFixed(1));
    till = Math.max(till, over ?? end);
  }
  if (end > till) out.push(+(end - till).toFixed(1));
  return out;
}

/** What is wrong with a free drive, by the tests on the issue. `rows`, `others` and `rests` as surprises.page.js leaves them, with seconds from the start of the drive.
 *  (A quiet minute, after a challenge for example, is no wait: nothing may start in it.) */
export function driveFaults({ rows, others, rests = [], end }) {
  const bad = [], gaps = waits([...rows, ...others, ...rests], end), long = Math.max(0, ...gaps), usual = middle(gaps) ?? end;
  if (!rows.length) bad.push('no surprise came in the street');
  if (long > 60) bad.push(`the longest wait for something new was ${long} s`);
  if (usual >= 40) bad.push(`half of the waits were longer than ${usual} s`);
  return [...bad, ...rowFaults(rows)];
}

/** What is wrong with the surprises themselves: at a wrong time, or with too many words. (That none blocks the street is checked in the street lab: kinds/van.spec-node.mjs.) */
export function rowFaults(rows) {
  return [
    ...rows.filter((r) => r.wrong).map((r) => `${r.id} came at a wrong time (${Object.entries(r.wrong).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(', ')})`),
    ...rows.filter((r) => r.words > 5).map((r) => `${r.id} wrote ${r.words} words on the screen`),
  ];
}

const notes = (s) => s.eval(() => window.__pt.surprises);

async function openStreet(s) {
  return s.step('Open the game and press Drive: the surprises in the street are on', async () => {
    const v = await s.boot({ view: 'marina' });
    if (v.mode === 'intro') await s.click('#drive');
    await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
    await s.goal({ kind: 'idle' });
    await s.pass(1);
    const n = await notes(s);
    if (n.error || !n.on) throw new StepFailed(n.error ? 'The surprises could not be read' : 'This game has no surprises in the street: does waterfront/loops/index.js still attach waterfront/street-events?', n);
    return {};
  });
}

/** The way from sight to sight, as one line of points (the middle of the streets), at least `metres` long. */
async function wayPast(car, metres) {
  const { isDispatchStreet } = await import(new URL('file://' + ROOT + '/waterfront/city-dispatch.mjs').href), { placeById } = await import(new URL('file://' + ROOT + '/waterfront/playground/directions.mjs').href);
  const graph = streetGraph(await loadRoads(), isDispatchStreet), points = [[car.x, car.z]];
  let at = { x: car.x, z: car.z, heading: car.heading }, long = 0;
  for (let k = 0; long < metres && k < SIGHTS.length * 4; k++) {
    const to = placeById(SIGHTS[k % SIGHTS.length]), way = planRoute(graph, at, to) ?? planRoute(graph, at, to, { uTurn: true, sharpest: 3.1 });
    if (!way || way.metres < 60) continue;
    points.push(...way.points.slice(points.length > 1 ? 1 : 0));
    long += way.metres;
    const b = points.at(-1), a = points.at(-2);
    at = { x: b[0], z: b[1], heading: Math.atan2(b[0] - a[0], -(b[1] - a[1])) };
  }
  return densify(points);
}

const drive = (mph, minutes) => ({
  id: `surprises-${mph}`, task: '#559', title: `${minutes} minutes of free driving at ${mph} mph: something new comes at least every minute`, query: { view: 'marina' }, page, minutes: 45,
  async run(s) {
    if (!(await openStreet(s)).ok) return;
    await s.step(`From sight to sight for ${minutes} minutes at ${mph} mph`, async () => {
      const v0 = s.last, t0 = v0.t, points = await wayPast(v0.car, mph / MPH * 60 * minutes * 1.05), shown = new Set();
      await s.goal({ kind: 'points', points, top: mph / MPH, offset: 3 });
      let v = v0, stood = v0.t;
      while (v.t - t0 < minutes * 60) {
        await s.pass(1);
        v = await s.view();
        if (Math.abs(v.car.speed) > .7) stood = v.t;
        // (boxed in behind other cars: the player's own way out)
        if (v.t - stood > 25) { await s.key('r'); stood = v.t; }
        const row = (await notes(s)).rows.at(-1);
        // (a picture of the first one of each kind, when the car is there)
        if (row && row.over === null && v.t > row.began + 5 && !shown.has(row.id)) { shown.add(row.id); await s.picture(row.id); }
      }
      await s.goal({ kind: 'brake' });
      const { rows, others, rests } = await notes(s), end = +(v.t - t0).toFixed(1), from = (r) => ({ ...r, began: +(r.began - t0).toFixed(1), over: r.over === null ? end : +(r.over - t0).toFixed(1) });
      const seen = { rows: rows.map(from), others: others.map(from), rests: rests.map(from), end }, gaps = waits([...seen.rows, ...seen.others, ...seen.rests], end), bad = driveFaults(seen);
      const result = { surprises: rows.length, met: rows.filter((r) => r.how === 'joined').length, cents: rows.reduce((n, r) => n + r.cents, 0), others: others.length, rests: seen.rests, longest: Math.max(0, ...gaps), middle: middle(gaps), rows: seen.rows, waits: gaps };
      if (bad.length) throw new StepFailed(bad.join('; '), result);
      return result;
    });
  },
});

const withRiders = {
  id: 'surprises-fares', task: '#559', title: 'Three riders and a walk: surprises come on the way to a rider, none with a rider aboard or on foot', query: { view: 'marina' }, page, minutes: 40,
  async run(s) {
    if (!(await openStreet(s)).ok) return;
    for (let n = 1; n <= 3; n++) {
      const booked = await bookFare(s, n);
      if (!booked.ok || !(await pickUp(s, n, booked)).ok || !(await dropOff(s, n)).ok) return;
    }
    await s.step('Half a minute on foot', async () => { await getOut(s); await s.pass(30); return {}; });
    await s.step('The surprises came on the way to a rider, and only there', async () => {
      const { rows } = await notes(s), bad = rowFaults(rows);
      if (!rows.length) bad.push('none came on the way to three riders');
      if (bad.length) throw new StepFailed(bad.join('; '), { rows });
      return { surprises: rows.length, rows };
    });
  },
};

export const scenarios = [drive(35, 10), drive(60, 10), withRiders];
