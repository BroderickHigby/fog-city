// Flow: free roam scores. Style moves (a near miss in traffic, a drift round a corner, air over a hill
// crest, a flat-out stretch) chain into a multiplier; when the chain ends cleanly the pot is banked as tips,
// and a crash loses it. Always on in free roam, it asks nothing of the player.
//
//   moves.mjs    what the car just did (pure)            chain.mjs   what it is worth (pure)
//   flow.mjs     both under the game's states (pure)     record.mjs  bests, tips, hints, the wallet lines
//   street.mjs   on the street or not (pure)             view.js     the card on the HUD
//   panel.js     the page in the Career panel
//
// This file joins them to the game: one cheap pass per drawn frame (the traffic near the car into a few
// reused objects, the rules, the card), and on the rare frame where something happens the wallet, the
// `flow` event and a note. The sounds of a chain are loop-sounds/'s (it reads chain()).
import { count, money } from '../loops/ui.js';
import { MOVES, tipsFor } from './chain.mjs';
import { createFlow, stepFlow, FLOW } from './flow.mjs';
import { createRecord, RECORD } from './record.mjs';
import { createStreetIndex } from './street.mjs';
import { createFlowView, VIEW } from './view.js';
import { renderFlowPage } from './panel.js';

/** Traffic further than this from the car (m, on each axis) is not looked at; at most BODIES vehicles are. */
const REACH = 30, BODIES = 24;
/** A banked chain is told as the best so far when it is and pays this much (cents); one that pays `big` is told whatever the best. */
const NOTE = Object.freeze({ best: 500, big: 2500 });

const movesText = (n) => (n === 1 ? '1 move' : count(n) + ' moves');

