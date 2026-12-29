// The game's garage and shop beside the drive (waterfront/progress, "Progress S5: money has a use and a
// win has a result the player sees"): the paints, horns and taxi upgrades the fare and race money buys,
// the seven rivals' stories told on the race's result card, and the garage at the Pier 39 entrance on
// Beach Street, which opens when the cab stands in its ring (the course passes over it at metre 2,419).
//
// Every rule is the game's own module: what the player owns and has chosen and each rival's story
// (progress/store.mjs, kept under its own key with what the device keeps), the shop and its one
// booking a purchase (shop.mjs, in the taxi's own wallet: waterfront/taximeter.mjs), the catalogue
// (catalog.mjs), the upgrades as race-tune numbers (upgrades.mjs), the stories (rivals-story.mjs),
// the horns' sound (horns.mjs) and each item's button and the shop's "next" line (shop-view.js's
// actionFor and nextLine, which touch no page). What is written here is the glue the page modules
// keep inline round them (progress/index.js startProgress: the race's hook, the garage marker's
// frame and the result card's rows; garage-view.js createGarage: its tabs, focus, buttons and toasts;
// story-view.js renderRivals: each rival card's lines), each piece naming the lines it mirrors;
// visionos/tests/drift-guard.spec-node.mjs fails when they change.
//
// The paint the shop sells is laid on the taxi's livery as apply-loadout.js's shader lays it
// (`paintTexel` below, its fragment lines as numbers; the app recolours the livery picture with the
// same lines and cuts a two-tone paint's body at the belt; its turntable is a copy of the drive's own
// cab, in the paint on view). Not carried: a won car on the turntable, the gold and pearl paints'
// thin-film shimmer (RealityKit's material has no iridescence; their clearcoat is carried), a won car
// parked by the taxi and driven (the drive has no takeover), and the rematches (a rival's home course
// is a race the drive has no grid for yet: the offer is told and kept, as the game keeps it).
//
// Pure: no DOM, no clock (the tick's own), no Math.random.
import { DT } from '../../src/sim/contract.ts';

/** The rate the shop's horns are drawn at (horns.mjs hornSamples' default, as garage-view.js and progress/index.js ask for them). */
export const HORN_RATE = 22050;

/** A tick's time in ms as a 60 Hz page's frames would have it (the marker's standing time sums their gaps). */
const FRAME_MS = 1000 / Math.round(1 / DT);
import { createProgressStore } from '../../waterfront/progress/store.mjs';
import { createShop, shopClosed, nextPurchase } from '../../waterfront/progress/shop.mjs';
import { actionFor, nextLine } from '../../waterfront/progress/shop-view.js';
import { PAINTS, HORNS, UPGRADES, CARS, TAXI, itemOf, forSale, priceText } from '../../waterfront/progress/catalog.mjs';
import { upgradedTune } from '../../waterfront/progress/upgrades.mjs';
import { recordRace, STORIES, RIVAL_IDS, rivalCard, BEATS_FOR_OFFER } from '../../waterfront/progress/rivals-story.mjs';
import { hornSamples, HORN_SOUNDS } from '../../waterfront/progress/horns.mjs';
import { signedDollars } from '../../waterfront/taximeter.mjs';
import { BOOST } from '../../waterfront/race/boost.mjs';

/**
 * The garage marker at the Pier 39 entrance (progress/index.js GARAGE_MARKER, a three.js file this
 * cannot import; a drift guard holds it to its line): its middle, the ring's radius, how far the cab
 * goes before it opens again, the speed under which the cab stands still and how long it stands.
 * `show`: the distance it is drawn within (`marker.visible = d < 260`); the ring (`RingGeometry(r -
 * .45, r, 48)`, #46c8ff at .55, its opacity pulsing `.45 + .2 sin(now / 300)`), the disc inside it
 * (.12) and the tag "Garage" 3.2 m up (a 3.2 x 1.2 sprite), all 0.2 m over the ground.
 */
