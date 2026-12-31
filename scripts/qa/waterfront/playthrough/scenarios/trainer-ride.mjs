// A rider on a smart trainer, with the game's own simulated one (`?trainer=sim`) and nobody at the wheel: the legs start the drive and drive the car, a race steers itself to the finish, and
// while the legs go on the next race begins by itself. The first robot that rode like this met what no test had: the result of the race with its button, and the race's own words, lay under
// the ride card (#488). So it also reads, once a second, what lies on that card.
import { StepFailed } from '../session.mjs';
import { scenarios as races, pickCourse } from './races.mjs';
import { boxes, lies } from './small-screen.mjs';

/** The watts of a brisk ride and of a hard one; then how many seconds of the game each part may take, and the least speeds in mph. */
export const RIDE = { watts: 220, hard: 260, start: 20, free: 25, grid: 90, stands: 45, race: 700, next: 60, stop: 40, again: 25, bike: 12 };
const CARD = '#trainer-hud', SCREEN = [CARD, '#race-card', '#race-back', '#race-pay', '#race-nos-hint', '#race-rockets', '#race-caption', '#race-end-choice', '#meter', '#control-bar', '#control-hint', '#notice', '#bayfm-line'];

/** The longest time that a car in a race gained no ground, with one look ({ phase, s: metres along the course }) a second. On the grid it only waits. */
export function longestStand(rows, metres = 5) {
  let from = null, since = 0, most = 0;
  rows.forEach(({ phase, s }, k) => {
    if (phase !== 'racing') { from = null; return; }
    if (from === null || Math.abs(s - from) > metres) { from = s; since = k; }
    most = Math.max(most, k - since);
  });
  return most;
}

/** What lay on the ride card in two looks or more, and in how many: { '#race-card': 64 }. */
export function underCard(looks) {
  const seen = {};
  for (const list of looks) for (const pair of lies(list, [CARD])) { const name = pair.split(' on ').find((one) => one !== CARD); seen[name] = (seen[name] ?? 0) + 1; }
  return Object.fromEntries(Object.entries(seen).filter(([, n]) => n > 1));
}

