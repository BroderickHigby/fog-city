// waterfront/wild: big wild surprises that live in one place of the city each (owner, 2026-12-24: "like dinosaurs walking
// or something"). Not events that pop up near the player (street-events) and not missions with a card: they are there,
// they can be seen from the street, and they play back: they chase, dodge, fall over, throw the car and pay.
//
//   table.mjs   one row each: where, how near it wakes, its file
//   animal.js   a packed model (assets/creatures: sculpted by our own scripts) and the hands to pose it
//   kick.mjs    a shove for the player's car, taken in the car's own step (main.js)
//   sounds.mjs  their voices, computed    puffs.js  dust and spray    layer.js  their marks on the city map
//   trex*.      the T. rex of the bison paddock
//   serpent*.   the sea monster off Ocean Beach
//   ufo*.       the flying saucer over Twin Peaks
//   runaway*.   the cable car that got away on California Street
//   bigfoot*.   somebody large in the Presidio's woods
//   whale*.     the giant whale under the Golden Gate Bridge
//   plane*.     the old airmail plane of Crissy Field
//
// Nothing is loaded before the player is near (`wake`), and an animal out of sight costs one distance a frame.
// They play only while the car is the player's own to throw around (state.roam): in a race, with a rider on board, in
// the ten-minute loop and in a menu they just live there. A person on foot is roared at and nothing more.
// Off with ?wild=off; ?wild=<id> puts the player beside one. Tests: __fogLoops.module('wild').
import { Vector3 } from 'three';
import { createPuffs } from './puffs.js';
import { createWildSound } from './sounds.mjs';
import { createWildLayer } from './layer.js';
import { WILD, wildById } from './table.mjs';
import { createHands, newPlayer, readPlayer } from './hands.js';
import { circleBlockedBand } from '../../src/sim/world.ts';

/** An animal further than its wake distance by this share more is given back its place but not drawn. */
const FAR = 1.25;
/** A file that did not come is asked for again after this many seconds. */
const RETRY_S = 20;

export function attachWild(ctx) {
  const asked = ctx.params?.get('wild') ?? null;
  if (asked === 'off' || asked === '0') return null;
  const wake = (globalThis.location && ctx.params?.get('quality') === 'low') ? 0.6 : 1;
  const puffs = createPuffs(ctx.scene, wake < 1 ? 80 : 150);
  const sound = createWildSound(() => { const a = ctx.audio?.(); return a ? { context: a.context, output: a.output, audible: a.audible } : null; });
  const player = newPlayer(), hands = createHands(ctx, { puffs, sound, player });
  const live = new Map(); // id -> { row, state: 'loading' | 'on' | 'failed', it, again }
  let went = !wildById(asked), layerAdded = false, nextTry = 0, t = 0;

  function go(id) {
    const w = wildById(id);
    if (!w) return false;
    return Boolean(ctx.act?.travel?.(w.from.x, w.from.z));
  }
  const layer = createWildLayer({ list: WILD, at: (w) => live.get(w.id)?.it?.info?.() ?? w, touch: () => Boolean(ctx.touchScreen?.matches) });

  function load(w) {
    const l = { row: w, state: 'loading', it: null, again: 0 };
    live.set(w.id, l);
    w.load().then((m) => m.start(hands)).then((it) => { l.it = it; l.state = 'on'; }, (error) => { console.warn('[wild] ' + w.id, error); l.state = 'failed'; l.again = t + RETRY_S; });
  }

  function frame(f) {
    t = f.t;
    const { g, state } = f, w = g.walking, body = w ?? g.car;
    if (!body) return;
    if (!layerAdded && t >= nextTry) {
      nextTry = t + 2;
      try { const add = globalThis.__fogPlayground?.addMapLayer; if (typeof add === 'function') { add(layer); layerAdded = true; } } catch (error) { console.warn('[wild] map layer', error); layerAdded = true; }
    }
    if (!went && state.driving && !state.hold) went = go(asked) || t > 30;
    readPlayer(player, f);
    const dt = Math.min(0.25, f.ticks / 60);
    for (const row of WILD) {
      const d = Math.hypot(row.x - body.x, row.z - body.z), l = live.get(row.id);
      if (!l || (l.state === 'failed' && t > l.again)) { if (d < row.wake * wake) load(row); continue; }
      if (l.state !== 'on') continue;
      // (one that chases is drawn wherever it is; else it is gone when its home is far)
      const seen = d < row.wake * wake * FAR || l.it.near() < (row.far ?? 260);
      l.it.show(seen);
      if (seen) l.it.frame(dt, player);
    }
    if (dt > 0) { sound.step(); puffs.frame(dt, ctx.renderer?.domElement?.height ?? 900); }
  }
  return {
    frame, go,
    info: () => ({ went, sound: sound.info(), puffs: puffs.info(), live: Object.fromEntries([...live].map(([id, l]) => [id, l.it?.info() ?? l.state])) }),
    /** For the pass or fail tests (scripts/qa/waterfront/wild-lab/evals.mjs): is it in the picture, on the ground, clear of walls? */
    probe(id) {
      const it = live.get(id)?.it, p = it?.probe?.();
      if (!p) return null;
      const c = ctx.camera; c.updateMatrixWorld();
      const at = new Vector3(p.x, p.y, p.z), away = at.distanceTo(c.position), v = at.project(c), size = p.r / Math.max(1, away) / Math.tan((c.fov * Math.PI) / 360);
      // (in the picture: its middle inside the edges, and at least 4 % of the picture's height tall)
      return { away, seen: v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1 + size && size > 0.04, size, wall: p.flies ? circleBlockedBand(ctx.world, p.x, p.z, p.r, p.y - 3, p.y + 4) : hands.blocked(p.x, p.z), feet: (p.feet ?? []).map((f) => ({ ...f, over: f.y - hands.floor(f.x, f.z) })), ...it.info() };
    },
    of: (id) => live.get(id)?.it ?? null,
  };
}
