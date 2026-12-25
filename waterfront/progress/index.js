// Progress S5 ("progress you can feel"): money has a use and a win has a result the player sees.
// The shop (paints, horns, taxi upgrades), the garage (owned cars on a turntable) and the seven rival
// stories. The city stays open: nothing here gates a place (open-city.spec-node.mjs).
//
// main.js makes one call, startProgress(ctx), once the taximeter and the race are there. The start
// menu adds one entry (entry.js). Nothing of the garage loads at boot: garage-view.js, shop-view.js
// and story-view.js load when the garage first opens, the turntable's car models when it shows them.
//
// For the race (waterfront/race/index.js reads globalThis.__fogCityProgress, an optional hook with a
// default that changes nothing): raceTune(tune) gives the upgraded tune (the stock car on a board run),
// raceFinished(race) counts the beats, cardRows() adds the result card's rows.
// For other builds: globalThis.fogCityProgress.grant(kind, id, source) is the one door for a reward
// (the album, the streak); writing a record to localStorage `fog-city-unlocks.v1` works too.
import * as T from 'three';
import { createProgressStore } from './store.mjs';
import { createShop, nextPurchase } from './shop.mjs';
import { recordRace, STORIES, RIVAL_IDS, rivalCard } from './rivals-story.mjs';
import { upgradedTune, isBoardRun } from './upgrades.mjs';
import { createLoadout } from './apply-loadout.js';
import { itemOf, forSale, priceText, CARS } from './catalog.mjs';
import { createWonCarParking, planWonCar } from './won-car.mjs';
import { createTaximeter, signedDollars } from '../taximeter.mjs';
import { BOOST } from '../race/boost.mjs';
import { PLAYER_CARS } from '../player-car.mjs';

/** The Pier 39 garage entrance on Beach Street (between Powell and Stockton), the garage marker. */
export const GARAGE_MARKER = Object.freeze({ x: -1568.9, z: -1367.2, r: 5, leave: 9, still: .8, wait: .6 });
// (the course names as courses.mjs gives them; the race's own list wins when the game has one)
const COURSE_NAMES = { north: 'Ferry Building to the Marina', wharf: 'Fisherman\'s Wharf sprint', ggp: 'Golden Gate Park loop', alamo: 'Alamo Square and the Panhandle', hills: 'Russian Hill' };

let core = null;
/** The store, the shop and a meter: one set per page (the intro garage and the game share it). */
export function progressCore(meter = null) {
  let storage = null;
  try { storage = globalThis.localStorage ?? null; } catch { storage = null; }
  if (!core) {
    const store = createProgressStore(storage);
    core = { storage, store, meter: meter ?? createTaximeter(storage), listeners: new Set() };
    core.shop = createShop({ store, meter: { adjust: (...a) => core.meter.adjust(...a), read: () => core.meter.read() }, storage, locks: globalThis.navigator?.locks ?? null });
    try { core.shop.recover(); } catch (error) { console.warn('[progress] recover', error); }
    core.changed = () => { for (const f of core.listeners) { try { f(core.store.get()); } catch (error) { console.warn('[progress]', error); } } };
  } else if (meter) core.meter = meter;
  return core;
}

/** Open the garage (lazy: the views load now). `ctx` extends the core with the game's parts. */
export async function openGarage(ctx = {}, tab = 'paint') {
  const c = progressCore();
  const { createGarage } = await import('./garage-view.js');
  c.garage ??= createGarage({ ...c, ...ctx, courseName: (id) => COURSE_NAMES[id] ?? id });
  c.garage.setContext?.({ ...c, ...ctx, courseName: (id) => COURSE_NAMES[id] ?? id });
  c.garage.open(tab);
  return c.garage;
}

/**
 * ctx: { race, meter, cab (the player's taxi view), scene, audio() (street audio or null), car() (the
 * player's car), vehicle() (the model id the player drives), ground(x, z), params, $, and for a won car
 * by the taxi: taxi() (the taxi's state), setDown(record) and pickUp(id) (main.js: a stray in the street,
 * or out of it), carBlocked(model, state), inCar(id) (the player is in the car of that record) }.
 */
