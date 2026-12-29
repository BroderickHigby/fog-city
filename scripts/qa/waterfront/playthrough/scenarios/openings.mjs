// The first race of a visit, from every start that the page may draw (waterfront/sticky/opening-starts.mjs). A page that a test tool
// drives opens at the Ferry Building, so no other robot sees the districts that a player gets.
// `openings-first-look`: each start for its first twelve seconds of racing: the menu names the place, the car stands on its wheels on
// the street, the field is there, and the car drives away. `opening-from-<start>`: the whole race to the line, the $1,000, and the
// drive that goes on after it.
import { START_RACE, StepFailed } from '../session.mjs';
import { HAND, SKILLS } from '../bot-core.mjs';
import { askRider } from './fares.mjs';
import { takeInMenu } from './pad-bindings.mjs';
import { BOARD_KEY } from '../../../../../waterfront/sticky/board.mjs';
import { densify, loadRoads, streetGraph, wayOn } from './street-plan.mjs';

/** The game's own list. A game without it has no such starts, and then there are no such plays. */
const game = await import('../../../../../waterfront/sticky/opening-starts.mjs').catch(() => null);
export const STARTS = game ? game.DRAWN_STARTS : [];
const RACING = ['grid', 'countdown', 'racing'];

/** The car, the street under it and the field round it. */
const place = (s) => s.eval(() => {
  const i = window.__waterfront.info(), c = i.car;
  return { x: +c.x.toFixed(1), z: +c.z.toFixed(1), y: +c.y.toFixed(2), grounded: c.grounded, tumble: Boolean(i.suspension?.tumble), cross: +(i.crossTrack ?? 0).toFixed(1),
    street: document.getElementById('street')?.textContent?.trim() ?? '', course: i.race.course, speed: +c.speed.toFixed(1), phase: i.race.phase, at: Math.round(i.race.player.best ?? 0), respawns: i.race.m3.respawns,
    near: window.__waterfront.vehiclesNear(c.x, c.z, 40).parked.length };
});

/**
 * How the first minute of a race flows, from [seconds after the green light, speed in m/s] in order: the share of it over 40 mph, and
 * the longest time in a row under 25 mph once the car has been faster than that.
 */
export function flow(minute) {
  const FAST = 40 / 2.23694, SLOW = 25 / 2.23694;
  let fast = 0, slowest = 0, since = null, away = false;
  for (let n = 1; n < minute.length; n++) {
    const [t, v] = minute[n], dt = t - minute[n - 1][0];
    if (v > FAST) fast += dt;
    away ||= v > SLOW;
    since = away && v < SLOW ? since ?? minute[n - 1][0] : null;
    if (since !== null) slowest = Math.max(slowest, t - since);
  }
  const all = minute.length > 1 ? minute.at(-1)[0] - minute[0][0] : 0;
  return { over40: all ? Math.round(100 * fast / all) + ' percent of the first minute' : null, longestUnder25: +slowest.toFixed(1) };
}

/**
 * How far (m) a driver is down the course twelve seconds after the green light, at least: 120 m for most players. Somebody careful takes
 * the hairpins of Twin Peaks slower, with the square root of the sideways pull they dare: 96 m for a first-time player.
 */
export const awayM = (skill) => Math.round(120 * Math.min(1, Math.sqrt((SKILLS[skill] ?? SKILLS.average).lat / SKILLS.average.lat)));

