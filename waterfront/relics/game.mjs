// The hunt: what the relics do each frame, with the game's doors handed in. Pure: no DOM, no three.js,
// no clock of its own. index.js gives it the store, the wallet, the event bus and the notes; a Node spec
// gives it fakes and drives a whole hunt (relics/game.spec-node.mjs).
//
// Each frame (frame(g, state, cx, cz)): find where the player is, scan for the nearest unfound relics (the
// pool the view draws), pick up a relic the player reaches, and work out the radar's band. Nothing is
// allocated in a frame: the answer is one status object that is written again every frame.
import { money } from '../loops/ui.js';
import { BAND_WORDS, LIVE_M, LIVE_MAX, PAY, band, createScanner, mayFind, passesWithin, playerSpot, progress, rewardsFor } from './rules.mjs';

/** How long the find's note stays (ms): long enough to read the label's line once. */
export const FIND_NOTE_MS = 8500;

/**
 * relics, sets   the data (relics.mjs)
 * store          createRelicStore(...) (store.mjs)
 * pay(id, cents) books money in the wallet (ctx.meter.adjust); emit(type, detail) the game's events; note(n) a HUD note
 * mayTeach()     may the one explainer go out now (hud-notes: explainers come minutes apart)? else at a later wake
 * showAll        ?relics=show: the pool is the nearest four at any distance
 * hints()        { touch, panel } at the moment of the first find: a touch screen; the Career panel is there
 */
