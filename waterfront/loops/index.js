// The loops: what gives every minute of play a reason. One call from main.js, attachLoops(ctx), made
// after the game is playable (a separate chunk: nothing here is on the way to the first frame).
//
//   career/          the cabbie rank: XP for everything the game already has, a rank chip, the Career panel
//   gigs/            three open goals at a time, each pays cash; a new one takes the place of a finished one
//   flow/            free roam scores: near misses, drifts and air chain into a multiplier that banks as tips
//   streets-driven/  every street driven for the first time counts toward its district and the city
//   relics/          fifty hidden things to find
//   loops-map/       the loops on the city map (L)
//   loop-sounds/     the loops' sounds and gamepad rumble
//   fare-requests/   what a rider asks for on the way          happenings/  things that happen in the city for a few minutes
//   feats/           feats of driving to collect
//   regulars/        riders who come back, with a story told over their rides
//   lost-found/      what riders leave in the cab, and taking it back to them
//   gripman/         a run at the grip of a Powell-Hyde cable car
//   viewers/         coin viewers at the city's lookouts, with a tour guide that is sure of itself
//   angel/           small stakes in the city's startups, paid out (or not) days later
//   cold-chain/      deliveries kept in their temperature band: a sourdough starter, a pallet of hot AI chips
//   mixer/           a foggy investor mixer to slip out of without being cornered
//   missions/        the missions of the city (a getaway, a runaway robotaxi, ...) and the one way all of them start, run and end
//   story/voices.js  the voices that tell the story while the player drives, about one line a minute
//   street-events/   things that happen in the street right ahead of the player, one every 30 to 60 seconds: seen, not read
//   wild/            big wild surprises in one place each (the T. rex of the bison paddock)
//   silly/           small silly things on every street: gnomes, balloons, hot air balloons, the Sasquatch in other woods
//   hud-notes/       the one queue all of them speak through
//
// Each module: attachX(ctx) returns { frame?(f), info?(), summary?(), sections?, padCard?({ a, b, x }), off?() } or null.
//   ctx   = what main.js hands this file (below), plus:
//             notes.note({...})     a short card on the HUD (hud-notes/): news in a few words, never how something works (that
//                                   stands on the module's Career page)
//             notes.drop(key)       that note goes: the player has done what it says, or it is no longer so
//             emit(type, detail), on(fn, types?)   the game's events (game-events.mjs)
//             state()               the state of the last frame (below)
//             hud.slot(name, node, { order })      a place on the driving HUD: 'left', 'right' or 'chips' (hud.js)
//             hud.shows(node, cls?)  is this card on the screen now (or would it be, with the class `cls`)? Each thing is
//                                   told once: on its card, or in a note while the card is not on the screen
//             hud.onScreen(node)    does the player see it at this moment (no note over it)? For what a card says for a
//                                   few seconds: they run only then. A card of something far away in the city makes an
//                                   offer and goes (offer.mjs)
//             hud.offering()        an offer that key Y takes stands on the screen (a challenge, a delivery ...): the key is
//                                   its button's, so nobody else may answer it
//             hud.waiting()         such an offer is there, also while it waits for somebody who talks
//             panel.open(sectionId?), panel.close(), panel.isOpen()   the Career panel (career/ owns it)
//             storage               localStorage, or null in a private window: keep working without it
//             claim(key, owner), release(key, owner), claimed(key)   one module says a thing is its own for now, so the
//                                   others leave it alone. Keys: 'rider:<tripId>' (regulars/ has this rider: no request),
//                                   'street' (a delivery against the clock: no street event), 'street-big' (on the way to a
//                                   happening: only a small one)
//   f     = { dt (s, drawn-frame time, at most 0.1), ticks (sim ticks since the last frame, 60 a second: use these
//             for game timers, so a paused or stepped sim does not run them), t (s since the loops began),
//             g (the game this frame: ctx.get()), state (below) }
//   state = { free      at the wheel in free roam: no race, no Playground run, no fare, no shift, no menu, no autopilot
//             roam      as free, and also on the way to a rider (no rider on board yet): the car is the player's to throw around
//             loose     as roam, and also while a fare shift is on and nobody is on board: something else may start here, and the
//                       rider who waits finds another car (missions/: its ring and its call). Not in the daily shift
//             driving   at the wheel of a car (free roam, a fare or a run), not on foot, not flying
//             racing    a race owns the car (grid, countdown, running), the game's own or one with other online drivers
//             run       the Playground run in progress: { id, kind } or null
//             card      a Playground challenge says how it went, or the list after a race is up (race-end/: it stands where the
//                       left column is)
//             mission   a mission has the screen (missions/): hold, and neither free nor roam. `paid`: its result card is up
//             fare      'pickup' (on the way to a rider) or 'drop' (a rider on board), else null
//             shift     a fare shift or the daily shift is on (their own combo scores the driving)
//             map       the city map (L) is open: it covers the HUD
//             quiet     the ten-minute loop (waterfront/sticky) has the screen: nothing of the loops shows, nothing new
//                       starts, and only the modules in quiet.mjs RUNS_QUIET run their frames; what the notes say
//                       waits for one short note after its results card (free and roam are false)
//             calm      an ordinary fare or shift keeps a calm screen (quiet.mjs isCalm): the modules go on, but the HUD
//                       shows only a slot child marked data-calm="now" (what the rider says, while they say it) and the
//                       notes wait for one short note after the fare. Say nothing now that is stale by then
//             rest      the quiet minute after a game (a race, a fare, a mission, a challenge, a delivery ...): nothing may
//                       offer itself or start by itself. What the player goes to on their own is there (quiet.mjs createRest)
//             rolling   at the wheel, and the car rolls: cards and notes have one line (quiet.mjs createRolling)
//             onFoot, menu, intro, hold (true: nothing new on the HUD now: also while the map is open, and in the quiet) }
//   info()     for tests and pictures; summary() rows for the Career panel: [{ id, label, value, of?, detail? }]
//   padCard    new presses on the controller: X takes the module's offer that is on the screen (hud.onScreen) and ends what the
//              player took up. True when it was the module's (main.js menuPad: the game does nothing else with it then)
//   sections   the module's own pages in the Career panel: [{ id, title, order?, badge?(), render(host) }].
//              render(host) fills the empty host element each time the page is shown and may return a function
//              that is called when the page is left (stop timers there). badge() is a short text beside the
//              title ("2 of 3"), or null. Build with the blocks in ui.js so the pages look alike.
// One frame callback runs every module in order and times it (info().perf, ms). A module that keeps
// throwing is switched off for the session; the game goes on.
//
// main.js ctx: { $, scene, camera, renderer, roads, world, ground(x, z), race, meter, params, storage, menu(open) (the pause menu:
//   open it under a full-screen panel and the game is paused), touchScreen (a MediaQueryList: .matches on a touch device),
//   geography: { world, roads, districts, boundary }, audio() (street audio or null),
//   get(): { mode, car, walking, riding, vehicle, fare, menuOpen, cameraMode, autopilot, vehicles, weather, simTick,
//            tram: null, or on a streetcar or cable car { id, system ('cable' or 'street'), gripman, grip, brake, bells } },
//   cablecars (the Powell-Hyde line, cable-car/index.js: read info(), pose(id), route(); nothing else),
//   floor(x, z) (the drawn road's height), knocks (knockables/knocks.mjs), traffic (traffic.mjs), people(point), standing(point) (all
//   that is within 11 m of a point): street-events/ only,
//   act: { place(pose), travel(x, z), kick(k) (a shove for the car: wild/kick.mjs), jolt(0 to 1) (shakes the view),
//          letGo({ loop }), shot(camera), door(), riderReady(id), boost(dv, most) (missions/ only),
//          outing(stage or null) (a mission's own boat or road: main.js setOuting) } }
// Off with ?loops=off; never on in a trailer shot (?trailer=...).
import { emitGameEvent, onGameEvent, recentGameEvents } from '../game-events.mjs';
import { attachNotes, note, notes } from '../hud-notes/index.js';
import { gameOn, loopState, readPlayground } from './state.mjs';
import { createHeldNotes, createQuiet, createRest, createRolling, isCalm, runsNow } from './quiet.mjs';
import { createHud } from './hud.js';
import { addStyle, PANEL_BLOCKS_CSS } from './ui.js';
import { attachCareer } from '../career/index.js';
import { attachGigs } from '../gigs/index.js';
import { attachFlow } from '../flow/index.js';
import { attachStreets } from '../streets-driven/index.js';
import { attachRelics } from '../relics/index.js';
import { attachLoopsMap } from '../loops-map/index.js';
import { attachLoopSounds } from '../loop-sounds/index.js';
import { attachFareRequests } from '../fare-requests/index.js';
import { attachHappenings } from '../happenings/index.js';
import { attachFeats } from '../feats/index.js';
import { attachRegulars } from '../regulars/index.js';
import { attachLostFound } from '../lost-found/index.js';
import { attachGripman } from '../gripman/index.js';
import { attachViewers } from '../viewers/index.js';
import { attachAngel } from '../angel/index.js';
import { attachColdChain } from '../cold-chain/index.js';
import { attachMixer } from '../mixer/index.js';
import { attachMissions } from '../missions/index.js';
import { attachFinish } from '../finish/index.js';
import { attachStreetEvents } from '../street-events/index.js';
import { attachStoryVoices } from '../story/voices.js';
import { attachWild } from '../wild/index.js';
import { attachSilly } from '../silly/index.js';
import { attachBigTipper } from '../big-tipper/index.js';
import { onlineRace } from '../multiplayer/online-store.mjs';

