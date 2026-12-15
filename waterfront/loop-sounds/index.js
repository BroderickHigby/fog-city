// waterfront/loop-sounds: the loops' sounds and the gamepad's pulses. Short synthesized cues (no files) for
// the moments of the loops, so a player hears them without looking at the HUD:
//
//   flow     a soft wooden tick for each move of a chain, a step higher with each multiplier; a lift when the
//            multiplier rises; the bank (warm keys rising, a coin-like sparkle); a lost chain (a short soft fall)
//   career   the rank-up (a short brass fanfare)          gigs     a gig done (two marimba notes)
//   relics   the radar's sonar ping, faster as the car nears; a find (a thunk and a sparkle); a set (bigger)
//   streets  a district milestone (a soft chord); nothing for a new block
// and a short pulse on a gamepad for a bank, a rank-up and a find.
//
//   score.mjs     the cues as notes               schedule.mjs  when each plays, waits or goes (the rules)
//   moments.mjs   which cue a moment is           voices.js     a score played on the game's bus (WebAudio)
//   pad.mjs       the pulses, who holds the pad   pad.js        the pad found and felt
//
// The cues play on the street audio's own context and bus (street-audio.js `context`, `output`), so the mute
// key silences them with the rest; they are spent unheard while the game is muted or its sound has not
// started, held in a race, a run, a menu or photo mode, and wait while a voice line is on air (Bay FM's caption,
// the race caption, a recorded line, the browser's voice). The flow chain and the radar are read from flow's
// chain() and relics' radar() (live objects, nothing allocated); the rest comes from the game's events.
//
// Wave 1 put two stand-ins on the race's countdown bells: flow rang them when the multiplier rose, career when
// a rank came. This module plays its own cues for both moments, so while it runs the loops' ctx.audio() hands
// out the street audio with raceChime taken out (only for the loops' modules: the race's own countdown comes
// through main.js and is not touched). If this module stops, the bells come back within a few seconds.
//
// ?loopSounds=off leaves it out. info() for tests and checks; cue(id, p) queues a cue by hand. The second
// argument is for the specs only (a clock, the loops' api, the page, a pad): the game passes none.
import { createSchedule } from './schedule.mjs';
import { scoreOf } from './score.mjs';
import { createChainMemo, cueOfEvent, followChain, relicCue } from './moments.mjs';
import { createVoices } from './voices.js';
import { createPad } from './pad.js';

/** Ticks between two looks for a voice line on air (only while a cue waits or the radar shows). */
const LINE_EVERY = 6;
/** Ticks between two looks for flow's and relics' live objects, until both are found. */
const LOOK_EVERY = 60;
/** Without a frame of this module for this long (ms), the loops' race-bell stand-ins ring again. */
const ALIVE_MS = 4000;

