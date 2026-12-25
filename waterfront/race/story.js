// Race Dax, the story around the race (M5 "Dax talks", M6 "the Presidio chase", M4 rest: traffic).
// race/index.js owns the race; this module adds, through a few hooks there:
//  - Dax's voice: every caption the race shows ("Dax: ..." or "Bay FM: ...") is also spoken, and the
//    race's events (passes, crashes, boosts, drifts, a close finish, the chase) ask for lines of the
//    taunt script (dax-lines.mjs) through the voice queue (voice.mjs). The voice is a recording
//    (waterfront/voices), only while the game's sound is on, the tab is seen and the game is not
//    muted. A line with no recording is the subtitle alone (the built-in voice only with ?robotVoice=1).
//  - The chase (chase.mjs, chase-course.mjs): after the line at Marina Green on the north course the
//    loser runs into the Presidio and the winner hunts him to Fort Point. The race reducer waits in its
//    banner while the chase runs; then its result card shows the chase's money line.
//  - Traffic on the course (race-traffic.mjs): the street's cars stay in a race, thinned; the pinch
//    and the grid are kept clear; traffic gives way to the rivals as it does to the player.
import { createVoice, request, heard, newRace } from './voice.mjs';
import { CHASE, createChase, stepChase, chaseText, chasePace, hunterPace } from './chase.mjs';
import { buildChaseCourse, chaseBarrier } from './chase-course.mjs';
import * as T from 'three';
import { createDax, daxCircles } from './rival-driver.mjs';
import { createProgress, advanceProgress, COURSE } from './course.mjs';
import { FIELD, stepRivals, carView } from './field.mjs';
import { raceAutopilot } from './autopilot.mjs';
import { PLAYER_DRIVE } from './tune.mjs';
import { pipsReady, firing } from './boost.mjs';
import { voiceFor } from '../voices/lines.mjs';
import { robotVoiceOn } from '../voices/robot.mjs';

/** The Bay FM host the player picked (radio.js keeps it in bayFmHost): the race's Bay FM line uses that voice. */
function bayFmHost() {
  try { return globalThis.localStorage?.getItem('bayFmHost') === 'b' ? 'b' : 'a'; } catch { return 'a'; }
}

/** Dax's on-device voice: the first male English voice found (the radio's host B list), pitched up a little. */
const MALE = [/\bevan\b/i, /\btom\b/i, /\balex\b/i, /aaron/i, /nathan/i, /daniel/i, /oliver/i, /\bguy\b/i, /davis/i, /david/i, /\bmark\b/i, /\bfred\b/i, /\breed\b/i, /\beddy\b/i, /\bmale/i];
const FEMALE = [/samantha/i, /karen/i, /\bava\b/i, /allison/i, /susan/i, /\bzoe\b/i, /serena/i, /moira/i, /tessa/i, /\baria\b/i, /jenny/i, /zira/i, /female/i];
export function pickVoice(voices, who) {
  const english = voices.filter((v) => v.localService && /^en[-_]/i.test(v.lang));
  for (const name of who === 'Dax' ? MALE : FEMALE) { const v = english.find((c) => name.test(c.name)); if (v) return { voice: v, pitch: who === 'Dax' ? 1.12 : 1 }; }
  const v = english.find((c) => c.default) ?? english[0];
  return v ? { voice: v, pitch: who === 'Dax' ? .85 : 1.15 } : null;
}

/**
 * deps: { HZ, meter, audio() (street audio or null), $, ground, world, body, roads, north (the north
 * route), finishS (its finish metre), onGrid(pose, route), onEnd(), seedOf, muted() (?mute=1) }.
 */
