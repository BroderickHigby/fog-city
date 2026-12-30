// Playground (sticky plan S4, "the freedom part"): jobs and challenges placed round the whole city, open
// from the start. Stunt jumps on the real hills and the Crissy Field ramp trucks, time trials between
// landmarks, deliveries, drift zones, speed traps and photo hunts. Each has a marker, one line at the edge of the screen
// that offers it there, a score and a personal best kept in this browser. Nobody is ever hurt: touching a person ends a run
// with no score.
//
// One press starts a run and one ends it (issue 491): Y or the controller's A, and X. Leaving one, or driving away from it, costs
// nothing and shows nothing; only a run played to its end has a card, which goes by itself when the car drives on.
//
// Hook (waterfront/main.js, one import and one call at the end of start-up):
//   attachPlayground({ scene, roads, world, ground, camera, race,
//     get: () => ({ mode, car, walking, riding, fare, menuOpen, autopilot, autopilotEnded }),
//     act: { place(pose), travel(x, z), drive(target), cancelDrive(), letGo(), callOffPickup(), city, picture } })
// This module runs its own frame callback after main.js's frame and reads the game only through ctx.
//
// For the other sticky builds (globalThis.__fogPlayground):
//   nearest(x, z, n = 1)  S0/S1 (waterfront/sticky): the nearest challenges, for a "Next:" line or the one map marker.
//   photoTaken(pose?)     S2 (waterfront/album): call it when the album takes a photo; a running photo hunt
//                         counts it (pose { x, z, fx, fz }; the camera when left out).
//   on(fn)                events: { type: 'start' | 'result' | 'fail' | 'photo' | 'waypoint', id, kind, ... }; returns an unsubscribe.
//   setWaypoint({ id } | { x, z }), clearWaypoint(), waypoint()   the map's waypoint, the player's own goal: a purple arrow points
//                         straight at it. It ends a booked pickup and leads until a newer fare.
//   goal()                that goal while it leads, for the card under the small map: { label, metres, bearing } or null.
//   directionsTo(id)      Directions to a famous place (directions.mjs PLACES, issue 716): the waypoint goes there and the turns
//                         are said in a line under the arrow. Only these places get turns; a fare and a clicked point keep the arrow.
//   whereTo()             the city map, open on its "Where to?" list. padMap({ up, down, a }): the controller in that list.
//   directions()          the turns while they lead: { place, next: { text, metres, glyph }, steps: [lines] } or null.
//   jumpToWaypoint()      Jump there: the car is put on the waypoint's street, from any state, under a picture (hop.js).
//   driveToWaypoint()     Drive there: the car drives itself to the waypoint (waterfront/autopilot.mjs).
//   startFromMap(id)      Start now: the player is taken to the challenge (or the mission) and it begins.
//   travel(at, name, done)  the player is put at { x, z, heading } under the picture, from any state; done(went) runs when it is gone.
//   letGo(how)            what holds the player ends, as for the map's buttons (main.js letGo).
// The missions (waterfront/missions/, globalThis.__fogMissions) are places of the city map too, with their own look: what is asked
// of them here is places(), startAt(id), live() and marks(). While one is on, no challenge offers itself.
// The playground hands each hunt photo to the album when one is there: globalThis.__fogAlbum?.capture?.(shot).
import * as T from 'three';
import { createStuntCourse } from '../stunts/course.mjs';
import { ALL_CHALLENGES, ALL_DISTRICTS, KINDS, LANDMARKS, RULES, resolveChallenge } from './challenges.mjs';
import { createRun } from './runs.mjs';
import { createBests } from './bests.mjs';
import { clock } from './score.mjs';
import { createPlaygroundView } from './view.js';
import { createKindView } from './kinds/views.js';
import { createCityMap, MAP_CSS, MAP_INK } from './map.js';
import { PLACES, placeById, placesFrom, stepsOf, nextStep, stepLines } from './directions.mjs';
import { createGoalColumn } from './guide.js';
import { createNavigator, progressOn } from './waypoint.mjs';
import { goalDirection, turnArrow } from '../goal-arrow.mjs';
import { distanceText } from '../units.mjs';
import { cardAllowed, createGone, fareLeads, jumpTarget, offersAt } from './travel.mjs';
import { nameOf, withName } from '../key-names.mjs';
import { createHop, HOP_CSS } from './hop.js';
import { cardPadAction } from './pad.mjs';
import { holdToStop, stopKey } from '../loops/hold-stop.js';
import { cardPad } from '../pad-buttons.mjs';
import { whyEnded } from './brief.mjs';
import { pointInPolygon } from '../../src/sim/world.ts';
import { ONLINE_INK, onlineDrivers, edgeHold, farLabel } from '../multiplayer/online-store.mjs';
import { whenThrough } from '../menu-starts/asked.mjs';