export function attachLoopSounds(ctx, {
  now = () => performance.now(), loops = () => globalThis.__fogLoops ?? null, doc = globalThis.document ?? null, pad: givenPad = null,
} = {}) {
  if (ctx.params?.get?.('loopSounds') === 'off') return null;
  const pad = givenPad ?? createPad({ now });
  const schedule = createSchedule();
  const memo = createChainMemo();
  const facts = { hold: true, line: false, silent: true, band: 0, metres: Infinity };
  const pair = ['', 0];
  const $ = (id) => (typeof ctx.$ === 'function' ? ctx.$(id) : doc?.getElementById(id)) ?? null;
  let chain = null, hunt = null, lookWait = 0, banks = 0, setsDone = NaN, frames = 0, errors = 0, lastError = null;
  // (alive from the start: the loops run the first frame right after the attaches)
  let voices = null, voicesOn = null, lastPing = null, lineWait = 0, lineNow = false, aliveAt = now(), absorbed = 0;
  let hud = null, bayfm = null, caption = null, lineWhy = '', lineFrames = 0, heldFrames = 0;
  const log = []; // (the last cues played: for tests and checks)

  // ---------------------------------------------------------------- the street audio, and the stand-ins
  const streetAudio = typeof ctx.audio === 'function' ? ctx.audio : () => null;
  const faces = new WeakMap();
  /** The street audio as the loops' modules see it: the same object, with raceChime taken out while this module runs. */
  function face(a) {
    let f = faces.get(a);
    if (!f) {
      f = Object.create(a, { raceChime: { value: (cue) => {
        if (now() - aliveAt < ALIVE_MS) { absorbed++; return; }
        return a.raceChime?.(cue);
      } } });
      faces.set(a, f);
    }
    return f;
  }
  ctx.audio = () => { const a = streetAudio(); return a && typeof a === 'object' ? face(a) : a; };

  // ---------------------------------------------------------------- the moments
  function setsNow() {
    try {
      const rows = loops()?.module?.('relics')?.summary?.() ?? [];
      for (const r of rows) if (r.id === 'relic-sets') return Number(r.value);
    } catch { /* no relics: a find is a find */ }
    return NaN;
  }
  ctx.on?.((e) => {
    try {
      if (e.type === 'relic') {
        const after = setsNow();
        relicCue(setsDone, after, e.found, e.total, pair);
        setsDone = after;
        schedule.push(pair[0], pair[1]);
        return;
      }
      if (!cueOfEvent(e, pair)) return;
      if (e.type === 'flow') banks++;
      schedule.push(pair[0], pair[1]);
    } catch (error) { errors++; lastError = String(error); }
  }, ['flow', 'rank', 'gig', 'district', 'relic']);

  /** Flow's chain and the relics' status: live objects, found once (looked for again once a second until then). */
  function look(ticks) {
    if ((lookWait -= ticks) > 0) return;
    lookWait = LOOK_EVERY;
    const api = loops();
    if (!api) return;
    try { chain ??= api.module('flow')?.chain?.() ?? null; } catch { chain = null; }
    try {
      if (!hunt) { hunt = api.module('relics')?.radar?.() ?? null; if (hunt) setsDone = setsNow(); }
    } catch { hunt = null; }
  }

  // ---------------------------------------------------------------- the facts
  const shown = (el) => Boolean(el && !el.hidden);
  /** A voice line on air: Bay FM's host (its caption), the race's caption, a recorded line (Dax, a street shout), the browser's voice. */
  function linePlaying(audio) {
    if (!bayfm?.isConnected) bayfm = $('bayfm-line');
    if (!caption?.isConnected) caption = $('race-caption');
    if (shown(bayfm)) { lineWhy = 'bayfm'; return true; }
    if (shown(caption)) { lineWhy = 'race-caption'; return true; }
    try { if (globalThis.speechSynthesis?.speaking) { lineWhy = 'speech'; return true; } } catch { /* no speech here */ }
    try { if (audio?.voices?.()?.speaking) { lineWhy = 'voice'; return true; } } catch { /* no voices */ }
    return false;
  }
  /** Nothing sounds now: the loops' hold (a race, a run or its card, a menu, the start screen), photo mode, a hidden tab or HUD (free flight), a room's race. */
  function holdNow(s) {
    if (s.hold || s.racing) return true;
    if (doc?.hidden || doc?.body?.classList.contains('album-photo')) return true;
    if (!hud?.isConnected) hud = $('hud');
    if (hud?.hidden) return true;
    try { return Boolean(globalThis.__fogMultiplayer?.racing?.()); } catch { return false; }
  }

  // ---------------------------------------------------------------- sound
  function sound(out, context, bus) {
    if (voicesOn !== context) { voices = createVoices(context, bus); voicesOn = context; lastPing = null; }
    if (out.cut && lastPing && out.n) { lastPing.cut(out.play[0].at); lastPing = null; }
    for (let i = 0; i < out.n; i++) {
      const e = out.play[i];
      voices.play(scoreOf(e.id, e.p), e.at);
      log.push({ id: e.id, p: e.p, at: +e.at.toFixed(3) });
    }
    if (out.ping) { lastPing = voices.play(scoreOf('ping', out.ping), out.pingAt); log.push({ id: 'ping', p: out.ping, at: +out.pingAt.toFixed(3) }); }
    if (log.length > 40) log.splice(0, log.length - 40);
  }

  function frame(f) {
    frames++;
    aliveAt = now();
    if (!chain || !hunt) look(f.ticks);
    const s = f.state;
    if (chain) { const c = followChain(memo, chain, banks); if (c) schedule.push(c, memo.p); }
    const audio = streetAudio();
    const context = audio?.context ?? null, bus = audio?.output ?? null;
    facts.hold = holdNow(s);
    facts.silent = !context || !bus || context.state !== 'running' || audio.audible?.() === false;
    facts.band = hunt && hunt.band > 0 ? hunt.band : 0;
    facts.metres = hunt ? hunt.distance : Infinity;
    // (a line is looked for only when it matters: a cue waits or the radar's ping is near)
    if (!facts.hold && !facts.silent && (schedule.waiting() > 0 || schedule.pingSoon(LINE_EVERY + f.ticks, facts.band, facts.metres))) {
      if ((lineWait -= f.ticks) <= 0) { lineWait = LINE_EVERY; lineNow = linePlaying(audio); }
    } else { lineWait = 0; lineNow = false; }
    facts.line = lineNow;
    // (for checks: the frames a waiting cue spent behind a line or a hold, and the last line's source)
    if (schedule.waiting() > 0) { if (facts.hold) heldFrames++; else if (facts.line && !facts.silent) lineFrames++; }
    pad.frame(f.ticks, Boolean(s.driving || s.onFoot));
    const out = schedule.frame(context && !facts.silent ? context.currentTime : f.t, f.ticks, facts);
    for (let i = 0; i < out.felt; i++) pad.pulse(out.feel[i]);
    if ((out.n || out.ping) && !facts.silent) {
      try { sound(out, context, bus); } catch (error) { errors++; lastError = String(error); }
    }
  }

  return {
    frame,
    info() {
      const a = streetAudio(), c = a?.context ?? null;
      return {
        context: c?.state ?? null, bus: Boolean(a?.output), audible: a ? a.audible?.() ?? null : null,
        facts: { ...facts }, chain: Boolean(chain), radar: Boolean(hunt), frames, absorbed, errors, lastError,
        behind: { line: lineFrames, hold: heldFrames, lastLine: lineWhy || null },
        ...schedule.info(), last: log.slice(-12), voices: voices?.info() ?? null, pad: pad.info(),
      };
    },
    /** Queue cue `id` with its number `p` by hand (tests, checks): true when it waits now. */
    cue: (id, p = 0) => schedule.push(id, p),
  };
}
