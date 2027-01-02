// The game's career on the drive (waterfront/career, "the cabbie rank"): everything a driver does is worth XP, XP
// gives one of thirty ranks with a title, a new rank pays cash once and names what it brings, and every third rank
// earns a paint or a horn for the garage. On the HUD the rank chip: a star, the rank and a thin bar to the next one,
// "+120" beside it for a moment after a gain, a gold glow at a new rank.
//
// Every rule is the game's own module, run as it is: what each fact on the game's bus is worth (career/xp.mjs through
// record.mjs take), the ranks and their cash (ranks.mjs), the record under the game's key in the drive's one store
// (record.mjs), the back pay for a save made before the career (backpay.mjs, over the same store and wallet), the
// prizes granted through the garage's one door (prizes.mjs over rewards.mjs and the game's catalog), the rank-up's
// words (rewards.mjs rankText). What is written here is the glue career/index.js attachCareer keeps round them (the
// XP taken from the bus, the back pay's note, settle: the wallet's `rank:<n>` lines, the `rank` events and the note,
// the frame: the chip, the glow at a calm moment, the record written about once a second) and the chip chip.js draws
// (createChip's numbers and timers, without its page), each piece naming the lines it mirrors;
// visionos/tests/drift-guard.spec-node.mjs fails when they change, and visionos/tests/career.spec-node.mjs runs the
// game's own attachCareer beside this on the same drive.
//
// The facts reach it as the page's bus hands them on (game-events.mjs: `{ ...detail, type, at }`): the drive has a
// bus of its own (createGameEvents) that its fares, races, challenges and the flow tell, as main.js, race/index.js,
// loops/index.js's Playground bridge and flow/index.js tell the page's. Differences: the frame runs once a tick (the
// page's once a drawn frame, with the ticks since the last); the chip's gain is timed on the drive's clock (ms of sim
// time, the page's performance.now()); the street count for the XP's limits is taken from the drive's roads at once
// (the page counts the city's when it is idle). Not carried: the Career panel and its pages (the key I, the chip's
// click, the pause menu's "Career": the headset has no panel for it yet), the streets' and relics' prizes (those loops
// do not run on the drive: their checks find nothing), and the album's photo mode, which holds the glow.
//
// Pure: no DOM, no clock, no Math.random.
import { standing, titleOf, rewardCents, rewardBetween, MAX_RANK } from '../../waterfront/career/ranks.mjs';
import { createCareer } from '../../waterfront/career/record.mjs';
import { backPay, readOld } from '../../waterfront/career/backpay.mjs';
import { createPrizes, storedRelicIds } from '../../waterfront/career/prizes.mjs';
import { rankText } from '../../waterfront/career/rewards.mjs';
import { SETS } from '../../waterfront/relics/relics.mjs';
import { count, money } from '../../waterfront/loops/ui.js';

/**
 * index.js `const EARNING = Object.freeze([...])` (every event on the bus but the career's own `rank`) and
 * `const SAVE_EVERY = 1.2;`; chip.js's gain shows for 1900 ms (`gainUntil = now + 1900`) and its bar moves in
 * steps of 1/200 (`Math.round(s.progress * 200) / 200`).
 */
export const CAREER = Object.freeze({
  earning: Object.freeze(['fare', 'race', 'challenge', 'postcard', 'daily', 'flow', 'street', 'district', 'relic', 'gig', 'request', 'happening', 'feat', 'regular', 'lost', 'grip', 'viewer', 'angel', 'coldchain', 'mixer', 'mission']),
  saveEvery: 1.2, gainMs: 1900, barSteps: 200,
});

/**
 * chip.js createChip without its page: what it shows (the rank, the bar), the gain beside it and the glows, timed on
 * `ms()`. `version` moves when anything the app draws changes; `gains` and `celebrations` count the gain's and the
 * glow's animations (the page's `gainEl.animate`, `glow.animate`).
 */
