// waterfront/viewers: coin viewers at the city's lookouts, with an AI tour guide that is sure of itself (a wave 4
// loop module: waterfront/loops attaches it; see loops/index.js for the contract).
//
// Seven lookouts the player can walk to (places.mjs; checked on the real city in places.spec-node.mjs). At a viewer a
// card offers a look: 25 cents buys a minute (the key Y, the controller's A, or a tap). The player turns the view the game's own way
// (on foot: A and D, a drag, the right stick; C for eye level): the look reads the camera each frame and never takes
// it over. CupolaMind, the guide, names the landmark in the middle of the view, one at a time, and about one name in
// 4 is wrong: the player flags a wrong name within 5 s (the same key again, or the card's Wrong! button). The rules are pure
// (rules.mjs); the record (record.mjs) owes the quarter and the pay until the wallet has them, so a reload pays once.
//
//   places.mjs   the viewers and their landmarks          rules.mjs   the view, the guide, the judge, the pay
//   record.mjs   'fog-city-viewers.v1'                    model.js    the viewer: one mesh, moved to the one in reach
//   card.js      the HUD card (left, order 16)            layer.js    the viewers on the city map
//   page.js      the Viewers page of the Career panel
//
// A look ends after its minute, when every landmark in view was named, or, unpaid and without a word, when the player walks
// off (more than LEAVE_M from the viewer, or into a car) or presses X. A look with fewer than 3 names heard and no wrong one caught pays nothing.
// A paid look pays its line ('viewer:<id>-<serial>') and emits the 'viewer' event { id, place, title, flagged, missed,
// cents, xp } (and score, named, falseFlags, first): career/ gives the XP from it.
import { money } from '../loops/ui.js';
import { holdToStop, stopKey } from '../loops/hold-stop.js';
import { LANDMARKS, VIEWERS, marksOf, viewerById } from './places.mjs';
import {
  DRAW_M, LEAVE_M, REACH_M, TICKS_PER_S, endLine, flagLeft, flagLook, leaveLook, lookResult, prepareSight, secondsLeft, seedOf,
  startLook, stepLook, viewBearing,
} from './rules.mjs';
import { createRecord } from './record.mjs';
import { createCard } from './card.js';
import { createLayer } from './layer.js';
import { createPage } from './page.js';
import { createViewerModel } from './model.js';

/** The record is written at most this often (s) while it has changes; at once after a look starts or ends. */
const WRITE_S = 2;
/** The end stays on the card this long (s); no new look starts meanwhile (a second press of the key is not a new quarter). */
const OVER_S = 6;
/** Coit Tower's telescope stands just past the parapet, and a walker at the parapet is about 1.9 m from it: the reach
 * there is longer. */
const REACH_COIT_M = REACH_M + 1.1;
const DEG = Math.PI / 180;
const DRAW2 = DRAW_M * DRAW_M;

