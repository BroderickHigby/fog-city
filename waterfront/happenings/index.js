// waterfront/happenings: things that happen in the city for a few minutes (wave 3). Now and then, near the cab:
// a place to reach, a way to drive, a sight to photograph, a challenge worth double, a rush of riders, before the
// clock runs out. Done in time, it pays a line of its own ('happening:<key>-<serial>') and the event `happening`
// (career XP). Missed, a short note and nothing paid. (waterfront/loops attaches this module: loops/index.js.)
//
//   places.mjs  the street index (built in slices), the corner picker, the street walks, districts, sights
//   kinds.mjs   the six kinds: lines, pay, XP, clocks, and how one is made from the city around the cab
//   rules.mjs   the gate, the time to the next one, the clock, each kind's judge, the record 'fog-city-happenings.v1'
//   card.js     the card on the driving HUD (left column, order 15): an offer for a few seconds, back while the player
//               follows it or is near (loops/offer.mjs); a click sets the waypoint
//   layer.js    the ring and the clock on the city map (__fogPlayground.addMapLayer)
//   page.js     the Happenings page of the Career panel: the one live now, done and missed by kind, the last few
//
// This file is the join: it reads the game each frame, asks the rules, books the pay, tells the game (event, notes),
// watches the album for a photo op's photo, and gives tests __fogLoops.module('happenings').startNow(kind) and info().
// The two imports that reach TypeScript (the world's water, the photo hunt's sights) are loaded when the module
// starts, so this chunk itself has none.
import { money } from '../loops/ui.js';
import { createOffer } from '../loops/offer.mjs';
import { AREAS, KINDS, awayOf, withinText, makeHappening } from './kinds.mjs';
import { createStreets, photoSights } from './places.mjs';
import { createHappenings, gateOf } from './rules.mjs';
import { createCard } from './card.js';
import { createLayer } from './layer.js';
import { createPage } from './page.js';

/** The record is written this long (s) after a change at the latest, and this often while only the time to the next one moved. */
const WRITE_S = 2, IDLE_WRITE_S = 30;
/** The street index takes slices of this many edges, for at most BUILD_MS a frame (at least one slice), until it is
 *  ready (2,500 edges in one go took 2 to 5 ms a frame under SwiftShader while the code was cold). */
