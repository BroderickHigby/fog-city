// The game's free-roam flow on the drive (waterfront/flow, "Flow: free roam scores"): style moves (a near
// miss in traffic, a drift round a corner, air over a crest, a flat-out stretch) chain into a multiplier;
// when the chain ends cleanly the pot is banked as tips in the taxi's wallet, and a crash loses it.
//
// Every rule is the game's own module, run as it is: the detector and the chain under the game's states
// (flow/flow.mjs over moves.mjs and chain.mjs), the record of bests, tips and the wallet's lines
// (record.mjs, under its own key in the drive's one store), the street index (street.mjs, over the
// slice's roads) and what the game is doing (loops/state.mjs loopState). What is written here is the
// glue flow/index.js attachFlow keeps round them (gather, happen, run and the wallet's lines) and the
// card flow/view.js draws (createFlowView's state, words and timers, without its page), each piece
// naming the lines it mirrors; visionos/tests/drift-guard.spec-node.mjs fails when they change, and
// visionos/tests/flow.spec-node.mjs runs the game's own attachFlow beside this tick by tick.
//
// Differences: the street index is whole from the start (the page builds it in idle slices and counts
// every place as street until then, some seconds); the rules run once a tick (the page's once a drawn
// frame, with the ticks since the last). Not carried: the notes a best or big bank leaves while the card
// is off the screen (a shift's own panel stands there: fare-run), the move's name shown once on a phone,
// the Career panel's Flow page. The chain's sounds (loop-sounds/) are core/loop-sounds.mjs's, which hears the bank
// as index.js's `ctx.emit('flow', r)` (host.emit) and follows the live chain (chain()).
//
// Pure: no DOM, no clock, no Math.random.
import { createFlow, stepFlow } from '../../waterfront/flow/flow.mjs';
import { createRecord, RECORD } from '../../waterfront/flow/record.mjs';
import { createStreetIndex } from '../../waterfront/flow/street.mjs';
import { VIEW } from '../../waterfront/flow/view.js';
import { loopState } from '../../waterfront/loops/state.mjs';
import { count, money } from '../../waterfront/loops/ui.js';

/**
 * flow/index.js `const REACH = 30, BODIES = 24;` and `const NOTE = Object.freeze({ best: 500, big: 2500 });`,
 * view.js `const BAR_STEPS = 40;`.
 */
export const FLOW_SESSION = Object.freeze({ reach: 30, bodies: 24, note: Object.freeze({ best: 500, big: 2500 }), barSteps: 40 });

/** The card's states (view.js `node.dataset.state`, '' while it is hidden), by number for the app. */
export const FLOW_CARD = Object.freeze(['', 'live', 'bank', 'bust', 'off']);

/** index.js `const movesText = (n) => (n === 1 ? '1 move' : count(n) + ' moves');` */
const movesText = (n) => (n === 1 ? '1 move' : count(n) + ' moves');

/**
 * view.js createFlowView without its page: the card's state, its words and its timers, in sim ticks.
 * `pops` and `moves` count the multiplier's pop and a move's slide-in (its `pa`/`pb`, `ma`/`mb` classes).
 */
