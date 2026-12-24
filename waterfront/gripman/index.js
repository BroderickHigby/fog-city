// waterfront/gripman: a run at the grip of a Powell-Hyde cable car (wave 4 loop module; loops/index.js attaches it).
//
//   goals.mjs   what a leg asks, from the built line: the named stops, a bell for every corner, the let-go points
//   run.mjs     the judge: stops, bells, let-gos, hard stops, the clock; the score, medal, pay and XP
//   record.mjs  the record (localStorage 'fog-city-gripman.v1'): serials, best by leg, owed and booked pay lines
//   text.mjs    the words: the card's cues, ClampMind's lines (the line's "autonomous" AI), the notes
//   card.js     the HUD card (left column, order 13) with a lever button on a touch screen
//   page.js     the Cable car page of the Career panel (order 65)
//
// A run starts when the player takes the grip (ctx.get().tram: system 'cable', gripman true) and ends at the turntable
// at the end of that leg (Hyde & Beach outbound, Powell & Market inbound). On a turntable, or within 40 m of the leg's
// start, it is a full run: every goal of the leg, a medal, the full pay. Picked up on the way it scores the goals still
// ahead and pays its share of the leg (no medal): the player chose to start there, and the rest of the leg is still a
// fair test, but only a full leg is comparable for a medal and a best. Under 15 % of the leg it scores nothing. Still at
// the grip on the turntable at the end, the next leg's run begins (a full one). Off the grip before the turntable (got
// off, a menu choice or a race that took the player away, a reset of the line): no pay, a short note.
//
// The pay line is 'grip:<serial>' (the record keeps it owed until the wallet has it: a reload pays it once); the event
// is ctx.emit('grip', { id, title, stops, score, cents, xp, leg, medal, full, letgos, letgoCount, bells, bellCount, hard }), once a
// run, only for a scored run (letgos and bells: the clean ones, of letgoCount and bellCount; hard: hard stops).
//
// Touch: the game takes the grip from the W and S keys only (main.js: foot('w') / foot('s')), so the card's lever
// presses them (a synthetic keydown and keyup on the window; S is held 320 ms, since a quick S tap at rest steps off
// the car). A hook in main.js for a touch grip would let this go (see the report).
import { LEGS, cornerName, legAt, legGoals } from './goals.mjs';
import { createRun, endRun, lateSeconds, nextGoal, result, scoreNow, stepRun } from './run.mjs';
import { PREFIX, createRecord } from './record.mjs';
import { caption, controlsText, cueText, earlyLine, resultLine, resultTitle, scoreLine, tableText } from './text.mjs';
import { createCard } from './card.js';
import { createPage } from './page.js';
import { money } from '../loops/ui.js';

/** Seconds the result of a leg stays on the card; an AI line stays at least SAY_MIN; one more comes after AMBIENT_S. */
const RESULT_S = 8, SAY_MIN = 4, AMBIENT_S = 24, BELL_QUIET = 7;
/** Milliseconds the lever holds its key: W long enough for a sim tick; S past the game's 220 ms tap that steps off. */
const HOLD_MS = { w: 160, s: 320 };
/** Seconds between record writes while it changes (and at every end of a run, and on pagehide). */
const WRITE_S = 5;
const TONE = { gold: 'gold', silver: 'blue', bronze: 'coral' };

