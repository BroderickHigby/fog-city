// The whole game in one page, the way a player spends the first evening with a controller: the start menu, the first race, five rides, a
// race from the list, a fight with the robots from the driver's seat and on foot, and the drive that goes on after it. Every part has a
// robot of its own. This one finds what shows only when one part follows the other: a card that stays, a gun that is still out, a rider
// who blocks a race, money that is booked twice, a page that breaks after a quarter of an hour. Play it on every copy in which several
// pull requests are joined, before that copy goes in:
//   node scripts/qa/waterfront/playthrough/run.mjs --dist BUILD --scenario whole-game --seed 1 --out DIR
// The seed names the district of the first race (seed 1 the Ferry Building, 2 the Golden Gate Bridge, and so on), PT_START names it by
// its id (waterfront/sticky/opening-starts.mjs).
import { HAND } from '../bot-core.mjs';
import { StepFailed } from '../session.mjs';
import { driveFare } from './fares.mjs';
import { RAY, fight, gunLook, padHands, wait } from './guns.mjs';
import { INPUTS, dropFare, look, mark } from './menus.mjs';
import { raceOnce } from './races.mjs';
import { nearestStreet } from './on-foot.mjs';
import { densify, loadRoads, streetGraph, wayOn } from './street-plan.mjs';

const game = await import('../../../../../waterfront/sticky/opening-starts.mjs').catch(() => null);
const RACING = ['grid', 'countdown', 'racing'], RIDES = 5, MPH = 2.23694;
/** From so near its middle the car's door opens (m). */
const REACH = 3;
const dollars = (cents) => (cents < 0 ? '-$' : '$') + (Math.abs(cents) / 100).toFixed(2);

/** The district of the first race for this seed; null for a game that has only one. */
export const startOf = (seed, ids = game?.DRAWN_STARTS ?? []) => (ids.length ? ids[(((seed - 1) % ids.length) + ids.length) % ids.length] : null);

/** What an evening must have had: `rides` paid of the five, the races that came to their line, the robots beaten. '' when all is there. */
export function eveningWrong({ rides, races, robots, errors }) {
  const bad = [];
  if (rides < RIDES - 1) bad.push(`only ${rides} of ${RIDES} rides were paid`);
  if (races < 2) bad.push(`only ${races} of 2 races came to the line`);
  if (robots < 6) bad.push(`only ${robots} robots were beaten`);
  if (errors.length) bad.push(`${errors.length} page errors, the first: ${errors[0]}`);
  return bad.join('; ');
}

