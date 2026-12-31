// The races a player can start, one scenario for each course of the race list, and Race Dax from the menu.
// A player drives from a start near the course, presses T (the list of courses opens, nearest first),
// presses the course's number, waits through the countdown, races to the line, reads the result card,
// sees the purse on the meter, takes one rematch (the card's Rematch button), goes "Back to the shift",
// and then books a fare and drives it for 200 m: a race must leave the player a way back to the fares.
import { HAND } from '../bot-core.mjs';
import { START_RACE, StepFailed } from '../session.mjs';
import { askRider } from './fares.mjs';

const dollars = (cents) => (cents < 0 ? '−$' : '$') + (Math.abs(cents) / 100).toFixed(2);
const page = new URL('./races.page.js', import.meta.url);
const RACING = ['grid', 'countdown', 'racing'];
/** field.mjs PURSE: what each place pays (cents). */
export const PURSE = [50000, 25000, 10000, 5000, 0, 0, 0, 0];
/** chase.mjs CHASE: the Presidio chase after the north course can pay a catch bonus or cancel the loss. */
const CHASE_MONEY = [0, 20000, 100000];
/**
 * race/ladder.mjs PRIZE (the race ladder, PR 323): a course with a level pays by place alone, with no Dax stake
 * and no purse. 1st pays more on each level; 4th or worse the player pays; leaving a race costs nothing.
 */
export const LADDER = Object.freeze({ first: 100000, firstStep: 25000, second: 50000, third: 20000, back: Object.freeze([-25000, -50000, -75000, -100000, -100000]), forfeit: 0 });

/**
 * What a ladder race of `level` pays for `position` (1 is first) of `cars`, or for a forfeit: cents, negative is
 * paid. In a field bigger than eight the losses spread over the places from 4th back (race/ladder.mjs prizeFor,
 * PR 334: of 24 cars 4th to 8th pay $250, 9th to 12th $500, 13th to 16th $750, the rest $1,000; software graphics,
 * as on the bots' machines, races 10 cars). In eight cars 4th to 8th pay $250, $500, $750, $1,000, $1,000.
 */
export function ladderPrize(position, level, how = 'line', cars = 8) {
  if (how === 'forfeit') return LADDER.forfeit;
  if (position === 1) return LADDER.first + LADDER.firstStep * (Math.round(level) - 1);
  if (position === 2) return LADDER.second;
  if (position === 3) return LADDER.third;
  const back = LADDER.back.length;
  return LADDER.back[Math.min(Math.floor(Math.max(0, position - 4) * back / Math.max(back, cars - 3)), back - 1)];
}

/** The courses of the race list (race/courses.mjs COURSES) and the menu start nearest each. */
export const COURSES = {
  north: { start: 'ferry', name: 'Ferry Building to the Marina' },
  opening: { start: 'ferry', name: 'Ferry Building to Marina Boulevard' },
  wharf: { start: 'wharf', name: 'Fisherman\'s Wharf sprint' },
  ggp: { start: 'inner-sunset', name: 'Golden Gate Park loop' },
  alamo: { start: 'hayes-valley', name: 'Alamo Square and the Panhandle' },
  hills: { start: 'filbert-crest', name: 'Russian Hill' },
  ocean: { start: 'inner-sunset', name: 'Ocean Beach circuit' },
  'south-beach': { start: 'south-beach', name: 'South Beach sprint' },
  'golden-gate': { start: 'lincoln-boulevard', name: 'Golden Gate sprint' },
  castro: { start: 'castro', name: 'Castro and Dolores Park' },
  coit: { start: 'north-beach', name: 'Chinatown to Telegraph Hill' },
  lombard: { start: 'filbert-crest', name: 'Lombard Street' },
  california: { start: 'pacific-heights', name: 'California Street' },
  market: { start: 'castro', name: 'Market Street' },
  // (the long flat races for a smart trainer, issue 840: off the ladder, 10 to 22 km)
  'park-beach': { start: 'inner-sunset', name: 'Golden Gate Park to Lake Merced' },
  'ocean-loop': { start: 'inner-sunset', name: 'Great Highway loop' },
  'geary-beach': { start: 'inner-richmond', name: 'Geary Boulevard to the beach' },
};