export const GARAGE_MARKER = Object.freeze({
  x: -1568.9, z: -1367.2, r: 5, leave: 9, still: 0.8, wait: 0.6, show: 260,
  ring: Object.freeze({ inner: 4.55, segments: 48, colour: '#46c8ff', opacity: 0.55, pulse: Object.freeze({ base: 0.45, swing: 0.2, msPerRad: 300 }) }),
  disc: Object.freeze({ opacity: 0.12 }), tag: Object.freeze({ text: 'Garage', up: 3.2, width: 3.2, height: 1.2 }), lift: 0.2,
});

/**
 * The garage screen's words and order (garage-view.js, shop-view.js and story-view.js; a drift guard
 * reads each in its file): the tabs, the hint with nothing picked, an upgrade's measured change and
 * icon, the toasts, the closed shop, the rival cards' lines.
 */
export const GARAGE_WORDS = Object.freeze({
  title: 'Garage', place: 'Pier 39', back: '← Back', balance: 'Balance', aria: 'Garage and shop',
  tabs: Object.freeze([['paint', 'Paint'], ['horn', 'Horn'], ['upgrade', 'Upgrades'], ['rivals', 'Rivals']]),
  hints: Object.freeze({ upgrade: 'Upgrades work in races. A board run uses the stock car.', horn: 'Pick a horn to see its sound and try it.', paint: 'Pick a paint to see it on the car.' }),
  rivalsHint: 'Finish ahead of a rival three times and they ask for a rematch on their home course. Win it and their car is yours. The city is open: no race locks anything.',
  upgradeStat: Object.freeze({ 'nitro-tank': 'Nitro bottles: 8 → 9', 'drift-refill': 'Nitro from a drift: 10 → 12.5 a second', brakes: 'Stop from 60 mph: 75 ft → 72 ft' }),
  upgradeIcon: Object.freeze({ 'nitro-tank': '◉ +1', 'drift-refill': '↻ +25%', brakes: '■ −5%' }),
  upgradeRaces: 'Races only, in your own car. A board run uses the stock car.',
  owned: 'Owned', play: '▶ Play once', yourTaxi: 'Your taxi', taxi: 'Taxi', inUse: ' · in use', preview: ' · preview',
  alreadyYours: 'Already yours', notThisTime: 'Not this time', fitted: ' fitted', isYours: ' is yours', using: ' in use',
  closedTitle: 'Pay off the race debt first',
  closedWhy: 'The shop opens again when your balance is back to $0. Fares pay about $200 a shift; a ladder race pays $1,000 to $3,750 for first and $500 for second, and beating Dax pays $1,000.',
  closedDetail: 'Owned items stay yours, and you can still choose them below once the debt is paid.',
  takeFares: 'Take fares', race: 'Race',
  rivalWon: 'Rematch won', rivalAsk: (first) => 'Finish ahead of ' + first + ' in any race.', prize: ' is in your garage', prizeDim: 'Win the rematch to take this car',
  rematchReady: 'Rematch ready · ', rematchNote: 'One against one, at full pace. No stake.',
  rematchTried: (n) => 'Tried ' + n + (n === 1 ? ' time' : ' times') + '. No stake: a loss costs nothing.',
  // (the result card's rows, progress/index.js cardRows)
  rowRematch: 'Rematch', rowAsks: ' asks · ', rowGarage: 'Garage', rowCarYours: ' is yours', rowCar: 'Car', rowStock: 'Stock car',
  // (garage-view.js: a won car on the turntable; the drive parks none by the taxi to drive)
  wonCarStays: ' It stays in the garage: the drive has no takeover to drive it yet.',
});

/** The race courses by id, as progress/index.js COURSE_NAMES names them (a drift guard holds it). */
export const COURSE_NAMES = Object.freeze({ north: 'Ferry Building to the Marina', wharf: 'Fisherman\'s Wharf sprint', ggp: 'Golden Gate Park loop', alamo: 'Alamo Square and the Panhandle', hills: 'Russian Hill' });

/** s a toast stays (garage-view.js say: `toastUntil = performance.now() + 2200`). */
export const GARAGE_TOAST_S = 2.2;

/**
 * The paint on the taxi's livery as apply-loadout.js's shader lays it on a texel (its `map_fragment`
 * lines): `c` the texel's linear colour times the material's (diffuseColor.rgb), `target` the paint's
 * linear colour (its body, or its top above the belt), `stock` the livery yellow's (#f2b51d) linear
 * colour. Returns the colour the shader leaves: the texel near the yellow in hue and saturated enough
 * takes the target at the texel's own brightness against the yellow's; the black letters and white
 * checks keep theirs. [r, g, b] linear.
 */
