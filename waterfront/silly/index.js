// waterfront/silly: small silly things on every street of the city (owner, 2026-12-25: gnomes, balloons, hot air balloons,
// the Sasquatch in more places, "you should be able to hit" them "just like you hit trees").
//
//   spots.mjs   where: about one on every 220 yards of street, dealt anew for each page and each time the player has left
//   troupe.mjs  what they do, how they see the car come, what a hit does to them
//   shapes.js   their shapes      stage.js  one draw for all of them      voices.mjs  their sounds
//   haunts.mjs  the other woods of the Sasquatch (waterfront/wild/bigfoot.js)
//
// A place is made 280 m ahead and taken down 340 m behind, never while the player looks at it from near by. Nothing here is
// solid: no hit slows the car. They are there while the player drives freely; none comes in a race, in a mission, in the
// ten-minute loop or with a rider on board. Off with ?silly=off. Tests: __fogLoops.module('silly').
import { Vector3 } from 'three';
import { circleBlockedBand } from '../../src/sim/world.ts';
import { createHands, newPlayer, readPlayer } from '../wild/hands.js';
import { createPuffs } from '../wild/puffs.js';
import { createWildSound } from '../wild/sounds.mjs';
import { lineOf } from '../wild/runaway-brain.mjs';
import { DROP, KIND, MAKE, clearOfPeople, createSpots, hash, skyBalloons } from './spots.mjs';
import { GNOMES_IN, createTroupe, needs, sides } from './troupe.mjs';
import { createTally } from './tally.js';
import { hauntAt, streetAt, streetsOf } from './haunts.mjs';
import { VOICES } from './voices.mjs';

/** Streets sorted into cells each frame at the start; places at most; balloons in the sky. */
const EDGES_A_FRAME = 300, CENSUS_A_FRAME = 500, MOST = 20, IN_THE_SKY = 7;
/** Nearer than this they move in every frame; further away ten times a second (m). */
const CLOSE = 120;
/** One of them comes in full view only from here on (m). */
const FAR = 205;
const CONFETTI = ['#ff4d6d', '#ffd23f', '#3bceac', '#4ea8de', '#b388eb', '#ff8c42'];

export function hideEncounters(state, missionLive) {
  return Boolean(state.racing || state.run || state.mission || state.fare === 'drop' || missionLive);
}