/**
 * What the meter must gain when a race ends: the stake (±$1,000, `deltaCents`) and the purse by place. On
 * the north course the chase can add $200 (a catch) or $1,000 (an escape). A ladder race (`level` 1 or more:
 * the course's level, 0 off the ladder and in the daily shift's race for Dax's stake) pays its prize by place
 * alone. Returns null when `gained` is right, else the reason.
 */
export function purseCheck({ gained, deltaCents, position, how, north = false, rematch = false, openingRun = false, level = 0, cars = 8 }) {
  if (level >= 1 && !rematch && !openingRun) {
    const prize = ladderPrize(position, level, how, cars);
    return gained === prize ? null : `the meter gained ${dollars(gained)}, not ${dollars(prize)} (a level ${level} race of ${cars} cars pays ${dollars(prize)} for ${how === 'forfeit' ? 'a forfeit' : 'place ' + position}, with no stake or purse)`;
  }
  const purse = openingRun || rematch || how === 'forfeit' ? 0 : PURSE[position - 1] ?? 0;
  const want = deltaCents + purse;
  const extras = north ? CHASE_MONEY : [0];
  if (extras.some((x) => gained === want + x)) return null;
  return `the meter gained ${dollars(gained)}, not ${dollars(want)} (stake ${dollars(deltaCents)}, purse ${dollars(purse)} for place ${position}${north ? ', with or without the chase money' : ''})`;
}

/** Open the game at `start` and press Drive. */
export async function openAndDrive(s, start, query = {}) {
  return s.step('Open the game and press Drive', async () => {
    const v = await s.boot({ view: start, ...query });
    if (v.mode === 'intro') await s.click('#drive');
    const d = await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
    return { bootSeconds: s.bootSeconds, at: { x: Math.round(d.car.x), z: Math.round(d.car.z) }, cents: d.earnings.cents };
  });
}

/** T opens the list of courses; the course's number picks it. Returns the step. */
export async function pickCourse(s, id) {
  return s.step(`Press T and pick "${COURSES[id]?.name ?? id}"`, async () => {
    await s.goal({ kind: 'brake' });
    await s.until('the car to stand', (v) => Math.abs(v.car.speed) < .5, { sim: 15 });
    // (the screen of the first moment after "Drive" still has the page's own words: a look then found no button)
    await s.until('the Start race button', (v) => v.extra.raceUi?.button?.shown, { sim: 5, wall: 60 }).catch(() => {});
    const b = (await s.view()).extra.raceUi?.button;
    if (!b?.shown) throw new StepFailed('The Start race button is not shown', { button: b });
    if (b.disabled) throw new StepFailed(`The Start race button is disabled: "${b.label}"`, { button: b });
    await s.key('t');
    const v = await s.until('the course list', (v) => v.extra.raceUi?.list, { sim: 5, wall: 30 });
    const items = v.race.menu ?? null;
    const rows = v.extra.raceUi.list;
    const n = rows.findIndex((r) => r.includes(COURSES[id]?.name ?? id));
    if (n < 0) throw new StepFailed(`The course list has no "${COURSES[id]?.name ?? id}"`, { rows });
    // (far from the course's start the game takes the car to the grid: that jump is the game's, not a finding)
    await s.quiet('moved', 15);
    await s.key(String(n + 1));
    const g = await s.until('the race to start', (v) => v.race.phase !== 'idle' && v.race.phase !== 'offered', { sim: 10, wall: 60 });
    if (g.race.course !== id) throw new StepFailed(`The race is on "${g.race.course}", not "${id}"`);
    return { row: n + 1, label: rows[n].replace(/^.*?\d\. /, ''), button: b.label, items };
  });
}

/** How many rivals are out of the race, by what took them: { rocket: 14, crash: 1 }. */
const rivalsOut = () => {
  const n = {};
  for (const o of window.__waterfront.info().race.field.out ?? []) if (o.state === 'out') n[o.how] = (n[o.how] ?? 0) + 1;
  return n;
};

/**
 * One race from the grid to its result card: the countdown, the race, the result, the purse on the meter.
 * Returns { ok, place, of, seconds, card } (ok false when a step failed). `again`: the course was driven to the line before, so the
 * time against that run shows, and the sign of the next turn stands under it.
 */