export const scenario = {
  id: 'whole-game', task: '#417',
  title: 'The whole game in one page with a controller: the first race, five rides, a race from the list, a fight with the robots, and the drive after it',
  query: { opening: '1' },
  page: [new URL('./races.page.js', import.meta.url), new URL('../pad.page.js', import.meta.url)],
  minutes: 60,
  async run(s, { seed = 1 } = {}) {
    const start = process.env.PT_START || startOf(seed), hand = padHands(s);
    const had = { rides: 0, races: 0, robots: 0, errors: [] };
    const still = async () => { await s.goal({ kind: 'brake' }); await s.until('the car to stand', (v) => Math.abs(v.car.speed) < .3, { sim: 20 }); await s.goal({ kind: 'idle' }); };
    /** Whatever lies over the road is closed with B, as a player closes it. The card's name, or null when there was none. */
    const closeCard = async () => {
      const v = await s.view(), card = v.sticky?.card ?? null;
      if (!card) return null;
      await still();
      // (a card that has just come up may miss the first press: a player presses again)
      for (let n = 1; (await s.view()).sticky?.card; n++) {
        if (n > 3) throw new StepFailed(`B pressed three times does not close the card "${card}"`);
        await s.tap(HAND.close, 10); await s.until('B to close the card', (v) => !v.sticky?.card, { sim: 3 }).catch(() => null);
      }
      await s.pass(1.6); // (the way out of the car takes a moment: a driver who gets out by the same press is seen now)
      if ((await s.view()).onFoot) throw new StepFailed(`B on the card "${card}" opened the door`);
      return card;
    };
    const intoCar = async () => {
      const now = await s.view(), away = (v) => Math.hypot(v.onFoot.x - v.car.x, v.onFoot.z - v.car.z);
      if (!now.onFoot) return;
      // (a fight on foot can end 200 feet from the car, where Y opens no door: seen with a smart trainer beside the robot, Dec 31)
      if (away(now) > REACH) {
        await s.goal({ kind: 'walk', to: { x: now.car.x, z: now.car.z }, run: true, within: REACH - .4 });
        await s.until(`the way back to the car (${Math.round(away(now) * 3.28)} feet)`, (v) => !v.onFoot || away(v) <= REACH, { sim: 90 });
      }
      await hand.rest(); await s.tap(HAND.door, 8);
      await s.until('the player back in the car', (v) => !v.onFoot && v.mode === 'driver', { sim: 40 });
      await s.pass(1);
    };

    const open = await s.step('The start menu: A starts the first race', async () => {
      const v = await s.boot({ opening: '1', ...(start && { start }) });
      if (v.mode !== 'intro') throw new StepFailed(`The game opened in "${v.mode}", not on its start menu`);
      await hand.begin();
      const line = await s.eval(() => document.querySelector('.itinerary')?.textContent?.trim() ?? null);
      await s.picture('menu');
      await s.tap(HAND.choose, 8);
      await s.until('the race to leave the menu', (v) => v.mode === 'driver' && v.race.phase !== 'idle', { sim: 20, wall: 120 });
      return { bootSeconds: s.bootSeconds, start, menu: line };
    });
    if (!open.ok) return;

    const first = await s.step('The first race, to the line', async () => {
      await s.goal({ kind: 'race', launch: true });
      await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300 });
      const green = s.last.t;
      const v = await s.drive('the finish line', { kind: 'race' }, (v) => !RACING.includes(v.race.phase), { sim: 900, progress: (v) => v.race.s, stall: 75 });
      await s.picture('finish');
      const end = await s.until('the race to end', (v) => v.race.phase === 'idle' && v.race.result, { sim: 40, wall: 120 });
      had.races++;
      return { course: v.race.course, seconds: +(v.t - green).toFixed(1), place: end.race.result.position, of: end.race.result.order.length, respawns: end.race.respawns };
    });
    if (first.ok) await s.step('The $1,000 of the first race', async () => {
      const v = await s.until('the purse on the meter', (v) => v.earnings.cents !== 0, { sim: 15 });
      if (v.earnings.cents < 100000) throw new StepFailed(`The meter shows ${dollars(v.earnings.cents)} after the first race, not $1,000.00`, { earnings: v.earnings });
      return { cents: v.earnings.cents };
    });

    for (let n = 1, lost = 0; n <= RIDES && lost < 2; n++) {
      await s.step(`Before ride ${n}: nothing lies over the road`, async () => ({ closed: await closeCard() }));
      if (await driveFare(s, n)) had.rides++; else lost++;
      if (n === 1) await s.picture('after-ride-1');
    }

    const list = await s.step('View opens the list of races, A starts the second one', async () => {
      await closeCard(); await still(); await mark(s); await dropFare(s, INPUTS.pad);
      if ((await look(s)).menuOpen) await INPUTS.pad.close(s);
      await s.tap(HAND.race, 12); await s.pass(.8);
      const v = await s.until('the list of races', (v) => v.extra.raceUi?.list, { sim: 5, wall: 30 });
      await s.tap(HAND.gunAway, 8); await s.pass(1); // (down on the D-pad: the next line of the list)
      await s.picture('races');
      await s.quiet('moved', 30); // (the game puts the car on the grid)
      await s.tap(HAND.choose, 8);
      const g = await s.until('the grid', (v) => RACING.includes(v.race.phase), { sim: 15, wall: 90 });
      return { races: v.extra.raceUi.list.length, course: g.race.course };
    });
    if (list.ok) {
      const r = await raceOnce(s, 'The race from the list');
      if (r.ok) had.races++;
      await s.step('B closes the result, and the car is free again', async () => {
        await s.pass(1);
        if ((await s.view()).race.phase === 'result') await s.tap(HAND.close, 10);
        const v = await s.until('the race to let go', (v) => v.race.phase === 'idle' && !v.extra.raceUi?.card, { sim: 15 });
        if (v.onFoot) throw new StepFailed('B on the result card opened the door');
        return { mph: Math.round(v.car.speed * MPH) };
      });
    }

    const pull = async () => { if ((await gunLook(s)).gun !== RAY.id) await hand.pull(RAY); };
    const tell = (a, b) => ({ broken: b.broken - a.broken, shots: b.shots - a.shots, health: [a.health, b.health], wave: b.wave });
    const seat = await s.step('The ray gun from the driver\'s seat: the people turn into robots, and three are beaten', async () => {
      await closeCard(); await still(); await mark(s); await dropFare(s, INPUTS.pad);
      if ((await look(s)).menuOpen) await INPUTS.pad.close(s);
      const a = await gunLook(s);
      await pull();
      const v = await wait(s, (v) => v.ready >= 3, 30, async () => {});
      if (!v) throw new StepFailed('Fewer than three robots after 30 s with the gun out', await gunLook(s));
      await s.picture('robots');
      const b = await fight(s, hand, (v) => v.broken >= a.broken + 3, 90, true), c = b ?? await gunLook(s);
      had.robots += c.broken - a.broken;
      if (!b?.gun) throw new StepFailed(b ? 'The robots won before three were beaten' : 'Three robots were not beaten in 90 s', { ...tell(a, c), over: c.over });
      return tell(a, c);
    });
    if (seat.ok) await s.step('Y gets out, and the rest of the wave is beaten on foot', async () => {
      const a = await gunLook(s);
      if (!a.onFoot) await hand.door();
      await s.until('the player on foot', (v) => v.onFoot, { sim: 15 });
      await s.pass(.6); await pull();
      const b = await fight(s, hand, (v) => v.pause || v.broken >= a.broken + 8, 180), c = b ?? await gunLook(s);
      await s.picture('on-foot');
      had.robots += c.broken - a.broken;
      if (!b?.gun) throw new StepFailed(b ? 'The robots won' : 'The wave was not beaten in 180 s', { ...tell(a, c), over: c.over, left: c.robots });
      return tell(a, c);
    });
    await s.step('The gun goes away, everyone is a person again, and Y gets back in', async () => {
      const a = await gunLook(s);
      if (a.gun) await hand.away();
      if ((await gunLook(s)).gun) throw new StepFailed('Down on the D-pad did not put the gun away', await gunLook(s));
      await intoCar();
      // (robots who are here stay robots until they are beaten or far behind: the player drives off, on along the street he is in. The
      // line of the race before can be two miles away: the way back to it went across the park, where no ride begins, seed 2, Dec 30)
      const { x, z, heading } = (await s.view()).car, streets = streetGraph(await loadRoads());
      // (a street that ends soon is no way out: robots give up only 120 m behind. Then the player turns round. Without that the way to the
      // race's line led through a yard between houses that has no other end, and the car stood there for 40 s: seed 1, Dec 31)
      const on = [0, Math.PI].map((turn) => wayOn(streets, { x, z, heading: heading + turn }, 900)).find((way) => way?.metres >= 200);
      await s.goal(on ? { kind: 'points', points: densify([[x, z], ...on.points]), top: 18 } : { kind: 'route' });
      const v = await wait(s, (v) => !v.robots, 60);
      await s.goal({ kind: 'brake' });
      if (!v) throw new StepFailed(`${(await gunLook(s)).robots} robots are left a minute after the gun went away`, await gunLook(s));
      return { robots: [a.robots, 0], seconds: +(v.t - a.t).toFixed(1) };
    });

    await s.step('One more ride, after all of it', async () => {
      await intoCar(); await closeCard();
      // (a ride begins on a street. Who stands off the streets has the car put back first, as a player does: up on the D-pad. The log
      // of the play says so, and a picture shows where: it can be the game that left the car there)
      const stood = (await s.view()).car, off = (await nearestStreet(s, stood)).metres;
      let putBack = null;
      if (off > 40) {
        await s.picture('off-the-streets');
        await s.quiet('moved', 8); await s.tap(HAND.route, 8); await s.pass(4);
        const now = (await nearestStreet(s, (await s.view()).car)).metres;
        putBack = { from: [Math.round(stood.x), Math.round(stood.z)], metres: [Math.round(off), Math.round(now)] };
        s.log('  the car stood off the streets', `${putBack.metres[0]} m at ${putBack.from}, put back to ${putBack.metres[1]} m`);
        if (now > 40) throw new StepFailed(`Up on the D-pad left the car ${Math.round(now)} m from the next street (${Math.round(off)} m before)`, putBack);
      }
      const before = (await s.view()).earnings.rides, t0 = s.last.t;
      if (await driveFare(s, RIDES + 1)) return { seconds: Math.round(s.last.t - t0), rides: [before, (await s.view()).earnings.rides], putBack };
      throw new StepFailed('After the fight a ride does not go to its end any more');
    });

    await s.step('The whole evening', async () => {
      const v = await s.view();
      had.errors = s.errors.filter((e) => e.kind === 'page-error').map((e) => e.text);
      const out = { ...had, minutes: Math.round(v.t / 6) / 10, cash: dollars(v.earnings.cents), heapMB: v.memory.heapMB, textures: v.memory.textures, geometries: v.memory.geometries };
      const wrong = eveningWrong(had);
      if (wrong) throw new StepFailed(wrong, out);
      return out;
    });
  },
};