export function createStory(deps) {
  const { HZ } = deps;
  let voice = createVoice(7), spoken = 0, lastSpoken = null;
  const log = [];
  // ------------------------------------------------------------------ voice
  function audible() {
    const doc = globalThis.document;
    if (doc?.hidden || deps.muted?.()) return false;
    const a = deps.audio?.();
    return Boolean(a && (a.audible ? a.audible() : false));
  }
  // Dax's lines and the race's Bay FM line are recordings (waterfront/voices, played on the street
  // audio's bus). A line with no recording is the caption alone; the browser's built-in voice reads
  // it only with ?robotVoice=1 (voices/robot.mjs).
  function speak(who, text) {
    lastSpoken = { who, text, spoken: false, source: 'caption', voice: null };
    if (!audible()) return;
    const voice = voiceFor(who, { host: bayFmHost() });
    if (deps.audio?.()?.voiceLine?.(voice, text, { gain: who === 'Dax' ? .85 : .75 })) {
      spoken++;
      Object.assign(lastSpoken, { spoken: true, source: 'recording', voice });
      return;
    }
    if (robotVoiceOn()) speakBuiltIn(who, text);
  }
  function speakBuiltIn(who, text) {
    const synth = globalThis.speechSynthesis, U = globalThis.SpeechSynthesisUtterance;
    if (!synth || typeof U !== 'function') return;
    const pick = pickVoice(synth.getVoices?.() ?? [], who);
    if (!pick) return;
    const u = new U(text);
    u.voice = pick.voice; u.lang = pick.voice.lang; u.pitch = pick.pitch; u.rate = who === 'Dax' ? 1.12 : 1; u.volume = .8;
    // (Dax over the radio: a race line takes the voice from a street shout or a host break)
    if (synth.speaking || synth.pending) synth.cancel();
    synth.speak(u);
    spoken++;
    Object.assign(lastSpoken, { spoken: true, source: 'built-in' });
  }
  /** The race showed a caption (index.js say): speak it, and count it for the gap between lines. True when it is heard. */
  function said(who, text, tick) { voice = heard(voice, tick); speak(who, text); return lastSpoken.spoken; }
  /** An event of the race asks for a line: returns its text (index.js says it) or null. */
  function line(trigger, tick, askedAt = tick, scene = undefined) {
    const r = request(voice, trigger, tick, askedAt, scene);
    voice = r.voice;
    if (r.line) log.push({ tick, trigger, id: r.line.id });
    if (log.length > 80) log.shift();
    return r.line?.text ?? null;
  }
  // ------------------------------------------------------------------ chase
  let course = null; // built on the first chase
  let chase = null, armed = null, dax = null, you = null, money = null, chaseLog = [], lastResult = null, letGo = false, fade = 0;
  const courseOf = () => (course ??= buildChaseCourse(deps.roads, deps.finishS));
  function arm(result) { armed = result; }
  function cancel() { armed = null; if (chase) end(); }
  const targetOffset = (s) => { const r = courseOf().route; return r.lane(s) - (r.street(s).oneway ? COURSE.slot : 2.4); };
  /**
   * The chase begins (index.js, at the end of the banner): the cars are staged on the chase route. The
   * runner stands `startGap` m ahead of the line, the hunter on it; both are held for the honk.
   * Returns Dax (a new rival on the chase route) and the player's pose.
   */
  function begin({ daxCar, daxSeed, tune, raceId }) {
    const c = courseOf(), r = c.route;
    const won = armed.won;
    chase = createChase({ won, startS: c.startS, endS: c.endS, raceId });
    const runnerS = c.startS + CHASE.startGap, hunterS = c.startS + 4;
    const dS = won ? runnerS : hunterS, pS = won ? hunterS : runnerS;
    const dLane = targetOffset(dS) - (won ? 0 : 1.5), pLane = targetOffset(pS) + (won ? 0 : -1.5);
    const dp = r.at(dS, dLane);
    dax = createDax(r, { s: dS, offset: dLane, seed: daxSeed, ground: deps.ground, tireHeight: deps.body?.tireHeight, tune });
    void daxCar;
    const pp = r.at(pS, pLane);
    you = createProgress(pS);
    money = null; letGo = false; fade = 0;
    voice = newRace(voice);
    deps.onGrid({ x: pp.x, z: pp.z, heading: pp.heading, y: deps.ground(pp.x, pp.z) }, r);
    armed = null;
    chaseLog = [{ type: 'begin', role: chase.role, startS: Math.round(c.startS), endS: Math.round(c.endS), dax: { x: +dp.x.toFixed(1), z: +dp.z.toFixed(1) } }];
    ensureHud();
    showBarrier(true);
    return { dax, text: line(won ? 'chaseStartHunt' : 'chaseStartRun', Infinity) };
  }
  /**
   * One sim tick of the chase. ctx: { car (the player's), walker, dt, tick }. Returns { dax, say: [text], done }.
   */
  function tick({ car, walker = null, dt, tick: tk }) {
    const c = courseOf(), r = c.route, out = [];
    const nearYou = r.nearest(car.x, car.z, you.s);
    you = advanceProgress(you, nearYou, []);
    const nearDax = r.nearest(dax.car.x, dax.car.z, dax.progress.s);
    const on = chase.phase === 'on';
    // Dax: the runner or the hunter, through the same driver as in the race (field.mjs stepRivals).
    const playerOn = on ? carView('player', walker ? { ...car, speed: 0, lateral: 0 } : car, nearYou) : null;
    const gap = chase.runner === 'dax' ? nearDax.s - nearYou.s : nearYou.s - nearDax.s;
    const pace = chase.runner === 'dax' ? chasePace(chase, gap) : hunterPace(gap);
    const done = chase.phase === 'done' || chase.phase === 'over';
    const obstacles = (point) => [...(deps.body?.obstacles?.(point) ?? []).filter((o) => !o.dax), ...(deps.trafficAhead?.(point) ?? [])];
    const rs = stepRivals([{ key: 'race:dax', entry: FIELD[0], d: dax }], {
      route: r, world: deps.world, dt, racing: on, hold: !on, finish: done ? -Infinity : c.endS + 60, gates: [], targetOffset,
      done: () => done, viewer: { x: car.x, z: car.z }, boostSpots: [], feel: deps.body?.feel ?? null, tireHeight: deps.body?.tireHeight ?? (() => 0), ground: deps.ground,
      player: playerOn, people: (p) => obstacles(p).filter((o) => o.person), obstacles: (p) => [...obstacles(p), ...(walker ? [] : [])], pace: () => pace, leadS: () => gap / 20, cells: () => [] });
    dax = rs.list[0].d;
    for (const e of rs.events) if (['missed-turn', 'reset', 'wall', 'spun', 'flip'].includes(e.type) || (e.type === 'reset')) chaseLog.push({ type: e.type, tick: tk, s: Math.round(nearDax.s), why: e.why ?? null, speed: e.speed ? +e.speed.toFixed(1) : undefined, v: +Math.hypot(dax.car.speed, dax.car.lateral ?? 0).toFixed(1), at: e.at ?? undefined, phase: chase.phase });
    // The chase rule.
    const hunter = chase.hunter === 'player' ? { s: you.best, d: nearYou.d } : { s: dax.progress.best, d: nearDax.d };
    const runner = chase.runner === 'player' ? { s: you.best, d: nearYou.d } : { s: dax.progress.best, d: nearDax.d };
    const st = stepChase(chase, { hunterS: hunter.s, runnerS: runner.s, hunterD: hunter.d, runnerD: runner.d, dist: Math.hypot(dax.car.x - car.x, dax.car.z - car.z), letGo, dt });
    chase = st.chase; letGo = false;
    const hunt = chase.role === 'hunt';
    for (const e of st.events) {
      chaseLog.push({ type: e.type, tick: tk, how: e.how, gap: Math.round(chase.gapM), t: +chase.t.toFixed(2) });
      if (e.type === 'go') deps.audio?.()?.raceChime?.('go');
      if (e.type === 'close') { const t = line(hunt ? 'chaseCloseHunt' : 'chaseCloseRun', tk); if (t) out.push(t); }
      if (e.type === 'gap') { const t = line(hunt ? 'chaseGapHunt' : 'chaseGapRun', tk); if (t) out.push(t); }
      if (e.type === 'halfway') { const t = line('chaseHalfway', tk); if (t) out.push(t); }
      if (e.type === 'caught' || e.type === 'escaped') {
        const trig = e.how === 'let-go' ? (hunt ? 'letGoHunt' : 'letGoRun') : (e.type === 'caught' ? 'caught' : 'escaped') + (hunt ? 'Hunt' : 'Run');
        const t = line(trig, tk); if (t) out.push(t);
        money = { cents: e.cents, outcome: e.type, how: e.how, role: chase.role };
        if (e.cents) Promise.resolve(deps.meter.adjust('race:chase:' + chase.raceId + ':' + tk, e.cents)).catch(() => {});
        lastResult = { ...money, seconds: +chase.seconds.toFixed(1), closest: Number.isFinite(chase.closest) ? +chase.closest.toFixed(1) : null };
      }
      if (e.type === 'over') { end(); return { dax, say: out, done: true }; }
    }
    // Places on the way (the Presidio gate, Marine Dr).
    for (const p of c.places) if (on && runner.s >= p.s && !chaseLog.some((l) => l.place === p.trigger)) {
      chaseLog.push({ place: p.trigger, tick: tk });
      const t = line(p.trigger, tk); if (t) out.push(t);
    }
    // The player's car stays where it is at the end; Dax pulls over (caught) or drives off (escaped).
    return { dax, say: out, done: false };
  }
  // The barrier across Marine Dr past the Fort Point gate (chase-course.mjs chaseBarrier): drawn and solid while a chase runs.
  let barrier = null, barrierView = null;
  function showBarrier(on) {
    if (on && !barrier) barrier = chaseBarrier(courseOf());
    if (on && !barrierView && deps.scene) barrierView = barrierMesh(barrier, deps.ground, deps.scene);
    if (barrierView) barrierView.visible = on;
  }
  function end() {
    showBarrier(false);
    chase = null; dax = null; you = null;
    deps.onEnd?.();
    showHud(false);
  }
  // ------------------------------------------------------------------ HUD
  let hudBox = null, hudText = null, hudMeter = null, hudBtn = null;
  function ensureHud() {
    const doc = globalThis.document;
    if (!doc || hudBox) return;
    hudBox = doc.createElement('div');
    hudBox.id = 'race-chase';
    hudBox.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:30;background:rgba(18,10,16,.82);color:#ffe9f4;font:600 15px/1.3 system-ui,sans-serif;'
      + 'padding:8px 14px 10px;border-radius:10px;border-bottom:3px solid #d4127a;min-width:260px;text-align:center;pointer-events:auto';
    hudText = doc.createElement('div');
    const bar = doc.createElement('div');
    bar.style.cssText = 'height:6px;background:rgba(255,255,255,.18);border-radius:3px;margin-top:6px;overflow:hidden';
    hudMeter = doc.createElement('div');
    hudMeter.style.cssText = 'height:100%;width:0;background:#ff4fa8';
    bar.append(hudMeter);
    hudBtn = doc.createElement('button');
    hudBtn.type = 'button';
    hudBtn.id = 'race-chase-out';
    hudBtn.style.cssText = 'margin-top:8px;font:600 13px system-ui,sans-serif;padding:4px 10px;border-radius:6px;border:1px solid #ff9fcd;background:transparent;color:#ffd6ea;cursor:pointer';
    hudBtn.onclick = () => { letGo = true; };
    hudBox.append(hudText, bar, hudBtn);
    hudBox.hidden = true;
    doc.body.append(hudBox);
  }
  function showHud(on) { if (hudBox && hudBox.hidden === on) hudBox.hidden = !on; }
  function hud() {
    if (!chase) { showHud(false); return; }
    ensureHud();
    if (!hudBox) return;
    showHud(true);
    const hunt = chase.role === 'hunt';
    const text = chase.phase === 'staged' ? (hunt ? 'Dax runs for Fort Point · catch him for $200' : 'Run! Make Fort Point and the $1,000 is forgotten')
      : chase.phase === 'on' ? chaseText(chase)
        : money ? (money.outcome === 'caught' ? (hunt ? 'Caught him · +$200' : 'Dax caught you · the $1,000 stands') : (hunt ? 'Dax got away' : 'You got away · the $1,000 is cancelled')) : '';
    if (hudText.textContent !== text) hudText.textContent = text;
    hudMeter.style.width = (100 * (chase.meter ?? 0)).toFixed(1) + '%';
    const label = hunt ? 'Let him go' : 'Pull over';
    if (hudBtn.textContent !== label) hudBtn.textContent = label;
    hudBtn.hidden = chase.phase !== 'on';
    // (the race's own status line steps aside while the chase runs; a short fade at the staged start)
    const st = deps.$('race-status'); if (st && !st.hidden) st.hidden = true;
    const sd = deps.$('race-standings'); if (sd && !sd.hidden) sd.hidden = true;
    const cnt = deps.$('race-count'); if (cnt && !cnt.hidden && chase.phase !== 'staged') cnt.hidden = true;
    if (chase.phase === 'staged') {
      const f = deps.$('race-fade'), o = String(Math.max(0, 1 - chase.t / .5).toFixed(3));
      if (f && f.style.opacity !== o) f.style.opacity = o;
      if (cnt) { cnt.hidden = false; cnt.textContent = hunt ? 'Catch Dax' : 'Run'; cnt.className = 'go'; }
    }
  }
  /** The result card's chase rows: [label, value]. */
  function resultRows() {
    if (!lastResult) return [];
    const hunt = lastResult.role === 'hunt';
    return [['Chase', (lastResult.outcome === 'caught' ? (hunt ? 'caught Dax' : 'caught') : (hunt ? 'he got away' : 'got away')) + (lastResult.cents ? ' · +$' + (lastResult.cents / 100).toLocaleString('en-US') : ' · $0')]];
  }
  /** A test driver for the chase (raceTest autopilot { race: true }): the race autopilot on the chase route. */
  function autopilot(auto, car3) {
    if (!chase || chase.phase !== 'on' || !auto?.race) return null;
    const r = courseOf().route;
    return { ...auto, drive: (car) => {
      const pos = r.nearest(car.x, car.z, you?.s);
      // (running from Dax on a test drive: full pace; hunting: full pace, aimed at his line)
      return raceAutopilot(r, car, pos, { ...PLAYER_DRIVE, cruise: auto.cruise ?? 60, drift: auto.drift !== false, boost: auto.boost !== false,
        pips: pipsReady(car3.boost), firing: firing(car3.boost), drifting: car3.drift.phase === 'drift', lane: auto.chaseLane ?? undefined });
    } };
  }
  return {
    said, line, arm, cancel, begin, tick, hud, resultRows, autopilot,
    armed: () => Boolean(armed),
    chasing: () => Boolean(chase),
    // (held for the honk at the staged start; the player who runs through the Fort Point gate pulls up before the barrier, 68 m on)
    brakesHeld: () => Boolean(chase && (chase.phase === 'staged' || (chase.phase !== 'on' && chase.how === 'gate' && chase.runner === 'player'))),
    letGo() { letGo = true; },
    /** The chase-end barrier's bollards near `point` while a chase runs (index.js obstacles: every car meets them). */
    obstacles(point) {
      if (!chase || !barrier) return [];
      return barrier.posts.filter((p) => Math.abs(p.x - point.x) < 16 && Math.abs(p.z - point.z) < 16).map((p) => ({ ...p }));
    },
    dax: () => dax,
    course: () => courseOf(),
    info: () => ({
      voice: { spoken, last: lastSpoken, lines: log.slice(-20), audible: audible() },
      chase: chase && { phase: chase.phase, role: chase.role, t: +chase.t.toFixed(2), meter: +chase.meter.toFixed(3), gapM: +chase.gapM.toFixed(1), closest: Number.isFinite(chase.closest) ? +chase.closest.toFixed(1) : null,
        you: you && Math.round(you.best), dax: dax && { s: Math.round(dax.progress.best), v: +Math.hypot(dax.car.speed, dax.car.lateral ?? 0).toFixed(1), x: +dax.car.x.toFixed(1), z: +dax.car.z.toFixed(1), missed: dax.missedTurns ?? 0, resets: dax.resets } },
      armed, lastResult, log: chaseLog.slice(-30), barrier: barrier && { s: Math.round(barrier.s), posts: barrier.posts.length, shown: Boolean(barrierView?.visible) }, course: course && { startS: Math.round(course.startS), endS: Math.round(course.endS), length: Math.round(course.length) },
    }),
  };
}