export function attachViewers(ctx) {
  if (!ctx || typeof ctx.get !== 'function') return null;
  const record = createRecord(ctx.storage ?? null);
  const touch = () => Boolean(ctx.touchScreen?.matches);
  const pg = () => globalThis.__fogPlayground ?? null;
  const sights = new Map(VIEWERS.map((v) => [v.id, prepareSight(v, marksOf(v))]));
  const reachOf = (v) => (v.model ? REACH_M : REACH_COIT_M);

  let model = null;
  try { model = createViewerModel(ctx.scene); } catch (error) { console.warn('[viewers] model', error); }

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
  const note = (n) => { try { ctx.notes?.note?.({ kind: 'viewer', label: 'Coin viewer', tone: 'mint', glyph: 'V', key: 'viewers', ...n }); } catch { /* the notes are optional */ } };
  let layer = null, layerAdded = false, nextTry = 0;

  // ---------------------------------------------------------------- the look
  let look = null, viewer = null, over = null, overUntil = 0, last = null, near = null, testBearing = null, bearing = null, t = 0;

  function begin(v) {
    const b = record.begin(v.id);
    if (!b) return null;
    record.flush();
    book();
    const g = ctx.get?.() ?? {};
    look = startLook({ viewer: v, sight: sights.get(v.id), all: LANDMARKS, serial: b.serial, first: b.first, firstEver: b.firstEver,
      seed: seedOf(v.id + ':' + b.serial + ':' + (g.simTick ?? 0)), weather: g.weather ?? 'clear' });
    viewer = v; over = null;
    return look;
  }

  function finish() {
    const r = lookResult(look);
    if (!r) return;
    last = r;
    // (whoever walked away is told nothing)
    const told = r.reason !== 'left';
    over = told ? { place: viewer.place, line: endLine(r), short: r.paid ? r.caught + ' caught \u00b7 ' + r.missed + ' missed' : viewer.place, paid: r.paid, cents: r.cents, xp: r.xp } : null;
    overUntil = told ? t + OVER_S : 0;
    if (record.judged(r)) {
      record.flush();
      book();
      if (r.paid) {
        try {
          ctx.emit?.('viewer', { id: r.id, place: r.viewer, title: viewer.place, flagged: r.caught, missed: r.missed, cents: r.cents, xp: r.xp,
            score: r.score, named: r.named, falseFlags: r.falseFlags, first: r.first });
        } catch (error) { console.warn('[viewers] event', error); }
        layer?.touch();
      }
      // (the card says it for a few seconds; a note does only while the card is not on the screen)
      if (told && !ctx.hud?.shows?.(card.node, 'over')) note({ title: viewer.place + (r.paid ? ' \u00b7 +' + money(r.cents) + ' \u00b7 ' + r.xp + ' XP' : ''), line: endLine(r), priority: r.paid ? 1 : 0, ms: 6500 });
    }
    look = null;
  }

  /** What the key (and the card's button) does now: flag the name just said, or start a look here. */
  function act() {
    const st = ctx.state?.() ?? {};
    if (st.hold) return false;
    if (look) { flagLook(look); return true; }
    if (over && t < overUntil) return false;
    const v = near;
    if (!v) return false;
    return Boolean(begin(v));
  }

  function onKey(e) {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName ?? '') || e.target?.isContentEditable) return;
    const key = String(e.key).toLowerCase();
    if ((key === 'y' || key === 'z') && press()) e.preventDefault();
  }
  globalThis.addEventListener?.('keydown', onKey);
  stopKey(letGo, () => Boolean(look));
  /** What the card's button does, while the player sees it. */
  const press = () => ctx.hud?.onScreen?.(card.node) !== false && act();
  function letGo() {
    if (!look || ctx.state?.().hold) return false;
    leaveLook(look);
    finish();
    return true;
  }
  /** The controller (loops/index.js): X takes the offer, and held down it ends the look (loops/hold.mjs). In the look A is the card's
   *  button: "Wrong!". */
  const padCard = ({ a = false, x = false } = {}) => (look ? (x ? !ctx.state?.().hold && holdToStop(letGo, () => Boolean(look)) : a && press()) : x && press());

  const card = createCard({ act });
  ctx.hud?.slot?.('left', card.node, { order: 16 });
  const page = createPage({ viewers: VIEWERS, marks: marksOf, record, touch, go: (id) => waypoint(id) });
  layer = createLayer({ viewers: VIEWERS, done: (id) => (record.viewer(id)?.paid ?? 0) > 0, learned: (id) => [record.viewer(id)?.learned.length ?? 0, viewerById(id)?.marks.length ?? 0], touch });

  function waypoint(id) {
    const v = viewerById(id), set = pg()?.setWaypoint;
    if (!v || typeof set !== 'function') return false;
    try { return Boolean(set({ x: v.x, z: v.z })); } catch { return false; }
  }

  // ---------------------------------------------------------------- the frame
  let wrote = 0;
  const leaving = () => { if (record.dirty()) record.flush(); };
  globalThis.addEventListener?.('pagehide', leaving);
  globalThis.document?.addEventListener?.('visibilitychange', () => { if (globalThis.document.hidden) leaving(); });

  /** The middle of the view: the camera's forward bearing (its matrix: no allocation), or the test's. */
  function viewNow() {
    if (testBearing !== null) return testBearing;
    const e = ctx.camera?.matrixWorld?.elements;
    return e ? viewBearing(-e[8], -e[10]) : null;
  }

  const groundAt = new Map();
  const view = { state: 'offer', place: '', line: '', short: '', tone: '', seconds: 0, score: 0, caught: 0, flag: 0, cents: 0, xp: 0, paid: false };

  function frame(f) {
    t = f.t;
    if (!layerAdded && f.t >= nextTry) {
      nextTry = f.t + 2;
      try { const add = pg()?.addMapLayer; if (typeof add === 'function') { add(layer); layerAdded = true; } } catch (error) { console.warn('[viewers] map layer', error); layerAdded = true; }
    }
    const g = f.g, st = f.state, w = g?.walking ?? null;
    // the viewer in reach (on foot only)
    near = null;
    if (w && Number.isFinite(w.x) && Number.isFinite(w.z) && !st.hold) {
      for (const v of VIEWERS) { const r = reachOf(v); if (Math.abs(v.x - w.x) <= r && Math.abs(v.z - w.z) <= r && Math.hypot(v.x - w.x, v.z - w.z) <= r) { near = v; break; } }
    }
    if (look && !st.hold) {
      const gone = !w || Math.hypot(viewer.x - w.x, viewer.z - w.z) > LEAVE_M;
      if (gone) leaveLook(look);
      else { bearing = viewNow(); stepLook(look, f.ticks, bearing); }
      if (look.done) finish();
    }
    // the model: at the viewer in reach of the camera (the coit one is the plaza's own)
    if (model) {
      const c = ctx.camera?.position;
      let shown = null;
      if (c) for (const v of VIEWERS) { if (!v.model) continue; const dx = v.x - c.x, dz = v.z - c.z; if (dx * dx + dz * dz < DRAW2) { shown = v; break; } }
      if (shown) {
        let y = groundAt.get(shown.id);
        if (y === undefined) {
          y = Number(ctx.ground?.(shown.x, shown.z)); if (!Number.isFinite(y)) y = 0;
          // (kept only once the whole city is in: on the staged start the ground outside the start area reads 0 until then)
          if (!ctx.world?.startArea) groundAt.set(shown.id, y);
        }
        model.place(shown.x, y, shown.z, look && viewer === shown && bearing !== null ? bearing : shown.facing, shown.id);
      }
      else model.hide();
    }
    // the card
    if (look) {
      view.state = 'look'; view.line = look.line; view.short = look.short; view.tone = look.tone; view.seconds = secondsLeft(look); view.score = look.score; view.caught = look.caught; view.flag = flagLeft(look);
      card.frame(view);
    } else if (over && t < overUntil) {
      view.state = 'over'; view.place = over.place; view.line = over.line; view.short = over.short; view.paid = over.paid; view.cents = over.cents; view.xp = over.xp;
      card.frame(view);
    } else if (near && !st.hold) {
      view.state = 'offer'; view.place = near.place;
      card.frame(view);
    } else card.frame(null);
    if (record.hasOwed()) book();
    if (f.t - wrote >= WRITE_S && record.dirty()) { wrote = f.t; record.flush(); }
  }

  function lookInfo() {
    if (!look) return null;
    return {
      viewer: look.viewer, serial: look.serial, t: look.t, seconds: secondsLeft(look), line: look.line, short: look.short, tone: look.tone, aim: look.aim,
      claim: look.claim ? { id: look.claim.id, said: look.claim.said, wrong: look.claim.wrong, at: look.claim.at } : null,
      named: [...look.named], score: look.score, kept: look.kept, caught: look.caught, missed: look.missed, falseFlags: look.falseFlags, first: look.first,
    };
  }

  return {
    frame,
    padCard,
    /** For tests and pictures: the viewer in reach, the look, the last result, the record, the views. */
    info: () => ({
      viewers: VIEWERS.length, near: near?.id ?? null, look: lookInfo(), last, bearing: bearing === null ? null : +(bearing / DEG).toFixed(1),
      test: testBearing === null ? null : +(testBearing / DEG).toFixed(1), totals: record.totals(), owed: record.owed(), card: card.info(),
      model: model?.info() ?? null, layer: { added: layerAdded, ...layer.info() }, ticksPerSecond: TICKS_PER_S,
    }),
    /** Start a look at viewer `id` (or the one in reach): the look's info, or null (not in reach, not on foot, busy). */
    start(id = null) {
      const v = id ? viewerById(id) : near;
      if (!v || look || v !== near) return null;
      return begin(v) ? lookInfo() : null;
    },
    /** Flag the name just said (the key's flag): what the guide answered, or null. */
    flag() {
      if (!look) return null;
      const said = flagLook(look);
      return said[0] ?? null;
    },
    /** Point the middle of the view at `deg` (compass degrees) for tests; null gives it back to the camera. */
    look(deg) { testBearing = deg === null || deg === undefined ? null : ((deg % 360) + 360) % 360 * DEG; return testBearing; },
    /** The landmarks of a viewer with their bearings (compass degrees) and widths, for tests. */
    sight(id) { return (sights.get(id) ?? []).map((m) => ({ id: m.id, name: m.name, b: +(m.b / DEG).toFixed(2), tol: +(m.tol / DEG).toFixed(2), d: Math.round(m.d) })); },
    /** Set the waypoint to a viewer (the map and the page). */
    waypoint,
    sections: [{ id: 'viewers', title: 'Viewers', order: 70, badge: page.badge, render: page.render }],
    summary() {
      const s = record.totals();
      return [
        { id: 'viewers-learned', label: 'Landmarks learned', value: String(s.learned), ...(s.caught ? { detail: s.caught + ' wrong names caught' } : {}) },
        { id: 'viewers-lookouts', label: 'Lookouts', value: String(s.places), of: VIEWERS.length, ...(s.paid ? { detail: s.paid + ' look' + (s.paid === 1 ? '' : 's') } : {}) },
      ];
    },
  };
}