const MAP_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 7l6-3 6 3 6-3v13l-6 3-6-3-6 3zM9 4v13M15 7v13"/></svg>';
/** A point on the map lands on a street no farther than this [m]: any click in the city finds one, a park or a beach too. */
const SNAP_M = 2500;
const MEDAL_COLOUR = { gold: '#f7c774', silver: '#cfd8dc', bronze: '#c98a4b' };
/** The result stands this long (s), and then until the player has moved on this far (m). */
const RESULT = { s: 5, m: 12 };
/** Under this speed (m/s) the offer has its second line: a car that rolls has a driver who does not read. */
const STANDS = 1.4;
const CSS = `
#pg-layer{position:fixed;inset:0;pointer-events:none;z-index:31;font:500 14px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f8f1df}
#pg-layer button{pointer-events:auto;font:inherit;cursor:pointer;border-radius:999px;border:1px solid #f7c774;background:rgba(15,26,29,.9);color:#f8f1df;padding:9px 16px}
#pg-layer button.go{background:#f7c774;color:#16272b;font-weight:700}
#pg-layer kbd{font:600 11px ui-monospace,Menlo,monospace;border:1px solid currentColor;border-radius:4px;padding:0 4px;margin-left:6px;opacity:.75}
/* (a touch screen has no keys to name, and a thumb needs room) */
@media (pointer:coarse){#pg-layer :is(kbd,.keys){display:none}.pg-card .row button{min-height:44px}}
/* The offer of a challenge at its marker: one line and one key, a card of the loops' left column (loops/index.js puts it there), and
   in the column's place when they are off. (--t is the kind's color.) */
button#pg-offer{position:relative;display:flex;align-items:center;gap:9px;width:100%;min-height:44px;padding:5px 10px 5px 7px;border:0;border-radius:14px;background:rgba(12,16,22,.9);box-shadow:inset 0 0 0 2px var(--t);color:#fff;font:600 13px/1.25 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:left;cursor:pointer;pointer-events:auto}
button#pg-offer[hidden]{display:none}
#pg-offer canvas{flex:none;width:32px;height:32px;border-radius:50%;background:var(--t)}
#pg-offer span{flex:1;min-width:0}#pg-offer b{display:block;font:800 16px/1.15 system-ui,-apple-system,"Segoe UI",sans-serif}
#pg-offer small{display:block;color:#cfd8dc;font:600 12.5px/1.25 system-ui,-apple-system,"Segoe UI",sans-serif}#pg-offer small[hidden]{display:none}
/* (a phone held sideways has a low strip for it: one line, also while the car stands) */
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape){#pg-offer small{display:none}}
#pg-offer em{flex:none;padding:1px 9px 2px;border-radius:9px;background:var(--t);color:#12171c;font-size:11.5px;font-weight:800;font-style:normal;line-height:1.35;white-space:nowrap}
#pg-layer>#pg-offer{position:absolute;left:16px;top:100px;width:min(300px,calc(100vw - 32px))}
@media (pointer:coarse){#pg-layer>#pg-offer{left:var(--pad-left,16px);top:calc(var(--pad-top,10px) + var(--map-height,74px) + 158px)}}
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape){#pg-layer>#pg-offer{left:calc(var(--pad-left,12px) + var(--map-width,148px) + 10px);top:calc(var(--pad-top,10px) + 53px);width:230px}}
@media (pointer:coarse) and (max-width:460px) and (orientation:portrait){#pg-layer>#pg-offer{top:calc(var(--pad-top,10px) + 222px);width:min(250px,calc(100vw - 24px))}}
/* How a run went: in the middle, and on a computer beside the car, where a mission's result stands too. */
.pg-card{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(420px,calc(100vw - 32px));background:rgba(15,26,29,.94);border-radius:18px;padding:18px 20px 16px;box-shadow:0 14px 50px rgba(0,0,0,.55);pointer-events:auto;border-top:5px solid var(--k);text-align:center}
@media (min-height:600px) and (min-width:1000px){.pg-card{--w:min(420px,34vw);width:var(--w);left:calc(100% - var(--w) / 2 - clamp(16px,5vw,110px));top:44%}}
.pg-card .kick{color:var(--k);text-transform:uppercase;letter-spacing:.14em;font-size:12px;font-weight:700}
.pg-card h2{margin:4px 0 4px;font:800 27px/1.1 system-ui}.pg-card .row{display:flex;gap:8px}.pg-card .row button{flex:1}
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape),(pointer:coarse) and (max-width:460px) and (orientation:portrait){.pg-card{padding:13px 16px 14px}.pg-card h2{font-size:22px}}
/* (a phone held upright: "Get out" is right under it, and waits for the player's answer) */
@media (pointer:coarse) and (max-width:460px) and (orientation:portrait){body:has(.pg-card) #touch-interact{visibility:hidden}}
.pg-dot{display:inline-block;width:11px;height:11px;border-radius:50%;margin-right:5px;vertical-align:-1px;box-shadow:0 0 0 1px rgba(0,0,0,.4)}
.pg-result .score{font:800 54px/1 system-ui;margin:8px 0 2px;letter-spacing:-.01em}
.pg-result .medal{display:inline-flex;align-items:center;gap:8px;font:700 18px system-ui;margin:6px 0 4px;text-transform:capitalize}
.pg-result .medal i{width:26px;height:26px;border-radius:50%;box-shadow:inset 0 -3px 0 rgba(0,0,0,.25),0 0 18px var(--m)}
.pg-result .newbest{display:inline-block;background:#96f3d1;color:#16272b;font-weight:800;border-radius:999px;padding:3px 12px;margin:4px 0 8px;letter-spacing:.06em}
.pg-result .detail{color:#d9e0dc;margin-bottom:6px}.pg-result .best{color:#a9b6b3;font-size:13px;margin-bottom:14px}
/* The run box: the clock and Stop in a row, then the lines, the gauge and the bar. (The player has just picked the run, so it
   does not say its name.) */
#pg-run{position:absolute;left:16px;top:58px;width:min(250px,calc(100vw - 32px));background:rgba(15,26,29,.88);border-radius:14px;padding:10px 12px 12px 14px;border-left:5px solid var(--k);box-shadow:0 6px 24px rgba(0,0,0,.35)}
#pg-run:not([hidden]){display:grid;grid-template-columns:1fr auto;align-items:center}#pg-run>*{grid-column:1/-1}
#pg-run .clock{grid-area:1/1;font:700 30px/1 ui-monospace,Menlo,monospace}#pg-run .clock.urgent{color:#ff7a62}
#pg-run .quit{grid-area:1/2;font-size:12px!important;padding:4px 10px!important;border-color:#64706d!important}
#pg-run .lines{margin-top:6px;font-size:13px;color:#e9dcc0;white-space:pre-line}
#pg-run .bar{height:4px;background:rgba(255,255,255,.12);border-radius:2px;margin-top:8px}#pg-run .bar i{display:block;height:100%;background:var(--k);border-radius:2px}
#pg-run .meter{display:flex;align-items:center;gap:8px;margin-top:7px;font-size:12px;color:#d9e0dc}#pg-run .meter span{flex:none;min-width:64px}
#pg-run .meter[hidden]{display:none}
#pg-run .meter .mbar{flex:1;height:8px;background:rgba(255,255,255,.14);border-radius:4px;overflow:hidden}#pg-run .meter .mbar i{display:block;height:100%;background:#96f3d1;border-radius:4px}
#pg-run .meter.hot{color:#ff8a6b;font-weight:700}#pg-run .meter.hot .mbar i{background:#ff7a62}
/* (a touch screen: beside the street card, or in its place on a phone, where the arrow and the marks on the street show the
   way; a race does the same) */
@media (pointer:coarse){
  #pg-run{left:calc(var(--pad-left,12px) + var(--map-width,148px) + 10px);top:calc(var(--pad-top,10px) + 53px);width:230px;padding:6px 7px 9px 12px}
  #pg-run .clock{font-size:26px}#pg-run .quit{min-width:58px;min-height:44px}
  #pg-run :is(.lines,.meter){margin-top:1px}#pg-run .bar{margin-right:5px}
}
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape),(pointer:coarse) and (max-width:460px) and (orientation:portrait){
  #pg-run{left:var(--pad-left,12px);top:calc(var(--pad-top,10px) + 30px)}body.pg-live #hud #navcard{display:none}
}
/* A run has the clean screen of a fare (sticky/loop-hud.mjs): its box below the money, its arrow at the top,
   the speed and the controls. What starts something else waits for its end; the camera stays in a photo hunt. */
body.pg-live :is(#place,#race-start,#race-start-hint,#mp-open,#sticky-next,#sticky-arrow,#bayfm-line,#caption-toggle,#act-hint,#act-prompt),
body.pg-live:not(.pg-shoot) #album-photo-btn{display:none!important}
#pg-arrow{position:absolute;left:50%;top:150px;width:56px;height:56px;margin-left:-28px}
#pg-arrow svg{width:100%;height:100%;filter:drop-shadow(0 3px 6px rgba(0,0,0,.6))}
#pg-arrow .lab{position:absolute;top:58px;left:50%;transform:translateX(-50%);display:flex;align-items:center;white-space:nowrap;background:rgba(15,26,29,.8);padding:2px 10px;border-radius:999px;font-size:13px}
/* (a phone held sideways: smaller, and up under the top strip, clear of the car; its label fits beside the street card,
   and in a run beside the wider run box, where a long one takes two lines) */
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape){
  #pg-arrow{top:62px;width:40px;height:40px;margin-left:-20px;--side:158px}body.pg-live #pg-arrow{--side:238px}
  #pg-arrow .lab{top:42px;width:max-content;max-width:calc(100vw - 2*(var(--pad-left,12px) + var(--side)));white-space:normal;text-align:center;text-wrap:balance;border-radius:12px}
}
/* (held upright: the label goes under the street card, also when a long street name takes two lines there) */
@media (pointer:coarse) and (max-width:460px) and (orientation:portrait){#pg-arrow{top:calc(var(--pad-top,10px) + 184px)}}
/* (in a run nothing else is at the top; on a phone held upright the arrow goes under the run box) */
body.pg-live #pg-arrow{top:max(16px,var(--pad-top,0px))}
@media (pointer:coarse) and (max-width:460px) and (orientation:portrait){body.pg-live #pg-arrow{top:calc(var(--pad-top,10px) + 134px)}}
/* The next turn of the directions to a famous place (issue 716): under the arrow's label, the corner's sign and the words. */
#pg-turn{position:absolute;left:50%;top:238px;transform:translateX(-50%);display:flex;align-items:center;gap:12px;max-width:min(560px,calc(100vw - 32px));padding:8px 18px 8px 12px;border-radius:14px;background:rgba(22,16,36,.9);border:2px solid #a56bff;color:#fff;font:700 19px/1.2 system-ui;box-shadow:0 6px 18px rgba(0,0,0,.45)}
#pg-turn[hidden]{display:none}
#pg-turn i{flex:none;font:900 34px/1 system-ui;font-style:normal;color:#cbb0ff;width:36px;text-align:center}
#pg-turn small{display:block;font:600 13px/1.2 system-ui;color:#cbb0ff;margin-top:2px}
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape){#pg-turn{top:110px;font-size:15px;padding:5px 12px 5px 8px}#pg-turn i{font-size:24px;width:26px}}
@media (pointer:coarse) and (max-width:460px) and (orientation:portrait){#pg-turn{top:calc(var(--pad-top,10px) + 262px);font-size:15px}}
#pg-count{position:absolute;left:50%;top:34%;transform:translate(-50%,-50%);font:900 120px/1 system-ui;color:#f7c774;text-shadow:0 6px 24px rgba(0,0,0,.6)}
/* (and what to do in this run, for the three seconds that the player waits) */
#pg-count b{font:inherit}#pg-count small{position:absolute;left:50%;top:100%;transform:translateX(-50%);font:800 28px/1.15 system-ui;color:#fff;white-space:nowrap;text-shadow:0 2px 10px rgba(0,0,0,.8)}
@media (pointer:coarse) and (max-height:480px),(pointer:coarse) and (max-width:460px){#pg-count small{font-size:20px}}
#pg-toast{z-index:3;position:absolute;left:50%;top:26%;transform:translateX(-50%);background:rgba(15,26,29,.88);padding:8px 18px;border-radius:12px;font:600 17px system-ui;transition:opacity .3s;opacity:0;text-align:center}
/* (on a phone between the run box and the edge, under the arrow's label; held upright under both) */
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape){#pg-toast{top:132px;width:max-content;max-width:calc(100vw - 2*(var(--pad-left,12px) + 240px));font-size:15px}#pg-count{top:142px;font-size:84px}}
@media (pointer:coarse) and (max-width:460px) and (orientation:portrait){#pg-toast{top:calc(var(--pad-top,10px) + 254px);width:max-content;max-width:calc(100vw - 32px);font-size:15px}#pg-count{top:max(34%,calc(var(--pad-top,10px) + 264px));font-size:84px}}
/* The small map is the button that opens the city map (owner, 2026-12-24: "press M or … click on the map"): it covers the
   card, with its key in the map's corner ("make it so … it's clear"); a touch screen names no key and shows the map's sign. */
#navcard #pg-open{position:absolute;inset:0;z-index:1;margin:0;padding:0;border:0;border-radius:inherit;background:none;color:#f8f1df;cursor:pointer}
#navcard #pg-open:is(:hover,:focus-visible){box-shadow:inset 0 0 0 2px #f7c774;outline:0}
#pg-open span{position:absolute;top:5px;right:5px;display:flex;align-items:center;gap:5px;padding:3px 7px 3px 4px;border-radius:6px;background:rgba(13,20,24,.86);font:700 12px/1 system-ui,-apple-system,"Segoe UI",sans-serif}
#pg-open:is(:hover,:focus-visible) span{background:#f7c774;color:#16272b}
#pg-open kbd{font:800 12px/1 ui-monospace,Menlo,monospace;padding:2px 5px;border-radius:4px;background:#f8f1df;color:#16272b}
#pg-open svg{display:none;width:18px;height:18px}
@media (pointer:coarse){#pg-open span{padding:4px}#pg-open :is(kbd,b){display:none}#pg-open svg{display:block}}
#navcard :is(#hail,#pg-way){position:relative;z-index:2}
#pg-layer > #pg-open{position:absolute;right:max(24px,var(--pad-right,0px));top:calc(var(--pad-top,14px) + 53px);width:74px;height:44px;padding:0}
/* (the player's own goal in the card under the small map: its × puts it away; on a touch screen the map does) */
#navcard #pg-way{flex:none;margin:-4px -6px -4px auto;width:24px;height:24px;padding:0;border:0;background:none;color:#cbb0ff;font:700 17px/1 system-ui;cursor:pointer}
#navcard #pg-way[hidden]{display:none}#navcard #pg-way:hover{color:#fff}
body.pg-goal #navcard{border-color:#a56bff}body.pg-goal #navcard :is(#turn,#direction){color:#cbb0ff}
body.pg-goal #navcard #direction{font-size:13px;font-weight:700;letter-spacing:.02em}
/* (the player has a goal: nothing proposes the next one) */
body.pg-goal #sticky-next{display:none!important}
@media (pointer:coarse){#navcard #pg-way{display:none}}
#pg-mini{position:absolute;pointer-events:none}
@media (pointer:fine) and (max-width:640px){#pg-run{top:auto;bottom:210px}}
` + MAP_CSS + HOP_CSS;

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
/** Write a text only when it is another one (the run box is written every frame). */
const put = (node, text) => { if (node.textContent !== text) node.textContent = text; };

