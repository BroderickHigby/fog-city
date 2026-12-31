// S3, the daily shift in the game. main.js makes one call, attachDaily(ctx), after attachSticky:
//   ctx = { $, scene, race, meter, roads, ground, params, get(): { mode, car, walking, menuOpen, vehicles },
//           act: { chooseMode(mode), place(pose) } }
// "Today's shift" starts from the start menu (a card in #intro).
// Every player gets the same 3 fares and race today (daily.mjs). The shift runs its own fares: an
// arrow and a beacon to the pick-up, a stop there boards the passenger, the fare clock runs to the
// drop-off; the combo is the fare run's. Then the day's race (race.test({ course, stake: 'dax' })). The end card
// shows the daily total, today's best, the streak, and with ?board=1 the rank and the top 10.
// With no board (or no ?board=1) everything but the shared board works, and no request is made.
import * as THREE from 'three';
import { dailyShift, sfDay, addDays, dayEnds, untilText, DAY_RULES, DATA_VERSION } from './daily.mjs';
import { startRun, pickUp, tickRun, styleRun, dropOff, raceDone, dailyTotal, runParts, payWallet, leaveRun } from './run.mjs';
import { DAILY_KEY, UNLOCKS_KEY, parseDaily, streakOn, nextAttempt, recordFinish, setRank, historyRow, appendUnlock, mergeServerHistory } from './streak.mjs';
import { createStyle, stepStyle, multiplier, LABELS } from '../sticky/combo.mjs';
import { MOODS } from '../sticky/fare-run.mjs';
import { createDailyView, money, moneyCents } from './daily-view.js';
import { settledStake } from './stake.mjs';
import { emitGameEvent } from '../game-events.mjs';
import { whenAsked, whenThrough } from '../menu-starts/asked.mjs';

