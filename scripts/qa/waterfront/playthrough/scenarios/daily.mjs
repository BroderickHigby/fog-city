// The daily shift ("Today's shift": 3 fares and a race, the same for every driver on one San Francisco
// day). A player opens it from the start menu (More, then the card), drives the 3 fares to the beacons,
// races, and reads the end card: the total, today's best, the streak. The scenarios set the page's
// calendar, so a run plays a known day and can cross San Francisco midnight while it plays.
//
// daily-shift        a day at noon: the card, the 3 fares, the race, the end card, the wallet, Esc on the
//                    card, "Again" on the same day, a reload that keeps the result and the streak, the
//                    board sheet with Esc and the pad's B, the menu card with the arrow keys.
// daily-midnight-la  a streak of 2 days, a start at 23:59 on day 3, the finish after midnight: the day
// daily-midnight-utc counts once, the streak is 3 with its reward, the card shows the new day, a reload
//                    keeps it, and a missed day ends the streak. In the time zones America/Los_Angeles and UTC.
import { StepFailed } from '../session.mjs';
import { loadRoads, streetGraph, planRoute, densify, sfTime, ROOT } from './street-plan.mjs';
import { STAKE_WARNING, stakeText } from '../../../../../waterfront/daily/stake.mjs';
import { REWARDS } from '../../../../../waterfront/daily/streak.mjs';

const REWARD3 = REWARDS.find((r) => r.days === 3); // the 3-day streak reward: its money and its unlock

const PAGE = new URL('../daily.page.js', import.meta.url);
const DAY = '2026-12-14'; // a clear day; its race is the opening course
const dollars = (cents) => '$' + (cents / 100).toFixed(2);
const addDays = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const REACH = 13; // daily/index.js: a stop this close to the spot boards or drops the passenger

let graphCache = null;
async function graph() {
  if (graphCache) return graphCache;
  const { isDispatchStreet } = await import(new URL('file://' + ROOT + '/waterfront/city-dispatch.mjs').href);
  const roads = await loadRoads();
  graphCache = { strict: streetGraph(roads, isDispatchStreet), all: streetGraph(roads, () => true), roads };
  return graphCache;
}

/** A street route from the car to a spot (a daily spot: id "<edge>:f|r", x, z): the legal way first, then with a U-turn. */
async function routeToSpot(v, spot) {
  const g = await graph(), pose = { x: v.car.x, z: v.car.z, heading: v.car.heading };
  const edge = spot.id.slice(0, -2), other = edge + (spot.id.endsWith(':f') ? ':r' : ':f');
  const tries = [[g.strict, spot.id, {}], [g.strict, other, {}], [g.strict, spot.id, { uTurn: true, sharpest: 3.1 }], [g.strict, other, { uTurn: true, sharpest: 3.1 }], [g.all, spot.id, { uTurn: true, sharpest: 3.1 }], [g.all, other, { uTurn: true, sharpest: 3.1 }]];
  for (const [graphOf, id, opt] of tries) {
    const d = graphOf.byId.get(id);
    if (!d) continue;
    // (the spot's own metre on that direction: its middle, as daily.mjs puts it)
    const r = planRoute(graphOf, pose, { dir: id, metres: d.length / 2 }, opt);
    if (r) return { ...r, via: id === spot.id ? 'legal' : 'other side', relaxed: Boolean(opt.uTurn) };
  }
  return null;
}

/** Drive to a daily spot and stand there until `done(view)`. */
async function driveToSpot(s, spot, what, done, { sim = 360 } = {}) {
  const r = await routeToSpot(s.last, spot);
  if (!r) throw new StepFailed(`No street route from the taxi at ${Math.round(s.last.car.x)}, ${Math.round(s.last.car.z)} to ${spot.street} (${spot.id})`);
  const pts = densify([[s.last.car.x, s.last.car.z], ...r.points]), end = pts.at(-1), prev = pts.at(-2);
  const stop = { x: end[0], z: end[1], heading: Math.atan2(end[0] - prev[0], -(end[1] - prev[1])) };
  const gap = Math.hypot(stop.x - spot.x, stop.z - spot.z);
  const v = await s.drive(what, { kind: 'points', points: pts, stop }, done, { sim, stall: 90, progress: (v) => -Math.hypot(v.car.x - stop.x, v.car.z - stop.z) });
  return { v, metres: r.metres, via: r.via, relaxed: r.relaxed, stopToSpot: +gap.toFixed(1) };
}