export function createFlowCard() {
  const text = { mult: '', pts: '', moveName: '', moveGain: '', msgTitle: '', msgSub: '' };
  let state = '', shownMult = 0, shownPts = -1, shownBar = -1, shownHeld = false, x1 = false;
  let msgLeft = 0, firstLeft = 0, isFirst = false, pops = 0, moves = 0, version = 0;
  function set(next) {
    if (next === state) return;
    state = next;
    version++;
  }
  function mark(on) {
    if (on === isFirst) return;
    isFirst = on;
  }
  return {
    frame(chain, held, ticks) {
      if (chain.live) {
        set('live');
        if (chain.multiplier !== shownMult) { shownMult = chain.multiplier; text.mult = '×' + shownMult; x1 = shownMult === 1; version++; }
        if (chain.points !== shownPts) { shownPts = chain.points; text.pts = count(shownPts); version++; }
        const k = chain.window > 0 ? Math.max(0, Math.min(FLOW_SESSION.barSteps, Math.ceil(chain.left / chain.window * FLOW_SESSION.barSteps))) : 0;
        if (k !== shownBar) { shownBar = k; version++; }
        if (held !== shownHeld) { shownHeld = held; version++; }
        if (firstLeft > 0 && (firstLeft -= ticks) <= 0) mark(false);
        return;
      }
      if (state === 'live') set('');
      else if (state && (msgLeft -= ticks) <= 0) set('');
    },
    move(label, gain, stepped, first = false) {
      text.moveName = label;
      text.moveGain = '+' + count(gain);
      moves++;
      if (stepped) pops++;
      mark(first);
      firstLeft = first ? VIEW.first : 0;
      version++;
    },
    message(kind, title, sub = '', ticks = VIEW.result) {
      text.msgTitle = title;
      text.msgSub = sub;
      msgLeft = ticks;
      mark(false); firstLeft = 0;
      set(kind);
      version++;
    },
    clear() { set(''); msgLeft = 0; mark(false); firstLeft = 0; },
    version: () => version,
    /** As view.js info() reads its page: { shown, state, multiplier, points, move, gain, bar, held, first, title, sub }, and the pops. */
    info: () => ({ shown: Boolean(state), state, multiplier: text.mult, points: text.pts, move: text.moveName, gain: text.moveGain, bar: shownBar / FLOW_SESSION.barSteps,
      held: shownHeld, first: isFirst, title: text.msgTitle, sub: text.msgSub, x1, pops, moves }),
  };
}

/**
 * The flow. `host`: { roads (the slice's street graph), storage (the drive's one store: getItem, setItem),
 * meter (the taxi's wallet: adjust(id, cents), taximeter.mjs; with none a line is dropped as the page drops it), now() (the app's clock, ms since 1970),
 * emit(type, detail) (the game's events: index.js `ctx.emit('flow', r)` when a chain is banked) }.
 */
