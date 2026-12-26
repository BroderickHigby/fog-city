// waterfront/mixer: All Fleeced Up, light stealth on foot (a wave 5 loop module: waterfront/loops attaches it; see
// loops/index.js for the contract).
//
// An investor mixer stands on the Great Meadow at Fort Mason in the evening fog: a bar tent, a coffee cart, a photo
// wall, hedges, high-top tables (props.js) and a dozen guests in fleece vests who would love to pick your brain
// (guests.mjs, drawn by crowd.js). The player parks on Laguna St (or anywhere within 160 m), walks in to the bar and
// starts a run there (the card's Start, the key Y (Z does it too), or the controller's A). A call starts in a minute or two (rules.mjs
// clockFor: the walk to the cab at the game's walking pace and some 35 s to spare): get back into the cab before it
// does without being cornered. Guests see 60 degrees ahead, as far as the
// weather lets them (fog 6 m, dusk and night 9 m, clear 14 m), half as far while they talk; tall props hide the player.
// A guest who notices shows "?", then "!" and comes over (three times as fast as the player walks, a little slower
// than they run); running is loud and turns heads. Cornered, the player stands still for one pitch, about three seconds (their
// walking keys are taken for those; on a touch screen the pitch covers the walking controls), and the guest leaves happy.
// A third corner ends the run.
//
// To see: a column of light over the bar before a run, and over the player's own car during it. To read: one or two words
// on the card ("Unseen", "Hide!", "Run!") beside the clock; no notes during a run.
//
//   place.mjs   the venue on the real city      guests.mjs  the guests' sim       rules.mjs   clock, sight, pay
//   lines.mjs   names, roles, pitches, barks    look.mjs    the view's pure part  record.mjs  'fog-city-mixer.v1'
//   props.js    the venue's meshes              crowd.js    the guests on screen  card.js     the HUD card (left, 21)
//   layer.js    the vest on the city map        page.js     the Career page (order 76)
//
// Nothing runs while the player is far: the views load when the camera first comes within LOAD_M; the guests appear
// when the player is on foot within SPAWN_M of the bar and go when they are DROP_M away with no run on.
// A run ends without a word when the player lets it go (the × on the card, the key X, the controller's X held down), walks off (past
// their cab), gets into another car, or a race, a Playground run or card, the menu, photo mode or a fare shift's result
// card starts. Any other end pays its line ('mixer:<serial>') and emits the 'mixer' event { id, title, escaped, cornered,
// seconds, cents, xp } and spotted, unseen, clean, how, clock, weather, first: career/ gives the XP from it.
import { money } from '../loops/ui.js';
import { holdToStop, stopKey } from '../loops/hold-stop.js';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { BAR, PARK, PROPS, TENT } from './place.mjs';
import { CAB_MAX_M, STEP_TICKS, TICKS_PER_S, clockText } from './rules.mjs';
import { GUEST_R, createMixer, endRun, guestView, partyAgain, runInfo, startRun, stepMixer, warmUp } from './guests.mjs';
import { createRecord } from './record.mjs';
import { createCard } from './card.js';
import { createLayer } from './layer.js';
import { createPage } from './page.js';
import { beamGeometry, createBeam, updateBeam } from '../light-beam.js';

/** Within this of the bar (m), on foot, a run can start. */
export const START_M = 3.5;
/** The guests appear when the player is on foot this near the bar (m), and go when they are DROP_M away with no run on. */
export const SPAWN_M = 90;
export const DROP_M = 150;
/** The views load when the camera first comes this near (m); the props show within PROPS_M, the guests within GUESTS_M. */
const LOAD_M = 420, PROPS_M = 340, GUESTS_M = 170;
/** The first time the player passes this near (m), a note tells them what is on. */
const NOTE_M = 170;
/** Out of the walker and into the car within this of where they last stood (m): the cab, if it is the run's own. */
const INTO_CAB_M = 9;
/** The end stays on the card this long (s); no new run starts meanwhile. */
const OVER_S = 6;
/** The light columns: their height (m) and colors: the party's blue over the bar, green over the way out. */
const BEAM_M = 60, BAR_TONE = '#c9d8ff', OUT_TONE = '#96f3d1';
/** The record is written at most this often (s) while it has changes; at once after a run starts or ends. */
const WRITE_S = 2;
/** The walker's obstacles (obstacles()): the props and guests within this of the point asked about (m). */
const OBSTACLE_M = 4;
/** The keys that walk; taken while the player is cornered. Escape and every other key always go through. */
const WALK_KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift']);

