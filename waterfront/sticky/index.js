// The sticky loop (sticky plan S0, S1, S6): the opening race, the fare run and the casual start.
// main.js makes one call, attachSticky(ctx), at the end of its start-up. This module runs its own
// frame callback (after main.js's frame, which it reads), keeps its own HUD and stores its record
// locally. It drives the game only through what ctx hands it:
//   ctx = { $, race, meter, roads, params, touch, touchScreen, storage,
//           get(): { mode, car, fare, target, receipt, rider, walking, road, vehicles, hail, menuOpen },
//           act: { chooseMode(mode), closeMenu(), requestRider(), place(pose) } }
// S0: the game starts on the grid on The Embarcadero by the Ferry Building (opening-course.mjs); one button, Race; the
//     sights are named as they pass; at the finish the place, the board and three choices.
// S1: the fare run (fare-run.mjs, combo.mjs): a shift of 5 fares or 5 minutes, the fare clock and an
//     arrow to the drop-off, tips for speed and style, the combo, the moods, "Shift total $412".
// S6: ride along (the game's own tour) with one tap to take the wheel, one marker on the map at all
//     times, and one-thumb steering help on a phone (thumb-help.mjs).
import { buildCourse } from '../race/courses.mjs';
import { openingSlot } from '../race/field.mjs';
import { toLocal } from '../../src/geo/project.ts';
import { GOAL_ARROW_SVG, goalDirection, turnArrow } from '../goal-arrow.mjs';
import { CASH_CSS } from '../cash-counter.mjs';
import { OPENING_COURSE, OPENING_SIGHTS, SIGHT_SHOW, sightAt, openingWanted, needsGridPlace } from './opening-course.mjs';
import { FERRY_START, OPENING_STARTS } from './opening-starts.mjs';
import { openingDef } from '../race/opening-race.mjs';
import { createStyle, stepStyle, multiplier, LABELS } from './combo.mjs';
import { SHIFT, MOODS, startShift, createShift, payFor, tickShift, bookedFare, unbookFare, boarded, styleEvents, settleFare, dropFare, shiftDollars, clockText, mayAskRider, shiftCardFits, shiftCardLeaves } from './fare-run.mjs';
import { createStore } from './store.mjs';
import { autoName, pickBoard, cleanName, createLocalBoard, courseRecord, OPENING_RECORD } from './board.mjs';
import { rowPay } from '../short-rides.mjs';
import { countUp, createRideBox, RIDE_BOX_CSS } from './ride-box.mjs';
import { priceFare } from '../taximeter.mjs';
import { cardMission, takeMission, missionLive, nextChapter, secondWanted } from './mission-offer.mjs';
import { createCoach, stepCoach, readSeen, writeSeen } from './coach.mjs';
import { hintDevice } from '../race/nos-hint-view.js';
import { loopHud, driveHud, LOOP_HUD_CSS } from './loop-hud.mjs';
import { SECOND, bestKey, playSecond, secondDone, wentOn } from './second-game.mjs';
import { endOffer } from '../race-end/offer.mjs';
import { AGAIN_S, AGAIN_NOTE_S, againText, RUN, createRun, startRun, raceDone, runOff, fareDone, readRecord, saveRun, clock as runClock, resultRows } from './presidio-run.mjs';
import { nameKeeper } from '../menu-clean/name.mjs';
import { bindRaceStart } from '../touch-driving.mjs';
import { withThumbHelp } from './thumb-help.mjs';
import { createStall, stepStall } from './ride-stall.mjs';
import { fareTip, riderNear, tipHidden } from './next-tip.mjs';
import { afterOpening, pickupCard } from './pickup-card.mjs';
import { distanceText } from '../units.mjs';
import { buttonCap } from '../control-hints/button-cap.js';
const BARE_KEY = /^(?:[A-Z0-9]|LB|RB|LT|RT|View|Start|Space|Esc|D-pad [↑↓←→])$/;
import { holding } from '../key-names.mjs';
import { SHOW_S } from '../finish/look.mjs';
import { whenThrough } from '../menu-starts/asked.mjs';

/** Sights named on a ride along (S6) when the taxi passes within `near` m: the opening's and the north shore's. */
const RIDE_SIGHTS = Object.freeze([
  ...OPENING_SIGHTS,
  { id: 'aquatic-park', name: 'Aquatic Park', line: 'The bathhouse and the cove', lat: 37.8066, lon: -122.4237 },
  { id: 'marina-green', name: 'Marina Green', line: 'Kites, and the Golden Gate', lat: 37.8063, lon: -122.4408 },
  { id: 'palace', name: 'Palace of Fine Arts', line: 'The rotunda by the lagoon', lat: 37.8029, lon: -122.4484 },
  { id: 'oracle-park', name: 'Oracle Park', line: 'The ballpark', lat: 37.7786, lon: -122.3893 },
].map((s) => ({ ...s, ...toLocal(s.lat, s.lon) })));