export async function raceOnce(s, label, { north = false, again = false } = {}) {
  const before = (await s.view()).earnings.cents;
  const grid = await s.step(`${label}: the countdown`, async () => {
    await s.goal({ kind: 'race', launch: true });
    // (the grid waits for the city round it and for Dax to pull up: that wait is real time)
    const go = await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300,
      fail: (v) => (!RACING.includes(v.race.phase) ? `the race went to "${v.race.phase}" before the green light` : null) });
    return { greenAt: +go.t.toFixed(1), finish: Math.round(go.race.finish), start: { x: Math.round(go.car.x), z: Math.round(go.car.z) } };
  });
  if (!grid.ok) return { ok: false };
  const race = await s.step(`${label}: race to the line`, async () => {
    const over = (v) => !RACING.includes(v.race.phase), progress = (v) => v.race.s;
    let ghost;
    if (again) {
      // (California Street has no turn, and so no sign of one: there the time alone counts)
      ghost = null;
      const seen = await s.drive('the time against the last run, with the sign of a turn', { kind: 'race' }, (v) => { ghost = v.extra.raceUi?.ghost ?? ghost; return ghost?.turn || over(v); }, { sim: 300, progress, stall: 75 });
      if (ghost && !over(seen)) await s.picture('ghost');
    }
    const v = await s.drive('the finish line', { kind: 'race' }, over, { sim: 900, progress, stall: 75 });
    if (ghost === null) throw new StepFailed('No time against the last run shows in the rematch');
    if (ghost?.over) throw new StepFailed(`The sign of the next turn lies ${ghost.over} px on the time against the last run`, ghost);
    // (no time: the race was over before this driver came to the line, 40 s behind the first car)
    const crossed = await s.eval(() => window.__waterfront.info().race.field.crossed?.player ?? null);
    return { ...(ghost && { ghost: ghost.text }), crossed, seconds: +v.race.seconds.toFixed(1), metres: Math.round(v.race.s), respawns: v.race.respawns, rockets: v.race.rockets, phase: v.race.phase, rivalsOut: await s.eval(rivalsOut) };
  });
  if (!race.ok) return { ok: false };
  const result = await s.step(`${label}: the result card and the purse`, async () => {
    // (on the north course the Presidio chase runs before the card: the bot keeps on the course. After another race it
    // slows down, as a player does: with no input the taxi rolled on for 270 m, into a lamp post on the Embarcadero)
    if (!north) await s.goal({ kind: 'brake', force: .4 });
    const v = await s.until('the result card', (v) => v.race.phase === 'result' || v.race.phase === 'idle', { sim: north ? 200 : 30 });
    if (v.race.phase !== 'result') throw new StepFailed(`The race went to "${v.race.phase}" with no result card`, { race: v.race });
    const card = v.extra.raceUi?.card;
    if (!card) throw new StepFailed('The race is in its result phase but the result card is not shown', { ui: v.extra.raceUi });
    if (!v.extra.raceUi.actions) throw new StepFailed('The result card has no Rematch and Back buttons', { ui: v.extra.raceUi });
    const r = v.race.result;
    // (the meter is paid through a promise: give it a moment)
    // (the stake and the purse are two meter adjustments, each paid through a promise: wait until the sum is right, 4 s at most)
    const check = (w) => purseCheck({ gained: w.earnings.cents - before, deltaCents: v.race.deltaCents ?? 0, position: r?.position, how: v.race.how, north, level: v.race.level ?? 0, cars: r?.order?.length || 8 });
    const paid = await s.until('the money on the meter', (w) => !check(w), { sim: 4 }).catch(() => s.last);
    const gained = paid.earnings.cents - before;
    const why = check(paid);
    const out = { place: r?.position, of: r?.order?.length, how: v.race.how, winner: v.race.winner, purse: r?.purse ?? null, stake: v.race.deltaCents, gained, title: card.title, ...(v.race.level ? { level: v.race.level } : {}) };
    if (why) throw new StepFailed(`The purse is wrong: ${why}`, out);
    return out;
  });
  return { ok: result.ok, ...(result.result ?? {}), seconds: race.result?.seconds, crossed: race.result?.crossed ?? null };
}