const d = (v) => v.extra?.daily;

/**
 * Beside the card with the total and after it nothing of the race stands on the screen: not the list after a race, which lay under the card and took
 * its keys (seen in the live game of 2026-12-30: the first Esc closed the list, Enter on "Again" started the list's race), not the race's own result.
 */
async function onlyTheShift(s, when, not = ['#race-end-choice', '#race-card.result']) {
  const left = await s.eval((list) => list.filter((q) => document.querySelector(q)?.checkVisibility?.({ opacityProperty: true, visibilityProperty: true })), not);
  if (left.length) { await s.picture('daily-not-alone'); throw new StepFailed(`${when} ${left.join(' and ')} stood on the screen`); }
}

/** Closes the card with the total by a key or the controller, once: a free drive, with nothing of the race left on the screen. */
async function closeTheCard(s, name, press) {
  await onlyTheShift(s, 'Beside the end card');
  await press();
  const v = await s.until('the end card to close', (v) => d(v)?.sheet === null, { sim: 5, wall: 30, every: 300 }).catch(() => null);
  if (!v) throw new StepFailed(`${name} did not close the end card (focus: ${d(s.last).focus})`);
  await s.pass(1.5); // (the list after a race comes a moment later)
  await onlyTheShift(s, `After ${name} had closed the end card`);
  return { mode: v.mode, focus: d(v).focus, menuOpen: v.menuOpen };
}

/** Open "More" in the start menu and press the daily card's button. */
async function startFromMenu(s, { picture = null } = {}) {
  const v0 = await s.view();
  if (!d(v0)?.card) throw new StepFailed('The start menu has no daily card');
  if (!d(v0).moreOpen) await s.click('.mc-more-btn');
  const v1 = await s.view();
  if (!d(v1).card.shown) throw new StepFailed(`The daily card is not shown after "More" (in More: ${d(v1).card.inMore})`);
  if (picture) { await s.eval(() => document.querySelector('.daily-card .stake')?.scrollIntoView({ block: 'center' })); await s.picture(picture); }
  await s.click('.daily-card button.go');
  const v = await s.until('the shift to start', (v) => v.mode === 'driver' && d(v)?.run?.phase === 'pickup', { sim: 15, wall: 90 });
  return { v, card: d(v1).card };
}

