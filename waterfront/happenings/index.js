// waterfront/happenings: things that happen in the city for a few minutes (wave 3). Now and then, near the cab:
// a place to reach, a way to drive, a sight to photograph, a challenge worth double, a rush of riders, before the
// clock runs out. Done in time, it pays a line of its own ('happening:<key>-<serial>') and the event `happening`
// (career XP). Missed, a short note and nothing paid. (waterfront/loops attaches this module: loops/index.js.)
//
//   places.mjs  the street index (built in slices), the corner picker, the street walks, districts, sights
//   kinds.mjs   the six kinds: lines, pay, XP, clocks, and how one is made from the city around the cab
//   rules.mjs   the gate, the time to the next one, the clock, each kind's judge, the record 'fog-city-happenings.v1'
//   card.js     the card on the driving HUD (left column, order 15) while one is live: a click sets the waypoint
//   layer.js    the ring and the clock on the city map (__fogPlayground.addMapLayer)
//   page.js     the Happenings page of the Career panel: the one live now, done and missed by kind, the last few
//
// This file is the join: it reads the game each frame, asks the rules, books the pay, tells the game (event, notes),
// watches the album for a photo op's photo, and gives tests __fogLoops.module('happenings').startNow(kind) and info().
// The two imports that reach TypeScript (the world's water, the photo hunt's sights) are loaded when the module
// starts, so this chunk itself has none.
import { money } from '../loops/ui.js';
import { KINDS, withinText, makeHappening } from './kinds.mjs';
import { createStreets, photoSights } from './places.mjs';
import { createHappenings, gateOf } from './rules.mjs';
import { createCard } from './card.js';
import { createLayer } from './layer.js';
import { createPage } from './page.js';

/** The record is written this long (s) after a change at the latest, and this often while only the time to the next one moved. */
const WRITE_S = 2, IDLE_WRITE_S = 30;
/** The street index takes this many edges a frame until it is ready (about half a millisecond). */
const BUILD_EDGES = 2500;
/** The last places a new happening keeps away from. */
const RECENT = 3;

function newSeed() {
  try { return globalThis.crypto.getRandomValues(new Uint32Array(1))[0] || 1; }
  catch { return ((Date.now() % 2147483647) ^ Math.floor((globalThis.performance?.now() ?? 0) * 1000)) >>> 0 || 1; }
}