const MODULES = Object.freeze([
  ['career', attachCareer], ['gigs', attachGigs], ['flow', attachFlow], ['streets', attachStreets], ['relics', attachRelics],
  // (after the five: they read the others' accessors and events)
  ['map', attachLoopsMap],
  ['sounds', attachLoopSounds],
  // (wave 3: a rider's request, the city's happenings, feats)
  ['requests', attachFareRequests], ['happenings', attachHappenings], ['feats', attachFeats],
  // (wave 4: regulars, lost and found, the cable car grip, coin viewers, angel stakes)
  ['regulars', attachRegulars], ['lostfound', attachLostFound], ['bigtip', attachBigTipper], ['gripman', attachGripman], ['viewers', attachViewers], ['angel', attachAngel],
  // (the two activities: cold chain deliveries by car, out of the foggy mixer on foot)
  ['coldchain', attachColdChain], ['mixer', attachMixer],
  // (the missions: before the street's own events, which stop for one)
  ['missions', attachMissions],
  // (the end of a race: the place, the crowd, the confetti)
  ['finish', attachFinish],
  // (the T. rex and its like: they live in the city and are loaded when the player is near)
  ['wild', attachWild], ['silly', attachSilly],
  // (what happens in the street right ahead: last, so that it sees what the others say this frame. Only with `?events=on`, or
  // one kind by its name, until all of them have been played in the whole game)
  ['street', (ctx) => (ctx.params?.get?.('events') ? attachStreetEvents(ctx) : null)],
  // (Dax, his engineer, the radio and the riders tell the story while the player drives)
  ['voices', attachStoryVoices],
]);
/** A module is switched off after this many frames that threw. */
const MAX_FAULTS = 3;
const RUN_PHASES = new Set(['count', 'run']);

