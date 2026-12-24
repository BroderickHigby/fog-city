// The loop itself, played by the thumbs of hands.page.js: the start menu, the opening race, the pickup, the drive to
// Fort Point with one switch to another app on the way, the results card, "Race again"; then the phone ends the page
// while the player is away, and "Go on". The Mac (watch.mjs) reads each event, takes a picture at each `picture`,
// switches the app away and back at `away`, and ends the page's process at `kill`.
/* global pt, LT, LT_OPTIONS, layoutProblems */
const { tap, find } = LT.hands, log = LT.log, sleep = LT.sleep, clock = LT.native.now, r1 = (v) => (Number.isFinite(v) ? +v.toFixed(1) : null);

class Stop extends Error {}
/** The game now, in the few numbers a report needs. */
LT.brief = () => {
  const v = pt.view();
  if (!v.ready) return { ready: false, status: v.status ?? null };
  return { t: v.t, mode: v.mode, x: r1(v.car.x), z: r1(v.car.z), mph: r1(v.car.speed * 2.237), race: v.race.phase === 'idle' ? null : [v.race.phase, Math.round(v.race.s), r1(v.race.seconds)],
    fare: v.fare.phase && [v.fare.phase, r1(v.fare.left), Math.round(v.route.s), Math.round(v.route.length)], menu: v.menuOpen, waits: v.waitingFor ?? null };
};
/** Ask for a picture, and note every control that breaks a thumb rule at that moment. `still`: the screen stands, so wait for it. */
async function picture(name, { still = false } = {}) {
  log('picture', { name, ...LT.brief() });
  try {
    const got = pt.touchControls(), problems = layoutProblems(got.controls.filter((c) => !c.scroll), got.viewport, got.safe).map((p) => `${p.label} ${p.rule} (${p.detail})`);
    log('layout', { name, safe: got.safe, viewport: got.viewport, controls: got.controls.length, problems });
  } catch (error) { log('layout', { name, error: String(error.message) }); }
  if (still) await sleep(3500);
}
/** Wait until `test(view)`. `limit`: seconds with the game on the screen (a time away does not count). */
async function until(what, test, limit = 60, each = null) {
  let spent = 0, at = clock();
  for (;;) {
    const v = pt.view();
    if (v.failure || v.dialog) throw new Stop('The game stopped: ' + (v.dialog ?? v.failure?.message));
    if (v.bot?.error) throw new Stop('The test player stopped: ' + v.bot.error.split('\n')[0]);
    if (test(v)) return v;
    const now = clock();
    if (!document.hidden) spent += Math.min(now - at, 1500);
    at = now;
    if (spent > limit * 1000) throw new Stop(`${what}: not within ${limit} s`);
    if (each) await each(v);
    await sleep(200);
  }
}
/** The bot is stuck. A phone has no R key: the Reset button when the game shows it, else Menu > Return to route. */
async function resetByTouch(why) {
  LT.resetAsked = null;
  const button = Boolean(find('#reset-hint button'));
  if (button) await tap('#reset-hint button');
  else {
    await tap('#menu');
    if (document.querySelector('#options details.mc-pause-more:not([open])')) await tap('#options details.mc-pause-more > summary');
    await tap('#recover');
    if (!document.getElementById('options').hidden) await tap('#menu');
  }
  log('reset', { why, by: button ? 'the Reset button' : 'Menu', ...LT.brief() });
}
/** Drive with a goal until `done(view)`. marks: [[progress, action]], each run once as `progress(view)` passes it. */
async function drive(what, goal, done, { limit, progress, marks = [] }) {
  pt.setGoal(goal);
  let best = -Infinity, since = clock(), asked = null, left = [...marks];
  return until(what, done, limit, async (v) => {
    if (LT.resetAsked) await resetByTouch('stuck');
    // (a player taps the big Reset button when the car stands and the button asks)
    const stands = Math.abs(v.car.speed) < .5 && (v.bot.input?.throttle ?? 0) > .1 && find('#reset-hint button');
    asked = stands ? asked ?? clock() : null;
    if (asked && clock() - asked > 3000) { asked = null; await resetByTouch('the game asks'); }
    const p = progress(v);
    if (p > best + 15 || v.waitingFor || v.race.brakesHeld || document.hidden) { best = Math.max(best, p); since = clock(); }
    else if (clock() - since > 60_000) { since = clock(); log('stalled', { what, ...LT.brief(), bot: v.bot.plan?.why ?? null }); await picture('stalled'); }
    while (left.length && p >= left[0][0]) await left.shift()[1](v);
  });
}
const enabled = (id) => { const b = document.getElementById(id); return Boolean(b && !b.disabled && LT.hands.shown(b)); };
const cityReady = () => document.body?.classList.contains('city-ready');
const loadFacts = () => { const i = window.__fcLoad?.info?.() ?? {}; return Object.fromEntries(Object.entries(i.marks ?? i).filter(([, v]) => typeof v === 'number').map(([k, v]) => [k, Math.round(v)])); };
const memoryFacts = () => { const a = window.__airPerf?.info?.() ?? {}; return { geometry: a.geometry ?? null, textures: a.textureGate ? Object.fromEntries(Object.entries(a.textureGate).filter(([, v]) => typeof v !== 'object')) : null }; };
const card = () => { const c = document.querySelector('.sticky-card[data-kind="sticky-run-card"]'); return c && { rows: [...c.querySelectorAll('li')].map((li) => li.innerText.replace(/\s+/g, ' ')), stars: c.querySelectorAll('.stars span:not(.off)').length, title: c.querySelector('h2')?.innerText.replace(/\s+/g, ' ') ?? null, note: c.querySelector('.sub')?.innerText ?? null }; };
const stopAt = (t) => ({ kind: 'route', stop: { x: t.x, z: t.z, heading: t.heading, s: t.s } });