export function attachGripman(ctx) {
  const cable = ctx.cablecars;
  let route = null;
  try { route = cable?.route?.() ?? null; } catch { route = null; }
  if (!route?.stops || !route.tables || typeof cable.pose !== 'function') return null; // (no cable car line in this world)
  const goals = { outbound: legGoals(route, 'outbound'), inbound: legGoals(route, 'inbound') };
  const record = createRecord(ctx.storage ?? null);
  const touch = () => Boolean(ctx.touchScreen?.matches);
  const card = createCard({ onLever: () => lever() });
  ctx.hud?.slot?.('left', card.node, { order: 13 });

  let run = null, last = null, shown = null, wrote = 0, now = 0, ended = 0, after = null;
  const voice = { line: '', at: -99, n: 0, kind: '' };

  // ------------------------------------------------------------------ ClampMind's line on the card
  const LOUD = new Set(['letgo', 'letgoLate', 'letgoMissed', 'missedStop', 'served', 'rushed', 'hard', 'late', 'end', 'early', 'letgoAhead', 'stopAhead', 'stopOff', 'rolled', 'start', 'pickup', 'table']);
  function say(kind, vars = {}) {
    if (!LOUD.has(kind) && now - voice.at < (kind === 'bell' || kind === 'missedBell' ? BELL_QUIET : SAY_MIN)) return;
    voice.line = caption(kind, run?.serial ?? 0, voice.n++, vars);
    voice.at = now;
    voice.kind = kind;
  }

  // ------------------------------------------------------------------ the lever (touch)
  let pressing = null;
  const key = (type, k) => { try { globalThis.dispatchEvent?.(new KeyboardEvent(type, { key: k, bubbles: true, cancelable: true })); } catch { /* no keyboard events here */ } };
  function release() {
    if (!pressing) return;
    const p = pressing;
    pressing = null;
    clearTimeout(p.timer);
    key('keyup', p.k);
  }
  /** Take the grip, or let go of it: press W or S for the game. Returns the key pressed, or null. */
  function lever() {
    const tram = ctx.get?.()?.tram;
    if (!tram || tram.system !== 'cable' || pressing) return null;
    const k = tram.grip && tram.gripman ? 's' : 'w';
    key('keydown', k);
    pressing = { k, at: globalThis.performance?.now?.() ?? 0, timer: setTimeout(release, HOLD_MS[k]) };
    return k;
  }

  // ------------------------------------------------------------------ a run's life
  const sample = (tram, p) => ({ s: p.s, v: p.v, mode: p.mode, hold: p.hold, table: p.table, grip: tram.grip, bells: tram.bells });
  function begin(tram, p) {
    const leg = legAt(route, p.s, p.mode, p.table);
    const serial = record.start();
    run = createRun({ route, leg, serial, s: p.s, mode: p.mode, table: p.table, bells: tram.bells, grip: tram.grip, cached: goals[leg] });
    run.car = tram.id;
    run.live = p.mode !== 'table'; // (a run that waits on its turntable is told of once the car rolls off)
    // (still at the grip after a leg: the next leg's run follows quietly; the result keeps the card and the notes)
    if (after?.car === tram.id && now - after.t < 3) return;
    const L = LEGS[leg];
    say(p.mode === 'table' ? 'table' : run.full ? 'start' : 'pickup');
    // (how to work the grip, until a first run is done: the card says the rest, with the key of each step)
    if (record.totals().runs === 0) ctx.notes?.note?.({ label: 'Cable car', title: 'At the grip · ' + (run.full ? L.title : 'the rest of the leg to ' + L.end), line: controlsText(touch()) + '.', kind: 'grip', tone: 'gold', glyph: '●', key: 'gripman', priority: 1, ms: 6000 });
  }
  function finish() {
    const r = result(run), L = LEGS[run.leg];
    const title = resultTitle(r), line = resultLine(r);
    // (a run picked up mid-line is named from the corner it started at: 'Powell & California to Powell & Market')
    const from = r.full ? L.start : cornerName(route, run.from) ?? L.start;
    record.finish(r, { title: from + ' to ' + L.end + ' · ' + title, line });
    if (r.scored) ctx.emit?.('grip', { id: PREFIX + run.serial, title: from + ' to ' + L.end, stops: r.served, score: r.score, cents: r.cents, xp: r.xp, leg: run.leg, medal: r.medal, full: r.full, letgos: r.letgos, letgoCount: r.letgoCount, bells: r.bells, bellCount: r.bellCount, hard: r.hard });
    say('end');
    // (the card says how it went for a few seconds; a note does only while the card is not on the screen)
    if (!ctx.hud?.shows?.(card.node)) ctx.notes?.note?.({ label: 'Cable car · ' + L.end, title: title + (r.cents ? ' · ' + money(r.cents) : ''), line, kind: 'grip', tone: r.medal ? TONE[r.medal] : r.scored ? 'mint' : 'blue', glyph: r.medal ? '★' : '✓', key: 'gripman', priority: 1, ms: 6000 });
    shown = { until: now + RESULT_S, cue: { glyph: r.medal ? '★' : '✓', title: L.end + ' · ' + title, short: title, value: r.cents ? money(r.cents) : '', tone: 'mint' }, score: line };
    last = { ...r, title: L.title };
    after = { car: run.car, t: now };
    run = null;
    ended++;
    record.flush();
  }
  function leave(why) {
    if (!run) return;
    const r0 = run;
    run = null;
    if (!r0.live) return; // (off before the car rolled off its turntable: no run to tell of)
    endRun(r0, why);
    const r = result(r0);
    record.early({ serial: r0.serial, leg: r0.leg, served: r.served, called: r.called, moved: r.moved, letgos: r.letgos, bells: r.bells });
    voice.line = caption('early', r0.serial, voice.n++);
    ctx.notes?.note?.({ label: 'Cable car', title: 'Run over · no pay', line: earlyLine(why), kind: 'grip', tone: 'blue', glyph: '·', key: 'gripman', priority: 0, ms: 4200 });
    last = { ...r, title: LEGS[r0.leg].title, early: true, why };
    shown = null;
    ended++;
    record.flush();
  }
  function react(e) {
    switch (e.type) {
      case 'rolled': run.live = true; say('rolled'); break;
      case 'stopped': say('board'); break;
      case 'stop': say(e.state === 'served' ? 'served' : e.state === 'rushed' ? 'rushed' : 'missedStop'); break;
      case 'bell': say(e.state === 'done' ? 'bell' : 'missedBell'); break;
      case 'letgo': say(e.state === 'done' ? 'letgo' : e.state === 'late' ? 'letgoLate' : 'letgoMissed'); break;
      case 'hard': say('hard'); break;
      case 'late': say('late'); break;
      default: break;
    }
  }
  /** ClampMind looks ahead: it would keep the rope through a let-go and it sees nobody at a stop. Once a goal. */
  function lookAhead(next) {
    const g = next?.goal;
    if (!g || g.warned) return;
    if (g.kind === 'letgo' && next.d < 70) { g.warned = true; say('letgoAhead'); }
    else if (g.kind === 'stop' && next.d < 90 && next.cue === null) { g.warned = true; say(g.on ? 'stopAhead' : 'stopOff', { n: g.on || g.off }); }
  }

  // ------------------------------------------------------------------ the pay, at a quiet moment
  const booking = new Set();
  function settle() {
    if (typeof ctx.meter?.adjust !== 'function') return;
    for (const line of record.owed()) {
      if (booking.has(line.id)) continue;
      booking.add(line.id);
      let booked;
      try { booked = Promise.resolve(ctx.meter.adjust(line.id, line.cents)); } catch { booking.delete(line.id); continue; }
      booked.then(() => { if (record.booked(line.id)) record.flush(); }, () => {}).finally(() => booking.delete(line.id));
    }
  }

  // ------------------------------------------------------------------ the frame
  globalThis.addEventListener?.('pagehide', () => { release(); record.flush(); });
  globalThis.document?.addEventListener?.('visibilitychange', () => { if (globalThis.document.hidden) { release(); record.flush(); } });
  function frame(f) {
    now = f.t;
    const g = f.g, s = f.state, tram = g?.tram;
    const at = tram && tram.system === 'cable' && tram.gripman ? tram : null;
    if (run && (!at || at.id !== run.car)) leave('off');
    const p = at ? cable.pose(at.id) : null;
    if (at && p) {
      if (!run) begin(at, p);
      const ev = stepRun(run, sample(at, p), f.ticks);
      for (const e of ev) react(e);
      if (run.phase === 'done') finish();
      else if (run.phase === 'over') leave(run.why);
      draw(at, p);
    } else if (shown && now < shown.until && at) draw(at, p);
    else card.hide();
    if (record.hasOwed() && !s?.racing && !s?.run) settle();
    if (record.dirty() && now - wrote >= WRITE_S) { wrote = now; record.flush(); }
  }
  function draw(tram, p) {
    const grip = touch() ? Boolean(tram.grip) : null;
    if (shown && now < shown.until) { card.show(shown.cue, { line: shown.score, lever: grip }); return; }
    shown = null;
    if (!run) { card.hide(); return; }
    if (run.phase === 'table') {
      if (voice.kind !== 'table' && now - voice.at > SAY_MIN) say('table');
      card.show(tableText(p?.table, LEGS[run.leg]), { said: voice.line, lever: grip });
      return;
    }
    const next = nextGoal(run);
    lookAhead(next);
    if (now - voice.at > AMBIENT_S) say('ambient');
    card.show(cueText(next, run, { touch: touch(), to: LEGS[run.leg].end }), { score: scoreLine(scoreNow(run), lateSeconds(run)), said: voice.line, lever: grip });
  }

  // ------------------------------------------------------------------ the Career page and the tests
  const tables = () => route.tables.map((t) => ({
    id: t.id, name: t.name,
    go: () => { const set = globalThis.__fogPlayground?.setWaypoint; return typeof set === 'function' && Boolean(set({ x: t.x, z: t.z })); },
  }));
  const live = () => {
    if (!run) return null;
    if (run.phase === 'table') return LEGS[run.leg].title + ' · on the turntable';
    return LEGS[run.leg].title + ' · score ' + scoreNow(run) + ' so far · ' + run.done.stop + ' of ' + run.count.stop + ' stops';
  };
  const page = createPage({ record, tables, live, touch });
  const goalInfo = (g) => ({ kind: g.kind, name: g.name, s: +g.s.toFixed(1), state: g.state, q: +g.q.toFixed(2), ...(g.kind === 'stop' ? { on: g.on, off: g.off, need: g.need, boarded: g.boarded, at: g.at === null ? null : +g.at.toFixed(1) } : {}) });

  return {
    frame,
    /** For tests and pictures: the run (its goals, score, next goal), the last result, the card, the record. */
    info: () => {
      const next = run && run.phase === 'run' ? nextGoal(run) : null;
      return {
        run: run && {
          serial: run.serial, leg: run.leg, full: run.full, phase: run.phase, car: run.car, from: +run.from.toFixed(1), share: +run.share.toFixed(3),
          s: +run.s.toFixed(1), v: run.v === null ? null : +run.v.toFixed(2), grip: run.grip, score: scoreNow(run), late: +lateSeconds(run).toFixed(1),
          clock: run.clock, held: run.held, holds: run.holds, hard: run.hard, rings: run.rings, spare: run.spare, served: run.served,
          done: { ...run.done }, count: { ...run.count }, aboard: run.aboard, schedule: run.schedule,
          next: next && { kind: next.goal.kind, name: next.goal.name, s: +next.goal.s.toFixed(1), d: +next.d.toFixed(1), cue: next.cue },
          goals: run.goals.map(goalInfo),
        },
        last, ended, said: voice.line, card: card.info(), pressing: pressing?.k ?? null,
        owed: record.owed().map((o) => o.id), totals: record.totals(), best: { outbound: record.best('outbound'), inbound: record.best('inbound') },
      };
    },
    /** Test hook: the goals of a leg as the line has them (s, kind, name), to drive a car to them. */
    goals: (leg) => {
      const g = goals[leg];
      return g ? { stops: g.stops.map((x) => ({ s: x.s, name: x.name })), bells: g.bells.map((x) => ({ s: x.s, name: x.name })), letgos: g.letgos.map((x) => ({ s: x.s, name: x.name, id: x.id })) } : null;
    },
    /** Test hook: press the card's lever (as a tap on a touch screen). Returns the key pressed, or null. */
    lever,
    summary() {
      const t = record.totals();
      if (!t.runs && !t.early) return [];
      const best = ['outbound', 'inbound'].map((l) => record.best(l)).filter(Boolean).sort((a, b) => b.score - a.score)[0];
      return [{ id: 'grip-legs', label: 'Cable car legs', value: t.runs, ...(best ? { detail: 'best ' + best.score + (best.medal ? ' · ' + best.medal : '') } : {}) }];
    },
    sections: [{ id: 'cablecar', title: 'Cable car', order: 65, badge: page.badge, render: page.render }],
  };
}