export function createFlowSession(host) {
  // (record.mjs's clock keeps a wallet line's serial above the clock's seconds, so a cleared record cannot repeat an id:
  // the app's clock, as the Playground stamps its bests with it; before the app has told it, the serial the store keeps)
  const record = createRecord(host.storage ?? null, () => (host.now ? host.now() : 0));
  const flow = createFlow();
  const streets = createStreetIndex(host.roads);
  while (!streets.done) streets.add(8000);
  const view = createFlowCard();
  const bodies = Array.from({ length: FLOW_SESSION.bodies }, () => ({ key: null, x: 0, z: 0, heading: 0, speed: 0, hl: 2.3, hw: 0.95 }));
  let lastTick = null, simTick = 0, near = 0, lastMove = '', ended = null, lostToBump = false, onStreet = true;

  // ------------------------------------------------------------ the wallet (index.js send, pay)
  // (word for word: the line is booked when the wallet's answer comes, which a JSContext hands over as the call that
  // made it returns, before the next tick, as a page's comes before its next frame)
  function send(line) {
    try { Promise.resolve(host.meter?.adjust?.(line.id, line.cents)).then(() => record.booked(line.id), () => {}); }
    catch { /* the line stays pending and goes again at the next start */ }
  }
  function pay() {
    const line = record.line(simTick);
    if (line) send(line);
  }
  if (record.pending()) send(record.pending());

  // ------------------------------------------------------------ what happens (index.js happen)
  function happen(h) {
    if (h.kind === 'move') {
      lastMove = h.label;
      view.move(h.label, h.gain, h.stepped, record.show(h.type + h.tier));
    } else if (h.kind === 'bank') {
      const r = h.result, was = record.bank(r);
      ended = { kind: 'bank', why: h.why, points: r.points, cents: r.cents, moves: r.moves, chain: r.chain, best: was.best };
      host.emit?.('flow', r);
      const best = was.best && r.cents >= FLOW_SESSION.note.best;
      view.message('bank', (best ? 'Best chain: ' : 'Banked ') + money(r.cents), movesText(r.moves) + ' · ×' + r.chain);
      pay();
    } else if (h.kind === 'bust') {
      record.bust();
      ended = { kind: 'bust', why: h.why, points: h.points, cents: 0, moves: h.moves, chain: h.multiplier, best: false };
      lostToBump = h.why === 'bump';
      if (!lostToBump) view.message('bust', 'Chain lost', count(h.points) + ' pts gone');
    } else if (h.kind === 'off') {
      view.message('off', 'Watch out for people', lostToBump ? 'Chain lost' : '', VIEW.off);
      lostToBump = false;
    }
  }

  // ------------------------------------------------------------ one tick (index.js gather, run)
  function gather(g, reach = FLOW_SESSION.reach) {
    const list = g.vehicles, car = g.car;
    if (!list || !car) return 0;
    let n = 0;
    for (let i = 0; i < list.length && n < FLOW_SESSION.bodies; i++) {
      const v = list[i], s = v?.state;
      if (!s || !v.active || v.taken || Math.abs(s.x - car.x) > reach || Math.abs(s.z - car.z) > reach) continue;
      const b = bodies[n++], dim = v.model?.dimensions;
      b.key = v.id; b.x = s.x; b.z = s.z; b.heading = s.heading ?? 0; b.speed = s.speed ?? 0;
      b.hl = dim?.halfLength ?? 2.3; b.hw = dim?.halfWidth ?? 0.95;
    }
    return n;
  }
  function run(g, state) {
    const tick = g.simTick ?? simTick;
    const ticks = lastTick === null ? 0 : Math.max(0, Math.min(600, tick - lastTick));
    lastTick = tick; simTick = tick;
    near = state.loose && !state.menu ? gather(g) : 0;
    if (state.loose && g.car) onStreet = streets.on(g.car.x, g.car.z);
    const out = stepFlow(flow, g.car, bodies, near, ticks, state.loose, state.menu, onStreet);
    for (let i = 0; i < out.length; i++) happen(out[i]);
    if (state.shift) view.clear();
    view.frame(flow.chain, flow.detector.held, ticks);
    if (record.data().owed >= RECORD.carry) pay();
  }

  return {
    /**
     * Once a tick after the drive's step. `g`: main.js ctx.get() as the drive has it ({ mode, car, walking,
     * riding, fare, menuOpen, autopilot, vehicles, simTick }); `game`: loopState's second argument ({ racing,
     * run, shift, daily, card, mission, quiet, calm }).
     */
    step(g, game) { const state = loopState(g, game); run(g, state); return state; },
    /** index.js `frame(f) { run(f.g, f.state); }`: once a tick with the loops' state the drive made (loops/state.mjs loopState). */
    frame(g, state) { run(g, state); },
    /** The card as the page would show it now (createFlowCard info) and its version, which moves when it changes. */
    card: () => ({ version: view.version(), ...view.info() }),
    /** The card's state by number (FLOW_CARD). */
    cardState: () => FLOW_CARD.indexOf(view.info().state),
    version: () => view.version(),
    /** index.js info(), less the page's view. */
    info() {
      const c = flow.chain, d = record.data();
      return {
        live: c.live, points: c.points, multiplier: c.multiplier, moves: c.moves, left: c.left, best: d.best, tips: d.tips, last: lastMove,
        window: c.window, held: flow.detector.held, off: flow.off, ended, street: onStreet, streets: streets.done, near,
        record: { bestMoves: d.bestMoves, bestMultiplier: d.bestMultiplier, chains: d.chains, lost: d.lost, counts: { ...d.counts }, owed: d.owed, pending: d.pending?.id ?? null, hints: Object.keys(d.hints) },
      };
    },
    /** The live chain (read only). */
    chain: () => flow.chain,
    /** Write what the record has not written (index.js: on pagehide). */
    flush: () => record.flush(),
  };
}
