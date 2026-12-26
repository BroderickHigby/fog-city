// Money and what it buys: the garage and the shop (paints, horns, upgrades), the rewards that other parts
// of the game promise (the streak), and the rival stories (a rematch won puts the rival's car in the garage).
// Each scenario presses what a player presses: the start menu's Garage button, Menu then "Garage and shop",
// the tiles and the Buy, Use and Rematch buttons, Esc and the pad's B to close. Test hooks only look, and give
// a start position (a saved game) where the subject starts there.
import { HAND } from '../bot-core.mjs';
import { StepFailed } from '../session.mjs';
import { PAINTS, HORNS, forSale, priceText } from '../../../../../waterfront/progress/catalog.mjs';
import { signedDollars } from '../../../../../waterfront/taximeter.mjs';
import { PURSE } from './races.mjs';

const page = new URL('./progress.page.js', import.meta.url);
const dollars = (cents) => '$' + (cents / 100).toFixed(2);
const P = (v) => v.extra?.progress ?? {};
const WALLET = 'fog-city-waterfront.wallet.v2';
const PROGRESS = 'fog-city-progress.v1';

async function press(s, selector, text = null) {
  const r = await s.eval(([a, b]) => window.__pt.garagePress(a, b), [selector, text]);
  if (r !== 'ok') throw new StepFailed(`Could not press ${selector}${text ? ` "${text}"` : ''} in the garage: it is ${r}`, { progress: P(await s.view()) });
}
/** Select the item's tile, then press its main button (Buy or Use). Returns the view after the press. */
async function buy(s, item) {
  await press(s, `[role="tab"][data-tab="${item.kind}"]`);
  await press(s, `.pg-tile[data-item="${item.id}"]`);
  const before = P(await s.view());
  if (!before.main || before.main.disabled) throw new StepFailed(`${item.name}: its button is "${before.main?.text}" (disabled)`, { progress: before });
  await press(s, '[data-action="main"]');
  return s.until(`${item.name} to be owned`, (v) => P(v).store?.owned[item.kind].includes(item.id), { sim: 10 });
}
/** The start menu's Garage button. On the opening grid it is behind "Options", as a player finds it. */
async function openFromStart(s) {
  let options = false;
  if (!P(await s.view()).introEntry) { await s.click('#start-options'); options = true; }
  await s.click('#intro-garage');
  const v = await s.until('the garage to open', (v) => P(v).open, { sim: 15, wall: 120 });
  return { v, options };
}
async function openFromMenu(s) {
  await s.click('#menu');
  await s.until('the menu', (v) => v.menuOpen, { sim: 5 });
  await s.click('#progress-garage');
  return s.until('the garage to open', (v) => P(v).open, { sim: 15, wall: 120 });
}
/** The race the player is in, from the green light to its end (as golden-path drives it). */
async function raceToEnd(s, what) {
  await s.goal({ kind: 'race', launch: true });
  await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 120, wall: 400 });
  const v = await s.drive(what, { kind: 'race' }, (v) => !['racing', 'countdown', 'grid'].includes(v.race.phase), { sim: 900, progress: (v) => v.race.s, stall: 75 });
  return v;
}
/** A second visit: the same browser storage, a new page (the first one is closed first: one game at a time). */
async function revisit(s, query) {
  const storage = await s.eval(() => window.__pt.storage());
  await s.context?.close().catch(() => {});
  const v = await s.boot(query, { storage });
  return { v, storage };
}