/** The menu of a page that opened at `id`, then its race up to the green light. */
const toGreen = (s, id, label) => s.step(label + ': the menu names the place, and its race button brings the green light', async () => {
  // (PT_QUALITY=high: the pictures as a good computer shows them; that page plays alone)
  const v = await s.boot({ opening: '1', start: id, ...(process.env.PT_QUALITY && { quality: process.env.PT_QUALITY }) });
  if (v.mode !== 'intro') throw new StepFailed('The game opened in "' + v.mode + '", not on its start menu');
  // (what the loading photo waited for before the menu came: [reason, ms since it closed]. Null: there was no photo, and the menu stands before a city in the making)
  const photo = await s.eval(() => { const log = window.__fcCurtain?.info().log; return log?.length ? log.slice(-6) : null; });
  const menu = await s.eval((sel) => ({ line: document.querySelector('.itinerary')?.textContent?.trim() ?? '',
    race: [...document.querySelectorAll(sel)].find((b) => b.getBoundingClientRect().width)?.textContent?.trim() ?? null }), START_RACE);
  // (The robots' clock stands still in the menu, and its camera with it, so the picture would show the sky: the real clock for a moment)
  await s.warp(false);
  await new Promise((done) => setTimeout(done, 2500));
  await s.picture('menu-' + id);
  await s.warp(true);
  if (!menu.race) throw new StepFailed('The start menu has no race button', menu);
  const want = game.OPENING_STARTS[id].short;
  if (id !== game.FERRY_START && menu.line !== want) throw new StepFailed('The menu names "' + menu.line + '", not "' + want + '"', menu);
  const t0 = Date.now();
  await s.click(START_RACE);
  await s.until('the race to leave the menu', (v) => v.mode === 'driver' && v.race.phase !== 'idle', { sim: 20, wall: 120 });
  await s.goal({ kind: 'race', launch: true });
  await s.until('the countdown', (v) => v.race.phase === 'countdown' || v.race.phase === 'racing', { sim: 90, wall: 300 });
  const grid = await place(s);
  await s.picture('grid-' + id);
  const go = await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300 });
  s.greenAt = go.t;
  const bad = [];
  if (!grid.grounded || grid.tumble) bad.push('the car is not on its wheels');
  if (!grid.street) bad.push('no street name on the screen');
  if (bad.length) throw new StepFailed(label + ': ' + bad.join(', '), grid);
  return { bootSeconds: s.bootSeconds, photo, menu: menu.line, greenAfterClick: Math.round((Date.now() - t0) / 1000), ...grid };
});

const firstLook = {
  id: 'openings-first-look', task: '#483',
  title: 'Every start that the page may draw: its menu, its grid and the first twelve seconds of its race',
  query: {}, minutes: 45,
  async run(s) {
    for (const id of STARTS) {
      const label = game.OPENING_STARTS[id].place;
      if (!(await toGreen(s, id, label)).ok) continue;
      await s.step(label + ': the car drives away with the field', async () => {
        const from = await place(s);
        let top = 0;
        await s.until('twelve seconds of racing', (v) => { top = Math.max(top, v.car.speed); return v.t - s.greenAt > 12; }, { sim: 20, wall: 180 });
        const to = await place(s);
        await s.picture('go-' + id);
        const mph = Math.round(top * 2.23694), metres = to.at - from.at, least = awayM(s.o.skill);
        if (to.phase !== 'racing' || metres < least) throw new StepFailed('After twelve seconds the car is ' + metres + ' m down the course, at a top speed of ' + mph + ' mph', { from, to });
        return { metres, mph, street: to.street, respawns: to.respawns };
      });
    }
  },
};

/**
 * What the player does in the first three seconds after the line: from every second start he calls a rider, from Market Street he starts
 * another race. From the others he drives on, and the getaway that follows the first race begins.
 */
export const hurry = (id, starts = STARTS) => (id === 'market' ? 'race' : starts.indexOf(id) % 2 === 1 ? 'rider' : null);

