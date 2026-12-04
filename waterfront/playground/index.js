// Playground (sticky plan S4, "the freedom part"): jobs and challenges placed round the whole city, open
// from the start. Stunt jumps on the real hills and the Crissy Field ramp trucks, time trials between
// landmarks, deliveries, drift zones, speed traps and photo hunts. Each has a marker, a short intro card,
// a score and a personal best kept in this browser. Nobody is ever hurt: touching a person ends a run
// with no score.
//
// Hook (waterfront/main.js, one import and one call at the end of start-up):
//   attachPlayground({ scene, roads, world, ground, camera, race,
//     get: () => ({ mode, car, walking, fare, menuOpen }), act: { place(pose) } })
// This module runs its own frame callback after main.js's frame and reads the game only through ctx.
//
// For the other sticky builds (globalThis.__fogPlayground):
//   nearest(x, z, n = 1)  S0/S1 (waterfront/sticky): the nearest challenges, for a "Next:" line or the one map marker.
//   photoTaken(pose?)     S2 (waterfront/album): call it when the album takes a photo; a running photo hunt
//                         counts it (pose { x, z, fx, fz }; the camera when left out).
//   on(fn)                events: { type: 'start' | 'result' | 'fail' | 'photo', id, kind, ... }; returns an unsubscribe.
// The playground hands each hunt photo to the album when one is there: globalThis.__fogAlbum?.capture?.(shot).
import * as T from 'three';
import { groundWater } from '../../src/sim/world.ts';
import { buildCourse } from '../race/courses.mjs';
import { createStuntCourse } from '../stunts/course.mjs';
import { CHALLENGES, DISTRICTS, KINDS, RULES, resolveChallenge, districtOf } from './challenges.mjs';
import { createRun } from './runs.mjs';
import { createBests } from './bests.mjs';
import { pickDrops } from './drops.mjs';
import { trialPar, clock, MPH } from './score.mjs';
import { createPlaygroundView } from './view.js';