/** The barrier's look: red and white striped rails on posts across the road, and a sign. */
function barrierMesh(b, ground, scene) {
  const g = new T.Group();
  g.name = 'race:chase-barrier';
  const canvas = globalThis.document?.createElement('canvas');
  let map = null;
  if (canvas) {
    canvas.width = 256; canvas.height = 32;
    const c = canvas.getContext('2d');
    for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#f4f1ea' : '#c8202a'; c.beginPath(); c.moveTo(i * 32, 32); c.lineTo(i * 32 + 16, 0); c.lineTo(i * 32 + 48, 0); c.lineTo(i * 32 + 32, 32); c.fill(); }
    map = new T.CanvasTexture(canvas); map.wrapS = T.RepeatWrapping; map.colorSpace = T.SRGBColorSpace;
  }
  const len = Math.hypot(b.right.x - b.left.x, b.right.z - b.left.z);
  if (map) map.repeat.set(len / 1.6, 1);
  const rail = new T.MeshStandardMaterial({ color: '#ffffff', map, roughness: .6 });
  const post = new T.MeshStandardMaterial({ color: '#2b2f33', roughness: .5, metalness: .4 });
  const mx = (b.left.x + b.right.x) / 2, mz = (b.left.z + b.right.z) / 2, y = ground(mx, mz);
  for (const h of [.55, 1.0]) {
    const m = new T.Mesh(new T.BoxGeometry(len, .22, .08), rail);
    m.position.set(mx, y + h, mz); m.rotation.y = -b.heading; m.castShadow = true;
    g.add(m);
  }
  for (const p of b.posts.filter((_, i, a) => i % 4 === 0 || i === a.length - 1)) {
    const m = new T.Mesh(new T.CylinderGeometry(.07, .07, 1.2, 8), post);
    m.position.set(p.x, ground(p.x, p.z) + .6, p.z); g.add(m);
  }
  scene.add(g);
  return g;
}
