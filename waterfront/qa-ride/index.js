// QA ride: the camera rides itself along every drivable street of the city, district by
// district, for judging buildings; the owner watches, looks left and right, orbits a building,
// and records notes (voice, text, one-key tags) that an agent can pick up as tasks.
//
// Hook (waterfront/main.js, one import and one wrapped call): attachQaRide(createFreeFlight(...), ctx).
// The ride runs inside the game's fly mode (no traffic, no car, the city streams around the
// camera); this module's object stands in for the flight object while the ride is on.
// Start: the "QA ride" button on the start screen or in the menu, or ?qa=ride. Keys: see HELP.
// Notes: notes.js (the dev server's endpoint, or one zip per ride). Agent use: window.__qaRide.
import { toLatLon } from '../../src/geo/project.ts';
import { TAGS, makeNote } from './note-record.ts';
import { buildRidePath, districtStart, nearestS, nextStreetS, placeAt, sampleAt, stations } from './ride-path.mjs';
import { createInspector } from './inspect.js';
import { createProbe } from './probe.js';
import { createRecorder, extensionFor, serviceName, speechAvailable } from './recorder.js';
import { createNoteStore } from './notes.js';

const SPEED_MIN = 10, SPEED_MAX = 60, SPEED_STEP = 5, SPEED_DEFAULT = 25;
const VIEWS = ['ahead', 'left', 'right', 'high'];
const STORE_KEY = 'fogcity.qaRide.v1';
const EYE_M = 1.75, HIGH_M = 32;
const VIEW_SET = { ahead: { yaw: 0, pitch: -0.03, fov: 64 }, left: { yaw: -1.36, pitch: 0.13, fov: 70 }, right: { yaw: 1.36, pitch: 0.13, fov: 70 }, high: { yaw: 0, pitch: -0.62, fov: 60 } };