// ------------------------------------------------------------------------------------------------
const firstPurchase = {
  id: 'shop-first-purchase',
  title: 'Earn the first $1,000, buy the cheapest horn and a paint, see them on the taxi, reload, buy the most a session reaches',
  query: { opening: '1' },
  page,
  minutes: 60,
  async run(s) {
    const open = await s.step('Open the game (first visit)', async () => {
      const v = await s.boot(firstPurchase.query);
      if (v.mode !== 'intro') throw new StepFailed(`The game opened in "${v.mode}"`);
      return { bootSeconds: s.bootSeconds, introGarage: P(v).introEntry, cents: v.earnings.cents };
    });
    if (!open.ok) return;

    await s.step('Start menu: Garage with $0, nothing can be bought, Esc closes it', async () => {
      const { v, options } = await openFromStart(s);
      const g = P(v);
      if (g.wallet !== '$0.00') throw new StepFailed(`The garage shows ${g.wallet} for a new player, not $0.00`, { progress: g });
      const cheapest = [...PAINTS].filter((p) => p.price > 0)[0];
      await press(s, `.pg-tile[data-item="${cheapest.id}"]`);
      const b = P(await s.view()).main;
      if (!b?.disabled) throw new StepFailed(`${cheapest.name} can be bought with $0: "${b?.text}"`);
      await s.key('Escape');
      const c = await s.until('the garage to close', (v) => !P(v).open, { sim: 5 });
      if (c.mode !== 'intro') throw new StepFailed(`Esc left the start menu: mode "${c.mode}"`);
      if (options) await s.click('#start-options');
      return { wallet: g.wallet, next: g.next, button: b.text, behindOptions: options };
    });

    const race = await s.step('Race the opening race and get $1,000', async () => {
      await s.click('#sticky-intro-race');
      await s.until('the race to leave the menu', (v) => v.mode === 'driver' && v.race.phase !== 'idle', { sim: 20, wall: 90 });
      const v = await raceToEnd(s, 'the finish line');
      const end = await s.until('the $1,000 on the meter', (v) => v.earnings.cents >= 100000, { sim: 30 });
      return { place: end.race.result?.position, seconds: +v.race.seconds.toFixed(1), cents: end.earnings.cents };
    });
    if (!race.ok) return;

    const shop = await s.step('Menu, "Garage and shop": the balance and the next purchase match the meter', async () => {
      await s.goal({ kind: 'brake' });
      await s.until('the taxi to stop', (v) => Math.abs(v.car.speed) < .5, { sim: 20 });
      const v = await openFromMenu(s);
      const g = P(v), meter = dollars(v.earnings.total);
      if (g.wallet !== signedDollars(v.earnings.total)) throw new StepFailed(`The garage shows ${g.wallet}, the meter ${meter}`, { progress: g });
      const cheapest = forSale().sort((a, b) => a.price - b.price)[0];
      if (!g.next?.includes(cheapest.name)) throw new StepFailed(`The next purchase line says "${g.next}", not ${cheapest.name}`);
      return { wallet: g.wallet, next: g.next, cheapest: cheapest.id };
    });
    if (!shop.ok) return;

    const cheap = forSale().sort((a, b) => a.price - b.price)[0];
    await s.step(`Buy the cheapest item (${cheap.name}, ${priceText(cheap.price)}) and use it`, async () => {
      const before = (await s.view()).earnings.cents;
      const v = await buy(s, cheap);
      const g = P(v);
      const after = await s.until('the meter to take the price', (v) => v.earnings.cents === before - cheap.price, { sim: 5 }).catch(() => null);
      if (!after) throw new StepFailed(`The meter shows ${dollars((await s.view()).earnings.cents)} after a ${priceText(cheap.price)} purchase from ${dollars(before)}`);
      if (g.store.chosen[cheap.kind] !== cheap.id) throw new StepFailed(`${cheap.name} is owned but not in use (in use: ${g.store.chosen[cheap.kind]})`);
      return { cents: after.earnings.cents, loadout: g.loadout, toast: g.toast };
    });

    const paint = PAINTS.filter((p) => p.price > 0)[0];
    await s.step(`Buy a paint (${paint.name}) and see it on the taxi`, async () => {
      await buy(s, paint);
      const v = await s.until('the paint on the taxi', (v) => P(v).loadout?.paint === paint.id, { sim: 5 }).catch(() => null);
      const g = P(v ?? await s.view());
      if (!v) throw new StepFailed(`${paint.name} is bought, but the taxi wears "${g.loadout?.paint}"`, { progress: g });
      return { cents: v.earnings.cents, loadout: g.loadout };
    });

    await s.step('The most expensive item cannot be bought, and says how much is missing', async () => {
      const top = forSale().sort((a, b) => b.price - a.price)[0];
      await press(s, `[role="tab"][data-tab="${top.kind}"]`);
      await press(s, `.pg-tile[data-item="${top.id}"]`);
      const v = await s.view(), g = P(v);
      const short = top.price - v.earnings.total;
      if (!g.main?.disabled) throw new StepFailed(`${top.name} (${priceText(top.price)}) can be bought with ${dollars(v.earnings.total)}`);
      if (!g.main.text.includes(priceText(short))) throw new StepFailed(`The button says "${g.main.text}": the player is ${priceText(short)} short`);
      return { item: top.id, button: g.main.text };
    });

    await s.step('The pad\'s B closes the garage, and the taxi stays the player\'s', async () => {
      await s.tap(1, 10);
      const v = await s.until('the garage to close', (v) => !P(v).open, { sim: 5 });
      await s.until('a moment', () => false, { sim: 2 }).catch(() => {});
      const w = await s.view();
      if (w.mode !== 'driver' || w.onFoot) throw new StepFailed(`B also acted in the game: mode "${w.mode}", on foot ${Boolean(w.onFoot)}`);
      return { mode: v.mode };
    });

    const saved = (await s.view());
    const kept = await s.step('Reload the page (same storage): money, items and paint are kept', async () => {
      const { v } = await revisit(s, firstPurchase.query);
      const g = P(v), was = P(saved);
      if (v.earnings.cents !== saved.earnings.cents) throw new StepFailed(`The meter shows ${dollars(v.earnings.cents)} after the reload, not ${dollars(saved.earnings.cents)}`);
      for (const k of ['paint', 'horn', 'upgrade']) if (JSON.stringify(g.store.owned[k]) !== JSON.stringify(was.store.owned[k])) throw new StepFailed(`Owned ${k}s changed in the reload: ${was.store.owned[k]} to ${g.store.owned[k]}`);
      if (JSON.stringify(g.store.chosen) !== JSON.stringify(was.store.chosen)) throw new StepFailed(`The chosen items changed in the reload`, { before: was.store.chosen, after: g.store.chosen });
      const p = await s.until('the paint on the taxi', (v) => P(v).loadout?.paint === was.store.chosen.paint, { sim: 10 }).catch(() => null);
      if (!p) throw new StepFailed(`After the reload the taxi wears "${P(await s.view()).loadout?.paint}", not ${was.store.chosen.paint}`);
      return { cents: v.earnings.cents, chosen: g.store.chosen, startRace: await s.eval(() => Boolean(document.getElementById('sticky-intro-race'))) };
    });
    if (!kept.ok) return;

    // (the owner decision of 2026-12-23: the opening race pays its $1,000 once per player, saved; a later
    // opening race pays the purse by place, waterfront/race/opening-prize.mjs)
    await s.step('The opening race again after the reload: it pays the purse by place, not the $1,000 again', async () => {
      const v0 = await s.view(), before = v0.earnings.cents, seen = new Set(Object.keys(v0.earnings.recent ?? {}));
      if (!await s.click('#sticky-intro-race', { must: false })) return { offered: false };
      await s.until('the race to leave the menu', (v) => v.mode === 'driver' && v.race.phase !== 'idle', { sim: 20, wall: 90 });
      await raceToEnd(s, 'the finish line');
      const end = await s.until('the race to end', (v) => v.race.phase === 'idle' && v.race.result, { sim: 30 });
      const place = end.race.result?.position, want = PURSE[place - 1] ?? 0;
      // (only the race's own wallet lines: the game loops may book a rank or a gig line beside them)
      const raceLines = (v) => Object.entries(v.earnings.recent ?? {}).filter(([id]) => id.startsWith('race:') && !seen.has(id));
      const paid = (v) => raceLines(v).reduce((sum, [, cents]) => sum + cents, 0);
      await s.until('the purse on the meter', (v) => paid(v) === want, { sim: 15 }).catch(() => null);
      const v = await s.view(), lines = raceLines(v);
      if (lines.some(([id]) => id.endsWith(':finish'))) throw new StepFailed('The opening race paid its $1,000 again after the reload: the prize pays once per player', { place, lines });
      if (paid(v) !== want) throw new StepFailed(`The opening race after the reload paid ${dollars(paid(v))} for place ${place}, not the purse ${dollars(want)}`, { place, lines });
      return { offered: true, place, before: dollars(before), after: dollars(v.earnings.cents), purse: dollars(want), lines: Object.fromEntries(lines) };
    });

    await s.step('Buy the most expensive item the money now reaches', async () => {
      await s.goal({ kind: 'brake' });
      await s.until('the taxi to stop', (v) => Math.abs(v.car.speed) < .5, { sim: 20 });
      const v0 = await openFromMenu(s), g0 = P(v0), { cents, total } = v0.earnings;
      const item = forSale().filter((it) => !g0.store.owned[it.kind].includes(it.id) && it.price <= total).sort((a, b) => b.price - a.price)[0];
      if (!item) return { cents: total, item: null };
      const v = await buy(s, item);
      const w = await s.until('the meter to take the price', (v) => v.earnings.cents === cents - item.price, { sim: 5 }).catch(() => null);
      if (!w) throw new StepFailed(`The meter shows ${dollars(v.earnings.cents)} after a ${priceText(item.price)} purchase from ${dollars(cents)}`);
      const g = P(w);
      if (item.kind === 'upgrade' && !g.store.owned.upgrade.includes(item.id)) throw new StepFailed(`${item.name} is not fitted`);
      await s.key('Escape');
      await s.until('the garage to close', (v) => !P(v).open, { sim: 5 });
      return { item: item.id, price: priceText(item.price), cents: w.earnings.cents, loadout: g.loadout };
    });
  },
};

