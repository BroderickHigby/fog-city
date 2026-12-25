// One mission from its start card to its result: the clock, the hands it gets, what happens when it throws. Pure: the screen, the
// street and the wallet come in as functions (index.js), so the specs play a mission without a page.
//
//   card      the start card is up, the mission builds its scene: t runs from -2.4 s to 0. The car comes to a stop where it is: until it
//             has, t waits at -1.2 s (somebody may want to get in). `rolling`: it is driven on instead, at whatever speed it has
//   live      GO!: the mission's rules run
//   over      finish() or fail() was called: 1.6 s in which the player sees it happen
//   result    the card with the stars, the pay, "Retry" and "Next"; the street goes on behind it. (A mission that the ten-minute loop
//             plays, `from: 'loop'`, has none: the loop's own card tells it, sticky/)
//
// A mission is a file with start(m, at): { step(dt, f), draw(dt, f), end(why), info? }. It is stepped 60 times a second and drawn once a
// frame, from its start card until its result is closed, and ended once, always. One that throws ends without pay; the game goes on.
export const RUN = Object.freeze({ cardS: 2.4, tailS: 1.6, loadS: 10, ticksMost: 120, flashS: 1.2, stopAt: -1.2, stopV: 3, stopS: 6 });
const DT = 1 / 60, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), short = (text) => String(text ?? '');

/**
 * hud    { card(row), go(word), goal(text), live(text), bar(v, hot), signs(list), target(p), flash(text, s), over(out), result(row, out), clear() }
 * street { env(owner), along(from, to, k), drop(owner), chase(options, m), say(mission, moment) }
 * done(row, out, from)  the mission has ended with a result: book it; returns what the result card shows besides
 * told(event)     { type: 'start' | 'finish' | 'fail' | 'cancel', id, from, ... }
 */