export function createCareerChip(ms) {
  let shown = { rank: 0, title: '', p: -1 }, pending = 0, gainUntil = 0, ups = 0, gains = 0, version = 0, aria = '';
  /** chip.js set(s): writes only what changed. */
  function set(s) {
    if (s.rank !== shown.rank || s.title !== shown.title) {
      aria = 'Career: rank ' + s.rank + ', ' + s.title + (s.next ? ', ' + count(s.next.need) + ' XP to the next rank' : '') + '.';
      version++;
    }
    const p = Math.round(s.progress * CAREER.barSteps) / CAREER.barSteps;
    if (p !== shown.p) version++;
    shown = { rank: s.rank, title: s.title, p };
  }
  /** chip.js gain(xp): "+120" beside the box for a moment; gains that follow each other add up while it shows. */
  function gain(xp) {
    if (!(xp > 0)) return;
    const now = ms();
    pending = now < gainUntil ? pending + xp : xp;
    gainUntil = now + CAREER.gainMs;
    gains++;
    version++;
  }
  /** chip.js celebrate(): a new rank, the star turns and the box glows gold, once. */
  function celebrate() { ups++; version++; }
  return {
    set, gain, celebrate,
    version: () => version,
    /** chip.js info(), with the gain's words and time left (ms), the animations' counts and the chip's spoken words (its aria-label). */
    info: () => {
      const now = ms();
      const showing = now < gainUntil;
      // (chip.js: `gainEl.textContent = '+' + count(pending);`)
      return { rank: shown.rank, title: shown.title, progress: shown.p, gain: showing ? pending : 0, gainText: showing ? '+' + count(pending) : '', gainLeft: Math.max(0, gainUntil - now), gains, celebrations: ups, aria };
    },
  };
}

/**
 * The career on the drive, made as loops/index.js attaches it. `host`: { storage (the drive's store), meter ({ adjust(id,
 * cents), read() }: the wallet), on(fn, types) (the bus), emit(type, detail) (the bus), note(n) (the notes: ctx.notes.note),
 * door() (the garage's progress door: { grant(kind, id, source) }, fogCityProgress), challenges() (the Playground's list:
 * [{ id, name }]), roads (the drive's street graph), ms() (the drive's clock, ms), now() (the wall clock written with the
 * back pay) }.
 */