// ------------------------------------------------------------------------------------------------
// The streak (waterfront/daily) writes its rewards to `fog-city-unlocks.v1`, the door the progress store
// reads on load. This plays the save as the streak writes it after a 3-day and a 7-day streak, beside one
// record of a catalog id (the door itself), and opens the garage as a player does.
const streakUnlock = {
  id: 'progress-streak-unlock',
  title: 'Streak rewards (3 and 7 days) show in the garage as owned',
  query: {},
  page,
  minutes: 15,
  async run(s) {
    // (as daily/index.js writes them: appendUnlock(read(UNLOCKS_KEY), { ...r.unlock, source: 'streak', days, at }))
    const streak = await import('../../../../../waterfront/daily/streak.mjs');
    const records = streak.REWARDS.slice(0, 2).map((r) => ({ ...r.unlock, source: 'streak', days: r.days, at: 0 }));
    const unlocks = { version: 1, unlocks: [...records, { kind: 'horn', id: 'tugboat', source: 'control', at: 0 }] };
    const opened = await s.step('Open the game with a 3-day and a 7-day streak reward saved', async () => {
      const v = await s.boot(streakUnlock.query, { storage: { 'fog-city-unlocks.v1': JSON.stringify(unlocks) } });
      return { mode: v.mode, records: unlocks.unlocks.map((u) => u.kind + ':' + u.id) };
    });
    if (!opened.ok) return;
    await s.step('Start menu, Garage: the control record is owned', async () => {
      const { v } = await openFromStart(s);
      if (!P(v).store.owned.horn.includes('tugboat')) throw new StepFailed('A record with a catalog id is not owned: the door does not work at all');
      return { owned: P(v).store.owned };
    });
    for (const r of streak.REWARDS.slice(0, 2)) {
      await s.step(`The ${r.days}-day reward ("${r.name}") is owned`, async () => {
        const g = P(await s.view());
        const kind = r.unlock.kind;
        const shown = (kind === 'paint' ? PAINTS : HORNS).find((it) => it.name.toLowerCase() === r.name.replace(/ (paint|horn)$/i, '').toLowerCase());
        if (!g.store.owned[kind].includes(r.unlock.id) && !(shown && g.store.owned[kind].includes(shown.id))) {
          throw new StepFailed(`The streak toast says "${r.name} unlocked", but the garage does not own it: the record's id "${r.unlock.id}" is not in the catalog`
            + (shown ? ` (the catalog's ${shown.name} is "${shown.id}", ${priceText(shown.price)} in the shop)` : ''), { owned: g.store.owned[kind], record: r.unlock });
        }
        return { owned: g.store.owned[kind] };
      });
    }
  },
};