/** No obstacles (shared: never written). */
const NONE = Object.freeze([]);
/** The first frames whose costs are kept (startCost()). */
const START_FRAMES = 180;
/**
 * A module's first frame often does its setup (a saved record read, a list begun, a model placed): the modules start
 * in their order, as many in one frame as fit in this many ms of first frames (at least one a frame), so the first
 * frames of all modules never land in one frame together (that frame took 15.7 ms under SwiftShader).
 */
const FIRST_MS = 2;

export function attachLoops(main) {
  const params = main.params ?? new URLSearchParams(globalThis.location?.search ?? '');
  if (params.get('loops') === 'off' || params.has('trailer')) return null;
  const { race, get } = main;
  const playground = () => globalThis.__fogPlayground ?? null;
  let kinds = null; // (challenge id to kind, read once from the Playground's list)
  // The Playground's phase, challenge and map this frame (state.mjs readPlayground: one object, filled again each frame).
  const pg = { phase: null, id: null, map: false };
  let run = null;
  const runNow = () => {
    if (!RUN_PHASES.has(pg.phase) || !pg.id) return (run = null);
    if (run?.id === pg.id) return run;
    try {
      if (!kinds?.has(pg.id)) kinds = new Map(playground().list().map((c) => [c.id, c.kind]));
      return (run = { id: pg.id, kind: kinds.get(pg.id) ?? null });
    } catch { return (run = null); }
  };
  // (a fare shift or the daily shift is on: their own combo scores the driving)
  const shiftOn = () => { const c = document.body.classList; return c.contains('sticky-shift') || c.contains('daily-on'); };
  const quiet = createQuiet(), calm = createQuiet({ is: isCalm }), rest = createRest(), rolling = createRolling();
  const look = (g, dt = 0) => {
    readPlayground(playground(), pg);
    const classes = document.body.classList, missions = globalThis.__fogMissions;
    return loopState(g, { mission: Boolean(missions?.live?.()), paid: missions?.phase?.() === 'result', racing: Boolean(race?.locked?.()) || onlineRace(), run: runNow(), shift: shiftOn(), daily: classes.contains('daily-on'), card: pg.phase === 'result' || globalThis.__fogRaceEnd?.up?.() === true, map: pg.map, quiet: quiet(classes, dt), calm: calm(classes, dt) });
  };
  let state = look(get());
  // (in the quiet and in the calm a module's note waits here, and the wait ends in one note: quiet.mjs)
  const held = createHeldNotes();
  const say = (n) => (state.quiet || state.calm ? held.add(n) : note(n));
  const hud = createHud({ $: main.$, perf: params.has('perf') });
  addStyle('loops-panel-blocks', PANEL_BLOCKS_CSS);
  const mods = [];
  // (the Career panel belongs to career/: the others open it through here, so none of them imports another)
  const careerPanel = () => mods.find((x) => x.id === 'career' && !x.off)?.m.panel ?? null;
  const panel = Object.freeze({
    open: (sectionId = null) => Boolean(careerPanel()?.open?.(sectionId)),
    close: () => { careerPanel()?.close?.(); },
    isOpen: () => Boolean(careerPanel()?.isOpen?.()),
  });
  // (claims: 'rider:<tripId>' and the like; an owner is a module id. A thing claimed by one is left alone by the others.)
  const claims = new Map();
  const claim = (key, owner) => {
    if (typeof key !== 'string' || !key || typeof owner !== 'string' || !owner) return false;
    const had = claims.get(key);
    if (had && had !== owner) return false;
    claims.set(key, owner);
    if (claims.size > 200) claims.delete(claims.keys().next().value);
    return true;
  };
  const release = (key, owner) => { if (claims.get(key) === owner) claims.delete(key); };
  const claimed = (key) => claims.get(key) ?? null;
  const ctx = { ...main, params, storage: main.storage ?? null, notes: { note: say, drop: notes.drop }, emit: emitGameEvent, on: onGameEvent, state: () => state, hud: { slot: hud.slot, shows: hud.shows, onScreen: hud.onScreen, offering: hud.offering, waiting: hud.waiting }, panel,
    claim, release, claimed };

  attachNotes({
    // (one thing at a time: a note waits while somebody talks, while a card has the player's hands, and while the race or a
    // rider says how it went)
    busy: () => state.hold || state.calm || document.body.classList.contains('album-photo') || document.body.classList.contains('finish-show') || document.body.classList.contains('story-end') || Boolean(document.getElementById('sticky-finish-note')) || Boolean(document.getElementById('lively-rating')?.classList.contains('on')) || hud.notesCovered(),
    covered: hud.notesCovered,
    place: (layer) => { layer.dataset.hold = 'keep'; hud.slot('left', layer, { order: 100 }); },
  });

  // The Playground tells its results through its own hook; here they join the game's events.
  try {
    playground()?.on?.((e) => {
      if (e.type === 'result') emitGameEvent('challenge', { id: e.id, kind: e.kind, district: e.district ?? null, score: e.score, medal: e.medal ?? null, previousMedal: e.previousMedal ?? null, medalUp: Boolean(e.medalUp), isNew: Boolean(e.isNew) });
    });
  } catch (error) { console.warn('[loops] playground bridge', error); }

  // (a challenge at its marker offers itself in the same column: playground/index.js)
  const atMarker = document.getElementById('pg-offer');
  if (atMarker) hud.slot('left', atMarker, { order: 18 });

  for (const [id, attach] of MODULES) {
    try {
      const m = attach(ctx);
      if (m) mods.push({ id, m, faults: 0, ms: -1, max: 0, sum: 0, n: 0, off: false, started: false, awake: false });
    } catch (error) { console.warn('[loops] ' + id + ' did not start', error); }
  }

  /** It failed too often. Nothing of it may stay that the rest of the game waits for: what it has begun ends (its own `off()`), and what
   *  it had claimed is free. */
  function switchOff(mod) {
    mod.off = true;
    console.warn('[loops] ' + mod.id + ' is off for this session');
    for (const [key, owner] of claims) if (owner === mod.id) claims.delete(key);
    try { mod.m.off?.(); } catch (error) { console.warn('[loops] ' + mod.id + ' off', error); }
  }

  // The first frames' costs (ms, each module's), kept to find the long frames of the start (startCost()).
  const start = new Float32Array(START_FRAMES * mods.length);
  let startN = 0;
  let last = performance.now(), lastTick = get().simTick ?? 0, t = 0, raced = false;
  function frame(ms) {
    const dt = Math.min(0.1, Math.max(0, (ms - last) / 1000));
    last = ms; t += dt;
    let g;
    try { g = get(); } catch (error) { console.warn('[loops] get', error); requestAnimationFrame(frame); return; }
    const tick = g.simTick ?? lastTick;
    const ticks = Math.max(0, Math.min(600, tick - lastTick));
    lastTick = tick;
    state = look(g, dt);
    // (the quiet minute runs on the game's own time: a paused or stepped game does not run it)
    state.rest = rest(gameOn(state) || hud.playing(), ticks / 60, state.menu || state.map);
    state.rolling = rolling(state.driving ? g.car.speed ?? 0 : null);
    hud.update(state);
    if (held.size() && !state.quiet && !state.calm) note(held.take());
    // (a race takes the screen: the note that is up goes with the street, it would stand on the dark screen before the grid)
    if (state.racing && !raced) notes.dismiss();
    raced = state.racing;
    const f = { dt, ticks, t, g, state };
    const row = startN < START_FRAMES ? startN++ * mods.length : -1;
    let firstMs = 0, firsts = 0;
    for (let k = 0; k < mods.length; k++) {
      const mod = mods[k];
      if (mod.off || !mod.m.frame) continue;
      if (!runsNow(mod.id, state.quiet, mod.awake)) continue;
      // (a module not started yet waits for a frame with room for its first frame: see FIRST_MS)
      if (!mod.started && firsts > 0 && firstMs >= FIRST_MS) continue;
      const first = !mod.started;
      mod.awake = !state.quiet;
      const t0 = performance.now();
      try { mod.m.frame(f); }
      catch (error) {
        console.warn('[loops] ' + mod.id, error);
        if (++mod.faults >= MAX_FAULTS) switchOff(mod);
      }
      const cost = performance.now() - t0;
      if (first) { mod.started = true; firsts++; firstMs += cost; }
      // (the running average starts at the first frame measured, also after resetPerf())
      mod.ms = mod.ms < 0 ? cost : mod.ms + (cost - mod.ms) * 0.05;
      if (cost > mod.max) mod.max = cost;
      mod.sum += cost; mod.n++;
      if (row >= 0) start[row + k] = cost;
    }
    // (after the modules: which one of the cards that came up shows)
    hud.arrange();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  const api = Object.freeze({
    state: () => ({ ...state }),
    /** Is it the quiet minute after a game (state.rest)? For the parts of the game that are no module (playground/). */
    resting: () => state.rest,
    /** Does the player see this card of the left column at this moment? */
    onScreen: hud.onScreen,
    /** An offer with a button of its own stands on the screen: key Y and the controller's X are that button's (hud.js). */
    offering: hud.offering,
    /** One that stands where the player is (a challenge at its marker) is there, also while it waits for somebody who talks: the
     *  controller's X is its button's then too, and does nothing yet. */
    here: hud.here,
    /** main.js's menu pad: new presses of A, B and X. True when a module took them. */
    padCard: (press) => mods.some(({ m, off }) => !off && m.padCard?.(press) === true),
    modules: () => mods.map((x) => x.id),
    module: (id) => mods.find((x) => x.id === id)?.m ?? null,
    /** Every module's summary rows, for the Career panel: [{ module, id, label, value, of?, detail? }]. */
    summary() {
      const rows = [];
      for (const { id, m, off } of mods) {
        if (off || !m.summary) continue;
        try { for (const r of m.summary() ?? []) rows.push({ module: id, ...r }); } catch (error) { console.warn('[loops] summary ' + id, error); }
      }
      return rows;
    },
    /** Every module's pages for the Career panel, in order: [{ module, id, title, order, badge?, render }]. */
    sections() {
      const out = [];
      for (const { id, m, off } of mods) {
        if (off || !m.sections) continue;
        try { for (const sec of (typeof m.sections === 'function' ? m.sections() : m.sections) ?? []) if (sec?.id && sec.render) out.push({ module: id, order: 50, ...sec }); }
        catch (error) { console.warn('[loops] sections ' + id, error); }
      }
      return out.sort((a, b) => a.order - b.order);
    },
    panel,
    /** The HUD notes: note({...}), info(), dismiss(), clear() (for tests and pictures; modules use ctx.notes.note). */
    notes,
    info() {
      const out = { state: { ...state }, hud: hud.info(), perf: {}, events: recentGameEvents(12).map((e) => e.type) };
      let total = 0;
      for (const { id, m, ms, max, sum, n, off, faults } of mods) {
        const avg = Math.max(0, ms);
        out.perf[id] = { ms: +avg.toFixed(3), mean: n ? +(sum / n).toFixed(3) : 0, frames: n, max: +max.toFixed(2), off, faults };
        total += avg;
        try { out[id] = m.info?.() ?? null; } catch (error) { out[id] = { error: String(error) }; }
      }
      out.perf.total = +total.toFixed(3);
      return out;
    },
    /** Start the per-module numbers again (after the load has settled, before a measurement): the worst frame, the mean
     *  since now, and the running average (from the next frame). */
    resetPerf() { for (const mod of mods) { mod.max = 0; mod.sum = 0; mod.n = 0; mod.ms = -1; } },
    /** The first frames (up to START_FRAMES) after the modules attached: their count, the frames whose modules took
     *  `over` ms or more together ({ frame, ms, top: [[id, ms] x3] }), and each module's worst frame there. */
    startCost(over = 2) {
      const n = mods.length, long = [], worst = {};
      for (let i = 0; i < startN; i++) {
        let sum = 0;
        for (let k = 0; k < n; k++) {
          const c = start[i * n + k];
          sum += c;
          if (c > (worst[mods[k].id]?.ms ?? 0)) worst[mods[k].id] = { ms: +c.toFixed(2), frame: i };
        }
        if (sum >= over) {
          const top = mods.map((m, k) => [m.id, +start[i * n + k].toFixed(2)]).sort((a, b) => b[1] - a[1]).slice(0, 3);
          long.push({ frame: i, ms: +sum.toFixed(2), top });
        }
      }
      return { frames: startN, long, worst };
    },
    /** True while a module holds the player still on foot (the mixer, cornered by a guest): main.js then gives the walker
     *  no input from the stick or the touch pad (the keys the module takes itself). Asked once a frame: cheap. */
    holding() {
      for (const { m, off } of mods) {
        if (off || !m.holding) continue;
        try { if (m.holding() === true) return true; } catch { /* a broken module holds nothing */ }
      }
      return false;
    },
    /** What the modules add to the walker's obstacles near `point` ({ x, z }): circles { x, z, r, person? } (the mixer's
     *  props and guests). main.js asks with the walker's other obstacles; an empty list when none is near. */
    footObstacles(point) {
      let out = null;
      for (const { m, off } of mods) {
        if (off || !m.obstacles) continue;
        try {
          const list = m.obstacles(point);
          if (list?.length) (out ??= []).push(...list);
        } catch { /* a broken module adds nothing */ }
      }
      return out ?? NONE;
    },
    /** The claims held now: { key: owner } (tests). */
    claims: () => Object.fromEntries(claims),
    /** The owner of one claim, or null (the game's own parts: sticky/ leaves a regular's rider unnamed). */
    claimed,
  });
  globalThis.__fogLoops = api;
  return api;
}