export function startProgress(ctx) {
  const c = progressCore(ctx.meter);
  const { store } = c;
  const params = ctx.params ?? new URLSearchParams(globalThis.location?.search ?? '');
  const loadout = createLoadout(ctx);
  const apply = (force = false) => loadout.apply(store.get().chosen, force);
  c.listeners.add(() => apply());
  let lastRace = null; // { events, rows } of the race just finished
  const stock = () => isBoardRun(params) && !store.get().settings.upgradesOnBoard;

  // ---- the race's hook
  globalThis.__fogCityProgress = {
    raceTune(tune) {
      if (!tune) return tune;
      const v = ctx.vehicle?.() ?? 'taxi';
      if (!PLAYER_CARS.includes(v)) return tune; // (upgrades fit the player's own car: a won car races as the game already races it)
      return upgradedTune(tune, store.get().owned.upgrade, { stock: stock() });
    },
    raceFinished(race) {
      let events = [];
      store.update((d) => {
        const out = recordRace(d.rivals, race, d.races);
        if (!out.counted) return;
        d.rivals = out.rivals;
        d.races = [...d.races, race.id].slice(-32);
        events = out.events;
      });
      for (const e of events) if (e.type === 'won') store.grant('car', e.car, 'rival');
      lastRace = { id: race.id, events, rematch: race.rematch, stock: stock() && PLAYER_CARS.includes(ctx.vehicle?.() ?? 'taxi') };
      c.changed();
    },
    cardRows() {
      if (!lastRace) return [];
      const rows = [];
      for (const e of lastRace.events) {
        const first = STORIES[e.rival].name.split(' ')[0];
        if (e.type === 'line' || e.type === 'lost' || e.type === 'won') rows.push([first, '“' + e.text + '”']);
        if (e.type === 'offer') rows.push(['Rematch', first + ' asks · ' + COURSE_NAMES[STORIES[e.rival].home]]);
        if (e.type === 'won') rows.push(['Garage', (itemOf('car', e.car)?.name ?? 'The car') + ' is yours']);
      }
      if (lastRace.stock) rows.push(['Car', 'Stock car']);
      return rows;
    },
  };

  // ---- the one function other builds call (and the test hooks)
  const api = {
    /** Grant a reward: kind 'paint' | 'horn' | 'upgrade' | 'car', a catalogue id, a source name. True when new. */
    grant(kind, id, source = 'grant') { const added = store.grant(kind, id, source); if (added) c.changed(); return added; },
    open: (tab) => openGarage(gameCtx, tab),
    close: () => c.garage?.close(),
    info: () => ({ store: store.get(), balance: c.shop.balance(), loadout: loadout.info(), lastRace, stock: stock(), garage: c.garage?.info?.() ?? { open: false, loaded: false },
      marker: { ...markerState }, next: nextPurchase(forSale(), store.get().owned)?.id ?? null }),
    buy: async (kind, id) => { const r = await c.shop.buy(kind, id); c.changed(); return r; },
    choose: (kind, id) => { const ok = store.choose(kind, id); c.changed(); return ok; },
    setting: (name, value) => store.setSetting(name, value),
    rematch: (rival) => startRematch(rival),
    /** The player gets a car that they own and sits in it at once (the end of the story). True when it worked. */
    async drive(id) {
      const item = itemOf('car', id), where = item && store.owns('car', id) ? await parkWonCar(item) : false;
      if (where === 'driving') return true;
      const record = where && wonParking.out();
      return Boolean(record && ctx.enter && (await ctx.enter(record)));
    },
  };
  globalThis.fogCityProgress = api;

  function startRematch(rival) {
    const card = rivalCard(rival, store.get().rivals[rival]);
    if (!card.offer || !ctx.race?.startRematch) return false;
    c.garage?.close();
    return ctx.race.startRematch(rival, card.home, ctx.car?.() ?? null);
  }
  try { for (const c of ctx.race?.courses?.() ?? []) COURSE_NAMES[c.id] = c.name; } catch { /* the names above */ }
  const gameCtx = { race: ctx.race, car: ctx.car, audio: ctx.audio, park: (car) => parkWonCar(car), startRematch, inGame: true,
    takeFares: () => { c.garage?.close(); document.getElementById('hail')?.click(); },
    startRace: () => { c.garage?.close(); (document.getElementById('race-start'))?.click(); } };

  // ---- a won car by the taxi: set down in the street as a stray (main.js setDownCar), driven with F or E beside it
  // (one placement at a time: won-car.mjs createWonCarParking)
  const wonParking = createWonCarParking({
    plan: async (item) => {
      const { sportsVehicles, streetVehicles } = await import('../street-vehicles.mjs');
      const { makeCar } = await import('../../src/sim/car.ts');
      const taxi = ctx.taxi?.() ?? ctx.car();
      return planWonCar(item, [...sportsVehicles, ...streetVehicles], taxi,
        (x, z, heading) => makeCar(x, z, heading, ctx.ground?.(x, z) ?? taxi.y ?? 0),
        (model, state) => Boolean(ctx.carBlocked?.(model, state)));
    },
    setDown: (record) => ctx.setDown(record),
    pickUp: (id) => ctx.pickUp?.(id),
    inCar: (id) => ctx.inCar?.(id),
  });
  /** 'behind' or 'ahead' (of the taxi) when the car is set down, 'driving' when the player is in it, false with no room. */
  function parkWonCar(item) {
    if (!ctx.setDown || !ctx.car) return Promise.resolve(false);
    return wonParking.park(item);
  }

  // ---- the pause menu's entry
  const drive = document.getElementById('opt-drive')?.parentElement;
  if (drive && !document.getElementById('progress-garage')) {
    const b = document.createElement('button');
    b.id = 'progress-garage';
    b.textContent = 'Garage and shop';
    b.title = 'Paint, horns, upgrades and your rivals';
    b.addEventListener('click', () => { document.getElementById('options').hidden = true; document.getElementById('menu')?.setAttribute('aria-expanded', 'false'); openGarage(gameCtx); });
    const anchor = drive.querySelector('#race-dax');
    if (anchor) anchor.after(b); else drive.append(b);
  }

  // ---- the result card: the rematch button of an open offer
  const actions = document.getElementById('race-actions');
  let rematchBtn = null;
  if (actions) {
    rematchBtn = document.createElement('button');
    rematchBtn.id = 'progress-rematch';
    rematchBtn.hidden = true;
    rematchBtn.addEventListener('click', () => { const id = rematchBtn.dataset.rival; if (id) startRematch(id); });
    actions.prepend(rematchBtn);
  }

  // ---- the garage marker at the Pier 39 entrance
  const markerState = { near: false, shown: false, opens: 0, armed: true };
  let marker = null;
  if (ctx.scene) {
    marker = new T.Group();
    marker.name = 'progress:garage-marker';
    const ring = new T.Mesh(new T.RingGeometry(GARAGE_MARKER.r - .45, GARAGE_MARKER.r, 48), new T.MeshBasicMaterial({ color: 0x46c8ff, transparent: true, opacity: .55, depthWrite: false, side: T.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    const disc = new T.Mesh(new T.CircleGeometry(GARAGE_MARKER.r - .45, 48), new T.MeshBasicMaterial({ color: 0x46c8ff, transparent: true, opacity: .12, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2;
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 96;
    const g = canvas.getContext('2d');
    g.fillStyle = 'rgba(10,20,30,.82)'; g.beginPath(); g.roundRect(4, 4, 248, 88, 18); g.fill();
    g.fillStyle = '#46c8ff'; g.fillRect(24, 74, 208, 4);
    g.fillStyle = '#eaf7ff'; g.font = '700 38px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Garage', 128, 40);
    const tag = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(canvas), depthTest: true, transparent: true }));
    tag.scale.set(3.2, 1.2, 1);
    tag.position.y = 3.2;
    marker.add(ring, disc, tag);
    const y = ctx.ground?.(GARAGE_MARKER.x, GARAGE_MARKER.z) ?? 0;
    marker.position.set(GARAGE_MARKER.x, y + .2, GARAGE_MARKER.z);
    marker.visible = false;
    ctx.scene.add(marker);
  }

  // ---- the fifth nitro bottle on the boost HUD (the larger tank)
  let pip5 = null;
  function fifthPip() {
    const pips = document.querySelector('#race-boost .pips');
    if (!pips) return;
    const want = store.get().owned.upgrade.includes('nitro-tank') && !stock() && PLAYER_CARS.includes(ctx.vehicle?.() ?? 'taxi');
    if (want && !pip5) {
      pip5 = document.createElement('i'); pip5.className = 'progress-pip';
      const can = document.createElement('s'), fill = document.createElement('b');
      can.append(fill); pip5.append(can); pips.append(pip5);
    }
    if (pip5) pip5.hidden = !want;
    if (!want || !pip5) return;
    const units = raceInfo()?.m3?.boost?.units ?? 0;
    const f = Math.max(0, Math.min(1, (units - BOOST.max) / BOOST.pip));
    pip5.firstChild.firstChild.style.height = (f * 100).toFixed(0) + '%';
    pip5.classList.toggle('ready', f >= 1 - 1e-6);
  }

  // ---- once a frame (cheap): the marker, the loadout, the result card's button
  let still = 0, last = performance.now(), tick = 0, infoAt = -1, infoNow = null;
  // (race.info() once a frame at most, and only on the frames that read it)
  const raceInfo = () => { if (infoAt !== tick) { infoAt = tick; infoNow = ctx.race?.info?.() ?? null; } return infoNow; };
  function frame(now) {
    const dt = Math.min(.1, (now - last) / 1000); last = now;
    tick++;
    const car = ctx.car?.();
    if (marker && car) {
      const d = Math.hypot(car.x - GARAGE_MARKER.x, car.z - GARAGE_MARKER.z);
      marker.visible = d < 260;
      if (marker.visible) marker.children[0].material.opacity = .45 + .2 * Math.sin(now / 300);
      const busy = Boolean(ctx.race?.active?.());
      markerState.near = d < GARAGE_MARKER.r;
      if (d > GARAGE_MARKER.leave) markerState.armed = true;
      still = markerState.near && Math.hypot(car.speed ?? 0, car.lateral ?? 0) < GARAGE_MARKER.still ? still + dt : 0;
      if (still >= GARAGE_MARKER.wait && markerState.armed && !busy && !c.garage?.isOpen?.()) {
        markerState.armed = false; markerState.opens++;
        openGarage(gameCtx);
      }
    }
    if (tick % 15 === 0) apply();
    if (rematchBtn) {
      const phase = tick % 6 === 0 ? raceInfo()?.phase ?? null : rematchBtn.dataset.phase || null;
      rematchBtn.dataset.phase = phase ?? '';
      const open = phase === 'result' ? RIVAL_IDS.find((id) => rivalCard(id, store.get().rivals[id]).offer && lastRace?.events.some((e) => e.rival === id && (e.type === 'offer' || e.type === 'lost'))) : null;
      rematchBtn.hidden = !open;
      if (open && rematchBtn.dataset.rival !== open) { rematchBtn.dataset.rival = open; rematchBtn.textContent = 'Rematch ' + STORIES[open].name.split(' ')[0] + ' · no stake'; }
    }
    if (tick % 4 === 0) fifthPip();
    requestAnimationFrame(frame);
  }
  apply(true);
  requestAnimationFrame(frame);
  return api;
}

export { priceText, signedDollars, CARS };