export function attachPlayground(ctx) {
  const { scene, roads, world, ground, camera, race, get, act = {}, geography = { world, roads } } = ctx;
  let storage = null;
  try { storage = globalThis.localStorage; } catch { /* private window */ }
  const bests = createBests(storage);
  const listeners = new Set();
  const emit = (e) => { for (const fn of listeners) { try { fn(e); } catch (err) { console.warn('playground listener', err); } } };

  // ------------------------------------------------------------ the challenges
  let trucks = null;
  try { trucks = createStuntCourse(ground).trucks; } catch { /* no ramp trucks: their jumps are left out */ }
  const list = [];
  for (const c of ALL_CHALLENGES) {
    try {
      const r = resolveChallenge(c, { trucks, roads, world, ground });
      if (!r) continue;
      list.push(r);
    } catch (error) { console.warn('Playground: ' + c.id + ' left out', error); }
  }
  const byId = new Map(list.map((c) => [c.id, c]));
  // (the missions: they start and run by themselves, missions/index.js; the map shows them with the rest)
  const missions = () => globalThis.__fogMissions ?? null, noPlaces = Object.freeze([]);
  const missionPlaces = () => missions()?.places?.() ?? noPlaces;
  const thingOf = (id) => byId.get(id) ?? missionPlaces().find((p) => p.id === id) ?? null;
  const view = createPlaygroundView(scene, ground);
  for (const c of list) view.addMarker(c);

  // ------------------------------------------------------------ the layer
  document.head.append(el('style', { id: 'pg-css', textContent: CSS }));
  const layer = el('div', { id: 'pg-layer' });
  document.body.append(layer);
  // The run box is built once, and only its words change. (Its Stop button was made anew with each frame: a press ends on
  // another button than it began on, so neither a mouse nor a finger on an iPhone could stop a run.)
  const box = { clock: el('div', { className: 'clock' }), lines: el('div', { className: 'lines' }),
    gauge: el('div', { className: 'meter', hidden: true }), gaugeName: el('span'), gaugeBar: el('i'), bar: el('i'), stop: el('button', { className: 'quit' }) };
  box.gauge.append(box.gaugeName, el('div', { className: 'mbar' }, box.gaugeBar));
  // (the offer too: a press must end on the button that it began on)
  const line = { icon: el('canvas', { width: 96, height: 96 }), name: el('b'), goal: el('small'), key: el('em') };
  const offer = el('button', { id: 'pg-offer', type: 'button', hidden: true, className: 'lp-tap' }, line.icon, el('span', {}, line.name, line.goal), line.key);
  offer.onclick = () => { if (phase === 'intro' && current) begin(current.id); };
  box.stop.append('Stop', el('kbd', { textContent: 'X' }));
  box.stop.onclick = () => quit();
  const runBox = el('div', { id: 'pg-run', hidden: true }, box.clock, box.lines, box.gauge, el('div', { className: 'bar' }, box.bar), box.stop);
  const arrow = el('div', { id: 'pg-arrow', hidden: true });
  arrow.innerHTML = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 4 L54 46 L32 36 L10 46 Z" fill="#ffd36b" stroke="#16272b" stroke-width="3" stroke-linejoin="round"/></svg><div class="lab"><span></span></div>';
  const turnSign = el('i'), turnText = el('span'), turnPlace = el('small');
  const turnBox = el('div', { id: 'pg-turn', hidden: true, role: 'status', ariaLive: 'polite' }, turnSign, el('div', {}, turnText, turnPlace));
  const countNo = el('b'), countTask = el('small'), count = el('div', { id: 'pg-count', hidden: true }, countNo, countTask);
  const toastBox = el('div', { id: 'pg-toast', role: 'status' });
  // (the small map of the drive, and the card under it: the button lies over them; without them, on a test page, in the layer)
  const navcard = document.getElementById('navcard');
  const openBtn = el('button', { id: 'pg-open', type: 'button', title: 'Open the city map', ariaLabel: 'Open the city map', ariaKeyShortcuts: 'M L' });
  openBtn.innerHTML = '<span>' + MAP_SVG + '<kbd>M</kbd><b>Map</b></span>';
  const mini = el('canvas', { id: 'pg-mini' });
  const wayBtn = el('button', { id: 'pg-way', type: 'button', hidden: true, textContent: '\u00d7', title: 'Clear the waypoint', ariaLabel: 'Clear the waypoint' });
  layer.append(offer, runBox, arrow, turnBox, count, toastBox, mini);
  (navcard ?? layer).append(openBtn);
  (navcard?.querySelector('.navtext') ?? layer).append(wayBtn);
  let card = null, toastUntil = 0;
  const clearCard = () => { card?.remove(); card = null; offer.hidden = true; };
  function toast(text, seconds = 2.2) {
    toastBox.textContent = text; toastBox.style.opacity = '1'; toastUntil = performance.now() + seconds * 1000;
    if (phase === 'run' && countLeft > -0.5) { countLeft = -0.5; count.hidden = true; } // (it takes the place of "GO!")
  }
  /** A card says it all: no note over it. */
  const hush = () => { toastBox.style.opacity = '0'; toastUntil = 0; };

  // ------------------------------------------------------------ the state
  // phase: 'free' (markers out), 'intro' (a marker offers its challenge), 'count' (3, 2, 1), 'run', 'result'
  let phase = 'free', current = null, run = null, runT = 0, countLeft = 0, dismissed = null, lastResult = null, snapAsked = null, lastFrame = performance.now();
  let gone = null; // (has the player driven away from the run? travel.mjs)
  let cameTo = null; // (the challenge that the player's own point stood at when they reached it, until they have left its marker)
  const read = { s: 0, x: 0, z: 0 }; // (how long the result has stood, and where the player was then)
  let part = null; // (the running kind's own drawing, kinds/views.js: there from the countdown to the result)
  const dropPart = () => { try { part?.dispose(); } catch (error) { console.warn('playground view part', error); } part = null; };
  const viewDir = new T.Vector3();

  // (a race on the grid, counting down or running owns the car; its offer and its result card do not)
  const raceBusy = () => Boolean(race?.locked?.());
  const eligible = (g) => !missions()?.live?.() && cardAllowed({ car: g.car, menuOpen: g.menuOpen, mode: g.mode, raceBusy: raceBusy(), fare: g.fare });
  const playerPos = (g) => g.walking ?? g.car;
  const speedOf = (g) => (g.walking ? 0 : Math.abs(g.car?.speed ?? 0));
  const away = (c, me) => Math.hypot(c.start.x - me.x, c.start.z - me.z);

  /** A marker offers its challenge (issue 489): one line at the edge, and Y starts it. It is gone when the car drives past. */
  function showOffer(c, g) {
    phase = 'intro'; current = c; clearCard();
    const k = KINDS[c.kind], ink = line.icon.getContext('2d');
    offer.style.setProperty('--t', k.colour);
    ink.setTransform(1, 0, 0, 1, 0, 0); ink.clearRect(0, 0, 96, 96); ink.translate(48, 48); ink.scale(33, 33);
    ink.fillStyle = ink.strokeStyle = '#12171c'; ink.lineWidth = 0.2; ink.lineCap = 'round';
    k.icon(ink);
    put(line.name, k.label); put(line.goal, k.goal(c, 'card'));
    offer.setAttribute('aria-label', 'Play ' + c.name);
    keepOffer(g);
    offer.hidden = false;
  }
  /** While it stands: the key of what the player holds, and the second line while the car does. */
  function keepOffer(g) {
    put(line.key, withName('Play', 'Y', 'X'));
    const rolls = speedOf(g) > STANDS;
    if (line.goal.hidden !== rolls) line.goal.hidden = rolls;
  }
  /** The player sees the offer now: the only time that its key is its own. (The loops show one thing at a time.) */
  const offered = () => phase === 'intro' && globalThis.__fogLoops?.onScreen?.(offer) !== false;
  /** The quiet minute after a game: only what the player came for offers itself (loops/quiet.mjs). */
  const resting = () => globalThis.__fogLoops?.resting?.() === true;

  function begin(id) {
    const c = byId.get(id);
    if (!c) return false;
    clearCard(); closeMap();
    current = c;
    run = createRun(c, { roads, world, ground, trucks });
    // (a kind that starts from its own line, `placed`: the car is put there, standing)
    if (c.start.heading !== undefined && KINDS[c.kind].placed) {
      act.place({ x: c.start.x, z: c.start.z, heading: c.start.heading }, { keepDriving: c.kind === 'trial' });
    }
    dropPart();
    try { part = createKindView(c, { scene, ground, camera, view, get }); } catch (error) { console.warn('playground view part', error); }
    phase = 'count'; countLeft = RULES.countdown; runT = 0; lastResult = null; gone = createGone();
    const { task, snaps } = KINDS[c.kind];
    put(countTask, snaps ? withName(task(c), 'K', null) : task(c)); countTask.hidden = false;
    // (the 3 shows with the press itself, not a frame later: the phase and the screen agree from the start)
    put(countNo, String(Math.ceil(countLeft))); count.hidden = false;
    runBox.style.setProperty('--k', KINDS[c.kind].colour);
    document.body.classList.toggle('pg-shoot', Boolean(KINDS[c.kind].snaps));
    emit({ type: 'start', id: c.id, kind: c.kind });
    return true;
  }

  function end(out) {
    dropPart();
    runBox.hidden = true; arrow.hidden = true; count.hidden = true;
    const c = current;
    phase = 'result'; clearCard(); hush(); read.s = 0;
    const k = KINDS[c.kind];
    card = el('div', { className: 'pg-card pg-result', role: 'dialog' });
    card.style.setProperty('--k', k.colour);
    card.append(el('div', { className: 'kick', textContent: c.name }));
    const button = (text, name, className, press) => { const b = el('button', { className }, text); if (name) b.append(el('kbd', { textContent: name })); b.onclick = press; return b; };
    const retry = button('Retry', nameOf('Y', 'A'), 'go', () => begin(c.id)), close = button('Drive on', nameOf('X', 'B'), '', () => finishResult());
    if (out.status === 'done') {
      const rec = bests.record(c.id, out.result);
      lastResult = { id: c.id, ...out.result, isNew: rec.isNew, best: rec.best.score };
      card.append(el('div', { className: 'score', textContent: out.result.score.toLocaleString('en-US') }));
      if (out.result.medal) {
        const m = el('div', { className: 'medal' }); m.style.setProperty('--m', MEDAL_COLOUR[out.result.medal]);
        m.append(el('i', { style: `background:${MEDAL_COLOUR[out.result.medal]}` }), out.result.medal);
        card.append(m, el('br'));
      } else card.append(el('div', { className: 'detail', textContent: 'No medal this time' }));
      if (rec.isNew && rec.previous) card.append(el('div', { className: 'newbest', textContent: 'NEW BEST' }));
      card.append(el('div', { className: 'detail', textContent: out.result.detail }),
        el('div', { className: 'best', textContent: rec.isNew ? (rec.previous ? `Last best ${rec.previous.score}` : 'Your first run here') : `Your best ${rec.best.score}` }));
      emit({ type: 'result', id: c.id, kind: c.kind, district: c.district, score: out.result.score, medal: out.result.medal, previousMedal: rec.previous?.medal ?? null, medalUp: rec.medalUp, isNew: rec.isNew });
    } else {
      lastResult = { id: c.id, failed: out.reason };
      const [head, rest] = whyEnded(out.reason);
      card.append(el('h2', { textContent: head }));
      if (rest) card.append(el('div', { className: 'detail', textContent: rest }));
      emit({ type: 'fail', id: c.id, kind: c.kind, reason: out.reason });
    }
    card.append(el('div', { className: 'row' }, retry, close));
    layer.append(card);
    run = null;
  }
  /** The result, or an offer, is put away: that marker offers nothing until the player has left it. */
  function finishResult() { clearCard(); phase = 'free'; dismissed = current?.id ?? null; current = null; }
  /** The run ends at once and costs nothing (issue 491): the player stopped it, drove away, or began something else. */
  function quit() { if (phase === 'run' || phase === 'count') { dismissed = current.id; drop(); } }
  /** What is on ends with no card. */
  function drop() {
    if (phase === 'run' || phase === 'count') emit({ type: 'fail', id: current.id, kind: current.kind, reason: 'left' });
    dropPart(); clearCard();
    runBox.hidden = arrow.hidden = count.hidden = true;
    phase = 'free'; current = null; run = null;
  }

  // ------------------------------------------------------------ the waypoint (set on the map; the arrow points at it)
  const guide = createGoalColumn(scene, ground);
  let navigator = null, waypoint = null, offSince = 0;
  let overFare = null; // (the ride on board when the point was set: the point leads all the same)
  const placeOf = (x, z) => geography.districts?.districts?.find((d) => d.polygons.some(([outer, ...holes]) => pointInPolygon(x, z, outer) && !holes.some((h) => pointInPolygon(x, z, h))))?.name.split('/')[0] ?? null;
  function plot() {
    const me = playerPos(get());
    waypoint.route = me ? navigator.route(me, waypoint) : null;
    waypoint.s = 0; waypoint.i = 1; offSince = 0;
    waypoint.steps = waypoint.place && waypoint.route ? stepsOf(waypoint.route, waypoint.label) : null;
    guide.set(waypoint);
  }
  /** Set the waypoint: `{ id }` a thing to do, `{ place }` a famous place with its turns (directions.mjs), or `{ x, z }` anywhere
   * (it lands on the nearest street). The newest choice leads: a booked pickup ends. */
  function setWaypoint(target) {
    navigator ??= createNavigator(roads);
    const famous = target.place ? placeById(target.place) : null;
    if (target.place && !famous) return null;
    if (famous) target = { x: famous.x, z: famous.z };
    const c = target.id ? thingOf(target.id) : null;
    if (target.id && !c) return null;
    const at = navigator.snap(c ? c.start.x : target.x, c ? c.start.z : target.z, SNAP_M);
    if (!at) { toast('No street there'); return null; }
    const place = placeOf(at.x, at.z);
    autopilotOn = false;
    act.cancelDrive?.();
    act.callOffPickup?.();
    overFare = get().fare?.tripId ?? null;
    // (label: the street alone, for the line on the road; the map says the district too)
    waypoint = { id: c?.id ?? null, x: c ? c.start.x : at.x, z: c ? c.start.z : at.z, name: c ? c.name : [at.edge.name || 'Unnamed street', place].filter(Boolean).join(', '), label: c ? c.name : at.edge.name || place || 'Waypoint' };
    if (famous) Object.assign(waypoint, { place: famous.id, name: famous.name, label: famous.name, line: famous.line });
    plot();
    // (the card under the small map says where and how far, and so does the map while it is open: a toast only where neither shows)
    if (famous && !cityMap.isOpen) toast(`Directions to ${famous.name}` + (waypoint.route ? ` · ${distanceText(waypoint.route.length)}` : ''), 3);
    else if (!cityMap.isOpen && !wayFree(get())) toast(`Waypoint set: ${waypoint.label}` + (waypoint.route ? ` · ${distanceText(waypoint.route.length)}` : ''));
    cityMap.refresh();
    emit({ type: 'waypoint', id: waypoint.id, x: waypoint.x, z: waypoint.z });
    return waypointInfo();
  }
  function clearWaypoint(note = null) {
    if (!waypoint) return;
    act.cancelDrive?.();
    waypoint = null; guide.clear();
    if (note) toast(note);
    cityMap.refresh();
  }
  /** The waypoint leads: not in a run, a mission or a race (they have their own guides), nor against a fare that was taken after it. */
  const wayFree = (g) => phase !== 'count' && phase !== 'run' && (g.mode === 'driver' || Boolean(g.autopilot)) && !raceBusy() && !missions()?.live?.() && !fareLeads(g.fare, overFare);
  const wayLeft = () => (waypoint.route ? Math.max(0, waypoint.route.length - waypoint.s) : null);
  const waypointInfo = () => (waypoint ? { id: waypoint.id, place: waypoint.place ?? null, x: waypoint.x, z: waypoint.z, name: waypoint.name, length: waypoint.route?.length ?? null, left: wayLeft(), off: waypoint.off ?? null } : null);
  /** The next turn of the directions while they lead, or null (a fare, a clicked point, a run: no turns). */
  const turnNow = () => (waypoint?.steps && wayShown ? nextStep(waypoint.steps, waypoint.s) : null);
  function showTurn() {
    const next = phase === 'free' && !cityMap.isOpen && !hop.on ? turnNow() : null;
    turnBox.hidden = !next;
    if (!next) return;
    put(turnSign, next.step.glyph);
    put(turnText, next.text);
    put(turnPlace, `${waypoint.label} · ${distanceText(wayLeft() ?? 0)}`);
  }
  wayBtn.onclick = () => clearWaypoint();

  // ------------------------------------------------------------ the three buttons of a place on the map
  // They work from every state (owner, 2026-12-24: "if I press jump there, it should just allow me to jump to that place"):
  // what holds the player ends first, main.js letGo.
  const hop = createHop({ city: act.city, picture: act.picture });
  const ENDED = { race: 'You left the race', ride: 'Your rider got out', pickup: 'Your pickup is called off' };
  function letGo(how = {}) {
    autopilotOn = false;
    drop(); hush(); closeMap();
    return ENDED[act.letGo?.(how)] ?? null;
  }
  /** Put the car at `at` { x, z, heading? } under the picture; `landed()` once it stands there. False when there is no place for it. */
  function goTo(at, name, line, done = null, landed = null) {
    const move = () => { const there = Boolean(at.heading !== undefined ? act.place(at) : act.travel?.(at.x, at.z)); if (there) landed?.(); return there; };
    const went = hop.go({ name, line, done, move });
    if (!went) toast('No clear street there');
    return went;
  }
  /** The place chosen on the open map is made ready ahead (main.js hopCity.expect), so that the jump there is a short one. */
  let ahead = null;
  function lookAhead() {
    const at = hop.on ? ahead : cityMap.isOpen && waypoint ? jumpTarget(waypoint, waypoint.id ? thingOf(waypoint.id) : null) : null;
    if (at?.x === ahead?.x && at?.z === ahead?.z) return;
    ahead = at && { x: at.x, z: at.z };
    act.city?.expect?.(ahead);
  }
  /** The nearest challenge whose marker a player at `at` has not left, or null. */
  function challengeBy(at) {
    let best = null, bd = RULES.rearm;
    for (const c of list) { const d = Math.hypot(c.start.x - at.x, c.start.z - at.z); if (d < bd) { bd = d; best = c; } }
    return best;
  }
  /** Jump there: the car is put on the street at the waypoint. Returns true when it goes. */
  function jumpToWaypoint() {
    if (!waypoint) { toast('Pick a place first'); return false; }
    if (hop.on) return false;
    const c = waypoint.id ? thingOf(waypoint.id) : null, at = jumpTarget(waypoint, c), { name } = waypoint;
    // (the challenge that was chosen offers itself; one that only starts beside the place waits until the player comes by)
    if (!goTo(at, name, letGo(), null, () => { dismissed = c ? null : challengeBy(playerPos(get()) ?? at)?.id ?? null; })) return false;
    if (!c) clearWaypoint();
    emit({ type: 'jump', id: c?.id ?? null, x: at.x, z: at.z });
    return true;
  }
  /** Start now: the player is taken to the challenge, and it begins once the picture is gone. (A mission does that by itself.) */
  function startFromMap(id) {
    const c = byId.get(id);
    if (hop.on) return false;
    if (!c) { const went = Boolean(missions()?.startAt?.(id)); if (went) { closeMap(); if (waypoint?.id === id) clearWaypoint(); } return went; }
    return goTo(jumpTarget(c.start, c), c.name, letGo(), (went) => { if (went) begin(id); });
  }
  // Drive there (owner, 2026-12-04: "clicking the map could make the car drive itself there"): main.js drives the car like
  // Ride Along to the waypoint; any steering, throttle or brake input takes the wheel back. From a sidewalk, a streetcar or
  // off the streets the car is brought to the nearest street first. Where it can't drive by itself, the purple arrow leads.
  function driveToWaypoint() {
    if (!waypoint) { toast('Pick a place first'); return false; }
    if (hop.on) return false;
    const g = get(), { x, z } = playerPos(g), { name } = waypoint, target = { x: waypoint.x, z: waypoint.z, name };
    const carAway = Boolean(g.walking) || g.riding === 'tram', line = letGo();
    /** Why the car can't, or null: it drives. */
    const drive = () => {
      const why = act.drive ? act.drive(target) : 'no-way';
      autopilotOn = !why;
      toast(autopilotOn ? 'Driving you there' : 'Follow the purple arrow', 3); // (../instruments.js says how to take over)
      return why;
    };
    if (!carAway && drive() !== 'off-street') return true;
    hush();
    return goTo({ x, z }, name, line, (went) => { if (went) drive(); });
  }
  let autopilotOn = false;
  function followAutopilot(g) {
    if (autopilotOn && !g.autopilot) {
      autopilotOn = false;
      if (g.autopilotEnded === 'arrived' && waypoint) clearWaypoint('You have arrived: ' + waypoint.label);
      else if (g.autopilotEnded !== 'arrived') toast('You have the wheel');
    }
  }
  function followWaypoint(g, dt, shown) {
    const me = playerPos(g);
    if (!waypoint || !me) { guide.update(dt, camera.position, false); return; }
    if (!waypoint.route) { if ((offSince += dt) > 2) plot(); guide.update(dt, camera.position, shown); return; }
    const p = progressOn(waypoint.route, me.x, me.z, waypoint.s, 260);
    waypoint.off = p.d;
    if (p.d < 40) { waypoint.s = p.s; waypoint.i = p.i; offSince = 0; }
    // (off the line for a moment: a missed turn, a short cut. A new way is found from where the car is.)
    else if ((offSince += dt) > 1.2) plot();
    guide.update(dt, camera.position, shown);
    const left = Math.hypot(waypoint.x - me.x, waypoint.z - me.z);
    if (!g.autopilot && !hop.on && left < (waypoint.id ? RULES.markerReach : 16)) { cameTo = waypoint.id; clearWaypoint(waypoint.id ? null : 'You have arrived: ' + waypoint.label); }
  }

  // ------------------------------------------------------------ the map (M, L, or the small map)
  const describe = (c) => (c.look ? 'Pays up to $' + c.pay : KINDS[c.kind].goal(c, 'map'));
  const cityMap = createCityMap({
    host: layer, geography, list, more: missionPlaces, kinds: KINDS, districts: ALL_DISTRICTS, landmarks: LANDMARKS, bests, describe,
    player: () => { const g = get(), me = playerPos(g); return me ? { x: me.x, z: me.z, heading: (g.walking ? me : g.car)?.heading ?? 0 } : null; },
    waypoint: () => waypoint,
    pick: (target) => setWaypoint(target),
    clear: () => clearWaypoint('Waypoint cleared'),
    start: (id) => startFromMap(id),
    jump: () => jumpToWaypoint(),
    drive: () => driveToWaypoint(),
    driveState: () => { const g = get(); return g.autopilot ? 'driving' : 'ready'; },
    places: () => placesFrom(playerPos(get())),
    directions: (id) => setWaypoint({ place: id }),
    steps: () => (waypoint?.steps ? stepLines(waypoint.steps) : null),
    closed: () => act.city?.covered?.(false),
  });
  // (one page at a time: the race's course list and the Menu stood over the map's buttons and took their presses)
  const openMap = () => { race?.closeList?.(); act.closeMenu?.(); cityMap.open(); act.city?.covered?.(cityMap.isOpen); }, closeMap = () => cityMap.close();
  openBtn.onclick = () => (cityMap.isOpen ? closeMap() : openMap());

  // ------------------------------------------------------------ keys
  // (Escape closes the map before the game's own Escape, which opens the drive menu, sees it)
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && cityMap.isOpen) { closeMap(); e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  // (the "Where to?" list from the keys: up and down move, Enter asks for directions there; the car under the map does not take them)
  addEventListener('keydown', (e) => {
    if (!cityMap.isOpen || !['ArrowUp', 'ArrowDown', 'Enter'].includes(e.key) || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(e.target?.tagName ?? '')) return;
    e.stopImmediatePropagation(); e.preventDefault();
    if (e.key === 'Enter') { if (!e.repeat) api.padMap({ a: true }); } else api.padMap({ up: e.key === 'ArrowUp', down: e.key === 'ArrowDown' });
  }, true);
  // (with a gun raised X fires: then the button in the run's box ends it)
  const gunOut = () => document.body.classList.contains('gun-out');
  stopKey(() => { quit(); return true; }, () => (phase === 'count' || phase === 'run') && !cityMap.isOpen && !gunOut());
  addEventListener('keydown', (e) => {
    if (e.repeat || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName ?? '')) return;
    const key = e.key.toLowerCase();
    if (key === 'm' || key === 'l') { if (cityMap.isOpen) closeMap(); else if (get().mode !== 'intro' && !hop.on) openMap(); return; }
    if (key === 't' && cityMap.isOpen) { closeMap(); return; } // (T opens the race's course list)
    if (cityMap.isOpen && (key === '+' || key === '=' || key === '-')) { cityMap.zoom(key === '-' ? 1 / 1.5 : 1.5); return; }
    if (key === 'y') { if (phase === 'result' || offered()) begin(current.id); return; }
    if (key === 'x') {
      if (cityMap.isOpen) closeMap();
      else if (phase === 'result' || (offered() && !gunOut())) finishResult(); // (the offer goes by itself too)
      return;
    }
    if (key === 'k' && phase === 'run' && current && KINDS[current.kind].snaps) snapAsked = 'key';
  });

  // ------------------------------------------------------------ the minimap overlay
  let wayShown = false, goalShown = false, liveShown = false;
  function drawMini(g) {
    const map = document.getElementById('map');
    const me = playerPos(g);
    if (!map || map.offsetParent === null || !me) { mini.hidden = true; return; }
    const r = map.getBoundingClientRect();
    mini.hidden = false;
    Object.assign(mini.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    if (mini.width !== map.width || mini.height !== map.height) { mini.width = map.width; mini.height = map.height; }
    drawPins(g, me);
    // (nothing over the "M Map" sign in the map's corner)
    if (openBtn.parentNode === navcard) {
      const tag = openBtn.firstElementChild, k = mini.width / (r.width || 1), w = (tag.offsetWidth + 7) * k, c = mini.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(mini.width - w, 0, w, (tag.offsetHeight + 7) * k);
    }
  }
  function drawPins(g, me) {
    const c = mini.getContext('2d'), w = mini.width, h = mini.height, heading = (g.car ?? me).heading ?? 0;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h);
    c.translate(w * 0.5, h * 0.7); c.scale(1.12, 1.12); c.rotate(-heading);
    const reach = Math.hypot(w, h) / 1.12;
    const pin = (x, z, colour, glyph) => {
      let dx = x - me.x, dz = z - me.z;
      const d = Math.hypot(dx, dz), lim = reach * 0.42;
      if (d > lim) { dx *= lim / d; dz *= lim / d; } // (beyond the edge: held at the edge, pointing the way)
      c.save(); c.translate(dx, dz); c.rotate(heading);
      c.beginPath(); c.arc(0, 0, 7, 0, Math.PI * 2); c.fillStyle = colour; c.fill(); c.lineWidth = 2; c.strokeStyle = '#16272b'; c.stroke();
      c.fillStyle = '#16272b'; c.font = '800 8px system-ui'; c.textAlign = 'center'; c.fillText(glyph, 0, 3);
      c.restore();
    };
    if (phase === 'run' && run?.state.hud.target) { const t = run.state.hud.target; pin(t.x, t.z, '#ffd36b', '•'); return; }
    // (a mission: who is after the player, and where to go, and nothing else)
    if (missions()?.live?.()) { for (const m of missions().marks?.() ?? noPlaces) pin(m.x, m.z, m.colour, m.glyph ?? ''); return; }
    if (waypoint && wayShown) {
      // (the way on the small map: the next stretch of the purple line, then the waypoint itself, held at the edge when far)
      if (waypoint.route) {
        const { points, cum } = waypoint.route;
        c.beginPath(); c.moveTo(0, 0);
        for (let i = Math.max(1, waypoint.i); i < points.length && cum[i - 1] < waypoint.s + 900; i++) c.lineTo(points[i][0] - me.x, points[i][1] - me.z);
        c.lineJoin = c.lineCap = 'round';
        c.strokeStyle = 'rgba(18,12,30,.8)'; c.lineWidth = 9; c.stroke();
        c.strokeStyle = MAP_INK.route; c.lineWidth = 5.5; c.stroke();
      }
      pin(waypoint.x, waypoint.z, MAP_INK.route, '');
    }
    // other drivers online (multiplayer/online-store.mjs): a blue arrow each. One beyond the small map's reach is held at
    // its edge, pointing the way, with the name and how far (owner, 2026-12-29: "I also should still be able to see Natalie")
    const others = onlineDrivers();
    for (const o of others) {
      // (held inside the map's box, below its "M Map" sign, so the arrow is never cut off)
      const dx = o.x - me.x, dz = o.z - me.z, cs = Math.cos(heading), sn = Math.sin(heading);
      const sx = 1.12 * (dx * cs + dz * sn), sy = 1.12 * (-dx * sn + dz * cs), cx = w * 0.5, cy = h * 0.7, m = 14, mx = 46; // (mx: room for the name beside the edge)
      const room = Math.min(sx > 0 ? (w - mx - cx) / sx : sx < 0 ? (mx - cx) / sx : Infinity, sy > 0 ? (h - m - cy) / sy : sy < 0 ? (h * 0.4 - cy) / sy : Infinity);
      const at = edgeHold(dx, dz, Math.min(reach * 0.42, Math.hypot(dx, dz) * Math.min(1, room)));
      c.save(); c.translate(at.x, at.z);
      if (at.held) {
        c.rotate(heading);
        if (others.length <= 6 && o.name) {
          const label = o.name + ' · ' + farLabel(at.d);
          c.font = '700 10px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
          c.lineWidth = 3; c.strokeStyle = 'rgba(10,16,22,.9)'; c.strokeText(label, 0, 17); c.fillStyle = '#c9ecff'; c.fillText(label, 0, 17);
        }
        c.rotate(at.bearing - heading);
      } else c.rotate(o.heading ?? 0);
      c.beginPath(); c.moveTo(0, -8); c.lineTo(5.5, 6); c.lineTo(0, 3); c.lineTo(-5.5, 6); c.closePath();
      c.fillStyle = ONLINE_INK; c.strokeStyle = '#0d1a22'; c.lineWidth = 1.5; c.stroke(); c.fill();
      c.restore();
    }
    const near = list.map((k) => ({ k, d: Math.hypot(k.start.x - me.x, k.start.z - me.z) })).filter((o) => o.d < 600).sort((a, b) => a.d - b.d).slice(0, 6);
    for (const { k } of near) pin(k.start.x, k.start.z, KINDS[k.kind].colour, KINDS[k.kind].glyph);
    // (the missions within reach, bigger and with their icon)
    for (const p of missionPlaces()) {
      const dx = p.start.x - me.x, dz = p.start.z - me.z;
      if (Math.hypot(dx, dz) > reach * 0.45) continue;
      c.save(); c.translate(dx, dz); c.rotate(heading);
      c.beginPath(); c.arc(0, 0, 11, 0, Math.PI * 2); c.fillStyle = p.look.colour; c.fill(); c.lineWidth = 2; c.strokeStyle = '#12171c'; c.stroke();
      c.scale(8, 8); c.fillStyle = '#12171c'; p.look.icon(c);
      c.restore();
    }
  }

  // ------------------------------------------------------------ each frame
  function sample(g, dt) {
    camera.getWorldDirection(viewDir);
    const pose = { x: camera.position.x, z: camera.position.z, fx: viewDir.x, fz: viewDir.z };
    const flat = Math.hypot(pose.fx, pose.fz) || 1;
    pose.fx /= flat; pose.fz /= flat;
    return { t: runT, dt, car: g.car, onFoot: g.walking ? { x: g.walking.x, z: g.walking.z } : null, view: pose };
  }
  /** A kind's gauge under the lines (`hud.meter`, kinds/shared.mjs makeRun): a label and a bar, red from `warn` on. */
  function gauge(m) {
    box.gauge.hidden = !m;
    if (!m) return;
    const v = Math.max(0, Math.min(1, Number(m.value) || 0)), hot = v >= (m.warn ?? 0.75);
    box.gauge.classList.toggle('hot', hot);
    put(box.gaugeName, m.label ?? '');
    box.gaugeBar.style.width = Math.round(v * 100) + '%';
    box.gaugeBar.style.background = m.tone && !hot ? m.tone : '';
  }
  function hud(h, g) {
    runBox.hidden = false;
    put(box.clock, clock(h.clock));
    box.clock.classList.toggle('urgent', !KINDS[current.kind].countsUp && h.clock < 10);
    put(box.lines, h.lines.join('\n'));
    gauge(h.meter);
    box.bar.style.width = Math.round(100 * Math.max(0, Math.min(1, h.progress))) + '%';
    const me = playerPos(g);
    if (h.target && me) {
      arrow.hidden = false;
      // (`aim`: a point ahead along the streets, and `metres` the drive there, when the kind knows the way: a delivery)
      const to = h.target.aim ?? h.target, far = h.target.metres ?? Math.hypot(h.target.x - me.x, h.target.z - me.z);
      const bearing = Math.atan2(to.x - me.x, -(to.z - me.z)), look = Math.atan2(viewDir.x, -viewDir.z);
      arrow.querySelector('svg').style.transform = `rotate(${bearing - look}rad)`;
      put(arrow.querySelector('span'), h.target.way ? h.target.label : `${h.target.label} · ${distanceText(far)}`);
    } else arrow.hidden = true;
  }

  function onEvents(events, g) {
    // (what a run's event shows is the kind's own: notify(event, challenge) -> { toast?, seconds?, album?, emit? })
    for (const e of events) {
      const n = KINDS[current.kind].notify?.(e, current);
      if (!n) continue;
      if (n.toast) toast(n.toast, n.seconds);
      if (n.album) {
        const shot = { ...n.album, source: 'playground', challenge: current.id, at: Date.now() };
        try { globalThis.__fogAlbum?.capture?.(shot); } catch (err) { console.warn('album capture', err); }
      }
      if (n.emit) { const { type, ...rest } = n.emit; emit({ type, id: current.id, kind: current.kind, ...rest }); }
    }
    void g;
  }

  function frame(ms) {
    const dt = Math.min(0.2, Math.max(0, (ms - lastFrame) / 1000));
    lastFrame = ms;
    try { tick(dt); } catch (error) { console.error('playground', error); }
    requestAnimationFrame(frame);
  }
  function tick(dt) {
    const g = get();
    if (performance.now() > toastUntil) toastBox.style.opacity = '0';
    const me = playerPos(g);
    // (a race, the fly view or the intro menu ends a run, and puts its result away)
    if (g.mode !== 'driver' || raceBusy()) { quit(); if (phase === 'result') finishResult(); }
    const live = phase === 'count' || phase === 'run';
    // Keep the windscreen clear. Active targets and the chosen route draw separately.
    const hideMarkers = g.mode === 'intro' || raceBusy() || Boolean(g.autopilot) || Boolean(missions()?.live?.()) ||
      (g.mode !== 'flight' && (g.walking ? g.eyeLevel : g.cameraMode === 'cabin'));
    openBtn.hidden = g.mode === 'intro';
    // (in the air there is no small map: the button stands by itself)
    const home = g.mode === 'flight' || !navcard ? layer : navcard;
    if (openBtn.parentNode !== home) home.append(openBtn);
    if (live !== liveShown) { liveShown = live; document.body.classList.toggle('pg-live', live); }
    hop.frame();
    lookAhead();
    if (phase === 'free' && me && !hop.on && eligible(g)) {
      let best = null, bd = Infinity;
      for (const c of list) { const d = away(c, me); if (d < bd) { bd = d; best = c; } }
      // (an offer put away comes again once the player has left its marker)
      const left = (id) => id && byId.has(id) && away(byId.get(id), me) > RULES.rearm;
      if (left(dismissed)) dismissed = null;
      if (left(cameTo)) cameTo = null;
      if (best && best.id !== dismissed && offersAt({ d: bd, speed: speedOf(g), mine: best.id === waypoint?.id || best.id === cameTo, rest: resting() }, RULES)) showOffer(best, g);
    } else if (phase === 'intro') {
      if (me && eligible(g) && offersAt({ d: away(current, me), speed: speedOf(g), up: true }, RULES)) keepOffer(g);
      else { dismissed = null; phase = 'free'; current = null; clearCard(); }
    } else if (phase === 'result' && me) {
      // (it goes by itself: the driver need not press anything to drive on)
      if (read.s < RESULT.s) { if (!g.menuOpen && !cityMap.isOpen) read.s += dt; read.x = me.x; read.z = me.z; }
      else if (Math.hypot(me.x - read.x, me.z - read.z) > RESULT.m) finishResult();
    } else if (phase === 'count') {
      countLeft -= dt;
      count.hidden = false;
      put(countNo, countLeft > 0 ? String(Math.ceil(countLeft)) : 'GO!');
      if (countLeft <= -0.5) count.hidden = true;
      if (countLeft <= 0 && phase === 'count') { phase = 'run'; runT = 0; countTask.hidden = true; } // (the run box says it from here on)
    } else if (phase === 'run') {
      if (countLeft > -0.5) { countLeft -= dt; if (countLeft <= -0.5) count.hidden = true; }
      runT += dt;
      const s = sample(g, dt);
      if (snapAsked) { s.snap = true; if (snapAsked !== 'key' && snapAsked.x !== undefined) s.view = snapAsked; snapAsked = null; }
      const out = run.step(s);
      onEvents(out.events, g);
      if (out.status !== 'running') end(out);
      else if (gone(me, out.hud.target)) quit();
      else hud(out.hud, g);
    }
    if (phase !== 'run') { runBox.hidden = true; arrow.hidden = true; }
    followAutopilot(g);
    wayShown = Boolean(waypoint) && wayFree(g);
    followWaypoint(g, dt, wayShown);
    wayBtn.hidden = !(waypoint && wayShown) || cityMap.isOpen || phase !== 'free';
    if (waypoint && wayShown && me && phase === 'free' && !cityMap.isOpen) {
      camera.getWorldDirection(viewDir);
      const way = goalDirection(waypoint, me, Math.atan2(viewDir.x, -viewDir.z));
      arrow.hidden = false;
      arrow.classList.add('way');
      turnArrow(arrow.querySelector('svg'), way.bearing);
      put(arrow.querySelector('span'), `${waypoint.label} · ${distanceText(way.metres)}`);
    } else arrow.classList.remove('way');
    if (goalShown !== (goalShown = Boolean(waypoint && wayShown))) document.body.classList.toggle('pg-goal', goalShown);
    showTurn();
    if (phase !== 'count' && phase !== 'run') count.hidden = true;
    if (part && run) { try { part.update(run.state, dt); } catch (error) { console.warn('playground view part', error); dropPart(); } }
    view.update(dt, camera.position, { active: phase === 'run' || phase === 'count' ? current?.id : null, hidden: hideMarkers, targetAt: phase === 'run' ? run?.state.hud.target : null,
      quiet: phase !== 'run' && phase !== 'count' && (g.fare?.phase === 'pickup' || g.fare?.phase === 'drop') });
    drawMini(g);
  }
  whenThrough(() => requestAnimationFrame(frame)); // (menu-starts/asked.mjs)

  // ------------------------------------------------------------ the shared hooks
  const api = Object.freeze({
    nearest(x, z, n = 1) {
      return list.map((c) => ({ id: c.id, kind: c.kind, name: c.name, district: c.district, x: c.start.x, z: c.start.z, d: Math.hypot(c.start.x - x, c.start.z - z), best: bests.get(c.id)?.score ?? null }))
        .sort((a, b) => a.d - b.d).slice(0, n);
    },
    photoTaken(pose = null) {
      if (phase !== 'run' || !current || !KINDS[current.kind].snaps) return false;
      snapAsked = pose && pose.x !== undefined ? { x: pose.x, z: pose.z, fx: pose.fx, fz: pose.fz } : 'album';
      return true;
    },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /** The kind of the run under way ('drift', 'trial', ...), or null: control-hints/ teaches its button while a drift zone runs. */
    running: () => (phase === 'run' && current ? current.kind : null),
    /** main.js's menu pad: new presses of A, B and X (driving: pad-buttons.mjs drivesOn). True when they were for a challenge alone (pad.mjs). */
    padCard({ a = false, b = false, x = false, driving = false } = {}) {
      const press = cardPad({ a, b, driving }), what = current && cardPadAction(phase, { a: press.start, b: press.close, x });
      if (!what || (phase === 'intro' && !offered())) return false;
      if (what === 'start') begin(current.id); else if (what === 'leave') { const on = current; holdToStop(quit, () => current === on && (phase === 'count' || phase === 'run')); } else finishResult();
      return x || press.taken;
    },
    // (tests and pictures)
    list: () => list.map((c) => ({ id: c.id, kind: c.kind, name: c.name, district: c.district, start: { ...c.start }, crest: c.crest, gate: c.gate, par: c.par ?? null, course: c.course ? { length: c.course.length, start: c.course.start, finish: c.course.finish } : null })),
    start: (id) => begin(id),
    stop: () => quit(),
    openMap, closeMap,
    /** Set the waypoint to a thing to do (`{ id }`) or to a point (`{ x, z }`); the purple arrow points there. */
    setWaypoint: (target) => setWaypoint(target),
    clearWaypoint: () => clearWaypoint(),
    waypoint: () => waypointInfo(),
    /** The waypoint while it leads the player, for the card under the small map: { label, metres, bearing (rad, + right of where the player faces) }, or null; a straight line, as the arrow. */
    goal() {
      if (!waypoint || !wayShown) return null;
      const me = playerPos(get());
      return { label: waypoint.label, ...goalDirection(waypoint, me) };
    },
    /** Directions to a famous place (directions.mjs PLACES): the waypoint and its turns. Returns the waypoint, or null. */
    directionsTo: (id) => setWaypoint({ place: id }),
    places: () => PLACES.map((p) => ({ id: p.id, name: p.name, x: p.x, z: p.z })),
    /** The city map, open on its "Where to?" list, the nearest place chosen (the controller's way in: the Menu's "Directions to a sight"). */
    whereTo() { if (!cityMap.isOpen) openMap(); cityMap.places(0); return cityMap.isOpen; },
    /** The controller while the map is open: up and down move in the "Where to?" list, A asks for directions there and closes it. */
    padMap({ up = false, down = false, a = false } = {}) {
      if (!cityMap.isOpen) return false;
      if (up || down) cityMap.places(down ? 1 : -1);
      if (a) { const id = cityMap.placeChosen(); if (id) { setWaypoint({ place: id }); closeMap(); } }
      return up || down || a;
    },
    directions() {
      if (!waypoint?.steps) return null;
      const next = turnNow();
      return { place: waypoint.place, next: next && { text: next.text, metres: next.metres, glyph: next.step.glyph }, shown: !turnBox.hidden, s: waypoint.s, steps: stepLines(waypoint.steps) };
    },
    // The three buttons of a place on the map, from any state: each closes the map, ends what holds the player, and is true when it goes.
    jumpToWaypoint: () => jumpToWaypoint(),
    driveToWaypoint: () => driveToWaypoint(),
    startFromMap: (id) => startFromMap(id),
    /** A picture covers a change of place now (./hop.js). */
    hopping: () => hop.on,
    /** Put the player at { x, z, heading } under the picture, from any state; done(went) runs when it is gone. False when it can't be. */
    travel: (at, name, done = null) => (hop.on ? false : goTo(at, name, letGo(), done)),
    /** What holds the player ends, as for the map's buttons: a run, a card, a ride, a race (main.js letGo). */
    letGo: (how) => { letGo(how); },
    map: () => ({ ...cityMap.info(), project: cityMap.project, look: cityMap.look }),
    /** A layer on the city map from outside the Playground (the loops' map layer, waterfront/loops-map; map.js addLayer). */
    addMapLayer: (layer) => cityMap.addLayer(layer),
    /** Open the map on a place: { id } (a challenge), { x, z, k? } or { box: [x0, z0, x1, z1] }. */
    showOnMap(at) { const c = at?.id ? byId.get(at.id) : null; cityMap.focus(c ? { x: c.start.x, z: c.start.z, k: 0.6 } : at); if (!cityMap.isOpen) openMap(); return cityMap.isOpen; },
    route: (id, s) => { const c = byId.get(id); return c?.course ? c.course.route.at(s) : null; },
    /** The phase ('free', 'intro', 'count', 'run' or 'result') and the challenge now, building nothing (the loops read them every frame). */
    phase: () => phase,
    // Trial controls take effect on the same frame as the clock, including on Retry.
    // Other challenges can have a rolling start or their own false-start rule.
    holdsTrialStart: () => phase === 'count' && current?.kind === 'trial' && !raceBusy(),
    currentId: () => current?.id ?? null,
    /** The city map is open (it covers the HUD: the loops' notes wait meanwhile). */
    mapOpen: () => cityMap.isOpen,
    state: () => ({ phase, id: current?.id ?? null, t: runT, hud: run?.state.hud ?? null, last: lastResult, bests: bests.all(), view: view.info(), dismissed, waypoint: waypointInfo(), guide: guide.info(), mapOpen: cityMap.isOpen }),
  });
  globalThis.__fogPlayground = api;
  return api;
}