const MEDAL_COLOUR = { gold: '#f7c774', silver: '#cfd8dc', bronze: '#c98a4b' };
const CSS = `
#pg-layer{position:fixed;inset:0;pointer-events:none;z-index:31;font:500 14px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f8f1df}
#pg-layer button{pointer-events:auto;font:inherit;cursor:pointer;border-radius:999px;border:1px solid #f7c774;background:rgba(15,26,29,.9);color:#f8f1df;padding:9px 16px}
#pg-layer button.go{background:#f7c774;color:#16272b;font-weight:700}
#pg-layer kbd{font:600 11px ui-monospace,Menlo,monospace;border:1px solid currentColor;border-radius:4px;padding:0 4px;margin-left:6px;opacity:.75}
.pg-card{position:absolute;left:50%;bottom:22%;transform:translateX(-50%);width:min(420px,calc(100vw - 32px));background:rgba(15,26,29,.94);border-radius:18px;padding:18px 20px 16px;box-shadow:0 14px 50px rgba(0,0,0,.55);pointer-events:auto;border-top:5px solid var(--k)}
.pg-card .kick{color:var(--k);text-transform:uppercase;letter-spacing:.14em;font-size:12px;font-weight:700}
.pg-card h2{margin:4px 0 4px;font:800 27px/1.1 system-ui}.pg-card p{margin:0 0 10px;color:#d9e0dc}
.pg-card .meta{display:flex;gap:12px;flex-wrap:wrap;font-size:13px;color:#a9b6b3;margin-bottom:12px}
.pg-card .meta b{color:#f8f1df}.pg-card .row{display:flex;gap:8px}.pg-card .row button{flex:1}
.pg-dot{display:inline-block;width:11px;height:11px;border-radius:50%;margin-right:5px;vertical-align:-1px;box-shadow:0 0 0 1px rgba(0,0,0,.4)}
.pg-result{bottom:auto;top:50%;transform:translate(-50%,-50%);text-align:center}
.pg-result .score{font:800 54px/1 system-ui;margin:8px 0 2px;letter-spacing:-.01em}
.pg-result .medal{display:inline-flex;align-items:center;gap:8px;font:700 18px system-ui;margin:6px 0 4px;text-transform:capitalize}
.pg-result .medal i{width:26px;height:26px;border-radius:50%;box-shadow:inset 0 -3px 0 rgba(0,0,0,.25),0 0 18px var(--m)}
.pg-result .newbest{display:inline-block;background:#96f3d1;color:#16272b;font-weight:800;border-radius:999px;padding:3px 12px;margin:4px 0 8px;letter-spacing:.06em}
.pg-result .detail{color:#d9e0dc;margin-bottom:6px}.pg-result .best{color:#a9b6b3;font-size:13px;margin-bottom:14px}
#pg-run{position:absolute;left:16px;top:120px;width:min(270px,calc(100vw - 32px));background:rgba(15,26,29,.88);border-radius:14px;padding:11px 14px;border-left:5px solid var(--k);box-shadow:0 6px 24px rgba(0,0,0,.35)}
#pg-run small{color:var(--k);text-transform:uppercase;letter-spacing:.12em;font-size:11px;font-weight:700}
#pg-run .name{font:700 16px system-ui;margin:1px 0 4px}#pg-run .clock{font:700 32px/1 ui-monospace,Menlo,monospace}
#pg-run .clock.urgent{color:#ff7a62}#pg-run .lines{margin-top:6px;font-size:13px;color:#e9dcc0;white-space:pre-line}
#pg-run .bar{height:4px;background:rgba(255,255,255,.12);border-radius:2px;margin-top:8px}#pg-run .bar i{display:block;height:100%;background:var(--k);border-radius:2px}
#pg-run .quit{margin-top:8px;font-size:12px!important;padding:4px 10px!important;border-color:#64706d!important}
#pg-arrow{position:absolute;left:50%;top:150px;width:56px;height:56px;margin-left:-28px}
#pg-arrow svg{width:100%;height:100%;filter:drop-shadow(0 3px 6px rgba(0,0,0,.6))}
#pg-arrow span{position:absolute;top:58px;left:50%;transform:translateX(-50%);white-space:nowrap;background:rgba(15,26,29,.8);padding:2px 10px;border-radius:999px;font-size:13px}
#pg-count{position:absolute;left:50%;top:34%;transform:translate(-50%,-50%);font:900 120px/1 system-ui;color:#f7c774;text-shadow:0 6px 24px rgba(0,0,0,.6)}
#pg-toast{position:absolute;left:50%;top:26%;transform:translateX(-50%);background:rgba(15,26,29,.88);padding:8px 18px;border-radius:12px;font:600 17px system-ui;transition:opacity .3s;opacity:0;text-align:center}
#pg-open{position:absolute;left:24px;bottom:calc(214px + env(safe-area-inset-bottom));font-size:13px!important;padding:7px 13px!important}
/* Phones (test-health): the left side holds the place name, shift total and map, so the button sits on the right under
   Photo and Menu; in a race the course and standings need the room, so it waits. */
@media (pointer:coarse) and (max-height:480px) and (orientation:landscape){#pg-open{left:auto;right:24px;top:70px;bottom:auto}}
@media (pointer:coarse) and (max-width:460px) and (orientation:portrait){#pg-open{left:auto;right:14px;top:62px;bottom:auto}}
@media (pointer:coarse){body:has(#race-status:not([hidden])) #pg-open{display:none}}
#pg-mini{position:absolute;pointer-events:none}
#pg-map{position:absolute;inset:4vh 4vw;background:rgba(12,21,24,.97);border-radius:20px;box-shadow:0 20px 60px rgba(0,0,0,.6);pointer-events:auto;display:flex;gap:14px;padding:16px;overflow:hidden}
#pg-map canvas{flex:1 1 60%;min-width:0;height:100%;border-radius:12px;background:#1b2b2f;cursor:pointer}
#pg-map .side{flex:0 1 330px;overflow:auto;padding-right:4px}
#pg-map h2{margin:0 0 2px;font:800 24px system-ui}#pg-map .tally{color:#a9b6b3;margin-bottom:10px;font-size:13px}
#pg-map h3{margin:12px 0 4px;font:700 13px system-ui;color:#f7c774;text-transform:uppercase;letter-spacing:.1em}
#pg-map .item{display:flex;align-items:center;gap:8px;padding:4px 6px;border-radius:8px;font-size:13px;cursor:pointer}
#pg-map .item:hover{background:rgba(255,255,255,.07)}#pg-map .item .k{width:20px;height:20px;border-radius:50%;color:#16272b;font:800 11px/20px system-ui;text-align:center;flex:none}
#pg-map .item .s{margin-left:auto;color:#a9b6b3;font-variant-numeric:tabular-nums}
#pg-map .close{position:absolute;right:16px;top:14px}
@media (max-width:640px){#pg-run{top:auto;bottom:210px}#pg-map{flex-direction:column}#pg-map canvas{flex:0 0 46%}}
`;

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const dot = (medal) => el('span', { className: 'pg-dot', style: `background:${medal ? MEDAL_COLOUR[medal] : 'transparent'};${medal ? '' : 'border:1px solid #64706d'}` });