export function createRun({ hud, street, done = () => ({}), told = () => {}, warn = (...a) => console.warn('[missions]', ...a) }) {
  let on = null, last = null;

  function hand(me) {
    const mine = (fn) => (...args) => (on === me ? fn(...args) : undefined); // (one that has ended writes nothing on the next one's screen)
    const end = (won) => (out = {}) => {
      if (me.out) return;
      const most = Math.round(me.row.pay * 100), cents = clamp(Math.round((Number(out.cash) || 0) * 100), 0, most);
      me.out = { won, title: short(out.title) || (won ? 'Done!' : 'Not this time'), stars: won ? clamp(Math.round(out.stars ?? 1), 1, 3) : 0, cents, lines: [out.line, ...(out.lines ?? [])].filter(Boolean).slice(0, 3).map(short), stage: me.stage, seconds: Math.max(0, me.t) };
      me.phase = 'over'; me.left = RUN.tailS;
      hud.over(me.out);
    };
    const env = street.env(me);
    return Object.freeze({
      goal: mine((text) => { if (text !== me.goal) hud.goal(me.goal = short(text), me.t >= 0); }),
      live: mine((text) => { if (text !== me.live) hud.live(me.live = short(text)); }),
      signs: mine((list) => hud.signs(list)),
      bar: mine((v, { hot = false } = {}) => { me.bar = v === null || v === undefined ? null : clamp(Number(v) || 0, 0, 1); hud.bar(me.bar, hot); }),
      target: mine((p) => { me.target = p ?? null; hud.target(me.target); }),
      flash: mine((text, s = RUN.flashS, color) => hud.flash(short(text), s, color)),
      say: mine((moment) => { street.say?.(me.row.id, moment); }),
      stage: mine((n) => { me.stage = Number(n) || 0; }),
      finish: mine(end(true)), fail: mine(end(false)),
      cancel: mine(() => close('cancel')),
      chase: mine((options) => { const c = street.chase(options ?? {}, env, me); me.chases.push(c); return c; }),
      env,
    });
  }
  function guard(me, what, fn) {
    try { return fn(); } catch (error) { warn(me.row.id + ' ' + what, error); if (on === me && what !== 'end') { me.broken = true; close('broken'); } return null; }
  }

  /** `pose`: where the player is as it starts, { x, z, heading }. `from`: who asked for it ('ring', 'map', 'offer', 'next', 'loop').
   *  `rolling`: the car is under way, and nothing stops it. */
  function begin(row, spot = 0, { pose = null, from = null, retry = false, stage = 0, rolling = false } = {}) {
    if (on) close(retry ? 'retry' : 'next');
    const s = pose ?? row.spots[spot] ?? row.spots[0], at = Object.freeze({ x: s.x, z: s.z, heading: s.heading, spot, retry, stage, rolling });
    const [cardS, stopAt] = rolling || !row.card ? [RUN.cardS, -RUN.stopAt] : row.card;
    const me = on = { row, spot, at, from, rolling, stopAt: -stopAt, run: null, t: -cardS, wait: 0, slow: 0, phase: 'card', stage, out: null, left: 0, goal: '', live: '', bar: null, target: null, chases: [], broken: false, f: { t: -cardS, over: false, car: null, walking: null, g: null } };
    hud.card(row, retry);
    told({ type: 'start', id: row.id, from, retry });
    hud.goal(me.goal = row.goal, false);
    Promise.resolve().then(row.load).then((file) => {
      if (on !== me) return;
      me.run = guard(me, 'start', () => file.start(hand(me), at)) ?? null;
      if (!me.run && on === me) { warn(row.id + ' has nothing to play'); close('broken'); }
    }).catch((error) => { if (on === me) { warn(row.id + ' did not load', error); close('broken'); } });
    return true;
  }

  /** The ticks of one frame, along the way the car went in it (`from` and `to`: { x, y, z, heading, speed, … }). */
  function step(ticks, from, to, walking = null, g = null) {
    const me = on, n = Math.min(RUN.ticksMost, ticks);
    for (let i = 1; i <= n && on === me && me; i++) {
      // (the mission's file is still on its way: the card stays up, not forever)
      if (me.t + DT >= 0 && me.t < 0 && !me.run) { if ((me.wait += DT) > RUN.loadS) { warn(me.row.id + ' took too long to load'); close('broken'); } continue; }
      const card = me.t < 0;
      // (the car still rolls, a race's speed: "GO!" comes once it stands)
      if (card && !me.rolling && me.t + DT >= me.stopAt && me.t < me.stopAt && Math.abs(to?.speed ?? 0) > RUN.stopV && !walking && (me.slow += DT) < RUN.stopS) { const t = me.t; Object.assign(me.f, { t, over: false, car: street.along(from ?? to, to, i / n), walking, g }); if (me.run) guard(me, 'step', () => me.run.step?.(DT, me.f)); continue; }
      me.t += DT;
      if (card && me.t >= 0) { if (me.phase === 'card') me.phase = 'live'; hud.go(me.row.go); }
      Object.assign(me.f, { t: me.t, over: Boolean(me.out), car: to ? street.along(from ?? to, to, i / n) : null, walking, g });
      if (me.run) guard(me, 'step', () => me.run.step?.(DT, me.f));
      if (on === me && me.phase === 'over' && (me.left -= DT) <= 0) {
        me.phase = 'result';
        const more = done(me.row, me.out, me.from) ?? {}, event = { type: me.out.won ? 'finish' : 'fail', id: me.row.id, from: me.from, stars: me.out.stars, cash: me.out.cents / 100, cents: me.out.cents, seconds: Math.round(me.out.seconds) };
        if (me.from === 'loop') close('done'); else hud.result(me.row, me.out, more);
        told(event);
      }
    }
  }
  function draw(dt, car = null) {
    const me = on;
    if (!me?.run) return;
    if (car) me.f.car = car;
    guard(me, 'draw', () => me.run.draw?.(dt, me.f));
  }
  /** It is over, whatever it is at. `why`: 'retry' | 'next' | 'close' | 'done' | 'cancel' | 'race' | 'broken'. */
  function close(why = 'cancel') {
    const me = on;
    if (!me) return false;
    if (me.run) { const run = me.run; me.run = null; guard(me, 'end', () => run.end?.(why)); }
    for (const c of me.chases) { try { c.end(); } catch (error) { warn(me.row.id + ' chase', error); } }
    street.drop(me);
    on = null;
    // (the same again: from the stage it was lost in, from the start of one that was won)
    last = { id: me.row.id, spot: me.spot, pose: me.at, from: me.from, stage: me.out?.won ? 0 : me.out?.stage ?? me.stage, why };
    hud.clear(why);
    if (me.phase !== 'result') told({ type: 'cancel', id: me.row.id, from: me.from, why });
    return true;
  }
  /** The player ends it with one press. It costs nothing: one that is decided goes on to its result, and is paid. */
  function leave() {
    if (on?.phase === 'over') { on.left = 0; return true; }
    return close(on?.phase === 'result' ? 'close' : 'cancel');
  }
  return {
    begin, step, draw, close, leave,
    /** What "Retry" plays: { id, spot, pose (where it began), from, stage } of the mission that is on, or of the last one. */
    again: () => (on ? { id: on.row.id, spot: on.spot, pose: on.at, from: on.from, stage: on.out && !on.out.won ? on.out.stage : 0 } : last),
    on: () => on,
    live: () => on?.row.id ?? null,
    phase: () => on?.phase ?? 'off',
    /** The car stands: under the start card (but one that is under way drives on), and under the result. */
    holds: () => on !== null && ((on.phase === 'card' && !on.rolling) || on.phase === 'result'),
    state: () => (on ? { id: on.row.id, phase: on.phase, t: +on.t.toFixed(2), stage: on.stage, goal: on.goal, live: on.live, bar: on.bar, target: on.target, out: on.out, spot: on.spot, ready: Boolean(on.run), ...(on.run?.info ? { info: guard(on, 'info', () => on.run?.info?.()) } : {}) } : { id: null, phase: 'off', last }),
  };
}
