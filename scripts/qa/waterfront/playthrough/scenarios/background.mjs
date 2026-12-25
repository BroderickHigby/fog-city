// The game behind another tab for five minutes (a call, a message, a look at the map): in a race, with a rider booked, and on
// foot. When the player comes back, the game stands where it stood: no race lost, no minutes driven in one frame, and it goes on.
// The clock is the real one, so the first frame after it is five minutes long, as in a browser.
import { StepFailed } from '../session.mjs';
import { stopRaceByKeys } from './bindings.mjs';

const HZ = 60;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** What is wrong after the return: `a` and `b` are the views before and after it, `real` the seconds that the game ran since. */
export function leaps(a, b, real) {
  const ran = (b.tick - a.tick) / HZ, moved = Math.hypot(b.x - a.x, b.z - a.z), bad = [];
  // (the game may run what a frame or two brings, not the time it was away)
  if (ran > real + 3) bad.push(`the game ran ${Math.round(ran)} s on when it came back`);
  if (moved > 50 * (real + 1)) bad.push(`the car stands ${Math.round(moved)} m away`);
  if (b.race !== a.race) bad.push(`the race went from "${a.race}" to "${b.race}"`);
  if (b.clock !== null && a.clock !== null && b.clock - a.clock > real + 3) bad.push(`the race clock went on by ${Math.round(b.clock - a.clock)} s`);
  if (b.fare !== a.fare || b.trip !== a.trip) bad.push(`the fare went from "${a.fare}" to "${b.fare}"`);
  if (b.onFoot !== a.onFoot) bad.push(`the driver is ${b.onFoot ? 'on foot' : 'in the car'}`);
  if (b.cents !== a.cents) bad.push(`the money went from ${a.cents} to ${b.cents} cents`);
  return bad;
}
const look = (s) => s.eval(() => {
  const i = window.__waterfront.info(), at = i.onFoot ?? i.car;
  return { tick: i.simTick, x: at.x, z: at.z, race: i.race.phase, clock: i.race.phase === 'racing' ? i.race.seconds ?? null : null, fare: i.phase ?? null, trip: i.tripId ?? null, onFoot: Boolean(i.onFoot), cents: i.earnings.cents };
});
/**
 * The page behind another tab for `seconds`. In Safari's engine the robots' own window is really hidden for that time
 * (webdriver.mjs setHidden); a page in Playwright's Chrome cannot be hidden, so there it is played (../page.js pt.background).
 */
async function leave(s, seconds) {
  if (!s.page.setHidden) { await s.eval((n) => window.__pt.background(n), seconds); return 'played'; }
  s.page.setHidden(true);
  await sleep(seconds * 1000);
  const hidden = await s.eval(() => document.hidden);
  s.page.setHidden(false);
  if (!hidden) throw new StepFailed('The hidden window does not say so to the page');
  await s.until('the page to be back', (v) => v.alive !== false && !v.hidden, { sim: 1e9, wall: 20 }).catch(() => null);
  return 'really hidden';
}
/** Away for `seconds`, then a second and a half of the game on the real clock. */
async function away(s, seconds) {
  const a = await look(s);
  await s.warp(false);
  try {
    const how = await leave(s, seconds), from = Date.now();
    await sleep(1500);
    const b = await look(s), bad = leaps(a, b, (Date.now() - from) / 1000);
    if (bad.length) throw new StepFailed(`After ${seconds / 60} minutes in the background ${bad.join('; ')}`, { a, b });
    return { how, seconds, ran: +((b.tick - a.tick) / HZ).toFixed(1), moved: +Math.hypot(b.x - a.x, b.z - a.z).toFixed(1) };
  } finally { await s.warp(true); }
}

export const scenario = {
  id: 'background-tab',
  title: 'Five minutes behind another tab: in a race, with a rider booked, on foot. The game goes on where it stood',
  query: { opening: '1' },
  page: new URL('../keys.page.js', import.meta.url),
  task: 'FOG-62',
  minutes: 40,
  async run(s) {
    // (a really hidden window takes its time: the whole five minutes in the race, one minute at the two other places)
    let short = 300;
    const open = await s.step('Open the game, and leave it on the start menu', async () => {
      const v = await s.boot(scenario.query);
      if (s.page.setHidden) short = 60;
      await s.warp(false);
      const how = await leave(s, short);
      await sleep(1000);
      const b = await s.view();
      await s.warp(true);
      if (b.mode !== v.mode) throw new StepFailed(`The game went from "${v.mode}" to "${b.mode}" by itself`);
      return { mode: b.mode, how, seconds: short };
    });
    if (!open.ok) return;
    await s.step('Five minutes in a race: it waits, counts in and goes on', async () => {
      await s.click('#sticky-intro-race');
      await s.until('the race', (v) => v.mode === 'driver' && v.race.phase !== 'idle', { sim: 20, wall: 90 });
      await s.goal({ kind: 'race', launch: true });
      await s.until('200 m of the race', (v) => v.race.phase === 'racing' && v.race.s > 200, { sim: 120 });
      const r = await away(s, 300), v0 = await s.view();
      const v = await s.until('150 m more', (v) => v.race.s > v0.race.s + 150 || v.race.phase !== 'racing', { sim: 60 });
      if (v.race.phase !== 'racing') throw new StepFailed(`The race went to "${v.race.phase}"`);
      await s.goal({ kind: 'brake' });
      await s.quiet('moved', 40); // ("Restart drive" puts the car back into the street)
      await stopRaceByKeys(s);
      return { ...r, seconds: +(v.t - v0.t).toFixed(1) };
    });
    await s.step('With a rider booked: the same rider waits', async () => {
      await s.goal({ kind: 'brake' }); await s.until('the car to stand', (v) => Math.abs(v.car.speed) < .3, { sim: 20 }); await s.goal({ kind: 'idle' });
      if ((await s.view()).fare.phase !== 'pickup') await s.key('e');
      await s.until('a booked rider', (v) => v.fare.phase === 'pickup', { sim: 10 });
      const r = await away(s, short), v0 = await s.view();
      await s.goal({ kind: 'route' });
      await s.until('the car on its way', (v) => Math.hypot(v.car.x - v0.car.x, v.car.z - v0.car.z) > 40, { sim: 60 });
      return r;
    });
  },
};