const readStore = () => { try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') ?? {}; } catch { return {}; } };
const writeStore = (v) => { try { localStorage.setItem(STORE_KEY, JSON.stringify({ ...readStore(), ...v })); } catch { /* private window: nothing kept */ } };
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
const fmtInt = (n) => Math.round(n).toLocaleString('en-US');
function fmtLeft(seconds) {
  const m = Math.max(0, Math.round(seconds / 60));
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} m` : `${m} min`;
}
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

/**
 * flight: the game's free-flight object. ctx: {camera, renderer, scene, world, roads, districts,
 * ground, terrainGround, city, streetJson, weather() -> {id,label}, player() -> {x,z,heading},
 * enter(at) (main's startFlight), leave() (main's leaveFlight)}.
 */
export function attachQaRide(flight, ctx) {
  const params = new URLSearchParams(location.search);
  const agent = params.get('qaAgent') === '1';
  const pose = { x: 0, y: 0, z: 0, heading: 0, speed: 0, leadMax: 400 };
  let active = false, loading = null, path = null, inspector = null, prober = null, recorder = null, store = null, tour = null;
  let s = 0, speed = SPEED_DEFAULT, shownSpeed = SPEED_DEFAULT, paused = agent, view = 'ahead', skipRepeats = false;
  let yaw = null, eyeY = null, lastX = null, lastZ = null, lookYaw = 0, lookPitch = 0, orbit = null, side = 0;
  let lastUpdate = 0, rideStarted = 0, inspectAt = 0, building = null, cursor = null, hudOn = !agent && params.get('qaHud') !== '0';
  let note = null, holdN = null, textBox = null, lastSave = 0, toastUntil = 0, lastDistrict = null;
  const saved = readStore();
  speed = Math.min(SPEED_MAX, Math.max(SPEED_MIN, Number(params.get('qaSpeed')) || saved.speed || SPEED_DEFAULT));
  // Speech to text (the browser's service): on by default where it exists; A or ?qaSpeech=0 for audio only.
  let speech = speechAvailable() && !agent && params.get('qaSpeech') !== '0' && saved.speech !== false;

  // ---- loading (first start only: the tour, the footprint index, the recorder) ----
  async function load() {
    if (path) return;
    loading ??= (async () => {
      tour = (await import('./tour.json')).default;
      path = buildRidePath(tour, ctx.roads);
      inspector = createInspector({ scene: ctx.scene, camera: ctx.camera, world: ctx.world, roads: ctx.roads, streetJson: ctx.streetJson, ground: ctx.terrainGround ?? ctx.ground });
      prober = createProbe({ scene: ctx.scene, inspector, roads: ctx.roads, ground: ctx.ground });
      recorder = createRecorder({ renderer: ctx.renderer, camera: ctx.camera });
      store = createNoteStore();
      buildHud();
      store.ready.then(() => paintStatus());
    })();
    await loading;
  }

  // ---- the ride ----
  function placeNow() {
    const p = placeAt(path, s), ll = toLatLon(p.x, p.z);
    return { ...p, lat: ll.lat, lon: ll.lon, groundY: ctx.ground(p.x, p.z) };
  }
  function jumpTo(metre, reason = '') {
    s = Math.max(0, Math.min(path.total, metre));
    yaw = null; eyeY = null; orbit = null;
    if (reason) toast(reason);
    inspectAt = 0;
  }
  function rideUpdate(dt) {
    lastUpdate = performance.now();
    if (!path) return;
    const cam = ctx.camera;
    cam.up.set(0, 1, 0);
    if (orbit) return orbitUpdate(dt);
    shownSpeed = damp(shownSpeed, paused ? 0 : speed, 4, dt);
    if (!paused) {
      s += shownSpeed * dt;
      if (skipRepeats) { const st = sampleAt(path, s).step; if (st?.repeat) s = st.s1 + 0.01; }
      if (s >= path.total) { s = path.total; paused = true; toast('The ride is complete: every street is done.'); }
    }
    const at = sampleAt(path, s), ahead = sampleAt(path, Math.min(path.total, s + 14));
    let heading = at.heading;
    const dAhead = Math.hypot(ahead.x - at.x, ahead.z - at.z);
    if (dAhead > 4 && dAhead < 16) heading = Math.atan2(ahead.x - at.x, -(ahead.z - at.z));
    const cut = lastX === null || yaw === null || Math.hypot(at.x - lastX, at.z - lastZ) > Math.max(12, shownSpeed * dt * 4);
    lastX = at.x; lastZ = at.z;
    const set = VIEW_SET[view] ?? VIEW_SET.ahead;
    const targetYaw = heading + set.yaw + lookYaw;
    yaw = cut || yaw === null ? targetYaw : yaw + wrapAngle(targetYaw - yaw) * (1 - Math.exp(-5 * dt));
    const ground = ctx.ground(at.x, at.z);
    const wantY = ground + (view === 'high' ? HIGH_M : EYE_M);
    eyeY = cut || eyeY === null ? wantY : damp(eyeY, wantY, 6, dt);
    // Side views move from the middle of the street toward the kerb they look at (up to 5 m).
    const half = (path.byId.get(at.step?.edge)?.widthM ?? 8) / 2;
    const wantSide = view === 'left' || view === 'right' ? (view === 'right' ? 1 : -1) * Math.min(5, Math.max(0, half - 2)) : 0;
    side = cut ? wantSide : damp(side, wantSide, 3, dt);
    let ex = at.x + Math.cos(heading) * side, ez = at.z + Math.sin(heading) * side;
    if (view === 'high') { ex -= Math.sin(heading) * 30; ez += Math.cos(heading) * 30; }
    const pitch = set.pitch + lookPitch;
    if (cam.fov !== set.fov) { cam.fov = set.fov; cam.updateProjectionMatrix(); }
    cam.position.set(ex, eyeY, ez);
    cam.lookAt(ex + Math.sin(yaw) * Math.cos(pitch), eyeY + Math.sin(pitch), ez - Math.cos(yaw) * Math.cos(pitch));
    Object.assign(pose, { x: at.x, z: at.z, y: eyeY, heading, speed: paused ? 0 : shownSpeed });
    const now = performance.now();
    if (hudOn && now - inspectAt > 330) { inspectAt = now; building = inspectHere(); paintBuilding(); }
    if (hudOn) paintProgress();
    if (now - lastSave > 2000 && !agent) { lastSave = now; writeStore({ key: tour.roadsKey, s, speed, view }); }
  }
  function inspectHere() {
    const useCursor = cursor && performance.now() - cursor.t < 2500 && cursor.over;
    try { return inspector.at(useCursor ? cursor.nx : 0, useCursor ? cursor.ny : 0); } catch { return null; }
  }
  function orbitUpdate(dt) {
    const cam = ctx.camera;
    if (!orbit.dragging) orbit.angle += 0.22 * dt;
    const r = orbit.r, c = Math.cos(orbit.elev);
    cam.position.set(orbit.x + Math.sin(orbit.angle) * r * c, orbit.y + r * Math.sin(orbit.elev), orbit.z + Math.cos(orbit.angle) * r * c);
    if (cam.fov !== 55) { cam.fov = 55; cam.updateProjectionMatrix(); }
    cam.lookAt(orbit.x, orbit.y, orbit.z);
    Object.assign(pose, { x: orbit.x, z: orbit.z, y: cam.position.y, heading: -orbit.angle, speed: 0 });
    const now = performance.now();
    if (hudOn && now - inspectAt > 400) { inspectAt = now; paintBuilding(); }
    if (hudOn) paintProgress();
  }
  function startOrbit() {
    const info = inspectHere() ?? building;
    const b = info && inspector.bounds(info);
    if (!b) { toast('Nothing to orbit here: aim at a building.'); return; }
    building = info;
    const cam = ctx.camera;
    orbit = { x: b.x, y: Math.max(b.y, ctx.ground(b.x, b.z) + 4), z: b.z, r: Math.min(240, Math.max(28, b.r * 2.4)), elev: 0.42,
      angle: Math.atan2(cam.position.x - b.x, cam.position.z - b.z), dragging: false };
    toast(`Orbiting ${info.name ?? info.id ?? info.module}. O or Space to ride on.`);
  }
  // snap: no easing into the new view (scripts take a picture on the next frame).
  function setView(v, snap = false) { if (VIEWS.includes(v)) { view = v; lookYaw = 0; lookPitch = 0; orbit = null; if (snap) yaw = null; } }
  function cycleView() { setView(VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]); }

  // ---- start and stop ----
  async function startRide(opts = {}) {
    if (active) return api.info();
    await load();
    // URL settings (?qaAt, ?qaDistrict, ?qaView) apply to the first start only.
    const q = (k) => opts[k] ?? (startedOnce ? null : params.get('qa' + k[0].toUpperCase() + k.slice(1)));
    let at = null;
    if (q('at') != null && Number.isFinite(Number(q('at')))) at = Number(q('at'));
    else if (q('district')) at = districtStart(path, q('district'));
    if (at === null && !opts.here && saved.key === tour.roadsKey && Number.isFinite(saved.s) && saved.s > 0) at = saved.s;
    if (at === null) { const p = ctx.player?.(); at = p ? nearestS(path, p.x, p.z, 800) : null; }
    jumpTo(at ?? 0);
    if (q('view')) setView(q('view'));
    if (opts.paused != null) paused = Boolean(opts.paused);
    active = true; startedOnce = true; lastUpdate = performance.now(); rideStarted = performance.now();
    lastDistrict = null;
    ctx.enter(ctx.player?.() ?? undefined);
    document.getElementById('flight')?.setAttribute('hidden', '');
    hud.root.hidden = !hudOn;
    if (!agent) recorder.start();
    watchdog = setInterval(() => { if (active && document.visibilityState === 'visible' && performance.now() - lastUpdate > 6000) finish(false); }, 1000);
    paintStatus();
    return api.info();
  }
  let watchdog = null, startedOnce = false;
  async function finish(leaveFlight = true) {
    if (!active) return;
    if (note) await endNote();
    if (textBox) closeText(false);
    active = false; orbit = null;
    clearInterval(watchdog);
    if (!agent) writeStore({ key: tour.roadsKey, s, speed, view });
    recorder?.stop();
    hud.root.hidden = true;
    if (leaveFlight) ctx.leave();
    if (store?.unsaved()) store.download(!store.endpoint).catch(() => {});
  }

  // ---- notes ----
  function cameraPose() {
    const c = ctx.camera, d = c.getWorldDirection(c.position.clone()).multiplyScalar(30).add(c.position);
    return { eye: c.position.toArray(), target: d.toArray(), fov: c.fov, view: orbit ? 'orbit' : view };
  }
  async function beginNote({ voice = false, tag = null } = {}) {
    if (note) return note;
    const place = placeNow(), info = inspectHere() ?? building;
    note = { place, building: info, camera: cameraPose(), weather: ctx.weather(), createdAt: new Date(), rideSeconds: (performance.now() - rideStarted) / 1000,
      tag, shot: recorder.screenshot(), clip: recorder.keepClip(), voice: null, voiceError: null, starting: null };
    const mine = note;
    paintRec();
    if (voice) {
      mine.starting = recorder.voice({ speech }).then((h) => { mine.voice = h; }).catch((e) => { mine.voiceError = e; toast(`Microphone not available (${e.name ?? e.message}). The note keeps its picture and clip.`); });
      await mine.starting;
    }
    paintRec();
    return mine;
  }
  async function endNote({ written = null, tag } = {}) {
    const n = note;
    if (!n) return null;
    note = null; paintRec();
    await n.starting;
    const [voiceR, clipR, shotR] = await Promise.all([n.voice?.stop() ?? null, n.clip?.stop() ?? null, n.shot]);
    const files = {}, bytes = {};
    if (shotR?.blob) { files['screenshot.png'] = shotR.blob; bytes.screenshot = shotR.blob.size; }
    if (clipR?.blob?.size) { const name = `clip.${extensionFor(clipR.type)}`; files[name] = clipR.blob; bytes.clip = clipR.blob.size; }
    if (voiceR?.blob?.size) { const name = `voice.${extensionFor(voiceR.type)}`; files[name] = voiceR.blob; bytes.voice = voiceR.blob.size; }
    const b = n.building;
    const record = makeNote({
      ride: store.ride, index: store.nextIndex(), createdAt: n.createdAt, rideSeconds: n.rideSeconds, tag: tag ?? n.tag, written,
      transcript: voiceR ? { text: voiceR.transcript ?? '', source: voiceR.transcript != null ? 'browser-speech' : 'none', service: voiceR.transcript != null ? serviceName() : null } : null,
      place: { street: n.place.street, crossFrom: n.place.crossFrom, crossTo: n.place.crossTo, district: n.place.district, districtName: n.place.districtName,
        lat: n.place.lat, lon: n.place.lon, x: n.place.x, z: n.place.z, heading: n.place.heading, rideMetre: n.place.s, repeat: n.place.repeat },
      building: b ? { id: b.id, kind: b.kind, module: b.module, name: b.name, address: b.address, triangles: b.triangles, objectName: b.objectName, distance: b.distance, categories: b.categories, heightM: b.heightM } : null,
      camera: n.camera, weather: n.weather,
      files: { screenshot: files['screenshot.png'] ? 'screenshot.png' : null, clip: Object.keys(files).find((k) => k.startsWith('clip.')) ?? null, voice: Object.keys(files).find((k) => k.startsWith('voice.')) ?? null },
      media: { clipSeconds: clipR?.seconds ?? null, clipPreRollSeconds: clipR?.preRoll ?? null, voiceSeconds: voiceR?.seconds ?? null, bytes },
    });
    const status = await store.add(record, files);
    toast(status === 'saved' ? `Note ${record.index} saved${record.tagLabel ? ` · ${record.tagLabel}` : ''}` : `Note ${record.index} kept for the zip (Z downloads it)`);
    paintNotes();
    return record;
  }
  async function quickTag(tag) {
    await beginNote({ tag });
    return endNote({ tag });
  }
  function openText() {
    if (textBox) return;
    beginNote({});
    textBox = hud.text;
    textBox.hidden = false;
    hud.textInput.value = ''; hud.textTag = null; paintTextTags();
    hud.textInput.focus();
  }
  function closeText(save) {
    if (!textBox) return;
    textBox.hidden = true; textBox = null;
    const text = hud.textInput.value.trim();
    hud.textInput.blur();
    document.getElementById('world')?.focus({ preventScroll: true });
    if (save && (text || hud.textTag)) endNote({ written: text || null, tag: hud.textTag });
    else if (note) { const n = note; note = null; paintRec(); n.clip?.stop(); }
  }
  async function deleteLast() {
    const gone = await store.removeLast();
    toast(gone ? `Note ${gone.index} deleted` : 'No note to delete');
    paintNotes();
  }

  // ---- keys (capture phase: the game's own handlers never see the ride's keys) ----
  const HANDLED = new Set([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'c', 'h', 'o', 'k', 'j', 'l', 'n', 't', 'a', 'x', 'z', 'delete', 'backspace', 'escape', '?', '/', '1', '2', '3', '4', '5', '6', '7', '8', '9', '+', '=', '-', '_']);
  function onKeyDown(e) {
    if (!active) return;
    const k = e.key.toLowerCase();
    if (e.target === hud?.textInput) return; // typing a note
    if (e.target === hud?.district) { // picking a district: Esc closes the picker, not the ride
      if (k === 'escape') { e.preventDefault(); e.stopImmediatePropagation(); hud.district.blur(); canvas.parentElement?.focus({ preventScroll: true }); }
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || !HANDLED.has(k)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.repeat && k !== 'arrowup' && k !== 'arrowdown') return;
    if (k === 'escape') { if (orbit) orbit = null; else finish(true); return; }
    if (k === 'n') { if (holdN?.toggle) { holdN = null; endNote(); } else if (!note) { holdN = { t: performance.now(), toggle: false }; beginNote({ voice: true }); } return; }
    if (/^[1-9]$/.test(k)) { const tag = TAGS.find((t) => t.key === k).id; if (note) note.tag = tag, paintRec(); else quickTag(tag); return; }
    if (k === ' ') { if (orbit) orbit = null; else paused = !paused; }
    else if (k === 'arrowup' || k === '+' || k === '=') speed = Math.min(SPEED_MAX, speed + SPEED_STEP);
    else if (k === 'arrowdown' || k === '-' || k === '_') speed = Math.max(SPEED_MIN, speed - SPEED_STEP);
    else if (k === 'arrowleft') setView(view === 'left' ? 'ahead' : 'left');
    else if (k === 'arrowright') setView(view === 'right' ? 'ahead' : 'right');
    else if (k === 'c') cycleView();
    else if (k === 'h') setView(view === 'high' ? 'ahead' : 'high');
    else if (k === 'o') { if (orbit) orbit = null; else startOrbit(); }
    else if (k === 'k') jumpTo(nextStreetS(path, s), 'Next street');
    else if (k === 'j') { hud.district.focus(); }
    else if (k === 'l') { const p = ctx.player?.(); const at = p && nearestS(path, p.x, p.z, 1500); if (at != null) jumpTo(at, 'Started from the taxi\'s street'); else toast('No ride street near the taxi'); }
    else if (k === 't') openText();
    else if (k === 'a') { if (speechAvailable()) { speech = !speech; writeStore({ speech }); paintStatus(); toast(speech ? 'Speech to text on' : 'Audio only: nothing is sent to a speech service'); } }
    else if (k === 'x') { skipRepeats = !skipRepeats; toast(skipRepeats ? 'Repeated stretches are skipped' : 'Repeated stretches are driven'); }
    else if (k === 'z') store.download(!store.endpoint).then((done) => toast(done ? 'Zip downloaded' : 'Every note is already on disk'));
    else if (k === 'delete' || k === 'backspace') deleteLast();
    else if (k === '?' || k === '/') hud.help.hidden = !hud.help.hidden;
    paintProgress();
  }
  function onKeyUp(e) {
    if (!active || e.key.toLowerCase() !== 'n' || !holdN) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (performance.now() - holdN.t < 350) holdN.toggle = true; // a tap: record until N again
    else { holdN = null; endNote(); }
  }
  addEventListener('keydown', onKeyDown, true);
  addEventListener('keyup', onKeyUp, true);
  addEventListener('blur', () => { if (active && holdN && !holdN.toggle) { holdN = null; endNote(); } });

  // Mouse: look around (drag), orbit (drag, wheel), and the cursor the building panel reads.
  const canvas = ctx.renderer.domElement;
  let drag = null;
  canvas.addEventListener('pointermove', (e) => {
    if (!active) return;
    const r = canvas.getBoundingClientRect();
    cursor = { nx: ((e.clientX - r.left) / r.width) * 2 - 1, ny: -(((e.clientY - r.top) / r.height) * 2 - 1), t: performance.now(), over: true };
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
    if (orbit) { orbit.angle -= dx * 0.006; orbit.elev = Math.max(0.05, Math.min(1.35, orbit.elev + dy * 0.004)); }
    else { lookYaw = Math.max(-2.6, Math.min(2.6, lookYaw + dx * 0.004)); lookPitch = Math.max(-0.9, Math.min(0.9, lookPitch - dy * 0.003)); }
  });
  canvas.addEventListener('pointerleave', () => { if (cursor) cursor.over = false; });
  canvas.addEventListener('pointerdown', (e) => { if (!active) return; drag = { x: e.clientX, y: e.clientY }; if (orbit) orbit.dragging = true; });
  addEventListener('pointerup', () => { drag = null; if (orbit) orbit.dragging = false; });
  canvas.addEventListener('wheel', (e) => { if (!active || !orbit) return; e.preventDefault(); orbit.r = Math.max(12, Math.min(400, orbit.r * (e.deltaY > 0 ? 1.1 : 0.9))); }, { passive: false });

  // ---- HUD ----
  const hud = { root: null };
  function buildHud() {
    const style = el('style', { textContent: CSS });
    const progress = el('div', { className: 'qa-panel qa-progress' });
    const district = el('select', { className: 'qa-district', title: 'Jump to a district (J)' });
    district.append(new Option('Jump to a district… (J)', ''));
    for (const d of path.districts) district.append(new Option(`${d.name} · ${fmtInt(d.streets)} blocks · ${(d.streetM / 1000).toFixed(1)} km`, d.id));
    district.onchange = () => { const at = districtStart(path, district.value); if (at != null) jumpTo(at, `Now in ${path.districts.find((d) => d.id === district.value).name}`); district.value = ''; district.blur(); canvas.parentElement?.focus({ preventScroll: true }); };
    const buildingBox = el('div', { className: 'qa-panel qa-building' });
    const rec = el('div', { className: 'qa-rec', hidden: true });
    const big = el('button', { className: 'qa-talk', title: 'Hold N, or click to start and click again to stop' }, 'Hold N to talk');
    big.onclick = () => { if (note && !textBox) { holdN = null; endNote(); } else if (!note) { holdN = { t: 0, toggle: true }; beginNote({ voice: true }); } };
    const writeBtn = el('button', { className: 'qa-small', onclick: openText }, 'Write · T');
    const tagRow = el('div', { className: 'qa-tags' }, ...TAGS.map((t) => el('button', { className: 'qa-tag', title: `Quick note: ${t.label} (${t.key})`, onclick: () => (note ? (note.tag = t.id, paintRec()) : quickTag(t.id)) }, `${t.key} ${t.label}`)));
    const list = el('ol', { className: 'qa-list' });
    const status = el('p', { className: 'qa-status' });
    const notesBox = el('div', { className: 'qa-panel qa-notes' }, el('div', { className: 'qa-row' }, big, writeBtn), tagRow, list, status);
    const textInput = el('textarea', { className: 'qa-text-input', rows: 2, placeholder: 'Type the note. Enter saves, Shift+Enter for a new line, Esc cancels.' });
    const textTags = el('div', { className: 'qa-tags' });
    const text = el('div', { className: 'qa-panel qa-text', hidden: true }, el('strong', {}, 'Written note (the picture is from when you pressed T)'), textInput, textTags);
    textInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); closeText(true); }
      else if (e.key === 'Escape') { e.preventDefault(); closeText(false); }
    });
    const help = el('div', { className: 'qa-panel qa-help', hidden: true });
    help.innerHTML = HELP;
    const cross = el('div', { className: 'qa-cross' });
    const toastEl = el('div', { className: 'qa-toast', hidden: true });
    const helpBtn = el('button', { className: 'qa-small qa-help-btn', onclick: () => (help.hidden = !help.hidden) }, 'Keys and privacy · ?');
    const leave = el('button', { className: 'qa-small qa-leave', onclick: () => finish(true) }, 'Leave · Esc');
    const root = el('section', { className: 'qa-ride', hidden: true, ariaLabel: 'QA ride' }, style, progress, district, buildingBox, rec, notesBox, text, help, cross, toastEl, el('div', { className: 'qa-corner' }, helpBtn, leave));
    document.body.append(root);
    Object.assign(hud, { root, progress, district, building: buildingBox, rec, big, list, status, text, textInput, textTags, help, toast: toastEl });
    hud.textTag = null;
  }
  function paintTextTags() {
    hud.textTags.replaceChildren(...TAGS.map((t) => el('button', { className: 'qa-tag' + (hud.textTag === t.id ? ' on' : ''), onclick: () => { hud.textTag = hud.textTag === t.id ? null : t.id; paintTextTags(); hud.textInput.focus(); } }, t.label)));
  }
  let lastProgress = '';
  function paintProgress() {
    if (!hud.progress) return;
    const p = placeAt(path, s);
    if (p.district !== lastDistrict) { if (lastDistrict) toast(`Now in ${p.districtName}`); lastDistrict = p.district; }
    const between = p.crossFrom && p.crossTo && p.crossFrom !== p.crossTo ? `between ${p.crossFrom} and ${p.crossTo}` : p.crossFrom || p.crossTo ? `at ${p.crossFrom ?? p.crossTo}` : '';
    const html = `<small>QA RIDE · ${p.districtName} · ${fmtInt(p.districtDone)} / ${fmtInt(p.districtStreets)} blocks</small>`
      + `<strong>${esc(p.street)}${p.repeat ? ' <em>repeat</em>' : ''}</strong><span>${esc(between)}</span>`
      + `<span>Street ${fmtInt(p.streetsDone)} of ${fmtInt(p.streets)} · ${(p.share * 100).toFixed(1)} % · ${fmtLeft(p.left / speed)} left at ${speed} m/s</span>`
      + `<span>${orbit ? 'Orbit: drag to turn, wheel to zoom, O to ride on' : `${paused ? 'Paused · ' : ''}${speed} m/s · view ${view}${skipRepeats ? ' · skipping repeats' : ''}`}</span>`;
    if (html !== lastProgress) { hud.progress.innerHTML = html; lastProgress = html; }
    if (toastUntil && performance.now() > toastUntil) { hud.toast.hidden = true; toastUntil = 0; }
  }
  function paintBuilding() {
    const b = building;
    if (!hud.building) return;
    if (!b) { hud.building.innerHTML = '<small>CENTRE</small><strong>Nothing within 400 m</strong>'; return; }
    if (b.kind === 'none') {
      hud.building.innerHTML = `<small>CENTRE · ${b.distance} m</small><strong>No building</strong><span>${esc(b.objectName ?? '?')} · ${esc(b.module)} · ${fmtInt(b.triangles)} triangles</span>${b.address ? `<span>${esc(b.address)}</span>` : ''}`;
      return;
    }
    const kind = { generic: 'generic footprint', hero: 'hero front', landmark: 'landmark', none: 'not a building' }[b.kind];
    hud.building.innerHTML = `<small>${cursor?.over && performance.now() - cursor.t < 2500 ? 'CURSOR' : 'CENTRE'} · ${b.distance} m</small>`
      + `<strong>${esc(b.name ?? (b.id ? `Building ${b.id}` : b.objectName ?? 'Unnamed'))}</strong>`
      + `<span>${esc(kind)} · ${esc(b.module)}</span>`
      + (b.address ? `<span>${esc(b.address)}</span>` : '')
      + `<span>${fmtInt(b.triangles)} triangles${b.heightM ? ` · ${b.heightM} m tall` : ''}${b.categories?.length ? ` · shops: ${esc(b.categories.join(', '))}` : ''}</span>`
      + (b.id && b.name ? `<span>footprint ${esc(b.id)}</span>` : '');
  }
  function paintRec() {
    if (!hud.rec) return;
    const on = Boolean(note);
    hud.rec.hidden = !on;
    const tag = note?.tag ? TAGS.find((t) => t.id === note.tag)?.label : null;
    hud.rec.textContent = on ? (note.voice ? `● REC  microphone on${tag ? ` · ${tag}` : ''}` : note.voiceError ? `● note · no microphone${tag ? ` · ${tag}` : ''}` : `● note${tag ? ` · ${tag}` : ''}`) : '';
    hud.big.classList.toggle('on', Boolean(note?.voice));
    hud.big.textContent = note?.voice ? 'Recording · release N' : 'Hold N to talk';
  }
  function paintNotes() {
    const last = store.list().slice(-5).reverse();
    hud.list.replaceChildren(...last.map((n) => el('li', {}, el('b', {}, `${n.index}. ${n.tagLabel ?? 'Note'}`), ` ${n.place.street}${n.place.crossFrom ? ` at ${n.place.crossFrom}` : ''}${n.text ? ` · “${n.text.slice(0, 60)}${n.text.length > 60 ? '…' : ''}”` : ''}`)));
    if (last.length) hud.list.append(el('li', { className: 'qa-del' }, 'Delete removes the last note'));
    paintStatus();
  }
  function paintStatus() {
    if (!hud.status || !store) return;
    const where = store.endpoint === null ? 'Looking for the notes folder…'
      : store.endpoint ? `Notes save to ${store.folder}/ (NOTES.md lists them)`
        : 'No notes endpoint on this server: notes stay in this page; Z downloads them as one zip (also on leaving).';
    const talk = !speechAvailable() ? 'Speech to text: not in this browser. The audio file is kept.'
      : speech ? `Speech to text on: your browser sends the spoken audio to ${serviceName()}. A: audio only.`
        : 'Audio only: no speech service. A turns speech to text on.';
    hud.status.textContent = `${store.count()} notes · ${where} ${talk}`;
  }
  function toast(text) {
    if (!hud.toast) return;
    hud.toast.textContent = text; hud.toast.hidden = !hudOn; toastUntil = performance.now() + 2600;
  }

  // ---- entries: the start screen and the menu ----
  function addEntries() {
    const introBtn = el('button', { className: 'quiet', id: 'qa-ride-start', disabled: true, title: 'Ride every street to check the buildings, with voice notes' }, 'QA ride');
    introBtn.onclick = () => startRide();
    const fly = document.getElementById('fly-start');
    fly?.after(introBtn);
    const menuBtn = el('button', { id: 'qa-ride-menu', title: 'Ride every street to check the buildings, with voice notes' }, 'QA ride · check every street');
    menuBtn.onclick = () => startRide();
    document.getElementById('fly-drive')?.after(menuBtn);
    // Ready with the game: the fly button is enabled once the city has loaded.
    const ready = () => !fly || !fly.disabled;
    const go = () => { introBtn.disabled = false; if (params.get('qa') === 'ride') startRide(); };
    if (ready()) requestAnimationFrame(go);
    else new MutationObserver((_, ob) => { if (ready()) { ob.disconnect(); requestAnimationFrame(go); } }).observe(fly, { attributes: true, attributeFilter: ['disabled'] });
  }
  if (params.has('qa') || params.has('perf')) addEntries();

  // ---- the agent's handle (scripts/qa/waterfront/qa-ride.mjs) ----
  const api = {
    start: (opts) => startRide(opts),
    stop: () => finish(true),
    ready: () => Boolean(path) && active,
    info: () => (path ? { active, s, total: path.total, speed, paused, view, orbit: Boolean(orbit), streets: path.streets, missing: path.missing.length, uncovered: path.uncovered.length,
      jumps: path.steps.filter((st) => st.jump).length, notes: store?.count() ?? 0, endpoint: store?.endpoint ?? null, folder: store?.folder ?? null, ride: store?.ride ?? null,
      recorder: { video: recorder?.videoType ?? '', speech: speechAvailable(), speechOn: speech } } : { active, loading: Boolean(loading) }),
    districts: () => path.districts.map(({ id, name, s0, s1, streets, streetM }) => ({ id, name, s0, s1, streets, streetM })),
    stations: (district, every = 40) => stations(path, district, every),
    goto(metre, opts = {}) { jumpTo(metre); if (opts.view) setView(opts.view, true); paused = opts.pause ?? true; return placeNow(); },
    setView: (v) => setView(v, true),
    /** Hold the camera at `from` [x, y, z] looking at `at` [x, y, z] (until goto, setView or Space). */
    aim(at, from) {
      const [x, y, z] = at, [fx, fy, fz] = from, r = Math.max(1, Math.hypot(fx - x, fy - y, fz - z));
      orbit = { x, y, z, r, elev: Math.asin(Math.max(-1, Math.min(1, (fy - y) / r))), angle: Math.atan2(fx - x, fz - z), dragging: true };
    },
    place: () => placeNow(),
    inspect(nx = 0, ny = 0) { const info = inspector.at(nx, ny); if (!info) return null; const { hit, ...rest } = info; return rest; },
    settled: () => Boolean(ctx.city?.info().settled),
    frame: () => recorder.nextFrame(),
    probe(opts = {}) { const p = placeNow(); return prober.probe({ x: p.x, z: p.z, heading: p.heading, edge: p.edge, groundY: p.groundY }, opts); },
    hud(on) { hudOn = Boolean(on); if (hud.root) hud.root.hidden = !hudOn || !active; },
    notes: () => store?.list() ?? [],
    /** Record a note from a script (tests): {voice, holdMs, tag, text}. */
    async testNote({ voice = false, holdMs = 1500, tag = null, text = null } = {}) {
      if (text != null) { await beginNote({ tag }); return endNote({ written: text, tag }); }
      await beginNote({ voice, tag });
      await new Promise((r) => setTimeout(r, holdMs));
      return endNote({ tag });
    },
    deleteLast: () => deleteLast(),
    /** The scene's top-level groups: name, meshes and triangles (what the building panel calls a module). */
    modules() {
      return ctx.scene.children.map((o) => { let meshes = 0, tris = 0; o.traverse((m) => { if (m.isMesh) { meshes++; const g = m.geometry; tris += g ? Math.round((g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3) : 0; } }); return { name: o.name, type: o.type, visible: o.visible, meshes, tris }; });
    },
    names(x, z, r = 60) {
      const out = new Map();
      ctx.scene.traverse((m) => { if (!m.isMesh) return; const p = m.getWorldPosition(m.position.clone()); if (Math.hypot(p.x - x, p.z - z) > r && !m.isInstancedMesh) return; const chain = []; for (let q = m; q && q !== ctx.scene; q = q.parent) if (q.name) chain.push(q.name); const k = chain.slice(0, 3).join(' < '); out.set(k, (out.get(k) ?? 0) + 1); });
      return [...out].sort((a, b) => b[1] - a[1]).slice(0, 80);
    },
    zip: async () => { const b = await store.zip(true); return b.size; },
  };
  if (params.has('qa') || params.has('perf')) window.__qaRide = api;

  // The object main.js holds as `flight`: the ride while it is on, the free flight otherwise.
  return {
    get pose() { return active ? pose : flight.pose; },
    contains: (x, z) => flight.contains(x, z),
    moveTo: (...a) => flight.moveTo(...a),
    visit: (id) => flight.visit(id),
    clear: () => flight.clear(),
    key: (k, down) => (active ? false : flight.key(k, down)),
    update: (dt) => (active ? rideUpdate(dt) : flight.update(dt)),
  };
}

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const HELP = `<strong>QA ride keys</strong>
<dl>
<dt>Space</dt><dd>Pause or ride on</dd>
<dt>↑ ↓</dt><dd>Faster or slower (10 to 60 m/s)</dd>
<dt>← →</dt><dd>Look left or right at the building fronts (again: ahead)</dd>
<dt>C · H</dt><dd>Next view (ahead, left, right, high) · high view</dd>
<dt>Drag</dt><dd>Look around</dd>
<dt>O</dt><dd>Stop and orbit the building at the cursor or the centre (drag, wheel)</dd>
<dt>K</dt><dd>Skip to the next street</dd>
<dt>J</dt><dd>Jump to a district</dd>
<dt>L</dt><dd>Start here: the ride street nearest the taxi</dd>
<dt>X</dt><dd>Skip or drive the repeated stretches</dd>
<dt>N</dt><dd>Hold to record a voice note (tap: record until N again)</dd>
<dt>T</dt><dd>Write a note</dd>
<dt>1 to 9</dt><dd>Quick note with a tag; during a note, set its tag</dd>
<dt>Delete</dt><dd>Delete the last note</dd>
<dt>A</dt><dd>Speech to text on, or audio only</dd>
<dt>Z</dt><dd>Download the ride's notes as a zip (when they are not on disk)</dd>
<dt>Esc</dt><dd>Leave the ride (it remembers where you stopped)</dd>
</dl>
<strong>Privacy</strong>
<p>Notes stay on this Mac. On the dev server they are written to ~/workspace/ai-output/fog-city-qa-notes/; elsewhere they download as one zip. The game code uploads nothing.</p>
<p>The microphone is on only while a note records (the red mark shows it). The view clip is a rolling 8 to 16 s in this page's memory; it is kept only with a note.</p>
<p>Speech to text is done by your browser, not by the game: Chrome sends the audio of a spoken note to Google's speech service, Edge to Microsoft's, Safari to Apple's. Press A for audio only: then nothing goes to a speech service. The audio file is kept either way.</p>`;

const CSS = `
.qa-ride { position: fixed; inset: 0; pointer-events: none; z-index: 30; color: var(--ink, #f8f1df); font-size: 13px; }
.qa-ride[hidden] { display: none; }
.qa-panel { position: absolute; background: var(--panel, rgba(15,26,29,.87)); border-radius: 6px; padding: 9px 12px; display: flex; flex-direction: column; gap: 3px; pointer-events: auto; max-width: min(430px, calc(100vw - 30px)); }
.qa-panel small { color: var(--gold, #f7c774); letter-spacing: .06em; font-size: 11px; }
.qa-panel strong { color: #fff2d3; font-size: 15px; }
.qa-panel em { color: #9fc6c1; font-style: normal; font-size: 11px; border: 1px solid #9fc6c155; border-radius: 3px; padding: 0 4px; margin-left: 6px; }
.qa-progress { top: max(15px, env(safe-area-inset-top)); left: 15px; min-width: 290px; }
.qa-district { position: absolute; top: calc(max(15px, env(safe-area-inset-top)) + 118px); left: 15px; pointer-events: auto; color: #f7efde; background: #263839; border: 1px solid #d9d9c457; border-radius: 4px; padding: 6px 8px; font: inherit; max-width: 300px; color-scheme: dark; }
.qa-building { top: max(15px, env(safe-area-inset-top)); right: 15px; min-width: 240px; }
.qa-notes { right: 15px; bottom: 15px; width: min(430px, calc(100vw - 30px)); }
.qa-row { display: flex; gap: 8px; align-items: stretch; }
.qa-ride button { color: #f7efde; background: #263839; border: 1px solid #d9d9c457; border-radius: 4px; padding: 6px 9px; font: inherit; cursor: pointer; }
.qa-talk { flex: 1; font-size: 15px !important; padding: 11px 12px !important; background: #5b1f1f !important; border-color: #ff8a7a88 !important; }
.qa-talk.on { background: #c62828 !important; animation: qa-pulse 1s infinite; }
.qa-tags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.qa-tag { font-size: 11px !important; padding: 3px 6px !important; }
.qa-tag.on { background: #7a5b1f !important; }
.qa-list { margin: 4px 0 0; padding-left: 0; list-style: none; display: flex; flex-direction: column; gap: 2px; font-size: 12px; }
.qa-list b { color: var(--gold, #f7c774); font-weight: 600; }
.qa-del { color: #b9c4c0; font-size: 11px; }
.qa-status { margin: 4px 0 0; font-size: 11px; color: #c9d3cf; line-height: 1.35; }
.qa-rec { position: absolute; top: max(15px, env(safe-area-inset-top)); left: 50%; transform: translateX(-50%); background: #c62828; color: #fff; font-weight: 700; letter-spacing: .05em; padding: 8px 16px; border-radius: 20px; box-shadow: 0 0 0 4px #c6282855; animation: qa-pulse 1s infinite; }
.qa-rec[hidden] { display: none; }
@keyframes qa-pulse { 50% { box-shadow: 0 0 0 9px #c6282822; } }
.qa-text { left: 50%; bottom: 15px; transform: translateX(-50%); width: min(560px, calc(100vw - 30px)); }
.qa-text[hidden], .qa-help[hidden], .qa-toast[hidden] { display: none; }
.qa-text-input { width: 100%; box-sizing: border-box; font: inherit; color: #fff; background: #0b1416; border: 1px solid #d9d9c477; border-radius: 4px; padding: 6px; resize: vertical; }
.qa-help { left: 15px; bottom: 58px; max-height: calc(100vh - 220px); overflow: auto; width: min(430px, calc(100vw - 30px)); }
.qa-help dl { display: grid; grid-template-columns: max-content 1fr; gap: 2px 10px; margin: 4px 0 8px; }
.qa-help dt { color: var(--gold, #f7c774); }
.qa-help dd { margin: 0; }
.qa-help p { margin: 3px 0; line-height: 1.35; font-size: 12px; }
.qa-corner { position: absolute; left: 15px; bottom: 15px; display: flex; gap: 6px; pointer-events: auto; }
.qa-cross { position: absolute; left: 50%; top: 50%; width: 18px; height: 18px; margin: -9px 0 0 -9px; border: 2px solid #fff8; border-radius: 50%; box-shadow: 0 0 0 1px #0006; }
.qa-toast { position: absolute; left: 50%; top: 62px; transform: translateX(-50%); background: var(--panel, rgba(15,26,29,.87)); padding: 7px 14px; border-radius: 16px; }
@media (max-width: 760px) { .qa-building { top: auto; bottom: 280px; } .qa-district { top: 150px; } }
`;