const REACH = 13; // a stop this close to the spot boards or drops the passenger (m)
const STOPPED = 2.5; // and this slow (m/s)
const POLL_MS = 3000; // the board's refresh while the end card or the board is open
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function attachDaily(ctx) {
  const { $, scene, race, meter, roads, ground = () => 0, params = new URLSearchParams(location.search), get, act } = ctx;
  let storage = null;
  try { storage = globalThis.localStorage; } catch { storage = null; }
  const read = (k) => { try { return storage?.getItem(k) ?? null; } catch { return null; } };
  const write = (k, v) => { try { storage?.setItem(k, v); } catch { /* storage is optional */ } };
  let record = parseDaily(read(DAILY_KEY));
  const save = () => write(DAILY_KEY, JSON.stringify(record));
  const paid = new Set(record.paid);

  // the shared board: only with ?board=1, through the profile client (waterfront/profile)
  const boardOn = params.get('board') === '1';
  const client = boardOn ? globalThis.__fogProfile?.client ?? null : null;
  let online = false, serverSkew = 0;

  const view = createDailyView({ $ });
  const now = () => Date.now() + serverSkew;
  // (?perf&dailyDay=YYYY-MM-DD: another day's shift, for tests and pictures of each day rule)
  const testDay = params.has('perf') && /^\d{4}-\d{2}-\d{2}$/.test(params.get('dailyDay') ?? '') ? params.get('dailyDay') : null;
  let day = testDay ?? sfDay(now()), shift = null, shiftError = null;
  function loadShift() {
    try { shift = dailyShift(day, { roads }); shiftError = shift ? null : 'no shift'; } catch (error) { shiftError = error; console.warn('Daily shift unavailable', error); shift = null; }
  }
  loadShift();

  // ------------------------------------------------------------ the beacon over the target
  const beacon = new THREE.Group();
  beacon.name = 'daily-beacon';
  const unlit = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false });
  const column = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.6, 60, 24, 1, true), unlit(0xf7c774, .5));
  column.position.y = 30;
  column.renderOrder = 5;
  const ring = new THREE.Mesh(new THREE.RingGeometry(3.2, 4.4, 40), unlit(0xffe2a6, .9));
  ring.rotation.x = -Math.PI / 2; ring.position.y = .25;
  beacon.add(column, ring);
  beacon.visible = false;
  scene?.add(beacon);

  // ------------------------------------------------------------ weather for the day rule
  let weatherBefore = null;
  function setWeather(id) {
    const picker = $('weather');
    if (!picker || !id || picker.value === id) return;
    picker.value = id;
    picker.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // ------------------------------------------------------------ the run
  let run = null, style = createStyle(), started = null, moveNote = null, endView = null, lastResult = null, raceAsked = 0, raceStartedId = null;
  const today = () => (record.lastDay && record.lastDay > day ? record.lastDay : day);
  const bestToday = () => record.days[day]?.best ?? 0;

  function begin() {
    if (!shift) return false;
    view.closeSheet(); endView = null; stopPoll();
    document.body.classList.remove('daily-end');
    if (get().mode !== 'driver') act.chooseMode('driver');
    const ph = race.info().phase;
    if (ph === 'result' || ph === 'banner') race.stop(get().car);
    const a = nextAttempt(record, day);
    record = a.daily; save();
    run = startRun(shift, a.attempt);
    style = createStyle();
    raceAsked = 0; raceStartedId = null; lastResult = null;
    const rule = DAY_RULES[shift.rule];
    weatherBefore = $('weather')?.value ?? null;
    if (rule.weather) setWeather(rule.weather);
    act.place({ x: shift.start.x, z: shift.start.z, heading: shift.start.heading });
    document.body.classList.add('daily-on');
    // (a player the board could not make while the city loaded is made now)
    started = client ? (client.name || client.off ? Promise.resolve() : client.ensurePlayer()).then(() => client.startDaily(day)).catch(() => ({ offline: true })) : null;
    const f = shift.fares[0];
    view.toast("Today's shift", rule.id === 'clear' ? 'Pick up on ' + f.pickup.street + '.' : rule.name + '. Pick up on ' + f.pickup.street + '.', rule.name, 4.5);
    return true;
  }

  function target() {
    if (!run || !shift) return null;
    if (run.phase === 'pickup') return { ...shift.fares[run.step].pickup, label: 'Pick-up' };
    if (run.phase === 'drop') return { ...shift.fares[run.step].drop, label: 'Drop-off' };
    return null;
  }

  function startRace() {
    const ph = race.info().phase;
    if (ph !== 'idle' && ph !== 'offered') return false;
    const ok = race.test({ course: shift.race.course, stake: 'dax' });
    if (ok) raceStartedId = race.info().raceId;
    return ok;
  }

  async function finish(info) {
    const result = info?.field?.result;
    run = raceDone(run, result?.position ?? 8, { forfeit: info?.how === 'forfeit' });
    const total = dailyTotal(run), parts = runParts(run), done = run;
    const finishDay = run.day;
    // (the race's $1,000 stake against Dax, settled by the race itself: shown on the end card, not in the total)
    const stake = settledStake(race.info());
    const rec = recordFinish(record, finishDay, total);
    record = rec.daily;
    emitGameEvent('daily', { day: finishDay, total, streak: rec.daily.streak ?? null, position: result?.position ?? null });
    // (the fares go to the wallet once per day and attempt; the race paid its own purse)
    payWallet(done, meter, paid).then(() => { record = { ...record, paid: [...paid].slice(-50) }; save(); }).catch(() => {});
    record = { ...record, paid: [...paid].slice(-50) }; save();
    for (const r of rec.rewards) {
      Promise.resolve(meter.adjust(`daily:streak:${r.days}:${record.streakFrom}`, r.cents)).catch(() => {});
      write(UNLOCKS_KEY, JSON.stringify(appendUnlock(read(UNLOCKS_KEY), { ...r.unlock, source: 'streak', days: r.days, at: Date.now() })));
      view.toast(r.days + '-day streak!', '+' + money(r.cents) + ' · ' + r.name + ' unlocked', 'Streak reward', 6, true);
    }
    run = null;
    beacon.visible = false;
    document.body.classList.remove('daily-on');
    document.body.classList.add('daily-end');
    if (weatherBefore && DAY_RULES[done.rule].weather) setWeather(weatherBefore);
    lastResult = { day: finishDay, total, best: rec.best, isBest: rec.isBest, fares: parts.fares, purse: parts.purse, position: parts.position, streak: rec.streak,
      you: client?.name ?? null, boardOn, history: historyRow(record, finishDay), rule: done.rule, stake, rank: null, players: null, top: null };
    endView = view.endCard(lastResult, { again: () => { leaveRace(); begin(); }, free: freeDrive });
    // the board: the finish, then the live top every 3 seconds while the card is open
    if (client) {
      const s = await started;
      if (s?.ok) {
        const r = await client.finishDaily(s.data.runToken, finishDay, total, parts, DATA_VERSION);
        if (r.ok) {
          online = true;
          record = setRank(record, finishDay, r.data.rank, r.data.players); save();
          lastResult = { ...lastResult, rank: r.data.rank, players: r.data.players, top: r.data.top, best: Math.max(lastResult.best, r.data.best.total) };
          endView?.update(lastResult);
        } else if (!r.offline) { lastResult = { ...lastResult, boardNote: 'Not counted on the board: ' + r.message + ' Saved on this device.' }; endView?.update(lastResult); }
      }
      startPoll();
    }
  }
  /** The player is done with the shift (E, the Menu, or out of its race): it ends where the car is. No card and nothing lost:
   *  the fares driven are paid, the day's best stays, and the shift can be started again. */
  function leave() {
    if (!run) return false;
    const left = leaveRun(run), rule = DAY_RULES[run.rule];
    payWallet(left, meter, paid).then(() => { record = { ...record, paid: [...paid].slice(-50) }; save(); }).catch(() => {});
    record = { ...record, paid: [...paid].slice(-50) }; save();
    run = null; moveNote = null; raceStartedId = null;
    beacon.visible = false;
    view.hud(null);
    document.body.classList.remove('daily-on');
    if (weatherBefore && rule?.weather) setWeather(weatherBefore);
    refreshMenu();
    return true;
  }
  function leaveRace() { const ph = race.info().phase; if (ph === 'result' || ph === 'banner') race.stop(get().car); }
  function closeEnd() { view.closeSheet(); endView = null; stopPoll(); document.body.classList.remove('daily-end'); refreshMenu(); }
  /** The end card closed: its button "Free drive", Esc and the controller's B. The race's own result goes with it (B left it up, with the list after a race). */
  function freeDrive() { leaveRace(); closeEnd(); }

  // ------------------------------------------------------------ the board: live while a sheet is open
  let pollTimer = 0, boardTab = 'today', boardData = null;
  function startPoll() { stopPoll(); if (client) pollTimer = setInterval(pollOnce, POLL_MS); }
  function stopPoll() { clearInterval(pollTimer); pollTimer = 0; }
  async function pollOnce() {
    if (!client || document.hidden || !view.sheet) { if (!view.sheet) stopPoll(); return; }
    const kind = view.sheet, d = kind === 'board' && boardTab === 'yesterday' ? addDays(day, -1) : (lastResult?.day ?? day);
    const r = await client.dailyTop(d);
    if (!r.ok) { online = false; return; }
    online = true;
    const you = client.name, mine = r.data.entries.find((e) => e.name === you);
    if (view.sheet === 'end' && endView) {
      lastResult = { ...lastResult, top: r.data.entries, rank: mine?.rank ?? lastResult.rank, players: Math.max(lastResult.players ?? 0, r.data.entries.length) };
      endView.update(lastResult);
    } else if (view.sheet === 'board') {
      const key = JSON.stringify(r.data.entries);
      if (boardData?.key !== key) { boardData = { key, entries: r.data.entries }; drawBoard(); }
    }
  }
  function drawBoard() {
    view.boardPanel({ today: day, yesterday: addDays(day, -1), tab: boardTab, you: client?.name ?? null, entries: boardData?.entries ?? null, boardOn, history: historyRow(record, today()) },
      { tab: (t) => { boardTab = t; boardData = null; drawBoard(); pollOnce(); }, close: () => { view.closeSheet(); stopPoll(); } });
  }
  function openBoard() { boardTab = 'today'; boardData = null; drawBoard(); if (client) { pollOnce(); startPoll(); } }

  // ------------------------------------------------------------ the start-menu card and the fare run's entry
  function refreshMenu() {
    if (!shift) return;
    view.showMenuCard({ day, rule: DAY_RULES[shift.rule], streak: streakOn(record, day), best: bestToday(), until: untilText(dayEnds(day) - now()),
      ready: !$('drive')?.disabled, running: Boolean(run), online, boardOn, stepsDone: run ? run.step : record.days[day] ? 4 : 0 },
    { start: () => (run ? act.chooseMode('driver') : begin()), board: openBoard });
  }
  refreshMenu();
  // the board's day and history (online only)
  // (a board busy or slow while the city loads is asked again: 5 tries, 6 s apart)
  if (client) whenAsked(() => (async () => {
    let r = await client.daily();
    for (let i = 0; i < 4 && r.offline; i++) { await new Promise((ok) => setTimeout(ok, 6000)); r = await client.daily(); }
    if (r.ok) {
      online = true;
      serverSkew = r.data.now ? r.data.now - Date.now() : 0;
      if (r.data.day !== day && !testDay) { day = r.data.day; loadShift(); }
      const h = await client.history();
      if (h.ok) { record = mergeServerHistory(record, h.data.days); save(); }
    }
    refreshMenu();
  })().catch(() => {}));

  // ------------------------------------------------------------ the frame
  let last = performance.now(), menuAt = 0;
  function frame(t) {
    const dt = Math.min(.1, Math.max(0, (t - last) / 1000));
    last = t;
    try { tick(t, dt); } catch (error) { console.warn('Daily frame', error); }
    requestAnimationFrame(frame);
  }
  function tick(t, dt) {
    const g = get();
    view.tick(t);
    view.gamepad(() => { if (view.sheet === 'end') freeDrive(); else { view.closeSheet(); stopPoll(); } });
    // (the start-menu card: the countdown and the day roll over at San Francisco midnight)
    if (t - menuAt > 1000) {
      menuAt = t;
      const d = sfDay(now());
      if (d !== day && !run && !testDay) { day = d; loadShift(); }
      if (g.mode === 'intro' || view.menuCard?.start.disabled) refreshMenu();
    }
    if (!run) { view.hud(null); return; }
    const paused = g.mode === 'intro' || g.menuOpen || document.hidden;
    const info = race.info();
    // style moves: the fare run's combo (only in the fares, not in the race)
    if (run.phase === 'pickup' || run.phase === 'drop') {
      const bodies = [];
      for (const v of g.vehicles ?? []) {
        const c = v.state;
        if (!v.active || v.taken || Math.abs(c.x - g.car.x) > 30 || Math.abs(c.z - g.car.z) > 30) continue;
        bodies.push({ key: v.id, x: c.x, z: c.z, heading: c.heading, vx: Math.sin(c.heading) * c.speed, vz: -Math.cos(c.heading) * c.speed, hl: v.model?.dimensions?.halfLength ?? 2.3, hw: v.model?.dimensions?.halfWidth ?? .95 });
      }
      const st = stepStyle(style, g.car, paused ? 0 : dt, bodies);
      style = st.style;
      if (st.events.length && !g.walking && info.phase === 'idle') {
        run = styleRun(run, st.events);
        const e = st.events.at(-1);
        moveNote = { text: LABELS[e.type] + (e.type === 'crash' || e.type === 'scare' ? ' · combo lost' : ' · ×' + multiplier(run.chain)), until: t + 1800 };
      }
      if (!paused) run = tickRun(run, dt);
      const tg = target(), car = g.car, near = Math.hypot(tg.x - car.x, tg.z - car.z);
      if (near < REACH && Math.abs(car.speed ?? 0) < STOPPED && !g.walking) {
        if (run.phase === 'pickup') {
          run = pickUp(run, shift);
          const mood = MOODS.find((m) => m.id === run.current.mood);
          view.toast(mood.name, '“' + mood.line + '”', 'Passenger · fare ' + (run.step + 1) + ' of 3', 4.5);
        } else {
          const r = dropOff(run, shift);
          run = r.run;
          const p = r.pay;
          const tips = [p.speedTip && 'speed tip ' + moneyCents(p.speedTip), p.styleTip && 'style tip ' + moneyCents(p.styleTip), p.calm && 'smooth ride ' + moneyCents(p.calm)].filter(Boolean).join(' · ');
          view.toast('+' + moneyCents(p.total) + (p.multiplier > 1 ? '  ×' + p.multiplier : ''), p.late ? 'Late · no tip · combo lost' : tips || 'Fare paid', run.phase === 'race' ? 'Fare 3 paid · now the race' : 'Fare ' + run.step + ' paid', 3.5);
          if (run.phase === 'race') setTimeout(() => { if (run?.phase === 'race' && raceStartedId === null) startRace(); }, 1500);
        }
      }
      const tg2 = target();
      beacon.visible = Boolean(tg2);
      if (tg2) { beacon.position.set(tg2.x, ground(tg2.x, tg2.z), tg2.z); ring.scale.setScalar(1 + .12 * Math.sin(t / 220)); }
    } else beacon.visible = false;
    // the race: start it (again, if the game was busy), and its result
    if (run.phase === 'race') {
      if (raceStartedId === null && t - raceAsked > 2500) { raceAsked = t; startRace(); }
      if (raceStartedId !== null && info.phase === 'result' && info.field?.result && info.raceId === raceStartedId) { finish(info).catch((e) => console.warn('Daily finish', e)); return; }
      if (raceStartedId !== null && info.phase === 'idle' && info.raceId === raceStartedId) { leave(); return; }
    }
    // the HUD
    const tg = target(), car = g.walking ?? g.car;
    const cur = run.current, mood = cur && MOODS.find((m) => m.id === cur.mood);
    view.hud({
      label: run.phase === 'race' ? 'the race' : 'fare ' + (run.step + 1) + ' of 3', stepsDone: run.step, now: run.step,
      clock: cur ? cur.left : null, word: run.phase === 'race' ? 'Race!' : 'Pick-up', multiplier: multiplier(run.chain),
      cents: run.fares.reduce((n, f) => n + f.total, 0),
      note: moveNote && t < moveNote.until ? moveNote.text : mood ? mood.name + ': “' + mood.line + '”' : run.phase === 'pickup' ? 'Stop at the beacon on ' + tg.street : run.phase === 'race' ? (info.course?.name ?? 'The race') + ' · the purse counts' : null,
      target: tg && { label: tg.label, metres: Math.hypot(tg.x - car.x, tg.z - car.z), bearing: wrap(Math.atan2(tg.x - car.x, car.z - tg.z) - car.heading) },
    });
  }
  whenThrough(() => setTimeout(() => requestAnimationFrame(frame), 0)); // (menu-starts/asked.mjs)
  document.addEventListener('visibilitychange', () => { if (!document.hidden && view.sheet && client && !pollTimer) startPoll(); });

  const api = {
    info: () => ({ day, rule: shift?.rule ?? null, shift, error: shiftError ? String(shiftError) : null, online, boardOn, board: Boolean(client),
      run: run && { phase: run.phase, step: run.step, attempt: run.attempt, chain: run.chain, fares: run.fares.length, current: run.current && { ...run.current } },
      sheet: view.sheet, result: lastResult, beacon: { visible: beacon.visible, x: +beacon.position.x.toFixed(1), y: +beacon.position.y.toFixed(1), z: +beacon.position.z.toFixed(1), inScene: Boolean(beacon.parent) }, streak: streakOn(record, today()), record: structuredClone(record), polling: Boolean(pollTimer) }),
    begin, openBoard, closeEnd, leave, on: () => Boolean(run),
  };
  // (?perf test hooks: finish the fares at once, or set the whole result, for the board timing test)
  if (params.has('perf')) api.test = {
    /** Puts the taxi `back` m before the current target on its street, facing it (0: on the spot). */
    place(back = 35) {
      const tg = target();
      if (!tg) return false;
      act.place({ x: tg.x - Math.sin(tg.heading) * back, z: tg.z + Math.cos(tg.heading) * back, heading: tg.heading });
      return true;
    },
    fares(dtEach = 30) {
      if (!run) begin();
      while (run && run.step < 3) { run = pickUp(run, shift); run = tickRun(run, dtEach); run = dropOff(run, shift).run; }
      return run?.phase;
    },
    async finish(position = 2) {
      if (!run) begin();
      api.test.fares();
      raceStartedId = -1;
      await finish({ field: { result: { position } }, how: 'line' });
      return lastResult;
    },
  };
  globalThis.__daily = api;
  return api;
}