async function openingRace(again = '') {
  await until('the grid', (v) => v.mode === 'driver' && v.race.phase !== 'idle', 120);
  await picture('grid' + again);
  pt.setGoal({ kind: 'race', launch: true });
  const v = await until('the green light', (v) => v.race.phase === 'racing', 120);
  log('green', { t: v.t, course: v.race.course, cars: v.race.order?.length ?? null });
}
async function playLoop() {
  await until('the start menu', (v) => v.ready && v.mode === 'intro' && cityReady() && enabled('sticky-intro-race'), 240);
  log('menu', { ms: Math.round(clock()), load: loadFacts(), memory: memoryFacts() });
  await picture('menu', { still: true });
  await tap('#sticky-intro-race');
  await openingRace();
  const shot = (name) => () => picture(name);
  await drive('the finish line', { kind: 'race' }, (v) => !['racing', 'countdown', 'grid'].includes(v.race.phase),
    { limit: 1500, progress: (v) => v.race.s, marks: [[120, shot('race-start')], [1500, shot('race-embarcadero')], [2700, shot('race-wharf')], [4600, shot('race-fort-mason')]] });
  await picture('finish');
  const end = await until('the race result', (v) => v.race.phase === 'idle' && v.race.result, 40);
  log('race', { place: end.race.result.position, of: end.race.result.order.length, seconds: r1(end.race.seconds), memory: memoryFacts() });

  const booked = await until('the pickup', (v) => v.fare.phase === 'pickup' && v.fare.target, 30);
  log('booked', { from: booked.fare.booking?.pickup, to: booked.fare.booking?.drop, quote: booked.fare.quote, metres: Math.round(booked.route.length) });
  await picture('pickup');
  const aboard = await drive('the rider to get in', stopAt(booked.fare.target), (v) => v.fare.phase === 'drop', { limit: 600, progress: (v) => v.route.s });
  log('boarded', { left: r1(aboard.fare.left) });
  await picture('boarded');

  const target = aboard.fare.target, from = aboard.route.s, part = (f) => from + (target.s - from) * f;
  const away = async () => {
    // (the Mac opens another app now, and this one again some seconds later)
    LT.wasAway = false;
    log('away', { seconds: 20, ...LT.brief() });
    await until('the app to come back', () => LT.wasAway && !document.hidden, 45);
    await sleep(1200);
    log('back', LT.brief());
    await picture('back');
    if (!document.getElementById('options').hidden) { await sleep(1500); await tap('#menu'); }
  };
  await drive('the drop-off', stopAt(target), (v) => v.fare.phase === 'complete' || (v.fare.phase !== 'drop'), { limit: 1800, progress: (v) => v.route.s,
    marks: [[part(.12), shot('fare-marina')], [part(.28), away], [part(.45), shot('fare-presidio')], [part(.7), shot('fare-crissy')], [part(.93), shot('fare-fort-point')]] });
  const done = pt.view();
  log('dropped', { phase: done.fare.phase, left: r1(done.fare.left), receipt: done.receipt ?? null, memory: memoryFacts() });
  await picture('dropped');
  if (done.fare.phase !== 'complete') throw new Stop('The fare ended as "' + done.fare.phase + '"');
  pt.setGoal({ kind: 'idle' });
  await until('the results card', () => card(), 60);
  await sleep(1500);
  log('results', card());
  await picture('results', { still: true });
  await tap('.sticky-card[data-kind="sticky-run-card"] button.go');
  await openingRace('-again');
  await drive('a minute of the second race', { kind: 'race' }, (v) => v.race.s > 700, { limit: 300, progress: (v) => v.race.s });
  // The phone ends the page while the player is in another app: the next page goes on from this street.
  LT.plan({ page: LT.page, kill: true });
  await sleep(5500); // (the game keeps its place every five seconds)
  log('kill', LT.brief());
  await sleep(60_000);
  throw new Stop('The page was not ended');
}
async function goOn() {
  await until('the start menu', (v) => v.ready && v.mode === 'intro' && cityReady() && enabled('drive'), 240);
  const text = (sel) => document.querySelector(sel)?.textContent?.trim() ?? null;
  log('menu', { ms: Math.round(clock()), button: text('#drive'), line: text('.itinerary'), second: text('#come-back-fresh'), from: window.__fcComeBack?.info?.() ?? null, load: loadFacts() });
  await picture('go-on-menu', { still: true });
  await tap('#drive');
  await until('the street', (v) => v.mode === 'driver', 60);
  await sleep(1500);
  log('went-on', { note: text('#sticky-finish-note'), ...LT.brief() });
  await picture('go-on-street', { still: true });
}

document.addEventListener('visibilitychange', () => { if (document.hidden) LT.wasAway = true; });
(async () => {
  const beat = LT.native.every(() => { if (!document.hidden) log('look', { ...LT.brief(), ...LT.frames() }); }, 5000);
  try {
    pt.setSkill(LT_OPTIONS.skill, LT_OPTIONS.seed);
    await (LT.stage === 'loop' ? playLoop() : goOn());
    log('end', { ok: LT.expected });
  } catch (error) {
    log('failed', { why: error instanceof Stop ? error.message : String(error?.stack ?? error).slice(0, 600), ...LT.brief(), findings: pt.takeFindings().slice(-6) });
    await picture('failed', { still: true });
    log('end', { ok: false });
  } finally { clearInterval(beat); try { pt.setGoal({ kind: 'idle' }); LT.hands.lift(); } catch { /* the page is going */ } }
})();