/** The 3 fares and the race of a run that has started. Returns the per-fare results. */
async function playShift(s, label = '') {
  const fares = [];
  for (let n = 0; n < 3; n++) {
    const f = d(s.last).fares[n];
    const up = await s.step(`${label}Fare ${n + 1}: stop at the beacon on ${f.pickup.street}`, async () => {
      const r = await driveToSpot(s, f.pickup, 'the passenger to board', (v) => d(v)?.run && (d(v).run.step > n || d(v).run.phase === 'drop'), { sim: 420 });
      const b = d(r.v).beacon;
      return { metres: r.metres, via: r.via, relaxed: r.relaxed, stopToSpot: r.stopToSpot, clock: d(r.v).run.current?.left ?? null, beaconAtDrop: b.visible ? Math.round(Math.hypot(b.x - f.drop.x, b.z - f.drop.z)) : null };
    });
    if (!up.ok) return { fares, ok: false };
    const drop = await s.step(`${label}Fare ${n + 1}: drop off on ${f.drop.street}`, async () => {
      const r = await driveToSpot(s, f.drop, 'the drop-off', (v) => d(v)?.run && (d(v).run.step > n || d(v).run.phase === 'race' || d(v).run.phase === 'done'), { sim: 420 });
      const toast = d(r.v).toast;
      return { metres: r.metres, planned: f.metres, via: r.via, relaxed: r.relaxed, toast, fares: d(r.v).run?.fares ?? null, hud: d(r.v).hud };
    });
    fares.push(drop.result ?? null);
    if (!drop.ok) return { fares, ok: false };
  }
  const race = await s.step(`${label}The day's race`, async () => {
    const v0 = await s.until('the race to start', (v) => ['grid', 'countdown', 'racing'].includes(v.race.phase), { sim: 30, wall: 240 });
    if (v0.race.course !== d(v0).course) throw new StepFailed(`The race is on "${v0.race.course}", the shift says "${d(v0).course}"`);
    await s.goal({ kind: 'race', launch: true });
    await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300 });
    await s.drive('the finish line', { kind: 'race' }, (v) => !['racing', 'countdown', 'grid'].includes(v.race.phase), { sim: 900, progress: (v) => v.race.s, stall: 75 });
    await s.goal({ kind: 'brake' });
    const v = await s.until('the daily end card', (v) => d(v)?.sheet === 'end', { sim: 30 });
    return { course: v0.race.course, place: d(v).result.position, purse: d(v).result.purse, winner: v.race.winner, stake: v.race.deltaCents ?? 0, card: d(v).sheetText };
  });
  return { fares, ok: race.ok, stake: race.result?.stake ?? 0, winner: race.result?.winner ?? null };
}

/** The end card agrees with itself and with the wallet. Returns its numbers. */
function checkResult(r, cents0, cents1, { rewards = 0, stake = 0 } = {}) {
  const sum = r.fares.reduce((n, c) => n + c, 0) + r.purse;
  if (r.fares.length !== 3) throw new StepFailed(`The end card has ${r.fares.length} fares, not 3`, { result: r });
  if (sum !== r.total) throw new StepFailed(`The end card's total ${dollars(r.total)} is not its 3 fares and purse (${dollars(sum)})`, { result: r });
  if (r.fares.some((c) => c <= 0)) throw new StepFailed('A fare on the end card paid $0', { result: r });
  const gain = cents1 - cents0;
  // (the race against Dax settles its own $1,000 stake in the wallet: race/settle.mjs; the daily total leaves it out)
  if (gain !== r.total + rewards + stake) throw new StepFailed(`The wallet changed ${dollars(gain)}; the end card says ${dollars(r.total)}, the stake ${dollars(stake)}${rewards ? `, the streak reward ${dollars(rewards)}` : ''}`, { result: r, cents0, cents1 });
  return { total: r.total, fares: r.fares, purse: r.purse, position: r.position, best: r.best, isBest: r.isBest, streak: r.streak, stake, gain };
}

const query = { mp: '0' };