/** The finish notice stays this long (ms), then goes by itself. */
export const FINISH_NOTE_MS = 7000;
/** After the opening race the lit row (the getaway) starts by itself after so long (s), time enough to read the list: race-end/. */
const AFTER_OPENING_S = 10;
const REST_MS = 20_000; // a shift ends this long after a paid fare when the player asks for no other rider
const CSS = `
#sticky-finish-note{position:absolute;left:50%;top:94px;transform:translateX(-50%);text-align:center;width:max-content;max-width:calc(100% - 64px);background:rgba(15,26,29,.88);padding:10px 24px 12px;border-radius:14px;border-bottom:3px solid #f7c774;box-shadow:0 8px 30px rgba(0,0,0,.4);pointer-events:none;animation:sticky-note-in .3s ease-out}
#sticky-finish-note small{display:block;color:#f7c774;font-size:11px;text-transform:uppercase;letter-spacing:.14em}#sticky-finish-note b{display:block;font:800 30px/1.15 system-ui}#sticky-finish-note span{display:block;color:#e9dcc0}#sticky-finish-note i{display:block;margin-top:4px;font-size:12px;color:#a9b6b3;font-style:normal}
#sticky-pickup{position:absolute;left:50%;top:184px;transform:translateX(-50%);text-align:center;width:max-content;max-width:calc(100% - 64px);background:rgba(15,26,29,.9);padding:8px 22px 10px;border-radius:14px;border-bottom:3px solid #3ddc84;box-shadow:0 8px 30px rgba(0,0,0,.4);pointer-events:none;animation:sticky-note-in .3s ease-out}
#sticky-pickup small{display:block;color:#3ddc84;font-size:11px;text-transform:uppercase;letter-spacing:.14em}#sticky-pickup b{display:block;font:800 24px/1.15 system-ui}#sticky-pickup span{display:block;color:#e9dcc0}#sticky-pickup i{display:block;margin-top:5px;font:700 14px/1.3 system-ui;font-style:normal;color:#fbf2d9}
@media(max-height:550px),(max-width:600px){#sticky-pickup{top:132px;padding:5px 12px 7px}#sticky-pickup small{display:none}#sticky-pickup b{font-size:17px}#sticky-pickup i{font-size:13px}}
body:has(#sticky-pickup:not([hidden])) #sticky-coach{visibility:hidden}
body.loop-hud.calm-ride #sticky-arrow:not([hidden]){display:block !important}body.calm-pickup #trip-meter{display:none !important}body.calm-ride #sticky-arrow span{display:none}body.calm-ride #gun-hint,body.calm-ride .cb-chip[data-id="boost"],body.calm-ride .cb-chip[data-id="drift"]{display:none !important}
@keyframes sticky-note-in{from{opacity:0;transform:translate(-50%,-8px)}to{opacity:1;transform:translateX(-50%)}}
#sticky-layer{position:fixed;inset:0;pointer-events:none;z-index:30;font:500 14px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f8f1df}
#sticky-layer button{pointer-events:auto;font:inherit;cursor:pointer;border-radius:999px;border:1px solid #f7c774;background:rgba(15,26,29,.9);color:#f8f1df;padding:10px 18px}
#sticky-layer button.go{background:#f7c774;color:#16272b;font-weight:700}
#sticky-toast{position:absolute;left:50%;top:200px;transform:translateX(-50%);text-align:center;background:rgba(15,26,29,.82);padding:10px 22px;border-radius:14px;border-left:4px solid #f7c774;transition:opacity .35s;opacity:0}
#sticky-toast b{display:block;font-size:24px;letter-spacing:.02em}#sticky-toast small{color:#f7c774;font-size:13px;text-transform:uppercase;letter-spacing:.12em}
#sticky-fare{position:absolute;right:16px;top:132px;width:min(300px,calc(100vw - 32px));background:rgba(15,26,29,.88);border-radius:14px;padding:12px 14px;box-shadow:0 6px 24px rgba(0,0,0,.35)}
/* (no rider aboard: only the combo to keep, as small as it is) */
#sticky-fare:not(:has(.ride)){width:auto}
#sticky-fare .row{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
#sticky-fare .clock{font:700 34px/1 ui-monospace,Menlo,monospace}
#sticky-fare .combo{font:800 26px/1 system-ui;color:#f7c774}#sticky-fare .combo.x1{color:#8b9a9a}
#sticky-fare .mood{margin-top:6px;font-style:italic;color:#e9dcc0;font-size:13px}#sticky-fare small{color:#a9b6b3;text-transform:uppercase;letter-spacing:.1em;font-size:11px}
#sticky-fare .moves{margin-top:4px;color:#96f3d1;font-size:13px}#sticky-fare .moves:empty{display:none}
#sticky-arrow{position:absolute;left:50%;top:64px;width:84px;height:84px;margin-left:-42px;filter:drop-shadow(0 5px 0 #7a4300) drop-shadow(0 6px 8px rgba(0,0,0,.45))}
#sticky-arrow svg{width:100%;height:100%;fill:#ffb21f;stroke:#fff6da}
#sticky-arrow span{position:absolute;top:80px;left:50%;transform:translateX(-50%);white-space:nowrap;background:rgba(15,26,29,.8);padding:2px 10px;border-radius:999px;font-size:13px}
@media(max-height:550px),(max-width:600px){#sticky-finish-note{top:68px;padding:6px 10px}#sticky-finish-note small,#sticky-finish-note span{display:none}#sticky-finish-note b{font-size:19px}#sticky-arrow{top:58px;width:58px;height:58px;margin-left:-29px}#sticky-arrow span{top:56px}}
#sticky-pay{position:absolute;left:50%;top:30%;transform:translateX(-50%);text-align:center;font:800 30px/1.1 system-ui;text-shadow:0 3px 10px rgba(0,0,0,.6);transition:opacity .15s;opacity:0}#sticky-pay b{display:block;font:800 54px/1.05 system-ui;letter-spacing:-.02em;font-variant-numeric:tabular-nums;color:#ffd35c;text-shadow:0 0 26px #ffb52e99,0 3px 10px #000a;animation:ride-up .5s ease-out .85s}
#sticky-pay small{display:block;font:500 15px/1.4 system-ui;color:#f7c774}#sticky-pay i{display:block;font:italic 500 15px/1.4 system-ui;color:#e9dcc0}
.sticky-card{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(440px,calc(100vw - 32px));background:rgba(15,26,29,.95);border-radius:18px;padding:22px 22px 18px;text-align:center;box-shadow:0 14px 50px rgba(0,0,0,.55);pointer-events:auto}
.sticky-card small{color:#f7c774;text-transform:uppercase;letter-spacing:.14em;font-size:12px}
.sticky-card h2{margin:6px 0 2px;font:800 34px/1.1 system-ui}.sticky-card .sub{color:#c9d2cf;margin-bottom:12px}
.sticky-card .best{display:inline-block;margin-left:10px;font:600 16px system-ui;color:#96f3d1;vertical-align:middle}
.sticky-card ol{list-style:none;margin:10px 0 14px;padding:0;text-align:left}.sticky-card li{display:flex;justify-content:space-between;padding:4px 8px;border-radius:8px}
.sticky-card li.you{background:rgba(247,199,116,.16);color:#f7c774}
.sticky-card .choices{display:flex;gap:8px;justify-content:center;flex-wrap:wrap}.sticky-card .choices button{flex:1 1 110px}
.sticky-card .choices button.mission{flex-basis:100%}
.sticky-card .fares{font-size:13px;color:#c9d2cf;margin:8px 0 14px}
.sticky-card .stars{font-size:30px;letter-spacing:.12em;color:#f7c774;margin:4px 0 2px}.sticky-card .stars .off{color:#46575a}.sticky-card .next-star{margin:0 0 4px;font-size:13px;color:#cdbf9f}
#sticky-coach{position:fixed;left:50%;top:92px;transform:translateX(-50%);z-index:25;width:max-content;max-width:min(460px,calc(100vw - 28px));padding:9px 14px;border-radius:12px;background:rgba(15,26,29,.9);border:1px solid #f7c77466;color:#fbf2d9;font:600 15px/1.35 system-ui,sans-serif;text-align:center;pointer-events:none;box-shadow:0 6px 18px #0007}
/* (not on the first page, .choosing: its menu stands there before the game does, and nothing in it may move under the finger) */
@media (pointer:coarse){#intro.grid-start:not(.grid-options,.choosing) .itinerary{display:none}#intro.grid-start #start-options{min-height:44px;min-width:44px}}
@media (pointer:coarse),(max-height:500px){#sticky-coach{top:calc(env(safe-area-inset-top,0px) + 10px);font-size:14px;padding:7px 12px}}
/* (held upright: between the edges of the Menu button, not on it) */
@media (pointer:coarse) and (orientation:portrait){#sticky-coach{max-width:calc(100vw - 2*(var(--pad-right) + 68px))}}
.sticky-card[data-kind=sticky-run-card]{max-height:calc(100vh - 20px);max-height:calc(100dvh - 20px);overflow:auto}
body.sticky-run-card #pg-layer{visibility:hidden}
/* (a small phone: the total and its three buttons, clear of the buttons of the drive) */
@media (max-height:600px){.sticky-card[data-kind=sticky-shift-card]{top:45%;max-width:400px;padding:10px 12px 12px}.sticky-card[data-kind=sticky-shift-card] h2{font-size:24px;margin-bottom:10px}.sticky-card[data-kind=sticky-shift-card] .fares{display:none}.sticky-card[data-kind=sticky-shift-card] .choices button{flex:1 1 80px;padding-left:6px;padding-right:6px}}
@media (max-height:420px){.sticky-card[data-kind=sticky-run-card]{padding:12px 16px 10px}.sticky-card[data-kind=sticky-run-card] h2{font-size:26px}.sticky-card[data-kind=sticky-run-card] .stars{font-size:22px;margin:0}.sticky-card[data-kind=sticky-run-card] ol{margin:6px 0 8px}.sticky-card[data-kind=sticky-run-card] li{padding:2px 8px}}
#sticky-layer .sticky-card button.plain{border-color:transparent;background:none;flex:0 1 auto;color:#c9d2cf}
#sticky-layer #sticky-next{position:absolute;left:24px;bottom:calc(214px + env(safe-area-inset-bottom));background:rgba(15,26,29,.82);padding:6px 12px;border:0;border-radius:999px;font-size:13px}
#sticky-next b{color:var(--next,#f7c774)}
@media (pointer:fine){body:has(#hail:not([hidden])) #sticky-layer #sticky-next{bottom:calc(242px + env(safe-area-inset-bottom))}}
body.sticky-shift #trip-meter{display:none!important}
body.sticky-finish #race-card,body.sticky-finish #race-count{display:none!important}
#intro button#sticky-intro-race{background:#f7c774;color:#16272b;font-weight:700}
@media (max-width:640px){#sticky-fare{top:auto;bottom:150px;right:8px}}
/* A phone or a tablet: the shift's box is small and has the trip meter's place, under Menu and beside the map. Lower down it lay on
   "Take the wheel", Drift, Boost and Get out. The rider's line stands above the sticks already (#lively-caption). */
@media (pointer:coarse){#sticky-fare{top:calc(var(--pad-top) + 53px);bottom:auto;right:var(--pad-right);width:auto;max-width:min(230px,calc(100vw - var(--pad-left) - var(--pad-right) - var(--map-width) - 10px));padding:5px 10px;border-radius:10px}
#sticky-fare small{font:500 11px/1.3 system-ui,-apple-system,sans-serif;letter-spacing:0;text-transform:none}#sticky-fare .clock{font-size:22px}#sticky-fare .combo{font-size:18px}
#sticky-fare .mood{display:none}#sticky-fare .moves{margin-top:2px;font-size:12px;line-height:1.15}
#sticky-fare small+small{flex:none}#sticky-fare small:first-child,#sticky-fare .moves{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}}
/* (the messages start below it) */
@media (pointer:coarse) and (min-height:481px),(pointer:coarse) and (max-width:509px){body:has(#sticky-fare:not([hidden])) #hud{--fare-message-offset:124px}}
@media (pointer:coarse) and (max-height:480px) and (min-width:510px){#sticky-fare{max-width:clamp(144px,28vw,212px)}}
@media (pointer:coarse){body:has(#race-status:not([hidden])) #sticky-next{display:none}}
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape){body:has(#race-caption:not([hidden])) #sticky-next,body:has(#act-hint:not(.gone)) #sticky-next{display:none}}
`;
export { CSS as STICKY_CSS }; // (for the tests of the screen)

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

/** The player's place on the grid of the opening race at `start` (opening-starts.mjs): { x, z, heading, route (the race's way) }, or null without the course. */
export function openingGrid(roads, start = FERRY_START) {
  try {
    if (!roads) return null;
    const course = buildCourse(roads, openingDef(start));
    return { ...openingSlot(course), route: course.route };
  } catch { return null; }
}