export function attachFlow(ctx) {
  const record = createRecord(ctx.storage ?? null);
  const flow = createFlow();
  // Moves count on the street only (people walk on the sidewalks, lawns and plazas). The index is built in idle
  // slices; until it is whole every place counts as street.
  const streets = createStreetIndex(ctx.roads);
  const idle = (fn) => (globalThis.requestIdleCallback ? requestIdleCallback(fn, { timeout: 500 }) : setTimeout(() => fn(null), 60));
  function buildStreets(deadline) {
    // (the whole city is some 13 ms of work: about 0.15 ms a slice of 2000. A browser that is never idle still gets
    // a batch of about 0.6 ms each time the callback times out, so the index is whole within some 10 s; in the full
    // game on this cloud machine, one frame a second, it took 130 s with the first, smaller batches)
    if (!deadline || deadline.didTimeout) streets.add(8000);
    while (!streets.done && deadline && deadline.timeRemaining() > 2) streets.add(2000);
    if (!streets.done) idle(buildStreets);
  }
  if (!streets.done) idle(buildStreets);
  const view = createFlowView(ctx.hud);
  const bodies = Array.from({ length: BODIES }, () => ({ key: null, x: 0, z: 0, heading: 0, speed: 0, hl: 2.3, hw: 0.95 }));
  let lastTick = null, simTick = 0, near = 0, lastMove = '', ended = null, lostToBump = false, onStreet = true;

  // ------------------------------------------------------------ the wallet
  function send(line) {
    try { Promise.resolve(ctx.meter?.adjust?.(line.id, line.cents)).then(() => record.booked(line.id), () => {}); }
    catch { /* the line stays pending and goes again at the next start */ }
  }
  function pay() {
    const line = record.line(simTick);
    if (line) send(line);
  }
  // (a line the last session could not confirm: the wallet ignores it if it did arrive)
  if (record.pending()) send(record.pending());

  // ------------------------------------------------------------ what happens
  function happen(h) {
    if (h.kind === 'move') {
      lastMove = h.label;
      // (the first time: the name stays readable, with one line on how it is done)
      const firstOfType = record.show(h.type), firstLabel = record.show(h.type + h.tier);
      view.move(h.label, h.gain, h.stepped, firstLabel, firstOfType ? MOVES[h.type].how : '');
      // (the one explainer, at a chain that starts in a calm moment: hud-notes gives explainers minutes apart)
      if (h.started && (ctx.notes.mayIntroduce?.() ?? true) && record.show('chain')) {
        ctx.notes.note({ title: 'Chain moves for tips', line: 'It banks when the bar runs out. A crash loses it.', kind: 'flow', tone: 'gold', glyph: '×2', priority: 1, key: 'flow-how', ms: 5200, intro: true });
      }
    } else if (h.kind === 'bank') {
      const r = h.result, was = record.bank(r);
      ended = { kind: 'bank', why: h.why, points: r.points, cents: r.cents, moves: r.moves, chain: r.chain, best: was.best };
      ctx.emit('flow', r);
      const best = was.best && r.cents >= NOTE.best;
      view.message('bank', (best ? 'Best chain: ' : 'Banked ') + money(r.cents), movesText(r.moves) + ' · ×' + r.chain);
      pay();
      // (the chain's card says it; a note does only while the card is not on the screen)
      if ((best || r.cents >= NOTE.big) && !ctx.hud?.shows?.(view.node)) {
        ctx.notes.note({ title: (was.best ? 'Best chain: ' : 'Chain banked: ') + money(r.cents), line: movesText(r.moves) + ' · ×' + r.chain + (r.top ? ' · ' + r.top : ''),
          kind: 'flow', tone: 'mint', glyph: '×' + r.chain, priority: 1, key: 'flow-bank' });
      }
    } else if (h.kind === 'bust') {
      record.bust();
      ended = { kind: 'bust', why: h.why, points: h.points, cents: 0, moves: h.moves, chain: h.multiplier, best: false };
      lostToBump = h.why === 'bump';
      if (!lostToBump) view.message('bust', 'Chain lost', count(h.points) + ' pts gone');
    } else if (h.kind === 'off') {
      const seconds = Math.round(FLOW.off / 60);
      view.message('off', 'Watch out for people', (lostToBump ? 'Chain lost. ' : '') + 'Flow is off for ' + seconds + ' s', VIEW.off);
      lostToBump = false;
    } else if (h.kind === 'street' && (ctx.notes.mayIntroduce?.() ?? true) && record.show('street')) {
      ctx.notes.note({ title: 'Moves count on the street', line: 'Sidewalks, lawns and plazas are for people.', kind: 'flow', tone: 'gold', glyph: '×', priority: 1, key: 'flow-street', ms: 5200, intro: true });
    }
  }

  // ------------------------------------------------------------ one frame
  /** The traffic within `reach` of the car, into the reused bodies. Returns how many. */
  function gather(g, reach = REACH) {
    const list = g.vehicles, car = g.car;
    if (!list || !car) return 0;
    let n = 0;
    for (let i = 0; i < list.length && n < BODIES; i++) {
      const v = list[i], s = v?.state;
      if (!s || !v.active || v.taken || Math.abs(s.x - car.x) > reach || Math.abs(s.z - car.z) > reach) continue;
      const b = bodies[n++], dim = v.model?.dimensions;
      b.key = v.id; b.x = s.x; b.z = s.z; b.heading = s.heading ?? 0; b.speed = s.speed ?? 0;
      b.hl = dim?.halfLength ?? 2.3; b.hw = dim?.halfWidth ?? 0.95;
    }
    return n;
  }
  // (its own count of the sim's ticks, so a stepped sim can be scored between two drawn frames: poke())
  function run(g, state) {
    const tick = g.simTick ?? simTick;
    const ticks = lastTick === null ? 0 : Math.max(0, Math.min(600, tick - lastTick));
    lastTick = tick; simTick = tick;
    near = state.roam && !state.menu ? gather(g) : 0;
    if (state.roam && g.car) onStreet = streets.on(g.car.x, g.car.z);
    const out = stepFlow(flow, g.car, bodies, near, ticks, state.roam, state.menu, onStreet);
    for (let i = 0; i < out.length; i++) happen(out[i]);
    // (in a shift the fare combo's panel stands where this card is)
    if (state.shift) view.clear();
    view.frame(flow.chain, flow.detector.held, ticks);
    if (record.data().owed >= RECORD.carry) pay();
  }

  addEventListener('pagehide', () => record.flush());

  return {
    frame(f) { run(f.g, f.state); },
    info() {
      const c = flow.chain, d = record.data();
      return {
        live: c.live, points: c.points, multiplier: c.multiplier, moves: c.moves, left: c.left, best: d.best, tips: d.tips, last: lastMove,
        window: c.window, held: flow.detector.held, off: flow.off, ended, street: onStreet, streets: streets.done,
        record: { bestMoves: d.bestMoves, bestMultiplier: d.bestMultiplier, chains: d.chains, lost: d.lost, counts: { ...d.counts }, owed: d.owed, pending: d.pending?.id ?? null, hints: Object.keys(d.hints) },
        view: view.info(),
      };
    },
    summary() {
      const d = record.data();
      return [
        { id: 'best', label: 'Best flow chain', value: d.best ? money(tipsFor(d.best)) : 'None yet', detail: d.best ? count(d.best) + ' points' : 'Chain moves in free roam' },
        { id: 'tips', label: 'Flow tips', value: money(d.tips), detail: d.chains === 1 ? '1 chain banked' : count(d.chains) + ' chains banked' },
      ];
    },
    sections: [{ id: 'flow', title: 'Flow', order: 30, render(host) { renderFlowPage(host, record.data()); } }],
    /** The live chain (the same object every frame; read only): waterfront/loop-sounds ticks with its moves and multiplier. */
    chain: () => flow.chain,
    // For tests and for tuning against the real game:
    /** Run the rules now from the game's state (a test that steps the sim does not wait for a drawn frame). */
    poke() { run(ctx.get(), ctx.state()); return flow.chain.live; },
    /** What the rules see this tick: the car and the traffic bodies (within `reach` m), as plain numbers. */
    probe(reach = REACH) {
      const g = ctx.get(), c = g.car, n = c ? gather(g, reach) : 0;
      return {
        tick: g.simTick ?? 0,
        car: c ? [c.x, c.z, c.heading, c.speed, c.lateral ?? 0, c.grounded === false ? 0 : 1, c.airTicks ?? 0, c.sinceContact ?? 0, c.hits ?? 0, c.impactSpeed ?? 0, c.landingSpeed ?? 0, c.personBumps ?? 0, c.steer ?? 0, c.yawRate ?? 0, c.y ?? 0, c.vy ?? 0, c.grip ?? 1] : null,
        bodies: bodies.slice(0, n).map((b) => [b.key, b.x, b.z, b.heading, b.speed, b.hl, b.hw]),
      };
    },
  };
}