export function createCareerSession(host) {
  const career = createCareer(host.storage ?? null, { now: host.now ?? (() => 0) });

  // ---------------------------------------------------------------- names and limits for the XP rules
  // (index.js `const districts = new Map((ctx.geography?.districts?.districts ?? []).map((d) => [d.id, d.name]));`: the drive hands no geography)
  const districts = new Map();
  let challenges = null;
  const env = {
    limits: { blocks: Infinity, names: Infinity },
    districtName: (id) => districts.get(id) ?? null,
    challengeName(id) {
      if (!challenges?.has(id)) { try { challenges = new Map(host.challenges().map((c) => [c.id, c.name])); } catch { challenges ??= new Map(); } }
      return challenges.get(id) ?? null;
    },
  };
  // (index.js countCity: no more street XP than the city has streets; counted at once here, where the page waits for an idle moment)
  const countCity = () => {
    const edges = host.roads?.edges ?? [];
    if (!edges.length) return;
    const names = new Set();
    for (const e of edges) if (e.name) names.add(e.name);
    env.limits = { blocks: edges.length, names: Math.max(1, names.size) };
  };
  countCity();

  // ---------------------------------------------------------------- the prizes (granted in the garage)
  const say = (n) => host.note?.(n);
  const prizes = createPrizes({
    door: () => host.door?.() ?? null,
    rank: () => career.get().paid,
    relicIds: () => [...Object.keys(career.get().relics ?? {}), ...storedRelicIds(host.storage ?? null)],
    // (index.js city(): the streets module's count, once it has one; the streets loop does not run on the drive)
    city: () => null,
    note: (n) => say(n),
    sets: SETS,
  });

  // ---------------------------------------------------------------- the chip
  const chip = createCareerChip(host.ms ?? (() => 0));
  chip.set(standing(career.get().xp));

  // ---------------------------------------------------------------- XP in
  let changed = false, party = 0, sinceSave = 0, lastUp = null, last = null;
  host.on((e) => {
    const got = career.take(e.type, e, env);
    if (e.type === 'relic') prizes.relicFound();
    else if (e.type === 'street') prizes.streetDriven();
    if (!got) return;
    chip.gain(got.xp);
    last = got;
    changed = true;
  }, CAREER.earning);

  // Back pay, once: a save made before the career gets XP for what the game already recorded.
  // (index.js `hooks: { playground: globalThis.__fogPlayground, album, progress, sticky, daily }`: the drive hands none, so
  // readOld reads each record from the drive's store, where the headset's Playground, garage and fare run keep theirs)
  let paidBack = null;
  if (!career.get().backPay) {
    try {
      paidBack = backPay(readOld({ wallet: host.meter?.read?.() ?? null, storage: host.storage ?? null, hooks: {} }));
    } catch { paidBack = null; }
    career.backPay(paidBack ?? { xp: 0 });
    if (paidBack?.xp > 0) {
      say({ kind: 'rank', title: 'Back pay: ' + count(paidBack.xp) + ' XP', line: 'For your earlier driving', glyph: '★', tone: 'gold', priority: 2 });
      changed = true;
    }
  }
  // (a rank reached but not yet paid, a tab closed at the wrong moment: it is settled on the first frame)
  if (standing(career.get().xp).rank > career.get().paid) changed = true;
  // The prizes a save already earned and the garage does not have yet (a rank reached before the prizes existed).
  try { prizes.catchUp(); } catch { /* the career goes on */ }

  /** One or more new ranks: the cash, the events, the note. The chip's glow waits for a calm moment (frame). */
  function settle(s) {
    const from = career.get().paid, to = s.rank;
    const cents = rewardBetween(from, to);
    career.setPaid(to);
    for (let n = from + 1; n <= to; n++) {
      try { Promise.resolve(host.meter?.adjust?.('rank:' + n, rewardCents(n))).catch(() => {}); } catch { /* the rank stands */ }
      host.emit?.('rank', { rank: n, title: titleOf(n), xp: s.xp });
    }
    // (at the wheel the rank and what it brings, a few words: its title, its perk and the prizes stand on the Career page)
    let won = [];
    try { won = prizes.forRanks(from, to); } catch { won = []; }
    say({ kind: 'rank', label: '', title: rankText(to, won, cents ? '+' + money(cents) : ''), glyph: String(to), tone: 'gold', priority: 2 });
    party = to;
    lastUp = { from, to, cents, prizes: won.map((it) => it.id) };
  }

  /** index.js frame(f): `f` { dt, ticks, state } as loops/index.js hands it (the loops' state of this frame). */
  function frame(f) {
    if (changed) {
      changed = false;
      const s = standing(career.get().xp);
      chip.set(s);
      if (s.rank > career.get().paid) settle(s);
    }
    // (the glow comes with the note: not on the start screen, in a menu, a race or a run; the fanfare is loop-sounds/'s)
    if (party && !f.state.hold) { party = 0; chip.celebrate(); }
    prizes.frame(f.ticks);
    sinceSave += f.dt;
    if (sinceSave >= CAREER.saveEvery && career.dirty()) { sinceSave = 0; career.save(); }
  }
  // (index.js: `addEventListener('pagehide', saveNow)` and on `visibilitychange` to hidden: the drive, as the headset leaves sight)
  const saveNow = () => { if (career.dirty()) career.save(); };

  return {
    frame,
    flush: saveNow,
    chip: () => chip.info(),
    version: () => chip.version(),
    /** index.js summary(): the rank and the XP. */
    summary() {
      const s = standing(career.get().xp);
      return [
        { id: 'rank', label: 'Rank', value: s.rank, of: MAX_RANK, detail: s.title },
        { id: 'xp', label: 'XP', value: s.xp, detail: s.next ? count(s.next.need) + ' to ' + s.next.title : 'The top rank' },
      ];
    },
    /** index.js info(), less the page's chip, panel and menu button; with the last XP line taken. */
    info() {
      const r = career.get(), s = standing(r.xp);
      return {
        xp: s.xp, rank: s.rank, title: s.title, next: s.next, progress: s.progress,
        log: r.log.map((l) => ({ kind: l.k, label: l.l, detail: l.d, xp: l.x, count: l.n })).reverse(),
        paid: r.paid, backPay: r.backPay ? { ...r.backPay, parts: paidBack?.parts ?? null } : null, counts: { ...r.counts }, by: { ...r.by },
        lastUp, storage: career.persistent(), limits: { ...env.limits }, prizes: prizes.info(), last,
      };
    },
  };
}