const BUILD_EDGES = 250, BUILD_MS = 0.6;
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
    offer.look();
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
  const offer = createOffer(() => waypointAt(target()));
  /** Has the card something to say now? */
  let up = false;
  const view = { up: false, mine: false, near: false, car: null, paused: false, seen: 0 };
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
  /** Told once: on the card for a few seconds, or in a note while the card can not show. (What only a player who took the
   *  happening up wants to know, tell() leaves out for the others.) */
  function news(onCard, n, cls = 'news') {
    if (ctx.hud?.shows?.(card.node, cls)) card.news(onCard); else note(n);
  }
  let photoBase = undefined, photoCam = null;
  function tell(said) {
    for (const s of said) {
      const h = s.h, k = KINDS[h?.kind];
      if (!k) continue;
      if (s.type === 'start') {
        recent.push({ x: h.x, z: h.z });
        if (recent.length > RECENT) recent.shift();
        photoBase = undefined; photoCam = null;
        // (its name and what it pays, as an offer: no story and no note. The city map and the Happenings page say more)
        offer.make(); up = true;
      } else if (s.type === 'done') {
        book();
        try { ctx.emit?.('happening', { id: h.id, kind: h.kind, title: h.title, cents: h.cents, xp: h.xp }); } catch { /* listeners never break the game */ }
        // (the card says it for 5 s by itself, a missed one too)
        news(null, { title: 'Made it: +' + money(h.cents), line: h.title + ' · ' + h.xp + ' XP', tone: 'mint', glyph: '✓', key: 'happening', priority: 1 }, 'over');
        if (waypointAt(h.target)) try { pg()?.clearWaypoint?.(); } catch { /* the waypoint is the Playground's */ }
      } else if (s.type === 'miss') {
        // (whoever let it go by hears nothing of it)
        const why = s.why === 'fare' ? 'The ride fell through.' : 'The clock ran out.';
        up = offer.mine() || waypointAt(h.target) || Boolean(h.pass || h.aboard);
        if (up) news({ line: why, ticks: 300 }, { title: 'Missed: ' + h.title, line: why, tone: 'coral', glyph: '·', key: 'happening', priority: 1, moment: true }, 'over');
        if (waypointAt(h.target)) try { pg()?.clearWaypoint?.(); } catch { /* the waypoint is the Playground's */ }
      } else if (s.type === 'stop') {
        offer.make();
        const before = h.stops[s.stop - 1], title = 'Stop ' + s.stop + ' of 3', line = 'On to stop ' + (s.stop + 1) + '.';
        news({ title: title + ' \u2713', line, ticks: 130 }, { title, line, tone: k.toneName, glyph: String(s.stop), key: 'happening-step', priority: 0, ms: 2200 });
        if (before && waypointAt(before)) go();
      } else if (s.type === 'broke') {
        const title = s.why === 'hit' ? 'A bump: start again' : 'Over 15 mph: start again', line = 'Drive the blocks again, slowly.';
        news({ title, line, bad: true, ticks: 180 }, { title, line, tone: 'coral', glyph: '!', key: 'happening-step', priority: 1, ms: 2600, moment: true });
      } else if (s.type === 'aboard') {
        const title = 'Rush rider aboard', line = 'The bonus pays at the drop-off.';
        news({ title, line, ticks: 180 }, { title, line, tone: k.toneName, glyph: k.glyph, key: 'happening-step', priority: 0 });
      } else if (s.type === 'far' && up) {
        const line = 'Pick up within ' + withinText(h.r) + ' of the ring in ' + (h.district?.name ?? 'the area') + '.';
        news({ title: 'Not a rush rider', line, bad: true, ticks: 240 }, { title: 'Not a rush rider', line, tone: 'coral', glyph: '!', key: 'happening-step', priority: 0 });
      } else if (s.type === 'photo-far' && up) {
        const line = 'Get within ' + withinText(h.r) + ' of ' + h.sight.name + '.';
        news({ title: 'Too far: within ' + withinText(h.r), line, bad: true, ticks: 240 }, { title: 'Too far for the photo op', line, tone: 'coral', glyph: 'P', key: 'happening-step', priority: 1, ms: 3000, moment: true });
      } else if (s.type === 'photo-aim') {
        const line = 'Face it and take the photo again.';
        news({ title: 'Not in the frame: again', line, bad: true, ticks: 240 }, { title: h.sight.name + ' is not in the frame', line, tone: 'coral', glyph: 'P', key: 'happening-step', priority: 1, ms: 3000, moment: true });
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
    if (!streets.ready()) { const t0 = performance.now(); while (!streets.build(BUILD_EDGES) && performance.now() - t0 < BUILD_MS); }
    if (!layerAdded && f.t >= nextTry) {
      nextTry = f.t + 2;
      try { const add = pg()?.addMapLayer; if (typeof add === 'function') { add(layer); layerAdded = true; } } catch (error) { console.warn('[happenings] map layer', error); layerAdded = true; }
    }
    read(f);
    gateOf(f.state, !(hud && hud.hidden), look);
    const said = hap.step(f.ticks, look, streets.ready() ? make : null);
    if (said.length) tell(said);
    const h = hap.live();
    view.paused = Boolean(h && h.state === 'live' && (h.kind === 'rush' ? Boolean(h.aboard) || !look.rushClock : !look.clock));
    view.seen = h && ctx.hud?.onScreen?.(card.node) ? f.ticks : 0;
    if (h?.state === 'live') up = offer.shows(awayOf(h, look.car), AREAS.has(h.kind), f.ticks, view.seen) || Boolean(h.pass) || Boolean(h.aboard);
    else if (h?.state === 'done') up = true; // (a missed one says so only to a player who took it: tell())
    view.up = up; view.mine = offer.mine(); view.near = offer.near(); view.car = look.car;
    card.frame(h, view);
    // (while its card is up or the player follows it, no big street event: one thing at a time)
    if (h?.state === 'live' && (up || view.mine)) ctx.claim?.('street-big', 'happenings'); else ctx.release?.('street-big', 'happenings');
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
    info: () => ({ live: liveInfo(), ...hap.info(), streets: streets.info(), water: Boolean(water), sights: sights?.length ?? null, card: card.info(), offer: { up, ...offer.info() }, layer: { added: layerAdded, ...layer.info() } }),
    /** Start a happening of `kind` now near the cab (tests and pictures): its info, or null when the city has none here. */
    startNow(kind) {
      try { read({ g: ctx.get?.() }); } catch { /* the car as last read */ }
      // (a kind can find no place in one go, a slow zone about once in 120: a few goes, so that a test gets its happening)
      let said = null;
      for (let i = 0; i < 6 && !said; i++) said = hap.startNow(kind, make);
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