export function attachPlayground(ctx) {
  const { scene, roads, world, ground, camera, race, get, act } = ctx;
  let storage = null;
  try { storage = globalThis.localStorage; } catch { /* private window */ }
  const bests = createBests(storage);
  const listeners = new Set();
  const emit = (e) => { for (const fn of listeners) { try { fn(e); } catch (err) { console.warn('playground listener', err); } } };

  // ------------------------------------------------------------ the challenges
  let trucks = null;
  try { trucks = createStuntCourse(ground).trucks; } catch { /* no ramp trucks: their jumps are left out */ }
  const list = [];
  for (const c of CHALLENGES) {
    try {
      let r = resolveChallenge(c, { trucks });
      if (!r) continue;
      if (c.kind === 'trial') {
        const course = buildCourse(roads, { id: c.id, name: c.name, stops: c.stops, start: 15, runOut: 20 });
        r = { ...r, course, par: trialPar(course.length), start: { x: course.startPose.x, z: course.startPose.z, heading: course.startPose.heading } };
      }
      list.push(r);
    } catch (error) { console.warn('Playground: ' + c.id + ' left out', error); }
  }
  const byId = new Map(list.map((c) => [c.id, c]));
  const view = createPlaygroundView(scene, ground);
  for (const c of list) view.addMarker(c);

  // ------------------------------------------------------------ the layer
  document.head.append(el('style', { id: 'pg-css', textContent: CSS }));
  const layer = el('div', { id: 'pg-layer' });
  document.body.append(layer);
  const runBox = el('div', { id: 'pg-run', hidden: true });
  const arrow = el('div', { id: 'pg-arrow', hidden: true });
  arrow.innerHTML = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 4 L54 46 L32 36 L10 46 Z" fill="#ffd36b" stroke="#16272b" stroke-width="3" stroke-linejoin="round"/></svg><span></span>';
  const count = el('div', { id: 'pg-count', hidden: true });
  const toastBox = el('div', { id: 'pg-toast', role: 'status' });
  const openBtn = el('button', { id: 'pg-open', title: 'Every jump, trial, delivery and hunt in the city' });
  openBtn.append('Playground', el('kbd', { textContent: 'L' }));
  const mini = el('canvas', { id: 'pg-mini' });
  layer.append(runBox, arrow, count, toastBox, openBtn, mini);
  let card = null, mapPanel = null, toastUntil = 0;
  const clearCard = () => { card?.remove(); card = null; };
  function toast(text, seconds = 2.2) { toastBox.textContent = text; toastBox.style.opacity = '1'; toastUntil = performance.now() + seconds * 1000; }

  // ------------------------------------------------------------ the state
  // phase: 'free' (markers out), 'intro' (a card), 'count' (3, 2, 1), 'run', 'result'
  let phase = 'free', current = null, run = null, runT = 0, countLeft = 0, dismissed = null, lastResult = null, snapAsked = null, lastFrame = performance.now();
  const viewDir = new T.Vector3();

  // (a race on the grid, counting down or running owns the car; its offer and its result card do not)
  const raceBusy = () => Boolean(race?.locked?.());
  function eligible(g) {
    if (!g.car || g.menuOpen) return false;
    if (g.mode !== 'driver') return false;
    if (raceBusy()) return false;
    return !g.fare;
  }
  const playerPos = (g) => g.walking ?? g.car;

  function showIntro(c) {
    phase = 'intro'; current = c; clearCard();
    const k = KINDS[c.kind], best = bests.get(c.id), d = districtOf(c.district);
    const meta = el('div', { className: 'meta' });
    const goal = c.kind === 'jump' ? `Gold: ${c.par} m, clean` : c.kind === 'trial' ? `Par ${clock(c.par)} · ${(c.course.length / 1000).toFixed(1)} km`
      : c.kind === 'delivery' ? `${RULES.delivery.drops} drops · ${RULES.delivery.seconds} s` : c.kind === 'drift' ? `${RULES.drift.seconds} s in the ring`
        : c.kind === 'trap' ? 'Gold: 72 mph' : `${c.targets.length} sights · ${RULES.photo.seconds / 60} min · photo key K`;
    meta.append(el('span', { textContent: d?.name ?? '' }), el('span', { textContent: goal }));
    const bestLine = el('span');
    if (best) bestLine.append('Best ', dot(best.medal), el('b', { textContent: String(best.score) }));
    else bestLine.textContent = 'Not tried yet';
    meta.append(bestLine);
    const start = el('button', { className: 'go' }); start.append('Start', el('kbd', { textContent: 'Y' }));
    const later = el('button'); later.append('Not now', el('kbd', { textContent: 'X' }));
    start.onclick = () => begin(c.id);
    later.onclick = () => { dismissed = c.id; phase = 'free'; current = null; clearCard(); };
    card = el('div', { className: 'pg-card', role: 'dialog', ariaLabel: c.name });
    card.style.setProperty('--k', k.colour);
    card.append(el('div', { className: 'kick', textContent: k.label }), el('h2', { textContent: c.name }), el('p', { textContent: c.line }), meta, el('div', { className: 'row' }, start, later));
    layer.append(card);
  }

  function begin(id) {
    const c = byId.get(id);
    if (!c) return false;
    clearCard(); closeMap();
    current = c;
    const extra = {};
    if (c.kind === 'trial') extra.course = c.course;
    if (c.kind === 'delivery') extra.drops = c.drops ??= pickDrops(roads, c.id, c.start, { ok: world ? (x, z) => !groundWater(world, x, z) : null });
    run = createRun(c, extra);
    // (a jump, a trial and a trap start from their own line: the car is put there, standing)
    if (c.start.heading !== undefined && (c.kind === 'jump' || c.kind === 'trial' || c.kind === 'trap')) act.place({ x: c.start.x, z: c.start.z, heading: c.start.heading });
    view.setZone(c.kind === 'drift' ? c.center : null, c.radius ?? 0, KINDS.drift.colour);
    phase = 'count'; countLeft = RULES.countdown; runT = 0; lastResult = null;
    runBox.style.setProperty('--k', KINDS[c.kind].colour);
    emit({ type: 'start', id: c.id, kind: c.kind });
    return true;
  }

  function end(out) {
    view.setZone(null);
    runBox.hidden = true; arrow.hidden = true; count.hidden = true;
    const c = current;
    phase = 'result'; clearCard();
    const k = KINDS[c.kind];
    card = el('div', { className: 'pg-card pg-result', role: 'dialog' });
    card.style.setProperty('--k', k.colour);
    card.append(el('div', { className: 'kick', textContent: k.label + ' · ' + c.name }));
    const retry = el('button', { className: 'go' }); retry.append('Retry', el('kbd', { textContent: 'Y' }));
    const close = el('button'); close.append('Drive on', el('kbd', { textContent: 'X' }));
    retry.onclick = () => begin(c.id);
    close.onclick = () => finishResult();
    if (out.status === 'done') {
      const rec = bests.record(c.id, out.result);
      lastResult = { id: c.id, ...out.result, isNew: rec.isNew, best: rec.best.score };
      card.append(el('div', { className: 'score', textContent: out.result.score.toLocaleString('en-US') }));
      if (out.result.medal) {
        const m = el('div', { className: 'medal' }); m.style.setProperty('--m', MEDAL_COLOUR[out.result.medal]);
        m.append(el('i', { style: `background:${MEDAL_COLOUR[out.result.medal]}` }), out.result.medal);
        card.append(m, el('br'));
      } else card.append(el('div', { className: 'detail', textContent: 'No medal this time' }));
      if (rec.isNew && rec.previous) card.append(el('div', { className: 'newbest', textContent: 'NEW BEST' }));
      card.append(el('div', { className: 'detail', textContent: out.result.detail }),
        el('div', { className: 'best', textContent: rec.isNew ? (rec.previous ? `Last best ${rec.previous.score}` : 'Your first run here') : `Your best ${rec.best.score}` }));
      emit({ type: 'result', id: c.id, kind: c.kind, score: out.result.score, medal: out.result.medal, isNew: rec.isNew });
    } else {
      lastResult = { id: c.id, failed: out.reason };
      card.append(el('h2', { textContent: 'No score' }), el('div', { className: 'detail', textContent: out.reason }));
      emit({ type: 'fail', id: c.id, kind: c.kind, reason: out.reason });
    }
    card.append(el('div', { className: 'row' }, retry, close));
    layer.append(card);
    run = null;
  }
  function finishResult() { clearCard(); phase = 'free'; dismissed = current?.id ?? null; current = null; }
  function quit(reason = 'Stopped.') { if (phase === 'run' || phase === 'count') end({ status: 'failed', reason }); }

  // ------------------------------------------------------------ the map (L)
  let roadLayer = null;
  function drawRoads(w, h, fit) {
    const c = el('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.lineCap = 'round';
    for (const e of roads.edges) {
      if (!e.points || ['stairs', 'path'].includes(e.kind)) continue;
      g.strokeStyle = e.kind === 'freeway' || e.kind === 'arterial' ? '#4c6368' : '#34484c';
      g.lineWidth = e.kind === 'arterial' || e.kind === 'freeway' ? 1.6 : 0.8;
      g.beginPath();
      e.points.forEach(([x, z], i) => { const [px, py] = fit(x, z); if (i) g.lineTo(px, py); else g.moveTo(px, py); });
      g.stroke();
    }
    return c;
  }
  function openMap() {
    if (mapPanel) return;
    mapPanel = el('div', { id: 'pg-map', role: 'dialog', ariaLabel: 'Playground map' });
    const canvas = el('canvas');
    const side = el('div', { className: 'side' });
    const t = bests.tally();
    side.append(el('h2', { textContent: 'Playground' }),
      el('div', { className: 'tally', textContent: `${list.length} things to do · ${t.done} tried · ${t.gold} gold, ${t.silver} silver, ${t.bronze} bronze` }));
    for (const d of DISTRICTS) {
      const items = list.filter((c) => c.district === d.id);
      if (!items.length) continue;
      side.append(el('h3', { textContent: d.name }));
      for (const c of items) {
        const b = bests.get(c.id), k = KINDS[c.kind];
        const row = el('div', { className: 'item', title: 'Start ' + c.name });
        row.append(el('span', { className: 'k', textContent: k.glyph, style: 'background:' + k.colour }), el('span', { textContent: c.name }), el('span', { className: 's' }, dot(b?.medal), b ? String(b.score) : '–'));
        row.onclick = () => begin(c.id);
        side.append(row);
      }
    }
    const close = el('button', { className: 'close', textContent: 'Close' });
    close.onclick = closeMap;
    mapPanel.append(canvas, side, close);
    layer.append(mapPanel);
    requestAnimationFrame(() => paintMap(canvas));
  }
  function paintMap(canvas) {
    const r = canvas.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.max(200, r.width * dpr); canvas.height = Math.max(200, r.height * dpr);
    const xs = list.map((c) => c.start.x), zs = list.map((c) => c.start.z);
    const x0 = Math.min(...xs) - 250, x1 = Math.max(...xs) + 250, z0 = Math.min(...zs) - 250, z1 = Math.max(...zs) + 250;
    const s = Math.min(canvas.width / (x1 - x0), canvas.height / (z1 - z0));
    const ox = (canvas.width - (x1 - x0) * s) / 2, oy = (canvas.height - (z1 - z0) * s) / 2;
    const fit = (x, z) => [ox + (x - x0) * s, oy + (z - z0) * s];
    const key = canvas.width + 'x' + canvas.height;
    if (roadLayer?.key !== key) roadLayer = { key, c: drawRoads(canvas.width, canvas.height, fit) };
    const g = canvas.getContext('2d');
    g.fillStyle = '#16262a'; g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(roadLayer.c, 0, 0);
    g.font = `600 ${12 * dpr}px system-ui`; g.textAlign = 'center';
    for (const d of DISTRICTS) { const [px, py] = fit(d.x, d.z); g.fillStyle = 'rgba(248,241,223,.55)'; g.fillText(d.name, px, py - 26 * dpr); }
    const hits = [];
    for (const c of list) {
      const [px, py] = fit(c.start.x, c.start.z), k = KINDS[c.kind], b = bests.get(c.id), r0 = 9 * dpr;
      g.beginPath(); g.arc(px, py, r0, 0, Math.PI * 2); g.fillStyle = k.colour; g.fill();
      g.lineWidth = 2.5 * dpr; g.strokeStyle = b?.medal ? MEDAL_COLOUR[b.medal] : '#16272b'; g.stroke();
      g.fillStyle = '#16272b'; g.font = `800 ${10 * dpr}px system-ui`; g.fillText(k.glyph, px, py + 3.5 * dpr);
      hits.push({ c, px, py, r: r0 * 1.6 });
    }
    const me = playerPos(get());
    if (me) { const [px, py] = fit(me.x, me.z); g.beginPath(); g.arc(px, py, 6 * dpr, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = '#ff5a4a'; g.lineWidth = 3 * dpr; g.stroke(); }
    canvas.onclick = (ev) => {
      const r2 = canvas.getBoundingClientRect(), x = (ev.clientX - r2.left) * dpr, y = (ev.clientY - r2.top) * dpr;
      const h = hits.find((k) => Math.hypot(k.px - x, k.py - y) < k.r);
      if (h) begin(h.c.id);
    };
  }
  function closeMap() { mapPanel?.remove(); mapPanel = null; }
  openBtn.onclick = () => (mapPanel ? closeMap() : openMap());

  // ------------------------------------------------------------ keys
  addEventListener('keydown', (e) => {
    if (e.repeat || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName ?? '')) return;
    const key = e.key.toLowerCase();
    if (key === 'l') { mapPanel ? closeMap() : openMap(); return; }
    if (key === 'y') { if (phase === 'intro' && current) begin(current.id); else if (phase === 'result' && current) begin(current.id); return; }
    if (key === 'x') {
      if (mapPanel) closeMap();
      else if (phase === 'intro') { dismissed = current.id; phase = 'free'; current = null; clearCard(); }
      else if (phase === 'result') finishResult();
      else if (phase === 'run' || phase === 'count') quit('You stopped the run.');
      return;
    }
    if (key === 'k' && phase === 'run' && current?.kind === 'photo') snapAsked = 'key';
  });

  // ------------------------------------------------------------ the minimap overlay
  function drawMini(g) {
    const map = document.getElementById('map');
    const me = playerPos(g);
    if (!map || map.offsetParent === null || !me) { mini.hidden = true; return; }
    const r = map.getBoundingClientRect();
    mini.hidden = false;
    Object.assign(mini.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    if (mini.width !== map.width || mini.height !== map.height) { mini.width = map.width; mini.height = map.height; }
    const c = mini.getContext('2d'), w = mini.width, h = mini.height, heading = (g.car ?? me).heading ?? 0;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h);
    c.translate(w * 0.5, h * 0.7); c.scale(1.12, 1.12); c.rotate(-heading);
    const reach = Math.hypot(w, h) / 1.12;
    const pin = (x, z, colour, glyph) => {
      let dx = x - me.x, dz = z - me.z;
      const d = Math.hypot(dx, dz), lim = reach * 0.42;
      if (d > lim) { dx *= lim / d; dz *= lim / d; } // (beyond the edge: held at the edge, pointing the way)
      c.save(); c.translate(dx, dz); c.rotate(heading);
      c.beginPath(); c.arc(0, 0, 7, 0, Math.PI * 2); c.fillStyle = colour; c.fill(); c.lineWidth = 2; c.strokeStyle = '#16272b'; c.stroke();
      c.fillStyle = '#16272b'; c.font = '800 8px system-ui'; c.textAlign = 'center'; c.fillText(glyph, 0, 3);
      c.restore();
    };
    if (phase === 'run' && run?.state.hud.target) { const t = run.state.hud.target; pin(t.x, t.z, '#ffd36b', '•'); return; }
    const near = list.map((k) => ({ k, d: Math.hypot(k.start.x - me.x, k.start.z - me.z) })).filter((o) => o.d < 600).sort((a, b) => a.d - b.d).slice(0, 6);
    for (const { k } of near) pin(k.start.x, k.start.z, KINDS[k.kind].colour, KINDS[k.kind].glyph);
  }

  // ------------------------------------------------------------ each frame
  function sample(g, dt) {
    camera.getWorldDirection(viewDir);
    const pose = { x: camera.position.x, z: camera.position.z, fx: viewDir.x, fz: viewDir.z };
    const flat = Math.hypot(pose.fx, pose.fz) || 1;
    pose.fx /= flat; pose.fz /= flat;
    return { t: runT, dt, car: g.car, onFoot: g.walking ? { x: g.walking.x, z: g.walking.z } : null, view: pose };
  }
  function hud(h, g) {
    const c = current;
    runBox.hidden = false;
    const urgent = c.kind !== 'trial' && h.clock < 10;
    runBox.replaceChildren(el('small', { textContent: KINDS[c.kind].label }), el('div', { className: 'name', textContent: c.name }),
      el('div', { className: 'clock' + (urgent ? ' urgent' : ''), textContent: clock(h.clock) }),
      el('div', { className: 'lines', textContent: h.lines.join('\n') }), el('div', { className: 'bar' }, el('i', { style: `width:${Math.round(100 * Math.max(0, Math.min(1, h.progress)))}%` })));
    const q = el('button', { className: 'quit' }); q.append('Stop', el('kbd', { textContent: 'X' })); q.onclick = () => quit('You stopped the run.');
    runBox.append(q);
    const me = playerPos(g);
    if (h.target && me) {
      arrow.hidden = false;
      const bearing = Math.atan2(h.target.x - me.x, -(h.target.z - me.z)), look = Math.atan2(viewDir.x, -viewDir.z);
      arrow.querySelector('svg').style.transform = `rotate(${bearing - look}rad)`;
      arrow.querySelector('span').textContent = `${h.target.label} · ${Math.round(Math.hypot(h.target.x - me.x, h.target.z - me.z))} m`;
    } else arrow.hidden = true;
  }

  function onEvents(events, g) {
    for (const e of events) {
      if (e.type === 'photo') {
        toast('Got it: ' + e.target.name);
        const shot = { id: e.target.id, name: e.target.name, lat: e.target.lat, lon: e.target.lon, x: e.target.x, z: e.target.z, source: 'playground', challenge: current.id, at: Date.now() };
        try { globalThis.__fogAlbum?.capture?.(shot); } catch (err) { console.warn('album capture', err); }
        emit({ type: 'photo', id: current.id, kind: 'photo', sight: e.target.id });
      } else if (e.type === 'miss') toast(e.hint);
      else if (e.type === 'drop') toast(`Drop ${e.n} delivered · ${e.street}`);
      else if (e.type === 'takeoff') toast(`Airborne at ${Math.round(e.speed * MPH)} mph!`, 1.2);
    }
    void g;
  }

  function frame(ms) {
    const dt = Math.min(0.2, Math.max(0, (ms - lastFrame) / 1000));
    lastFrame = ms;
    try { tick(dt); } catch (error) { console.error('playground', error); }
    requestAnimationFrame(frame);
  }
  function tick(dt) {
    const g = get();
    if (performance.now() > toastUntil) toastBox.style.opacity = '0';
    const me = playerPos(g);
    const live = phase === 'count' || phase === 'run';
    // (a race, the fly view or the intro menu ends a run without a score)
    if (live && (g.mode !== 'driver' || raceBusy())) quit(g.mode !== 'driver' ? 'The run was stopped.' : 'A race started: the run was stopped.');
    const hideMarkers = g.mode === 'intro' || raceBusy();
    openBtn.hidden = g.mode === 'intro';
    if (phase === 'free' && me && eligible(g)) {
      const speed = g.walking ? 0 : Math.abs(g.car.speed);
      let best = null, bd = Infinity;
      for (const c of list) { const d = Math.hypot(c.start.x - me.x, c.start.z - me.z); if (d < bd) { bd = d; best = c; } }
      // (a card put away shows again once the player has left its marker)
      if (dismissed && byId.has(dismissed) && Math.hypot(byId.get(dismissed).start.x - me.x, byId.get(dismissed).start.z - me.z) > RULES.rearm) dismissed = null;
      if (best && bd <= RULES.markerReach && speed <= RULES.markerSpeed && best.id !== dismissed) showIntro(best);
    } else if (phase === 'intro') {
      if (!me || !eligible(g) || Math.hypot(current.start.x - me.x, current.start.z - me.z) > RULES.markerReach + 12) { dismissed = null; phase = 'free'; current = null; clearCard(); }
    } else if (phase === 'count') {
      countLeft -= dt;
      count.hidden = false;
      count.textContent = countLeft > 0 ? String(Math.ceil(countLeft)) : 'GO!';
      if (countLeft <= -0.5) count.hidden = true;
      if (countLeft <= 0 && phase === 'count') { phase = 'run'; runT = 0; }
    } else if (phase === 'run') {
      if (countLeft > -0.5) { countLeft -= dt; if (countLeft <= -0.5) count.hidden = true; }
      runT += dt;
      const s = sample(g, dt);
      if (snapAsked) { s.snap = true; if (snapAsked !== 'key' && snapAsked.x !== undefined) s.view = snapAsked; snapAsked = null; }
      const out = run.step(s);
      onEvents(out.events, g);
      if (out.status === 'running') hud(out.hud, g);
      else end(out);
    }
    if (phase !== 'run') { runBox.hidden = true; arrow.hidden = true; }
    if (phase !== 'count' && phase !== 'run') count.hidden = true;
    view.update(dt, camera.position, { active: phase === 'run' || phase === 'count' ? current?.id : null, hidden: hideMarkers, targetAt: phase === 'run' ? run?.state.hud.target : null,
      quiet: phase !== 'run' && phase !== 'count' && (g.fare?.phase === 'pickup' || g.fare?.phase === 'drop') });
    drawMini(g);
  }
  requestAnimationFrame(frame);

  // ------------------------------------------------------------ the shared hooks
  const api = Object.freeze({
    nearest(x, z, n = 1) {
      return list.map((c) => ({ id: c.id, kind: c.kind, name: c.name, district: c.district, x: c.start.x, z: c.start.z, d: Math.hypot(c.start.x - x, c.start.z - z), best: bests.get(c.id)?.score ?? null }))
        .sort((a, b) => a.d - b.d).slice(0, n);
    },
    photoTaken(pose = null) {
      if (phase !== 'run' || current?.kind !== 'photo') return false;
      snapAsked = pose && pose.x !== undefined ? { x: pose.x, z: pose.z, fx: pose.fx, fz: pose.fz } : 'album';
      return true;
    },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    // (tests and pictures)
    list: () => list.map((c) => ({ id: c.id, kind: c.kind, name: c.name, district: c.district, start: { ...c.start }, crest: c.crest, gate: c.gate, par: c.par ?? null, course: c.course ? { length: c.course.length, start: c.course.start, finish: c.course.finish } : null })),
    start: (id) => begin(id),
    stop: () => quit('You stopped the run.'),
    openMap, closeMap,
    route: (id, s) => { const c = byId.get(id); return c?.course ? c.course.route.at(s) : null; },
    state: () => ({ phase, id: current?.id ?? null, t: runT, hud: run?.state.hud ?? null, last: lastResult, bests: bests.all(), view: view.info(), dismissed }),
  });
  globalThis.__fogPlayground = api;
  return api;
}