export const scenario = {
  id: 'trainer-ride', task: '#488', title: 'A rider on a smart trainer, nobody at the wheel: start, race, next race, stop and bike',
  minutes: 40, viewport: { width: 1280, height: 720 }, query: { view: 'marina' }, page: races.find((r) => r.id === 'race-pad').page,
  async run(s) {
    const looks = [], pictured = new Set();
    const legs = (watts) => s.eval((watts) => window.__waterfront.trainer.simulate({ watts }), watts);
    const look = async () => {
      const list = await boxes(s, SCREEN), under = lies(list, [CARD]).filter((pair) => !pictured.has(pair));
      looks.push(list);
      if (under.length) { under.forEach((pair) => pictured.add(pair)); await s.picture(`under-the-card-${pictured.size}`); }
      return s.eval(() => {
        const { info, trainer } = window.__waterfront, { car, race } = info(), { steering, bike } = trainer.info(), shown = (q) => { const n = document.querySelector(q); return n?.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ? n.innerText.replace(/\s+/g, ' ').trim() : ''; };
        return { mph: +(car.speed * 2.23694).toFixed(1), phase: race.phase, course: race.course ?? null, s: Math.round(race.s ?? race.player?.s ?? 0), steering, bike, hint: shown('#trainer-hud .th-hint'), list: shown('#race-end-choice') !== '' };
      });
    };
    /** Rides on for `seconds`, one look a second, until `done(look, looks)`. Nobody touches the car. */
    const ride = async (seconds, done = () => false) => {
      const rows = [];
      for (let k = 0; k < seconds; k++) {
        await s.pass(1);
        rows.push(await look());
        if (done(rows.at(-1), rows)) return { rows, at: rows.at(-1), over: false };
        if (longestStand(rows) > RIDE.stands) { await s.picture('stands'); throw new StepFailed(`The car gains no ground in the race for ${RIDE.stands} s`, rows.slice(-6)); }
      }
      return { rows, at: rows.at(-1), over: true };
    };
    const speeds = (rows) => rows.map((r) => r.mph), hints = (rows) => [...new Set(rows.map((r) => r.hint.replace(/\d+/g, '#')).filter(Boolean))], green = (at) => at.phase === 'racing';

    const parts = [
      () => s.step('Open the game with a trainer: the legs start the drive', async () => {
        await s.boot({ view: 'marina', trainer: 'sim' });
        await legs(RIDE.watts);
        await s.goal({ kind: 'idle' });
        await s.until('the legs to start the drive', (v) => v.mode === 'driver', { sim: RIDE.start, wall: 90 });
      }),
      () => s.step('The legs alone drive the car', async () => {
        const { rows } = await ride(14), top = Math.max(...speeds(rows));
        // (still legs: on the list of races the car must stand)
        await legs(0);
        if (top < RIDE.free) throw new StepFailed(`${RIDE.watts} W brought the car to ${top} mph only`, speeds(rows));
        return { top, hints: hints(rows) };
      }),
      () => pickCourse(s, 'north'),
      () => s.step('A race that steers itself', async () => {
        await legs(RIDE.watts);
        await s.goal({ kind: 'idle' });
        const wait = await ride(RIDE.grid, green);
        if (wait.over) throw new StepFailed(`No green light in ${RIDE.grid} s`, wait.at);
        const { rows, at, over } = await ride(RIDE.race, (at) => !['racing', 'countdown', 'grid'].includes(at.phase));
        if (over) throw new StepFailed(`The race did not end in ${RIDE.race} s`, at);
        await s.picture('finish');
        return { course: at.course, seconds: rows.length, mean: Math.round(speeds(rows).reduce((n, v) => n + v, 0) / rows.length), top: Math.max(...speeds(rows)), stood: longestStand(rows), itself: +(rows.filter((r) => r.steering === 'auto').length / rows.length).toFixed(2), hints: hints([...wait.rows, ...rows]) };
      }),
      () => s.step('The legs go on, and the next race begins by itself', async () => {
        const { rows, at, over } = await ride(RIDE.next, (at, rows) => ['grid', 'countdown', 'racing'].includes(at.phase) && rows.some((r) => r.list));
        await s.picture(over ? 'no-next-race' : 'next-race');
        if (over) throw new StepFailed(`No next race began in ${RIDE.next} s of pedalling`, { at, hints: hints(rows) });
        return { after: rows.length, list: rows.findIndex((r) => r.list) + 1, course: at.course, hints: hints(rows) };
      }),
      () => s.step('Still legs stop the car, and pedalling goes on', async () => {
        const wait = await ride(RIDE.grid, green);
        if (wait.over) throw new StepFailed(`No green light in ${RIDE.grid} s`, wait.at);
        const fast = await ride(15);
        await legs(0);
        const still = await ride(RIDE.stop, (at) => at.mph < 1);
        if (still.over) throw new StepFailed(`The car did not stop in ${RIDE.stop} s with still legs`, speeds(still.rows));
        await legs(RIDE.hard);
        const again = await ride(RIDE.again, (at) => at.mph > RIDE.free);
        if (again.over) throw new StepFailed(`Pedalling again did not bring ${RIDE.free} mph in ${RIDE.again} s`, speeds(again.rows));
        return { from: fast.at.mph, stopped: still.rows.length, again: again.rows.length, hints: hints([...still.rows, ...again.rows]) };
      }),
      () => s.step('Leave the race and ride the bike', async () => {
        await s.key('Escape');
        await s.until('the menu', (v) => v.menuOpen, { sim: 3, wall: 30 });
        await s.click('#fare');
        await s.until('the race to end', (v) => ['idle', 'result'].includes(v.race.phase), { sim: 12, wall: 60 });
        await legs(0);
        await s.pass(4);
        await s.click('#race-end-choice .head button', { must: false });
        await s.pass(1);
        await s.key('k');
        await s.pass(3);
        await legs(RIDE.hard);
        // (nobody steers a bike: only a few seconds, before it meets a tree and throws its rider off)
        const { rows } = await ride(8), top = Math.max(...speeds(rows));
        await s.picture('bike');
        if (!rows[0].bike) throw new StepFailed('Key K did not bring the bike', rows[0]);
        if (top < RIDE.bike) throw new StepFailed(`${RIDE.hard} W brought the bike to ${top} mph only`, speeds(rows));
        return { top, hints: hints(rows) };
      }),
    ];
    for (const part of parts) if (!(await part()).ok) break;
    if (looks.length) await s.step('Nothing lay under the ride card', async () => {
      const under = underCard(looks), names = Object.entries(under).map(([name, n]) => `${name} for ${n} s`);
      if (names.length) throw new StepFailed(`Under the ride card lay ${names.join(', ')}`, under);
      return { looks: looks.length, card: looks.findLast((list) => list.some((b) => b.name === CARD))?.find((b) => b.name === CARD).box };
    });
  },
};