/** After the card: the purse must not be paid again; the race must let go (`race.locked` false). */
async function paidOnce(s, label) {
  return s.step(`${label}: paid once, the race lets go`, async () => {
    // (count from the end of the race: a race that ends late books its stake then, and that is no second payment)
    const v = await s.until('the race to end', (v) => v.race.phase === 'idle', { sim: 20 });
    const settled = await s.pass(2);
    const before = settled.earnings.cents;
    const later = await s.pass(8);
    if (later.earnings.cents !== before) throw new StepFailed(`The meter changed by ${dollars(later.earnings.cents - before)} after the result card`, { before, after: later.earnings.cents });
    if (later.race.locked) throw new StepFailed('race.locked stays true after the race ended');
    return { cents: later.earnings.cents, endedAt: +v.t.toFixed(1) };
  });
}

/** A fare after the race: X on the pad asks for a rider; the bot drives 200 m of its route. */
export async function fareAfter(s) {
  const booked = await s.step('Book a fare after the race', async () => {
    // (X books a person who stands on the sidewalk ahead: on a quiet street a player drives on and asks again)
    await s.goal({ kind: 'route' });
    let asked = -100;
    const t0 = s.last.t;
    const v = await s.until('a booking', (v) => v.fare.phase === 'pickup' && v.fare.target, { sim: 150,
      fail: (v) => { if (v.t - asked > 8) { asked = v.t; askRider(s).catch(() => {}); } return null; } });
    await s.goal({ kind: 'brake' });
    return { pickup: v.fare.booking.pickup, drop: v.fare.booking.drop, quote: v.fare.quote, route: Math.round(v.route.length), askedFor: +(v.t - t0).toFixed(1) };
  });
  if (!booked.ok) return;
  await s.step('Drive the fare for 200 m', async () => {
    // (it drives on past the rider, and the game calls such a pickup off: waterfront/pickup-left.mjs)
    await s.quiet('fare-ended-unpaid', 150);
    const from = s.last.route.s;
    const v = await s.drive('200 m of the fare route', { kind: 'route' }, (v) => v.route.s > from + 200 || v.fare.phase === 'drop', { sim: 150, progress: (v) => v.route.s, stall: 60 });
    await s.goal({ kind: 'brake' });
    return { metres: Math.round(v.route.s - from), phase: v.fare.phase };
  });
}

/** The car stands, and no pedal is down: a card over the road takes A only then (waterfront/pad-buttons.mjs cardPad). */
async function rest(s) {
  await s.goal({ kind: 'brake' });
  await s.until('the car to stand', (v) => Math.abs(v.car.speed) < 1, { sim: 6 });
  await s.goal({ kind: 'idle' });
}

function courseScenario(id) {
  const c = COURSES[id];
  return {
    id: 'race-' + id, task: '#475',
    title: `Race ${c.name}: start from the list, race, result, purse, rematch, back to the fares`,
    query: { view: c.start },
    page,
    minutes: 60,
    async run(s) {
      const open = await openAndDrive(s, c.start);
      if (!open.ok) return;
      const pick = await pickCourse(s, id);
      if (!pick.ok) return;
      const first = await raceOnce(s, 'Race 1', { north: id === 'north' });
      if (!first.ok) return;
      // (every other course with the controller: D-pad → lights "Race again" in the choice after the race, race-end/, and A takes
      // it; the rest with a click on that button)
      const byPad = Object.keys(COURSES).indexOf(id) % 2 === 0;
      const re = await s.step(byPad ? 'Race again with D-pad → and A' : 'Press Race again', async () => {
        await s.quiet('moved', 15);
        if (byPad) await rest(s).then(() => s.tap(HAND.gun, 10)).then(() => s.tap(HAND.choose, 10)); else await s.click('#race-end-choice [data-id="again"]');
        const v = await s.until('the rematch grid', (v) => RACING.includes(v.race.phase), { sim: 15 });
        if (v.race.course !== id) throw new StepFailed(`The rematch is on "${v.race.course}", not "${id}"`);
        return { phase: v.race.phase, at: { x: Math.round(v.car.x), z: Math.round(v.car.z) } };
      });
      if (re.ok) {
        const second = await raceOnce(s, 'Rematch', { north: id === 'north', again: first.crossed !== null });
        if (second.ok) {
          await s.step('Press "Back to the shift"', async () => {
            await s.click('#race-back');
            const v = await s.until('the card to close', (v) => v.race.phase === 'idle' && !v.extra.raceUi?.card, { sim: 5 });
            return { cents: v.earnings.cents };
          });
        }
      }
      await paidOnce(s, 'After the races');
      await fareAfter(s);
    },
  };
}

