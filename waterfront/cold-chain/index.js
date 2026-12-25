// waterfront/cold-chain: two deliveries where the cargo has a temperature and San Francisco's microclimates matter (a
// wave 5 loop module: waterfront/loops attaches it; see loops/index.js for the contract).
//
//   Mother Dough Run   a starter older than the bridge, bought ($6) at a bakery counter on Jefferson St at the Wharf,
//                      for Brioche Labs, an $18-toast startup by South Park: keep it 74 to 81 °F. A sprint cools it, a
//                      red light warms it; the bay breeze is cold, the Mission is hot.
//   Compute Brick Run   a pallet of AI chips mid burn-in, from Pier 30-32 to Cauldron Mind's rack at Pier 70: keep them
//                      under 90 °C. They heat themselves; moving air cools them; hard stops, landings and crashes heat
//                      them. Over 90 °C they throttle (the CEO shouts), over 105 °C they shut down.
//
// To see: at each pickup a sign, a ring on the street and a column of light in the run's color (the drop has the game's
// own purple one, since the waypoint goes there; its own only while the waypoint is a fare's). The pallet glows as it
// heats. To read: one short line on the card at a time (runs.mjs: orderLine).
//
// The air is each district's (climate.mjs: 41 districts in three belts, the weather on top, the breeze on the streets by
// the water), the cargo follows it (thermal.mjs: Newton's cooling with the cab's speed as the airflow), the runs are
// judged by the time in the right range and the time to the par (runs.mjs), and the record (record.mjs) owes the pay
// until the wallet has it, so a reload pays once.
//
//   climate.mjs  the air of a district, the weather, the breeze      thermal.mjs  the cargo's temperature
//   runs.mjs     the runs, their lines, the judge, the pay           record.mjs   'fog-city-coldchain.v1'
//   card.js      the HUD card (left, order 17)                       layer.js     the city map: the air, the marks
//   page.js      the Cold chain page of the Career panel             model.js     the jar, the pallet, the signs
//
// A run starts at its pickup: stopped in the cab within REACH_M of the sign, the card's button, the key Y (Z does it too) or
// the controller's A. The waypoint goes to the drop. Stopped at the drop for DROP_HOLD_S: delivered. A run ends unpaid when
// the cargo is ruined, and the card says so. The player ends it at any time, with nothing said and nothing to pay: the × on
// the card, the key X, the controller's X held down, another goal on the city map (or none), a race, a mission or a Playground run,
// or LEAVE_S out of the cab. While the city map, a menu or photo mode is open the cargo and the clock wait. A run never
// starts in a race, a Playground run or card, a fare (a rider on board), a shift or its result card, a menu or photo mode,
// or on autopilot.
// The end emits 'coldchain' { id, run, title, delivered, grade, cents, xp } (and points, inBand, seconds, late, temp,
// repeat, share, why, day (the San Francisco calendar day, days since 1970), price (dough) or utilization (bricks)):
// career/ gives the XP from it.
import { TONES, money } from '../loops/ui.js';
import { holdToStop } from '../loops/hold-stop.js';
import { DEFAULT_WEATHER, climate, createBreeze, districtAt, toF, DISTRICT_AIR } from './climate.mjs';
import { CARGO, isGood, settlesAt, trendArrow, weatherLift, zoneOf } from './thermal.mjs';
import {
  DROP_HOLD_S, JOLT_S, LEAVE_S, NEAR_M, PAY, REACH_M, RUNS, RUN_IDS, STOP_SPEED, TICKS_PER_S, endRun, flashLine, gameDay, orderLine, repeatShare, shownTemp,
  startRun, stepRun, timeLeft,
} from './runs.mjs';
import { createRecord } from './record.mjs';
import { createCard } from './card.js';
import { ZONE_COLOUR, createLayer } from './layer.js';
import { createPage } from './page.js';
import { dashCorner, findCar, measureCar, rearDeck } from '../loops/on-car.js';
import { createCargoModel, createSigns, createVeil } from './model.js';
import { distanceText } from '../units.mjs';
import { withName } from '../key-names.mjs';

/** The record is written at most this often (s) while it has changes; at once after a run starts or ends. */
const WRITE_S = 2;
/** The end stays on the card this long (s of game time: a paused game keeps it); an offer at a pickup replaces it. */
const OVER_S = 6;
/** An order stays on the card at least this long (s): it never flickers between two at the edge of the green. */
const ORDER_S = 1.5;
/** The signs are drawn within this distance of the camera (m). */
const SIGN_M = 420;
/** The map's tint in a run: what each district does to the cargo at a steady speed (m/s: 31 mph for the starter, 25
 * mph for the chips, whose own heat makes any slower pace a throttle). */