export const scenarios = [
  {
    id: 'daily-shift',
    title: 'Today\'s shift: the card, 3 fares and the race, the end card, again, reload, board',
    query, minutes: 75, page: PAGE, context: { timezoneId: 'America/Los_Angeles' },
    async run(s) {
      const g = await graph();
      const { dailyShift } = await import(new URL('file://' + ROOT + '/waterfront/daily/daily.mjs').href);
      const expected = dailyShift(DAY, { roads: g.roads });
      let cents0 = 0;
      const open = await s.step(`Open the game on ${DAY} at noon in San Francisco`, async () => {
        const v = await s.boot(query, { clockAt: sfTime(DAY, '12:00:00') });
        const x = d(v);
        if (!x) throw new StepFailed('The game has no daily shift (globalThis.__daily)');
        if (x.day !== DAY) throw new StepFailed(`The daily shift is for ${x.day}, the page's day is ${DAY}`);
        if (x.version !== expected.version) throw new StepFailed(`The game's shift has version ${x.version}; the roads give ${expected.version}: the game's fares are not the ones every player gets`);
        cents0 = v.earnings.cents;
        return { bootSeconds: s.bootSeconds, rule: x.rule, course: x.course, fares: x.fares.map((f) => `${f.pickup.street} to ${f.drop.street}, ${f.metres} m, ${f.clock} s`), streak: x.streak, card: x.card?.go, cents: cents0 };
      });
      if (!open.ok) return;
      const start = await s.step('More, then "Start today\'s shift"', async () => {
        const { v, card } = await startFromMenu(s, { picture: 'daily-start-card' });
        const at = Math.hypot(v.car.x - d(v).start.x, v.car.z - d(v).start.z);
        if (at > 6) throw new StepFailed(`The taxi starts ${at.toFixed(0)} m from the shift's start`);
        if (!d(v).beacon.visible && !d(v).hud) throw new StepFailed('No beacon and no shift HUD after the start');
        if (!card.text.includes(STAKE_WARNING)) throw new StepFailed(`The start card does not warn about the $1,000 Dax stake: "${card.text}"`);
        return { card: card.text, attempt: d(v).run.attempt, hud: d(v).hud };
      });
      if (!start.ok) return;
      const play = await playShift(s);
      if (!play.ok) return;
      let result = null;
      await s.step('The end card: total, best, streak, wallet', async () => {
        const v = await s.until('the wallet to settle', (v) => v.earnings.cents - cents0 === d(v).result.total + play.stake, { sim: 20 }).catch(() => s.last);
        result = checkResult(d(v).result, cents0, v.earnings.cents, { stake: play.stake });
        if (result.streak !== 1) throw new StepFailed(`The streak after the first finish is ${result.streak}, not 1`);
        if (!result.isBest || result.best !== result.total) throw new StepFailed(`The first finish is not today's best (best ${dollars(result.best)}, total ${dollars(result.total)})`);
        if (!d(v).record.days[DAY]) throw new StepFailed(`The record has no entry for ${DAY}`, { record: d(v).record });
        const line = stakeText(play.stake);
        if ((d(v).result.stake ?? 0) !== play.stake) throw new StepFailed(`The end card has the stake ${dollars(d(v).result.stake ?? 0)}; the race settled ${dollars(play.stake)}`);
        if (line && !d(v).sheetText.includes(line)) throw new StepFailed(`The end card does not show "${line}": "${d(v).sheetText}"`);
        await s.picture('daily-end-card');
        return { ...result, stakeLine: line, card: d(v).sheetText, focus: d(v).focus };
      });
      let cents2 = s.last.earnings.cents;
      const again = await s.step('Press "Again" on the end card: a second start on the same day', async () => {
        await onlyTheShift(s, 'Beside the end card');
        // (the card opens with "Again" lit: Enter presses it, with the second seed the controller's A)
        if (s.o.seed % 2) await s.page.keyboard.press('Enter'); else await s.press(0);
        const v = await s.until('the second attempt', (v) => d(v)?.run?.attempt === 2 && d(v).run.phase === 'pickup', { sim: 15, wall: 90 });
        await s.pass(1.5);
        await onlyTheShift(s, 'In the second shift');
        cents2 = v.earnings.cents;
        const at = Math.hypot(v.car.x - d(v).start.x, v.car.z - d(v).start.z);
        if (at > 6) throw new StepFailed(`The second attempt starts ${at.toFixed(0)} m from the shift's start`);
        return { attempt: d(v).run.attempt, hud: d(v).hud };
      });
      if (again.ok) {
        const play2 = await playShift(s, 'Again: ');
        if (play2.ok) {
          await s.step('Again: the end card and the record', async () => {
            const v = await s.until('the wallet to settle', (v) => v.earnings.cents - cents2 === d(v).result.total + play2.stake, { sim: 20 }).catch(() => s.last);
            const r = checkResult(d(v).result, cents2, v.earnings.cents, { stake: play2.stake });
            if (r.streak !== 1) throw new StepFailed(`Two finishes on one day give a streak of ${r.streak}, not 1`);
            const day = d(v).record.days[DAY];
            if (day.finishes !== 2) throw new StepFailed(`The record counts ${day.finishes} finishes on ${DAY}, not 2`);
            if (day.best !== Math.max(result?.total ?? 0, r.total)) throw new StepFailed(`Today's best is ${dollars(day.best)}, not the higher total`);
            return { ...r, record: day, paid: d(v).record.paid };
          });
          await s.step('Esc closes the end card', () => closeTheCard(s, 'Esc', () => s.page.keyboard.press('Escape')));
        }
      }
      await s.step('Reload: the result and the streak are kept', async () => {
        const before = d(await s.view()).record;
        const v = await s.reload(query);
        const x = d(v);
        if (x.record.lastDay !== DAY || x.record.streak !== before.streak || x.streak !== before.streak) throw new StepFailed(`After a reload the streak is ${x.streak} (record ${x.record.streak}, last day ${x.record.lastDay}); before it was ${before.streak}`, { before, after: x.record });
        if (x.record.days[DAY]?.best !== before.days[DAY]?.best) throw new StepFailed(`After a reload today's best is ${x.record.days[DAY]?.best}, before it was ${before.days[DAY]?.best}`);
        if (!/again/i.test(x.card.go ?? '') || !/best/i.test(x.card.text)) throw new StepFailed(`After a reload the card says "${x.card.text}"`);
        return { day: x.day, card: x.card.text, streak: x.streak, record: x.record.days[DAY], cents: v.earnings.cents };
      });
      await s.step('The board sheet opens and closes with Esc and with the pad\'s B', async () => {
        if (!d(s.last).moreOpen) await s.click('.mc-more-btn');
        await s.click('.daily-card button.small');
        let v = await s.until('the board sheet', (v) => d(v)?.sheet === 'board', { sim: 5, wall: 30 });
        const focus = d(v).focus;
        await s.page.keyboard.press('Escape');
        v = await s.until('Esc to close the board', (v) => d(v)?.sheet === null, { sim: 5, wall: 30 }).catch(() => null);
        const esc = Boolean(v);
        if (!v) await s.eval(() => document.querySelector('.daily-sheet button.go')?.click());
        await s.click('.daily-card button.small');
        await s.until('the board sheet', (v) => d(v)?.sheet === 'board', { sim: 5, wall: 30 });
        await s.press(1); // (a tap was over before a slow machine drew the board)
        v = await s.until('B to close the board', (v) => d(v)?.sheet === null, { sim: 5, wall: 30 }).catch(() => null);
        const pad = Boolean(v);
        if (!esc || !pad) throw new StepFailed(`The board sheet did not close with ${[!esc && 'Esc', !pad && 'the pad\'s B'].filter(Boolean).join(' or ')} (focus when it opened: ${focus})`);
        return { focus, esc, pad, introStill: d(s.last).introShown };
      });
      await s.step('The menu card keeps the keyboard focus', async () => {
        // (a keyboard or pad player moves to the card's button and waits a moment before pressing it)
        await s.eval(() => {
          const b = document.querySelector('.daily-card button.go');
          b?.focus();
          // (what takes the focus away: the blur's caller, and whether the button left the page)
          window.__ptBlur = [];
          b?.addEventListener('blur', (e) => window.__ptBlur.push({ to: e.relatedTarget ? e.relatedTarget.tagName + '.' + e.relatedTarget.className : null, connected: b.isConnected, disabled: b.disabled, cardConnected: Boolean(b.closest('.daily-card')?.isConnected), stack: new Error().stack.split('\n').slice(2, 10).map((l) => l.trim()) }));
        });
        const at0 = d(await s.view()).focus;
        // (the start menu runs no simulation: wait 3 s on the page's own clock)
        const t0 = s.last.clock.virtualMs;
        await s.until('3 s on the menu', (v) => v.clock.virtualMs > t0 + 3000, { wall: 30 });
        const at1 = d(await s.view()).focus;
        if (!/button\.go/.test(at0)) throw new StepFailed(`The card's button did not take the focus (${at0})`);
        if (at1 !== at0) throw new StepFailed(`The focus left the card's button by itself within 3 s (it is on "${at1}"): a keyboard or pad player cannot press it`, { before: at0, after: at1, blur: await s.eval(() => window.__ptBlur) });
        return { at0, at1 };
      });
    },
  },
  {
    id: 'daily-menu-keys',
    title: 'Today\'s shift from the start menu with the keyboard and with the pad',
    query, minutes: 15, page: PAGE, context: { timezoneId: 'America/Los_Angeles' },
    async run(s) {
      /** Move the focus to the card's button as a player does (arrow keys or the d-pad), wait, then press it. */
      async function reach(how) {
        if (!d(s.last).moreOpen) await s.click('.mc-more-btn');
        const steps = [];
        for (let i = 0; i < 20 && !/button\.go/.test(d(await s.view()).focus); i++) {
          if (how === 'keys') await s.page.keyboard.press('ArrowDown'); else await s.tap(13, 4);
          const t0 = s.last.clock.virtualMs;
          await s.until('the focus to move', (v) => v.clock.virtualMs > t0 + 250, { wall: 20 });
          steps.push(d(s.last).focus);
        }
        if (!/button\.go/.test(d(s.last).focus)) throw new StepFailed(`The ${how === 'keys' ? 'arrow keys' : 'd-pad'} did not reach the card's button`, { steps });
        // (a player reads the card for two seconds before pressing)
        const t0 = s.last.clock.virtualMs;
        await s.until('2 s on the card', (v) => v.clock.virtualMs > t0 + 2000, { wall: 30 });
        const held = d(s.last).focus;
        if (how === 'keys') await s.page.keyboard.press('Enter'); else await s.tap(0, 4);
        const v = await s.until('the shift to start', (v) => d(v)?.run?.phase === 'pickup', { sim: 10, wall: 30 }).catch(() => null);
        if (!v) throw new StepFailed(`${how === 'keys' ? 'Enter' : 'The pad\'s A'} on the card did not start the shift (the focus was on "${held}" after 2 s)`, { steps, held });
        return { presses: steps.length, held };
      }
      const open = await s.step('Open the game', async () => { await s.boot(query, { clockAt: sfTime(DAY, '12:00:00') }); return { bootSeconds: s.bootSeconds }; });
      if (!open.ok) return;
      await s.step('The arrow keys to "Start today\'s shift", 2 s, Enter', () => reach('keys'));
      await s.step('Back to the start menu (reload), the d-pad to the button, 2 s, A', async () => { await s.reload(query); return reach('pad'); });
    },
  },
  ...['America/Los_Angeles', 'UTC'].map((zone) => ({
    id: zone === 'UTC' ? 'daily-midnight-utc' : 'daily-midnight-la',
    title: `Today's shift across San Francisco midnight, a streak, a missed day (${zone})`,
    query, minutes: 60, page: PAGE, context: { timezoneId: zone },
    async run(s) {
      const D = addDays(DAY, 1); // the day of the third finish
      const seed = { version: 1, days: { [addDays(D, -2)]: { best: 5000, finishes: 1 }, [addDays(D, -1)]: { best: 6000, finishes: 1 } }, lastDay: addDays(D, -1), streak: 2, longest: 2, streakFrom: addDays(D, -2), claimed: [], paid: [], attempts: {} };
      let cents0 = 0;
      const open = await s.step(`Open the game with a streak of 2, on ${D} at 23:58 in San Francisco`, async () => {
        const v = await s.boot(query, { clockAt: sfTime(D, '23:58:00'), storage: { 'fog-city-daily.v1': JSON.stringify(seed) } });
        const x = d(v);
        if (x.day !== D) throw new StepFailed(`The shift is for ${x.day}, not ${D}`);
        if (x.streak !== 2) throw new StepFailed(`The card shows a streak of ${x.streak}, not 2`, { card: x.card });
        cents0 = v.earnings.cents;
        return { zone, bootSeconds: s.bootSeconds, card: x.card.text, local: await s.eval(() => new Date().toString()) };
      });
      if (!open.ok) return;
      await s.step('Start the shift at 23:59', async () => {
        await s.setDate(sfTime(D, '23:59:00'));
        const { v } = await startFromMenu(s);
        return { day: d(v).day, attempt: d(v).run.attempt };
      });
      if (d(s.last)?.run?.phase !== 'pickup') return;
      const play = await playShift(s);
      if (!play.ok) return;
      await s.step('The finish after midnight counts once, on the day it started', async () => {
        const v = await s.until('the wallet to settle', (v) => v.earnings.cents - cents0 === d(v).result.total + play.stake + REWARD3.cents, { sim: 20 }).catch(() => s.last);
        const now = await s.eval(() => Date.now());
        if (now < sfTime(addDays(D, 1), '00:00:00')) throw new StepFailed('The shift ended before midnight: the run did not cross the day change', { now });
        const r = checkResult(d(v).result, cents0, v.earnings.cents, { rewards: REWARD3.cents, stake: play.stake });
        if (r.streak !== 3) throw new StepFailed(`The streak after the third day is ${r.streak}, not 3`, { record: d(v).record });
        if (d(v).record.lastDay !== D || d(v).result.day !== D) throw new StepFailed(`The finish counted on ${d(v).record.lastDay} (card day ${d(v).result.day}), not ${D}`);
        const unlock = d(v).unlocks?.unlocks?.find((u) => u.kind === REWARD3.unlock.kind && u.id === REWARD3.unlock.id);
        if (!unlock) throw new StepFailed(`The 3-day streak reward (${REWARD3.name}, ${REWARD3.unlock.id}) is not in the unlocks`, { unlocks: d(v).unlocks });
        return { ...r, finishedAt: new Date(now).toISOString(), claimed: d(v).record.claimed };
      });
      const byPad = zone !== 'UTC';
      await s.step(`${byPad ? 'The pad\'s B' : 'Esc'} closes the end card`, () => closeTheCard(s, byPad ? 'B' : 'Esc', () => (byPad ? s.press(1) : s.page.keyboard.press('Escape'))));
      await s.step('After midnight the card shows the new day and keeps the streak', async () => {
        const t0 = s.last.clock.virtualMs;
        await s.until('2 s', (v) => v.clock.virtualMs > t0 + 2000, { wall: 30 });
        const v = await s.view(), x = d(v);
        if (x.day !== addDays(D, 1)) throw new StepFailed(`After midnight the shift is still for ${x.day}, not ${addDays(D, 1)}`);
        if (x.streak !== 3) throw new StepFailed(`On the next day the streak shows ${x.streak}, not 3`);
        return { day: x.day, streak: x.streak, card: x.card?.text ?? null };
      });
      await s.step('Reload on the next day: the streak is kept', async () => {
        const v = await s.reload(query);
        const x = d(v);
        if (x.day !== addDays(D, 1) || x.streak !== 3) throw new StepFailed(`After a reload: day ${x.day}, streak ${x.streak} (want ${addDays(D, 1)}, 3)`, { card: x.card });
        if (!/start today/i.test(x.card.go ?? '')) throw new StepFailed(`The new day's card button says "${x.card.go}", not "Start today's shift"`);
        return { card: x.card.text };
      });
      await s.step('A missed day ends the streak', async () => {
        await s.setDate(sfTime(addDays(D, 2), '12:00:00'));
        const v = await s.until('the card to show the day after the missed day', (v) => d(v)?.day === addDays(D, 2), { sim: 5, wall: 30 });
        const x = d(v);
        if (x.streak !== 0) throw new StepFailed(`After a missed day the streak shows ${x.streak}, not 0`, { card: x.card });
        return { day: x.day, card: x.card.text, streakText: x.card.streak };
      });
    },
  })),
];