export const scenarios = [
  ...Object.keys(COURSES).map(courseScenario),
  {
    id: 'race-dax', task: '#475',
    title: 'Race Dax from the menu: Menu, "Race Dax", honk to accept, race, chase, the card closes by itself, a fare',
    query: { view: 'ferry' },
    page,
    minutes: 50,
    async run(s) {
      const open = await openAndDrive(s, 'ferry');
      if (!open.ok) return;
      const offer = await s.step('Menu, then "Race Dax"', async () => {
        await s.goal({ kind: 'brake' });
        await s.until('the car to stand', (v) => Math.abs(v.car.speed) < .5, { sim: 15 });
        await s.key('Escape');
        await s.until('the menu', (v) => v.menuOpen, { sim: 5, wall: 30 });
        await s.click('#race-dax');
        const v = await s.until('the offer card', (v) => v.race.phase === 'offered', { sim: 5 });
        if (v.menuOpen) throw new StepFailed('The menu stays open over the offer card');
        return { card: v.extra.raceUi?.card?.title ?? null, notice: v.extra.raceUi?.notice ?? null };
      });
      if (!offer.ok) return;
      const accept = await s.step('Honk to accept (a click of the right stick)', async () => {
        await s.pass(1.5);
        await s.quiet('moved', 15);
        await s.tap(HAND.horn, 10);
        const v = await s.until('the grid', (v) => RACING.includes(v.race.phase), { sim: 6,
          fail: (v) => (v.race.phase === 'idle' ? 'the offer ran out' : null) });
        return { course: v.race.course };
      });
      if (!accept.ok) return;
      const r = await raceOnce(s, 'Race Dax', { north: s.last.race.course === 'north' });
      if (!r.ok) return;
      await s.step('The result card closes by itself', async () => {
        const v = await s.until('the card to go', (v) => v.race.phase === 'idle' && !v.extra.raceUi?.card, { sim: 15 });
        return { cents: v.earnings.cents, locked: v.race.locked };
      });
      await fareAfter(s);
    },
  },
];

/** Wait in real time with the game paused (the sim does not step): `ms` real milliseconds. */
const realWait = (ms) => new Promise((r) => setTimeout(r, ms));