const CRUISE = Object.freeze({ dough: 14, bricks: 11 });
/** A waypoint (with no id) this close to a drop is the run's own (m): cleared at the end. */
const WAYPOINT_M = 60;
/** The cab is looked for again this often in a run (s): a garage swap builds a new one. */
const CAB_S = 1.5;
/** The jar's size: life size, in the dash's passenger corner (larger, it fills the windshield in the cabin camera). */
const JAR_SIZE = 1;
// (the chips are coral, not violet: violet stands too near the waypoint's own purple column)
const TONE = Object.freeze({ dough: TONES.gold, bricks: TONES.coral });
const NOTE_TONE = Object.freeze({ dough: 'gold', bricks: 'coral' });
const SIGN_KIND = Object.freeze({ dough: ['loaf', 'toast'], bricks: ['chip', 'rack'] });

const pad2 = (n) => String(n).padStart(2, '0');
const clockText = (s) => { const a = Math.max(0, Math.round(s)); return Math.floor(a / 60) + ':' + pad2(a % 60); };
const round1 = (v) => Math.round(v * 10) / 10;

/** The card's gauge: the cargo's zones in their colours (0 to 1 from `lo` to `hi`, °C), the green where it should be. */
function scaleOf(run) {
  const c = CARGO[RUNS[run].cargo];
  if (run === 'dough') {
    // (the band is in the middle and wide, so the needle moves as the driver drives; further out it stops at the end)
    const half = (c.band[1] - c.band[0]) * 1.25, mid = (c.band[0] + c.band[1]) / 2, lo = mid - half, hi = mid + half, f = (v) => (v - lo) / (hi - lo);
    return { key: run, lo, hi, stops: [[0, f(c.band[0]), ZONE_COLOUR.asleep], [f(c.band[0]), f(c.band[1]), ZONE_COLOUR.good], [f(c.band[1]), 1, ZONE_COLOUR.sour]] };
  }
  const lo = 60, hi = c.ruin, f = (v) => (v - lo) / (hi - lo);
  return { key: run, lo, hi, stops: [[0, f(c.warm), ZONE_COLOUR.cool], [f(c.warm), f(c.limit), ZONE_COLOUR.warm], [f(c.limit), 1, ZONE_COLOUR.throttle]] };
}
const SCALES = Object.freeze(Object.fromEntries(RUN_IDS.map((id) => [id, scaleOf(id)])));