const whole = (id) => ({
  id: 'opening-from-' + id, task: '#483',
  title: 'The first race of a visit from ' + game.OPENING_STARTS[id].place + ': to the line, the $1,000, and the drive after it',
  query: {}, minutes: 30,
  page: ['../rivals.page.js', 'races.page.js', '../pad.page.js'].map((name) => new URL(name, import.meta.url)),
  async run(s) {
    const label = game.OPENING_STARTS[id].place;
    if (!(await toGreen(s, id, label)).ok) return;
    const race = await s.step('Race to the line', async () => {
      const minute = [];
      await s.eval(() => window.__pt.rivals.watch());
      const v = await s.drive('the finish line', { kind: 'race' }, (v) => { if (v.t - s.greenAt <= 60) minute.push([v.t - s.greenAt, v.car.speed]); return !RACING.includes(v.race.phase); },
        { sim: 900, progress: (v) => v.race.s, stall: 75 });
      const end = await s.until('the race to end', (v) => v.race.phase === 'idle' && v.race.result, { sim: 40, wall: 120 });
      return { seconds: +v.race.seconds.toFixed(1), metres: Math.round(v.race.s), place: end.race.result.position, of: end.race.result.order.length, respawns: end.race.respawns, ...flow(minute),
        // (rivals that stood for more than three seconds, and where: for the thread that has the rivals)
        stood: await s.eval(() => window.__pt.rivals.take()) };
    });
    if (!race.ok) return;
    const times = () => s.eval((key) => Object.values(JSON.parse(localStorage.getItem(key) ?? '{}')).flat().length, BOARD_KEY);
    /** The time of the race has come to the leaderboard: it had `had` times before the line. */
    const onBoard = async (had, t0, detail) => {
      await s.until('three seconds and a half after the line', (v) => v.t - t0 > 3.5 + 1, { sim: 8 });
      for (let n = 0; n < 12 && await times() <= had; n++) await s.pass(.5);
      const now = await times();
      if (had !== 0 || now !== 1) throw new StepFailed(`The board had ${had} times before and has ${now} now`, detail());
      return now;
    };
    if (hurry(id) === 'race') await s.step('Another race starts in the first three seconds after the line, and the time of the first one still goes to the leaderboard', async () => {
      const t0 = s.last.t, had = await times();
      await s.key('t');
      await s.until('the list of races', (v) => v.extra.raceUi?.list, { sim: 3, wall: 30 });
      await s.quiet('moved', 15); // (far from the course's start the game takes the car to the grid)
      await s.key('1');
      const v = await s.until('the next race', (v) => RACING.includes(v.race.phase), { sim: 4, wall: 60 }), startedAfter = +(v.t - t0).toFixed(1);
      if (startedAfter > 3) throw new StepFailed(`The next race started ${startedAfter} s after the line: too late for this test`);
      const now = await onBoard(had, t0, () => ({ race: s.last.race.phase, course: s.last.race.course }));
      // (out of it again: the menu, "Leave race". No button of the controller leaves a race since 2026-12-28, issue 709)
      await takeInMenu(s, 'fare', 9, HAND.choose);
      await s.until('the next race to end', (v) => v.race.phase === 'idle', { sim: 8, wall: 60 });
      await s.goal({ kind: 'idle' });
      return { startedAfter, course: v.race.course, times: now };
    }, { task: '#411' });
    if (hurry(id) === 'rider') await s.step('X calls a rider in the first three seconds after the line, and the time of the race still goes to the leaderboard', async () => {
      const t0 = s.last.t, had = await times();
      if (!(await askRider(s))) throw new StepFailed('Another offer stands on the screen right after the line, and it has X');
      const v = await s.until('a rider', (v) => v.fare.phase === 'pickup', { sim: 3 });
      return { calledAfter: +(v.t - t0).toFixed(1), times: await onBoard(had, t0, () => ({ fare: s.last.fare.phase })) };
    }, { task: '#411' });
    await s.step('Get $1,000 for the first race', async () => {
      const v = await s.until('the purse on the meter', (v) => v.earnings.cents !== 0, { sim: 15 });
      if (v.earnings.cents !== 100000) throw new StepFailed('The meter shows $' + (v.earnings.cents / 100).toFixed(2) + ' after the first race, not $1,000.00', { earnings: v.earnings });
      return { cents: v.earnings.cents };
    });
    await s.step('The drive goes on: the car is on its wheels, and it drives', async () => {
      const from = await place(s);
      // (after a race the game has no line for the car. The one of the start, which the robot followed here, can be a kilometre away)
      const way = wayOn(streetGraph(await loadRoads()), { x: from.x, z: from.z, heading: s.last.car.heading }, 400);
      if (!way) throw new StepFailed('The race left the car off the streets', { from });
      await s.goal({ kind: 'points', points: densify(way.points) });
      await s.pass(12);
      const to = await place(s);
      await s.picture('after-' + id);
      const metres = Math.round(Math.hypot(to.x - from.x, to.z - from.z));
      if (!to.grounded || to.tumble || metres < 30) throw new StepFailed('After the race the car drove ' + metres + ' m in twelve seconds', { from, to });
      return { metres, street: to.street };
    });
  },
});

export const scenarios = STARTS.length ? [firstLook, ...STARTS.map(whole)] : [];