export function paintTexel(c, target, stock) {
  const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  const unit = (v) => { const n = Math.hypot(v[0], v[1], v[2]); return n > 0 ? [v[0] / n, v[1] / n, v[2] / n] : [0, 0, 0]; };
  const a = unit([c[0] + 1e-4, c[1] + 1e-4, c[2] + 1e-4]), b = unit(stock);
  const near = 1 - smooth(0.08, 0.22, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
  const sat = smooth(0.08, 0.22, Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]));
  const luma = (v) => 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  const lum = luma(c) / Math.max(1e-3, luma(stock));
  const mask = near * sat;
  return [0, 1, 2].map((i) => c[i] + (target[i] * lum - c[i]) * mask);
}

/** sRGB "#rrggbb" to linear [r, g, b] (three's Color.set under its colour management). */
export function linearOf(hex) {
  const v = parseInt(String(hex).replace('#', ''), 16);
  const lin = (x) => { const s = x / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return [lin((v >> 16) & 255), lin((v >> 8) & 255), lin(v & 255)];
}

/**
 * The paint as the app lays it (apply-loadout.js applyPaint): `on` false for the stock yellow (the
 * livery as drawn), the body colour and the top (a two-tone's above the belt line, half the painted
 * meshes' height: BELT), its finish, and the clearcoat the shader's paint keeps (1 for the stock
 * yellow on the mapped livery and a pearl, else the model's own).
 */
export const PAINT_BELT = 0.5;
export function paintLook(id) {
  const paint = itemOf('paint', id) ?? itemOf('paint', 'taxi-yellow');
  return { id: paint.id, name: paint.name, on: !paint.stock, colour: paint.colour, top: paint.top ?? paint.colour, twoTone: paint.finish === 'two-tone',
    finish: paint.finish, clearcoat: paint.stock || paint.finish === 'pearl' ? 1 : null, stock: '#f2b51d', belt: PAINT_BELT };
}

/**
 * The garage and shop. `host`: { storage (the device's kept text, as the taximeter's), meter (a
 * taximeter on that storage: adjust, read), warn }. Stepped once a tick after the drive's own.
 */
export function createProgressSession(host) {
  const store = createProgressStore(host.storage ?? null, { warn: host.warn ?? (() => {}) });
  const meter = host.meter;
  const shop = createShop({ store, meter: { adjust: (...a) => meter.adjust(...a), read: () => meter.read() }, storage: host.storage ?? null, locks: null });
  try { shop.recover(); } catch { /* nothing to finish */ }
  let version = 0, t = 0, events = [];
  const changed = () => { version++; };

  // ---- the race's hook (progress/index.js globalThis.__fogCityProgress)
  let lastRace = null;
  /** The upgraded race tune (the taxi; the drive has no board run, so never the stock car). */
  function raceTune(tune) {
    if (!tune) return tune;
    return upgradedTune(tune, store.get().owned.upgrade, { stock: false });
  }
  /** A race at its line: its beats into the rivals' stories, a rival's car granted on a won rematch. */
  function raceFinished(race) {
    let out = [];
    store.update((d) => {
      const r = recordRace(d.rivals, race, d.races);
      if (!r.counted) return;
      d.rivals = r.rivals;
      d.races = [...d.races, race.id].slice(-32);
      out = r.events;
    });
    for (const e of out) if (e.type === 'won') store.grant('car', e.car, 'rival');
    lastRace = { id: race.id, events: out, rematch: race.rematch, stock: false };
    for (const e of out) events.push({ type: 'garage', what: 'story', rival: e.rival, story: e.type, text: e.text });
    changed();
    return out;
  }
  /** The result card's rows (cardRows): [label, text]. */
  function cardRows() {
    if (!lastRace) return [];
    const rows = [];
    for (const e of lastRace.events) {
      const first = STORIES[e.rival].name.split(' ')[0];
      if (e.type === 'line' || e.type === 'lost' || e.type === 'won') rows.push([first, '“' + e.text + '”']);
      if (e.type === 'offer') rows.push([GARAGE_WORDS.rowRematch, first + GARAGE_WORDS.rowAsks + COURSE_NAMES[STORIES[e.rival].home]]);
      if (e.type === 'won') rows.push([GARAGE_WORDS.rowGarage, (itemOf('car', e.car)?.name ?? 'The car') + GARAGE_WORDS.rowCarYours]);
    }
    if (lastRace.stock) rows.push([GARAGE_WORDS.rowCar, GARAGE_WORDS.rowStock]);
    return rows;
  }

  // ---- the garage marker (progress/index.js frame)
  const marker = { near: false, shown: false, opens: 0, armed: true, d: Infinity };
  // (the page's clock: a drawn frame's time, here the tick's at 60 a second, and the standing time
  // summed from the frames' gaps as index.js sums them, `dt = min(.1, (now - last) / 1000)`)
  let still = 0, frames = 0, lastMs = 0;
  // ---- the garage screen (garage-view.js createGarage)
  let open = false, tab = 'paint', selected = null, preview = null, viewCar = 'taxi', focus = null, toastText = null, toastUntil = -1;
  const state = { buys: 0, previews: 0, opened: 0 };
  const data = () => store.get();
  const balance = () => shop.balance();
  // (what the screen shows from the store and the wallet, when the device's record was last read:
  // a record handed over again with nothing new in it moves nothing, so the app reads nothing again)
  const looked = () => JSON.stringify([store.get(), balance()]);
  let seen = looked();
  const say = (text) => { toastText = text; toastUntil = t + GARAGE_TOAST_S; changed(); };

  function setTab(id) {
    if (!GARAGE_WORDS.tabs.some(([k]) => k === id)) return false;
    tab = id; selected = null;
    if (id !== 'paint') preview = null;
    focus = 'tab:' + id;
    changed();
    return true;
  }
  const cycleTab = (dir) => { const i = GARAGE_WORDS.tabs.findIndex(([id]) => id === tab); setTab(GARAGE_WORDS.tabs[(i + dir + GARAGE_WORDS.tabs.length) % GARAGE_WORDS.tabs.length][0]); };
  const itemsOf = (kind) => (kind === 'paint' ? PAINTS : kind === 'horn' ? HORNS : UPGRADES);

  function openGarage(t0 = 'paint') {
    if (open) { setTab(t0); return; }
    open = true; state.opened++;
    tab = t0; selected = null; preview = null; viewCar = data().chosen.car === 'taxi' ? 'taxi' : data().chosen.car;
    focus = 'tab:' + tab;
    events.push({ type: 'garage', what: 'open' });
    changed();
  }
  function closeGarage() {
    if (!open) return;
    open = false; preview = null; selected = null; focus = null;
    events.push({ type: 'garage', what: 'close' });
    changed();
  }
  function select(id) {
    if (tab === 'rivals') return false;
    const it = itemOf(tab, id);
    if (!it) return false;
    selected = it.id;
    if (it.kind === 'paint') { preview = it.id; state.previews++; if (viewCar !== 'taxi') viewCar = 'taxi'; }
    focus = 'item:' + it.id;
    changed();
    return true;
  }
  function chooseCar(id) {
    const d = data();
    if (id !== 'taxi' && !d.owned.car.includes(id)) return false;
    viewCar = id;
    if (id !== 'taxi') preview = null;
    focus = 'car:' + id;
    changed();
    return true;
  }
  /** The item's main button (doAction): Buy, or Use. A purchase's answer comes as an event. */
  function doAction(id = selected) {
    const it = id ? itemOf(tab, id) : null;
    if (!it) return false;
    const d = data(), act = actionFor(it, d, balance(), d.chosen[it.kind]);
    if (!act.enabled) return false;
    if (act.kind === 'buy') {
      Promise.resolve(shop.buy(it.kind, it.id)).then((r) => {
        if (!r.ok) { say(r.reason === 'owned' ? GARAGE_WORDS.alreadyYours : GARAGE_WORDS.notThisTime); events.push({ type: 'garage', what: 'bought', ok: false, kind: it.kind, id: it.id, reason: r.reason ?? null }); return; }
        state.buys++;
        if (it.kind !== 'upgrade') store.choose(it.kind, it.id);
        say(it.name + (it.kind === 'upgrade' ? GARAGE_WORDS.fitted : GARAGE_WORDS.isYours));
        events.push({ type: 'garage', what: 'bought', ok: true, kind: it.kind, id: it.id, balance: balance() });
        changed();
      }, () => { say(GARAGE_WORDS.notThisTime); });
    } else if (act.kind === 'use') {
      store.choose(it.kind, it.id);
      say(it.name + GARAGE_WORDS.using);
      events.push({ type: 'garage', what: 'chose', kind: it.kind, id: it.id });
    }
    focus = 'main';
    changed();
    return true;
  }
  /** A horn played once (playHorn): the app sounds it, then the chosen one again. */
  function playHorn(id = selected) {
    // (garage-view.js playHorn: the stock horn too, the game's own recording on the street's audio)
    if (id !== 'stock' && !HORN_SOUNDS[id]) return false;
    events.push({ type: 'garage', what: 'horn', id });
    return true;
  }

  /** The buttons in the screen's order (the page's focus order: back, the cars, the tabs, the list, the detail's). */
  function focusable() {
    const d = data(), bal = balance(), out = ['back'];
    for (const c of [TAXI, ...CARS.filter((c) => d.owned.car.includes(c.id))]) out.push('car:' + c.id);
    for (const [id] of GARAGE_WORDS.tabs) out.push('tab:' + id);
    const closed = shopClosed(bal, d.settings) && tab !== 'rivals';
    if (tab === 'rivals') {
      // (the rematch buttons are shown, as the start menu's garage shows them: they say where the rematch is)
    } else if (closed) out.push('fares', 'race');
    else for (const it of itemsOf(tab)) out.push('item:' + it.id);
    if (!closed && tab !== 'rivals' && viewCar === 'taxi' && selected) {
      const it = itemOf(tab, selected);
      if (it?.kind === 'horn') out.push('play');
      const act = it ? actionFor(it, d, bal, d.chosen[it.kind]) : null;
      if (act?.enabled) out.push('main');
    }
    return out;
  }
  /** A button pressed: its focus id (back, car:<id>, tab:<id>, item:<id>, play, main, fares, race). */
  function press(id) {
    const s = String(id);
    if (!open) return false;
    if (s === 'back') { closeGarage(); return true; }
    if (s.startsWith('tab:')) return setTab(s.slice(4));
    if (s.startsWith('car:')) return chooseCar(s.slice(4));
    if (s.startsWith('item:')) return select(s.slice(5));
    if (s === 'play') return playHorn();
    if (s === 'main') return doAction();
    if (s === 'fares' || s === 'race') { closeGarage(); events.push({ type: 'garage', what: s }); return true; }
    return false;
  }
  /**
   * The garage's keys (garage-view.js onKey and pollPad): 'up' / 'left' and 'down' / 'right' move the
   * focus (wrapping), 'prev' and 'next' cycle the tabs (Q E, LB RB), 'press' clicks the focused button
   * (Enter, A), 'back' closes (Esc, B).
   */
  function key(k) {
    if (!open) return false;
    if (k === 'back') { closeGarage(); return true; }
    if (k === 'prev' || k === 'next') { cycleTab(k === 'prev' ? -1 : 1); return true; }
    if (k === 'press') return focus ? press(focus) : false;
    if (k === 'up' || k === 'left' || k === 'down' || k === 'right') {
      const items = focusable(), dir = k === 'down' || k === 'right' ? 1 : -1;
      const at = items.indexOf(focus);
      focus = items[at < 0 ? (dir > 0 ? 0 : items.length - 1) : (at + dir + items.length) % items.length];
      changed();
      return true;
    }
    return false;
  }

  /**
   * One tick (progress/index.js frame, once a drawn frame; here once a tick): the marker shown within
   * its distance, the cab in its ring, standing still for `wait` s, opens the garage unless a race is on
   * or the garage is open; it opens again only once the cab has been `leave` m away.
   */
  function frame(car, busy) {
    t += DT;
    frames++;
    const now = frames * FRAME_MS, dt = Math.min(0.1, (now - lastMs) / 1000);
    lastMs = now;
    if (toastText && t >= toastUntil) { toastText = null; changed(); }
    if (!car) return;
    const d = Math.hypot(car.x - GARAGE_MARKER.x, car.z - GARAGE_MARKER.z);
    marker.d = d;
    const shown = d < GARAGE_MARKER.show, near = d < GARAGE_MARKER.r;
    if (shown !== marker.shown || near !== marker.near) changed();
    marker.shown = shown; marker.near = near;
    if (d > GARAGE_MARKER.leave) marker.armed = true;
    still = near && Math.hypot(car.speed ?? 0, car.lateral ?? 0) < GARAGE_MARKER.still ? still + dt : 0;
    if (still >= GARAGE_MARKER.wait && marker.armed && !busy && !open) {
      marker.armed = false; marker.opens++;
      openGarage();
    }
  }

  /** What the garage screen shows now (render, renderDetail, renderCars, renderRivals, renderClosed). */
  function text() {
    const d = data(), bal = balance();
    const closed = shopClosed(bal, d.settings) && tab !== 'rivals';
    const carItem = itemOf('car', viewCar) ?? TAXI;
    const paintOnView = preview ?? d.chosen.paint;
    const tile = (it) => {
      const act = actionFor(it, d, bal, d.chosen[it.kind]);
      const status = act.kind === 'using' ? act.label : act.kind === 'use' ? GARAGE_WORDS.owned : it.price ? priceText(it.price) : GARAGE_WORDS.owned;
      return { id: it.id, kind: it.kind, name: it.name, about: it.about, price: it.price, status, using: act.kind === 'using', owned: act.kind === 'using' || act.kind === 'use',
        selected: selected === it.id, action: act, colour: it.colour ?? null, top: it.top ?? null, finish: it.finish ?? null,
        icon: it.kind === 'upgrade' ? GARAGE_WORDS.upgradeIcon[it.id] ?? '◆' : null, loop: it.kind === 'horn' ? Boolean(HORN_SOUNDS[it.id]?.loop) : null };
    };
    let detail = null;
    if (tab === 'rivals') detail = { lines: [GARAGE_WORDS.rivalsHint] };
    else if (closed) detail = { lines: [GARAGE_WORDS.closedDetail] };
    else if (viewCar !== 'taxi') {
      const it = itemOf('car', viewCar);
      detail = { title: it.name, lines: [it.about + GARAGE_WORDS.wonCarStays] };
    } else if (!selected) detail = { lines: [GARAGE_WORDS.hints[tab]] };
    else {
      const it = itemOf(tab, selected), act = actionFor(it, d, bal, d.chosen[it.kind]);
      const lines = [it.about];
      if (it.kind === 'upgrade') lines.push(GARAGE_WORDS.upgradeStat[it.id], GARAGE_WORDS.upgradeRaces);
      if (act.reason && act.kind === 'locked') lines.push(act.reason);
      detail = { title: it.name, lines, main: act, play: it.kind === 'horn' ? GARAGE_WORDS.play : null, horn: it.kind === 'horn' ? it.id : null };
    }
    const cars = [TAXI, ...CARS.filter((c) => d.owned.car.includes(c.id))].map((c) => ({
      id: c.id, label: c.id === 'taxi' ? GARAGE_WORDS.taxi + (d.chosen.car === 'taxi' ? GARAGE_WORDS.inUse : '') : c.name.replace(/'s /, '’s '),
      model: c.id === 'taxi' ? 'taxi-sedan' : c.model, paint: c.id === 'taxi' ? itemOf('paint', d.chosen.paint)?.colour ?? '#f2b51d' : c.paint, onView: viewCar === c.id,
    }));
    return {
      open, tab, focus, version,
      title: GARAGE_WORDS.title, place: GARAGE_WORDS.place, back: GARAGE_WORDS.back, balanceLabel: GARAGE_WORDS.balance,
      balance: bal, balanceText: signedDollars(bal), debt: bal < 0, closed,
      tabs: GARAGE_WORDS.tabs.map(([id, label]) => ({ id, label, on: id === tab })),
      next: tab === 'rivals' || closed ? null : nextLine(d, bal),
      label: { title: carItem.id === 'taxi' ? GARAGE_WORDS.yourTaxi : carItem.name,
        line: carItem.id === 'taxi' ? (itemOf('paint', paintOnView)?.name ?? '') + (preview && preview !== d.chosen.paint ? GARAGE_WORDS.preview : '') : carItem.about },
      cars,
      items: tab === 'rivals' || closed ? [] : itemsOf(tab).map(tile),
      closedCard: closed ? { amount: signedDollars(bal), title: GARAGE_WORDS.closedTitle, why: GARAGE_WORDS.closedWhy, buttons: [GARAGE_WORDS.takeFares, GARAGE_WORDS.race] } : null,
      rivals: tab === 'rivals' ? rivals() : [],
      detail,
      toast: toastText,
      marker: { ...marker },
    };
  }
  /** The Rivals tab's cards (story-view.js renderRivals, from the drive: the button says where the rematch is). */
  function rivals() {
    const d = data();
    return RIVAL_IDS.map((id) => {
      const story = STORIES[id], card = rivalCard(id, d.rivals[id]), car = itemOf('car', story.car);
      const beats = Math.min(BEATS_FOR_OFFER, d.rivals[id]?.beats ?? 0);
      return { id, name: story.name, style: story.style, paint: car.paint, model: car.model, won: card.won, offer: card.offer, beats, of: BEATS_FOR_OFFER,
        meter: card.won ? GARAGE_WORDS.rivalWon : card.beatenText,
        line: card.won ? '“' + story.won + '”' : card.step >= 1 ? '“' + story.first + '”' : GARAGE_WORDS.rivalAsk(story.name.split(' ')[0]),
        prize: card.won ? car.name + GARAGE_WORDS.prize : card.offer ? null : GARAGE_WORDS.prizeDim,
        rematch: card.offer ? GARAGE_WORDS.rematchReady + COURSE_NAMES[card.home] : null,
        note: card.offer ? (card.tries ? GARAGE_WORDS.rematchTried(card.tries) : GARAGE_WORDS.rematchNote) : null };
    });
  }
  /** The taxi's paint and horn as chosen, or the paint on view while the garage previews one. */
  function loadout() {
    const d = data();
    const paint = open && viewCar === 'taxi' && preview ? preview : d.chosen.paint;
    return { paint: paintLook(paint), horn: d.chosen.horn, hornLoop: d.chosen.horn === 'stock' ? true : Boolean(HORN_SOUNDS[d.chosen.horn]?.loop), version };
  }
  /** Nitro bottles the race meter holds with the upgrades (the tank's ninth: race-car.mjs gives the meter the tune's boostCap; hud-boost.js shows the bottles past its rack of four as a number). */
  const bottles = () => (store.get().owned.upgrade.includes('nitro-tank') ? (BOOST.max + BOOST.pip) / BOOST.pip : BOOST.max / BOOST.pip);

  return {
    raceTune, raceFinished, cardRows, frame, text, loadout, bottles, key, press,
    open: (t0) => openGarage(t0 ?? 'paint'), close: closeGarage, isOpen: () => open,
    /** Grant (progress/index.js api.grant): true when new. */
    grant(kind, id, source = 'grant') { const added = store.grant(kind, id, source); if (added) changed(); return added; },
    choose(kind, id) { const ok = store.choose(kind, id); if (ok) changed(); return ok; },
    buy: (kind, id) => shop.buy(kind, id).then((r) => { changed(); return r; }),
    /** The horn's samples (horns.mjs hornSamples; the stock horn is the game's recording, null). */
    hornSamples: (id) => (id === 'stock' ? null : hornSamples(id, HORN_RATE)),
    store: () => store.get(), balance, version: () => version,
    /** What the device kept was handed over: the store reads it again. */
    reload() {
      store.reload();
      const now = looked();
      if (now !== seen) { seen = now; changed(); }
    },
    info: () => ({ store: store.get(), balance: balance(), lastRace, marker: { ...marker }, open, tab, selected, preview, viewCar, focus, focusable: open ? focusable() : [], ...state,
      next: nextPurchase(forSale(), store.get().owned)?.id ?? null }),
    takeEvents() { const out = events; events = []; return out; },
  };
}