// ------------------------------------------------------------------------------------------------
// A rival who has asked for a rematch (beaten three times: the saved game), the rematch from the garage's
// Rivals tab, and what a win gives: the rival's car in the garage, parked by the taxi, driven with E.
// Wes (nervous, makes mistakes) is the rival a player is most likely to beat; his home is the wharf course.
function rematchScenario(rival, home) {
  const sc = {
    id: `progress-rematch-${rival}`,
    title: `Rival story: ${rival} asks for a rematch, race it from the garage, win the car, park it, drive it`,
    query: { view: 'wharf' },
    page,
    minutes: 60,
    async run(s, { seed } = {}) {
      const saved = { version: 1, owned: { paint: ['taxi-yellow'], horn: ['stock'], upgrade: [], car: ['taxi'] }, chosen: { car: 'taxi', paint: 'taxi-yellow', horn: 'stock' },
        rivals: { [rival]: { beats: 3, step: 2, rematch: null, tries: 0 } }, grants: {}, pending: [], races: [], settings: { closedInDebt: 'all', upgradesOnBoard: false } };
      const open = await s.step('Open the game (a rival has asked for a rematch) and press Drive', async () => {
        const v = await s.boot(sc.query, { storage: { [PROGRESS]: JSON.stringify(saved) } });
        if (v.mode === 'intro') await s.click('#drive');
        const d = await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
        return { rivals: P(d).store?.rivals[rival] };
      });
      if (!open.ok) return;
      const card = await s.step('Menu, "Garage and shop", Rivals: the rematch button', async () => {
        await openFromMenu(s);
        await press(s, '[role="tab"][data-tab="rivals"]');
        const g = P(await s.view()), r = g.rivals.find((x) => x.id === rival);
        if (!r?.button || r.button.disabled) throw new StepFailed(`The ${rival} card has no rematch button: "${r?.text}"`, { card: r });
        return { button: r.button.text, card: r.text };
      });
      if (!card.ok) return;
      let won = false;
      for (let attempt = 1; attempt <= 4 && !won; attempt++) {
        const race = await s.step(`Rematch ${attempt}: race it to the end`, async () => {
          if (attempt === 1) await press(s, `.pg-rival[data-rival="${rival}"] [data-action="rematch"]`);
          else {
            // (a lost rematch: the result card's own Rematch button, as a player sees it)
            const b = await s.until('the rematch button on the result card', (v) => P(v).rematchButton, { sim: 20 }).catch(() => null);
            if (!b) throw new StepFailed('After a lost rematch the result card has no Rematch button', { card: P(await s.view()).raceCard });
            await s.click('#progress-rematch');
          }
          const g = await s.until('the rematch grid', (v) => v.race.phase !== 'idle' && !P(v).open, { sim: 20, wall: 120 });
          if (g.race.course !== home) throw new StepFailed(`The rematch is on "${g.race.course}", not ${home}`);
          await raceToEnd(s, 'the rematch finish');
          const v = await s.until('the result', (v) => v.race.phase === 'result' || v.race.phase === 'idle', { sim: 30 });
          await s.goal({ kind: 'brake' });
          const pr = P(v);
          won = pr.store.rivals[rival].rematch === 'won';
          return { order: v.race.result?.order, won, rows: pr.raceCard, events: pr.lastRace?.events, tries: pr.store.rivals[rival].tries, cents: v.earnings.cents };
        });
        if (!race.ok) return;
      }
      // (a bot that loses every try is the bot's skill: the game's parts of the story (the button, the retry from
      // the result card, the count of tries) are checked above; the won car is played by progress-won-car-*)
      if (!won) { await s.step('Not won: the story keeps the offer open', async () => {
        const g = P(await s.view()), r = g.store.rivals[rival];
        if (r.step !== 2 || r.rematch === 'won' || r.tries < 1) throw new StepFailed(`After lost rematches the story is ${JSON.stringify(r)}: the offer must stay open`);
        return { tries: r.tries, note: 'the bot lost every try (bot skill); the won car is played by progress-won-car-*' };
      }); return; }
      const car = `${rival}-` ;
      const owned = await s.step('The rival\'s car is in the garage', async () => {
        const v = await s.view(), g = P(v), id = g.store.owned.car.find((c) => c.startsWith(car));
        if (!id) throw new StepFailed(`The rematch is won but no car of ${rival} is owned`, { owned: g.store.owned.car });
        return { car: id, grant: g.store.grants['car:' + id] };
      });
      if (!owned.ok) return;
      await parkAndDrive(s, owned.result.car);
    },
  };
  return sc;
}