export function createHunt({ relics, sets, store, pay = () => {}, emit = () => {}, note = () => {}, mayTeach = () => true, showAll = false, hints = () => ({ touch: false, panel: false }) }) {
  const total = relics.length;
  const index = new Map(relics.map((r, i) => [r.id, i]));
  const setOf = new Map(sets.map((s) => [s.id, s]));
  const found = new Uint8Array(total);
  for (const id of store.ids()) { const i = index.get(id); if (i !== undefined) found[i] = 1; }
  const scanner = createScanner(relics);
  const spot = { x: 0, z: 0, reach: 0, onFoot: false };
  const has = (id) => store.has(id);
  const paid = (key) => store.bonusPaid(key);
  let prevX = 0, prevZ = 0, hasPrev = false;
  /** Where the player was last seen (at a wheel or on foot), for the page's "nearest one" line. */
  const seen = { x: 0, z: 0, ok: false };
  /** The answer of the last frame (the same object every frame). */
  const status = {
    band: 0,            // the radar: 0 (quiet) to 5 (right here)
    nearest: -1,        // the nearest unfound relic at any distance (an index), -1 when all are found
    distance: Infinity, // and how far (m), from the player (or the camera when there is no player)
    live: scanner.live, // the pool: relic indices nearest first, -1 for an empty place (LIVE_MAX long)
    picked: -1,         // a relic picked up this frame (an index), else -1
    player: false,      // the player is at a wheel or on foot (else: the start screen, a tram, the sky)
  };

  function count() { let n = 0; for (let i = 0; i < total; i++) n += found[i]; return n; }

  /** Pick up relic `i`: the record, the money, the event, the notes. */
  function collect(i) {
    const r = relics[i];
    found[i] = 1;
    if (!store.add(r.id)) return false; // (already in the record: nothing is paid twice)
    const rewards = rewardsFor(r, relics, has, paid);
    for (const w of rewards) {
      if (w.kind !== 'relic') store.payBonus(w.key);
      try { const p = pay(w.wallet, w.cents); p?.catch?.(() => {}); } catch { /* (no wallet: the find still counts) */ }
    }
    const n = store.count();
    emit('relic', { id: r.id, name: r.name, found: n, total });
    const set = setOf.get(r.set);
    note({ kind: 'relic', key: 'relic:' + r.id, tone: set?.tone ?? 'violet', glyph: '◆', priority: 2, ms: FIND_NOTE_MS,
      label: 'Relic · ' + n + ' of ' + total + ' · +' + money(PAY.relic), title: r.name, line: r.line });
    for (const w of rewards) {
      if (w.kind === 'set') {
        const p = progress(relics, sets, has);
        note({ kind: 'relic', key: 'relic-set:' + w.key, tone: set?.tone ?? 'gold', glyph: '★', priority: 2,
          label: 'Set complete · +' + money(w.cents), title: (set?.name ?? w.key) + ': all ten',
          line: 'The ' + (set?.years ?? '') + ' shelf is full. ' + p.setsDone + ' of ' + sets.length + ' sets.' });
      } else if (w.kind === 'all') {
        note({ kind: 'relic', key: 'relic-all', tone: 'gold', glyph: '★', priority: 2,
          label: 'All ' + total + ' · +' + money(w.cents), title: 'The whole collection',
          line: 'Every boom, every relic. The city has nothing left to hide.' });
      }
    }
    if (n === 1) {
      const h = safeHints();
      note({ kind: 'relic', key: 'relic-first', tone: set?.tone ?? 'violet', glyph: '◆', priority: 1,
        title: 'One down, ' + (total - 1) + ' to go',
        line: 'The rest are hidden all over the city.' + (h.panel ? ' Your collection is in the Career panel' + (h.touch ? '.' : ' (I).') : '') });
    }
    return true;
  }
  function safeHints() { try { return hints() ?? {}; } catch { return {}; } }

  /**
   * Once a frame. `g` is ctx.get(), `state` the loops' state; (cx, cz) where the camera is (the pool follows it
   * when there is no player: from the sky the beams still show). Returns `status`.
   */
  function frame(g, state, cx = 0, cz = 0) {
    status.picked = -1;
    const p = playerSpot(g, state, spot);
    status.player = Boolean(p);
    const x = p ? p.x : cx, z = p ? p.z : cz;
    if (!Number.isFinite(x) || !Number.isFinite(z)) { status.band = 0; hasPrev = false; return status; }
    scanner.scan(x, z, found, showAll ? Infinity : LIVE_M);
    if (p && mayFind(state)) {
      const ax = hasPrev ? prevX : x, az = hasPrev ? prevZ : z;
      for (let k = 0; k < LIVE_MAX; k++) {
        const i = scanner.live[k];
        if (i < 0 || found[i]) continue;
        if (passesWithin(ax, az, x, z, relics[i].x, relics[i].z, p.reach)) { if (collect(i)) { status.picked = i; break; } }
      }
    }
    if (p) { prevX = x; prevZ = z; hasPrev = true; seen.x = x; seen.z = z; seen.ok = true; } else hasPrev = false;
    // (after a pick-up the nearest is another one: scan again only then, which is rare)
    if (status.picked >= 0) scanner.scan(x, z, found, showAll ? Infinity : LIVE_M);
    status.nearest = scanner.nearest;
    status.distance = scanner.distance;
    const was = status.band;
    status.band = p ? band(scanner.distance, was) : 0;
    // (the one explainer, the first time the radar wakes while the player is free to follow it: not in a race)
    if (status.band > 0 && was === 0 && !store.met() && mayFind(state) && mayTeach()) {
      store.setMet();
      note({ kind: 'relic', key: 'relic-met', tone: 'violet', glyph: '?', priority: 1, ms: 5200, intro: true,
        title: 'Something is out here', line: 'A relic is near. Follow the white light.' });
    }
    return status;
  }

  return {
    frame,
    status,
    found: (i) => Boolean(found[i]),
    count,
    total,
    word: (b) => BAND_WORDS[b] ?? '',
    /** [{ id, x, z, set, found }] for a map (the next wave's map layer). */
    list: () => relics.map((r, i) => ({ id: r.id, x: r.x, z: r.z, set: r.set, found: Boolean(found[i]) })),
    /** The nearest relic not yet found: { id, x, z, set, distance } or null. */
    nearest(x, z) {
      let best = -1, bestD = Infinity;
      for (let i = 0; i < total; i++) {
        if (found[i]) continue;
        const d = Math.hypot(relics[i].x - x, relics[i].z - z);
        if (d < bestD) { bestD = d; best = i; }
      }
      return best < 0 ? null : { id: relics[best].id, x: relics[best].x, z: relics[best].z, set: relics[best].set, distance: bestD };
    },
    progress: () => progress(relics, sets, has),
    /** Where the player was last seen: { x, z } or null before the first frame at a wheel or on foot. */
    where: () => (seen.ok ? { x: seen.x, z: seen.z } : null),
  };
}