export function attachColdChain(ctx) {
  if (!ctx || typeof ctx.get !== 'function') return null;
  const record = createRecord(ctx.storage ?? null);
  const touch = () => Boolean(ctx.touchScreen?.matches);
  const pg = () => globalThis.__fogPlayground ?? null;
  const districts = ctx.geography?.districts?.districts ?? [];
  const breeze = createBreeze(ctx.roads ?? ctx.geography?.roads ?? null);
  const today = () => gameDay(Date.now());
  const bodyHas = (c) => Boolean(globalThis.document?.body?.classList?.contains(c));

  // ---------------------------------------------------------------- the things in the city
  let cargo = null, signs = null, veil = null;
  try { cargo = createCargoModel(); veil = createVeil(ctx.scene); } catch (error) { console.warn('[coldchain] cargo model', error); }
  const PLACES = RUN_IDS.flatMap((id) => {
    const r = RUNS[id];
    return [['pickup', r.pickup, SIGN_KIND[id][0]], ['drop', r.drop, SIGN_KIND[id][1]]].map(([kind, p, sign]) => {
      // (the board faces along the street, so a driver coming either way sees one of its faces)
      const facing = Math.atan2(p.x - p.mark.x, -(p.z - p.mark.z)) + Math.PI / 2;
      return { id: id + '-' + kind, run: id, kind, sign, tone: TONE[id], x: p.x, z: p.z, mark: p.mark, stop: { x: p.x, z: p.z }, facing,
        name: p.name, area: p.area, glyph: r.glyph, kick: r.title + ' \u00b7 ' + (kind === 'pickup' ? 'pickup' : 'drop') };
    });
  });
  const placeById = new Map(PLACES.map((p) => [p.id, p]));
  try { signs = createSigns(ctx.scene, PLACES.map((p) => ({ id: p.id, kind: p.sign, tone: p.tone, mark: p.mark, stop: p.stop, facing: p.facing }))); }
  catch (error) { console.warn('[coldchain] signs', error); }

  // ---------------------------------------------------------------- pay
  const booking = new Set();
  /** Book every line the record still owes. The wallet takes an id once, so asking twice pays once. */
  function book() {
    if (typeof ctx.meter?.adjust !== 'function') return;
    for (const line of record.owed()) {
      if (booking.has(line.id)) continue;
      booking.add(line.id);
      let booked;
      try { booked = Promise.resolve(ctx.meter.adjust(line.id, line.cents)); } catch { booking.delete(line.id); continue; }
      booked.then(() => { record.booked(line.id); }, () => {}).finally(() => booking.delete(line.id));
    }
  }
  /** The most a run of kind `id` pays now (cents): its share for the runs delivered today. */
  const bestNow = (id) => Math.round((PAY.most * repeatShare(record.doneToday(id, today()))) / 100) * 100;

  // ---------------------------------------------------------------- telling the game
  const note = (run, n) => {
    try { ctx.notes?.note?.({ kind: 'coldchain', label: 'Cold chain', tone: NOTE_TONE[run] ?? 'gold', glyph: RUNS[run]?.glyph ?? '\u00b0', key: 'coldchain', ...n }); }
    catch { /* the notes are optional */ }
  };
  function setWaypoint(p) {
    const set = pg()?.setWaypoint;
    if (!p || typeof set !== 'function') return false;
    try { return Boolean(set({ x: p.x, z: p.z })); } catch { return false; }
  }
  /** Is the waypoint the run's own (one with no id at the drop `p`: not a fare's, not one the player set elsewhere)? */
  function ourWaypoint(p) {
    let w = null;
    try { w = pg()?.waypoint?.() ?? null; } catch { w = null; }
    return Boolean(w && !w.id && Number.isFinite(w.x) && Number.isFinite(w.z) && Math.hypot(w.x - p.x, w.z - p.z) <= WAYPOINT_M);
  }
  /** Clear the waypoint if it is the run's own. */
  function clearOurWaypoint(p) {
    if (!ourWaypoint(p)) return false;
    try { pg()?.clearWaypoint?.(); return true; } catch { return false; }
  }

  // ---------------------------------------------------------------- where the cab is: the climate and the motion
  const here = { district: null, breezy: false, dx: NaN, dz: NaN, bx: NaN, bz: NaN };
  const cl = { air: 0, sun: 0, wind: 0, breeze: 0, district: null, belt: 'middle' };
  function climateHere(x, z, weather) {
    if (!(Math.abs(x - here.dx) < 15 && Math.abs(z - here.dz) < 15)) { here.district = districtAt(districts, x, z, here.district); here.dx = x; here.dz = z; }
    if (!(Math.abs(x - here.bx) < 4 && Math.abs(z - here.bz) < 4)) { here.breezy = breeze.at(x, z); here.bx = x; here.bz = z; }
    return climate(here.district, here.breezy, weather, cl);
  }
  // (accel: this frame's change of speed, m/s², for the knock: a hard stop's knock is the speed it takes off; smooth:
  // the same smoothed over 0.2 s, and peak: its largest, for info())
  const motion = { speed: NaN, accel: 0, smooth: 0, peak: 0, hardStops: 0, braking: false, hits: NaN, hitsNow: 0, air: false, airMax: 0, landing: 0, lastLanding: 0 };
  function readMotion(car, ticks) {
    motion.landing = 0; motion.hitsNow = 0; motion.accel = 0;
    if (!car || !(ticks > 0)) return;
    const dt = ticks / TICKS_PER_S, v = Math.abs(Number(car.speed) || 0);
    // (a jump of more than 12 m/s in a frame is a reset or a new car, not a stop)
    if (Number.isFinite(motion.speed) && Math.abs(v - motion.speed) < Math.max(12, 25 * dt)) {
      motion.accel = (v - motion.speed) / dt;
      motion.smooth += (Math.max(-60, Math.min(60, motion.accel)) - motion.smooth) * (1 - Math.exp(-dt / 0.2));
    } else motion.smooth = 0;
    motion.speed = v;
    if (Math.abs(motion.smooth) > motion.peak) motion.peak = Math.abs(motion.smooth);
    const hard = -motion.accel > CARGO.bricks.knock.brake;
    if (hard && !motion.braking) motion.hardStops++;
    motion.braking = hard;
    const h = Number(car.hits);
    if (Number.isFinite(motion.hits) && h > motion.hits && h - motion.hits <= 3) motion.hitsNow = h - motion.hits;
    motion.hits = Number.isFinite(h) ? h : NaN;
    if (car.grounded === false) { motion.air = true; motion.airMax = Math.max(motion.airMax, Number(car.airTicks) || 0); }
    else if (motion.air) {
      motion.air = false;
      // (a real jump, not a bump: the landing's impact counts)
      if (motion.airMax >= 8) { motion.landing = Math.max(0, Number(car.landingSpeed) || 0); motion.lastLanding = motion.landing; }
      motion.airMax = 0;
    }
  }

  // ---------------------------------------------------------------- the cab the cargo rides in
  let cab = null, cabAt = -Infinity;
  const spotsCache = new WeakMap();
  /** Where the cargo rides: the starter on the dash, the pallet (and the starter's barrel) on the rear deck. Read once from the car itself. */
  function cargoSpots(found) { const m = measureCar(found); return { dough: dashCorner(m), bricks: rearDeck(m) }; }
  function seatCargo(car, force = false) {
    if (!cargo || !run || !car) return;
    const fresh = !cab || !cab.chassis.parent;
    if (!force && !fresh && t - cabAt < CAB_S) return;
    cabAt = t;
    if (!fresh && !force && Math.hypot(cab.chassis.position.x - car.x, cab.chassis.position.z - car.z) < 10 && cargo.inside(cab.body)) return;
    const found = findCar(ctx.scene, car.x, car.z);
    if (!found) { if (fresh) { cab = null; cargo.drop(); } return; }
    cab = found;
    let spots = spotsCache.get(found.model);
    if (!spots) { try { spots = cargoSpots(found); } catch (error) { console.warn('[coldchain] cargo spots', error); spots = null; } if (spots) spotsCache.set(found.model, spots); }
    if (!spots) return;
    const kind = RUNS[run.id].cargo;
    cargo.ride(kind, found.body, spots[kind], kind === 'dough' ? JAR_SIZE : 1, spots.bricks);
  }

  // ---------------------------------------------------------------- the run
  // (led: the purple line leads to this run's drop, so the player who takes it away, or sets another goal, has let go of the run)
  let run = null, over = null, overLeft = 0, last = null, offer = null, t = 0, led = false;
  const order = { line: '', at: -Infinity };

  function begin(id) {
    const r = RUNS[id];
    const g = ctx.get?.() ?? {};
    const b = record.begin(id, today());
    if (!b) return null;
    record.flush();
    book();
    // (the card says it all, one short line at a time: first the run's rule, then an order for the next few seconds)
    run = startRun(id, { serial: b.serial, repeat: b.repeat, say: true });
    ctx.claim?.('street', 'coldchain'); // (no street event in the way of a cargo that wants a smooth drive and has a clock)
    order.line = ''; order.at = -Infinity;
    over = null; overLeft = 0;
    led = setWaypoint(r.drop) && ourWaypoint(r.drop);
    cab = null; cabAt = -Infinity;
    seatCargo(g.car ?? null, true);
    layer?.touch?.();
    return run;
  }

  function finish(delivered, why = null) {
    if (!run) return null;
    const r = RUNS[run.id];
    const result = endRun(run, { delivered, why });
    last = result;
    // (the card tells how a run went that was played out. One that the player let go, or left for another game, ends without a word)
    const told = delivered || result.why === 'ruined';
    over = told ? { result } : null;
    overLeft = told ? OVER_S * TICKS_PER_S : 0;
    if (record.judged(result, today())) {
      record.flush();
      book();
      try {
        ctx.emit?.('coldchain', { id: result.id, run: result.run, title: result.title, delivered: result.delivered, grade: result.grade, cents: result.cents, xp: result.xp,
          points: result.points, inBand: result.inBand, seconds: result.seconds, late: result.late, temp: result.temp, repeat: result.repeat, share: result.share,
          why: result.why, day: today(), ...(result.run === 'dough' ? { price: result.price } : { utilization: result.utilization }) });
      } catch (error) { console.warn('[coldchain] event', error); }
      // (the card says it for a few seconds; a note does only while the card is not on the screen)
      if (told && !ctx.hud?.shows?.(card.node, 'over')) {
        note(result.run, { title: delivered ? 'Delivered: ' + result.grade + ' \u00b7 +' + money(result.cents) : result.line, priority: 1, ms: 5000 });
      }
    }
    clearOurWaypoint(r.drop);
    cargo?.drop();
    cab = null;
    run = null;
    ctx.release?.('street', 'coldchain');
    layer?.touch?.();
    return result;
  }

  /** What the key (and the card's button) does now: start the run offered here. */
  function act() {
    const st = ctx.state?.() ?? {};
    if (st.hold || run || !offer) return false;
    return Boolean(begin(offer));
  }
  /** The player lets go of the run: the ×, the key X, the controller's X held down. */
  const leave = () => Boolean(run && finish(false, 'left'));
  /** Is the offer on the screen, and not behind another card? One press takes what the player sees. */
  const offered = () => Boolean(offer) && ctx.hud?.onScreen?.(card.node) !== false;
  function onKey(e) {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName ?? '') || e.target?.isContentEditable) return;
    const key = String(e.key).toLowerCase(), st = ctx.state?.() ?? {};
    // (X at the wheel; with a gun out it fires, on foot too)
    if (key === 'x') { if (run && st.driving && !st.hold && !bodyHas('gun-out')) { e.preventDefault(); leave(); } return; }
    if (key === 'y' ? offered() && act() : key === 'z' && act()) e.preventDefault();
  }
  globalThis.addEventListener?.('keydown', onKey);
  /** The controller (loops/index.js): X takes the offer, and held down it ends the run (loops/hold.mjs). (With a rider booked or on
   *  board X is theirs, as it always is.) */
  function padCard({ x = false } = {}) {
    const st = ctx.state?.() ?? {}, on = run;
    if (!x) return false;
    return (offered() && act()) || (Boolean(on && st.driving) && !st.hold && !st.fare && !st.shift && holdToStop(leave, () => run === on));
  }

  // ---------------------------------------------------------------- the views
  const card = createCard({ act, leave });
  ctx.hud?.slot?.('left', card.node, { order: 17 });
  const page = createPage({ runs: RUNS, ids: RUN_IDS, record, tone: (id) => TONE[id], tip: (id) => RUNS[id].tip, best: bestNow, go: (id) => setWaypoint(RUNS[id].pickup) });

  // the map: the marks, and in a run the tint: what each district does to the cargo at a steady speed
  const PICKUPS = PLACES.filter((p) => p.kind === 'pickup');
  let placesKey = '', placesNow = PICKUPS, tintCache = null;
  function places() {
    const key = run ? run.id : '-';
    if (key !== placesKey) { placesKey = key; placesNow = run ? [...PICKUPS.filter((p) => p.run !== run.id), placeById.get(run.id + '-drop')] : PICKUPS; }
    return placesNow;
  }
  function tint() {
    if (!run) return null;
    const weather = ctx.get?.()?.weather ?? DEFAULT_WEATHER;
    const key = run.id + '|' + weather;
    if (tintCache?.key === key) return tintCache;
    const colours = new Map(), lines = new Map(), out = {};
    for (const id of Object.keys(DISTRICT_AIR)) {
      const c = climate(id, false, weather, out);
      const kind = RUNS[run.id].cargo;
      const settle = settlesAt(kind, { air: c.air, sun: c.sun, wind: c.wind, speed: CRUISE[run.id], lift: weatherLift(kind, weather, c.belt) });
      colours.set(id, ZONE_COLOUR[zoneOf(kind, settle)] ?? TONES.gold);
      lines.set(id, '\u2192 ' + shownTemp(settle));
    }
    const legend = run.id === 'dough' ? [[ZONE_COLOUR.cold, 'cools it'], [ZONE_COLOUR.good, 'keeps it'], [ZONE_COLOUR.warm, 'warms it'], [ZONE_COLOUR.sour, 'sours it']]
      : [[ZONE_COLOUR.cool, 'cool'], [ZONE_COLOUR.warm, 'warm'], [ZONE_COLOUR.throttle, 'throttles']];
    tintCache = { key, colour: (id) => colours.get(id) ?? TONES.gold, line: (id) => lines.get(id) ?? null, legend };
    return tintCache;
  }
  function rows() {
    const car = ctx.get?.()?.car ?? null;
    const out = [];
    if (run) {
      const d = placeById.get(run.id + '-drop');
      out.push({ id: d.id, name: 'Now: ' + d.name, right: car ? distanceText(Math.hypot(d.x - car.x, d.z - car.z)) : '', tone: d.tone, place: d });
    }
    for (const p of PICKUPS) {
      if (run && p.run === run.id) continue;
      const s = record.run(p.run);
      out.push({ id: p.id, name: RUNS[p.run].title, right: s?.delivered ? 'best ' + s.bestGrade : 'new', tone: p.tone, place: p });
    }
    return out;
  }
  let layerVersion = 0;
  const layer = createLayer({ districts, breezeLines: () => breeze.lines(), places, tint, rows, touch });
  const baseVersion = layer.version;
  layer.version = () => baseVersion() + '|' + layerVersion;
  layer.touch = () => { layerVersion++; };
  let layerAdded = false, nextTry = 0;

  // ---------------------------------------------------------------- the frame
  let wrote = 0;
  const leaving = () => { if (record.dirty()) record.flush(); };
  globalThis.addEventListener?.('pagehide', leaving);
  globalThis.document?.addEventListener?.('visibilitychange', () => { if (globalThis.document.hidden) leaving(); });

  const groundAt = new Map();
  function groundOf(id, x, z) {
    let y = groundAt.get(id);
    if (y !== undefined) return y;
    y = Number(ctx.ground?.(x, z));
    if (!Number.isFinite(y)) y = 0;
    // (kept only once the whole city is in: on the staged start the ground outside the start area reads 0 until then)
    if (!ctx.world?.startArea) groundAt.set(id, y);
    return y;
  }
  const view = { state: 'offer', tone: '', zone: '', temp: '', arrow: '', line: '', flash: false, urgent: false, clock: '', late: false, meta: '', button: '', label: '', scale: null, needle: 0, grade: '' };
  const env = { air: 0, sun: 0, wind: 0, speed: 0, lift: 0, accel: 0, landing: 0, hits: 0 };

  function stepTheRun(f, g, st, car, photo) {
    if (st.racing || st.run || st.mission) { finish(false, st.racing ? 'race' : st.run ? 'run' : 'mission'); return; }
    // (the map, a menu, the start screen and photo mode stop the cargo and the clock)
    if (st.map || st.menu || st.intro || photo || !(f.ticks > 0)) return;
    const inCab = Boolean(st.driving && car);
    // (the player took the purple line away, or set another goal. Not a rider's: their way hides it, and at the drop it goes by itself)
    if (led && inCab && !st.fare && !st.shift && !ourWaypoint(RUNS[run.id].drop) && Math.hypot(car.x - RUNS[run.id].drop.x, car.z - RUNS[run.id].drop.z) > WAYPOINT_M) { leave(); return; }
    if (inCab) run.out = 0;
    else { run.out += f.ticks; if (run.out > LEAVE_S * TICKS_PER_S) { finish(false, 'left'); return; } }
    const weather = g.weather ?? DEFAULT_WEATHER, kind = RUNS[run.id].cargo;
    env.air = cl.air; env.sun = cl.sun; env.wind = cl.wind; env.lift = weatherLift(kind, weather, cl.belt);
    env.speed = inCab ? Number(car.speed) || 0 : 0;
    env.accel = inCab ? motion.accel : 0; env.landing = inCab ? motion.landing : 0; env.hits = inCab ? motion.hitsNow : 0;
    const said = stepRun(run, env, f.ticks);
    if (said?.ruined) { finish(false, 'ruined'); return; }
    // delivered: stopped in the cab at the drop for DROP_HOLD_S
    const d = RUNS[run.id].drop;
    if (inCab && Math.abs(car.x - d.x) <= REACH_M && Math.abs(car.z - d.z) <= REACH_M && Math.hypot(car.x - d.x, car.z - d.z) <= REACH_M && Math.abs(Number(car.speed) || 0) < STOP_SPEED) {
      run.hold += f.ticks;
      if (run.hold >= DROP_HOLD_S * TICKS_PER_S) finish(true);
    } else run.hold = 0;
  }

  function frame(f) {
    t = f.t;
    if (!layerAdded && f.t >= nextTry) {
      nextTry = f.t + 2;
      try { const add = pg()?.addMapLayer; if (typeof add === 'function') { add(layer); layerAdded = true; } } catch (error) { console.warn('[coldchain] map layer', error); layerAdded = true; }
    }
    const g = f.g ?? {}, st = f.state ?? {};
    const car = g.car && Number.isFinite(g.car.x) && Number.isFinite(g.car.z) ? g.car : null;
    const photo = bodyHas('album-photo');
    const pos = car ?? (g.walking && Number.isFinite(g.walking.x) ? g.walking : null);
    if (pos) climateHere(pos.x, pos.z, g.weather ?? DEFAULT_WEATHER);
    readMotion(st.driving ? car : null, f.ticks);
    if (run) {
      stepTheRun(f, g, st, car, photo);
      if (run && st.driving) seatCargo(car);
    }
    // the offer: stopped in the cab at a pickup, with the car free to throw around
    offer = null;
    // (and no offer on a fare's calm screen, where its card would not show: loops/quiet.mjs)
    const free = st.roam && !st.hold && !st.calm && !photo && !bodyHas('sticky-shift-card');
    if (over && overLeft > 0 && !st.hold) overLeft -= Math.max(0, f.ticks || 0);
    if (!run && free && car) {
      for (const id of RUN_IDS) {
        const p = RUNS[id].pickup, dx = car.x - p.x, dz = car.z - p.z;
        if (Math.abs(dx) > NEAR_M || Math.abs(dz) > NEAR_M) continue;
        const d = Math.hypot(dx, dz);
        if (d <= NEAR_M && !st.rest && !record.nearShown(id)) {
          record.showNear(id);
          note(id, { key: 'coldchain-near', title: 'Delivery: stop at the light', priority: 1, ms: 5000 });
        }
        if (d <= REACH_M && Math.abs(Number(car.speed) || 0) < STOP_SPEED) { offer = id; break; }
      }
    }
    if (offer && over) overLeft = 0;
    if (offer) ctx.notes?.drop?.('coldchain-near'); // (the car stands at the light: the card has the button, and that note stood before it)
    // the signs and the light: the pickups out of a run, the run's drop in it, near the camera
    if (signs) {
      const c = ctx.camera?.position;
      // (the waypoint has a column of its own at the drop: one is enough)
      const marked = run ? ourWaypoint(RUNS[run.id].drop) : false, hide = Boolean(st.racing || st.run || st.calm && !run || photo);
      for (const p of PLACES) {
        const wanted = !hide && (run ? p.id === run.id + '-drop' : p.kind === 'pickup');
        const far = c ? Math.hypot(p.x - c.x, p.z - c.z) : Infinity;
        if (wanted && far < SIGN_M) signs.show(p.id, groundOf(p.id + ':mark', p.mark.x, p.mark.z), groundOf(p.id + ':stop', p.stop.x, p.stop.z), marked ? Infinity : far);
        else signs.hide(p.id);
      }
    }
    // the veil around the car while something happens to the cargo
    if (run?.push && st.driving && car && !photo) veil?.show(car.x, Number(car.y) || 0, car.z, 1 - run.push.left / (JOLT_S * TICKS_PER_S), run.push.rate < 0);
    else veil?.hide();
    // the card
    if (run) {
      const d = RUNS[run.id].drop, temp = run.cargo.t, zone = run.zone;
      const left = timeLeft(run), dist = car ? Math.hypot(car.x - d.x, car.z - d.z) : NaN, sc = SCALES[run.id];
      view.state = 'run'; view.tone = TONE[run.id]; view.zone = ZONE_COLOUR[zone] ?? TONE[run.id];
      view.temp = shownTemp(temp); view.arrow = trendArrow(run.cargo.rate);
      // (one line: out of the car, how long is left; else what just happened; else what to do now)
      const say = flashLine(run);
      const now = orderLine(run.id, temp, run.cargo.rate, st.driving && car ? Math.abs(Number(car.speed) || 0) : 0, order.line);
      if (now !== order.line && (f.t - order.at >= ORDER_S || !order.line)) { order.line = now; order.at = f.t; }
      view.flash = run.out > 0 || Boolean(say);
      // (something the player has to act on: on a phone a note waits for it, loops/front.mjs)
      view.urgent = view.flash || !isGood(RUNS[run.id].cargo, temp);
      view.line = run.out > 0 ? 'To the car: ' + Math.max(0, Math.ceil(LEAVE_S - run.out / TICKS_PER_S)) + ' s' : say ?? order.line;
      view.clock = left >= 0 ? clockText(left) : left > -600 ? '+' + clockText(-left) : 'Late'; view.late = left < 0;
      // (how far: the game's purple line says it, by road; the card only while that line is away: a fare's, or cleared)
      const onTheWay = !(g.fare?.phase === 'pickup' || g.fare?.phase === 'drop') && ourWaypoint(d);
      view.meta = Number.isFinite(dist) && !onTheWay ? distanceText(dist) : '';
      // (the pallet on the rear deck glows as it nears the throttle; the starter rises in its jar as the needle does)
      cargo?.heat?.(run.id === 'bricks' ? (temp - CARGO.bricks.warm) / (CARGO.bricks.ruin - CARGO.bricks.warm) : (temp - sc.lo) / (sc.hi - sc.lo));
      view.scale = sc; view.needle = (temp - sc.lo) / (sc.hi - sc.lo);
      card.frame(view);
    } else if (over && overLeft > 0 && !st.hold && !offer) {
      const res = over.result;
      view.state = 'over'; view.tone = TONE[res.run]; view.zone = res.delivered ? ZONE_COLOUR.good : ZONE_COLOUR.ruined;
      view.grade = res.delivered ? res.grade : '\u2013'; view.temp = view.grade;
      view.line = res.line; view.flash = false;
      view.clock = res.delivered ? '+' + money(res.cents) : 'No pay'; view.meta = '';
      card.frame(view);
    } else if (offer) {
      const r = RUNS[offer];
      view.state = 'offer'; view.tone = TONE[offer]; view.zone = TONE[offer];
      view.line = r.card; view.meta = 'up to ' + money(bestNow(offer));
      view.button = withName(r.button, 'Y', 'X');
      view.label = r.button + ', start the ' + r.title;
      card.frame(view);
    } else card.frame(null);
    if (record.hasOwed()) book();
    if (f.t - wrote >= WRITE_S && record.dirty()) { wrote = f.t; record.flush(); }
  }

  function runInfo() {
    if (!run) return null;
    const r = RUNS[run.id];
    return {
      run: run.id, serial: run.serial, repeat: run.repeat, seconds: round1(run.ticks / TICKS_PER_S), left: round1(timeLeft(run)), temp: round1(run.cargo.t),
      shown: shownTemp(run.cargo.t), rate: round1(run.cargo.rate), zone: run.zone, inBand: run.ticks ? Math.round((100 * run.good) / run.ticks) / 100 : 1,
      knocks: round1(run.cargo.knocks), throttled: run.throttled, out: round1(run.out / TICKS_PER_S), hold: round1(run.hold / TICKS_PER_S), flash: flashLine(run),
      drop: { x: r.drop.x, z: r.drop.z, name: r.drop.name },
    };
  }
  /** The climate at (x, z) now, and where each cargo settles there at its steady speed (CRUISE) and standing still. */
  function climateAt(x, z) {
    const weather = ctx.get?.()?.weather ?? DEFAULT_WEATHER;
    const district = districtAt(districts, x, z), breezy = breeze.at(x, z);
    const c = climate(district, breezy, weather, {});
    const lift = { dough: weatherLift('dough', weather, c.belt), bricks: weatherLift('bricks', weather, c.belt) };
    const at = (kind, speed) => round1(settlesAt(kind, { air: c.air, sun: c.sun, wind: c.wind, speed, lift: lift[kind] }));
    return {
      x, z, weather, district, belt: c.belt, breezy, air: round1(c.air), airF: Math.round(toF(c.air)), sun: c.sun, wind: c.wind, lift,
      settles: { dough: { cruise: at('dough', CRUISE.dough), still: at('dough', 0) }, bricks: { cruise: at('bricks', CRUISE.bricks), still: at('bricks', 0) } },
    };
  }

  return {
    frame,
    /** For tests and pictures: the offer, the run, the last result, the climate here, the record, the views. */
    info: () => ({
      runs: RUN_IDS.length, offer, run: runInfo(), led, last, over: over && overLeft > 0 ? over.result.id : null,
      climate: { district: cl.district, belt: cl.belt, air: round1(cl.air), sun: cl.sun, wind: cl.wind, breeze: cl.breeze },
      motion: { accel: round1(motion.smooth), peak: round1(motion.peak), hardStops: motion.hardStops, landing: round1(motion.lastLanding), hits: motion.hits },
      totals: record.totals(), owed: record.owed(), card: card.info(), model: cargo?.info() ?? null, cab: cab ? { spots: spotsCache.get(cab.model) ?? null } : null,
      signs: signs?.info() ?? [], veil: veil?.info() ?? false, layer: { added: layerAdded, ...layer.info() }, breezeSegments: breeze.segments, districts: districts.length, ticksPerSecond: TICKS_PER_S,
    }),
    /** Start run `id` ('dough' or 'bricks') now, wherever the cab is (tests and pictures): the run's info, or null (in a run, not in a cab). */
    start(id) {
      if (!RUNS[id] || run) return null;
      const st = ctx.state?.() ?? {};
      if (!st.driving || st.hold) return null;
      return begin(id) ? runInfo() : null;
    },
    /** End the run now (tests and pictures): delivered (as if stopped at the drop) or not. The result, or null. */
    end(delivered = false) { return run ? finish(Boolean(delivered), delivered ? null : 'left') : null; },
    padCard,
    /** The climate at (x, z): the district, the air (°C and °F), the sun, the breeze, and where each cargo settles. */
    climate: climateAt,
    /** Set the waypoint to a run's pickup (the map and the page). */
    waypoint: (id) => (RUNS[id] ? setWaypoint(RUNS[id].pickup) : false),
    sections: [{ id: 'coldchain', title: 'Cold chain', order: 45, badge: page.badge, render: page.render }],
    summary() {
      const s = record.totals();
      // ('best: AI chips A' or 'best: Starter B · AI chips A')
      const best = RUN_IDS.map((id) => { const r = record.run(id); return r.delivered ? RUNS[id].short + ' ' + r.bestGrade : null; }).filter(Boolean).join(' \u00b7 ');
      return [
        { id: 'coldchain-runs', label: 'Cold chain deliveries', value: String(s.delivered), ...(best ? { detail: 'best: ' + best } : {}) },
        { id: 'coldchain-kinds', label: 'Cold chain runs', value: String(s.kinds), of: RUN_IDS.length, ...(s.cents ? { detail: money(s.cents) + ' paid' } : {}) },
      ];
    },
  };
}