// A completed fare stays on the meter. Keep the cab reserved only until the
// passenger clears the door and starts walking away.
const riderUsingCab = new Set(['approaching', 'boarding', 'boarded', 'exiting', 'alighting']);

export function attachSticky(ctx) {
  const { $, race, meter, roads, params = new URLSearchParams(location.search), touch = null, get, act } = ctx;
  let storage = ctx.storage;
  if (storage === undefined) { try { storage = globalThis.localStorage; } catch { storage = null; } }
  const store = createStore(storage);
  // (this page's opening race: its course, its words, its record)
  const start = ctx.openingAt ?? FERRY_START, openingRace = openingDef(start), words = OPENING_STARTS[start], record = courseRecord(openingRace.id);
  const ferry = start === FERRY_START;
  const board = OPENING_RECORD.shared ? pickBoard(storage) : createLocalBoard(storage);
  // (the player's name: the profile client's when it is there, else the stored one, else a new invented one)
  let name = nameKeeper().get() ?? store.read().name;
  if (!cleanName(name)) { name = autoName((Date.now() ^ Math.floor(Math.random() * 2 ** 31)) >>> 0); store.setName(name); }
  nameKeeper().on((n) => { name = n; store.setName(n); }); // (menu-clean: the name the player typed or kept)

  // ------------------------------------------------------------ the layer
  document.head.append(el('style', { id: 'sticky-css', textContent: CSS + '\n' + CASH_CSS + '\n' + RIDE_BOX_CSS + '\n' + LOOP_HUD_CSS }));
  const layer = el('div', { id: 'sticky-layer' });
  document.body.append(layer);
  // Free drive has no race overlay. Keep the no-stake start next to the wager
  // in Menu, even after the player leaves the Ferry Building.
  const raceBtn = el('button', { id: 'sticky-race', hidden: true, textContent: 'Free race · ' + words.place });
  $('race-dax')?.before(raceBtn);
  const toast = el('div', { id: 'sticky-toast', role: 'status' });
  const farePanel = el('div', { id: 'sticky-fare', hidden: true });
  const rideBox = createRideBox();
  const arrow = el('div', { id: 'sticky-arrow', hidden: true });
  arrow.innerHTML = GOAL_ARROW_SVG + '<span></span>';
  const arrowSvg = arrow.firstElementChild, arrowWords = arrow.lastElementChild;
  const payBox = el('div', { id: 'sticky-pay', role: 'status' });
  const next = el('button', { id: 'sticky-next', type: 'button', hidden: true, onclick: () => globalThis.__fogMissions?.playChapter?.() });
  const takeBtn = $('sticky-take');
  let card = null;
  layer.append(toast, farePanel, payBox, next);
  // Keep the reward and the pickup arrow in the same safe area as live driving instructions.
  const messages = $('hud-messages') ?? layer;
  messages.prepend(arrow);

  // ------------------------------------------------------------ S0 the opening race
  const opening = { wanted: openingWanted(params), course: null, grid: null, raced: false, finishShown: -1, explore: false, result: null };
  try {
    if (roads) {
      opening.course = buildCourse(roads, openingRace);
      opening.grid = openingSlot(opening.course);
    }
  } catch (error) { console.warn('Opening course unavailable', error); opening.wanted = false; }
  // The Presidio run (presidio-run.mjs): the opening race, the Fort Point fare, one results card.
  // (runClock: seconds of play, not of the page: a menu or a hidden tab adds nothing to the loop time)
  let run = createRun(), runFare = null, runToken = null, runT = 0;
  // (the short tutorial, coach.mjs: on a player's first loop only; ?coach=0 turns it off, ?coach=1 shows it again)
  // (which of the opening races this page has: each keeps its own best)
  const startId = () => opening.at?.id ?? opening.at ?? 'ferry';
  const loopFare = params.get('loopFare') === '1'; // (the loop's old second half, a fare to Fort Point)
  const coachParam = params.get('coach');
  let coach = createCoach({ on: coachParam === '1' || (coachParam !== '0' && readRecord(storage).runs === 0 && readRecord(storage, bestKey(startId())).runs === 0), seen: coachParam === '1' ? [] : readSeen(storage) });
  let coachLine = null, coachDevice = 'keys', coachDeviceAt = 0, raceGreenAt = null;
  const coachBox = el('div', { id: 'sticky-coach', role: 'status', hidden: true });
  const runBoard = ctx.board ?? null; // (the profile client, waterfront/profile: null when the page has no board)
  // If the road graph lacks this course, keep the regular drive menu accessible.
  if (!opening.grid || !opening.wanted) $('intro')?.classList.remove('grid-start');
  // (the intro's own Race button, first in the row: the start a new player sees)
  function startGrid() {
    if (!introRace || get().mode !== 'intro') return false;
    act.chooseMode('driver', true);
    return startOpening(true);
  }
  let introRace = null;
  if (opening.wanted && opening.grid) {
    const drive = $('drive');
    introRace = el('button', { id: 'sticky-intro-race', disabled: true, textContent: 'Start race' });
    introRace.title = openingRace.name;
    introRace.setAttribute('aria-keyshortcuts', 'Enter Space W ArrowUp');
    drive?.parentElement?.insertBefore(introRace, drive);
    drive?.classList.add('quiet'); // (Race is the one first choice)
    // The grid is already on screen. Use the same input for audio and the first countdown tone.
    bindRaceStart(introRace, () => startGrid(), act.launchByTouch, ctx.touchScreen);
    const guide = document.querySelector('#intro .touch-guide');
    if (guide) guide.textContent = 'Gas is automatic. Steer with the left stick.';
    race.previewOpening();
    // the game opens on the grid: the car stands on the opening race's street
    // (main.js starts the game there already; this is for a page that started somewhere else. The grid's street
    // has no kerb-parked cars from now: the menu's picture is the clear road the race runs on.)
    // (opening-course.mjs needsGridPlace: a taxi waiting 8 m behind a ?cab= sports car stays there)
    if (needsGridPlace(get().car, opening.grid)) act.place({ x: opening.grid.x, z: opening.grid.z, heading: opening.grid.heading });
    race.clearKerbs?.(openingRace.id);
    const itin = document.querySelector('#intro .itinerary');
    if (itin) itin.textContent = words.short;
  }
  // again: "Race again" from the loop's results card. With the races thread's restartOpening (PR 341) the
  // field goes back to the grid without paying the $1,000 a second time; without it, a fresh opening race.
  function startOpening(staged = false, again = false) {
    clearCard();
    opening.explore = false;
    const ph = race.info().phase;
    if (ph === 'result' || ph === 'banner') race.stop(get().car);
    const ok = again && typeof race.restartOpening === 'function'
      ? race.restartOpening(get().car, { pays: false })
      : race.startOpening(get().car, staged);
    if (ok) { opening.raced = true; raceBtn.hidden = true; if (ferry && loopFare) act.reserveParkRide(opening.course); }
    return ok;
  }
  raceBtn.onclick = () => { if (startOpening()) act.closeMenu(); };

  let lastSight = null, toastUntil = 0;
  function showToast(title, line, kicker = 'Now passing', seconds = SIGHT_SHOW.seconds) {
    toast.replaceChildren(el('small', { textContent: kicker }), el('b', { textContent: title }), document.createTextNode(line ?? ''));
    toast.style.opacity = '1';
    toastUntil = performance.now() + seconds * 1000;
  }

  async function showFinish(info) {
    const r = info.field.result, seconds = info.raceSeconds, place = r.position, of = r.order.length;
    const own = store.opening(seconds, place, record.id).best;
    // (owner, 2026-12-03: "you should just get money, and then you should just continue": the result is a
    // short notice at the top that asks nothing; the purse is already on the meter, the race ends at once and
    // the taxi drives on, fares open as on any street. T or the Start race button races again. Neither waits
    // for the board: its answer only adds the best time to the notice, when it comes while the notice shows.)
    leaveRace();
    await new Promise((done) => setTimeout(done, SHOW_S * 1000)); // (the place has the screen first: finish/)
    const send = async () => board.submit({ course: record.id, name, seconds, place });
    if (wentOn(get().fare, race.info().phase)) { run = runOff(run); send().catch(() => {}); return; } // (the player went on already: no note, and the time still counts)
    const placeText = ordinal(place) + ' of ' + of;
    // (no rider is given to a player who asked for none, owner, 2026-12-24: "dropping off a passenger as the second game isn't
    // very fun": the getaway starts right here, second-game.mjs. ?loopFare=1 books the loop's old fare to Fort Point. The $1,000 pays once per player, race/opening-prize.mjs, and a
    // later finish pays the purse by place)
    // (only from the Ferry Building: its line is on Marina Blvd, where that rider waits)
    // (owner, 2026-12-30: "I have them pick someone up at Crissy field and drop them off in the presidio as a chill game", issue 911: a
    // trainer rider gets that calm ride after the effort; without a trainer it is a row of the list, under the getaway)
    const plan = afterOpening({ ferry, loopFare, rider: Boolean(globalThis.__fogRaceEnd?.riding?.()) });
    const booked = Boolean(plan.book) && act.startParkRide({ at: plan.book });
    const calm = booked && plan.book === 'crissy';
    crissyRow = plan.row;
    const raced = { place, of, seconds, cents: (r.reward ?? 0) + (r.purse ?? 0) };
    // (owner, 2026-12-30: "once the race ends, have the option to do another race. Or if there's something in the area": the
    // getaway, the next race, this race again, a thing to do close by, race-end/. The lit one starts by itself as the getaway
    // did, for a trainer rider the next race; a press of another, or B, and nothing else starts)
    const chooser = !booked && globalThis.__fogRaceEnd;
    const wantSecond = !booked && run.phase === 'race' && secondWanted(globalThis.__fogMissions);
    const second = !chooser && wantSecond && startSecond();
    if (chooser) offerAfterOpening(chooser, { raced, wantSecond });
    else run = booked || second ? raceDone(run, raced, runT, second ? 'mission' : 'fare') : runOff(run);
    const line = r.reward ? placeText + ' · ' + runClock(seconds)
      : runClock(seconds) + (r.purse ? ' · purse +$' + Math.round(r.purse / 100) : '');
    const note = showFinishNote(r.reward ? 'You earned $1,000' : placeText, line,
      calm ? '' : booked ? 'Brake · Marina Blvd pickup' : second ? 'Next: a getaway' : '', '');
    let rows = [];
    try {
      rows = await send();
      rows = (await board.top(record.id, 5)) ?? rows;
    } catch { rows = []; }
    opening.result = { place, of, seconds, rows: rows.length };
    // (no rows, no claim: a board that did not answer says nothing about a best run)
    if (rows.length && note.isConnected) {
      // (the player's own stored best counts too: a faster run the board never received is still their best)
      const best = rows.reduce((m, row) => Math.min(m, row.seconds), own ?? Infinity);
      note.querySelector('span').textContent = line + (best < seconds ? ' · best ' + runClock(best) : ' · your best run') + (board.shared ? '' : ' on this device');
    }
  }
  /** The list after the opening race (race-end/): the getaway (when it is the next game), the next race, this race again, every other race, things to do. */
  let afterOpenings = 0, crissyRow = false;
  function offerAfterOpening(chooser, { raced, wantSecond }) {
    const next = race.followOnCourse?.(openingRace.id, { long: Boolean(chooser.riding?.()) }) ?? null; // (a trainer rider: a long course next, race/next-course.mjs longOnId);
    const choices = endOffer({ race, missions: globalThis.__fogMissions, playground: globalThis.__fogPlayground, car: get().car, next: next?.id ?? null,
      not: wantSecond ? [SECOND.id] : [], leave: (id) => { if (id !== 'again') run = runOff(run); },
      first: [
        ...(wantSecond ? [{ id: 'getaway', label: 'Getaway', note: 'Right here', run: () => { run = startSecond() ? raceDone(run, raced, runT, 'mission') : runOff(run); } }] : []),
        // (the calm ride, issue 911: only from the Ferry Building's line on Marina Blvd, where its way to Crissy Field starts)
        ...(crissyRow ? [{ id: 'crissy', label: 'Passenger at Crissy Field', note: 'A calm ride to Fort Point · the Presidio',
          run: () => { run = act.startParkRide?.({ at: 'crissy' }) ? raceDone(run, raced, runT, 'fare') : runOff(run); finishNote?.remove(); finishNote = null; } }] : []),
      ],
      again: () => { run = createRun(); startOpening(false, true); act.closeMenu?.(); } });
    const offered = chooser.offer({ key: 'opening:' + ++afterOpenings, choices, pick: wantSecond ? 'getaway' : 'next', ridePick: next ? 'next' : null, stays: !wantSecond,
      autoS: wantSecond ? AFTER_OPENING_S : null, drive: () => { run = runOff(run); }, gone: () => { if (run.phase === 'race') run = runOff(run); },
      // (another race, a mission or a ride began some other way: the list goes)
      stale: () => race.info().phase !== 'idle' || missionLive(globalThis.__fogMissions) || ['count', 'run'].includes(globalThis.__fogPlayground?.phase?.()) });
    if (!offered) run = runOff(run);
  }
  let finishNote = null, finishNoteTimer = 0;
  function showFinishNote(title, line, instruction, kicker = openingRace.name, ms = FINISH_NOTE_MS) {
    finishNote?.remove(); clearTimeout(finishNoteTimer);
    finishNote = el('div', { id: 'sticky-finish-note', role: 'status' }, el('small', { textContent: kicker, hidden: !kicker }), el('b', { textContent: title }), el('span', { textContent: line }),
      el('i', { textContent: instruction, hidden: !instruction }));
    // (a phone has just shown the place and the money large, finish/: a note with no news would only hold the next game back)
    if (!instruction && matchMedia('(pointer: coarse)').matches) { const unseen = finishNote; finishNote = null; return unseen; }
    messages.prepend(finishNote);
    finishNoteTimer = setTimeout(() => { finishNote?.remove(); finishNote = null; }, ms);
    return finishNote;
  }
  // The loop ended early: a note that says why, and the Start race press (T, View or the Race button) runs the
  // loop again instead of opening the course list, for AGAIN_S or until another race or fare begins.
  let againUntil = 0;
  function offerAgain(title, line, paid) {
    showFinishNote(title, line, againText(hintDevice()), undefined, AGAIN_NOTE_S * 1000);
    againUntil = performance.now() + AGAIN_S * 1000;
    seen.askAt = performance.now() + AGAIN_NOTE_S * 1000 - 6000; // (no new rider is asked for while the note is up: a booked one blocks the race)
    race.retryWith?.(() => { againUntil = 0; finishNote?.remove(); finishNote = null; return startOpening(false, paid); });
  }
  function againFrame(g) {
    if (!againUntil || (performance.now() < againUntil && !g.target && ['idle', 'offered', 'result', 'banner'].includes(info.phase))) return;
    againUntil = 0;
    race.retryWith?.(null);
  }
  // ------------------------------------------------------------ the second game (second-game.mjs)
  let hearsMissions = false;
  /** The getaway begins where the car is. False: no missions here, or not now. */
  function startSecond(retry = false) {
    const missions = globalThis.__fogMissions;
    if (!hearsMissions && missions?.on) {
      hearsMissions = true;
      missions.on((e) => {
        const before = run;
        run = secondDone(run, e);
        if (run !== before && run.phase === 'done') showRunCard();
      });
    }
    return playSecond(missions, retry);
  }
  // ------------------------------------------------------------ the Presidio run
  /**
   * The player goes somewhere else by the city map (main.js letGo): the run and the shift end here, with no card, no note
   * and no new rider. The shift's total counts.
   */
  function letGo() {
    againUntil = 0; race.retryWith?.(null);
    run = runOff(run); runFare = null;
    if (shift.on) { document.body.classList.remove('sticky-shift'); store.shift(shift.cents, shift.fares.length); }
    shift = createShift();
    clearCard();
    finishNote?.remove(); finishNote = null;
  }
  function runFrame(g, onOpening, dt) {
    runT += dt;
    againFrame(g);
    // (a run under way: other first-time hints wait, main.js any-car hint)
    document.body.classList.toggle('presidio-run', ['race', 'fare', 'mission'].includes(run.phase));
    // (the clean screen while the loop runs, loop-hud.mjs; ?loopHud=0 shows the full HUD)
    if (params.get('loopHud') !== '0') {
      const loop = loopHud({ openingRun: onOpening && Boolean(raceInfo?.openingRun), racePhase: info.phase, runPhase: run.phase, parkRide: Boolean(g.fare?.parkRide && g.fare.phase !== 'complete'), resultCard: card?.dataset.kind === 'sticky-run-card' });
      document.body.classList.toggle('loop-hud', loop);
      // (the way back into the loop: the note and the Race button, nothing over them)
      document.body.classList.toggle('loop-again', Boolean(againUntil && finishNote));
      document.body.classList.toggle('drive-hud', driveHud({ loop, fare: g.fare?.phase, shiftOn: shift.on && !againUntil, walking: Boolean(g.walking) }));
    }
    // (green light of a guided opening: the loop starts; a run token for the board is asked for at once)
    if (ferry && onOpening && raceInfo?.openingRun && info.phase === 'racing' && run.phase !== 'race') {
      beginRun();
    }
    coachFrame(g, onOpening);
    if (run.phase !== 'fare') return;
    if (g.fare?.parkRide) runFare = g.fare;
    if (g.receipt && runFare && (g.fare === runFare || !g.fare || g.fare.tripId === runFare.tripId) && runFare.phase === 'complete') {
      run = fareDone(run, g.receipt, runFare, runT);
      runFare = null;
      if (run.phase === 'done') showRunCard();
      else offerAgain('Your rider got out', 'Too many hits before Fort Point', true);
      return;
    }
    // (the ride went: called off, replaced by another booking, or a race started)
    if (runFare && g.fare !== runFare && g.fare?.tripId !== runFare.tripId) { run = runOff(run); runFare = null; }
  }
  function beginRun() {
    run = startRun(runT);
    // (the board's run token at green: the board refuses a time longer than the real time since this call)
    runToken = runBoard ? Promise.resolve().then(() => runBoard.ensurePlayer()).then(() => runBoard.startRun(RUN.id)).catch(() => ({ offline: true })) : null;
  }
  function coachFrame(g, onOpening) {
    if (!coach.on) return;
    const now = performance.now() / 1000;
    if (now - coachDeviceAt > 2) { coachDeviceAt = now; coachDevice = hintDevice(); }
    const racing = onOpening && raceInfo?.openingRun ? info.phase : null;
    if (racing === 'racing') raceGreenAt ??= now; else if (racing !== 'banner') raceGreenAt = null;
    const loopFare = g.fare?.parkRide ? g.fare.phase : null;
    const target = g.fare?.parkRide && g.fare.phase === 'drop' ? g.target : null;
    const view = { race: racing, raceT: raceGreenAt === null ? 0 : now - raceGreenAt, fare: loopFare,
      toDrop: target ? Math.hypot(target.x - g.car.x, target.z - g.car.z) : null };
    // (the city map covers the road: the fare's clock waits until it is closed)
    const paused = g.mode === 'intro' || g.menuOpen || document.hidden || Boolean(globalThis.__fogPlayground?.mapOpen?.());
    const r = stepCoach(coach, view, paused ? 0 : (now - (coach.at ?? now)), coachDevice);
    coach = { ...r.coach, at: now };
    if (r.changed) writeSeen(storage, coach.seen);
    if (r.line !== coachLine) {
      coachLine = r.line;
      coachBox.textContent = r.line ?? '';
      coachBox.hidden = !r.line;
      if (r.line && !coachBox.isConnected) layer.append(coachBox);
    }
    // (the first loop is over: the coach's job is done for this browser)
    if (run.phase === 'done') { coach = { ...coach, on: false }; coachBox.hidden = true; coachLine = null; }
  }
  function showRunCard() {
    const done = run, r = done.result;
    const second = done.mission ?? null, { record, improved } = saveRun(storage, r, second ? bestKey(startId()) : undefined);
    // (one headline, three numbers, one main button: loop-hud.mjs, owner 2026-12-24 "way too much text")
    // (the first mission is the main button once there is one near: mission-offer.mjs)
    // (caught: the getaway once more is the main button, from right here and with no race before it)
    const mission = second && !second.won ? null : cardMission(globalThis.__fogMissions, get().car);
    const retry = second && !second.won ? el('button', { className: 'go', textContent: 'Try again' }) : null;
    if (retry) retry.onclick = () => { clearCard(); run = startSecond(true) ? { ...done, phase: 'mission' } : createRun(); };
    const again = el('button', { className: mission || retry ? 'plain' : 'go', textContent: 'Race again' }), free = el('button', { className: 'plain', textContent: 'Keep driving' });
    again.onclick = () => { clearCard(); run = createRun(); startOpening(false, true); act.closeMenu?.(); };
    free.onclick = () => { clearCard(); run = createRun(); };
    const first = mission && el('button', { className: 'go mission', textContent: 'Next: ' + mission.name });
    if (first) first.onclick = () => { clearCard(); run = createRun(); takeMission(globalThis.__fogMissions, mission.id); };
    const list = el('ol');
    const fill = (rank) => list.replaceChildren(...resultRows(done, record, rank).map(([k, v]) => el('li', {}, el('span', { textContent: k }), el('b', { textContent: v }))));
    fill(null);
    finishNote?.remove(); finishNote = null;
    showCard('sticky-run-card',
      el('h2', {}, retry ? 'Caught' : runClock(r.seconds), el('span', { className: 'best', textContent: improved ? 'New best' : '' })),
      el('div', { className: 'stars', title: r.stars.map((st) => (st.got ? '★ ' : '☆ ') + st.text).join('\n'), 'aria-label': r.starCount + ' of 3 stars' }, ...r.stars.map((st, i) => el('span', { className: i < r.starCount ? '' : 'off', textContent: '★' }))),
      ...(r.next ? [el('p', { className: 'next-star', textContent: r.next })] : []),
      list, el('div', { className: 'choices' }, ...(retry ? [retry] : []), ...(first ? [first] : []), again, free));
    (retry || first || again).focus?.();
    // (the online board is the old route's: Ferry Building to Fort Point)
    if (second) { runToken = null; return; }
    if (!runBoard || !runToken) return;
    const token = runToken;
    runToken = null;
    token.then((started) => (started?.ok ? runBoard.finishRun(started.data.runToken, RUN.id, r.ms) : started))
      .then((res) => { if (res?.ok && list.isConnected) fill({ rank: res.data.rank, of: res.data.of }); })
      .catch(() => { /* (offline: the card keeps the local best) */ });
  }
  function leaveRace() { clearCard(); const ph = race.info().phase; if (ph === 'result' || ph === 'banner') race.stop(get().car); }

  // ------------------------------------------------------------ cards
  function showCard(kind, ...kids) {
    clearCard();
    card = el('div', { className: 'sticky-card', role: 'dialog' }, ...kids);
    card.dataset.kind = kind;
    layer.append(card);
    document.body.classList.add(kind);
  }
  function clearCard() {
    if (!card) return;
    document.body.classList.remove(card.dataset.kind);
    card.remove(); card = null;
  }

  // ------------------------------------------------------------ S1 the fare run
  let shift = createShift(), style = createStyle();
  const seen = { trip: null, phase: null, receipt: null, againAt: null, againMs: null, askAt: 0, asked: false, restAt: 0, firstFareMs: null, pickupDist: [] };
  let payUntil = 0;
  // The next rider waits just ahead as soon as one is paid (owner, 2026-12-25: "just taking crazy taxi"). Nobody has to take
  // them: a player who drives on loses nothing, and that rider goes away (pickup-left.mjs).
  // (seconds of the game, not of the clock on the wall: a slow computer takes longer to let the last rider out)
  const NEXT_S = 10, NEXT_EVERY_MS = 300;
  let nextLeft = 0, nextTry = 0;
  function offerNext(g, dt) {
    if (nextLeft <= 0) return;
    nextLeft -= dt;
    const now = performance.now();
    if (now < nextTry) return;
    nextTry = now + NEXT_EVERY_MS;
    if (nextLeft <= 0 || !shift.on || shift.done || g.target || missionLive(globalThis.__fogMissions)) { nextLeft = 0; return; }
    if (mayAskRider(g)) act.nextRider?.();
  }
  let toldTrip = null; // (the trip of a rider a game loop names: a regular)
  function beginShift(ask) {
    clearCard();
    shift = startShift(store.read().bestShift);
    style = createStyle();
    document.body.classList.add('sticky-shift');
    if (ask) { seen.againAt = performance.now(); seen.againMs = null; seen.asked = true; askRider(); }
  }
  function askRider() {
    seen.askAt = performance.now();
    // (nor while a mission runs: the shift asks again a few seconds after it)
    if (missionLive(globalThis.__fogMissions)) return;
    // (not while the menu is open: the booking would close it under the player, fare-run.mjs mayAskRider)
    if (mayAskRider(get())) act.requestRider();
  }
  /** One of the loops' sounds (loop-sounds/score.mjs), when they are on the page. */
  const cue = (id, p) => { globalThis.__fogLoops?.module?.('sounds')?.cue?.(id, p); };
  function showPay(pay) {
    const parts = [], times = pay.multiplier * pay.rowPay;
    if (pay.row) parts.push(pay.row + 1 + ' in a row');
    if (pay.speedTip) parts.push('speed tip $' + (pay.speedTip / 100).toFixed(2));
    if (pay.styleTip) parts.push('style tip $' + (pay.styleTip / 100).toFixed(2));
    if (pay.calm) parts.push('smooth ride $' + (pay.calm / 100).toFixed(2));
    // (the money counts up, with the coins of the loops' bank, and ends on what was paid)
    const money = el('b'), t0 = performance.now(), from = Math.min(pay.fare, pay.total);
    const count = () => {
      const t = (performance.now() - t0) / 900;
      money.textContent = '+$' + (countUp(from, pay.total, t) / 100).toFixed(2) + (times > 1 ? '  ×' + times : '');
      if (t < 1 && money.isConnected) requestAnimationFrame(count);
    };
    payBox.replaceChildren(money,
      el('small', { textContent: pay.late ? 'Late · no tip · combo lost' : parts.join(' · ') || 'Fare paid' }), el('i', { textContent: '“' + pay.line + '”' }));
    count();
    cue('bank', Math.min(5, Math.max(2, pay.multiplier)));
    payBox.style.opacity = '1';
    payUntil = performance.now() + 3200;
  }
  function endShift() {
    document.body.classList.remove('sticky-shift');
    const { best, isBest } = store.shift(shift.cents, shift.fares.length);
    if (!shiftCardFits(get())) {
      showFinishNote('Shift total ' + shiftDollars(shift.cents), shift.fares.length + (shift.fares.length === 1 ? ' fare' : ' fares') + (isBest ? ' · New best!' : ' · best ' + shiftDollars(best)), '', 'Shift');
      shift = createShift();
      return;
    }
    const again = el('button', { className: 'go', textContent: 'Again' }), race0 = el('button', { textContent: 'Race' }), done = el('button', { textContent: 'Drive free' });
    again.onclick = () => beginShift(true);
    race0.onclick = () => { clearCard(); shift = createShift(); startOpening(); };
    done.onclick = () => { clearCard(); shift = createShift(); };
    showCard('sticky-shift-card', el('small', { textContent: shift.fares.length + (shift.fares.length === 1 ? ' fare · ' : ' fares · ') + clockText(shift.t) }),
      el('h2', {}, 'Shift total ' + shiftDollars(shift.cents), el('span', { className: 'best', textContent: isBest ? 'New best!' : 'Best ' + shiftDollars(best) })),
      // (one fare: the total says it all)
      ...(shift.fares.length > 1 ? [el('div', { className: 'fares', textContent: shift.fares.map((f) => shiftDollars(f.total) + (f.multiplier > 1 ? ' ×' + f.multiplier : '')).join('  ·  ') })] : []),
      el('div', { className: 'choices' }, again, race0, done));
    again.focus?.();
    shift = { ...shift, on: false, shown: true };
  }

  function fareFrame(g, dt, paused) {
    const fare = g.fare, phase = fare?.phase ?? null, trip = fare?.tripId ?? null;
    if (card?.dataset.kind === 'sticky-shift-card' && shiftCardLeaves(g)) { clearCard(); shift = createShift(); }
    // a fare offered with no shift on: the shift starts with it (the first fare needs no menu)
    if (!shift.on && !card && trip && (phase === 'pickup' || phase === 'drop')) beginShift(false);
    if (shift.on && seen.againAt !== null && seen.againMs === null && g.target) { seen.againMs = Math.round(performance.now() - seen.againAt); seen.pickupDist.push(Math.round(Math.hypot(g.target.x - g.car.x, g.target.z - g.car.z))); }
    if (shift.on && phase === 'pickup' && trip !== seen.trip && g.target) seen.pickupDist.push(Math.round(Math.hypot(g.target.x - g.car.x, g.target.z - g.car.z)));
    const events = [];
    // booked: a passenger waits at the curb. The shift does not end before this fare does (the card never
    // comes up over a pick-up, and the fare counts in the shift).
    if (shift.on && phase === 'pickup' && trip) shift = bookedFare(shift, trip);
    // boarded: the clock starts (a clean stop at the curb counts)
    if (shift.on && phase === 'drop' && shift.current?.tripId !== trip) {
      const metres = fare.drop && fare.pickup ? Math.abs(fare.drop.s - fare.pickup.s) : 800;
      shift = boarded(shift, { tripId: trip, metres, sequence: shift.fares.length });
      if (style.sinceHit > 6) events.push({ type: 'stop' });
      const mood = MOODS.find((m) => m.id === shift.current?.mood);
      // (a rider whose story a game loop tells, a regular, has a name and a card of their own: no mood toast or line)
      toldTrip = trip && globalThis.__fogLoops?.claimed?.('rider:' + trip) ? trip : null;
      if (mood && !toldTrip) showToast(mood.name, '“' + mood.line + '”', 'Passenger', 4.5);
    }
    // the meter paid: the tips and the combo
    if (g.receipt && g.receipt !== seen.receipt) {
      seen.receipt = g.receipt;
      if (shift.on && shift.current && trip === shift.current.tripId) {
        if (g.receipt.depleted) shift = dropFare(shift, trip);
        else {
          if (style.sinceHit > 6) shift = styleEvents(shift, [{ type: 'stop' }]);
          // (the bump meter's count and its tip, as they stood on the screen: waterfront/bumps)
          const bumps = globalThis.__fogBumps?.count(trip) ?? null;
          if (bumps !== null) shift = { ...shift, current: { ...shift.current, bumps, tip: globalThis.__fogBumps.tip(trip) } };
          const r = settleFare(shift, trip, g.receipt.amount);
          shift = r.shift;
          if (r.pay) {
            if (r.pay.extra) Promise.resolve(meter.adjust('sticky:' + trip, r.pay.extra)).catch(() => {});
            showPay(r.pay);
            if (seen.firstFareMs === null) seen.firstFareMs = Math.round(performance.now());
          }
          seen.restAt = performance.now();
          if (g.mode === 'driver' && !document.body.classList.contains('daily-on')) nextLeft = NEXT_S;
        }
      }
    }
    // the passenger left with no pay (the fare was called off, expired, or a new trip replaced it)
    if (shift.on && shift.current && (!trip || trip !== shift.current.tripId || phase === 'expired')) shift = dropFare(shift, shift.current.tripId);
    if (shift.on && shift.booked && (trip !== shift.booked.tripId || phase !== 'pickup')) shift = unbookFare(shift, shift.booked.tripId);
    seen.trip = trip; seen.phase = phase;
    if (events.length) shift = styleEvents(shift, events);
    // (in Ride along the shift card waits until the rider is out: fare-run.mjs tickShift)
    if (!paused) shift = tickShift(shift, dt, { tour: g.mode === 'tour' });
    // A rider comes only when the player asks (E, the button, "Again"): owner, 2026-12-24. "Again" found nobody: ask again.
    if (!paused) offerNext(g, dt);
    if (g.target || trip) seen.asked = false;
    if (!paused && seen.asked && shift.on && !shift.done && !g.target && !trip && performance.now() - seen.askAt > 6000) askRider();
    // (paid, and no new rider asked for: the shift is over, with no card in the way)
    if (shift.on && !shift.done && !seen.asked && !g.target && !shift.current && shift.fares.length && nextLeft <= 0 && performance.now() - seen.restAt > REST_MS) { store.shift(shift.cents, shift.fares.length); api.stopShift(); }
    if (shift.on && shift.done) endShift();
  }

  // ------------------------------------------------------------ S6 helpers
  if (touch && params.get('thumbhelp') !== '0') withThumbHelp(touch, () => { const g = get(); return { heading: g.car.heading, road: g.road }; });
  takeBtn.onclick = () => act.chooseMode('driver');
  // A ride along that stands still in a fare with nothing holding it is put back on its lane further along
  // (ride-stall.mjs); the shift's give-up (fare-run.mjs) is the last stop.
  let stall = createStall(), stalls = 0;
  function stallFrame(g, dt, paused) {
    const vehicles = (g.vehicles ?? []).map((v) => ({ x: v.state.x, z: v.state.z, active: v.active, taken: v.taken }));
    const r = stepStall(stall, { mode: g.mode, target: g.target, car: g.car, walking: g.walking, waiting: g.waiting, rider: g.rider, paused, vehicles }, dt);
    stall = r.stall;
    if (r.nudge !== null) { const p = act.along?.(r.nudge); if (p) { act.place(p); stalls++; } }
  }
  let rideSeen = new Set();

  // ------------------------------------------------------------ the map's one marker
  const mapCanvas = $('map'), onTouch = () => Boolean(ctx.touchScreen?.matches);
  function nextThing(g, info) {
    if (info.phase !== 'idle' || g.mode === 'intro' || g.mode === 'flight' || card) return null;
    if (g.target) return null; // (the game marks the fare's own target)
    if (shift.on) return g.hail?.stop ? { x: g.hail.stop.x, z: g.hail.stop.z, label: 'Passenger waving', key: 'Stop beside them' }
      : fareTip({ shift: true, walking: Boolean(g.walking), touch: onTouch() });
    if (g.touringBaths) return null;
    if (opening.explore) {
      const s = RIDE_SIGHTS.filter((v) => !rideSeen.has(v.id)).sort((a, b) => Math.hypot(a.x - g.car.x, a.z - g.car.z) - Math.hypot(b.x - g.car.x, b.z - g.car.z))[0];
      if (s) return { x: s.x, z: s.z, label: s.name, key: 'Explore' };
    }
    // (the story: which big game comes next, also after months, one press from anywhere, story/)
    const chapter = !g.walking && nextChapter(globalThis.__fogMissions, onTouch());
    if (chapter) return g.trainerPad && chapter.key === 'D-pad ↓' ? { ...chapter, key: null } : chapter; // (a riding trainer's D-pad ↓ is an easier gear)
    if (opening.grid) return { x: opening.grid.x, z: opening.grid.z, label: 'Race · ' + words.place, key: null, race: true };
    return fareTip({ walking: Boolean(g.walking), touch: onTouch() });
  }
  function drawMarker(g, thing) {
    if (!mapCanvas || !thing || thing.x === undefined) return;
    const c = mapCanvas.getContext('2d'), w = mapCanvas.width, h = mapCanvas.height, car = g.walking ?? g.car;
    let dx = thing.x - car.x, dz = thing.z - car.z;
    const r = Math.hypot(dx, dz), lim = Math.min(w, h) * .42 / 1.12;
    const clipped = r > lim;
    if (clipped) { dx *= lim / r; dz *= lim / r; }
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0); c.translate(w * .5, h * .7); c.scale(1.12, 1.12); c.rotate(-car.heading);
    c.translate(dx, dz); c.rotate(car.heading);
    c.beginPath();
    if (clipped) { c.arc(0, 0, 5, 0, Math.PI * 2); } else { c.moveTo(0, -12); c.lineTo(6, -2); c.arc(0, -2, 6, 0, Math.PI); c.closePath(); }
    c.fillStyle = '#f7c774'; c.strokeStyle = '#16272b'; c.lineWidth = 2; c.fill(); c.stroke();
    c.restore();
  }

  // ------------------------------------------------------------ the frame
  let last = performance.now(), infoAt = 0, info = { phase: 'idle' }, raceInfo = null;
  function frame(now) {
    const dt = Math.min(.1, Math.max(0, (now - last) / 1000));
    last = now;
    try { tick(now, dt); } catch (error) { console.warn('Sticky frame', error); }
    requestAnimationFrame(frame);
  }
  function tick(now, dt) {
    const g = get();
    if (now - infoAt > 200) {
      infoAt = now;
      raceInfo = race.info();
      info = { phase: raceInfo.phase, course: raceInfo.course?.id, best: raceInfo.player?.best ?? 0, raceId: raceInfo.raceId };
    }
    // (the city map covers the road: the fare's clock waits until it is closed)
    const paused = g.mode === 'intro' || g.menuOpen || document.hidden || Boolean(globalThis.__fogPlayground?.mapOpen?.());
    // (a mission has the screen: the race button, the shift and its clock, and the tips wait until its result is gone)
    const mission = missionLive(globalThis.__fogMissions);
    // S0: the free race in the drive menu, the sights, the finish
    const onOpening = info.course === openingRace.id;
    raceBtn.hidden = !(opening.wanted && opening.grid && !opening.raced && g.mode === 'driver'
      && !g.walking && !g.target && !riderUsingCab.has(g.rider) && info.phase === 'idle' && !card && !shift.on && !mission);
    runFrame(g, onOpening, paused ? 0 : dt);
    if (info.course === OPENING_COURSE.id && info.phase === 'racing') {
      const sight = sightAt(info.best);
      if (sight && sight !== lastSight) { lastSight = sight; showToast(sight.name, sight.line); }
    } else if (info.course !== OPENING_COURSE.id) lastSight = null;
    // Only the guided opener hands back the cab at the banner. A wager on the
    // same route keeps its regular race result, including any stake owed.
    const result = raceInfo?.field?.result;
    if (onOpening && raceInfo.openingRun && result && (info.phase === 'result' || info.phase === 'banner') && opening.finishShown !== info.raceId) {
      opening.finishShown = info.raceId;
      toastUntil = 0;
      // (a finish to the line: the first pays $1,000, a later one the purse by place, race/opening-prize.mjs)
      if (raceInfo.how === 'line' && (result.reward > 0 || result.how === 'line' || result.seconds > 0) && raceInfo.field.crossed.player > 0) showFinish(raceInfo);
      else { run = runOff(run); if (raceInfo.how !== 'forfeit') leaveRace(); offerAgain('Race unfinished', 'No finish reward', false); } // (left: the others drive on, race/state.mjs wasLeft)
    }
    // (the finish card stays after the race's own result time, until a choice; a honked rematch closes it)
    if (card?.dataset.kind === 'sticky-finish' && ['grid', 'countdown', 'racing'].includes(info.phase)) clearCard();
    // S6: ride along, one tap takes the wheel; the sights by name as the taxi passes
    takeBtn.hidden = g.mode !== 'tour' || Boolean(card);
    if (g.mode === 'tour' || opening.explore) {
      for (const s of RIDE_SIGHTS) if (!rideSeen.has(s.id) && Math.hypot(s.x - g.car.x, s.z - g.car.z) < 140) { rideSeen.add(s.id); showToast(s.name, s.line, g.mode === 'tour' ? 'On the ride' : 'Found'); break; }
    }
    // S1: the combo moves (only while a shift is on and no race runs)
    const bodies = [];
    if (shift.on && g.vehicles) for (const v of g.vehicles) {
      const c = v.state;
      if (!v.active || v.taken || Math.abs(c.x - g.car.x) > 30 || Math.abs(c.z - g.car.z) > 30) continue;
      bodies.push({ key: v.id, x: c.x, z: c.z, heading: c.heading, vx: Math.sin(c.heading) * c.speed, vz: -Math.cos(c.heading) * c.speed, hl: v.model?.dimensions?.halfLength ?? 2.3, hw: v.model?.dimensions?.halfWidth ?? .95 });
    }
    const st = stepStyle(style, g.car, paused ? 0 : dt, bodies);
    style = st.style;
    if (shift.on && info.phase === 'idle' && st.events.length && !g.walking) {
      shift = styleEvents(shift, st.events);
      const e = st.events.at(-1);
      moveNote = { text: LABELS[e.type] + (e.type === 'crash' || e.type === 'scare' ? ' · combo lost' : ' · ×' + multiplier(shift.chain)), until: now + 1800 };
    }
    if (finishNote && g.fare?.parkRide && g.fare.phase === 'drop') { finishNote.remove(); finishNote = null; }
    if (info.phase === 'idle' && !g.fare?.parkRide) { fareFrame(g, dt, paused || mission); stallFrame(g, dt, paused || mission); }
    hud(g, now, mission);
    calmCardFrame(g, mission);
    const thing = nextThing(g, info);
    drawMarker(g, thing);
    // The race is a pin on the map, on foot too, and never a tip.
    // (and none on the Hawk Hill ride: hawk-hill/index.js sets 'hawk-ride' while a rider is on it)
    next.hidden = !thing || thing.offered || mission || run.phase === 'fare' || document.body.classList.contains('hawk-ride') || tipHidden({ race: Boolean(thing.race), shift: shift.on, walking: Boolean(g.walking), touch: onTouch(), rider: riderNear(g.hail) });
    if (!next.hidden) {
      next.dataset.story = thing.story ?? ''; // (key Y begins a chapter only while this line names one: storyTold)
      // (a phone has the words of its pedals on the screen too: there a small arrow says "Next")
      // (a bare button, "Y" or "D-pad ↓", is drawn as the button itself: control-hints/button-cap.js; words stay words)
      const lead = onTouch() ? '▸ ' : 'Next: ', bare = BARE_KEY.test(thing.key ?? ''), device = bare ? holding() : '', text = lead + thing.label + (thing.key ? ' · ' + thing.key : '') + device;
      if (next.dataset.said !== text) {
        next.dataset.said = text;
        next.replaceChildren(lead, el('b', { textContent: thing.label }), ...(thing.key ? (bare ? [' ', buttonCap(document, thing.key, device)] : [' · ' + thing.key]) : []));
        next.setAttribute('aria-label', 'Next: ' + thing.label);
        next.style.setProperty('--next', thing.color ?? '#f7c774');
      }
    }
    if (now > toastUntil) toast.style.opacity = '0';
    if (now > payUntil || card) payBox.style.opacity = '0';
  }
  // The calm ride's card (pickup-card.mjs, issue 911): who waits, where, how far, where they go, and the stop control, from the finish on.
  const calmCard = el('div', { id: 'sticky-pickup', role: 'status', hidden: true });
  function calmCardFrame(g, mission) {
    const target = g.target, car = g.walking ?? g.car;
    const device = g.fare?.handsOff ? 'auto' : globalThis.__fogRaceEnd?.riding?.() ? 'trainer' : hintDevice();
    // (one after the other: the race's "You earned" note first, then the passenger's card, MacBook test of 577ad66c)
    const words = !mission && !card && !finishNote?.isConnected && g.mode === 'driver' && target ? pickupCard({ fare: g.fare, left: Math.hypot(target.x - car.x, target.z - car.z), device }) : null;
    const said = words ? [words.kicker, words.title, words.line, words.how].join('|') : '';
    if (calmCard.dataset.said === said) return;
    calmCard.dataset.said = said;
    calmCard.hidden = !words;
    // (the card says where in words, the big arrow points the way: the clean loop screen keeps it for this ride, loop-hud.mjs)
    document.body.classList.toggle('calm-ride', Boolean(words));
    // (the clock is the drop's: on the way to the passenger a "Time to drop-off" that does not run only confuses)
    document.body.classList.toggle('calm-pickup', Boolean(words) && g.fare.phase === 'pickup');
    if (!words) return;
    calmCard.replaceChildren(el('small', { textContent: words.kicker }), el('b', { textContent: words.title }), el('span', { textContent: words.line, hidden: !words.line }),
      el('i', { textContent: words.how, hidden: !words.how }));
    if (!calmCard.isConnected) messages.prepend(calmCard);
  }
  let moveNote = null, moodTrip = null, moodUntil = 0;
  function hud(g, now, mission = false) {
    const on = shift.on && !card && !mission;
    if (!on && !farePanel.hidden) { farePanel.hidden = true; farePanel.dataset.key = ''; }
    const target = g.target, cur = shift.current;
    // (with a rider in the car, the whole ride, on the road and off it: goal-arrow.mjs. A pickup has its light and no arrow)
    // (the point the player set on the map leads: its purple arrow stands here, playground/index.js)
    arrow.hidden = document.body.classList.contains('pg-goal') || !(target && g.mode === 'driver' && (g.fare?.phase === 'drop' || g.fare?.parkRide)) || Boolean(card || mission || finishNote?.isConnected);
    if (!arrow.hidden) {
      const car = g.walking ?? g.car;
      const { bearing, metres: d } = goalDirection(target, car, g.view ?? car.heading);
      turnArrow(arrowSvg, bearing);
      arrowSvg.style.visibility = d < 8 ? 'hidden' : '';
      const label = g.fare?.parkRide
        ? (g.fare.phase === 'drop' ? (g.fare.drop?.label ?? 'Fort Point') : g.fare.calm ? 'Passenger at ' + g.fare.pickup.label : 'Marina Blvd pickup')
        : (g.fare?.phase === 'drop' ? 'Drop-off' : 'Pick-up');
      const words = label + ' · ' + distanceText(d);
      if (arrowWords.textContent !== words) arrowWords.textContent = words;
    }
    if (!on) return;
    const m = multiplier(shift.chain), mood = cur && cur.tripId !== toldTrip && MOODS.find((x) => x.id === cur.mood);
    // (what kind of rider it is, for the first seconds of the ride; their words are in the toast)
    if (cur?.tripId !== moodTrip) { moodTrip = cur?.tripId; moodUntil = now + 6000; }
    const moodOn = Boolean(mood) && now < moodUntil;
    const key = [cur ? Math.ceil(cur.left) : '-', m, cur && g.fare ? priceFare(g.fare) : shift.cents, moodOn, moveNote && now < moveNote.until ? moveNote.text : ''].join('|');
    if (farePanel.dataset.key === key) return;
    farePanel.dataset.key = key;
    // (a rider is in the car: the money and the time, ride-box.mjs)
    if (cur) {
      farePanel.hidden = false;
      const cents = payFor(cur, priceFare(g.fare), shift.chain, shift.row).total;
      rideBox.paint(cur, { cents, cashText: shiftDollars(cents), clockText: clockText(cur.left), m: m * rowPay(shift.row), tick: (step) => cue('tick', step), move: moveNote && now < moveNote.until ? moveNote.text : '' });
      if (!rideBox.el.isConnected || farePanel.childElementCount > 1 + Number(moodOn)) farePanel.replaceChildren(rideBox.el);
      const told = farePanel.querySelector('.mood');
      if (moodOn && !told) farePanel.append(el('div', { className: 'mood', textContent: mood.name }));
      else if (!moodOn) told?.remove();
      return;
    }
    // (no rider in the car: the arrow and the map say where to go, so only a move just made is told, with its combo.
    // A combo alone, "×2", stood there for minutes after a paid fare: issue 488)
    const move = moveNote && now < moveNote.until ? moveNote.text : '';
    farePanel.replaceChildren(...(m > 1 && move ? [el('div', { className: 'row' }, el('span', { className: 'combo x' + m, textContent: '×' + m }))] : []),
      ...(move ? [el('div', { className: 'moves', textContent: move })] : []));
    farePanel.hidden = !farePanel.childElementCount;
  }
  // (the first frame after main.js has asked for its own: each frame this one then runs after the game's,
  // so it reads that frame's state and draws its marker over the map the game has painted)
  whenThrough(() => setTimeout(() => requestAnimationFrame(frame), 0)); // (menu-starts/asked.mjs)

  const api = {
    startGrid,
    info: () => ({ opening: { at: start, wanted: opening.wanted, raced: opening.raced, explore: opening.explore, result: opening.result, grid: opening.grid && { x: opening.grid.x, z: opening.grid.z },
      course: opening.course && { start: opening.course.start, finish: opening.course.finish, km: +(opening.course.length / 1000).toFixed(2) } },
    shift: { on: shift.on, done: shift.done, t: +shift.t.toFixed(1), fares: shift.fares.length, cents: shift.cents, chain: shift.chain, row: shift.row, multiplier: multiplier(shift.chain), current: shift.current && { ...shift.current }, pays: shift.fares },
    card: card?.dataset.kind ?? null, name, stalls, gaveUp: shift.gaveUp ?? 0, againMs: seen.againMs, firstFareMs: seen.firstFareMs, pickupDist: seen.pickupDist.slice(), store: store.read(),
    raceButton: !raceBtn.hidden, marker: next.hidden ? null : next.textContent }),
    startOpening, beginShift, leaveRace, letGo,
    /** The rides in a row behind the player: the next one's length and pay (short-rides.mjs). */
    row: () => (shift.on && !shift.done ? shift.row : 0),
    /** The player let the rider out: the shift ends without a card, and nobody new is called. */
    stopShift: () => { if (shift.on) shift = createShift(); seen.asked = false; document.body.classList.remove('sticky-shift'); },
    /** Test hook: `seconds` are left of the ride that is on. */
    leftForTest: (seconds) => { if (shift.current) shift = { ...shift, current: { ...shift.current, left: seconds } }; return shift.current?.left ?? null; },
    /** Test hook: the shift ends now with these fares (cents), so its card stands on the road. */
    endShiftForTest: (fares = [6406, 6390, 6204]) => {
      shift = { ...createShift(), fares: fares.map((total) => ({ total, multiplier: 1 })), cents: fares.reduce((a, b) => a + b, 0), t: 310 };
      endShift();
      return card?.dataset.kind ?? null;
    },
    /** Test hook: the finish card for a given result ({ field: { result }, raceSeconds }). */
    finishForTest: (info) => showFinish(info),
    /** The Presidio run now: { phase, race, fare, result, coach (the tutorial line's step id or null) }. */
    run: () => ({ phase: run.phase, race: run.race, fare: run.fare, result: run.result ?? null, coach: coach.current, coachLine }),
    /** Test hooks for the board check: start a run as the green light does; end it at the drop-off with a chosen
     * loop time (`seconds`, never more than the real time since the start) and show the results card. */
    startRunForTest: () => { beginRun(); return run.phase; },
    /** For a page the phone ended while away (come-back/): what the loop keeps, or null. A cut run is not resumed:
     * a race and a timed fare cannot go on fairly after minutes away, so goOn() offers the race again. */
    keep: () => (run.phase === 'race' || run.phase === 'fare' ? { stage: run.phase, race: run.race ?? null } : null),
    goOn: (kept) => {
      if (!kept || (kept.stage !== 'race' && kept.stage !== 'fare')) return false;
      offerAgain('Run cut off', 'The phone closed the game while you were away', kept.stage === 'fare');
      return true;
    },
    finishRunForTest: ({ place = 1, of = 8, raceSeconds = 200, seconds = 500, cents = 6406, late = 0, damage = 0 } = {}) => {
      if (run.phase !== 'race') return null;
      run = raceDone(run, { place, of, seconds: raceSeconds }, 0);
      run = fareDone(run, { amount: cents, quote: cents, late, damage }, { seconds: seconds - raceSeconds, allowance: 413 }, seconds - raceSeconds);
      showRunCard();
      return run.result;
    },
    /** Test hook: every traffic vehicle within r m of the taxi, drawn or not (active, taken). */
    vehiclesAround: (r = 40) => { const g = get(); return (g.vehicles ?? []).filter((v) => Math.hypot(v.state.x - g.car.x, v.state.z - g.car.z) < r)
      .map((v) => ({ id: v.id, active: v.active, taken: Boolean(v.taken), x: +v.state.x.toFixed(1), z: +v.state.z.toFixed(1), heading: +v.state.heading.toFixed(2), speed: +(v.state.speed ?? 0).toFixed(2) })); },
    click: (label) => { const b = [...layer.querySelectorAll('button')].find((x) => !x.hidden && x.textContent === label); b?.click(); return Boolean(b); },
  };
  globalThis.__sticky = api;
  return api;
}

function ordinal(n) { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