/** The props as circles for the walker's list ({ x, z, r }): a disc as it is, a box as a row of circles along it. */
function propCircles() {
  const out = [];
  for (const p of PROPS) {
    if (p.shape === 'disc') { out.push(Object.freeze({ x: p.x, z: p.z, r: p.r })); continue; }
    const long = Math.max(p.hu, p.hv), short = Math.min(p.hu, p.hv), r = Math.max(0.22, short * 1.15);
    const [ux, uz] = p.hu >= p.hv ? [Math.cos(p.a), Math.sin(p.a)] : [-Math.sin(p.a), Math.cos(p.a)];
    const span = Math.max(0, long - r), n = span > 0 ? Math.ceil((2 * span) / (r * 1.3)) + 1 : 1;
    for (let i = 0; i < n; i++) { const u = n === 1 ? 0 : -span + (2 * span * i) / (n - 1); out.push(Object.freeze({ x: p.x + ux * u, z: p.z + uz * u, r })); }
  }
  return Object.freeze(out);
}
const CIRCLES = propCircles();

export function attachMixer(ctx) {
  if (!ctx || typeof ctx.get !== 'function') return null;
  const record = createRecord(ctx.storage ?? null);
  const touch = () => Boolean(ctx.touchScreen?.matches);
  const pg = () => globalThis.__fogPlayground ?? null;
  const body = () => globalThis.document?.body ?? null;
  const has = (c) => Boolean(body()?.classList?.contains(c));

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

  // ---------------------------------------------------------------- telling the game
  const note = (n) => { try { ctx.notes?.note?.({ kind: 'mixer', label: 'Mixer', tone: 'blue', glyph: 'V', key: 'mixer', ...n }); } catch { /* the notes are optional */ } };
  const waypoint = () => {
    const set = pg()?.setWaypoint;
    if (typeof set !== 'function') return false;
    try { return Boolean(set({ x: PARK.x, z: PARK.z })); } catch { return false; }
  };

  // ---------------------------------------------------------------- the views (loaded when first near)
  let view = null, viewLoading = false, viewFailed = false, guestsShown = false;
  function loadView() {
    viewLoading = true;
    Promise.all([import('./crowd.js'), import('./props.js')]).then(([c, p]) => {
      const props = p.createProps(ctx.ground);
      ctx.scene?.add(props.group);
      const bytes = async (path) => {
        const r = await fetch(CITY_ASSET_ROOT + path);
        if (!r.ok) throw new Error(path + ' ' + r.status);
        return new Uint8Array(await r.arrayBuffer());
      };
      const crowd = c.createCrowd({ bytes, ground: ctx.ground, shadows: Boolean(ctx.renderer?.shadowMap?.enabled) });
      ctx.scene?.add(crowd.group);
      const column = beamGeometry(BEAM_M), lights = { bar: createBeam(column, BAR_TONE), out: createBeam(column, OUT_TONE) };
      for (const [name, beam] of Object.entries(lights)) { beam.name = 'Mixer light ' + name; beam.visible = false; ctx.scene?.add(beam); }
      lights.bar.position.set(BAR.x, Number(ctx.ground?.(BAR.x, BAR.z)) || 0, BAR.z);
      view = { props, crowd, lights };
      if (party) crowd.party(party, partySerial);
      // (the guests' lawn lattice and route nodes, made now, between frames, not in the first frame of a party)
      setTimeout(() => { try { warmUp(); } catch (error) { console.warn('[mixer] warm-up', error); } }, 0);
    }).catch((error) => { console.warn('[mixer] view', error); viewFailed = true; });
  }

  // ---------------------------------------------------------------- the party and the run
  let party = null, partySerial = 0, acc = 0, t = 0, meta = null, last = null, overUntil = 0, lastWalk = null, atBar = false, offer = null;
  const walkAt = { x: 0, z: 0 };
  const counts = { parties: 0, runs: 0, steps: 0 };
  function newParty(g) {
    partySerial++;
    counts.parties++;
    const seed = ((record.totals().runs + 1) * 7919 + ((g.simTick ?? 0) | 0) * 31 + partySerial) | 0;
    party = createMixer({ seed, weather: g.weather ?? 'clear', cab: g.car ? { x: g.car.x, z: g.car.z } : null });
    acc = 0;
    view?.crowd.party(party, partySerial);
  }
  function dropParty() {
    party = null; meta = null; acc = 0;
    if (guestsShown) { view?.crowd.hide(); guestsShown = false; }
  }

  function begin(g) {
    if (!party || party.phase === 'run') return null;
    if (party.phase === 'over') partyAgain(party);
    const car = g.car;
    if (!car) return null;
    const b = record.begin();
    record.flush();
    book();
    const cab = { x: car.x, z: car.z }, dCab = Math.hypot(cab.x - BAR.x, cab.z - BAR.z);
    if (!startRun(party, { serial: b.serial, cab, weather: g.weather ?? party.weather })) return null;
    counts.runs++;
    meta = { first: b.first, dCab, leaveM: Math.max(120, dCab + 40), weather: party.weather };
    last = null; overUntil = 0;
    // (the card has the clock and the light stands over the car: no note)
    return party.run;
  }

  /** How it ended, in a few words: what a guest got in through the car's window at the last moment, or the run's own line. */
  const endWords = (r) => (r.parting ? '\u201c' + r.parting.line + '\u201d' : r.line);
  /** The run's end (the sim's or the player's): judged once, paid, told. */
  function judge(r) {
    if (!r) return;
    // (one that the player let go is over without a word)
    const told = r.how !== 'left';
    last = { ...r, weather: meta?.weather ?? party?.weather ?? null };
    overUntil = told ? t + OVER_S : 0;
    if (!record.judged(r)) return;
    record.flush();
    book();
    if (!told) return;
    try {
      ctx.emit?.('mixer', { id: r.id, title: r.title, escaped: r.escaped, cornered: r.cornered, seconds: r.seconds, cents: r.cents, xp: r.xp,
        spotted: r.spotted, unseen: r.unseen, clean: r.clean, how: r.how, clock: r.clock, weather: last.weather, first: Boolean(meta?.first) });
    } catch (error) { console.warn('[mixer] event', error); }
    layer.touch();
    // (the card says it for a few seconds; a note does only while the card is not on the screen)
    if (!ctx.hud?.shows?.(card.node, 'over')) note({ key: 'mixer-end', title: (r.escaped ? 'You got out' : r.how === 'late' ? 'The call started' : endWords(r)) + (r.cents > 0 ? ' \u00b7 +' + money(r.cents) : ''), priority: r.escaped ? 1 : 0, ms: 5000, tone: r.escaped ? 'mint' : 'coral' });
  }
  function finish(how) {
    if (party?.phase !== 'run') return false;
    judge(endRun(party, how));
    return true;
  }
  /** The player lets go of the run: the ×, the key X, the controller's X held down. */
  const leave = () => finish('left');

  /** (what happens in a run shows on the card and in the crowd; only its end is told) */
  function onEvent(e) {
    if (e.type === 'end') judge(party?.result ?? null);
  }

  /** What the key (and the card's button, and the pad) does now: start a run at the bar. */
  function act() {
    const g = ctx.get?.() ?? {};
    if (!offer || offer !== 'offer' || t < overUntil) return false;
    return Boolean(begin(g));
  }

  // ---------------------------------------------------------------- keys: Y starts, X ends; while cornered the walking keys wait
  let holding = false;
  const heldKeys = new Set();
  const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName ?? '') || Boolean(e.target?.isContentEditable);
  function onKey(e) {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || typing(e)) return;
    const key = String(e.key).toLowerCase();
    if ((key === 'y' || key === 'z') && take()) e.preventDefault();
  }
  /** One press takes the offer that the player sees, and one lets go of the run. */
  const take = () => ctx.hud?.onScreen?.(card.node) !== false && act();
  const letGo = () => !ctx.state?.().hold && Boolean(leave());
  /** The controller (loops/index.js): X takes the offer, and held down it lets go of the run (loops/hold.mjs). */
  const inRun = () => party?.phase === 'run' && !ctx.state?.().hold;
  const padCard = ({ x = false } = {}) => x && (take() || (inRun() && holdToStop(letGo, inRun)));
  /** (capture phase, before the game sees a key) Keeps count of the walking keys held; takes only those, only while cornered. */
  function onWalkKey(e) {
    const k = String(e.key ?? '').toLowerCase();
    if (!WALK_KEYS.has(k)) return;
    if (e.type === 'keyup') { heldKeys.delete(k); return; }
    if (e.isTrusted !== false) heldKeys.add(k);
    if (!holding || typing(e)) return;
    e.stopPropagation();
    e.preventDefault();
  }
  /** The walker stops at once: the game hears every walking key held let go (it walks again on the next press). */
  function releaseWalkKeys() {
    for (const k of [...heldKeys]) {
      try { globalThis.dispatchEvent(new KeyboardEvent('keyup', { key: k })); } catch { /* an old browser: the walker stops on its own key up */ }
    }
  }
  globalThis.addEventListener?.('keydown', onKey);
  stopKey(letGo, () => party?.phase === 'run' && !has('gun-out')); // (a raised gun has X)
  globalThis.addEventListener?.('keydown', onWalkKey, true);
  globalThis.addEventListener?.('keyup', onWalkKey, true);

  // ---------------------------------------------------------------- the card, the page, the map
  const card = createCard({ act, leave });
  ctx.hud?.slot?.('left', card.node, { order: 21 });
  const page = createPage({ record, go: waypoint });
  const layer = createLayer({ done: () => record.totals().escapes > 0, best: () => record.totals().best, touch });
  let layerAdded = false, nextTry = 0;

  let wrote = 0;
  const leaving = () => { if (record.dirty()) record.flush(); };
  globalThis.addEventListener?.('pagehide', leaving);
  globalThis.document?.addEventListener?.('visibilitychange', () => { if (globalThis.document.hidden) leaving(); });

  const cardView = { state: 'offer', touch: false, left: 0, status: 'unseen', cornersLeft: 3, pitch: null, line: '', cents: 0, paid: false };
  const pitchView = { line: '', share: 0 };
  const perf = { step: 0, steps: 0 };

  // ---------------------------------------------------------------- the frame
  function frame(f) {
    t = f.t;
    if (!layerAdded && f.t >= nextTry) {
      nextTry = f.t + 2;
      try { const add = pg()?.addMapLayer; if (typeof add === 'function') { add(layer); layerAdded = true; } } catch (error) { console.warn('[mixer] map layer', error); layerAdded = true; }
    }
    const g = f.g ?? {}, st = f.state ?? {}, w = g.walking ?? null;
    const px = w ? w.x : g.car?.x, pz = w ? w.z : g.car?.z;
    const dBar = Number.isFinite(px) && Number.isFinite(pz) ? Math.hypot(px - BAR.x, pz - BAR.z) : Infinity;
    const cam = ctx.camera?.position ?? null;
    const dCam = cam ? Math.hypot(cam.x - BAR.x, cam.z - BAR.z) : dBar;
    // (what ends a run, and keeps one from starting: a race, a Playground run or card, the menu, the start screen,
    // photo mode, a fare shift's result card; the city map only hides the card)
    const stops = Boolean(st.racing || st.run || st.card || st.menu || st.intro || has('album-photo') || has('sticky-shift-card'));

    // the views: once the whole city is in (on the staged start the ground outside the start area reads 0 until then)
    if (!view && !viewLoading && !viewFailed && Math.min(dCam, dBar) < LOAD_M && !ctx.world?.startArea) loadView();
    if (view) view.props.group.visible = dCam < PROPS_M;

    // (a rider who waits in the car comes first: no party until they are dropped off)
    const rider = st.fare === 'drop';

    // the first time near: what is on here
    if (!record.told('near') && dBar < NOTE_M && !st.hold && !st.calm && !st.rest && !stops && !rider) {
      record.tell('near');
      note({ key: 'mixer-near', title: 'Investor party: walk in', priority: 0, ms: 5000 });
    }

    // the run, ended by the player: into the cab (out!), into another car, off past the cab, or something else starting
    if (party?.phase === 'run') {
      if (stops) finish('left');
      else if (!w) {
        const car = g.car, cab = party.run.cab;
        const intoCab = !g.riding && car && lastWalk && Math.hypot(car.x - lastWalk.x, car.z - lastWalk.z) < INTO_CAB_M && Math.hypot(car.x - cab.x, car.z - cab.z) < 25;
        finish(intoCab ? 'escaped' : 'left');
      } else if (dBar > (meta?.leaveM ?? DROP_M)) finish('left');
    }
    // the party: the guests appear on foot near the bar, and go when the player is far with no run on (or a race or a
    // Playground run takes them elsewhere; the menu or a photo only pauses the party)
    if (!party && w && dBar < SPAWN_M && !stops) newParty(g);
    if (party && party.phase !== 'run' && (dBar > DROP_M || st.racing || st.run)) dropParty();

    // the sim, in 10 Hz steps of the game's own ticks (a paused game steps nothing; the views ease between steps)
    let stepped = false;
    if (party) {
      const t0 = performance.now();
      acc = Math.min(acc + Math.max(0, f.ticks | 0), STEP_TICKS * 20);
      const p = w ? { x: w.x, z: w.z, speed: Math.abs(Number(w.speed) || 0), on: true } : { x: px ?? BAR.x, z: pz ?? BAR.z, speed: 0, on: false };
      while (party && acc >= STEP_TICKS) {
        view?.crowd.keep(party);
        const out = stepMixer(party, p);
        acc -= STEP_TICKS; stepped = true; counts.steps++;
        for (const e of out) onEvent(e);
      }
      if (stepped && view && party) view.crowd.stepped(party);
      if (stepped) { perf.steps++; perf.step += (performance.now() - t0 - perf.step) * 0.1; }
    }
    // the guests on screen
    if (view && party && dCam < GUESTS_M) { view.crowd.frame(party, acc / STEP_TICKS, f.dt, ctx.camera, touch()); guestsShown = true; }
    else if (guestsShown) { view?.crowd.hide(); guestsShown = false; }

    // the light: over the bar before a run, over the player's own car during it (never in a race, a fare or a photo)
    if (view) {
      const { bar, out } = view.lights, running = party?.phase === 'run' ? party.run : null;
      if (cam && !running && !stops && !st.calm && !rider && !offer && dCam < LOAD_M) updateBeam(bar, dCam, { opacity: 0.8 });
      else bar.visible = false;
      if (cam && running) {
        const { x, z } = running.cab;
        if (out.position.x !== x || out.position.z !== z) out.position.set(x, Number(ctx.ground?.(x, z)) || 0, z);
        updateBeam(out, Math.hypot(cam.x - x, cam.z - z), { opacity: 0.9 });
      } else out.visible = false;
    }

    // cornered: the walking keys wait (and the ones held let go at once)
    const nowHolding = Boolean(party?.phase === 'run' && party.corner);
    if (nowHolding && !holding) releaseWalkKeys();
    holding = nowHolding;

    // the offer at the bar
    atBar = Boolean(w && party && party.phase !== 'run' && Math.hypot(w.x - BAR.x, w.z - BAR.z) <= START_M && !st.hold && !stops);
    const dCab = g.car ? Math.hypot(g.car.x - BAR.x, g.car.z - BAR.z) : Infinity;
    offer = atBar && !rider && t >= overUntil ? (dCab <= CAB_MAX_M && !g.riding ? 'offer' : 'far') : null;

    // the card
    cardView.touch = touch();
    if (party?.phase === 'run' && !st.hold) {
      const r = runInfo(party);
      cardView.state = 'run'; cardView.left = r.left; cardView.status = r.status === 'cornered' ? 'cornered' : r.status; cardView.cornersLeft = r.cornersLeft;
      if (r.pitch) { pitchView.line = r.pitch.line; pitchView.share = Math.min(1, r.pitch.t / Math.max(0.1, r.pitch.dur)); cardView.pitch = pitchView; }
      else cardView.pitch = null;
      card.frame(cardView);
    } else if (last && t < overUntil && !st.hold) {
      cardView.state = 'over'; cardView.line = endWords(last); cardView.cents = last.cents; cardView.paid = last.cents > 0; cardView.pitch = null;
      card.frame(cardView);
    } else if (offer) {
      cardView.state = offer; cardView.pitch = null;
      card.frame(cardView);
    } else card.frame(null);

    if (w) { walkAt.x = w.x; walkAt.z = w.z; lastWalk = walkAt; } else lastWalk = null;
    if (record.hasOwed()) book();
    if (f.t - wrote >= WRITE_S && record.dirty()) { wrote = f.t; record.flush(); }
  }

  const round = (v, k = 100) => Math.round(v * k) / k;
  return {
    frame,
    padCard,
    /** For tests and pictures: the party, the run, the card, the last end, the record, the views. */
    info: () => ({
      atBar, offer, holding, heldKeys: [...heldKeys],
      phase: party?.phase ?? null, run: party ? runInfo(party) : null, last, totals: record.totals(), owed: record.owed(), card: card.info(),
      view: view ? { props: view.props.info(), crowd: view.crowd.info(), shown: guestsShown, lights: Object.entries(view.lights).filter(([, b]) => b.visible).map(([n]) => n) } : { loading: viewLoading, failed: viewFailed },
      layer: { added: layerAdded, ...layer.info() }, counts: { ...counts }, step: round(perf.step, 1000), ticksPerSecond: TICKS_PER_S,
      place: { bar: BAR, park: PARK, tent: TENT },
    }),
    /**
     * Cornered right now: the player should stand and listen (cheap; for the game's gamepad walk, which the mixer's
     * key capture cannot reach: main.js can zero the stick's walk while this is true).
     */
    holding: () => holding,
    /** Start a run now (the key's start): the run's info, or null (not at the bar, no cab near, a run on, a hold). */
    start() { return act() ? runInfo(party) : null; },
    /** Each guest now: { id, name, on, x, z, h, v, anim, mark, aware, cone, say, mode, kind }. */
    guests() {
      if (!party) return [];
      return party.guests.map((g) => { const v = guestView(party, g); return { id: g.id, name: g.name, kind: g.kind, mode: g.mode, on: v.on, x: round(v.x), z: round(v.z), h: round(v.h, 1000), v: round(v.v), anim: v.anim, mark: v.mark, aware: round(v.aware, 1000), cone: round(v.cone), say: v.say }; });
    },
    /**
     * The mixer's obstacles for the player's walker near `point` ({ x, z }): circles { x, z, r } for the props and the
     * guests within OBSTACLE_M. (The game adds these to the walker's list once the lead wires it: see the report.)
     */
    obstacles(point) {
      const x = Number(point?.x), z = Number(point?.z);
      // (only what is on screen: the props once drawn, the guests while shown; nothing far from the lawn)
      if (!view || !Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x - TENT.x) > 110 || Math.abs(z - TENT.z) > 80) return [];
      const out = [];
      if (view.props.group.visible) for (const c of CIRCLES) if (Math.abs(c.x - x) < OBSTACLE_M + c.r && Math.abs(c.z - z) < OBSTACLE_M + c.r) out.push(c);
      if (party && guestsShown) for (const g of party.guests) if (g.on && Math.abs(g.x - x) < OBSTACLE_M && Math.abs(g.z - z) < OBSTACLE_M) out.push({ x: g.x, z: g.z, r: GUEST_R, person: true });
      return out;
    },
    /** Set the waypoint to where to park (the map, the page). */
    waypoint,
    sections: [{ id: 'mixer', title: 'Mixer', order: 76, badge: page.badge, render: page.render }],
    summary() {
      const s = record.totals();
      return [
        { id: 'mixer-out', label: 'Out of the mixer', value: String(s.escapes), ...(s.runs ? { detail: s.unseen + ' unseen \u00b7 ' + s.caught + ' quick sync' + (s.caught === 1 ? '' : 's') } : {}) },
        { id: 'mixer-best', label: 'Mixer, best time out', value: s.best === null ? '\u2014' : clockText(s.best), ...(s.bestUnseen !== null ? { detail: 'unseen in ' + clockText(s.bestUnseen) } : {}) },
      ];
    },
  };
}
