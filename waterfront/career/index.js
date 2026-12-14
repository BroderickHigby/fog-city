// The career: the cabbie rank (waterfront/loops). Everything a driver does is worth XP (xp.mjs), XP gives one
// of thirty ranks with a title (ranks.mjs), a new rank pays cash once, and one panel, the Career panel, shows
// where the driver stands and what to do next (panel.js, page.js). It is the hub the other loops hang their
// pages on: gigs, flow, streets and relics each offer a page, and open the panel through ctx.panel.
//
//   on the HUD   the rank chip in the shift-total box: star, rank, title, XP bar; "+120" on a gain (chip.js)
//   a new rank   cash once (the wallet line 'rank:<n>'), the event `rank`, one big note, the chip glows
//   the panel    the key I, the chip, "Career" in the pause menu, or ctx.panel.open(pageId)
//   back pay     once, for a save made before the career: what the game already recorded, as XP (backpay.mjs)
//
// The record is localStorage 'fog-city-career.v1' (record.mjs); with no storage the career lasts the session.
// attachCareer(ctx) returns { frame, info, summary, panel: { open(id?), close(), isOpen() } }.
import { el, count, money } from '../loops/ui.js';
import { standing, titleOf, rewardCents, rewardBetween, MAX_RANK } from './ranks.mjs';
import { createCareer } from './record.mjs';
import { backPay, readOld } from './backpay.mjs';
import { createChip } from './chip.js';
import { createPanel } from './panel.js';
import { createCareerPage } from './page.js';

/** The events that are worth XP (every one on the bus but the career's own `rank`). */
const EARNING = Object.freeze(['fare', 'race', 'challenge', 'postcard', 'daily', 'flow', 'street', 'district', 'relic', 'gig']);
/** The record is written at most this often (s) while something changed, and when the page is left. */
const SAVE_EVERY = 1.2;

/**
 * `ctx`: the loops' ctx (loops/index.js). `options.pages`: where the panel's other pages come from (default: every
 * module's `sections`, through __fogLoops.sections()); a test or a picture may hand in its own.
 */