export function attachHappenings(ctx) {
  const roads = ctx.roads ?? ctx.geography?.roads ?? null;
  if (!roads?.nodes?.length || !roads?.edges?.length) return null;
  const world = ctx.geography?.world ?? ctx.world ?? null;
  const streets = createStreets(roads);
  const hap = createHappenings({ storage: ctx.storage ?? null, seed: newSeed() });
  const touch = () => Boolean(ctx.touchScreen?.matches);

  // ---------------------------------------------------------------- the city: water and sights (loaded at start)
  let water = null, waterTried = false, sightList = null, sights = null;
  import('../../src/sim/world.ts').then((m) => { if (world && typeof m.groundWater === 'function') water = (x, z) => m.groundWater(world, x, z); }).catch(() => {}).finally(() => { waterTried = true; });
  Promise.all([import('../playground/kinds/photo.mjs'), import('../playground/kinds/shared.mjs')]).then(([photo, shared]) => {
    sightList = Object.entries(photo.SIGHT).map(([id, s]) => ({ id, name: s.name, range: s.range, ...shared.local(s) }));
  }).catch(() => { sightList = []; });

  const recent = [];
  let carNow = null;
  /** What the city around the cab has for a new happening (kinds.mjs makeHappening's env). */
  function envNow(here) {
    let challenges = [];
    try { challenges = globalThis.__fogPlayground?.nearest?.(here.x, here.z, 24) ?? []; } catch { challenges = []; }
    if (!sights && sightList && streets.ready()) sights = photoSights(streets, sightList);
    let weather = null;
    try { weather = ctx.get?.().weather ?? null; } catch { weather = null; }
    return { here, streets, water, districts: ctx.geography?.districts ?? null, sights: sights ?? [], photo: typeof globalThis.__album?.photo === 'function', challenges, weather, avoid: recent };
  }
  function make(kind, rand) {
    if (!carNow) return null;
    if (!streets.ready()) streets.build(Infinity);
    // (the world's water is not known yet: no place is picked blind)
    if (world && !water && !waterTried) return null;
    return makeHappening(kind, envNow({ x: carNow.x, z: carNow.z }), rand);
  }

  // ---------------------------------------------------------------- the waypoint
  const pg = () => globalThis.__fogPlayground ?? null;
  function target() { const h = hap.live(); return h && h.state === 'live' ? h.target ?? { x: h.x, z: h.z } : null; }
  function go() {
    const p = target(), set = pg()?.setWaypoint;
    if (!p || typeof set !== 'function') return false;
    try { return Boolean(set(p)); } catch { return false; }
  }
  /** The waypoint is ours when it stands at `p` (a happening's place): it moves on or goes with the happening. */
  function waypointAt(p) {
    if (!p) return false;
    let w = null;
    try { w = pg()?.waypoint?.() ?? null; } catch { w = null; }
    if (!w) return false;
    if (p.id) return w.id === p.id;
    return Number.isFinite(w.x) && Math.hypot(w.x - p.x, w.z - p.z) < 60;
  }

  // ---------------------------------------------------------------- the views
  const card = createCard({ go });
  ctx.hud?.slot?.('left', card.node, { order: 15 });
  const layer = createLayer({ live: () => hap.live(), pick: target, touch });
  const page = createPage({ live: () => hap.live(), totals: () => hap.totals(), go });
  let layerAdded = false, nextTry = 0;

  // ---------------------------------------------------------------- pay
  const booking = new Set();
  /** Book every line the record still owes. The wallet takes an id once, so asking twice pays once. */
  function book() {
    for (const line of hap.owed()) {
      if (booking.has(line.id)) continue;
      booking.add(line.id);
      let booked;
      try { booked = Promise.resolve(ctx.meter.adjust(line.id, line.cents)); } catch { booking.delete(line.id); continue; }
      booked.then(() => { hap.settled(line.id); }, () => {}).finally(() => booking.delete(line.id));
    }
  }

  // ---------------------------------------------------------------- telling the game
  const note = (n) => { try { ctx.notes?.note?.({ kind: 'happening', label: 'Happening', ...n }); } catch { /* the notes are optional */ } };
  let photoBase = undefined, photoCam = null;
  function tell(said) {
    for (const s of said) {
      const h = s.h, k = KINDS[h?.kind];
      if (!k) continue;
      if (s.type === 'start') {
        recent.push({ x: h.x, z: h.z });
        if (recent.length > RECENT) recent.shift();
        photoBase = undefined; photoCam = null;
        note({ title: h.title, line: h.line, tone: k.toneName, glyph: k.glyph, key: 'happening', priority: 1, ms: 6500 });
      } else if (s.type === 'done') {
        book();
        try { ctx.emit?.('happening', { id: h.id, kind: h.kind, title: h.title, cents: h.cents, xp: h.xp }); } catch { /* listeners never break the game */ }
        note({ title: 'Made it: +' + money(h.cents), line: h.title + ' · ' + h.xp + ' XP', tone: 'mint', glyph: '✓', key: 'happening', priority: 1 });
        if (waypointAt(h.target)) try { pg()?.clearWaypoint?.(); } catch { /* the waypoint is the Playground's */ }
      } else if (s.type === 'miss') {
        note({ title: 'Missed: ' + h.title, line: s.why === 'fare' ? 'The ride fell through. Another comes soon.' : 'The clock ran out. Another comes soon.', tone: 'coral', glyph: '·', key: 'happening', priority: 1, moment: true });
        if (waypointAt(h.target)) try { pg()?.clearWaypoint?.(); } catch { /* the waypoint is the Playground's */ }
      } else if (s.type === 'stop') {
        const before = h.stops[s.stop - 1];
        note({ title: 'Stop ' + s.stop + ' of 3', line: 'On to stop ' + (s.stop + 1) + '.', tone: k.toneName, glyph: String(s.stop), key: 'happening-step', priority: 0, ms: 2200 });
        if (before && waypointAt(before)) go();
      } else if (s.type === 'broke') {
        note({ title: s.why === 'hit' ? 'A bump in the slow zone' : 'Over 15 mph', line: 'Drive the blocks again, slowly.', tone: 'coral', glyph: '!', key: 'happening-step', priority: 1, ms: 2600, moment: true });
      } else if (s.type === 'aboard') {
        note({ title: 'Rush rider aboard', line: 'The bonus pays at the drop-off.', tone: k.toneName, glyph: k.glyph, key: 'happening-step', priority: 0 });
      } else if (s.type === 'far') {
        note({ title: 'Not a rush rider', line: 'Pick up within ' + withinText(h.r) + ' of the ring in ' + (h.district?.name ?? 'the area') + '.', tone: 'coral', glyph: '!', key: 'happening-step', priority: 0 });
      } else if (s.type === 'photo-far') {
        note({ title: 'Too far for the photo op', line: 'Get within ' + withinText(h.r) + ' of ' + h.sight.name + '.', tone: 'coral', glyph: 'P', key: 'happening-step', priority: 1, ms: 3000, moment: true });
      } else if (s.type === 'photo-aim') {
        note({ title: h.sight.name + ' is not in the frame', line: 'Face it and take the photo again.', tone: 'coral', glyph: 'P', key: 'happening-step', priority: 1, ms: 3000, moment: true });
      }
    }
  }
  ctx.on?.((e) => { const said = hap.event(e); if (said.length) tell(said); }, ['challenge', 'fare']);

  // ---------------------------------------------------------------- a photo op's photo (the album, guarded)
  // While a photo op is live and photo mode is open (and a few seconds after), the album is asked every few frames
  // where its camera looks and when its last photo was taken; a new photo is judged from the camera last seen.
  let photoTail = 0, photoPoll = 0;
  function watchPhoto() {
    const h = hap.live();
    if (!h || h.state !== 'live' || h.kind !== 'photo') return;
    const on = Boolean(globalThis.document?.body?.classList.contains('album-photo'));
    if (on) photoTail = 240; else if (photoTail > 0) photoTail--; else if (photoBase !== undefined) return;
    if (++photoPoll % 5) return;
    let info = null;
    try { info = globalThis.__album?.info?.() ?? null; } catch { info = null; }
    if (!info) return;
    const at = info.last?.at ?? null;
    if (photoBase === undefined) { photoBase = at; return; }
    if (info.cam?.eye) photoCam = { x: info.cam.eye[0], z: info.cam.eye[2], yaw: info.cam.yaw };
    if (at !== photoBase) {
      photoBase = at;
      if (photoCam) tell(hap.photo(photoCam));
    }
  }

  // ---------------------------------------------------------------- the frame
  let started = false, hud = null, wrote = 0, wroteGap = hap.gap();
  const write = () => { wroteGap = hap.gap(); hap.flush(); };
  const leaving = () => { if (hap.dirty() || hap.gap() !== wroteGap) write(); };
  globalThis.addEventListener?.('pagehide', leaving);
  globalThis.document?.addEventListener?.('visibilitychange', () => { if (document.hidden) leaving(); });

  const look = { drive: false, free: false, clock: false, rushClock: false, judge: false, car: null, fare: null };
  const carLook = { x: 0, z: 0, speed: 0, hits: 0 }, fareLook = { phase: null, tripId: null };
  function read(f) {
    const g = f.g, car = g?.car;
    if (car && Number.isFinite(car.x) && Number.isFinite(car.z)) {
      carLook.x = car.x; carLook.z = car.z; carLook.speed = car.speed ?? 0; carLook.hits = car.hits ?? 0;
      look.car = carNow = carLook;
    } else look.car = carNow = null;
    const fare = g?.fare;
    if (fare && (fare.phase === 'pickup' || fare.phase === 'drop')) { fareLook.phase = fare.phase; fareLook.tripId = fare.tripId ?? null; look.fare = fareLook; }
    else look.fare = null;
  }

  function frame(f) {
    if (!started) {
      started = true;
      hud = ctx.$?.('hud') ?? globalThis.document?.getElementById('hud') ?? null;
      book();
    }
    if (!streets.ready()) streets.build(BUILD_EDGES);
    if (!layerAdded && f.t >= nextTry) {
      nextTry = f.t + 2;
      try { const add = pg()?.addMapLayer; if (typeof add === 'function') { add(layer); layerAdded = true; } } catch (error) { console.warn('[happenings] map layer', error); layerAdded = true; }
    }
    read(f);
    gateOf(f.state, !(hud && hud.hidden), look);
    const said = hap.step(f.ticks, look, streets.ready() ? make : null);
    if (said.length) tell(said);
    const h = hap.live();
    const paused = Boolean(h && h.state === 'live' && (h.kind === 'rush' ? Boolean(h.aboard) || !look.rushClock : !look.clock));
    card.frame(h, look.car, paused);
    // (the one explainer, in a calm moment with the card up: hud-notes gives explainers minutes apart)
    if (h?.state === 'live' && !paused && !hap.taught() && (ctx.notes?.mayIntroduce?.() ?? true)) {
      hap.teach();
      note({ title: 'Happenings come and go', line: (touch() ? 'Tap' : 'Click') + ' the card for the waypoint.', tone: KINDS[h.kind].toneName, glyph: '?', key: 'happening-teach', priority: 1, ms: 5200, intro: true });
    }
    watchPhoto();
    if (f.t - wrote >= WRITE_S && (hap.dirty() || (f.t - wrote >= IDLE_WRITE_S && hap.gap() !== wroteGap))) { wrote = f.t; write(); }
  }

  /** The live happening as tests and pictures read it (plain values only). */
  function liveInfo() {
    const h = hap.live();
    if (!h) return null;
    return {
      n: h.n, id: h.id, kind: h.kind, title: h.title, line: h.line, state: h.state, x: Math.round(h.x), z: Math.round(h.z), r: h.r,
      street: h.street, district: h.district?.name ?? null, left: h.left, total: h.total, cents: h.cents, xp: h.xp, target: h.target ? { ...h.target } : null,
      next: h.next ?? null, stops: h.stops?.map((s) => ({ x: Math.round(s.x), z: Math.round(s.z) })) ?? null,
      zone: h.zone ? { length: Math.round(h.zone.length), start: h.zone.points[0].map(Math.round), end: h.zone.points[h.zone.points.length - 1].map(Math.round), points: h.zone.points.length } : null,
      pass: h.pass ? { ...h.pass } : null, share: h.share ?? null, strikes: h.strikes ?? 0, aboard: h.aboard ?? null,
      sight: h.sight ? { ...h.sight } : null, challenge: h.challenge ? { ...h.challenge } : null,
    };
  }

  return {
    frame,
    /** For tests and pictures: the live happening, the time to the next one, the record's counts, the views. */
    info: () => ({ live: liveInfo(), ...hap.info(), streets: streets.info(), water: Boolean(water), sights: sights?.length ?? null, card: card.info(), layer: { added: layerAdded, ...layer.info() } }),
    /** Start a happening of `kind` now near the cab (tests and pictures): its info, or null when the city has none here. */
    startNow(kind) {
      try { read({ g: ctx.get?.() }); } catch { /* the car as last read */ }
      const said = hap.startNow(kind, make);
      if (!said) return null;
      tell(said);
      return liveInfo();
    },
    /** Set the waypoint to the live happening (the card's click). */
    waypoint: go,
    /** The live slow zone's or convoy's points, [[x, z], ...] (tests: drive along them). */
    zonePoints() { const h = hap.live(); const w = h?.zone ?? h?.way; return w ? w.points.map(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]) : null; },
    sections: [{ id: 'happenings', title: 'Happenings', order: 40, badge: page.badge, render: page.render }],
    summary() {
      const t = hap.totals();
      const missed = t.missed ? t.missed + ' missed' : null;
      return [
        { id: 'happenings-done', label: 'Happenings', value: t.done + ' done', ...(missed ? { detail: missed } : {}) },
        { id: 'happening-pay', label: 'Happening pay', value: money(t.paidCents) },
      ];
    },
  };
}