scenarios.push({
  id: 'race-rules', task: '#475',
  title: 'The rules of a race on the Fisherman\'s Wharf sprint: R, the pause menu, the help for a car that stands, a forfeit, and Start race with a fare on board',
  query: { view: 'wharf' },
  page,
  minutes: 45,
  async run(s) {
    const open = await openAndDrive(s, 'wharf');
    if (!open.ok) return;
    const pick = await pickCourse(s, 'wharf');
    if (!pick.ok) return;
    const go = await s.step('The countdown', async () => {
      await s.goal({ kind: 'race', launch: true });
      const v = await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300 });
      return { greenAt: +v.t.toFixed(1) };
    });
    if (!go.ok) return;
    await s.step('Race for 25 s', async () => {
      const v0 = s.last;
      const v = await s.drive('25 s of racing', { kind: 'race' }, (v) => v.t > v0.t + 25 || v.race.phase !== 'racing', { sim: 40, progress: (v) => v.race.s, stall: 20 });
      return { metres: Math.round(v.race.s) };
    });
    await s.step('Press R in the race', async () => {
      const a = await s.view();
      await s.quiet('moved', 5);
      await s.quiet('reset-pressed', 5);
      await s.key('r');
      const b = await s.pass(2);
      if (b.race.phase !== 'racing') throw new StepFailed(`R ended the race: phase "${b.race.phase}"`);
      if (b.race.s < a.race.s - 60) throw new StepFailed(`R took the car back ${Math.round(a.race.s - b.race.s)} m on the course`);
      return { before: { s: Math.round(a.race.s), x: Math.round(a.car.x), z: Math.round(a.car.z), speed: +a.car.speed.toFixed(1) }, after: { s: Math.round(b.race.s), x: Math.round(b.car.x), z: Math.round(b.car.z), speed: +b.car.speed.toFixed(1) }, respawns: b.race.respawns };
    });
    await s.step('Open the menu in the race (Escape): the race stops; close it: 3, 2, 1, the race goes on', async () => {
      await s.key('Escape');
      const a = await s.until('the menu', (v) => v.menuOpen, { sim: 3, wall: 20 });
      await realWait(4000);
      const b = await s.view();
      const held = b.tick - a.tick;
      // (the digits are watched in the page: the count-in lasts 1.5 s of drawn frames, shorter than a slow look)
      await s.eval(() => window.__pt.watchCount(true));
      await s.key('Escape');
      const c = await s.until('the menu to close', (v) => !v.menuOpen, { wall: 20, sim: 5 });
      const d = await s.pass(3);
      const digits = await s.eval(() => window.__pt.watchCount(false));
      const counted = digits.length ? digits.join(', ') : c.extra.raceUi.count;
      if (held > 3) throw new StepFailed(`The race ran ${held} ticks with the menu open`);
      if (!counted) throw new StepFailed('No 3, 2, 1 count-in after the menu closed', { ui: c.extra.raceUi, digits, after: d.race.phase });
      if (d.race.phase !== 'racing') throw new StepFailed(`After the pause the race is "${d.race.phase}"`);
      return { ticksWithMenu: held, countIn: counted, phase: d.race.phase };
    });
    await s.step('Stand still in the race: the game offers help and puts the car back on the course', async () => {
      const a = await s.view();
      // (brake to a stop, then let go: brake held at a stand is reverse in the race tune)
      await s.goal({ kind: 'brake' });
      await s.until('the car to stop', (v) => Math.abs(v.car.speed) < 1, { sim: 15, every: 150 });
      await s.goal({ kind: 'idle' });
      const v = await s.until('the help', (v) => v.race.respawns > a.race.respawns || v.race.phase !== 'racing', { sim: 20 });
      if (v.race.phase !== 'racing') throw new StepFailed(`The race went to "${v.race.phase}"`);
      return { respawnsBefore: a.race.respawns, respawns: v.race.respawns, after: +(v.t - a.t).toFixed(1) };
    });
    await s.step('Race on for 15 s', async () => {
      const v0 = await s.view();
      const v = await s.drive('15 s of racing', { kind: 'race' }, (v) => v.t > v0.t + 15 || v.race.phase !== 'racing', { sim: 25, progress: (v) => v.race.s, stall: 20 });
      return { metres: Math.round(v.race.s - v0.race.s) };
    });
    const forfeit = await s.step('Leave the race: Menu, "Restart drive", free of charge', async () => {
      const before = (await s.view()).earnings.cents;
      await s.goal({ kind: 'brake' });
      await s.key('Escape');
      await s.until('the menu', (v) => v.menuOpen, { sim: 3, wall: 20 });
      await s.quiet('moved', 10);
      await s.click('#restart');
      const v = await s.until('the race to end', (v) => !RACING.includes(v.race.phase), { sim: 10 });
      const paid = await s.until('a loss on the meter', (w) => w.earnings.cents !== before, { sim: 5 }).catch(() => s.last);
      const gained = paid.earnings.cents - before;
      const out = { phase: v.race.phase, how: v.race.how, gained, card: v.extra.raceUi.card?.title ?? null, menuOpen: paid.menuOpen };
      if (v.race.how !== 'forfeit') throw new StepFailed(`The race ended "${v.race.how}", not as a forfeit`, out);
      if (gained !== 0) throw new StepFailed(`Leaving the race cost ${dollars(-gained)}; it is free (owner, 2026-12-24)`, out);
      return out;
    });
    if (forfeit.ok) {
      await s.step('Close the result', async () => {
        const v0 = await s.view();
        if (v0.menuOpen) await s.key('Escape');
        // (a race that was left shows no card, and its other cars drive on for a few seconds: race/state.mjs wasLeft)
        const v = await s.until('the race to be over', (v) => v.race.phase === 'result' || v.race.phase === 'idle', { sim: 10 });
        if (v.extra.raceUi.card) throw new StepFailed('A race that was left shows a result card', v.extra.raceUi.card);
        const w = await s.until('free driving', (v) => v.race.phase === 'idle' && !v.race.locked, { sim: 15 });
        return { cents: w.earnings.cents };
      });
    }
    const booked = await s.step('Book a fare', async () => {
      let asked = -100;
      const v = await s.until('a booking', (v) => v.fare.phase === 'pickup' && v.fare.target, { sim: 45,
        fail: (v) => { if (v.t - asked > 8) { asked = v.t; askRider(s).catch(() => {}); } return null; } });
      return { pickup: v.fare.booking.pickup };
    });
    if (!booked.ok) return;
    // (two rules, the second from the full game thread's next pull request on: no race while a rider is booked, and the button
    // says why; or T opens the list, and a race that starts lets the rider out)
    await s.step('Press T with a fare booked: the button says why there is no race, or the race lets the rider out', async () => {
      await s.key('t');
      const v = await s.pass(2);
      const out = { phase: v.race.phase, list: v.extra.raceUi.list, button: v.extra.raceUi.button, notice: v.extra.raceUi.notice, fare: v.fare.phase };
      if (v.race.phase === 'idle' && !v.extra.raceUi.list) {
        if (!v.extra.raceUi.button?.disabled) throw new StepFailed('T started no race with a fare booked, and the Start race button does not say why', out);
        return out;
      }
      await s.quiet('moved', 15);
      await s.quiet('fare-ended-unpaid', 15);
      if (v.extra.raceUi.list) await s.key('1');
      const r = await s.until('the race to start', (v) => RACING.includes(v.race.phase), { sim: 15, wall: 60 });
      if (r.fare.target) throw new StepFailed(`The race started and the fare is still "${r.fare.phase}"`, out);
      return { ...out, course: r.race.course, fareAfter: r.fare.phase };
    });
  },
});