export function attachCareer(ctx, { pages = () => globalThis.__fogLoops?.sections?.() ?? [] } = {}) {
  const career = createCareer(ctx.storage ?? null);
  let pageSource = pages;

  // ---------------------------------------------------------------- names and limits for the XP rules
  const districts = new Map((ctx.geography?.districts?.districts ?? []).map((d) => [d.id, d.name]));
  let challenges = null;
  const env = {
    limits: { blocks: Infinity, names: Infinity },
    districtName: (id) => districts.get(id) ?? null,
    challengeName(id) {
      if (!challenges?.has(id)) { try { challenges = new Map(globalThis.__fogPlayground.list().map((c) => [c.id, c.name])); } catch { challenges ??= new Map(); } }
      return challenges.get(id) ?? null;
    },
  };
  // (no more street XP than the city has streets; counted once, when the browser is idle)
  const countCity = () => {
    const edges = ctx.roads?.edges ?? [];
    if (!edges.length) return;
    const names = new Set();
    for (const e of edges) if (e.name) names.add(e.name);
    env.limits = { blocks: edges.length, names: Math.max(1, names.size) };
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(countCity, { timeout: 4000 }); else setTimeout(countCity, 1500);

  // ---------------------------------------------------------------- the views
  let panel = null;
  const page = createCareerPage({ ctx, career, panel: () => panel });
  panel = createPanel({ ctx, own: page, source: () => pageSource() });
  const chip = createChip({ slot: (node) => ctx.hud.slot('chips', node), open: () => panel.open() });
  chip.set(standing(career.get().xp));

  // The pause menu's entry, added the way the album and the garage add theirs (the menu's own code is not touched).
  let menuButton = null;
  try {
    const drive = document.getElementById('opt-drive')?.parentElement;
    if (drive && !document.getElementById('career-menu')) {
      menuButton = el('button', { id: 'career-menu', type: 'button', text: ctx.touchScreen?.matches ? 'Career' : 'Career · I', title: 'Your rank, what to do next, and every loop\'s page', attrs: { 'aria-keyshortcuts': 'I' }, on: { click: () => panel.open() } });
      const anchor = drive.querySelector('#progress-garage') ?? drive.querySelector('#race-dax');
      if (anchor) anchor.after(menuButton); else drive.append(menuButton);
    }
  } catch (error) { console.warn('[career] menu button', error); }

  // ---------------------------------------------------------------- XP in
  let changed = false, party = 0, sinceSave = 0, lastUp = null;
  ctx.on((e) => {
    const got = career.take(e.type, e, env);
    if (!got) return;
    chip.gain(got.xp);
    changed = true;
  }, EARNING);

  // Back pay, once: a save made before the career gets XP for what the game already recorded.
  let paidBack = null;
  if (!career.get().backPay) {
    try {
      paidBack = backPay(readOld({
        wallet: ctx.meter?.read?.() ?? null, storage: ctx.storage ?? null,
        hooks: { playground: globalThis.__fogPlayground, album: globalThis.__album, progress: globalThis.fogCityProgress, sticky: globalThis.__sticky, daily: globalThis.__daily },
      }));
    } catch (error) { console.warn('[career] back pay', error); paidBack = null; }
    career.backPay(paidBack ?? { xp: 0 });
    if (paidBack?.xp > 0) {
      ctx.notes.note({ kind: 'rank', title: 'Back pay: ' + count(paidBack.xp) + ' XP', line: 'For your earlier driving', glyph: '★', tone: 'gold', priority: 2 });
      changed = true;
    }
  }
  // (a rank reached but not yet paid, a tab closed at the wrong moment: it is settled on the first frame)
  if (standing(career.get().xp).rank > career.get().paid) changed = true;

  /** One or more new ranks: the cash, the events, the note. The chip's glow waits for a calm moment (frame). */
  function settle(s) {
    const from = career.get().paid, to = s.rank;
    const cents = rewardBetween(from, to);
    career.setPaid(to);
    for (let n = from + 1; n <= to; n++) {
      try { Promise.resolve(ctx.meter?.adjust?.('rank:' + n, rewardCents(n))).catch(() => {}); } catch (error) { console.warn('[career] pay', error); }
      ctx.emit('rank', { rank: n, title: titleOf(n), xp: s.xp });
    }
    ctx.notes.note({ kind: 'rank', label: 'New rank ' + to + (cents ? ' · +' + money(cents) : ''), title: s.title, line: s.line, glyph: String(to), tone: 'gold', priority: 2 });
    party = to;
    lastUp = { from, to, cents };
  }
  /** Three rising bells (the race's own start notes, played quickly): the sound of a new rank. */
  function jingle() {
    const audio = () => { try { return ctx.audio?.() ?? null; } catch { return null; } };
    [[2, 0], [1, 130], ['go', 260]].forEach(([cue, ms]) => setTimeout(() => { try { audio()?.raceChime?.(cue); } catch { /* no sound is fine */ } }, ms));
  }

  function frame(f) {
    if (changed) {
      changed = false;
      const s = standing(career.get().xp);
      chip.set(s);
      if (s.rank > career.get().paid) settle(s);
      if (panel.isOpen()) panel.refresh('career');
    }
    // (the glow and the bells come with the note: not on the start screen, in a menu, a race or a run)
    if (party && !f.state.hold && !document.body.classList.contains('album-photo')) { party = 0; chip.celebrate(); jingle(); }
    sinceSave += f.dt;
    if (sinceSave >= SAVE_EVERY && career.dirty()) { sinceSave = 0; career.save(); }
    panel.frame(f);
  }
  const saveNow = () => { if (career.dirty()) career.save(); };
  addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });

  return {
    frame,
    panel: Object.freeze({ open: (id = null) => panel.open(id), close: () => panel.close(), isOpen: () => panel.isOpen() }),
    /** Rows for the Career panel and for whoever asks: the rank and the XP. */
    summary() {
      const s = standing(career.get().xp);
      return [
        { id: 'rank', label: 'Rank', value: s.rank, of: MAX_RANK, detail: s.title },
        { id: 'xp', label: 'XP', value: s.xp, detail: s.next ? count(s.next.need) + ' to ' + s.next.title : 'The top rank' },
      ];
    },
    /** For tests and pictures. `log`: the last XP lines, the newest first. */
    info() {
      const r = career.get(), s = standing(r.xp);
      return {
        xp: s.xp, rank: s.rank, title: s.title, next: s.next, progress: s.progress, panelOpen: panel.isOpen(),
        log: r.log.map((l) => ({ kind: l.k, label: l.l, detail: l.d, xp: l.x, count: l.n })).reverse(),
        paid: r.paid, backPay: r.backPay ? { ...r.backPay, parts: paidBack?.parts ?? null } : null, counts: { ...r.counts }, by: { ...r.by },
        lastUp, chip: chip.info(), page: panel.info(), menuButton: Boolean(menuButton?.isConnected), storage: career.persistent(), limits: { ...env.limits },
      };
    },
    /** What the Career page would say now: the facts it read and the three things to do next (tests and pictures). */
    facts: () => page.facts(),
    /** Tests and pictures: give the panel other pages than the modules' own (a function that returns a list), or null for the modules' again. */
    setPages(fn) { pageSource = typeof fn === 'function' ? fn : pages; },
  };
}