async function parkAndDrive(s, id) {
  await s.step('Garage: park the car by the taxi, then drive it with E', async () => {
    await s.until('the race to end', (v) => v.race.phase === 'idle', { sim: 40 }).catch(() => null);
    if ((await s.view()).race.phase !== 'idle') await s.key('Escape');
    await s.until('the taxi to stop', (v) => Math.abs(v.car.speed) < .5, { sim: 20 });
    await openFromMenu(s);
    
    await press(s, `.pg-cars [data-car="${id}"]`);
    const g = P(await s.view());
    if (!g.park) throw new StepFailed('The garage has no "Park it by your car" for ' + id, { detail: g.detail });
    await press(s, '[data-action="park"]');
    const v = await s.until('the garage to close', (v) => !P(v).open, { sim: 10 });
    const parked = P(v).parkedWon;
    if (!parked.length) throw new StepFailed('"Park it by your car" closed the garage, but no won car is parked near the taxi');
    return { parked, vehicle: v.vehicle };
  });
  await s.step('Get out (Y), walk to the won car, get in (Y), and drive it', async () => {
    const won = P(await s.view()).parkedWon[0];
    if (!won) throw new StepFailed('No won car to walk to');
    await s.goal({ kind: 'idle' });
    let tapped = -100;
    await s.until('the player on foot', (v) => v.onFoot, { sim: 15,
      fail: (v) => { if (!v.onFoot && v.t - tapped > 3) { tapped = v.t; s.tap(HAND.door, 6).catch(() => {}); } return null; } });
    await s.goal({ kind: 'walk', to: { x: won.x, z: won.z }, within: 2.6 });
    await s.until('the player beside the car', (v) => v.onFoot && Math.hypot(v.onFoot.x - won.x, v.onFoot.z - won.z) < 3.2, { sim: 40 });
    await s.goal({ kind: 'idle' });
    let asked = -100;
    const v = await s.until('the player in the won car', (v) => !v.onFoot && v.vehicle === won.model, { sim: 30,
      fail: (v) => { if (v.onFoot && v.t - asked > 4) { asked = v.t; s.tap(HAND.door, 6).catch(() => {}); } return null; } });
    const from = v.car;
    await s.goal({ kind: 'route' });
    const w = await s.until('the car to move 30 m', (w) => Math.hypot(w.car.x - from.x, w.car.z - from.z) > 30, { sim: 60 }).catch(() => null);
    await s.goal({ kind: 'brake' });
    if (!w) throw new StepFailed(`In the ${won.model}, the car did not move 30 m`);
    return { vehicle: v.vehicle, moved: Math.round(Math.hypot(w.car.x - from.x, w.car.z - from.z)) };
  });
}