scenarios.push({
  id: 'race-after-opening', task: '#475',
  title: 'A race right after the opening race: the Marina pickup it books, Cancel fare in the menu, T, a race from the list',
  query: { opening: '1' },
  page,
  minutes: 40,
  async run(s) {
    const open = await s.step('Open the game, press "Start race"', async () => {
      await s.boot({ opening: '1' });
      await s.click(START_RACE);
      await s.until('the opening race', (v) => v.mode === 'driver' && v.race.phase !== 'idle', { sim: 20, wall: 90 });
      await s.goal({ kind: 'race', launch: true });
      const v = await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300 });
      return { course: v.race.course };
    });
    if (!open.ok) return;
    const race = await s.step('The opening race', async () => {
      const v = await s.drive('the finish line', { kind: 'race' }, (v) => !RACING.includes(v.race.phase), { sim: 900, progress: (v) => v.race.s, stall: 75 });
      const end = await s.until('the race to end', (v) => v.race.phase === 'idle', { sim: 30 });
      return { seconds: +v.race.seconds.toFixed(1), place: end.race.result?.position, cents: end.earnings.cents };
    });
    if (!race.ok) return;
    const pickup = await s.step('T with the Marina pickup booked', async () => {
      await s.goal({ kind: 'brake' });
      const v0 = await s.until('the pickup', (v) => v.fare.phase === 'pickup', { sim: 15 });
      await s.key('t');
      const v = await s.pass(2);
      return { fare: v0.fare.booking?.pickup, phase: v.race.phase, list: Boolean(v.extra.raceUi.list), button: v.extra.raceUi.button };
    });
    if (!pickup.ok) return;
    await s.step('Menu, "Cancel fare"', async () => {
      await s.key('Escape');
      await s.until('the menu', (v) => v.menuOpen, { sim: 3, wall: 20 });
      await s.quiet('fare-ended-unpaid', 10); // (the player calls the fare off: no pay is right)
      await s.click('#fare');
      // (the button may close the menu itself; Escape only when it is still open)
      const after = await s.pass(.5);
      const closedItself = !after.menuOpen;
      if (after.menuOpen) await s.key('Escape');
      const v = await s.until('no fare, the menu closed', (v) => !v.fare.target && !v.menuOpen, { sim: 10, wall: 30 });
      return { phase: v.fare.phase, cents: v.earnings.cents, closedItself };
    });
    const pick = await s.step('T, then the first course of the list', async () => {
      await s.key('t');
      const v = await s.until('the course list', (v) => v.extra.raceUi?.list, { sim: 5, wall: 30 });
      await s.quiet('moved', 15);
      await s.key('1');
      const g = await s.until('the race to start', (v) => RACING.includes(v.race.phase), { sim: 10, wall: 60 });
      return { first: v.race.menu?.[0] ?? null, course: g.race.course };
    });
    if (!pick.ok) return;
    const r = await raceOnce(s, 'Race 2', { north: s.last.race.course === 'north' });
    if (r.ok) await paidOnce(s, 'After race 2');
  },
});