export function attachSilly(ctx) {
  const asked = ctx.params?.get('silly') ?? null;
  if (asked === 'off' || asked === '0' || !ctx.roads?.edges?.length) return null;
  const low = ctx.params?.get('quality') === 'low', most = low ? 14 : MOST;
  const seed = (Number(ctx.params?.get('sillySeed')) || Math.floor(Math.random() * 2 ** 31)) >>> 0;
  const spots = createSpots(ctx.roads, seed), player = newPlayer(), puffs = createPuffs(ctx.scene, low ? 90 : 160);
  const sound = createWildSound(() => { const a = ctx.audio?.(); return a ? { context: a.context, output: a.output, audible: a.audible } : null; }, VOICES);
  const hands = createHands(ctx, { puffs, sound, player, purse: 'silly' });
  const live = new Map(), refused = new Map(), sky = new Map(), eye = new Vector3(), look = new Vector3(), counts = { made: 0, refused: 0, hits: 0, paid: 0, passed: {} };
  // (the gnomes the player has knocked over in this drive, each once, and how many the city has: issue 723)
  const knocked = new Set(), tally = createTally();
  let gnomes = null;
  let stage = null, loading = false, t = 0, look2 = 0, was = null, arrived = 0, serial = 0, slice = 0, alone = 0;

  // ---------------------------------------------------------------- places
  /** Room for it at `at` metres from the street's middle: no wall, water, person or parked car there. */
  function roomAt(spot, at) {
    // (the people who walk now, and the groups of the parks and sidewalks, which are drawn only near the player)
    const room = needs(spot, at);
    if (hands.people(spot.x, spot.z, 12) || !clearOfPeople(globalThis.__parkLife?.groups, room)) return false;
    for (const c of room) {
      if (hands.blocked(c.x, c.z)) return false;
      // (what drives now is gone when the player comes)
      if (hands.near(c.x, c.z).some((o) => !(o.moving || Math.abs(o.speed ?? 0) > 0.5) && Math.hypot(o.x - c.x, o.z - c.z) < (o.r ?? 0.5) + c.r)) return false;
    }
    if (spot.kind === 'rope') { const y = ctx.ground(spot.x, spot.z); if (circleBlockedBand(ctx.world, spot.x, spot.z, 6, y + 6, y + 24)) return false; }
    return true;
  }
  const unseen = (x, z, d) => d > FAR || arrived > 0 || (x - eye.x) * look.x + (z - eye.z) * look.z < 0;
  function make(spot) {
    const at = sides(spot).find((a) => roomAt(spot, a));
    if (at === undefined) { refused.set(spot.id, spot); counts.refused++; return; }
    const it = createTroupe(spot, { at, floor: hands.floor, blocked: hands.blocked });
    for (const i of it.items) if (!stage.take(i)) { it.items.forEach((k) => stage.give(k)); return; }
    live.set(spot.id, { it, rest: 0, near: Infinity }); counts.made++;
    it.step(0.001, []); for (const i of it.items) stage.put(i, FAR);
  }
  function drop(id) { const l = live.get(id); if (!l) return; l.it.items.forEach((i) => stage.give(i)); live.delete(id); spots.left(id); }
  function clear() { for (const id of [...live.keys()]) drop(id); }

  // ---------------------------------------------------------------- what a hit looks and sounds like
  const hear = (id, e, o = {}) => sound.play(id, { x: e.x, z: e.z, ear: player, near: 12, far: 160, ...o });
  function paper(x, y, z, n, vx = 0, vz = 0) { for (let i = 0; i < n; i++) { const a = i * 2.4, k = 0.4 + 0.6 * ((i * 0.618) % 1); puffs.add(x + Math.sin(a) * k, y + ((i * 0.37) % 1), z + Math.cos(a) * k, { r: 0.07 + 0.05 * (i % 3), life: 1.6 + 0.8 * k, tone: CONFETTI[i % 6], vx: vx + Math.sin(a) * 5 * k, vz: vz + Math.cos(a) * 5 * k, vy: 2 + 3 * k, fall: 3.2, alpha: 0.95, grow: 0 }); } }
  function on(e, it) {
    if (e.type === 'gnome') {
      const id = it.spot.id + ':' + (it.spot.serial ?? 0) + ':' + e.n;
      if (player.free && !knocked.has(id)) { knocked.add(id); if (gnomes) tally.show(knocked.size, gnomes); }
      return;
    }
    if (e.type === 'bonk') { hear('bonk', e, { gain: e.mine ? 0.9 : 0.4, rate: 0.85 + 0.4 * ((serial * 0.618) % 1), near: 20 }); if (e.mine) { counts.hits++; hands.jolt(Math.min(0.22, 0.05 + e.v * 0.008)); } serial++; puffs.add(e.x, e.y + 0.4, e.z, { r: 0.4, life: 0.5, tone: '#d9cdb8', vy: 0.8, alpha: 0.5 }); }
    else if (e.type === 'clink') { hear('clink', e, { gain: Math.min(0.5, 0.08 * e.v), rate: 0.8 + 0.5 * ((serial++ * 0.618) % 1) }); if (e.v > 3) puffs.add(e.x, e.y + 0.1, e.z, { r: 0.3, life: 0.5, tone: '#a8a297', vy: 0.4, alpha: 0.35 }); }
    else if (e.type === 'eek') hear('eek', e, { gain: 0.5, rate: 0.9 + 0.5 * ((serial++ * 0.618) % 1) });
    else if (e.type === 'grumble') hear('grumble', e, { gain: 0.5, rate: 0.9 + 0.4 * ((serial++ * 0.618) % 1) });
    else if (e.type === 'alarm') hear('alarm', e, { gain: 0.55, near: 22 });
    else if (e.type === 'crash') hear('crash', e, { gain: 0.8, near: 20 });
    else if (e.type === 'pop') { hear('pop', e, { gain: 0.7, rate: 0.85 + 0.4 * ((serial++ * 0.618) % 1), near: 18 }); paper(e.x, e.y, e.z, 3); }
    else if (e.type === 'confetti') paper(e.x, e.y, e.z, low ? 30 : 60, e.vx * 0.9, e.vz * 0.9);
    else if (e.type === 'sail') hear('whee', e, { gain: 0.7, near: 25 });
    else if (e.type === 'grab') { hear('bonk', e, { gain: 0.7, near: 20 }); hear('whee', e, { gain: 0.7, rate: 1.25, near: 25 }); hands.jolt(0.12); }
    else if (e.type === 'burn') hear('burn', e, { gain: 0.8, near: 26 });
    else if (e.type === 'score' && player.free) { hear('tada', player, { gain: 0.35, near: 60 }); hands.pay(String(++counts.paid), e.dollars); }
  }

  // ---------------------------------------------------------------- the sky
  function balloonsUp(dt, on) {
    if (!on) { for (const b of sky.values()) b.items.forEach((i) => stage.give(i)); sky.clear(); return; }
    const want = skyBalloons(player.x, player.z, t, seed).slice(0, low ? 4 : IN_THE_SKY);
    for (const [id, b] of sky) if (!want.some((w) => w.id === id) && (b.d > 2300 || (b.x - eye.x) * look.x + (b.z - eye.z) * look.z < 0)) { b.items.forEach((i) => stage.give(i)); sky.delete(id); }
    const none = !sky.size;
    for (const w of want) {
      let b = sky.get(w.id);
      if (!b) {
        // (a new one comes from far away, or behind the player's back; the first ones of a game may stand 600 m ahead)
        if (!unseen(w.x, w.z, w.d) || (w.d < (none ? 600 : 1500) && !arrived && (w.x - eye.x) * look.x + (w.z - eye.z) * look.z > 0)) continue;
        b = { items: [{ kind: 'envelope', tone: w.look }, { kind: 'basket', tone: 0 }, { kind: 'gnome', tone: w.look >> 3 }, { kind: 'flame', tone: 0 }].map((i) => ({ x: 0, y: 0, z: 0, yaw: 0, tip: 0, roll: 0, size: 1, hide: false, ...i })), y: null, dip: 0, fire: 0, called: false };
        if (!b.items.every((i) => stage.take(i))) { b.items.forEach((i) => stage.give(i)); continue; }
        sky.set(w.id, b);
      }
      b.d = w.d; b.x = w.x; b.z = w.z;
      // it comes down to look at whoever drives under it, waves, throws paper, and climbs again on its flame
      const by = w.d < 170 && player.free;
      if (by && !b.called) { b.called = true; b.fire = 1.2; paper(w.x, (b.y ?? 100) - 1, w.z, low ? 16 : 34); hear('whee', w, { gain: 0.9, near: 120, far: 400 }); }
      if (w.d > 330) b.called = false;
      b.dip += ((by ? 1 : 0) - b.dip) * Math.min(1, dt * 0.7); b.fire -= dt;
      if (b.fire < -5 - 7 * hash(w.id, 5)) b.fire = 1.1;
      const y = Math.max(0, ctx.ground(w.x, w.z)) + w.up * (1 - 0.55 * b.dip);
      b.y = b.y === null ? y : b.y + (y - b.y) * Math.min(1, dt * 0.6);
      const [cloth, basket, pilot, flame] = b.items, size = 1.35, sway = Math.sin(t * 0.5 + w.look) * 0.03;
      for (const i of b.items) { i.x = w.x; i.z = w.z; i.y = b.y; i.size = size; }
      cloth.leanX = sway; cloth.leanZ = sway * 0.6; pilot.y = b.y + 0.45 + Math.abs(Math.sin(t * (1.5 + 6 * b.dip))) * 0.16; pilot.size = 1.2; pilot.yaw = Math.atan2(player.x - w.x, -(player.z - w.z));
      flame.y = b.y + 2.75; flame.hide = b.fire <= 0; flame.size = 1.1 + 0.4 * Math.sin(t * 43); basket.yaw = 0.2 * Math.sin(t * 0.1);
      for (const i of b.items) stage.put(i, w.d);
    }
  }

  // ---------------------------------------------------------------- the Sasquatch
  const squatch = { it: null, loading: false, haunt: null, edges: null, street: null, next: 0 };
  function sasquatch(dt) {
    const q = squatch, h = hauntAt(player.x, player.z, q.haunt ? 200 : 60);
    if (h?.id !== q.haunt?.id) { q.haunt = h; q.edges = h ? streetsOf(ctx.roads, h) : null; q.street = null; q.next = t + 3; }
    if (q.haunt && t > q.next && player.free && player.car && (!q.it || q.it.info().mode === 'away')) {
      q.next = t + 2.5;
      const s = streetAt(q.edges, player.x, player.z);
      if (s && s.id !== q.street) {
        const line = lineOf(s.points), n = (hash(s.id, seed) * 1e6) | 0;
        if (q.it) { if (q.it.move(line, n)) q.street = s.id; }
        else if (!q.loading) { q.loading = true; import('../wild/bigfoot.js').then((m) => m.begin({ ...hands, sound: q.sound = createWildSound(() => { const a = ctx.audio?.(); return a ? { context: a.context, output: a.output, audible: a.audible } : null; }), say: () => {} }, line, { mark: 'sasquatch', seed: n })).then((it) => { q.it = it; q.street = s.id; }, (error) => { console.warn('[silly] sasquatch', error); q.next = t + 30; }).finally(() => { q.loading = false; }); }
      }
    }
    if (q.it) { q.it.show(true); if (q.haunt || q.it.info().mode !== 'away') { q.it.frame(dt, player); q.sound?.step(); } }
  }

  // ---------------------------------------------------------------- each frame
  async function open() {
    loading = true;
    try {
      const { createStage } = await import('./stage.js');
      const s = await createStage(ctx.scene, low ? 440 : 660, () => new Promise((done) => setTimeout(done, 30)));
      // (its shader is made ready before the first of them is drawn)
      try { await ctx.renderer?.compileAsync?.(s.mesh, ctx.camera, ctx.scene); } catch { /* drawn without the head start */ }
      stage = s; sound.want('bonk', 'clink', 'pop', 'eek', 'alarm', 'grumble', 'crash', 'whee', 'tada', 'burn');
    } catch (error) { console.warn('[silly]', error); }
  }
  const cars = [];
  function frame(f) {
    t = f.t;
    if (!readPlayer(player, f)) return;
    if (!spots.build(EDGES_A_FRAME)) return;
    // (the census of the city's gnomes, a slice a frame, before the first can be hit)
    if (gnomes === null) gnomes = spots.census((kind) => GNOMES_IN[kind] ?? 0, CENSUS_A_FRAME);
    if (!stage) { if (!loading && !f.state.intro) open(); return; }
    const { g, state } = f, dt = Math.min(0.25, f.ticks / 60), out = hideEncounters(state, document.body.classList.contains('mission-live'));
    if (out && stage.mesh.visible) puffs.clear();
    stage.mesh.visible = !out;
    if (out) {
      tally.hide();
      squatch.it?.show(false);
      if (live.size || sky.size) { clear(); balloonsUp(0, false); }
      return;
    }
    ctx.camera.getWorldPosition(eye); ctx.camera.getWorldDirection(look);
    if (was && Math.hypot(player.x - was.x, player.z - was.z) > 90) { for (const [id, l] of live) if (Math.hypot(l.it.mid.x - player.x, l.it.mid.z - player.z) > DROP) drop(id); arrived = 8; }
    was = { x: player.x, z: player.z };
    look2 -= dt;
    if (look2 <= 0 && dt > 0) {
      // (just arrived by a jump: all of it within half a second, before the player has looked around. At the start and after a race the places in view stay empty)
      look2 = arrived > 0 ? 0.05 : 0.35;
      for (const [id, l] of live) { l.near = Math.hypot(l.it.mid.x - player.x, l.it.mid.z - player.z); if (l.near > DROP) drop(id); }
      for (const [id, s] of refused) if (Math.hypot(s.x - player.x, s.z - player.z) > DROP) { refused.delete(id); spots.left(id); }
      // (the list of the groups comes a little after the start: wait for it, but not for ever)
      if (!globalThis.__parkLife) alone += 0.35;
      if (player.free && (globalThis.__parkLife || alone > 15)) {
        const want = spots.near(player.x, player.z, MAKE).filter((s) => !live.has(s.id) && !refused.has(s.id)).map((s) => ({ s, d: Math.hypot(s.x - player.x, s.z - player.z) })).filter((w) => unseen(w.s.x, w.s.z, w.d) && w.d > 25).sort((a, b) => a.d - b.d);
        // (one a time, so that no frame pays for all; all of them where the player has just arrived)
        for (const w of want.slice(0, arrived > 0 ? 2 : 1)) {
          // (full: the furthest one makes room, when nobody sees it go)
          if (live.size >= most) { let far = null; for (const [id, l] of live) if (l.near > w.d + 50 && l.near > (far?.near ?? 0) && unseen(l.it.mid.x, l.it.mid.z, l.near)) far = { id, near: l.near }; if (far) drop(far.id); }
          if (live.size < most) make(w.s);
        }
        if (arrived > 0) arrived--;
      }
    }
    cars.length = 0;
    if (player.car) cars.push({ x: player.x, y: player.y, z: player.z, heading: player.heading, speed: player.free ? player.speed : 0, mine: player.free });
    else if (g.walking) cars.push({ x: player.x, y: player.y, z: player.z, heading: player.heading, speed: g.walking.speed ?? 0, mine: false });
    for (const v of g.vehicles ?? []) { const c = v.state; if (c && Math.abs(c.speed ?? 0) > 1 && Math.abs(c.x - player.x) < CLOSE && Math.abs(c.z - player.z) < CLOSE) cars.push({ x: c.x, y: c.y ?? player.y, z: c.z, heading: c.heading, speed: c.speed, mine: false }); }
    slice++;
    if (dt > 0) for (const l of live.values()) {
      const m = l.it.mid; l.near = Math.hypot(m.x - player.x, m.z - player.z); l.rest += dt;
      const id = l.it.spot.kind; if (l.near < 40 && !l.passed) { l.passed = true; counts.passed[id] = (counts.passed[id] ?? 0) + 1; }
      if (l.near > CLOSE && l.rest < 0.1) continue;
      const some = l.near > CLOSE ? cars.slice(0, 1) : cars.filter((c) => Math.abs(c.x - m.x) < 60 && Math.abs(c.z - m.z) < 60);
      for (let left = Math.min(0.25, l.rest); left > 1e-6;) { const h = l.near > CLOSE ? left : Math.min(left, 1 / 30); for (const e of l.it.step(h, some)) on(e, l.it); left -= h; }
      l.rest = 0;
      for (const i of l.it.items) stage.put(i, l.near);
    }
    balloonsUp(dt, true);
    sasquatch(dt);
    if (dt > 0) { sound.step(); puffs.frame(dt, ctx.renderer?.domElement?.height ?? 900); }
  }
  return {
    frame, live, sky,
    info: () => ({ seed, ready: Boolean(stage), ...spots.info(), ...counts, gnomes: { hit: knocked.size, of: gnomes, shown: tally.shown() }, stage: stage?.info(), sky: [...sky.values()].map((b) => ({ x: Math.round(b.x), y: Math.round(b.y ?? 0), z: Math.round(b.z), d: Math.round(b.d), dip: +b.dip.toFixed(2) })), sasquatch: { haunt: squatch.haunt?.id ?? null, street: squatch.street, ...squatch.it?.info() },
      live: [...live.values()].map((l) => ({ id: l.it.spot.id, kind: l.it.spot.kind, x: +l.it.mid.x.toFixed(1), z: +l.it.mid.z.toFixed(1), near: Math.round(l.near), hits: l.it.state.hits, alarm: +l.it.state.alarm.toFixed(2) })).sort((a, b) => a.near - b.near) }),
    /** For tests and pictures: this kind on the street of the nearest place with room for it. */
    show(kind, x = player.x, z = player.z) {
      if (!stage) return null;
      const near = spots.near(x, z, 900).filter((s) => KIND[kind].wide <= s.width).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
      for (const s of near) { drop(s.id); refused.delete(s.id); make({ ...s, kind }); if (live.has(s.id)) return { ...live.get(s.id).it.spot, at: live.get(s.id).it.mid }; }
      return null;
    },
  };
}