// A player who has won rival cars (the saved game: the subject starts there) parks each kind by the taxi
// and drives it: a sports car (Dax's Spider) and a street car (Wes's pickup).
function wonCarScenario(car) {
  const sc = {
    id: `progress-won-car-${car}`,
    title: `A won rival car (${car}): park it by the taxi from the garage, get in, drive it`,
    query: { view: 'wharf' },
    page,
    minutes: 15,
    async run(s) {
      const saved = { version: 1, owned: { paint: ['taxi-yellow'], horn: ['stock'], upgrade: [], car: ['taxi', car] }, chosen: { car: 'taxi', paint: 'taxi-yellow', horn: 'stock' },
        rivals: {}, grants: { ['car:' + car]: 'rival' }, pending: [], races: [], settings: { closedInDebt: 'all', upgradesOnBoard: false } };
      const open = await s.step('Open the game (a rival car won) and press Drive', async () => {
        const v = await s.boot(sc.query, { storage: { [PROGRESS]: JSON.stringify(saved) } });
        if (v.mode === 'intro') await s.click('#drive');
        await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
        return { owned: P(await s.view()).store?.owned.car };
      });
      if (!open.ok) return;
      await parkAndDrive(s, car);
    },
  };
  return sc;
}

// ------------------------------------------------------------------------------------------------
// In debt (a lost stake: the saved wallet), the shop is closed and says what pays the debt; its two
// buttons take the player to fares and to a race.
const debt = {
  id: 'shop-in-debt',
  title: 'In debt the shop is closed; its "Take fares" button books a fare',
  query: { view: 'ferry' },
  page,
  minutes: 15,
  async run(s) {
    const wallet = { cents: -100000, rides: 0, recent: { 'race:test:1:leg1': -100000 } };
    const open = await s.step('Open the game $1,000 down and press Drive', async () => {
      const v = await s.boot(debt.query, { storage: { [WALLET]: JSON.stringify(wallet) } });
      if (v.mode === 'intro') await s.click('#drive');
      const d = await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      if (d.earnings.cents !== -100000) throw new StepFailed(`The meter starts at ${dollars(d.earnings.cents)}, not $1,000 down`);
      return { cents: d.earnings.cents };
    });
    if (!open.ok) return;
    await s.step('Garage: the shop is closed and names the debt', async () => {
      const v = await openFromMenu(s), g = P(v);
      if (!g.closed) throw new StepFailed('The shop is open with a negative balance', { progress: g });
      return { wallet: g.wallet, text: g.closedText };
    });
    await s.step('"Take fares" closes the garage and asks for a rider', async () => {
      await press(s, '[data-action="fares"]');
      const v = await s.until('a booking', (v) => !P(v).open && v.fare.phase === 'pickup', { sim: 30 });
      return { pickup: v.fare.booking?.pickup, quote: v.fare.quote };
    });
  },
};

export const scenarios = [firstPurchase, streakUnlock, rematchScenario('wes', 'wharf'), debt, wonCarScenario('wes-pickup'), wonCarScenario('dax-spider')];