scenarios.push({
  id: 'race-pad', task: '#475',
  title: 'A race with the pad only, from Fisherman\'s Wharf: View opens the course list and starts a course; after the race B closes the list and opens no door, and then a boost starts nothing',
  query: { view: 'wharf' },
  page: [page, new URL('../pad.page.js', import.meta.url)],
  minutes: 30,
  async run(s) {
    const open = await openAndDrive(s, 'wharf');
    if (!open.ok) return;
    const list = await s.step('View opens the course list; the d-pad, then View again', async () => {
      await s.goal({ kind: 'brake' });
      await s.until('the car to stand', (v) => Math.abs(v.car.speed) < .5, { sim: 15, every: 150 });
      await s.goal({ kind: 'idle' });
      await s.tap(8, 40); // (View is read once a drawn frame, not once a sim step: hold it for several frames)
      const v = await s.until('the course list', (v) => v.extra.raceUi?.list, { sim: 5, wall: 30 });
      // (a pad player tries to move to row 2: d-pad down, button 13)
      await s.tap(13, 40);
      await s.pass(1.5); // (both taps let go before the next View press: the game acts on a new press)
      await s.quiet('moved', 15);
      await s.tap(8, 40); // (View is read once a drawn frame, not once a sim step: hold it for several frames)
      const g = await s.until('the race to start', (v) => RACING.includes(v.race.phase), { sim: 10, wall: 60 });
      const out = { rows: v.race.menu?.map((r) => r.id), course: g.race.course, row2: v.race.menu?.[1]?.id ?? null, gotRow2: g.race.course === v.race.menu?.[1]?.id };
      if (!out.gotRow2) throw new StepFailed(`The d-pad did not move to row 2: the race is on "${out.course}", not "${out.row2}"`, out);
      return out;
    });
    if (!list.ok) return;
    const r = await raceOnce(s, 'Race');
    if (!r.ok) return;
    // (Since PR 860 a list stands there after a race and says "A go, B close": A takes its lit row at any speed. What a boost may
    //  not do is start a race once that list is closed.)
    await s.step('B closes the list after the race, and opens no door', async () => {
      // (from a car at rest: at 90 mph without a driver the next wall throws the player out of it, and that is no door that B opened)
      await rest(s);
      const { race: { phase } } = await s.view();
      if (phase !== 'result') throw new StepFailed(`The result was gone before B (the race is "${phase}")`);
      const up = () => s.eval(() => globalThis.__fogRaceEnd?.up?.() ?? null);
      const list = await up();
      await s.tap(1, 40);
      const v = await s.pass(1.5);
      const out = { phase: v.race.phase, list, listAfter: await up(), card: Boolean(v.extra.raceUi?.card), onFoot: Boolean(v.onFoot), mode: v.mode };
      if (out.phase === 'result' || out.card || out.listAfter) throw new StepFailed('B did not close the list after the race', out);
      if (out.onFoot) throw new StepFailed('B on the list after the race also opened the door', out);
      return out;
    });
    await s.step('Then A with the gas down starts no race', async () => {
      await s.goal({ kind: 'pad', buttons: { [HAND.gas]: 1 } }); await s.pass(.4);
      await s.tap(HAND.boost, 10); await s.pass(.6);
      const v = await s.view();
      if (v.race.phase !== 'idle') throw new StepFailed(`A on the gas took the race from "idle" to "${v.race.phase}"`, { race: v.race });
      return { mph: Math.round(v.car.speed * 2.237) };
    });
  },
});
